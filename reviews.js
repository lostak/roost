'use strict';
// ---- Annual reviews: every Medicare client reviewed once a year, before AEP --------------------------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Medicare Advantage and Part D plans change every January, and each member gets an Annual Notice of Change (ANOC)
// by September 30. A yearly review keeps a client on the right plan (and with you): their doctors and prescriptions
// for next year, what the plan costs, anything new in their life. The review season for a plan year runs from July 1
// the year before to June 30: book it from July, finish before AEP opens (Oct 15), or at the latest before it closes
// (Dec 7); a Medicare Advantage member can still switch once in OEP (Jan 1 to Mar 31).
//
// Who's on the list comes from the statements: every client with a Medicare plan in force (Medicare Advantage,
// Part D or a Medicare Supplement), with their lines, carriers, residual a year and things to bring up (the ANOC,
// a Supplement's renewal date when its rate usually goes up, lines they don't have with you, a first review). The
// agent logs what happened: a review booked for a date, asked to call back on a date, no answer, or the outcome
// (staying on their plan, changing plan, adding cover, not this year), with the call script's checklist ticked
// and a short note. From that, each client is to do / booked / call back / no answer yet / reviewed / not this year
// for the season; the season's pace (how many a week to finish in time); and Follow-ups items for the calls that
// are due (a booked review or a call back on the day, a retry after no answer, a plan change to confirm).
//
// Saved state: { c: { <client id>: [ { d: 'YYYY-MM-DD', o: outcome, on?: 'YYYY-MM-DD', k?: checklist bits,
//   ch?: change, n?: note } ] } }. A client is a short opaque id (a hash of the name, as referrals.js), so no name
// sits in the saved state; a note is trimmed and capped, and the page asks for no health details.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const RETRY_DAYS = 3;            // no answer: try again after this many days
const CONFIRM_FROM = 7;          // a plan change: confirm it went through from a week after
const CONFIRM_UNTIL = 90;        // ... for up to three months
const FIRST_DAYS = 365;          // a client with you less than a year before the season: their first review
const RENEW_DAYS = 183;          // a Supplement renewing within six months: bring up its new rate
const MAX_CLIENTS = 3000, MAX_LOG = 24, NOTE_MAX = 200, HOME_MAX = 4;
const ID_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MEDICARE = ['Medicare Advantage', 'Part D (PDP)', 'Med Supp'];
const LINE_ORDER = ['Medicare Advantage', 'Part D (PDP)', 'Med Supp', 'Dental / Vision', 'Hospital / Supplemental', 'Life / Final Expense', 'Annuity'];
const OUTCOMES = { kept: 'Staying on their plan', changed: 'Changing plan', added: 'Adding cover', declined: 'Not this year',
  booked: 'Review booked', callback: 'Call back', noanswer: 'No answer' };
const FINAL = ['kept', 'changed', 'added', 'declined'];
const CHANGES = { plan: 'A new plan, same carrier', carrier: 'A new carrier', ms: 'To a Medicare Supplement', ma: 'To Medicare Advantage',
  pdp: 'A new Part D plan' };
const STATUS = { todo: 'To do', booked: 'Booked', callback: 'Call back', tried: 'No answer yet', reviewed: 'Reviewed', declined: 'Not this year' };
// The call script: one line to open with, then what to cover. The ticks are kept as bits, in this order.
const SCRIPT = 'Your plan changes every January, so I go over it with each of my clients before AEP: what changes for next year, ' +
  'whether your doctors and prescriptions are still covered, and anything new for you. Is now a good time, or when would be?';
