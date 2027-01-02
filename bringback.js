'use strict';
// Everything typed into Roost or HiStak, as one file inside the export ZIP (Backup/settings.json), and back again: on a
// new computer, or after something went wrong. The statements and the photos of receipts are in the ZIP as themselves.
// The two apps keep the same sections in different places (Roost: inside the profile; HiStak: beside it), so the file has
// one shape and either app reads the other's. The same file in Roost and HiStak.
const NAME = 'Backup/settings.json', RECORDS = 'Backup/statements.json', WHAT = 'roost-histak-settings', V = 1;
const SECTIONS = ['apps', 'costs', 'disputes', 'followups', 'lapses', 'lists', 'newclients', 'plan', 'prospects', 'ready', 'referrals', 'reviews', 'soa', 't65', 'todos', 'touch', 'trueups'];
const TIDY = { apps: require('./apps.js'), costs: require('./costs.js'), disputes: require('./disputes.js'), followups: require('./followups.js'), lapses: require('./lapses.js'), lists: require('./lists.js'),
  newclients: require('./newclients.js'), plan: require('./plan.js'), prospects: require('./prospects.js'), ready: require('./ready.js'), referrals: require('./referrals.js'), reviews: require('./reviews.js'),
  soa: require('./soa.js'), t65: require('./t65.js'), todos: require('./todos.js'), touch: require('./touch.js'), trueups: require('./trueups.js') };
const LISTS = ['carrier_map', 'downline_include', 'downline_exclude', 'dismissed_gaps', 'set_aside', 'same_people', 'no_pay', 'contract'], BOXES = ['goals', 'expenses', 'downline_parents', 'annuities'], BESIDE = ['season_targets', 'onboarding'];

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const refuse = m => { const e = new Error(m); e.plain = true; throw e; };
// Plain values only, however the file was made: no field that means something to JavaScript itself, nothing endless.
function plain(v, deep = 0) {
  if (deep > 12) return undefined;
  if (Array.isArray(v)) return v.slice(0, 20000).map(x => plain(x, deep + 1)).filter(x => x !== undefined);
  if (isObj(v)) { const o = {}; for (const [k, x] of Object.entries(v)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; const y = plain(x, deep + 1); if (y !== undefined) o[k] = y; } return o; }
  return typeof v === 'string' ? v.slice(0, 5000) : typeof v === 'boolean' || v === null || Number.isFinite(v) ? v : undefined;
}
const some = v => (Array.isArray(v) ? v.length > 0 : isObj(v) ? Object.keys(v).length > 0 : v !== undefined && v !== null);

// Tax payments marked paid: Roost has { 2026: { 1: 500 } }, HiStak { 2026: { q1: { amount: 500, at: day } } }. The file has HiStak's, which says more.
function paidOut(p) {
  const out = {};
  for (const [y, row] of Object.entries(isObj(p) ? p : {})) for (const [q, v] of Object.entries(isObj(row) ? row : {})) {
    const m = /^q?([1-4])$/.exec(q), amount = Number(isObj(v) ? v.amount : v); if (!/^\d{4}$/.test(y) || !m || !(amount > 0)) continue;
    (out[y] = out[y] || {})['q' + m[1]] = { amount, at: isObj(v) && v.at ? v.at : null };
  }
  return out;
}
const paidIn = p => Object.fromEntries(Object.entries(paidOut(p)).map(([y, row]) => [y, Object.fromEntries(Object.entries(row).map(([q, v]) => [q.slice(1), v.amount]))]));

/** What was typed, out of an app's settings. Never a key, a folder or an address: only what is named here. */
function take(cfg, app) {
  const c = isObj(cfg) ? cfg : {}, prof = isObj(c.profile) ? c.profile : {}, at = app === 'Roost' ? prof : c, out = {}, put = (k, v) => { if (some(v)) out[k] = plain(v); };
  for (const k of [...LISTS, ...BOXES]) put(k, c[k]);
  if (c.ma_reclass !== undefined) put('ma_reclass', c.ma_reclass);
  for (const k of [...SECTIONS, ...BESIDE]) put(k, at[k]);
  const own = {}; for (const [k, v] of Object.entries(prof)) if (!SECTIONS.includes(k) && !BESIDE.includes(k) && k !== 'tax') own[k] = v;
  put('profile', own);
  const { form1099, est_paid, ...tax } = isObj(prof.tax) ? prof.tax : {};
  put('tax', tax); put('form1099', app === 'Roost' ? form1099 : c.form1099); put('tax_paid', paidOut(app === 'Roost' ? est_paid : c.tax_paid));
  return out;
}
const pack = (cfg, app, day) => ({ what: WHAT, v: V, app, made: day, settings: take(cfg, app) });

