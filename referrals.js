'use strict';
// ---- Referrals & households ----------------------------------------------------------------
// Who sends you business, and who in a household is missing coverage. The same file in Roost and HiStak;
// only where the marks are saved differs (Roost: the profile in config.json / the phone's own store;
// HiStak: the account's settings).
//
// Statements don't say who referred whom or who lives together, so the agent records it; everything else
// comes from the statements:
//   Referrals   each referred client's commission so far and residual a year, rolled up to whoever (a client
//               or a source like "Dr. Lee's office") sent them; new referrals to thank; the clients most
//               worth asking (with you the longest, the most lines in force, referred before, no chargeback
//               in the last year), with "asked" marks that hide a client for 180 days.
//   Households  clients linked as one household. Each member's lines in force, the lines another member has
//               with you and they don't (a Medicare plan, dental / vision, hospital, life), with what that line
//               usually pays you up front; members whose policies all lapsed or were charged back (a win-back). Possible
//               households to confirm: two clients with the same last name whose first policies were written
//               within 30 days of each other (couples usually enroll together).
//
// Clients are named in the saved marks by a short opaque id (a hash of the name), so no name sits in the
// state; a source typed by the agent is kept as typed (trimmed, at most 60 characters). Pure functions, no
// I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const THANK_DAYS = 365;          // a referral still worth a thank-you: the client's first policy in the last year
const ASK_MIN_DAYS = 180;        // with you at least six months before you ask
const ASK_COOLDOWN_DAYS = 180;   // an "asked" mark hides the client this long
const ASK_CB_DAYS = 365;         // a chargeback this recent: not the moment to ask
const PAIR_DAYS = 30;            // same last name, first policies this close: possibly one household
const MAX_ASK = 60, MAX_PAIRS = 40, MAX_ENTRIES = 3000, SOURCE_MAX = 60, MAX_HOUSEHOLD = 8;
const ID_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MEDICARE_PLAN = new Set(['Medicare Advantage', 'Med Supp', 'Part D (PDP)']);
// The lines a household compares (in this order). "Medicare plan" is any of MA, Med Supp or Part D.
const GAP_LINES = ['Medicare plan', 'Dental / Vision', 'Hospital / Supplemental', 'Life / Final Expense'];
const SECTIONS = ['by', 'thanked', 'asked', 'hh', 'no_pair'];

const { leftRule } = require('./lapses.js');
// Everything they had was a Medicare plan they left: the rule about calling them (lapses.js); any other cover, no rule.
const leftBy = rules => rules.length && rules.every(Boolean) ? { rule: rules.includes('wait') ? 'wait' : 'write' } : {};
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits: the same on the server, the desktop and a phone.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
const clientId = name => hash12('client|' + normName(name));
const pairId = (a, b) => hash12('pair|' + [a, b].sort().join('|'));
const surnameOf = name => (String(name || '').split(',')[0] || '').trim().toUpperCase();
// A source the agent typed: printable text, spaces collapsed, at most 60 characters; '' if nothing is left.
const cleanSource = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SOURCE_MAX).trim();
const lineOf = fam => (MEDICARE_PLAN.has(fam) ? 'Medicare plan' : GAP_LINES.includes(fam) ? fam : null);

// In force: not charged back or lost, and paying residual (or an annuity, or written lately and waiting for it).
function inForce(p, t0) {
  if (p.hasChargeback || p.loss_type || p.passed) return false;   // passed: whose client has passed away (lists.js passedAway)
  if (p.status === 'Yes' || p.unpaid) return true;
  if (p.status !== 'No Residual') return false;
  // an annuity often pays no trail at all; anything else written lately is waiting for its residual to start
  return p.family === 'Annuity' || (!!p.firstAdvance && t0 - ms(p.firstAdvance) <= 456 * DAY);
}
// Rough yearly value of a residual stream (average payment x how often it pays), as in followups.js.
function annualResidual(p) {
  const n = p.residualPayments || 0;
  if (!(p.residual > 0) || !n) return 0;
  const span = p.firstResidual && p.lastResidual ? (ms(p.lastResidual) - ms(p.firstResidual)) / DAY : 0;
  const perYear = (n > 1 && span > 0) ? Math.min(52, Math.max(1, 365 / (span / (n - 1)))) : 12;
  return round2(p.residual / n * perYear);
}