const CHECKS = [
  { k: 'soa', label: 'Scope of Appointment signed before talking about plans' },
  { k: 'anoc', label: 'Went over the ANOC: next year’s premium, copays and out-of-pocket maximum' },
  { k: 'doctors', label: 'Doctors, specialists and hospitals still in network' },
  { k: 'drugs', label: 'Prescriptions on next year’s formulary; pharmacy still preferred' },
  { k: 'health', label: 'Any hospital stays or new conditions (a Special Needs Plan may fit)' },
  { k: 'help', label: 'Income changes: Extra Help, Medicaid or a Medicare Savings Program' },
  { k: 'extras', label: 'Dental, vision and hearing: used them, need more?' },
  { k: 'contact', label: 'Phone, address, email and emergency contact up to date' },
  { k: 'referral', label: 'Anyone turning 65 or needing help? Asked for a referral' },
];
const ALL_CHECKS = (1 << CHECKS.length) - 1;
const PHASES = { early: 'Before ANOCs', anoc: 'ANOCs are out', aep: 'AEP', after: 'AEP closed', oep: 'OEP', off: 'Off season' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const round1 = n => { const x = n * 10, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 10 + 0; };   // to a tenth: half rounds up (24.35 too, which a double can hold as 24.34999...), never -0
const round0 = n => { const f = n - Math.floor(n); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+n.toPrecision(15)) : Math.round(n)) + 0; };   // to a whole number: half rounds up (23 of 40 is 57.5%, which a double can hold as 57.4999...: 58), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const short = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };
const bits = k => { let n = 0; for (let i = 0; i < CHECKS.length; i++) if (k & (1 << i)) n++; return n; };
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the same scheme as referrals.js): the same on the
// server, the desktop and a phone.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
const clientId = name => hash12('client|' + normName(name));

// ---- the season ----
// The plan year reviews are for (from July 1, next year's), its season and where in it a day falls.
function seasonOf(today) {
  const y = Number(today.slice(0, 4)), P = Number(today.slice(5, 7)) >= 7 ? y + 1 : y, b = P - 1;
  const S = { plan_year: P, start: `${b}-07-01`, end: `${P}-06-30`, anoc: `${b}-09-30`, aep_start: `${b}-10-15`, aep_end: `${b}-12-07`,
    oep_start: `${P}-01-01`, oep_end: `${P}-03-31` };
  S.phase = today < `${b}-10-01` ? 'early' : today < S.aep_start ? 'anoc' : today <= S.aep_end ? 'aep' : today <= `${b}-12-31` ? 'after'
    : today <= S.oep_end ? 'oep' : 'off';
  S.phase_label = PHASES[S.phase];
  S.target = S.phase === 'early' || S.phase === 'anoc' ? { date: `${b}-10-14`, label: 'before AEP opens' }
    : S.phase === 'aep' ? { date: S.aep_end, label: 'before AEP closes' }
    : S.phase === 'after' || S.phase === 'oep' ? { date: S.oep_end, label: 'before OEP closes' } : null;
  S.lede = {
    early: `Reviews for ${P} plans. Your clients get their Annual Notice of Change by Sep 30; AEP opens Oct 15.`,
    anoc: `The ANOCs are out: your clients know what changes in ${P}. AEP opens Oct 15.`,
    aep: `AEP is on until Dec 7: a change made now starts Jan 1.`,
    after: `AEP closed Dec 7. A Medicare Advantage member can still switch once from Jan 1 to Mar 31 (OEP).`,
    oep: `OEP until Mar 31: a Medicare Advantage member can switch plans once, if they ask. Don’t bring it up yourself.`,
    off: `The ${P} review season is nearly over. Reviews for ${P + 1} plans start July 1.`,
  }[S.phase];
  return S;
}

