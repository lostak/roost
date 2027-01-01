'use strict';
// ---- Applications: every application you write, and whether its commission came in --------------------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// A statement only shows what a carrier paid. An application the carrier never paid on (lost in underwriting, never
// issued, paid to the wrong writing number) shows nowhere, so the agent never knows to ask. This keeps the agent's own
// log of what they wrote (the client, the carrier, the line, the day written and the day it takes effect) and matches
// each application to its first commission on the statements:
//   paid      a policy for that client, carrier and line whose first commission came after the day it was written
//   short     paid, but the advance is under 90% of what the agent said to expect, or (with nothing typed) under 60% of
//             what this carrier usually pays the agent for this line (the median advance on their statements over the
//             last two years: a like-plan Medicare Advantage change paying the renewal rate is about half, so it shows)
//   cb        paid, then charged back
//   waiting   no commission yet, and not due: due 45 days after it takes effect (at least 30 after it was written)
//   late      no commission by the due day, as of the newest statement
//   none      it pays no commission: the agent said so (0 as the expected commission), or its carrier ended commissions on the
//             line (nopay.js) before it takes effect; nothing is expected and it is never late
//   out       the agent marked it not going ahead (withdrawn, declined, not issued, logged twice)
// A client already on the statements is matched by a coded id; a new client by the words of their name, in any order
// (initials left out), as Prospects matches a win. When the carrier's name on the statement differs from the one typed,
// or the line does, the same client's new policies are offered to link by hand. "Paid in full" accepts a short payment
// as right (a renewal-rate plan change, a partial year).
// By month and carrier: the applications taking effect each month, what was expected and what was paid, and the
// shortfall (not paid when due, or paid short): what to ask each carrier (or the FMO) about.
//
// Saved state: { n: next number, a: { a1: { c?: client id, nm?: a new client's name, car: carrier, f: line,
//   w: written, e?: takes effect, x?: expected, z?: 1 (pays none), out?: reason, ok?: 1, lk?: policy key, note? } } }.
// A client on the statements is a short opaque id (the same hash of the name as reviews.js and touch.js) and a policy
// a short opaque key (the same as disputes.js), so neither a book client's name nor a policy number sits in the state;
// a new client's name is kept as typed (as Prospects keeps it), trimmed and length-capped.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const PAY_DAYS = 45;          // the first commission is due this long after the policy takes effect
const MIN_DAYS = 30;          // ... and never sooner than this after it was written
const EARLY_DAYS = 14;        // a commission this long before the day typed still matches (a date typed a little late)
const CLOSE = 0.9;            // paid under 90% of what you said to expect: short
const LOW = 0.6;              // paid under 60% of the carrier's usual advance for the line: short
const TYPICAL_DAYS = 730;     // the usual advance: from policies first paid in the last two years
const TYPICAL_MIN = 2;        // at least this many for a carrier's own figure; the line across carriers needs 3
const NAME_HITS = 8;          // a new client's name that fits more of the book's clients than this is too common to match
const MAX_APPS = 3000, NOTE_MAX = 200, NAME_MAX = 80, CAR_MAX = 60, HOME_MAX = 4, MONTHS_MAX = 24, MAYBE_MAX = 3;
const ID_RE = /^a[1-9]\d{0,5}$/;
const KEY_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LINES = { ma: 'Medicare Advantage', pdp: 'Part D (PDP)', ms: 'Med Supp', dv: 'Dental / Vision', hosp: 'Hospital / Supplemental',
  life: 'Life / Final Expense', ann: 'Annuity' };
const LINE_KEY = Object.fromEntries(Object.entries(LINES).map(([k, v]) => [v, k]));
const OUTS = { withdrawn: 'Withdrawn by the client', declined: 'Declined by the carrier', not_issued: 'Not issued', duplicate: 'Logged twice',
  other: 'Not going ahead' };