// ---- saved marks ----
// { by: {client id: {c: client id} | {s: 'source'}, with at}, thanked: {id: date}, asked: {id: date},
//   hh: {client id: household id}, no_pair: {pair id: date} }. Anything else is dropped.
function sanitizeState(state) {
  const out = { by: {}, thanked: {}, asked: {}, hh: {}, no_pair: {} };
  if (!state || typeof state !== 'object' || Array.isArray(state)) return out;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const each = (sec, fn) => {
    const src = state[sec];
    if (!src || typeof src !== 'object' || Array.isArray(src)) return;
    for (const k of Object.keys(src)) {
      if (Object.keys(out[sec]).length >= MAX_ENTRIES) break;
      if (ID_RE.test(k) && own(src, k)) { const v = fn(src[k], k); if (v != null) out[sec][k] = v; }
    }
  };
  each('by', (v, k) => {
    if (!v || typeof v !== 'object') return null;
    const at = DATE_RE.test(String(v.at || '')) ? String(v.at) : undefined;
    if (ID_RE.test(String(v.c || '')) && v.c !== k) return at ? { c: v.c, at } : { c: v.c };
    const s = cleanSource(v.s);
    return s ? (at ? { s, at } : { s }) : null;
  });
  for (const sec of ['thanked', 'asked', 'no_pair']) each(sec, v => (DATE_RE.test(String(v || '')) ? String(v) : null));
  each('hh', v => (ID_RE.test(String(v || '')) ? String(v) : null));
  // a household of one is no household
  const size = {};
  for (const h of Object.values(out.hh)) size[h] = (size[h] || 0) + 1;
  for (const [k, h] of Object.entries(out.hh)) if (size[h] < 2) delete out.hh[k];
  return out;
}
const isEmptyState = st => SECTIONS.every(s => !st[s] || !Object.keys(st[s]).length);

/**
 * Apply one change from the agent (returns { state } with a new, tidied state; throws on bad input).
 *   refer    {id, by_id} or {id, by_name}   who referred this client (another client, or a source)
 *   unrefer  {id}
 *   thanked / unthank  {id}               the thank-you for this referred client is done
 *   asked / unask      {id}               asked this client for a referral (hidden for 180 days)
 *   link     {id, with_id}                the two clients are one household
 *   unlink   {id}                         take the client out of their household
 *   no_pair  {id: pair id}                a possible household that isn't one;  pair {id}: undo that
 */
function applyAction(state, o, today) {
  today = DATE_RE.test(today || '') ? today : todayISO();
  const st = sanitizeState(state);
  o = (o && typeof o === 'object') ? o : {};
  const action = String(o.action || ''), id = String(o.id || '');
  if (!ID_RE.test(id)) throw new Error('invalid client id');
  switch (action) {
    case 'refer': {
      if (o.by_id != null && o.by_id !== '') {
        const by = String(o.by_id);
        if (!ID_RE.test(by)) throw new Error('invalid referrer id');
        if (by === id) throw new Error('a client can\'t refer themselves');
        const back = st.by[by];
        if (back && back.c === id) throw new Error('that client was referred by this one');
        st.by[id] = { c: by, at: today };
      } else {
        const s = cleanSource(o.by_name);
        if (!s) throw new Error('say who referred the client');
        st.by[id] = { s, at: today };
      }
      break;
    }
    case 'unrefer': delete st.by[id]; delete st.thanked[id]; break;
    case 'thanked': st.thanked[id] = today; break;
    case 'unthank': delete st.thanked[id]; break;
    case 'asked': st.asked[id] = today; break;
    case 'unask': delete st.asked[id]; break;
    case 'link': {
      const w = String(o.with_id || '');
      if (!ID_RE.test(w) || w === id) throw new Error('pick another client for the household');
      const ha = st.hh[id], hb = st.hh[w], h = ha || hb || pairId(id, w);
      if (ha && hb && ha !== hb) for (const k of Object.keys(st.hh)) if (st.hh[k] === hb) st.hh[k] = ha;   // two households become one
      st.hh[id] = h; st.hh[w] = h;
      const n = Object.values(st.hh).filter(x => x === h).length;
      if (n > MAX_HOUSEHOLD) throw new Error(`a household holds at most ${MAX_HOUSEHOLD} clients`);
      break;
    }
    case 'unlink': delete st.hh[id]; break;
    case 'no_pair': st.no_pair[id] = today; break;
    case 'pair': delete st.no_pair[id]; break;
    default: throw new Error('unknown action');
  }
  return { state: sanitizeState(st) };
}