// ---- saved state ----
function sanitizeEntry(v) {
  if (!isObj(v) || !validDate(v.d) || !own(OUTCOMES, String(v.o))) return null;
  const e = { d: v.d, o: String(v.o) };
  if (e.o === 'booked' || e.o === 'callback') { if (!validDate(v.on)) return null; e.on = v.on; }
  if (e.o === 'kept' || e.o === 'changed' || e.o === 'added') {
    const k = Math.floor(Number(v.k)); if (k > 0 && k <= ALL_CHECKS) e.k = k;
  }
  if (e.o === 'changed' && own(CHANGES, String(v.ch))) e.ch = String(v.ch);
  const n = cleanText(v.n, NOTE_MAX); if (n) e.n = n;
  return e;
}
function sanitizeLog(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) { const e = sanitizeEntry(v); if (e) out.push(e); }
  out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));   // stable: same-day entries keep their order
  return out.slice(-MAX_LOG);
}
function sanitizeState(state) {
  const out = { c: {} };
  if (!isObj(state) || !isObj(state.c)) return out;
  const keep = [];
  for (const k of Object.keys(state.c)) {
    if (!ID_RE.test(k) || !own(state.c, k)) continue;
    const log = sanitizeLog(state.c[k]); if (log.length) keep.push([k, log]);
  }
  // an account with thousands of clients over the years: keep the ones logged most lately
  if (keep.length > MAX_CLIENTS) keep.sort((a, b) => (b[1][b[1].length - 1].d < a[1][a[1].length - 1].d ? -1 : 1)).splice(MAX_CLIENTS);
  for (const [k, log] of keep) out.c[k] = log;
  return out;
}
const isEmptyState = st => !st || !isObj(st.c) || !Object.keys(st.c).length;
function need(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * Apply one change from the agent (returns { state, id, entry? } with a new, tidied state; throws on bad input).
 *   log      {client | id, outcome, date?, on?, checks?, change?, note?}
 *            outcome: kept | changed | added | declined (the review's outcome), booked | callback (with `on`, the day
 *            booked or to call back), noanswer. date: when (today if none). checks: the call script's ticks, as
 *            keys (['soa', 'anoc', ...]); change: how a client is changing plan.
 *   remove   {id, i}          take one entry off a client's log (by its place in the log)
 *   restore  {id, log}        Undo: put a client's log back as it was (an empty log removes them)
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  let id = String(o.id || '');
  if (!ID_RE.test(id) && action === 'log') { const nm = cleanText(o.client, 120); need(nm, 'pick the client'); id = clientId(nm); }
  need(ID_RE.test(id), 'invalid client id');
  if (action === 'restore') {
    const log = sanitizeLog(o.log);
    if (log.length) st.c[id] = log; else delete st.c[id];
    return { state: sanitizeState(st), id };
  }
  if (action === 'remove') {
    const log = st.c[id], i = Number(o.i);
    need(log && Number.isInteger(i) && i >= 0 && i < log.length, 'nothing to remove');
    log.splice(i, 1); if (!log.length) delete st.c[id];
    return { state: sanitizeState(st), id };
  }
  need(action === 'log', 'unknown action');
  const outcome = String(o.outcome || '');
  need(own(OUTCOMES, outcome), 'pick what happened');
  let d = today;
  if (o.date != null && o.date !== '') { need(validDate(o.date) && o.date >= '2000-01-01', 'the date must be a date'); need(o.date <= today, 'the date can’t be in the future'); d = o.date; }
  const e = { d, o: outcome };
  if (outcome === 'booked' || outcome === 'callback') {
    need(validDate(o.on), outcome === 'booked' ? 'put in the day of the review' : 'put in the day to call back');
    need(o.on >= d, 'that day has gone by');
    need(o.on <= addDays(d, 366), 'that’s more than a year away');
    e.on = o.on;
  }
  if (outcome === 'kept' || outcome === 'changed' || outcome === 'added') {
    const keys = Array.isArray(o.checks) ? o.checks.map(String) : [];
    let k = 0;
    for (const key of keys) { const i = CHECKS.findIndex(c => c.k === key); need(i >= 0, 'unknown checklist item'); k |= 1 << i; }
    if (k) e.k = k;
  }
  if (outcome === 'changed' && o.change != null && o.change !== '') { need(own(CHANGES, String(o.change)), 'pick the change'); e.ch = String(o.change); }
  const n = cleanText(o.note, NOTE_MAX); if (n) e.n = n;
  const log = st.c[id] || [];
  need(Object.keys(st.c).length < MAX_CLIENTS || st.c[id], `at most ${MAX_CLIENTS} clients in the log`);
  log.push(e); st.c[id] = log;
  return { state: sanitizeState(st), id, entry: e };
}

