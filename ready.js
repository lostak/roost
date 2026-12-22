'use strict';
// ---- Ready to sell: licenses, AHIP and carrier certifications ---------------------------------
// The same file in Roost and HiStak; only where the list is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// To sell a plan year's Medicare Advantage and Part D plans, an agent needs that year's AHIP Medicare training and
// each carrier's certification for that year, done before marketing opens on Oct 1 (AEP starts Oct 15). The state
// license and the E&O cover have renewal dates of their own. This keeps:
//   - the plan year being certified for: from July on, next year's (certification opens in the summer); before July,
//     this year's (the one being sold through OEP and the special periods). Ready by Oct 1 of the year before it;
//   - AHIP for that year: done (on a date) or not;
//   - a certification for each carrier you write Medicare Advantage or Part D with (from your statements: written in
//     the last two years, or still paying), each carrier certified the year before, and each one you added; a carrier
//     you won't sell that year is marked "Not selling" and drops off the to-do list;
//   - state licenses, E&O cover and anything else with a date (a carrier's annuity training, a contract): when it
//     expires and how long until then; due soon within 60 days, expired after the date.
// Home lists what needs doing: anything expired or due within 60 days, and the year's AHIP and certifications from
// Aug 1 (two months before Oct 1) until they're done.
//
// Saved state: { n: next number, items: { r1: { kind, year?, carrier?, state?, label?, done?, expires?, note? } } }.
//   ahip     { year, done }                          AHIP for a plan year, done on a date
//   cert     { carrier, year, done? }                a carrier's certification for a plan year (done, or still to do)
//   skip     { carrier, year }                       not selling this carrier in that plan year
//   license  { state, label?, expires, note? }       a state license (label: the lines, e.g. Health & Life)
//   eo       { label?, expires, note? }              E&O cover (label: the insurer)
//   other    { label, expires, note? }               anything else with a date
// No license or policy number is asked for or kept; the agent's own text is trimmed and length-capped.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const SOON_DAYS = 60;           // a renewal within this many days is due soon (and on Home)
const HOME_FROM = '08-01';      // from this day of the year before the plan year, unfinished certifications are on Home
const READY_BY = '10-01';       // marketing opens: certified by this day of the year before the plan year
const AEP_START = '10-15';
const OPENS_MONTH = 7;          // from July, the plan year being certified for is next year's
const BOOK_DAYS = 730;          // a carrier written with in the last two years needs certifying again
const MAX_ITEMS = 200, LABEL_MAX = 60, CARRIER_MAX = 60, NOTE_MAX = 200, HOME_MAX = 4;
const ID_RE = /^r[0-9]{1,6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = { ahip: 'AHIP', cert: 'Carrier certification', skip: 'Not selling', license: 'State license', eo: 'E&O insurance', other: 'Other' };
const DATED = ['license', 'eo', 'other'];
const CERT_LINES = ['Medicare Advantage', 'Part D (PDP)'];   // the lines a yearly certification covers
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const STATUS_LABEL = { done: 'Done', todo: 'To do', due: 'Due soon', late: 'Past due', skipped: 'Not selling', ok: 'Current', soon: 'Renew soon', expired: 'Expired', nodate: 'No date' };

const ms = d => Date.parse(d + 'T00:00:00Z');
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const yearOk = y => Number.isInteger(y) && y >= 2000 && y <= 2100;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };

// The plan year being certified for on a day, and its dates.
function planYear(today) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const year = m >= OPENS_MONTH ? y + 1 : y;
  return { year, ready_by: `${year - 1}-${READY_BY}`, aep_start: `${year - 1}-${AEP_START}`, home_from: `${year - 1}-${HOME_FROM}` };
}