/** A file read back: checked and tidied, each section by the rules of its own page. Throws in plain words. */
function open(o) {
  if (!isObj(o) || o.what !== WHAT || !isObj(o.settings)) refuse('That file isn’t a copy made by Roost or HiStak.');
  if (!(o.v <= V)) refuse('That copy was made by a newer version. Update this app first, then bring it back.');
  const s = plain(o.settings), out = {}, keep = (k, v) => { if (some(v)) out[k] = v; };
  for (const k of LISTS) if (Array.isArray(s[k])) keep(k, s[k]);
  for (const k of [...BOXES, ...BESIDE, 'profile', 'tax', 'form1099']) if (isObj(s[k])) keep(k, s[k]);
  if (s.ma_reclass !== undefined) out.ma_reclass = s.ma_reclass;
  for (const k of SECTIONS) if (isObj(s[k])) { const st = TIDY[k].sanitizeState(s[k]); if (!(TIDY[k].isEmptyState && TIDY[k].isEmptyState(st))) keep(k, st); }
  keep('tax_paid', paidOut(s.tax_paid));
  return { app: o.app === 'HiStak' ? 'HiStak' : 'Roost', made: /^\d{4}-\d{2}-\d{2}$/.test(o.made) ? o.made : null, settings: out };
}

/** Into an app's settings, in place of what was typed there. Everything else in them stays. */
function put(cfg, settings, app) {
  for (const k of [...LISTS, ...BOXES, 'ma_reclass']) if (settings[k] !== undefined) cfg[k] = plain(settings[k]); else delete cfg[k];
  const prof = plain(settings.profile || {}), at = app === 'Roost' ? prof : cfg, tax = plain(settings.tax || {});
  for (const k of [...SECTIONS, ...BESIDE]) if (settings[k] !== undefined) at[k] = plain(settings[k]); else delete at[k];
  const set = (o, k, v) => { if (some(v)) o[k] = plain(v); else delete o[k]; };
  if (app === 'Roost') { set(tax, 'form1099', settings.form1099); set(tax, 'est_paid', paidIn(settings.tax_paid)); }
  else { set(cfg, 'form1099', settings.form1099); set(cfg, 'tax_paid', settings.tax_paid); }
  set(prof, 'tax', tax); set(cfg, 'profile', prof);
  return cfg;
}

// How much is in it, in words an agent would use: [[9, 'to-do', 'to-dos'], ...], only what there is some of.
const size = v => (Array.isArray(v) ? v.length : isObj(v) ? Object.keys(v).length : 0);
function counts(s) {
  const n = (k, f) => size(isObj(s[k]) || Array.isArray(s[k]) ? (f ? s[k][f] : s[k]) : null);
  return [[n('todos', 'i'), 'to-do', 'to-dos'], [n('prospects', 'items'), 'prospect', 'prospects'], [n('apps', 'a'), 'application', 'applications'], [n('costs', 'items'), 'drive or cost', 'drives and costs'],
    [n('t65', 'items'), 'person turning 65', 'people turning 65'], [n('soa', 's'), 'Scope of Appointment', 'Scopes of Appointment'], [n('lists', 'l'), 'client list', 'client lists'], [n('disputes', 'items'), 'dispute', 'disputes'],
    [n('ready', 'items'), 'certification or license', 'certifications and licenses'], [n('reviews', 'c'), 'client reviewed', 'clients reviewed'], [n('touch', 'c'), 'birthday or card', 'birthdays and cards'],
    [n('goals'), 'year with a goal', 'years with a goal']].filter(x => x[0] > 0);
}

/**
 * One request from the page. { file, look: true } says what is in it and what is here; { file } puts it in place and
 * answers with what was here before (`was`, a file of the same kind), which is how it is undone.
 * cfg is changed; check(cfg) must be able to work out the pages from it, or nothing is kept.
 */
function answer(cfg, o, app, day, check) {
  const f = open(o && o.file), was = pack(cfg, app, day);
  if (o.look) return { status: 'ok', app: f.app, made: f.made, has: counts(f.settings), here: counts(was.settings), any: some(f.settings), any_here: some(was.settings) };
  put(cfg, f.settings, app);
  try { check(cfg); } catch (e) { refuse('Something in that copy can’t be read, so nothing was changed.'); }
  return { status: 'ok', made: f.made, was };
}
module.exports = { NAME, RECORDS, SECTIONS, pack, open, put, take, counts, answer };