// In force: not charged back or lost, and paying residual (or written lately and waiting for it), as referrals.js.
function inForce(p, t0) {
  if (p.hasChargeback || p.loss_type || p.passed) return false;   // passed: whose client has passed away (lists.js passedAway)
  if (p.status === 'Yes' || p.unpaid) return true;
  if (p.status !== 'No Residual') return false;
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
// The next time a policy written on `from` renews, on or after `today` (Feb 29 renews Feb 28 in other years).
function nextAnniversary(from, today) {
  if (!validDate(from)) return null;
  const m = from.slice(5, 7), dd = from.slice(8, 10);
  for (let y = Number(today.slice(0, 4)); y <= Number(today.slice(0, 4)) + 1; y++) {
    let d = `${y}-${m}-${dd}`; if (!validDate(d)) d = `${y}-${m}-28`;
    if (d >= today && d > from) return d;
  }
  return null;
}
const entryLabel = e => e.o === 'changed' && e.ch ? `${OUTCOMES.changed}: ${CHANGES[e.ch].replace(/^A /, 'a ').replace(/^To /, 'to ')}` : OUTCOMES[e.o];

/**
 * state: the saved log. pols: the book's policies (aggregate's lifecycle rows). opts: { today, asOf (the newest
 * statement, for what's in force), clients (aggregate's client rows: client, cross_sell), fu (the Follow-ups marks,
 * to show a review call done or snoozed there) }.
 */
function buildReviews(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const asOf = validDate(opts.asOf) ? opts.asOf : today;
  const t0 = ms(asOf < today ? asOf : today);
  const S = seasonOf(today);
  const st = sanitizeState(state);
  const cross = new Map();
  for (const c of (opts.clients || [])) if (c && c.client && c.cross_sell) cross.set(c.client, String(c.cross_sell));

  // every client with a Medicare plan in force
  const by = new Map();
  const older = new Set();
  for (const p of (pols || [])) {
    if (p && p.client && p.before && !p.zero) older.add(p.client);   // sold before the first statement: since when isn't known
    if (!p || !p.client || !inForce(p, t0)) continue;
    const c = by.get(p.client) || { client: p.client, fams: new Set(), carriers: new Set(), policies: 0, residual_year: 0, since: null, ms_from: [] };
    c.fams.add(p.family); if (p.carrier) c.carriers.add(p.carrier); c.policies++;
    c.residual_year += annualResidual(p);
    const since = [p.firstAdvance, p.firstResidual].filter(Boolean).sort()[0];
    if (since && (!c.since || since < c.since)) c.since = since;
    if (p.family === 'Med Supp' && p.firstAdvance) c.ms_from.push(p.firstAdvance);
    by.set(p.client, c);
  }
  const out = { today, as_of: asOf, season: S, outcomes: OUTCOMES, changes: CHANGES, status_labels: STATUS, checks: CHECKS, script: SCRIPT,
    retry_days: RETRY_DAYS, clients: [], months: [], totals: null, home: null, followups: [] };
  const firstCut = addDays(S.start, -FIRST_DAYS);
  for (const c of by.values()) {
    if (!MEDICARE.some(f => c.fams.has(f))) continue;
    const id = clientId(c.client), log = st.c[id] || [];
    const lines = LINE_ORDER.filter(f => c.fams.has(f));
    const kind = c.fams.has('Medicare Advantage') || c.fams.has('Part D (PDP)') ? 'ma' : 'ms';
    const inS = log.filter(e => e.d >= S.start && e.d <= S.end);
    const before = log.filter(e => e.d < S.start && FINAL.includes(e.o));
    const prev = before.length ? before[before.length - 1] : null;
    let fin = null; for (const e of inS) if (FINAL.includes(e.o)) fin = e;
    const lastPend = inS.length ? inS[inS.length - 1] : null;
    const attempts = inS.filter(e => e.o === 'noanswer').length;
    let status = 'todo', on = null, last = null;
    if (fin) { status = fin.o === 'declined' ? 'declined' : 'reviewed'; last = fin; }
    else if (lastPend) { last = lastPend; status = lastPend.o === 'noanswer' ? 'tried' : lastPend.o; on = lastPend.on || null; }
    const retryOn = status === 'tried' ? addDays(last.d, RETRY_DAYS) : null;
    const dueOn = on || retryOn;
    const due_now = (status === 'booked' || status === 'callback' || status === 'tried') && dueOn <= today;
    // things to bring up
    const points = [];
    if (c.fams.has('Medicare Advantage')) points.push('Their plan changes every January: go over the ANOC');
    else if (c.fams.has('Part D (PDP)')) points.push('Part D premiums and formularies change every January');
    const renew = c.ms_from.map(d => nextAnniversary(d, today)).filter(Boolean).sort()[0];
    if (renew && days(today, renew) <= RENEW_DAYS) points.push(`Supplement renews ${short(renew)}: the rate usually goes up then`);
    if (cross.has(c.client)) points.push(`Not with you yet: ${cross.get(c.client)}`);
    const first = !!c.since && !older.has(c.client) && c.since >= firstCut && !prev;
    if (first) points.push('First annual review with you');
    if (prev) points.push(`Last review ${short(prev.d)}: ${entryLabel(prev).toLowerCase()}`);
    let next;
    if (status === 'reviewed' || status === 'declined') {
      next = status === 'declined' ? `Not this year (${short(fin.d)}).` : `${entryLabel(fin)}. Reviewed ${short(fin.d)}${fin.k ? `, ${bits(fin.k)} of ${CHECKS.length} on the checklist` : ''}.`;
    } else if (status === 'booked') next = on < today ? `The review was booked for ${short(on)}: log how it went.` : on === today ? 'Review booked for today.' : `Review booked for ${short(on)}.`;
    else if (status === 'callback') next = on < today ? `Call back was due ${short(on)}.` : on === today ? 'Call back today.' : `Call back ${short(on)}.`;
    else if (status === 'tried') next = `No answer ${attempts === 1 ? 'once' : attempts + ' times'}, last ${short(last.d)}. ` + (attempts >= 3 ? 'Try a text or a letter.' : due_now ? 'Call again now.' : `Call again from ${short(retryOn)}.`);
    else next = S.phase === 'early' || S.phase === 'anoc' ? 'Book their review before AEP opens Oct 15.'
      : S.phase === 'aep' ? 'Review before Dec 7, while a change can still start Jan 1.'
      : (S.phase === 'after' || S.phase === 'oep') && c.fams.has('Medicare Advantage') ? 'Medicare Advantage: a change is possible until Mar 31 (OEP), if they ask for one.'
      : 'Review their cover for the year ahead.';
    out.clients.push({ id, client: c.client, kind, lines, carriers: [...c.carriers].sort(), policies: c.policies, residual_year: round2(c.residual_year),
      since: older.has(c.client) ? null : c.since, first_review: first, points, status, status_label: STATUS[status], on, due_now, overdue: dueOn && dueOn < today ? days(dueOn, today) : 0,
      retry_on: retryOn, attempts, next,
      last: last ? { d: last.d, o: last.o, label: entryLabel(last), on: last.on || null, checks: last.k ? bits(last.k) : 0,
        ticked: last.k ? CHECKS.filter((x, i) => last.k & (1 << i)).map(x => x.k) : [], change: last.ch || '', note: last.n || '' } : null,
      prev: prev ? { d: prev.d, o: prev.o, label: entryLabel(prev) } : null,
      history: log.map((e, i) => ({ i, d: e.d, o: e.o, label: entryLabel(e), on: e.on || null, k: e.k || 0, checks: e.k ? bits(e.k) : 0, ch: e.ch || '', note: e.n || '',
        in_season: e.d >= S.start && e.d <= S.end })).reverse(),
      log });
  }
  // the order to work through: due now, to do (Medicare Advantage / Part D first, most residual), booked, done
  const rank = c => c.due_now ? 0 : c.status === 'todo' ? 1 : c.status === 'booked' || c.status === 'callback' ? 2 : c.status === 'tried' ? 3 : c.status === 'reviewed' ? 4 : 5;
  const at = c => c.on || c.retry_on || '';
  out.clients.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 1 ? (a.kind === b.kind ? 0 : a.kind === 'ma' ? -1 : 1) || b.residual_year - a.residual_year : 0)
    || (rank(a) === 0 || rank(a) === 2 || rank(a) === 3 ? (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) : 0)
    || (rank(a) >= 4 ? (a.last.d < b.last.d ? 1 : a.last.d > b.last.d ? -1 : 0) : 0)
    || b.residual_year - a.residual_year
    || (a.client < b.client ? -1 : a.client > b.client ? 1 : 0));

  // the season's numbers
  const C = out.clients;
  const T = { clients: C.length, reviewed: 0, declined: 0, done: 0, todo: 0, booked: 0, callback: 0, tried: 0, due_now: 0, open: 0, pct: 0,
    residual: 0, residual_open: 0, by_outcome: { kept: 0, changed: 0, added: 0, declined: 0 }, week: 0, checks_avg: null,
    target: S.target, days_left: null, weeks_left: null, per_week: null, first: 0 };
  let ckN = 0, ckSum = 0;
  const weekAgo = addDays(today, -6);
  for (const c of C) {
    T[c.status]++; if (c.due_now) T.due_now++; if (c.first_review) T.first++;
    T.residual += c.residual_year;
    if (c.status === 'reviewed' || c.status === 'declined') {
      T.by_outcome[c.last.o]++; if (c.last.d >= weekAgo) T.week++;
      if (c.status === 'reviewed') { ckN++; ckSum += c.last.checks; }
    } else T.residual_open += c.residual_year;
  }
  T.done = T.reviewed + T.declined; T.open = T.clients - T.done;
  T.pct = T.clients ? round0(T.done / T.clients * 100) : 0;
  T.residual = round2(T.residual); T.residual_open = round2(T.residual_open);
  T.checks_avg = ckN ? round1(ckSum / ckN) : null;
  if (S.target && S.target.date >= today) {
    T.days_left = days(today, S.target.date);
    T.weeks_left = Math.max(1, Math.ceil((T.days_left + 1) / 7));
    T.per_week = T.open ? Math.ceil(T.open / T.weeks_left) : 0;
  }
  out.totals = T;
  // reviews logged each month of the season (Jul to Jun)
  const y0 = S.plan_year - 1;
  for (let i = 0; i < 12; i++) {
    const y = i < 6 ? y0 : y0 + 1, m = (i + 6) % 12, ym = `${y}-${String(m + 1).padStart(2, '0')}`;
    let n = 0; for (const c of C) if ((c.status === 'reviewed' || c.status === 'declined') && c.last.d.slice(0, 7) === ym) n++;
    out.months.push({ month: ym, label: MONTHS[m], year: y, reviews: n, now: ym === today.slice(0, 7), future: ym > today.slice(0, 7),
      aep: m === 9 || m === 10 || m === 11 });
  }
  out.followups = reviewFollowups(out, opts.fu, today);
  out.home = reviewsHome(out);
  for (const c of C) delete c.log;
  return out;
}