// ---- saved state ----
function sanitizeItem(v) {
  if (!isObj(v) || !own(KINDS, String(v.kind))) return null;
  const kind = String(v.kind), out = { kind };
  const year = Number(v.year), done = validDate(v.done) && v.done >= '2000-01-01' ? v.done : null;
  const expires = validDate(v.expires) && v.expires >= '2000-01-01' ? v.expires : null;
  if (kind === 'ahip' || kind === 'cert' || kind === 'skip') {
    if (!yearOk(year)) return null;
    if (kind !== 'ahip') { const c = cleanText(v.carrier, CARRIER_MAX); if (!c) return null; out.carrier = c; }
    out.year = year;
    if (kind === 'ahip' && !done) return null;
    if (done && kind !== 'skip') out.done = done;
  } else {
    if (kind === 'license') { const st = String(v.state || '').toUpperCase(); if (!own(STATES, st)) return null; out.state = st; }
    const label = cleanText(v.label, LABEL_MAX);
    if (kind === 'other' && !label) return null;
    if (label) out.label = label;
    if (expires) out.expires = expires;
  }
  const note = cleanText(v.note, NOTE_MAX); if (note) out.note = note;
  return out;
}
function sanitizeState(state) {
  const out = { n: 1, items: {} };
  if (!isObj(state)) return out;
  let top = 0;
  const src = isObj(state.items) ? state.items : {};
  for (const k of Object.keys(src)) {
    if (Object.keys(out.items).length >= MAX_ITEMS) break;
    if (!ID_RE.test(k) || !own(src, k)) continue;
    const it = sanitizeItem(src[k]); if (!it) continue;
    out.items[k] = it; top = Math.max(top, Number(k.slice(1)));
  }
  const n = Math.floor(Number(state.n));
  out.n = Math.max(top + 1, isFinite(n) && n > 0 && n < 1e6 ? n : 1);
  return out;
}
const isEmptyState = st => !st || !isObj(st.items) || !Object.keys(st.items).length;
function need(cond, msg) { if (!cond) throw new Error(msg); }
// The year-bound entry (AHIP, a certification or a skip) for a carrier and year, if there is one.
function findYearly(st, kind, carrier, year) {
  for (const [id, it] of Object.entries(st.items)) {
    if (it.year !== year) continue;
    if (kind === 'ahip' ? it.kind === 'ahip' : ((it.kind === 'cert' || it.kind === 'skip') && norm(it.carrier) === norm(carrier))) return id;
  }
  return null;
}

/**
 * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
 *   done     {kind: 'ahip'|'cert', carrier?, year, date?}   AHIP or a carrier's certification done (date: today if absent)
 *   skip     {carrier, year}                               not selling this carrier that year
 *   todo     {carrier, year}                               a carrier to certify (added by hand), or undo a skip / a done
 *   add      {kind: 'license'|'eo'|'other', state?, label?, expires, note?}
 *   edit     {id, state?, label?, expires?, note?, date?}  a dated entry, or the date a certification was done
 *   delete   {id}
 *   restore  {id, item}                                    Undo: put an entry back as it was
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  const room = () => need(Object.keys(st.items).length < MAX_ITEMS, `at most ${MAX_ITEMS} entries: delete some old ones first`);
  const dateField = (v, what) => { need(validDate(v) && v >= '2000-01-01', `${what} must be a date`); return v; };
  if (action === 'done' || action === 'skip' || action === 'todo') {
    const kind = action === 'done' ? String(o.kind || '') : 'cert';
    need(kind === 'ahip' || kind === 'cert', 'say what was done');
    const year = Number(o.year); need(yearOk(year), 'pick a plan year');
    const carrier = kind === 'cert' ? cleanText(o.carrier, CARRIER_MAX) : '';
    need(kind === 'ahip' || carrier, 'say which carrier');
    let id = findYearly(st, kind, carrier, year);
    if (action === 'todo' && id && st.items[id].kind === 'cert' && !st.items[id].done) return { state: st, id };
    if (!id) { room(); id = 'r' + st.n; st.n++; }
    const it = kind === 'ahip' ? { kind, year } : { kind: action === 'skip' ? 'skip' : 'cert', carrier, year };
    if (action === 'done') {
      const d = o.date == null || o.date === '' ? today : dateField(o.date, 'the date done');
      need(d <= today, 'the date done can’t be in the future'); it.done = d;
    }
    st.items[id] = it;
    return { state: sanitizeState(st), id };
  }
  if (action === 'add') {
    room();
    const kind = String(o.kind || ''); need(DATED.includes(kind), 'pick what to add');
    const it = { kind };
    if (kind === 'license') { const s = String(o.state || '').toUpperCase(); need(own(STATES, s), 'pick the state'); it.state = s; }
    const label = cleanText(o.label, LABEL_MAX); if (label) it.label = label;
    need(kind !== 'other' || label, 'say what it is');
    it.expires = dateField(o.expires, 'the expiry');
    const note = cleanText(o.note, NOTE_MAX); if (note) it.note = note;
    const id = 'r' + st.n; st.items[id] = it; st.n++;
    return { state: sanitizeState(st), id };
  }
  const id = String(o.id || '');
  need(ID_RE.test(id), 'invalid entry id');
  if (action === 'restore') {
    need(Number(id.slice(1)) < st.n, 'no entry by that id');
    const it = sanitizeItem(o.item); need(it, 'nothing to restore');
    st.items[id] = it;
    return { state: sanitizeState(st), id };
  }
  const it = st.items[id];
  need(it, 'no entry by that id');
  if (action === 'delete') { delete st.items[id]; return { state: sanitizeState(st), id }; }
  need(action === 'edit', 'unknown action');
  if (DATED.includes(it.kind)) {
    if (own(o, 'state') && it.kind === 'license') { const s = String(o.state || '').toUpperCase(); need(own(STATES, s), 'pick the state'); it.state = s; }
    if (own(o, 'label')) { const l = cleanText(o.label, LABEL_MAX); need(it.kind !== 'other' || l, 'say what it is'); if (l) it.label = l; else delete it.label; }
    if (own(o, 'expires')) it.expires = dateField(o.expires, 'the expiry');
  } else if (own(o, 'date')) {
    need(it.kind !== 'skip', 'a carrier you’re not selling has no date');
    const d = dateField(o.date, 'the date done'); need(d <= today, 'the date done can’t be in the future'); it.done = d;
  }
  if (own(o, 'note')) { const n = cleanText(o.note, NOTE_MAX); if (n) it.note = n; else delete it.note; }
  return { state: sanitizeState(st), id };
}

// A dated entry's name: "Texas license (Health & Life)", "E&O insurance (Acme Mutual)", or what the agent typed.
function datedName(it) {
  if (it.kind === 'license') return `${STATES[it.state]} license${it.label ? ` (${it.label})` : ''}`;
  if (it.kind === 'eo') return `E&O insurance${it.label ? ` (${it.label})` : ''}`;
  return it.label;
}
// The status of a year's AHIP or certification, not yet done: to do; due soon within 60 days of the ready-by date;
// past due after it.
function yearlyStatus(left) { return left < 0 ? 'late' : left <= SOON_DAYS ? 'due' : 'todo'; }

/**
 * state: the saved list. pols: the book's policies (carrier, family, firstAdvance, status). opts: { today }.
 */
