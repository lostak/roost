/* Roost Mobile runtime.
 * Runs Roost's desktop UI unchanged and answers its fetch('/api/...') calls in the browser:
 * statements and settings live in this artifact's private (owner-only) database, the math is
 * Roost's own aggregate.js, PDFs are parsed with Roost's own parser and then dropped.
 * Sync pulls roost-sync.json.gz (written by Roost on the laptop into Google Drive). */
(function () {
  'use strict';
  var core = window.RoostCore;
  var Buffer = window.RoostBuffer;
  var COL = 'stmts', CFG_DOC = 'settings/roost-config', SYNC_DOC = 'settings/laptop-sync', FEEDBACK = 'feedback';
  var DRIVE = 'Google Drive', SYNC_NAME = 'roost-sync.json.gz';
  var CFG_KEYS = ['carrier_map', 'ma_reclass', 'downline_include', 'downline_exclude', 'downline_parents', 'goals', 'expenses', 'profile', 'dismissed_gaps', 'set_aside', 'same_people', 'no_pay', 'contract', 'annuities'];
  var REC_KEYS = ['file', 'holder', 'date', 'year', 'pending', 'paid', 'no_pay_reason', 'pay_period_net', 'advances_total', 'residual_total',
    'chargebacks_total', 'pending_total', 'ytd_advances', 'ytd_commission', 'ytd_chargebacks', 'ytd_total', 'items', 'no_text', 'sheet'];

  var RM = window.RM = { db: null, col: null, recs: [], byId: {}, cfg: {}, syncMeta: null, ready: false, err: null, busy: 0 };
  var readyResolve; RM.readyP = new Promise(function (r) { readyResolve = r; });

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Key-order-independent JSON, so "same settings" compares equal however the store orders keys.
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    return JSON.stringify(v);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o == null ? {} : o)); }
  function pickCfg(o) { var c = {}; CFG_KEYS.forEach(function (k) { if (o && o[k] !== undefined) c[k] = clone(o[k]); }); return c; }
  function isRoostConfig(o) { return o && !Array.isArray(o) && typeof o === 'object' && CFG_KEYS.concat(['statements_dir', 'ai_key']).some(function (k) { return k in o; }); }
  function recId(r) {
    var raw = [r.date || 'nodate', r.holder || '', r.pending ? 'P' : 'S', Math.round((r.pay_period_net || 0) * 100)].concat(r.sheet ? [r.sheet] : []).join('_');   // a company's own list: whose
    return ('s_' + raw.replace(/[^A-Za-z0-9_\-.~:@+]/g, '-')).slice(0, 190);
  }
  function cleanRec(r) {
    var o = {}; REC_KEYS.forEach(function (k) { if (r[k] !== undefined) o[k] = r[k]; });
    o.items = (o.items || []).map(function (it) {
      return { section: it.section, policy: it.policy, client: it.client, product: it.product, carrier: it.carrier,
        premium: it.premium, comm_pct: it.comm_pct, payable: it.payable, agents: it.agents || [] };
    });
    return JSON.parse(JSON.stringify(o));
  }
  function recSig(r) { return stable(cleanRec(r)); }   // storage may reorder keys; compare by content
  function niceWhen(iso) { if (!iso) return 'an unknown time'; var d = new Date(iso); if (isNaN(d)) return String(iso); return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function shortDate(iso) { if (!iso) return '—'; var p = iso.split('-'); return +p[1] + '/' + (+p[2]) + '/' + p[0].slice(2); }
  function money2(n) { n = Number(n || 0); return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function toast(msg, ms) {
    var t = $('rmToast'); if (!t) return; t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || 3000);
  }
  RM.toast = toast;
  function sortedRecs() { return RM.recs.slice(); }

  // ---------- data layer ----------
  var reloadTimer = null, gotRecs = false, gotCfg = false;
  function scheduleReload() {
    if (!RM.ready || RM.busy) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(function () { if (!RM.busy && typeof window.loadData === 'function') window.loadData(false); }, 700);
  }
  function maybeReady() {
    if (RM.ready || !gotRecs || !gotCfg) return;
    RM.ready = true; readyResolve();
  }
  async function initDb() {
    var db = null;
    try { db = await claude.use('db'); } catch (e) {}
    if (!db) { RM.err = 'nostore'; RM.ready = true; readyResolve(); return; }
    RM.db = db; RM.col = db.collection(COL);
    var to = setTimeout(function () { if (!RM.ready) { RM.err = 'slow'; RM.ready = true; readyResolve(); } }, 15000);
    db.doc(CFG_DOC).onSnapshot(function (d) {
      var v = d.exists ? d.data() : null;
      if (d.exists || !(d.metadata && d.metadata.fromCache)) RM.cfgRead = true;   // now known: there, or really not there
      var next = v && v.config ? v.config : {}, j = stable(next);
      RM.cfgMeta = v ? { saved_at: v.saved_at, source: v.source } : null;
      var changed = j !== RM.cfgJson;
      RM.cfg = next; RM.cfgJson = j;
      gotCfg = true; maybeReady(); if (changed) scheduleReload(); updateSyncUi();
    }, function () { gotCfg = true; maybeReady(); });
    db.doc(SYNC_DOC).onSnapshot(function (d) { RM.syncMeta = d.exists ? d.data() : null; updateSyncUi(); }, function () {});
    RM.col.onSnapshot(function (snap) {
      var byId = {}, list = [];
      snap.docs.forEach(function (d) { var r = d.data(); if (r && r.date) { byId[d.id] = r; list.push(r); } });
      list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      var sig = list.length + '|' + Object.keys(byId).sort().map(function (id) { return id + ':' + (byId[id].saved_at || ''); }).join(',');
      var changed = sig !== RM.recSig;
      RM.byId = byId; RM.recs = list; RM.recSig = sig;
      if (!snap.metadata.fromCache) clearTimeout(to);
      gotRecs = true; maybeReady(); if (changed) scheduleReload(); updateSyncUi();
    }, function (e) { RM.err = (e && e.code) || 'error'; gotRecs = true; maybeReady(); });
  }

  // One config write at a time; each applies a mutation to the latest config.
  var cfgQ = Promise.resolve();
  function saveCfg(mutate, source) {
    var p = cfgQ.then(async function () {
      if (!RM.db) throw new Error('Storage isn’t connected — open Roost Mobile signed in to Claude.');
      // Settings that haven't been read yet look empty: saving now would write that over the real ones.
      if (!RM.cfgRead) throw new Error('Your saved settings haven’t loaded yet, so nothing was saved. Try again in a moment.');
      var c = clone(RM.cfg); var out = mutate(c);
      var j = stable(c);
      if (j === RM.cfgJson) return out === undefined ? c : out;   // nothing changed: don't write
      RM.cfg = c; RM.cfgJson = j;                                   // our own echo won't trigger a reload
      await RM.db.doc(CFG_DOC).set({ config: c, saved_at: new Date().toISOString(), source: source || 'mobile' });
      if (source !== 'laptop sync' && RM.changed) RM.changed();
      return out === undefined ? c : out;
    });
    cfgQ = p.catch(function () {});
    return p;
  }

  // Writes records (new or changed). Records carry origin 'laptop' or 'mobile'.
  async function putRecords(list, origin, opts) {
    opts = opts || {};
    var added = 0, updated = 0, same = 0, failed = 0, errMsg = '';
    for (var i = 0; i < list.length; i++) {
      var r = list[i], id = recId(r), cur = RM.byId[id];
      if (cur && recSig(cur) === recSig(r) && (cur.origin || 'laptop') === origin) { same++; continue; }
      if (cur && opts.keepExisting) { same++; continue; }
      var doc = cleanRec(r); doc.origin = origin; doc.saved_at = new Date().toISOString();
      try { await RM.col.doc(id).set(doc); RM.byId[id] = doc; cur ? updated++ : added++; }
      catch (e) {
        if (e && e.code === 'unavailable') {
          await new Promise(function (res) { setTimeout(res, 400 + Math.random() * 600); });
          try { await RM.col.doc(id).set(doc); RM.byId[id] = doc; cur ? updated++ : added++; continue; } catch (e2) { e = e2; }
        }
        failed++; errMsg = (e && (e.message || e.code)) || String(e);
        if (e && (e.code === 'quota_exceeded' || e.code === 'revoked' || e.code === 'permission_denied')) break;
      }
    }
    return { added: added, updated: updated, same: same, failed: failed, error: errMsg };
  }

  // ---------- the desktop API, answered in the browser ----------
  function body(init) { try { return JSON.parse(init && typeof init.body === 'string' ? init.body : '{}') || {}; } catch (e) { return {}; } }
  function summaryFor(holder) {
    var cfg = Object.assign({}, RM.cfg);
    if (holder) cfg.holder = holder;
    return core.buildSummary(sortedRecs(), cfg);
  }
  async function sampleFn() { try { return await claude.use('sample'); } catch (e) { return null; } }
  async function askClaude(system, userText) {
    var sample = await sampleFn();
    if (!sample) return { configured: false };
    try {
      var r = await sample([{ role: 'user', content: system + '\n\n' + userText }]);
      return { configured: true, text: (r && r.text) || '(no response)' };
    } catch (e) {
      if (e && e.code === 'not_granted') return { configured: false };
      return { configured: true, error: e && e.code === 'rate_limited' ? 'Too many requests just now — try again in a minute.' : ((e && e.message) || 'AI request failed') };
    }
  }

  var API = {
    '/api/data': async function (init, qs) {
      if (qs.has('sample')) return core.sample();   // "Look around with sample numbers" (samplebook.js)
      await RM.readyP;
      if (RM.err === 'nostore') throw new Error('Storage isn’t available. Open Roost Mobile on claude.ai, signed in.');
      var s = summaryFor(qs.get('holder') || '__all__');
      s.dev_unlocked = false;
      var un = RM.syncMeta && RM.syncMeta.unread;      // on the desktop, but not readable there and not on this phone
      if (un && un.length) s.unread_files = un;
      if (IS_ANDROID && window.RoostAndroidInfo && RoostAndroidInfo.day) RoostAndroidInfo.day(s.agenda);   // the home screen widget
      return s;
    },
    '/api/goals': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var goals = (cfg.goals && typeof cfg.goals === 'object') ? cfg.goals : {};
        var year = String(parseInt(o.year, 10)), net = Number(o.net);
        if (!/^\d{4}$/.test(year)) throw new Error('invalid year');
        if (!isFinite(net) || net < 0) delete goals[year]; else goals[year] = { net: Math.round(net) };
        cfg.goals = goals; return { status: 'ok', goals: goals };
      });
    },
    '/api/expenses': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var all = (cfg.expenses && typeof cfg.expenses === 'object') ? cfg.expenses : {};
        var year = String(parseInt(o.year, 10));
        if (!/^\d{4}$/.test(year)) throw new Error('invalid year');
        var src = (o.expenses && typeof o.expenses === 'object') ? o.expenses : {}, clean = {}, any = false;
        ['leads', 'marketing', 'eo', 'crm', 'staff', 'other'].forEach(function (k) { var n = Number(src[k]); if (isFinite(n) && n > 0) { clean[k] = Math.round(n); any = true; } });
        if (any) all[year] = clean; else delete all[year];
        cfg.expenses = all; return { status: 'ok', expenses: all };
      });
    },
    '/api/profile': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var uniq = function (arr) { var seen = {}, out = []; arr.forEach(function (x) { x = String(x).trim(); if (x && !seen[x]) { seen[x] = 1; out.push(x); } }); return out; };
        if ('convention_level' in o) { var lv = Number(o.convention_level); if (isFinite(lv) && lv >= 1 && lv <= 10) profile.convention_level = lv; else delete profile.convention_level; }
        if ('self_names' in o) { var c1 = uniq(Array.isArray(o.self_names) ? o.self_names : String(o.self_names || '').split(',')); if (c1.length) profile.self_names = c1; else delete profile.self_names; }
        if ('convention_pay_lag_days' in o) { var d = Number(o.convention_pay_lag_days); if (isFinite(d) && d >= 0 && d <= 180) profile.convention_pay_lag_days = Math.round(d); else delete profile.convention_pay_lag_days; }
        if ('tax' in o && o.tax && typeof o.tax === 'object') profile.tax = Object.assign({}, profile.tax, o.tax);
        if ('onboarding' in o) { var ost = core.onboardingState(o.onboarding); if (ost.hidden || ost.skipped.length) profile.onboarding = ost; else delete profile.onboarding; }
        if ('followups' in o) { var fst = core.followups.sanitizeState(o.followups); if (Object.keys(fst).length) profile.followups = fst; else delete profile.followups; }
        if ('season_targets' in o) { var sst = core.seasons.sanitizeTargets(o.season_targets); if (Object.keys(sst).length) profile.season_targets = sst; else delete profile.season_targets; }
        ['convention_exclude', 'convention_include'].forEach(function (key) {
          if (key in o) { var c2 = uniq(Array.isArray(o[key]) ? o[key] : []); if (c2.length) profile[key] = c2; else delete profile[key]; }
        });
        cfg.profile = profile; return { status: 'ok', profile: profile };
      });
    },
    '/api/referrals': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var st = core.referrals.applyAction(profile.referrals, o).state;
        if (core.referrals.isEmptyState(st)) delete profile.referrals; else profile.referrals = st;
        cfg.profile = profile; return { status: 'ok' };
      });
    },
    '/api/disputes': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.disputes.applyAction(profile.disputes, o);
        if (core.disputes.isEmptyState(r.state)) delete profile.disputes; else profile.disputes = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/ready': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.ready.applyAction(profile.ready, o);
        if (core.ready.isEmptyState(r.state)) delete profile.ready; else profile.ready = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/t65': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.t65.applyAction(profile.t65, o);
        if (core.t65.isEmptyState(r.state)) delete profile.t65; else profile.t65 = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/reviews': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.reviews.applyAction(profile.reviews, o);
        if (core.reviews.isEmptyState(r.state)) delete profile.reviews; else profile.reviews = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id, entry: r.entry || null };
      });
    },
    '/api/prospects': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.prospects.applyAction(profile.prospects, o);
        if (core.prospects.isEmptyState(r.state)) delete profile.prospects; else profile.prospects = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id, ids: r.ids };
      });
    },
    '/api/todos': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.todos.applyAction(profile.todos, o);
        if (core.todos.isEmptyState(r.state)) delete profile.todos; else profile.todos = r.state;
        cfg.profile = profile; var out = { status: 'ok', id: r.id, copy: r.copy || null, next: r.next || null }; if (r.ids) out.ids = r.ids; return out;
      });
    },
    '/api/costs': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.costs.applyAction(profile.costs, o);
        if (core.costs.isEmptyState(r.state)) delete profile.costs; else profile.costs = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id, was: r.was };
      });
    },
    // A photo of a receipt (receipts.js on the desktop, ReceiptBox.kt on the phone): kept here at once, sent on when the desktop answers.
    '/api/receipt': async function (init, qs) {
      var box = rcptBox(), id = qs.get('id') || '';
      if (!box) return { _status: 404, status: 'error', message: 'Photos of receipts are kept in Roost on the laptop and in the Android app.' };
      if (init.method === 'POST') {
        var costs = ((RM.cfg || {}).profile || {}).costs, got = box.keep(String(body(init).jpeg || ''), core.costs.photos(costs));
        if (!got) return { _status: 400, status: 'error', message: 'that isn’t a photo' };
        updateSyncUi(); setTimeout(RM.sendReceipts, 300); return { status: 'ok', id: got };
      }
      var why = /^[0-9a-f]{16}$/.test(id) ? box.load(id) ? 'ok' : await box.fetch(id) : 'gone';
      if (why !== 'ok') return { _status: 404, status: 'error', message: why === 'away' ? 'The photo is on the desktop, which doesn’t answer right now.' : 'The photo isn’t on this phone or the desktop.' };
      return { _bytes: Uint8Array.from(atob(box.load(id)), function (c) { return c.charCodeAt(0); }), _type: 'image/jpeg' };
    },
    '/api/trueups': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.trueups.applyAction(profile.trueups, o);
        if (core.trueups.isEmptyState(r.state)) delete profile.trueups; else profile.trueups = r.state;
        cfg.profile = profile; return { status: 'ok', was: r.was };
      });
    },
    '/api/soa': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.soa.applyAction(profile.soa, o);
        if (core.soa.isEmptyState(r.state)) delete profile.soa; else profile.soa = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/newclients': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.newclients.applyAction(profile.newclients, o);
        if (core.newclients.isEmptyState(r.state)) delete profile.newclients; else profile.newclients = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/lists': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.lists.applyAction(profile.lists, o);
        if (core.lists.isEmptyState(r.state)) delete profile.lists; else profile.lists = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/lapses': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.lapses.applyAction(profile.lapses, o);
        if (core.lapses.isEmptyState(r.state)) delete profile.lapses; else profile.lapses = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id };
      });
    },
    '/api/touch': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.touch.applyAction(profile.touch, o);
        if (core.touch.isEmptyState(r.state)) delete profile.touch; else profile.touch = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id || null, n: r.n == null ? null : r.n };
      });
    },
    '/api/apps': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.apps.applyAction(profile.apps, o);
        if (core.apps.isEmptyState(r.state)) delete profile.apps; else profile.apps = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id || null };
      });
    },
    '/api/plan': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
        var r = core.plan.applyAction(profile.plan, o);
        if (core.plan.isEmptyState(r.state)) delete profile.plan; else profile.plan = r.state;
        cfg.profile = profile; return { status: 'ok', id: r.id, plans: r.state.s };
      });
    },
    '/api/carrier-map': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var map = Array.isArray(o.carrier_map) ? o.carrier_map.filter(function (m) { return m && m.kw && m.name; })
          .map(function (m) { return { kw: String(m.kw).slice(0, 40), name: String(m.name).slice(0, 60) }; }).slice(0, 100) : [];
        cfg.carrier_map = map; return { status: 'ok', carrier_map: map };
      });
    },
    '/api/dismiss-gap': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var list = Array.isArray(cfg.dismissed_gaps) ? cfg.dismissed_gaps.map(String) : [];
        var a = String(o.after || ''), b = String(o.before || '');
        if (/^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b)) {
          var key = a + '|' + b;
          if (o.undismiss) list = list.filter(function (k) { return k !== key; });
          else if (list.indexOf(key) < 0) list.push(key);
        }
        cfg.dismissed_gaps = list.slice(0, 1000); return { status: 'ok', dismissed_gaps: cfg.dismissed_gaps };
      });
    },
    '/api/same-person': function (init) {   // two spellings, one person (sameperson.js)
      var o = body(init), all = Array.isArray(o && o.all) ? o.all.slice(0, 40) : [o];
      return saveCfg(function (cfg) {
        var r = {}; try { all.forEach(function (x) { r = core.sameperson.change(sortedRecs(), cfg, x); }); } catch (e) { return { _status: 400, status: 'error', message: e.message }; }
        return { status: 'ok', same_people: r.same_people };
      });
    },
    '/api/annuities': function (init) {   // an annuity's years of charges, its contract date, or that the client left it (annuity.js)
      var o = body(init);
      return saveCfg(function (cfg) { try { var r = core.annuity.change(cfg, o); return { status: 'ok', kept: r.kept }; } catch (e) { return { _status: 400, status: 'error', message: e.message }; } });
    },
    '/api/no-pay': function (init) {   // a line a carrier stopped paying on (nopay.js)
      var o = body(init);
      return saveCfg(function (cfg) { try { var r = core.nopay.change(cfg, o); return { status: 'ok', no_pay: r.no_pay }; } catch (e) { return { _status: 400, status: 'error', message: e.message }; } });
    },
    '/api/contract': function (init) {   // a rate of your own contract (contract.js)
      var o = body(init);
      return saveCfg(function (cfg) { try { var r = core.contract.change(cfg, o); return { status: 'ok', contract: r.contract }; } catch (e) { return { _status: 400, status: 'error', message: e.message }; } });
    },
    '/api/set-aside': function (init) {   // a statement out of every figure, or back (aside.js)
      var o = body(init);
      return saveCfg(function (cfg) {
        var list = core.aside.change(sortedRecs(), cfg, o);
        if (!list) return { _status: 404, status: 'error', message: 'That statement isn’t on file any more. Refresh and try again.' };
        cfg.set_aside = list; return { status: 'ok', set_aside: list.length };
      });
    },
    // What was typed in, brought back from an export ZIP (bringback.js); a phone's own ZIP also holds what it read from the statements.
    '/api/bring-back': async function (init) {
      var o = body(init); await RM.readyP;
      if (o.records) { var r = await putRecords(recordsFromJson(o), 'mobile', { keepExisting: true }); if (r.failed) throw new Error('Couldn’t save: ' + r.error); return { status: 'ok', added: r.added, same: r.same }; }
      return saveCfg(function (cfg) { return core.bringback.answer(cfg, o, 'Roost', isoToday(), function (c) { core.buildSummary(sortedRecs(), c); }); });
    },
    '/api/downline-overrides': function (init) {
      var o = body(init);
      var clean = function (a) { if (!Array.isArray(a)) return []; var seen = {}, out = []; a.forEach(function (x) { if (typeof x === 'string' && x.trim() && !seen[x]) { seen[x] = 1; out.push(x); } }); return out; };
      return saveCfg(function (cfg) {
        cfg.downline_include = clean(o.include); cfg.downline_exclude = clean(o.exclude);
        return { status: 'ok', include: cfg.downline_include, exclude: cfg.downline_exclude };
      });
    },
    '/api/downline-hierarchy': function (init) {
      var o = body(init);
      return saveCfg(function (cfg) {
        var parents = {};
        if (o.parents && typeof o.parents === 'object') Object.keys(o.parents).forEach(function (k) {
          var v = o.parents[k]; if (typeof v === 'string' && k.trim() && v.trim() && k !== v) parents[k] = v;
        });
        cfg.downline_parents = parents; return { status: 'ok', parents: parents };
      });
    },
    '/api/ai-key': async function () { return { status: 'ok', configured: !!(await sampleFn()) }; },
    '/api/ai': async function (init, qs) {
      var o = body(init), made = o.mode === 'anomalies' && qs && qs.has('sample'); if (!made) await RM.readyP;
      var s = made ? core.sample() : summaryFor(null), A = core.ai, anoms = A.anomalies(s);
      if (o.mode === 'anomalies') return { configured: !!(await sampleFn()), anomalies: anoms };
      if (o.mode === 'ask') return askClaude(A.SYSTEM_ASK, 'My book:\n\n' + A.bookFacts(s) + '\n\nMy question: ' + String(o.question || '').slice(0, 500));
      var r = await askClaude(A.SYSTEM_SUMMARY, 'Here is my book:\n\n' + A.bookFacts(s) +
        '\n\nGive me a 2-3 sentence plain-English summary of where my book stands, then 3 short bullet insights (what\'s going well, what to watch, the single best next move). Be specific with my numbers.');
      r.anomalies = anoms; return r;
    },
    '/api/upload': async function (init, qs) {
      var name = qs.get('name') || 'upload.pdf';
      if (!RM.col) return { _status: 503, status: 'error', name: name, message: 'Storage isn’t connected — open Roost Mobile signed in to Claude.' };
      var bytes = new Uint8Array(await init.body.arrayBuffer());
      var head = String.fromCharCode.apply(null, bytes.subarray(0, 5));
      if (head !== '%PDF-') return { _status: 400, status: 'error', name: name, message: 'Not a PDF file' };
      var rec = null; try { rec = core.parsePdfBuffer(Buffer.from(bytes), name); } catch (e) {}
      if (rec && rec.no_text) return { _status: 422, status: 'error', name: name, message: 'No readable text — this looks like a scanned image.' };
      if (!rec || !rec.date) return { _status: 422, status: 'error', name: name, message: 'Could not read a statement date from this PDF. Make sure it’s a commission statement.' };
      var id = recId(rec);
      var box = stmtBox();
      if (RM.byId[id]) return { status: 'duplicate', name: name, message: core.aside.holds(RM.cfg, rec) ? 'You took this statement out. Put it back on the Review page.' : 'Already in Roost (' + shortDate(rec.date) + (rec.holder ? ', ' + rec.holder : '') + ')' };
      RM.busy++;
      try {
        var r = await putRecords([rec], 'mobile');
        if (r.failed) return { _status: 500, status: 'error', name: name, message: 'Couldn’t save: ' + r.error };
      } finally { RM.busy--; }
      // Android keeps the PDF until the desktop has filed it; anywhere else it is never stored
      if (box && box.keep(name, bytes) === 'ok') { updateSyncUi(); setTimeout(RM.sendStatements, 300); }
      return { status: 'filed', name: name, year: rec.year, message: 'Saved ' + shortDate(rec.date) + ' · ' + money2(rec.pay_period_net) + (rec.holder ? ' (' + rec.holder + ')' : ''),
        quality: core.assessQuality ? core.assessQuality(rec) : null };
    },
    '/api/organize': async function () { return { scanned: 0, renamed: [], moved: [], duplicates: [], errors: [] }; },
    '/api/contact': async function (init) {
      var o = body(init), kind = o.kind === 'feature' ? 'feature' : 'bug';
      var message = String(o.message || '').slice(0, 5000).trim();
      if (message.length < 3) return { _status: 400, status: 'error', message: 'Please include a short description.' };
      if (!RM.db) return { _status: 503, status: 'error', message: 'Storage isn’t connected.' };
      await RM.db.collection(FEEDBACK).doc('f_' + Date.now()).set({ at: new Date().toISOString(), kind: kind, message: message, from_email: String(o.email || '').slice(0, 200).trim(), from: 'Roost Mobile' });
      return { status: 'ok', message: 'Saved in Roost Mobile. Your phone can’t send it on — Claude can forward it, or send it from Roost on the laptop.' };
    },
    '/api/dev-unlock': async function () { return { status: 'ok', unlocked: false, message: 'Developer mode is only in Roost on the laptop.' }; }
  };

  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var path = url.split('?')[0];
    if (path.indexOf('/api/') !== 0) return realFetch(input, init);
    var qs = new URLSearchParams(url.split('?')[1] || '');
    var h = API[path];
    var mk = function (status, obj) { return new Response(JSON.stringify(obj), { status: status, headers: { 'Content-Type': 'application/json' } }); };
    if (!h) return Promise.resolve(mk(404, { status: 'error', message: 'Not available in Roost Mobile' }));
    return Promise.resolve().then(function () { return h(init || {}, qs); }).then(function (res) {
      if (res && res._bytes) return new Response(res._bytes, { headers: { 'Content-Type': res._type } });
      var st = (res && res._status) || 200; if (res && res._status) delete res._status; return mk(st, res);
    }, function (e) { return mk(400, { status: 'error', message: String((e && e.message) || e) }); });
  };

  // ---------- Excel export (Roost's own workbook) ----------
  RM.exportXlsx = async function () {
    await RM.readyP;
    var dl = null; try { dl = await claude.use('downloads'); } catch (e) {}
    if (!dl) { toast('Downloads aren’t available in this view'); return; }
    try {
      var buf = core.buildWorkbook(summaryFor(null));
      var u8 = new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
      await dl.save({ filename: 'commissions-' + isoToday() + '.xlsx', data: u8 });
    } catch (e) {
      if (e && e.code === 'declined') return;
      toast(e && e.code === 'rate_limited' ? 'A save is already open' : 'Export failed: ' + ((e && e.message) || e));
    }
  };

  // Export ZIP (same file as Roost's /api/export/zip on the laptop): the full workbook plus Clients/<name>/<name>.xlsx.
  RM.exportZip = async function () {
    await RM.readyP;
    var dl = null; try { dl = await claude.use('downloads'); } catch (e) {}
    if (!dl) { toast('Downloads aren’t available in this view'); return; }
    try {
      var stamp = isoToday();   // the day here, not in UTC
      // the photos of receipts too: those added on the desktop are fetched first
      var box = rcptBox(), ids = box ? core.costs.photos(((RM.cfg || {}).profile || {}).costs) : [];
      for (var i = 0; i < ids.length; i++) if (!box.load(ids[i]) && await box.fetch(ids[i]) === 'away') break;
      var buf = core.buildExportZip(sortedRecs(), Object.assign({}, RM.cfg), stamp, function (C) {
        return box ? core.costs.receiptEntries(C, core.todos.plainName, function (id) { var b = box.load(id); return b ? Buffer.from(b, 'base64') : null; }) : [];
      }).zip;
      var u8 = new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
      await dl.save({ filename: 'roost-export-' + stamp + '.zip', data: u8 });
    } catch (e) {
      if (e && e.code === 'declined') return;
      toast(e && e.code === 'rate_limited' ? 'A save is already open' : 'Export failed: ' + ((e && e.message) || e));
    }
  };

  // ---------- where the data came from ----------
  // Roost's status chip reads window.RoostSource and listens for 'roost:source' (index.html: sourceText).
  //   state: syncing | ok | fallback (desktop unreachable, sync file used) | unreachable | error | local
  //   from:  desktop (Android, over Tailscale) | file (picked roost-sync.json.gz) | drive (Google Drive connector)
  //   count: statements in that sync · at: when this phone synced · made: when the laptop wrote the data · note: why
  var IS_ANDROID = !!window.RoostAndroid;
  // Where synced data comes from: the Android app pulls from Roost on the desktop; Roost Mobile reads what the laptop saved to Drive.
  var HOST = IS_ANDROID ? 'desktop' : 'laptop';
  var liveSource = null, lastSourceJson = '';
  function viaOf(fileId) { return fileId === 'desktop' ? 'desktop' : fileId === 'android-sync-file' ? 'file' : 'drive'; }
  function lastSync() { var m = RM.syncMeta; return m && m.synced_at ? m : null; }
  function sourceNow() {
    if (liveSource) return liveSource;
    var m = lastSync();
    if (m) return { state: 'ok', from: m.via || viaOf(m.fileId), count: m.total != null ? m.total : RM.recs.length, at: m.synced_at, made: m.made || m.modifiedTime || null, note: null };
    return RM.recs.length ? { state: 'local', from: null, count: RM.recs.length, at: null, made: null, note: null } : null;
  }
  function publishSource() {
    var s = sourceNow(); if (s && (toSend() || stmtsWaiting() || rcptsWaiting())) s = Object.assign({}, s, { waiting: true, note: s.note || RM.sendNote || null });
    var j = JSON.stringify(s);
    if (j === lastSourceJson) return;
    lastSourceJson = j; window.RoostSource = s; RM.source = s;
    try { window.dispatchEvent(new CustomEvent('roost:source', { detail: s })); } catch (e) {}
  }
  function setSource(state, extra) {
    var m = lastSync();
    liveSource = Object.assign({ state: state, from: IS_ANDROID ? 'desktop' : 'drive', count: RM.recs.length,
      at: m ? m.synced_at : null, made: m ? (m.made || m.modifiedTime || null) : null, note: null }, extra || {});
    publishSource();
  }
  window.addEventListener('roost:source-open', function () { RM.openSync(); });
  function desktopError() { var a = window.RoostAndroidInfo; return (a && a.desktop && !a.desktop.ok && a.desktop.error) || null; }

  // ---------- Sync from laptop (Google Drive) ----------
  function b64ToBytes(b64) { var bin = atob(String(b64).replace(/\s+/g, '')), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function driveErrText(e) {
    var c = e && e.code;
    if (c === 'desktop_unreachable') { var dm = String(e.message || 'couldn’t reach the desktop'); dm = dm.charAt(0).toUpperCase() + dm.slice(1); return dm + (/[.?!]$/.test(dm) ? '' : '.') + ' Showing what’s already on this phone.'; }
    // The Android app has no Google Drive connector: its errors (e.g. an unreadable picked file) carry their own message.
    if (IS_ANDROID) return (e && e.message) ? 'Sync failed: ' + e.message : 'Sync failed.';
    if (c === 'server_not_connected' || c === 'selection_required') return 'Google Drive isn’t connected. Add it in claude.ai Settings → Connectors, then try again.';
    if (c === 'needs_reauth') return 'Google Drive needs reconnecting in claude.ai Settings → Connectors.';
    if (c === 'not_in_manifest' || c === 'approval_required' || c === 'consent_required') return 'Roost Mobile needs your OK to read Google Drive. Tap Sync again and choose Allow.';
    if (c === 'blocked_by_policy') return 'Your organization blocks Google Drive here.';
    if (c === 'server_unavailable' || c === 'upstream_error') return 'Google Drive didn’t answer. Try again in a moment.';
    if (c === 'not_granted' || c === 'capability_disabled' || c === 'capability_removed') return 'Sync isn’t available in this view. Open Roost Mobile on claude.ai.';
    return (e && e.message) ? 'Sync failed: ' + e.message : 'Sync failed.';
  }
  function lostCfg(now, last) { return !!last && !Object.keys(now).length && Object.keys(last).length > 1; }
  // The desktop's unread files against the statements this phone has but the desktop didn't send: the ones to keep, and the
  // files with nothing here to keep (those are in no total on this phone either, so the page names them).
  function unreadSplit(unread, recs) {
    var kept = [], missing = [];
    (Array.isArray(unread) ? unread : []).forEach(function (u) {
      var parts = String((u && u.file) || '').split('/'), year = parts[0], name = parts.slice(1).join('/');
      var mine = recs.filter(function (r) { return name === '(the whole folder)' ? String(r.date).slice(0, 4) === year : !!name && r.file === name; });
      if (mine.length) mine.forEach(function (r) { if (kept.indexOf(r) < 0) kept.push(r); });
      else if (name) missing.push({ file: u.file, reason: u.reason });
    });
    return { kept: kept, missing: missing };
  }
  // The desktop's settings and this phone's, put together entry by entry against what both last agreed on
  // (settingsmerge.js): what was logged or added on either side stays, whatever happened on the other.
  function mergeCfg(mobile, laptopNow, laptopLast) {
    // The laptop had settings at the last sync and has none at all now: its file is lost or damaged, not cleared by hand.
    if (lostCfg(laptopNow, laptopLast)) return { cfg: clone(mobile), changed: [] };
    var merged = core.settingsmerge.mergeSettings(laptopLast, mobile, laptopNow), out = clone(mobile), changed = [];
    CFG_KEYS.forEach(function (k) { if (stable(merged[k]) === stable(out[k])) return; changed.push(k); if (merged[k] === undefined) delete out[k]; else out[k] = merged[k]; });
    return { cfg: out, changed: changed };
  }

  // ---------- this phone's changes, sent to the desktop (Android) ----------
  // Everything typed or logged here is saved on the phone first, and sent a moment later, when Roost goes to the
  // background, and at the next opening or when the connection is back. The desktop takes it only if nothing changed there
  // since this phone last heard; if something did, it says what, the two are put together here, and it's sent again.
  //   syncMeta.laptop_cfg  what the desktop had when we last heard; anything different in RM.cfg is still to send
  //   syncMeta.cfg_tag     the desktop's own mark for that
  //   syncMeta.sent        the last few sendings with no answer: the mark the desktop keeps (push) says which one did arrive
  var sending = null, sendTimer = null, sendTries = 0;
  function sender() { var a = window.RoostAndroidInfo; return IS_ANDROID && a && a.send ? a.send : null; }
  function twoWay() { var m = RM.syncMeta; return !!(sender() && m && m.cfg_tag && m.laptop_cfg); }
  function toSend() { return twoWay() && stable(pickCfg(RM.cfg)) !== stable(RM.syncMeta.laptop_cfg); }
  async function saveMeta(o) { var m = Object.assign({}, RM.syncMeta || {}, o); RM.syncMeta = m; if (RM.db) await RM.db.doc(SYNC_DOC).set(m); }
  // What to compare with: what arrived without us hearing about it counts as agreed.
  function arrived(push) { return ((RM.syncMeta && RM.syncMeta.sent) || []).filter(function (x) { return !!push && x.id === push; })[0]; }
  function agreed(push) { var a = arrived(push); return a ? a.cfg : (RM.syncMeta && RM.syncMeta.laptop_cfg) || null; }
  function newId() { var s = ''; while (s.length < 16) s += Math.floor(Math.random() * 36).toString(36); return s; }
  // Puts the desktop's settings into this phone's, as they stand at the moment it's saved (saveCfg runs one at a time, so
  // nothing logged meanwhile is missed). Resolves to the sections that changed here.
  function takeDesktop(now, base) {
    return saveCfg(function (c) {
      var m = mergeCfg(pickCfg(c), now, base);
      m.changed.forEach(function (k) { if (m.cfg[k] === undefined) delete c[k]; else c[k] = m.cfg[k]; });
      return m.changed;
    }, 'laptop sync');
  }
  RM.send = function () {
    if (sending) return sending;
    if (RM.syncing) { later(2000); return Promise.resolve(); }   // the sync sends what's left when it's done
    clearTimeout(sendTimer); sendTimer = null;
    sending = (async function () {
      var redraw = false, note = null;
      try {
        await RM.readyP; await cfgQ;
        for (var i = 0; i < 6 && toSend(); i++) {
          var cfg = pickCfg(RM.cfg), id = newId();
          await saveMeta({ sent: (RM.syncMeta.sent || []).slice(-3).concat({ id: id, cfg: cfg }) });
          var r = await sender()({ settings_v: core.settingsmerge.SETTINGS_V, push: id, was: RM.syncMeta.cfg_tag, config: cfg }), a = (r && r.answer) || {};
          if (r && r.status === 200 && a.status === 'ok') { await saveMeta({ laptop_cfg: cfg, cfg_tag: a.cfg_tag, sent: null, synced_at: new Date().toISOString() }); sendTries = 0; continue; }
          if (r && r.status === 409 && a.config) {        // the desktop has something newer: put together, then again
            var now = pickCfg(a.config), base = agreed(a.push);
            if ((await takeDesktop(now, base)).length) redraw = true;
            await saveMeta({ laptop_cfg: now, cfg_tag: a.cfg_tag, sent: null }); continue;
          }
          note = (r && r.error) || a.message || 'the desktop answered ' + (r && r.status); break;
        }
      } catch (e) { note = String((e && e.message) || e); }
      finally { sending = null; }
      RM.sendNote = toSend() ? note : null;
      if (RM.sendNote) { sendTries++; if (!document.hidden) later(Math.min(30, Math.pow(3, sendTries)) * 60e3 / 6); }
      updateSyncUi();
      if (redraw && typeof window.loadData === 'function') window.loadData(false);
    })();
    return sending;
  };
  function later(ms) { clearTimeout(sendTimer); sendTimer = setTimeout(function () { if (toSend()) RM.send(); }, ms); }
  // Statements added on this phone, to the desktop: the PDFs wait in the app (StatementBox.kt) until it has filed them.
  var stSending = null, stTimer = null, stTries = 0;
  function stmtBox() { var a = window.RoostAndroidInfo; return IS_ANDROID && a && a.statements || null; }
  function stmtsWaiting() { var b = stmtBox(); return b ? b.waiting() : 0; }
  RM.sendStatements = function () {
    if (stSending || !stmtsWaiting()) return stSending || Promise.resolve();
    clearTimeout(stTimer);
    stSending = stmtBox().send().then(function (r) {
      if (r.filed) toast(r.filed === 1 ? 'The desktop has the statement too' : 'The desktop has the ' + r.filed + ' statements too', 4000);
      if (r.refused && r.refused.length) toast('The desktop couldn’t file ' + r.refused.map(function (x) { return x.name; }).join(', ') + ': ' + r.refused[0].message, 9000);
      if (r.waiting) { stTries++; if (!document.hidden) stTimer = setTimeout(RM.sendStatements, Math.min(30, Math.pow(3, stTries)) * 60e3 / 6); } else stTries = 0;
    }).finally(function () { stSending = null; updateSyncUi(); });
    return stSending;
  };
  // Photos of receipts, the same way and without a word: the cost itself says what matters.
  var rcSending = null, rcTimer = null, rcTries = 0;
  function rcptBox() { var a = window.RoostAndroidInfo; return IS_ANDROID && a && a.receipts || null; }
  function rcptsWaiting() { var b = rcptBox(); return b ? b.waiting() : 0; }
  Object.defineProperty(window, 'NoPhotos', { configurable: true, get: function () { return !rcptBox(); } });   // the page then doesn't offer them
  RM.sendReceipts = function () {
    if (rcSending || !rcptsWaiting()) return rcSending || Promise.resolve();
    clearTimeout(rcTimer);
    rcSending = rcptBox().send().then(function (r) {
      if (r.waiting) { rcTries++; if (!document.hidden) rcTimer = setTimeout(RM.sendReceipts, Math.min(30, Math.pow(3, rcTries)) * 60e3 / 6); } else rcTries = 0;
    }).finally(function () { rcSending = null; updateSyncUi(); });
    return rcSending;
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { stTries = rcTries = 0; RM.sendStatements(); RM.sendReceipts(); } });
  window.addEventListener('online', function () { setTimeout(RM.sendStatements, 2500); setTimeout(RM.sendReceipts, 3000); });
  RM.changed = function () { if (!sender()) return; updateSyncUi(); if (toSend()) later(1500); };
  document.addEventListener('visibilitychange', function () { if (toSend()) { sendTries = 0; if (document.hidden) RM.send(); else later(500); } });
  window.addEventListener('online', function () { if (toSend()) later(2000); });

  RM.sync = async function () {
    if (RM.syncing) return;
    if (sending) await sending;
    if (RM.syncing) return;
    var say = function (t, bad) { RM.syncStatus = { text: t, bad: !!bad }; updateSyncUi(); };
    await RM.readyP;
    if (!RM.col) { say('Storage isn’t connected — open Roost Mobile signed in to Claude.', true); setSource('error', { note: 'storage isn’t connected' }); return; }
    RM.syncing = true; RM.busy++; setSource('syncing'); updateSyncUi();
    var changedAnything = false;
    try {
      var mcp = await claude.use('mcp');
      if (!mcp) throw { code: 'not_granted' };
      say(IS_ANDROID ? 'Reaching Roost on the desktop…' : 'Looking in Google Drive…');
      var found = await mcp.callTool(DRIVE, 'search_files', { query: "title = '" + SYNC_NAME + "' and trashed = false", excludeContentSnippets: true, pageSize: 10 }, { cache: false });
      var files = ((found && found.payload && found.payload.files) || []).slice();
      if (!files.length) {
        if (IS_ANDROID) { say('Couldn’t reach the desktop' + (desktopError() ? ' (' + desktopError() + ')' : '') + ', and no sync file was picked.', true); setSource('unreachable', { note: desktopError() }); return; }
        say('No ' + SYNC_NAME + ' in your Google Drive yet. Set "mobile_sync_dir" in Roost’s config.json to a Google Drive folder, then open Roost on the laptop once.', true);
        setSource('error', { note: 'no ' + SYNC_NAME + ' in Google Drive' }); return;
      }
      files.sort(function (a, b) { return (b.modifiedTime || '') < (a.modifiedTime || '') ? -1 : 1; });
      var f = files[0], via = viaOf(f.id);
      // Android tries the desktop first; landing on the picked file means the desktop didn't answer.
      var fallback = IS_ANDROID && via !== 'desktop';
      say('Downloading…');
      var dl = await mcp.callTool(DRIVE, 'download_file_content', { fileId: f.id }, { cache: false });
      var b64 = dl && dl.payload && dl.payload.content;
      if (!b64) throw { message: 'the file came back empty' };
      var obj = JSON.parse(pako.ungzip(b64ToBytes(b64), { to: 'string' }));
      if (!obj || !Array.isArray(obj.records)) throw { message: 'that file isn’t a Roost sync file' };
      var meta = RM.syncMeta || {};
      // A fallback file older than what the desktop last sent would roll statements back: keep what's here.
      if (fallback && obj.made && meta.made && obj.made < meta.made) {
        say('Couldn’t reach the desktop. The sync file (from ' + niceWhen(obj.made) + ') is older than your last sync (' + niceWhen(meta.made) + '), so nothing changed.', true);
        setSource('unreachable', { note: desktopError() });
        return;
      }

      // settings
      var cfgChanged = [];
      if (obj.config && typeof obj.config === 'object') {
        var laptopNow = pickCfg(obj.config);
        cfgChanged = await takeDesktop(laptopNow, agreed(obj.push));
        if (cfgChanged.length) changedAnything = true;
      }

      // statements: add new, update changed, remove laptop statements the laptop no longer has
      say('Saving…');
      var recs = obj.records.filter(function (r) { return r && !r.error && r.date && Array.isArray(r.items); });
      var r = await putRecords(recs, 'laptop');
      var keep = {}; recs.forEach(function (x) { keep[recId(x)] = 1; });
      var gone = Object.keys(RM.byId).filter(function (id) { return !keep[id] && (RM.byId[id].origin || 'laptop') === 'laptop'; });
      // A file the desktop has but couldn't read just now is not a deleted statement: what this phone holds from it stays.
      var un = unreadSplit(obj.unread, gone.map(function (id) { return RM.byId[id]; }));
      gone = gone.filter(function (id) { return un.kept.indexOf(RM.byId[id]) < 0; });
      var removed = 0, held = 0;
      var laptopCount = Object.keys(RM.byId).filter(function (id) { return (RM.byId[id].origin || 'laptop') === 'laptop'; }).length;
      if (gone.length && (gone.length <= 10 || gone.length <= laptopCount * 0.2)) {
        for (var i = 0; i < gone.length; i++) { try { await RM.col.doc(gone[i]).delete(); delete RM.byId[gone[i]]; removed++; } catch (e) {} }
      } else held = gone.length;
      if (r.added || r.updated || removed || stable(un.missing) !== stable(meta.unread || [])) changedAnything = true;

      var syncedAt = new Date().toISOString();
      if (!r.failed) {
        // A desktop that answered itself and speaks the same settings can be sent changes (cfg_tag). One whose settings are gone can't.
        var emptied = lostCfg(pickCfg(obj.config), meta.laptop_cfg);
        RM.syncMeta = { fileId: f.id, via: via, modifiedTime: f.modifiedTime || null, made: obj.made || null, synced_at: syncedAt,
          added: r.added, updated: r.updated, removed: removed, total: recs.length, unread: un.missing,
          cfg_tag: !fallback && !emptied && obj.settings_v === core.settingsmerge.SETTINGS_V && obj.cfg_tag ? obj.cfg_tag : null,
          sent: fallback && !arrived(obj.push) && meta.sent ? meta.sent : null,
          laptop_cfg: emptied ? meta.laptop_cfg : pickCfg(obj.config || {}) };
        try { await RM.db.doc(SYNC_DOC).set(RM.syncMeta); } catch (e) {}
      }
      var parts = [];
      if (r.added) parts.push(r.added + ' new');
      if (r.updated) parts.push(r.updated + ' updated');
      if (removed) parts.push(removed + ' removed');
      if (cfgChanged.length) parts.push('settings updated');
      var msg = parts.length ? parts.join(' · ') : 'Already up to date';
      if (r.failed) msg += ' · ' + r.failed + ' couldn’t be saved — tap Sync to retry';
      if (un.kept.length) msg += ' · ' + un.kept.length + (un.kept.length === 1 ? ' statement the ' : ' statements the ') + (IS_ANDROID ? 'desktop' : 'laptop') + ' couldn’t open just now ' + (un.kept.length === 1 ? 'was' : 'were') + ' kept';
      if (held) msg += ' · ' + held + ' statements missing from the ' + (IS_ANDROID ? 'desktop’s data' : 'laptop file') + ' were kept (too many to remove automatically)';
      if (fallback) msg = 'Couldn’t reach the desktop, so this came from the sync file. ' + msg;
      say(msg + '. ' + (IS_ANDROID ? 'Desktop' : 'Laptop') + ' data from ' + niceWhen(obj.made || f.modifiedTime) + '.', !!r.failed);
      if (r.failed) setSource('error', { note: r.failed + ' statements couldn’t be saved' });
      else setSource(fallback ? 'fallback' : 'ok', { from: via, count: recs.length, at: syncedAt, made: obj.made || f.modifiedTime || null, note: fallback ? desktopError() : null });
      toast(parts.length ? 'Synced: ' + parts.join(', ') : 'Up to date');
    } catch (e) {
      say(driveErrText(e), true);
      setSource(e && e.code === 'desktop_unreachable' ? 'unreachable' : 'error', { note: (e && e.message) || null });
    }
    finally {
      RM.syncing = false; RM.busy--; updateSyncUi();
      if (changedAnything && typeof window.loadData === 'function') window.loadData(false);
      if (toSend()) RM.send();
      RM.sendStatements(); RM.sendReceipts();
    }
  };

  // ---------- manual import (cache / config.json) and data controls ----------
  function recordsFromJson(obj) {
    var out = [];
    if (Array.isArray(obj)) out = obj;
    else if (obj && Array.isArray(obj.records)) out = obj.records;
    else if (obj && typeof obj === 'object') Object.keys(obj).forEach(function (k) { var v = obj[k]; if (v && v.rec) out.push(v.rec); else if (v && v.date && v.items) out.push(v); });
    return out.filter(function (r) { return r && !r.error && r.date && Array.isArray(r.items); });
  }
  RM.importFiles = async function (files) {
    var say = function (t, bad) { RM.syncStatus = { text: t, bad: !!bad }; updateSyncUi(); };
    await RM.readyP;
    if (!RM.col) { say('Storage isn’t connected.', true); return; }
    RM.busy++; var notes = [], changed = false;
    try {
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        try {
          var obj = JSON.parse(await f.text());
          if (isRoostConfig(obj)) { var c = pickCfg(obj); await saveCfg(function (x) { Object.assign(x, core.settingsmerge.mergeSettings(null, pickCfg(x), c)); }, f.name); notes.push(f.name + ': settings imported'); changed = true; continue; }
          var recs = recordsFromJson(obj);
          var r = await putRecords(recs, 'laptop', { keepExisting: true });
          notes.push(f.name + ': ' + r.added + ' added' + (r.failed ? ', ' + r.failed + ' failed' : ''));
          if (r.added) changed = true;
        } catch (e) { notes.push(f.name + ': not a Roost file'); }
      }
    } finally { RM.busy--; }
    say(notes.join(' · '));
    if (changed && typeof window.loadData === 'function') window.loadData(false);
  };
  RM.copyJson = function () {
    var txt = JSON.stringify({ exported: new Date().toISOString(), records: RM.recs, config: RM.cfg });
    navigator.clipboard.writeText(txt).then(function () { toast('Copied ' + RM.recs.length + ' statements'); }, function () { toast('Copy was blocked'); });
  };
  RM.wipe = async function () {
    var btn = $('rmWipeYes'); if (btn) { btn.disabled = true; btn.textContent = 'Deleting…'; }
    RM.busy++; var n = 0;
    try {
      var ids = Object.keys(RM.byId);
      for (var i = 0; i < ids.length; i++) { try { await RM.col.doc(ids[i]).delete(); n++; } catch (e) {} }
      try { await RM.db.doc(CFG_DOC).delete(); } catch (e) {}
      try { await RM.db.doc(SYNC_DOC).delete(); } catch (e) {}
    } finally { RM.busy--; }
    toast('Deleted ' + n + ' statements'); RM.closeSync(); if (typeof window.loadData === 'function') window.loadData(true);
  };

  // ---------- Sync & data dialog ----------
  function countText() {
    var mob = RM.recs.filter(function (r) { return r.origin === 'mobile'; }).length;
    return RM.recs.length + ' statements' + (RM.recs.length ? ' (' + shortDate(RM.recs[0].date) + ' – ' + shortDate(RM.recs[RM.recs.length - 1].date) + ')' : '') + (mob ? ' · ' + mob + ' added on this phone' : '');
  }
  function updateSyncUi() {
    var b = $('rmSyncGo'); if (b) { b.disabled = !!RM.syncing; b.textContent = RM.syncing ? 'Syncing…' : 'Sync from ' + HOST; }
    var hb = $('rmSyncBtn'); if (hb) hb.classList.toggle('rm-spin', !!RM.syncing);
    var st = $('rmSyncStatus');
    if (st) {
      var t = RM.syncStatus ? RM.syncStatus.text : (RM.syncMeta ? 'Last synced ' + niceWhen(RM.syncMeta.synced_at) + ' · ' + HOST + ' data from ' + niceWhen(RM.syncMeta.made || RM.syncMeta.modifiedTime) : (IS_ANDROID ? 'Pulls the latest statements and settings from Roost on your desktop over Tailscale. Keep Tailscale connected on this phone and the desktop.' : 'Pulls the latest statements and settings Roost saved to your Google Drive.'));
      st.textContent = t; st.style.color = RM.syncStatus && RM.syncStatus.bad ? 'var(--error,#b3261e)' : '';
    }
    var c = $('rmCount'); if (c) c.textContent = countText();
    publishSource();
  }
  RM.openSync = function () { var m = $('rmSyncModal'); if (!m) return; RM.syncStatus = null; updateSyncUi(); m.classList.add('open'); var w = $('rmWipeC'); if (w) w.style.display = 'none'; };
  RM.closeSync = function () { var m = $('rmSyncModal'); if (m) m.classList.remove('open'); };
  RM.syncNow = function () { RM.openSync(); RM.sync(); };

  document.addEventListener('DOMContentLoaded', function () {
    var inp = $('rmImport'); if (inp) inp.addEventListener('change', function () { if (inp.files.length) RM.importFiles([].slice.call(inp.files)).then(function () { inp.value = ''; }); });
    var how = $('rmHow');
    if (how && IS_ANDROID) how.textContent = 'Roost pulls statements and settings straight from Roost on your desktop over Tailscale each time it opens (and when you tap Sync). If the desktop can’t be reached, it reads roost-sync.json.gz from your cloud folder instead (you pick it once). Calls, to-dos and everything else you enter here go to the desktop by themselves, and what you enter there comes here. Statements added on this phone stay here.';
    var m = $('rmSyncModal'); if (m) m.addEventListener('keydown', function (e) { if (e.key === 'Escape') RM.closeSync(); });
    // File organizing works on the laptop's folders; on the phone, say so instead.
    var org = $('organizeResult'); var card = org && org.closest('.card');
    if (card) card.innerHTML = '<h3>Organize files</h3><p class="hint">Renaming and re-filing statement PDFs runs in Roost on the ' + HOST + ', where the files are. Statements added on this phone keep only their numbers.</p>';
    updateSyncUi();
  });

  initDb();
})();