// Follow-ups items for the review calls that are due: a booked review or a call back on (or past) its day, a retry
// after no answer, a plan change to confirm went through. Each id is new for each date, so a new call back is a new
// item; marks (done, snoozed) come from the Follow-ups state as for every other item.
function reviewFollowups(R, fu, today) {
  const items = [];
  const S = R.season;
  for (const c of R.clients) {
    const base = { kind: 'review', rid: c.id, client: c.client, policy: '', carrier: c.carriers[0] || '', product: '', family: c.lines.join(', '),
      amount: c.residual_year || null };
    if (c.due_now) {
      const sub = c.status === 'tried' ? 'retry' : c.status, date = c.on || c.retry_on;
      const why = sub === 'booked' ? `Annual review booked for ${short(date)}${c.last.note ? ` (${c.last.note})` : ''}. Log how it went on Annual reviews.`
        : sub === 'callback' ? `Asked you to call back ${short(date)} for their annual review${c.last.note ? ` (${c.last.note})` : ''}.`
        : `No answer to the annual review call ${c.attempts === 1 ? 'once' : c.attempts + ' times'}, last ${short(c.last.d)}.${c.attempts >= 3 ? ' Try a text or a letter.' : ' Call again.'}`;
      items.push({ ...base, id: hash12(`review|${sub}|${c.id}|${date}`), review: sub, date, due: date, why });
    }
    if (c.status === 'reviewed' && c.last.o === 'changed') {
      const since = days(c.last.d, today);
      if (since >= CONFIRM_FROM && since <= CONFIRM_UNTIL && c.last.d >= S.start)
        items.push({ ...base, id: hash12(`review|confirm|${c.id}|${c.last.d}`), review: 'confirm', date: c.last.d, due: addDays(c.last.d, CONFIRM_FROM),
          why: `${c.last.label} at their review ${short(c.last.d)}. Check it went through: the new plan’s welcome letter or ID card, and no gap in cover.` });
    }
  }
  const marks = isObj(fu) ? fu : {};
  return items.map(it => {
    const e = own(marks, it.id) && isObj(marks[it.id]) ? marks[it.id] : null;
    const status = !e ? 'open' : e.s === 'done' ? 'done' : e.s === 'snooze' && e.until && e.until > today ? 'snoozed' : 'open';
    return { ...it, status, done_at: status === 'done' ? (e.at || null) : null, until: status === 'snoozed' ? e.until : null };
  }).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.client < b.client ? -1 : 1));
}

