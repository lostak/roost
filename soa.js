'use strict';
// ---- Scope of Appointment: who has signed one, until when it's good, and who still needs one ----------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Before an agent talks with someone about Medicare Advantage or Part D, that person agrees to what will be discussed:
// the Scope of Appointment (42 CFR 422.2264 and 423.2264). The rules this follows, as of the 2027 plan year (marketing
// from Oct 1 2026):
//   - it is completed before the plan discussion starts; the 48-hour wait after signing is gone
//   - it is good for 12 months from the day the person signed
//   - it covers the products it names: another product needs a new one, and one that names a plan year is for that year
//   - in person it's in writing (signed on paper or on a screen); by phone a recording will do
//   - it's kept for 10 years
// The form itself stays where the agent keeps it (their FMO's e-sign tool, a folder): this is the log of them, checked
// against what's coming up: a review booked or a call back due with a client who has Medicare Advantage or Part D, a
// prospect's next step, a Turning 65 appointment. The ones with no scope on file good for that day are listed first.
//
// Saved state: { n: next number, s: { s1: { c?: client id, nm?: name, d: signed, p: 'ma pdp', h: how, y?: plan year,
//   w?: where it's kept } } }. A client on the statements is a short opaque id (the same hash of the name as reviews.js
// and touch.js); someone not on them yet is kept by the name typed, and joined to their client once a statement has one.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const SOON_DAYS = 45;         // running out: time to have the next one signed
const AHEAD_DAYS = 60;        // appointments this far ahead are checked
const KEEP_YEARS = 10;
const MAX_ITEMS = 5000, NAME_MAX = 80, WHERE_MAX = 120, NEEDS_MAX = 200;
const ID_RE = /^s[1-9]\d{0,5}$/, KEY_RE = /^[a-f0-9]{12}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRODUCTS = { ma: 'Medicare Advantage', pdp: 'Part D', ms: 'Medicare Supplement', dv: 'Dental, vision, hearing', hosp: 'Hospital indemnity' };
const HOW = { esign: 'On a screen', paper: 'On paper', call: 'Recording' };
const STATUS = { ok: 'Good', soon: 'Runs out soon', out: 'Ran out' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const ms = d => Date.parse(d + 'T00:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);
const addDays = (d, n) => iso(ms(d) + n * DAY);
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const todayISO = () => { const d = new Date(); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };   // the day here, not in UTC
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const arr = a => (Array.isArray(a) ? a : []);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && iso(ms(s)) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const short = d => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}, ${d.slice(0, 4)}`;
function need(cond, msg) { if (!cond) throw new Error(msg); }
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the same scheme, and the same client id, as touch.js).
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const clientId = name => { const s = 'client|' + normName(name); return hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9)); };
// The words of a name in any order, initials left out: "Alice M Sample" is the statements' "SAMPLE, ALICE".
const nameKey = s => [...new Set(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(w => w.length > 1))].sort().join(' ');
const cap = w => w.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function plainName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' '), i = s.indexOf(',');
  return cap(i >= 0 ? (s.slice(i + 1).trim() + ' ' + s.slice(0, i).trim()).trim() : s);
}

// The same day n years on; Feb 29 gives Feb 28 in a year without one.
function addYears(d, n) {
  const y = Number(d.slice(0, 4)) + n, x = `${y}${d.slice(4)}`;
  return validDate(x) ? x : `${y}-02-28`;
}
/** The last day a scope signed on d is good for: 12 months, the day of signing the first of them. One that names a plan
 *  year stops at that year's end. (Signed Feb 29: through Feb 28.) */
function goodThrough(d, year) {
  const y = addYears(d, 1), t = d.slice(5) === '02-29' ? y : addDays(y, -1);
  const end = year ? `${year}-12-31` : '';
  return end && end < t ? end : t;
}

// ---- saved state ----
const products = v => Object.keys(PRODUCTS).filter(k => (Array.isArray(v) ? v : String(v || '').split(' ')).includes(k));
function sanitizeItem(v) {
  if (!isObj(v) || !validDate(v.d)) return null;
  const p = products(v.p); if (!p.length) return null;
  const o = {};
  if (KEY_RE.test(String(v.c || ''))) o.c = v.c; else { const nm = cleanText(v.nm, NAME_MAX); if (!nameKey(nm)) return null; o.nm = nm; }
  o.d = v.d; o.p = p.join(' ');
  o.h = own(HOW, String(v.h)) ? String(v.h) : 'esign';
  if (Number.isInteger(v.y) && v.y >= 2015 && v.y <= 2100) o.y = v.y;
  const w = cleanText(v.w, WHERE_MAX); if (w) o.w = w;
  return o;
}
function sanitizeState(state) {
  const out = { n: 1, s: {} };
  if (!isObj(state)) return out;
  let top = 0, k = 0;
  const src = isObj(state.s) ? state.s : {};
  for (const id of Object.keys(src)) {
    if (k >= MAX_ITEMS) break;
    if (!ID_RE.test(id) || !own(src, id)) continue;
    const it = sanitizeItem(src[id]); if (!it) continue;
    out.s[id] = it; k++; top = Math.max(top, Number(id.slice(1)));
  }
  const n = Math.floor(Number(state.n));
  out.n = Math.max(top + 1, isFinite(n) && n > 0 && n < 1e6 ? n : 1);
  return out;
}
const isEmptyState = st => !isObj(st) || !isObj(st.s) || !Object.keys(st.s).length;

/**
 * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
 *   add      {c | nm, d, p: ['ma', ...], h, y?, w?}   one signed
 *   edit     {id, ...the same fields}                 only what's sent changes ('' clears y and w)
 *   remove   {id}
 *   restore  {id, rec}                                Undo: put it back as it was
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  const fields = (it, adding) => {
    if (adding || own(o, 'c') || own(o, 'nm')) {
      delete it.c; delete it.nm;
      if (o.c != null && o.c !== '') { need(KEY_RE.test(String(o.c)), 'pick the client'); it.c = String(o.c); }
      else { const nm = cleanText(o.nm, NAME_MAX); need(nameKey(nm), 'say who signed it'); it.nm = nm; }
    }
    if (adding || own(o, 'd')) { need(validDate(o.d) && o.d >= '2015-01-01', 'pick the day they signed'); need(o.d <= today, 'the day they signed can’t be in the future'); it.d = o.d; }
    if (adding || own(o, 'p')) { const p = products(o.p); need(p.length, 'pick what it covers'); it.p = p.join(' '); }
    if (adding || own(o, 'h')) { need(own(HOW, String(o.h)), 'pick how they signed'); it.h = String(o.h); }
    if (own(o, 'y')) { if (o.y == null || o.y === '') delete it.y; else { const y = Number(o.y); need(Number.isInteger(y) && y >= 2015 && y <= Number(today.slice(0, 4)) + 2, 'pick the plan year'); it.y = y; } }
    if (it.y) need(it.d <= `${it.y}-12-31`, 'that plan year was over when they signed');
    if (own(o, 'w')) { const w = cleanText(o.w, WHERE_MAX); if (w) it.w = w; else delete it.w; }
  };
  if (action === 'add') {
    need(Object.keys(st.s).length < MAX_ITEMS, `at most ${MAX_ITEMS} on file: remove some old ones first`);
    const it = {}; fields(it, true);
    const id = 's' + st.n; st.s[id] = it; st.n++;
    return { state: sanitizeState(st), id };
  }
  const id = String(o.id || ''); need(ID_RE.test(id), 'pick one on the list');
  if (action === 'restore') {
    need(Number(id.slice(1)) < st.n, 'nothing to put back');
    const it = sanitizeItem(o.rec); need(it, 'nothing to put back');
    st.s[id] = it; return { state: sanitizeState(st), id };
  }
  const it = st.s[id]; need(it, 'that one is gone');
  if (action === 'remove') { delete st.s[id]; return { state: sanitizeState(st), id }; }
  need(action === 'edit', 'unknown action');
  fields(it, false);
  return { state: sanitizeState(st), id };
}

/**
 * The log for the page. names: every client's name on the statements. opts: { today, reviews, prospects, t65 } (the
 * built sections, for what's coming up).
 *   items   every scope, the newest signed first: { id, name, client, signed, through, keep_until, days_left, status,
 *           old (a newer one covers the same products), products, products_label, how_label, year, where, raw }
 *   needs   what's coming up with no scope good for its day: { src, ref, name, client, cid, date, what, want, why, why_text }
 *   clients { client's name: their newest scope still good, else their newest }
 *   missing { 'review|<id>': true } for the Agenda, once the agent keeps the log (at least one on file)
 */
function buildSoa(state, names, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO(), st = sanitizeState(state);
  const byId = new Map(), byKey = new Map();
  for (const n of names || []) {
    if (!n) continue;
    byId.set(clientId(n), n);
    const k = nameKey(n); if (k) byKey.set(k, byKey.has(k) && byKey.get(k) !== n ? null : n);   // two clients with the same words: neither
  }
  const clientOf = name => (name ? byKey.get(nameKey(name)) || null : null);
  const personKey = (client, cid, name) => (client ? 'c' + clientId(client) : cid ? 'c' + cid : 'n' + nameKey(name));

  const items = [], people = new Map();
  for (const [id, it] of Object.entries(st.s)) {
    const client = it.c ? byId.get(it.c) || null : clientOf(it.nm);
    const p = products(it.p), through = goodThrough(it.d, it.y), left = days(today, through);
    const row = { id, name: client ? plainName(client) : it.nm || 'A client no longer on your statements', client, signed: it.d, through, keep_until: addYears(it.d, KEEP_YEARS), days_left: left,
      status: left < 0 ? 'out' : left <= SOON_DAYS ? 'soon' : 'ok', old: false, products: p, products_label: p.map(k => PRODUCTS[k]).join(', '), how: it.h, how_label: HOW[it.h], year: it.y || null, where: it.w || '', raw: it };
    row.status_label = STATUS[row.status];
    items.push(row);
    const k = personKey(client, it.c, it.nm); if (!people.has(k)) people.set(k, []); people.get(k).push(row);
  }
  const num = r => Number(r.id.slice(1));
  const newest = (a, b) => (a.signed < b.signed ? 1 : a.signed > b.signed ? -1 : num(b) - num(a));
  items.sort(newest);
  const clients = {};
  let good = 0, soon = 0, out = 0;
  for (const list of people.values()) {
    list.sort(newest);
    list.forEach((r, i) => { r.old = list.some((x, j) => j < i && x.through >= r.through && r.products.every(k => x.products.includes(k))); });
    const now = list.filter(r => r.status !== 'out');
    if (now.length) good++; else out++;
    if (list.some(r => r.status === 'soon' && !r.old)) soon++;
    const show = now[0] || list[0];
    if (show.client) clients[show.client] = { id: show.id, status: show.status, through: show.through, signed: show.signed, products_label: show.products_label };
  }

  // ---- what's coming up ----
  const needs = [], missing = {}, to = addDays(today, AHEAD_DAYS);
  const check = (src, ref, name, client, date, what, want) => {
    if (date && date > to) return;
    const day = date && date > today ? date : today, list = people.get(personKey(client, null, name)) || [];
    const onDay = list.filter(r => r.signed <= day && r.through >= day);
    if (onDay.some(r => want.some(k => r.products.includes(k)))) return;
    if (items.length) missing[`${src}|${ref}`] = true;
    const last = list[0], wants = want.map(k => PRODUCTS[k]).join(' or ');
    const why = !last ? 'none' : onDay.length ? 'product' : last.through < today ? 'ranout' : 'before';
    needs.push({ src, ref, name: client ? plainName(client) : name, client: client || null, cid: client ? clientId(client) : null, date: date || null, late: !!date && date < today, what, want, why,
      why_text: why === 'none' ? 'None on file' : why === 'product' ? `Theirs doesn’t cover ${wants}` : why === 'ranout' ? `Theirs ran out ${short(last.through)}` : `Theirs runs out ${short(last.through)}, before then` });
  };
  for (const c of arr((opts.reviews || {}).clients)) {
    if ((c.status !== 'booked' && c.status !== 'callback') || !c.on) continue;
    const L = arr(c.lines).join(' '), want = [/Medicare Advantage/.test(L) && 'ma', /Part D/.test(L) && 'pdp'].filter(Boolean);
    if (want.length) check('review', c.id, c.client, c.client, c.on, c.status === 'booked' ? 'Annual review' : 'Call back about their review', want);
  }
  for (const p of arr((opts.prospects || {}).people)) {
    if (!p.open || !p.next || p.stage === 'app' || (p.line && p.line !== 'ma' && p.line !== 'pdp')) continue;
    check('prospect', p.id, p.name, clientOf(p.name), p.next, p.step || 'Next step', p.line ? [p.line] : ['ma', 'pdp']);
  }
  for (const p of arr((opts.t65 || {}).people)) {
    if (p.stage !== 'appt' || p.plan === 'ms' || p.plan === 'other') continue;
    check('t65', p.id, p.name, clientOf(p.name), null, 'Turning 65 appointment', p.plan === 'ma' ? ['ma'] : p.plan === 'pdp' || p.plan === 'mspd' ? ['pdp'] : ['ma', 'pdp']);
  }
  // one row for a person who is on two of the lists (a Turning 65 person who is a prospect too): the soonest
  const row = new Set();
  needs.sort((a, b) => ((a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const list = needs.filter(n => { const k = personKey(n.client, null, n.name); return row.has(k) ? false : !!row.add(k); });
  return { today, items, needs: list.slice(0, NEEDS_MAX), missing, clients, products: PRODUCTS, how: HOW,
    totals: { on_file: items.length, people: people.size, good, soon, out, need: list.length } };
}

module.exports = { buildSoa, applyAction, sanitizeState, isEmptyState, goodThrough, addYears, clientId, nameKey, PRODUCTS, HOW, STATUS, SOON_DAYS, AHEAD_DAYS, KEEP_YEARS, NAME_MAX, WHERE_MAX };