const STATUS = { late: 'Not paid', short: 'Paid short', cb: 'Charged back', waiting: 'Waiting', paid: 'Paid', none: 'Pays none', out: 'Not going ahead' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const normCar = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normPolicy = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const idNum = id => Number(String(id).slice(1));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the same scheme as reviews.js, touch.js and disputes.js):
// the same on the server, the desktop and a phone.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
// The same id as reviews.js and touch.js, and the same policy key as disputes.js.
const clientId = name => hash12('client|' + normName(name));
const policyKey = policy => { const p = normPolicy(policy); return p ? hash12('policy|' + p) : ''; };

// "SAMPLE, ALICE M" -> "Alice M Sample"; a name without a comma is kept in its order. Each word capitalised.
const cap = w => w.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function plainName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  const i = s.indexOf(',');
  return cap(i >= 0 ? (s.slice(i + 1).trim() + ' ' + s.slice(0, i).trim()).trim() : s);
}
// A name's words for matching: any order, accents, punctuation and initials left out.
const nameToks = s => [...new Set(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(w => w.length > 1))].sort();
// Two names are the same person: the same words, or (two words or more each) every word of one in the other.
function sameName(a, b) {
  const x = Array.isArray(a) ? a : nameToks(a), y = Array.isArray(b) ? b : nameToks(b);
  if (!x.length || !y.length) return false;
  if (x.join(' ') === y.join(' ')) return true;
  return x.length >= 2 && y.length >= 2 && (x.every(w => y.includes(w)) || y.every(w => x.includes(w)));
}
// Two carrier names are the same carrier: equal once punctuation and case are dropped, or one starts the other
// ("Humana" and "Humana Inc"), four letters at least.
function sameCarrier(a, b) {
  const x = normCar(a), y = normCar(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 4 && l.startsWith(s);
}
const firstOfNext = iso => { const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };
// The day an application takes effect when none is typed: Medicare Advantage and Part D written in AEP (Oct 15 - Dec 7)
// on Jan 1; anything else on the first of the next month (OEP, a special period, a Supplement, the other lines).
function defaultEffective(f, w) {
  if (!validDate(w)) return null;
  const md = w.slice(5);
  if ((f === 'ma' || f === 'pdp') && md >= '10-15' && md <= '12-07') return `${Number(w.slice(0, 4)) + 1}-01-01`;
  return firstOfNext(w);
}
// The day its first commission is due: 45 days after it takes effect, and at least 30 after it was written.
function dueDate(w, e) {
  const a = addDays(e, PAY_DAYS), b = addDays(w, MIN_DAYS);
  return a > b ? a : b;
}
const monthLabel = ym => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

// ---- saved state ----
function sanitizeRecord(r) {
  if (!isObj(r)) return null;
  const o = {};
  if (KEY_RE.test(String(r.c || ''))) o.c = String(r.c);
  else { const nm = cleanText(r.nm, NAME_MAX); if (/\p{L}/u.test(nm)) o.nm = nm; }
  const car = cleanText(r.car, CAR_MAX);
  if ((!o.c && !o.nm) || !car || !own(LINES, String(r.f)) || !validDate(r.w)) return null;
  o.car = car; o.f = String(r.f); o.w = r.w;
  if (validDate(r.e) && r.e >= addDays(r.w, -62) && r.e <= addDays(r.w, 400)) o.e = r.e;
  const x = Number(r.x);
  if (r.x != null && r.x !== '' && isFinite(x) && x > 0 && x <= 1e5) o.x = round2(x);
  else if (r.z === 1 || r.z === true) o.z = 1;
  if (own(OUTS, String(r.out))) o.out = String(r.out);
  if (r.ok === 1 || r.ok === true) o.ok = 1;
  if (KEY_RE.test(String(r.lk || ''))) o.lk = String(r.lk);
  const note = cleanText(r.note, NOTE_MAX); if (note) o.note = note;
  return o;
}
function sanitizeState(state) {
  const out = { n: 1, a: {} };
  if (!isObj(state)) return out;
  const keep = [];
  if (isObj(state.a)) for (const k of Object.keys(state.a)) {
    if (!ID_RE.test(k) || !own(state.a, k)) continue;
    const r = sanitizeRecord(state.a[k]); if (r) keep.push([k, r]);
  }
  // years of applications: keep the newest written
  if (keep.length > MAX_APPS) keep.sort((a, b) => (a[1].w > b[1].w ? -1 : a[1].w < b[1].w ? 1 : idNum(b[0]) - idNum(a[0]))).splice(MAX_APPS);
  keep.sort((a, b) => idNum(a[0]) - idNum(b[0]));
  for (const [k, r] of keep) out.a[k] = r;
  const top = keep.reduce((m, [k]) => Math.max(m, idNum(k)), 0);
  const n = Number(state.n);
  out.n = Math.max(top + 1, Number.isInteger(n) && n > 0 && n < 1e6 ? n : 1);
  return out;
}
const isEmptyState = st => !st || !isObj(st.a) || !Object.keys(st.a).length;
function need(cond, msg) { if (!cond) throw new Error(msg); }

// The fields of an application from the agent (add and edit).
function readFields(o, today, prev) {
  const r = Object.assign({}, prev || {});
  delete r.c; delete r.nm;
  if (o.c != null && o.c !== '') { need(KEY_RE.test(String(o.c)), 'invalid client id'); r.c = String(o.c); }
  else if (o.client != null && o.client !== '') { const nm = cleanText(o.client, 120); need(nm, 'pick the client'); r.c = clientId(nm); }
  else { const nm = cleanText(o.nm, NAME_MAX); need(/\p{L}/u.test(nm), 'who is the application for?'); r.nm = nm; }
  const car = cleanText(o.car, CAR_MAX); need(car, 'which carrier?'); r.car = car;
  need(own(LINES, String(o.f)), 'which line of business?'); r.f = String(o.f);
  need(validDate(o.w), 'the day it was written must be a date'); need(o.w >= '2000-01-01', 'the day it was written must be a date');
  need(o.w <= today, 'the day it was written can’t be in the future'); r.w = o.w;
  delete r.e;
  if (o.e != null && o.e !== '') {
    need(validDate(o.e), 'the day it takes effect must be a date');
    need(o.e >= addDays(o.w, -62) && o.e <= addDays(o.w, 400), 'it takes effect within a year of being written');
    if (o.e !== defaultEffective(r.f, r.w)) r.e = o.e;
  }
  delete r.x; delete r.z;
  if (o.x != null && o.x !== '') { const x = Number(o.x); need(isFinite(x) && x >= 0 && x <= 1e5, 'the expected commission is an amount up to $100,000'); if (round2(x) > 0) r.x = round2(x); else r.z = 1; }
  delete r.note;
  const note = cleanText(o.note, NOTE_MAX); if (note) r.note = note;
  return r;
}

/**
 * Apply one change from the agent (returns { state, id? } with a new, tidied state; throws on bad input).
 *   add       {c (client id) | client (a name on the statements) | nm (a new client), car, f, w, e?, x?, note?}
 *   edit      {id, the same fields}         a lost match by hand (lk) is kept; a "Paid in full" is not (it was for the old figures)
 *   out       {id, why}                     not going ahead (why: a key of OUTS), or back on the list (why: '')
 *   ok        {id, v}                       paid in full (v true): a short payment accepted as right; or not (v false)
 *   none      {id, v}                       it pays no commission (v true), or it should pay (v false)
 *   link      {id, lk}                      matched by hand to a policy (its key), or not (lk: '')
 *   remove    {id}
 *   restore   {id, rec}                     Undo: put an application back as it was (rec null removes it)
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  if (action === 'add') {
    need(Object.keys(st.a).length < MAX_APPS, `at most ${MAX_APPS} applications`);
    const r = sanitizeRecord(readFields(o, today));
    need(r, 'that application can’t be saved');
    const id = 'a' + st.n; st.n++; st.a[id] = r;
    return { state: sanitizeState(st), id };
  }
  const id = String(o.id || '');
  need(ID_RE.test(id), 'invalid application');
  if (action === 'restore') {
    const r = o.rec == null ? null : sanitizeRecord(o.rec);
    need(o.rec == null || r, 'that application can’t be put back');
    if (r) { need(st.a[id] || Object.keys(st.a).length < MAX_APPS, `at most ${MAX_APPS} applications`); st.a[id] = r; st.n = Math.max(st.n, idNum(id) + 1); }
    else delete st.a[id];
    return { state: sanitizeState(st), id };
  }
  const r = st.a[id];
  need(r, 'that application is gone');
  if (action === 'edit') {
    const n = sanitizeRecord(readFields(o, today, r));
    need(n, 'that application can’t be saved');
    delete n.ok;
    st.a[id] = n;
  } else if (action === 'out') {
    const why = String(o.why == null ? '' : o.why);
    need(why === '' || own(OUTS, why), 'why isn’t it going ahead?');
    if (why) r.out = why; else delete r.out;
  } else if (action === 'ok') {
    if (o.v === true || o.v === 1) r.ok = 1; else delete r.ok;
  } else if (action === 'none') {
    if (o.v === true || o.v === 1) { r.z = 1; delete r.x; } else delete r.z;
  } else if (action === 'link') {
    const lk = String(o.lk == null ? '' : o.lk);
    need(lk === '' || KEY_RE.test(lk), 'pick the policy');
    if (lk) r.lk = lk; else delete r.lk;
    delete r.ok;
  } else if (action === 'remove') {
    delete st.a[id];
  } else need(false, 'unknown action');
  return { state: sanitizeState(st), id };
}

// ---- the statements ----
const firstPay = p => { const a = p.firstAdvance, b = p.firstResidual; return a && b ? (a < b ? a : b) : a || b || null; };
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// The carrier's name as the statements spell it: the book's carrier (the one with the most policies) that is the same
// carrier, else the name as typed.
function canonCarrier(book) {
  const memo = new Map();
  return name => {
    if (memo.has(name)) return memo.get(name);
    const c = book.find(b => sameCarrier(b, name)) || cleanText(name, CAR_MAX);
    memo.set(name, c); return c;
  };
}
// What each carrier usually advances the agent for each line: the median first-year advance on policies first paid in
// the two years to the newest statement, by carrier (as the statements spell it) and across carriers.
// Returns { carrier: { [carrier]: { [line]: { n, amount } } }, line: { [line]: { n, amount } } }.
function typicalAdvances(pols, asOf, canon) {
  canon = canon || (c => c);
  const from = addDays(asOf, -TYPICAL_DAYS), by = {}, line = {};
  for (const p of pols) {
    if (!p || !(p.advances > 0) || !p.firstAdvance || p.firstAdvance < from || p.firstAdvance > asOf) continue;
    const f = LINE_KEY[p.family]; if (!f || !p.carrier) continue;
    ((by[canon(p.carrier)] ||= {})[f] ||= []).push(p.advances);
    (line[f] ||= []).push(p.advances);
  }
  const out = { carrier: {}, line: {} };
  for (const c of Object.keys(by).sort()) for (const [f, a] of Object.entries(by[c])) if (a.length >= TYPICAL_MIN) (out.carrier[c] ||= {})[f] = { n: a.length, amount: round2(median(a)) };
  for (const f of Object.keys(line).sort()) if (line[f].length >= 3) out.line[f] = { n: line[f].length, amount: round2(median(line[f])) };
  return out;
}
const typicalFor = (T, carrier, f) => (T.carrier[carrier] && T.carrier[carrier][f] ? Object.assign({ from: 'carrier' }, T.carrier[carrier][f])
  : T.line[f] ? Object.assign({ from: 'line' }, T.line[f]) : null);

/**
 * state: the saved log. pols: the book's policies (aggregate's lifecycle rows). opts: { today, asOf (the newest
 * statement: an application is late only once its due day is on or before it),
 * ended: (carrier, family) -> the first day a line pays nothing (nopay.js), or null }.
 */
function buildApps(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const asOf = validDate(opts.asOf) ? opts.asOf : null;
  const st = sanitizeState(state), ended = typeof opts.ended === 'function' ? opts.ended : () => null;
  pols = (pols || []).filter(p => p && p.client && p.policy);

  // the book's clients (the picker) and carriers, most policies first
  const cli = new Map(), cars = new Map();
  for (const p of pols) {
    const id = clientId(p.client);
    if (!cli.has(id)) cli.set(id, { id, client: p.client, name: plainName(p.client), toks: nameToks(p.client) });
    if (p.carrier) cars.set(p.carrier, (cars.get(p.carrier) || 0) + 1);
  }
  const bookCars = [...cars.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c);
  const canon = canonCarrier(bookCars);
  const T = typicalAdvances(pols, asOf || today, canon);
  const byKey = new Map();
  for (const p of pols) { const k = policyKey(p.policy); if (k && !byKey.has(k)) byKey.set(k, p); }
  const polsOf = new Map();
  for (const p of pols) { const id = clientId(p.client); if (!polsOf.has(id)) polsOf.set(id, []); polsOf.get(id).push(p); }
  const byTok = new Map();
  for (const c of cli.values()) for (const w of c.toks) { if (!byTok.has(w)) byTok.set(w, []); byTok.get(w).push(c); }
  const named = new Map();
  const candidatesFor = a => {
    if (a.c) return polsOf.get(a.c) || [];
    if (named.has(a.nm)) return named.get(a.nm);
    const t = nameToks(a.nm), seen = new Set(), hits = [];
    for (const w of t) for (const c of (byTok.get(w) || [])) if (!seen.has(c.id)) { seen.add(c.id); if (sameName(t, c.toks)) hits.push(c); }
    const out = hits.length > NAME_HITS ? [] : hits.flatMap(c => polsOf.get(c.id) || []);
    named.set(a.nm, out);
    return out;
  };

  const apps = Object.entries(st.a).map(([id, r]) => ({ id, r }))
    .sort((x, y) => (x.r.w < y.r.w ? -1 : x.r.w > y.r.w ? 1 : idNum(x.id) - idNum(y.id)));
  // matched by hand first, then each application (oldest written first) to the earliest new policy that fits
  const used = new Set(), match = new Map();
  for (const { id, r } of apps) {
    if (r.out || !r.lk) continue;
    const p = byKey.get(r.lk);
    if (p && !used.has(p)) { used.add(p); match.set(id, { p, by: 'hand' }); }
  }
  for (const { id, r } of apps) {
    if (r.out || match.has(id) || r.lk) continue;
    const from = addDays(r.w, -EARLY_DAYS), car = canon(r.car);
    let best = null;
    for (const p of candidatesFor(r)) {
      const d = firstPay(p);
      if (used.has(p) || !d || d < from || LINE_KEY[p.family] !== r.f || canon(p.carrier) !== car) continue;
      if (!best || d < firstPay(best) || (d === firstPay(best) && p.policy < best.policy)) best = p;
    }
    if (best) { used.add(best); match.set(id, { p: best, by: 'auto' }); }
  }

  const items = [];
  for (const { id, r } of apps) {
    const e = r.e || defaultEffective(r.f, r.w), due = dueDate(r.w, e);
    const m = match.get(id), p = m ? m.p : null;
    const carrier = canon(p ? p.carrier : r.car), typ = typicalFor(T, carrier, r.f);
    const end = ended(carrier, LINES[r.f]), none = !p && !r.out && (!!r.z || (r.x == null && !!end && e >= end));   // a policy that paid after all is paid
    const expected = none ? null : r.x != null ? r.x : typ ? typ.amount : null;
    const book = r.c ? cli.get(r.c) : null;
    const it = { id, cid: r.c || (p ? clientId(p.client) : null), client: book ? book.client : p ? p.client : null, name: book ? book.name : p ? plainName(p.client) : r.nm,
      new_client: !r.c, in_book: !!(book || p), carrier, typed_carrier: r.car, f: r.f, line: LINES[r.f], written: r.w, effective: e,
      effective_typed: !!r.e, due, expected, expected_from: none ? null : r.x != null ? 'you' : typ ? typ.from : null, typical: typ ? typ.amount : null, typical_n: typ ? typ.n : 0,
      x: r.x != null ? r.x : r.z ? 0 : null, none_from: none && !r.z ? end : null, status: '', paid: 0, paid_on: null, product: null, policy: null, policy_key: null, matched_by: m ? m.by : null, linked: !!r.lk,
      link_lost: !!(r.lk && !m), gap: 0, out: r.out || null, out_label: r.out ? OUTS[r.out] : null, ok: !!r.ok, note: r.note || '', days_late: 0, in_days: null,
      chargeback: 0, maybe: [], before: false, raw: r };
    if (r.out) it.status = 'out';
    else if (p) {
      it.paid = round2(p.advances > 0 ? p.advances : (p.residual || 0));
      it.paid_on = firstPay(p); it.product = p.product || null; it.policy = p.policy; it.policy_key = policyKey(p.policy);
      if (p.hasChargeback) { it.status = 'cb'; it.chargeback = round2(p.chargebacks || 0); }
      else if (!r.ok && p.advances > 0 && expected > 0 && p.advances < expected * (r.x != null ? CLOSE : LOW)) { it.status = 'short'; it.gap = round2(expected - it.paid); }
      else it.status = 'paid';
      // a Medicare Advantage or Part D client who had the same line before: a like-plan change often pays the renewal rate
      if (it.status === 'short' && (r.f === 'ma' || r.f === 'pdp')) it.before = candidatesFor(r).some(q => q !== p && LINE_KEY[q.family] === r.f && firstPay(q) && firstPay(q) < r.w);
    } else {
      if (none) it.status = 'none';
      else if (asOf && due <= asOf) { it.status = 'late'; it.gap = expected > 0 ? expected : 0; it.days_late = days(due, asOf); }
      else { it.status = 'waiting'; it.in_days = days(today, due); }
      // the same client's new policies no other application has: one may be this one under another carrier's name or line
      const from = addDays(r.w, -EARLY_DAYS);
      it.maybe = candidatesFor(r).filter(q => !used.has(q) && firstPay(q) && firstPay(q) >= from)
        .sort((a, b) => (firstPay(a) < firstPay(b) ? -1 : firstPay(a) > firstPay(b) ? 1 : 0)).slice(0, MAYBE_MAX)
        .map(q => ({ key: policyKey(q.policy), carrier: canon(q.carrier), line: q.family, product: q.product || null, start: firstPay(q), paid: round2(q.advances > 0 ? q.advances : (q.residual || 0)) }));
    }
    items.push(it);
  }
  // newest written first (raw: the application as saved, for Undo)
  items.sort((a, b) => (a.written < b.written ? 1 : a.written > b.written ? -1 : idNum(b.id) - idNum(a.id)));

  // month by month (the month each takes effect), carrier by carrier: expected, paid and short
  const mon = new Map();
  for (const it of items) {
    if (it.status === 'out') continue;
    const ym = it.effective.slice(0, 7);
    if (!mon.has(ym)) mon.set(ym, new Map());
    const cm = mon.get(ym), k = normCar(it.carrier);
    const c = cm.get(k) || { carrier: it.carrier, apps: 0, paid_n: 0, waiting: 0, late: 0, short: 0, cb: 0, none: 0, expected: 0, unknown: 0, paid: 0, gap: 0 };
    c.apps++;
    if (it.status === 'paid' || it.status === 'short' || it.status === 'cb') c.paid_n++;
    if (it.status === 'waiting') c.waiting++;
    if (it.status === 'late') c.late++;
    if (it.status === 'short') c.short++;
    if (it.status === 'cb') c.cb++;
    if (it.status === 'none') c.none++; else if (it.expected > 0) c.expected += it.expected; else c.unknown++;
    c.paid += it.paid; c.gap += it.gap;
    cm.set(k, c);
  }
  const sum = (rows, k) => round2(rows.reduce((s, r) => s + r[k], 0));
  const months = [...mon.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, MONTHS_MAX).map(([ym, cm]) => {
    const rows = [...cm.values()].map(c => Object.assign(c, { expected: round2(c.expected), paid: round2(c.paid), gap: round2(c.gap) }))
      .sort((a, b) => b.gap - a.gap || b.apps - a.apps || (a.carrier < b.carrier ? -1 : a.carrier > b.carrier ? 1 : 0));
    const tot = { apps: 0, paid_n: 0, waiting: 0, late: 0, short: 0, cb: 0, none: 0, unknown: 0 };
    for (const r of rows) for (const k of Object.keys(tot)) tot[k] += r[k];
    return { month: ym, label: monthLabel(ym), future: ym > today.slice(0, 7), carriers: rows,
      totals: Object.assign(tot, { expected: sum(rows, 'expected'), paid: sum(rows, 'paid'), gap: sum(rows, 'gap') }) };
  });

  const live = items.filter(i => i.status !== 'out'), n = s => items.filter(i => i.status === s).length;
  const totals = { apps: items.length, live: live.length, paid: n('paid') + n('short') + n('cb'), paid_full: n('paid'), short: n('short'), cb: n('cb'),
    waiting: n('waiting'), late: n('late'), none: n('none'), out: n('out'), chase: n('late') + n('short'),
    expected: round2(live.reduce((s, i) => s + (i.expected > 0 ? i.expected : 0), 0)), paid_amt: round2(live.reduce((s, i) => s + i.paid, 0)),
    gap: round2(live.reduce((s, i) => s + i.gap, 0)), late_amt: round2(items.filter(i => i.status === 'late').reduce((s, i) => s + i.gap, 0)),
    short_amt: round2(items.filter(i => i.status === 'short').reduce((s, i) => s + i.gap, 0)),
    next_due: live.filter(i => i.status === 'waiting').map(i => i.due).sort()[0] || null,
    waiting_amt: round2(items.filter(i => i.status === 'waiting').reduce((s, i) => s + (i.expected > 0 ? i.expected : 0), 0)) };
  const out = { today, as_of: asOf, lines: LINES, outs: OUTS, status_labels: STATUS, pay_days: PAY_DAYS, min_days: MIN_DAYS,
    clients: [...cli.values()].map(c => ({ id: c.id, client: c.client, name: c.name })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    carriers: bookCars,
    typical: T, items, months, totals, home: null };
  out.home = appsHome(out);
  return out;
}

// Home: the applications to chase (not paid when due, the longest overdue first; then paid short, the biggest gap
// first). Null when there are none.
function appsHome(D) {
  const late = D.items.filter(i => i.status === 'late').sort((a, b) => b.days_late - a.days_late || (a.due < b.due ? -1 : 1));
  const short = D.items.filter(i => i.status === 'short').sort((a, b) => b.gap - a.gap || (a.written < b.written ? -1 : 1));
  const all = late.concat(short);
  if (!all.length) return null;
  const T = D.totals;
  const rows = all.slice(0, HOME_MAX).map(i => ({ id: i.id, status: i.status, name: i.name, carrier: i.carrier, line: i.line, due: i.due, days_late: i.days_late, gap: i.gap,
    expected: i.expected, paid: i.paid }));
  const bits = [late.length ? `${plural(late.length, 'application', 'applications')} not paid` : '', short.length ? `${short.length} paid short` : ''].filter(Boolean);
  const title = late.length && short.length ? `${bits[0]}, ${bits[1]}` : late.length ? bits[0] : `${plural(short.length, 'application', 'applications')} paid short`;
  return { title, gap: T.gap, paid: T.paid, live: T.live - T.none, waiting: T.waiting, rows, more: Math.max(0, all.length - rows.length) };
}

module.exports = { buildApps, appsHome, applyAction, sanitizeState, isEmptyState, clientId, policyKey, plainName, nameToks, sameName, sameCarrier,
  defaultEffective, dueDate, typicalAdvances, LINES, LINE_KEY, OUTS, STATUS, PAY_DAYS, MIN_DAYS, EARLY_DAYS, CLOSE, LOW, MAX_APPS, NOTE_MAX, NAME_MAX, CAR_MAX };