function buildReady(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const st = sanitizeState(state);
  const PY = planYear(today), left = days(today, PY.ready_by);
  const out = { today, plan_year: PY.year, ready_by: PY.ready_by, aep_start: PY.aep_start, days_left: left,
    soon_days: SOON_DAYS, kinds: KINDS, states: STATES, status_label: STATUS_LABEL, ahip: null, carriers: [], dated: [],
    totals: { carriers: 0, certified: 0, skipped: 0, to_do: 0, dated: 0, soon: 0, expired: 0, ready: false, next: null }, home: null };
  const entries = Object.entries(st.items);

  // AHIP for the plan year
  const ah = entries.find(([, it]) => it.kind === 'ahip' && it.year === PY.year);
  out.ahip = ah ? { id: ah[0], year: PY.year, status: 'done', done: ah[1].done, note: ah[1].note || '' }
    : { id: null, year: PY.year, status: yearlyStatus(left), done: null, note: '' };
  const lastAhip = entries.filter(([, it]) => it.kind === 'ahip' && it.year < PY.year).sort((a, b) => b[1].year - a[1].year)[0];
  if (lastAhip) out.ahip.last = { year: lastAhip[1].year, done: lastAhip[1].done };

  // Carriers to certify: from the book (Medicare Advantage or Part D written in the last two years, or still paying),
  // certified the year before, or added by hand.
  const C = new Map();
  const get = name => { const k = norm(name); if (!k) return null;
    if (!C.has(k)) C.set(k, { carrier: name, key: k, policies: 0, paying: 0, lines: {}, last_written: null, sources: new Set() });
    return C.get(k); };
  for (const p of (pols || [])) {
    if (!p || !CERT_LINES.includes(p.family)) continue;
    const recent = p.firstAdvance && validDate(p.firstAdvance) && days(p.firstAdvance, today) <= BOOK_DAYS;
    if (!recent && p.status !== 'Yes') continue;
    const c = get(String(p.carrier || '').trim()); if (!c) continue;
    c.policies++; if (p.status === 'Yes') c.paying++;
    c.lines[p.family] = (c.lines[p.family] || 0) + 1;
    if (p.firstAdvance && (!c.last_written || p.firstAdvance > c.last_written)) c.last_written = p.firstAdvance;
    c.sources.add('book');
  }
  for (const [, it] of entries) {
    if ((it.kind === 'cert' || it.kind === 'skip') && (it.year === PY.year || (it.year === PY.year - 1 && it.kind === 'cert' && it.done))) {
      const c = get(it.carrier); if (c) c.sources.add(it.year === PY.year ? 'added' : 'last_year');
    }
  }
  for (const c of C.values()) {
    const id = findYearly(st, 'cert', c.carrier, PY.year), it = id ? st.items[id] : null;
    const prev = entries.find(([, x]) => x.kind === 'cert' && x.done && x.year === PY.year - 1 && norm(x.carrier) === c.key);
    const status = it && it.kind === 'skip' ? 'skipped' : it && it.done ? 'done' : yearlyStatus(left);
    const carrier = it ? it.carrier : c.carrier;
    out.carriers.push({ carrier, id, status, done: it && it.done ? it.done : null, note: (it && it.note) || '',
      policies: c.policies, paying: c.paying, lines: Object.entries(c.lines).map(([line, n]) => ({ line, n })).sort((a, b) => b.n - a.n),
      last_written: c.last_written, last_year: prev ? prev[1].done : null,
      source: c.sources.has('book') ? 'book' : c.sources.has('last_year') ? 'last_year' : 'added' });
  }
  const srank = { late: 0, due: 1, todo: 2, done: 3, skipped: 4 };
  out.carriers.sort((a, b) => srank[a.status] - srank[b.status] || b.policies - a.policies || (a.carrier.toUpperCase() < b.carrier.toUpperCase() ? -1 : 1));

  // Licenses, E&O and the rest, soonest first
  for (const [id, it] of entries) {
    if (!DATED.includes(it.kind)) continue;
    const d = it.expires ? days(today, it.expires) : null;
    const status = d == null ? 'nodate' : d < 0 ? 'expired' : d <= SOON_DAYS ? 'soon' : 'ok';
    out.dated.push({ id, kind: it.kind, kind_label: KINDS[it.kind], name: datedName(it), state: it.state || '', label: it.label || '',
      expires: it.expires || null, days: d, status, note: it.note || '' });
  }
  out.dated.sort((a, b) => (a.expires ? 0 : 1) - (b.expires ? 0 : 1) || (a.expires < b.expires ? -1 : a.expires > b.expires ? 1 : 0) || (a.name < b.name ? -1 : 1));

  const t = out.totals;
  t.carriers = out.carriers.length;
  t.certified = out.carriers.filter(c => c.status === 'done').length;
  t.skipped = out.carriers.filter(c => c.status === 'skipped').length;
  t.to_do = out.carriers.filter(c => ['todo', 'due', 'late'].includes(c.status)).length + (out.ahip.status === 'done' ? 0 : 1);
  t.dated = out.dated.length;
  t.soon = out.dated.filter(x => x.status === 'soon').length;
  t.expired = out.dated.filter(x => x.status === 'expired').length;
  t.ready = t.to_do === 0 && t.expired === 0;
  const nx = out.dated.find(x => x.expires && x.days >= 0);
  if (nx) t.next = { name: nx.name, expires: nx.expires, days: nx.days };
  out.home = readyHome(out);
  return out;
}