/**
 * pols: policy rows from aggregate.buildSummary (client, policy, carrier, product, family, advances, residual,
 *   chargebacks, net, status, hasChargeback, loss_type, firstAdvance, firstResidual, lastResidual, residualPayments,
 *   lastChargeback). asOf: newest statement date. opts.state: the saved marks. opts.today: ISO date.
 */
function buildReferrals(pols, asOf, opts) {
  opts = opts || {};
  const today = DATE_RE.test(opts.today || '') ? opts.today : todayISO();
  const st = sanitizeState(opts.state);
  pols = (pols || []).filter(p => p && p.client);
  asOf = DATE_RE.test(asOf || '') && asOf !== '0000-00-00' ? asOf : null;
  const t0 = asOf ? ms(asOf) : ms(today);

  // ---- clients from the policies ----
  const C = {};
  for (const p of pols) {
    const id = clientId(p.client);
    const c = (C[id] ||= { id, client: p.client, surname: surnameOf(p.client), first: null, policies: 0, active: 0, net: 0,
      residual_annual: 0, lines: new Set(), ever: new Set(), lost: 0, last_cb: null, rules: [] });
    c.policies++;
    c.net += Number(p.net != null ? p.net : (p.advances || 0) + (p.residual || 0) + (p.chargebacks || 0)) || 0;
    const d = [p.firstAdvance, p.firstResidual, p.zero ? p.begins : null].filter(Boolean).sort()[0];
    if (d && (!c.first || d < c.first)) c.first = d;
    if (p.before && !p.zero) c.older = true;
    if (p.passed) c.passed = true;
    const ln = lineOf(p.family);
    if (ln) c.ever.add(ln);
    if (inForce(p, t0)) { c.active++; if (p.family === 'Annuity') c.annuities = (c.annuities || 0) + 1; c.residual_annual += annualResidual(p); if (ln) c.lines.add(ln); }
    else if (!p.passed && (p.loss_type === 'lapse' || p.loss_type === 'chargeback')) { c.lost++; c.rules.push(leftRule(p.family, p.loss_type === 'chargeback' ? p.lastChargeback : p.lastResidual, today)); }
    if (p.hasChargeback && p.lastChargeback && (!c.last_cb || p.lastChargeback > c.last_cb)) c.last_cb = p.lastChargeback;
  }
  const clients = Object.values(C);
  for (const c of clients) { c.net = round2(c.net); c.residual_annual = round2(c.residual_annual); if (c.older) c.first = null; }   // sold before the first statement: since when isn't known
  const brief = c => ({ id: c.id, client: c.client, first: c.first, net: c.net, residual_annual: c.residual_annual,
    active: c.active, policies: c.policies });

  // what a line usually pays up front (the middle of the last two years' initial commissions)
  const since2 = asOf ? addDays(asOf, -730) : '0000-00-00';
  const upfront = {};
  for (const p of pols) {
    const ln = lineOf(p.family);
    if (ln && p.advances > 0 && p.firstAdvance && p.firstAdvance >= since2) (upfront[ln] ||= []).push(p.advances);
  }
  const typical = {};
  for (const [ln, a] of Object.entries(upfront)) { a.sort((x, y) => x - y); typical[ln] = round2(a[Math.floor(a.length / 2)]); }

  // ---- referrals ----
  const referred = [];
  const byKey = {};
  for (const [id, b] of Object.entries(st.by)) {
    const c = C[id]; if (!c) continue;                     // a client no longer on your statements
    const src = b.c ? C[b.c] : null;
    if (b.c && !src) continue;
    const by = src ? { id: src.id, name: src.client, is_client: true } : { id: null, name: b.s, is_client: false };
    const r = { ...brief(c), by, at: b.at || null, thanked: st.thanked[id] || null };
    referred.push(r);
    const key = src ? 'c:' + src.id : 's:' + b.s.toUpperCase();
    const g = (byKey[key] ||= { key, id: by.id, name: by.name, is_client: by.is_client, count: 0, active_clients: 0,
      policies: 0, net: 0, residual_annual: 0, last: null, referred: [] });
    g.count++; if (c.active) g.active_clients++; g.policies += c.active; g.net += c.net; g.residual_annual += c.residual_annual;
    if (c.first && (!g.last || c.first > g.last)) g.last = c.first;
    g.referred.push({ id: c.id, client: c.client, first: c.first, net: c.net });
  }
  const newestFirst = (a, b) => String(b.first || '').localeCompare(String(a.first || '')) || a.client.localeCompare(b.client);
  referred.sort(newestFirst);
  const referrers = Object.values(byKey).map(g => ({ ...g, net: round2(g.net), residual_annual: round2(g.residual_annual),
    referred: g.referred.sort(newestFirst) }))
    .sort((a, b) => b.net - a.net || b.count - a.count || a.name.localeCompare(b.name));
  const thankFrom = asOf ? addDays(asOf, -THANK_DAYS) : '0000-00-00';
  const thank = referred.filter(r => !C[r.id].passed && !(r.by.id && C[r.by.id].passed) && !r.thanked && r.first && r.first >= thankFrom);

  // ---- who to ask for a referral ----
  const sent = {};
  for (const r of referred) if (r.by.id) sent[r.by.id] = (sent[r.by.id] || 0) + 1;
  const askBefore = asOf ? addDays(asOf, -ASK_MIN_DAYS) : '0000-00-00';
  const cbAfter = asOf ? addDays(asOf, -ASK_CB_DAYS) : '9999-99-99';
  const askedSince = addDays(today, -ASK_COOLDOWN_DAYS);
  const years = c => (c.first ? Math.max(0, (t0 - ms(c.first)) / (365.25 * DAY)) : 0);
  // an annuity pays once, so it is named apart: everywhere else "in force" means it pays a residual
  const inForceSaid = (n, a) => [n ? `${n} polic${n === 1 ? 'y' : 'ies'} in force` : '', a ? `${a} annuit${a === 1 ? 'y' : 'ies'}` : ''].filter(Boolean).join(' and ');
  const candidates = clients.filter(c => c.active > 0 && (c.older || c.first && c.first <= askBefore) && !(c.last_cb && c.last_cb >= cbAfter));
  const score = c => (sent[c.id] || 0) * 3 + Math.min(c.active, 4) * 2 + Math.min(years(c), 6) + (c.net > 0 ? Math.log10(1 + c.net) : 0);
  const longDate = iso => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][iso.slice(5, 7) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
  const why = c => [
    sent[c.id] ? `has referred ${sent[c.id]} before` : null,
    c.older ? 'with you from before your statements' : years(c) >= 1 ? `with you ${Math.floor(years(c))} year${Math.floor(years(c)) === 1 ? '' : 's'}` : 'with you since ' + longDate(c.first),
    inForceSaid(c.active - (c.annuities || 0), c.annuities || 0),
  ].filter(Boolean).join(', ');
  const ranked = candidates.map(c => ({ ...brief(c), years: round2(years(c)), referred_before: sent[c.id] || 0,
    lines: [...c.lines], asked: st.asked[c.id] && st.asked[c.id] > askedSince ? st.asked[c.id] : null, why: why(c), score: score(c) }))
    .sort((a, b) => b.score - a.score || b.net - a.net || a.client.localeCompare(b.client));
  const ask = ranked.filter(c => !c.asked).slice(0, MAX_ASK).map(({ score, ...c }) => c);
  const asked = ranked.filter(c => c.asked).sort((a, b) => b.asked.localeCompare(a.asked)).map(({ score, ...c }) => c);

  // ---- households ----
  const groups = {};
  for (const [id, h] of Object.entries(st.hh)) if (C[id]) (groups[h] ||= []).push(C[id]);
  const households = [];
  for (const [hid, mem] of Object.entries(groups)) {
    if (mem.length < 2) continue;
    mem.sort((a, b) => String(a.first || '').localeCompare(String(b.first || '')) || a.client.localeCompare(b.client));
    const gaps = [], lost = [];
    for (const m of mem) {
      if (!m.active) { if (m.lost && mem.some(o => o !== m && o.active)) lost.push({ id: m.id, client: m.client, lines: [...m.ever], ...leftBy(m.rules) }); continue; }
      for (const ln of GAP_LINES) {
        if (m.lines.has(ln)) continue;
        const has = mem.filter(o => o !== m && o.lines.has(ln));
        if (has.length) gaps.push({ id: m.id, client: m.client, line: ln, has: has.map(o => o.client), typical: typical[ln] || null });
      }
    }
    households.push({ id: hid, members: mem.map(m => ({ ...brief(m), lines: GAP_LINES.filter(l => m.lines.has(l)) })),
      net: round2(mem.reduce((s, m) => s + m.net, 0)), residual_annual: round2(mem.reduce((s, m) => s + m.residual_annual, 0)),
      policies: mem.reduce((s, m) => s + m.active, 0), gaps, lost,
      worth: round2(gaps.reduce((s, g) => s + (g.typical || 0), 0)) });
  }
  households.sort((a, b) => (b.gaps.length + b.lost.length > 0) - (a.gaps.length + a.lost.length > 0) || b.worth - a.worth || b.net - a.net);

  // possible households: same last name, first policies written within 30 days, not linked or dismissed
  const bySurname = {};
  for (const c of clients) if (c.surname && c.first && !c.passed) (bySurname[c.surname] ||= []).push(c);
  const pairs = [];
  for (const list of Object.values(bySurname)) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.first.localeCompare(b.first));
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], days = Math.round((ms(b.first) - ms(a.first)) / DAY);
      if (days > PAIR_DAYS) break;
      if (st.hh[a.id] && st.hh[a.id] === st.hh[b.id]) continue;
      const pid = pairId(a.id, b.id);
      if (st.no_pair[pid]) continue;
      pairs.push({ id: pid, a: brief(a), b: brief(b), days });
    }
  }
  pairs.sort((x, y) => x.days - y.days || (y.a.net + y.b.net) - (x.a.net + x.b.net));
  const suggestions = pairs.slice(0, MAX_PAIRS);

  // ---- totals ----
  const refNet = round2(referred.reduce((s, r) => s + r.net, 0));
  const year = (asOf || today).slice(0, 4);
  const newThisYear = clients.filter(c => c.first && c.first.slice(0, 4) === year);
  const totals = {
    clients: clients.length,
    referred: referred.length,
    referred_share: clients.length ? round2(referred.length / clients.length) : 0,
    referrers: referrers.length,
    net: refNet,
    residual_annual: round2(referred.reduce((s, r) => s + r.residual_annual, 0)),
    new_clients_year: newThisYear.length,
    new_referred_year: referred.filter(r => r.first && r.first.slice(0, 4) === year).length,
    year: Number(year),
    to_thank: thank.length,
    to_ask: ask.length,
    households: households.length,
    gaps: households.reduce((s, h) => s + h.gaps.length, 0),
    lost: households.reduce((s, h) => s + h.lost.length, 0),
    gap_worth: round2(households.reduce((s, h) => s + h.worth, 0)),
    suggestions: pairs.length,
  };
  const sources = [...new Set(Object.values(st.by).filter(b => b.s).map(b => b.s))].sort((a, b) => a.localeCompare(b));
  return {
    as_of: asOf, today, totals, typical,
    home: buildHome({ thank, households, ask, suggestions, referrers, referred }),
    clients: clients.map(c => ({ id: c.id, client: c.client })).sort((a, b) => a.client.localeCompare(b.client)),
    sources, referrers, referred, thank, ask, asked, households, suggestions,
    // the client page: who referred them, who they referred, their household
    by_client: Object.fromEntries(clients.filter(c => st.by[c.id] || sent[c.id] || st.hh[c.id]).map(c => [c.id, {
      by: (referred.find(r => r.id === c.id) || {}).by || null,
      sent: referred.filter(r => r.by.id === c.id).map(r => ({ id: r.id, client: r.client })),
      household: (households.find(h => h.members.some(m => m.id === c.id)) || {}).id || null,
    }])),
    state: st,
  };
}