// Home: the review calls due now, and the season's pace while reviews matter (July to AEP's close). Null when neither.
function reviewsHome(R) {
  const T = R.totals, S = R.season;
  const due = R.clients.filter(c => c.due_now);
  const season = (S.phase === 'early' || S.phase === 'anoc' || S.phase === 'aep') && T.open > 0;
  if (!due.length && !season) return null;
  const rows = due.map(c => ({ id: c.id, client: c.client, status: c.status, tag: c.status === 'tried' ? 'Call again' : c.status === 'booked' ? 'Booked' : 'Call back', text: c.next }));
  if (rows.length < HOME_MAX && season)
    for (const c of R.clients) { if (rows.length >= HOME_MAX) break; if (c.status === 'todo') rows.push({ id: c.id, client: c.client, status: 'todo', tag: 'To do', text: c.points[0] ? c.points[0] + '.' : c.next }); }
  const pace = T.per_week ? `${plural(T.open, 'client', 'clients')} to go: about ${T.per_week} a week to finish ${T.target.label} (${short(T.target.date)}).`
    : T.open ? `${plural(T.open, 'client', 'clients')} to go.` : '';
  return { title: `${T.done} of ${plural(T.clients, 'client', 'clients')} reviewed for ${S.plan_year}`, pace, pct: T.pct, due: due.length,
    rows: rows.slice(0, HOME_MAX), more: Math.max(0, (due.length + (season ? T.todo : 0)) - Math.min(HOME_MAX, rows.length)) };
}

module.exports = { buildReviews, reviewFollowups, reviewsHome, applyAction, sanitizeState, isEmptyState, seasonOf, clientId, nextAnniversary,
  OUTCOMES, FINAL, CHANGES, STATUS, CHECKS, SCRIPT, PHASES, RETRY_DAYS, MAX_CLIENTS, MAX_LOG, NOTE_MAX };