// Home: what needs doing, most urgent first: anything expired, AHIP and certifications past due, renewals due soon,
// then this year's AHIP and certifications from Aug 1. Null when nothing does.
function readyHome(R) {
  const rows = [];
  const until = d => d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${plural(d, 'day', 'days')}`;
  for (const x of R.dated) if (x.status === 'expired') rows.push({ rank: 0, tone: 'bad', tag: 'Expired', what: x.name, text: `Expired ${short(x.expires)}. Renew it before you write or are paid on new business.`, id: x.id });
  const showYearly = R.today >= `${R.plan_year - 1}-${HOME_FROM}`;
  const yearly = [];
  if (R.ahip.status !== 'done') yearly.push({ what: `AHIP for ${R.plan_year}`, status: R.ahip.status, kind: 'ahip' });
  for (const c of R.carriers) if (['todo', 'due', 'late'].includes(c.status)) yearly.push({ what: `${c.carrier} ${R.plan_year} certification`, status: c.status, kind: 'cert', carrier: c.carrier });
  if (showYearly) for (const y of yearly) rows.push({ rank: y.status === 'late' ? 1 : 3, tone: y.status === 'late' ? 'bad' : 'warn', tag: y.status === 'late' ? 'Past due' : 'To do', what: y.what,
    text: y.status === 'late' ? `Not marked done; ${R.plan_year} plans needed it by ${short(R.ready_by)}.` : `Due by ${short(R.ready_by)} (${until(R.days_left)}), before AEP opens ${short(R.aep_start)}.`,
    kind: y.kind, carrier: y.carrier || '' });
  for (const x of R.dated) if (x.status === 'soon') rows.push({ rank: 2, tone: 'warn', tag: 'Renew', what: x.name, text: `Expires ${short(x.expires)}, ${until(x.days)}.`, id: x.id });
  if (!rows.length) return null;
  rows.sort((a, b) => a.rank - b.rank);
  const out = rows.map(r => { const o = Object.assign({}, r); delete o.rank; return o; });
  return { count: out.length, rows: out.slice(0, HOME_MAX), more: Math.max(0, out.length - HOME_MAX), plan_year: R.plan_year, ready_by: R.ready_by };
}

module.exports = { buildReady, readyHome, applyAction, sanitizeState, isEmptyState, planYear, cleanText,
  KINDS, STATES, STATUS_LABEL, SOON_DAYS, MAX_ITEMS, CERT_LINES };