// ---- Home: the few referral and household calls most worth making now ----
// One short list for the Home card, mixed so it isn't all one kind: a thank-you (newest referral first; one call
// thanks a referrer for everyone they sent), a household member to cover (the lines that usually pay the most
// first; then a win-back), a client to ask (best first), and only then a possible household to confirm. Each
// person shows once (a referrer to thank is not also listed to ask: thank them first). Plus the source that has earned you the most.
const HOME_MAX = 3;
function buildHome(o, max) {
  max = max > 0 ? Math.floor(max) : HOME_MAX;
  const thanks = [], byRef = {};
  for (const r of o.thank) {          // newest first already
    const key = r.by.is_client ? 'c:' + r.by.id : 's:' + r.by.name.toUpperCase();
    let t = byRef[key];
    if (!t) thanks.push(t = byRef[key] = { kind: 'thank', key, by: r.by, referred: [], net: 0 });
    t.referred.push({ id: r.id, client: r.client, first: r.first });
    t.net = round2(t.net + r.net);
  }
  const cover = [], winback = [];
  for (const h of o.households) {
    const mine = {};
    for (const g of h.gaps) {
      const m = (mine[g.id] ||= { kind: 'gap', key: 'c:' + g.id, household: h.id, id: g.id, client: g.client, lines: [], has: [], worth: 0 });
      m.lines.push(g.line);
      for (const x of g.has) if (!m.has.includes(x)) m.has.push(x);
      m.worth = round2(m.worth + (g.typical || 0));
    }
    cover.push(...Object.values(mine));
    for (const l of h.lost) if (!l.rule) winback.push({ kind: 'winback', key: 'c:' + l.id, household: h.id, id: l.id, client: l.client, lines: l.lines,
      has: h.members.filter(m => m.id !== l.id && m.active).map(m => m.client), worth: 0 });
  }
  cover.sort((a, b) => b.worth - a.worth || b.lines.length - a.lines.length || a.client.localeCompare(b.client));
  // thank a referrer before asking them again
  const asks = o.ask.filter(a => !byRef['c:' + a.id]).map(a => ({ kind: 'ask', key: 'c:' + a.id, id: a.id, client: a.client, why: a.why, referred_before: a.referred_before,
    net: a.net, years: a.years }));
  const pairs = o.suggestions.map(p => ({ kind: 'pair', key: 'p:' + p.id, keys: ['c:' + p.a.id, 'c:' + p.b.id], id: p.id,
    a: { id: p.a.id, client: p.a.client }, b: { id: p.b.id, client: p.b.client }, days: p.days }));
  const queues = [thanks, cover.concat(winback), asks], seen = new Set(), calls = [];
  const take = q => { while (q.length) { const c = q.shift(); const ks = c.keys || [c.key];
    if (ks.some(k => seen.has(k))) continue; ks.forEach(k => seen.add(k)); return c; } return null; };
  for (let more = true; more && calls.length < max;) {
    more = false;
    for (const q of queues) { if (calls.length >= max) break; const c = take(q); if (c) { calls.push(c); more = true; } }
  }
  while (calls.length < max) { const c = take(pairs); if (!c) break; calls.push(c); }
  const top = o.referrers.find(r => r.net > 0) || null;
  return {
    calls: calls.map(({ key, keys, ...c }) => c),
    counts: { thank: o.thank.length, cover: cover.length + winback.length, ask: o.ask.length, pairs: o.suggestions.length },
    top: top && { id: top.id, name: top.name, is_client: top.is_client, count: top.count, net: top.net, residual_annual: top.residual_annual },
    noted: o.referred.length > 0 || o.households.length > 0,
  };
}

module.exports = { buildReferrals, buildHome, applyAction, sanitizeState, isEmptyState, clientId, pairId, cleanSource, annualResidual,
  THANK_DAYS, ASK_MIN_DAYS, ASK_COOLDOWN_DAYS, PAIR_DAYS, GAP_LINES, MAX_HOUSEHOLD, HOME_MAX };
