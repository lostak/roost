'use strict';
// ---- Lapses: how each month's business holds, who stopped paying and why, and what it cost ----------------------
// The same file in Roost and HiStak; only where the save log is kept differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Persistency by the month a policy was written (a cohort): of the policies written in a month, how many were still
// paying 3, 6 and 12 months later; the same by carrier and by line of business. A policy counts at a mark only once
// it's that old on the newest statement, so a young month shows "of 4 old enough", never a guess.
//
// Lapses: every policy the client really left (a chargeback with no replacement, or residual that stopped with nothing
// replacing it; a client who moved to a new plan with you, found by Plan changes, or a rewrite, isn't one), with the
// likely reason read from the statements: inside the 90-day window, in the first year, at AEP or in OEP (the old plan
// stops paying at the year's end), everything they had stopping at once (often a death, a move into care or onto
// Medicaid), a premium that stopped (non-pay), a mid-year Medicare change (a move, Medicaid / Extra Help, an employer
// plan), a price that went up shortly before (premiums.js), an annuity surrendered. What it cost: the residual a year each was paying and what was clawed back, by the
// year it was lost.
//
// The agent works the list: a save call booked for a day, no answer, saved, or gone with the real reason. A save call
// whose day has come (or a retry three days after no answer) is a Follow-ups item (kind "save"); a lapse the agent has
// logged leaves Follow-ups' own "Residual stopped" / "Chargeback" calls, so it isn't on the list twice.
//
// Saved state: { p: { <policy id>: [ { d: 'YYYY-MM-DD', o: outcome, on?: 'YYYY-MM-DD', r?: reason, n?: note } ] } }. A
// policy is a short opaque id (a hash of the client's name and the policy number), so neither sits in the saved state.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const MARKS = [3, 6, 12];          // months after writing: still paying?
const COHORT_MONTHS = 18;          // writing months shown, newest first
const WORK_DAYS = 365;             // lost within a year of the newest statement: on the list to work
const RAPID_DAYS = 150;            // charged back within this of writing, with no residual: the 90-day window (chargebacks post late)
const FIRST_YEAR_DAYS = 400;      // charged back within this of writing: the first policy year (as aggregate's initial window)
const TOGETHER_DAYS = 60;          // every policy a client had stopping within this many days of each other
const RETRY_DAYS = 3;              // no answer: try again after this many days
const MIN_RATED = 3;               // fewer policies than this old enough: too few to rate
const MAX_POLICIES = 3000, MAX_LOG = 12, NOTE_MAX = 200;
const ID_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PREMIUM_LINES = ['Med Supp', 'Dental / Vision', 'Hospital / Supplemental', 'Life / Final Expense'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// What the statements suggest, and what to say on the call.
const REASONS = {
  rapid: { tag: 'Inside 90 days', label: 'Left inside 90 days', hint: 'Charged back before it paid any residual: they changed their mind, or another agent moved them. Ask what happened; if it was the plan, a better fit can be written.' },
  first_year: { tag: 'First year', label: 'Left in the first year', hint: 'Charged back after paying for a while. Ask why they left; a rewrite earns a fresh commission.' },
  aep: { tag: 'AEP switch', label: 'Changed plan at AEP', hint: 'The old plan stopped paying at the end of the year: they changed plan at AEP, not through you. Ask who helped them, and if the new plan fits.' },
  oep: { tag: 'OEP switch', label: 'Changed plan in OEP', hint: 'Stopped early in the year: a switch in OEP (Jan 1 to Mar 31). Ask what the new plan does better.' },
  together: { tag: 'All at once', label: 'Everything stopped at once', hint: 'Every policy they had with you stopped within two months: often a death, a move into care or onto Medicaid. Call the family gently before anything else.' },
  price: { tag: 'Price went up', label: 'Left after a price increase', hint: 'The price went up in their last months. Ask what they pay now: another company may cost less for the same coverage.' },
  nonpay: { tag: 'Non-pay', label: 'Stopped paying the premium', hint: 'A premium plan that stopped mid-year: non-pay or a cancellation. A call inside the grace period can save it.' },
  midyear: { tag: 'Mid-year', label: 'Left mid-year', hint: 'A Medicare plan that stopped mid-year: a move, Medicaid or Extra Help, an employer or VA plan, or a Special Enrollment Period. Ask what changed.' },
  annuity: { tag: 'Surrendered', label: 'Annuity surrendered or moved', hint: 'The trail stopped: surrendered, annuitized or moved to another company. Ask where the money went.' },
  older: { tag: 'Charged back', label: 'Charged back', hint: 'Sold before your first statement here, and taken back since. Ask what happened; if it was the plan, a better fit can be written.' },
  other: { tag: 'Stopped', label: 'Stopped paying', hint: 'Residual stopped with nothing replacing it. Ask what happened.' },
};
// What the agent learned (a lapse marked gone).
const GONE = { died: 'Passed away', agent: 'Went with another agent', cost: 'Cost', plan: 'Changed plan on their own', moved: 'Moved away',
  medicaid: 'Medicaid or Extra Help', employer: 'Employer or VA cover', nonpay: 'Didn’t pay the premium', other: 'Something else' };
const OUTCOMES = { call: 'Save call booked', noanswer: 'No answer', letter: 'Letter sent', saved: 'Saved', gone: 'Gone' };
const STATUS = { open: 'To work', wait: 'Waiting for April 1', call: 'Call booked', tried: 'No answer yet', wrote: 'Letter sent', saved: 'Saved', gone: 'Gone' };

// Who may be called. Somebody who left a Medicare Advantage or Part D plan is a former enrollee: a call, a text or a
// voicemail to them counts as unsolicited unless they asked for it (42 CFR 422.2264 and 423.2264, (a)(2)(iv)); mail is
// allowed. And from January 1 to March 31 nobody who picked a new plan at AEP (from October 15) may be contacted at all
// unless they come first (42 CFR 422.2263(b)(7)(ii)(D)). '' : call as usual; 'write'; 'wait' until April 1.
const PLAN_LINES = ['Medicare Advantage', 'Part D (PDP)'];
const RULES = {
  write: { tag: 'Write, don’t call', why: 'They left a Medicare plan. Medicare allows no call, text or voicemail about it unless they ask for one; a letter is fine.', next: 'Send a letter, and call only if they ask you to.' },
  wait: { tag: 'Wait until April 1', why: 'They changed their Medicare plan at AEP. Until March 31 Medicare allows no call, text or letter unless they get in touch first.', next: 'Leave them be until April 1, unless they get in touch.' },
};
const PORTAL = 'If the carrier’s site still shows the plan active, they never left: call, and chase the missing pay.';
function leftRule(family, ended, today) {
  if (!PLAN_LINES.includes(family) || !DATE_RE.test(String(today || ''))) return '';
  return today.slice(5) <= '03-31' && String(ended || '') >= `${Number(today.slice(0, 4)) - 1}-10-15` ? 'wait' : 'write';
}
const andList = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || '';

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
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
const normPol = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const short = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };
const monthLabel = ym => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
// The same day N months on (the 31st becomes the month's last day).
function addMonths(iso, n) {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1 + n, d = Number(iso.slice(8, 10));
  const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the scheme reviews.js and referrals.js use): the same on
// the server, the desktop and a phone.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
const policyId = (client, policy) => hash12('lapse|' + normName(client) + '|' + normPol(policy));

// Rough yearly value of a residual stream (average payment x how often it paid), as in followups.js.
function annualResidual(p) {
  const n = p.residualPayments || 0;
  if (!(p.residual > 0) || !n) return 0;
  const span = p.firstResidual && p.lastResidual ? (ms(p.lastResidual) - ms(p.firstResidual)) / DAY : 0;
  const perYear = (n > 1 && span > 0) ? Math.min(52, Math.max(1, 365 / (span / (n - 1)))) : p.every ? 365 / p.every : 12;
  return round2(p.residual / n * perYear);
}

// ---- saved state ----
function sanitizeEntry(v) {
  if (!isObj(v) || !validDate(v.d) || !own(OUTCOMES, String(v.o))) return null;
  const e = { d: v.d, o: String(v.o) };
  if (e.o === 'call') { if (!validDate(v.on)) return null; e.on = v.on; }
  if (e.o === 'gone' && own(GONE, String(v.r))) e.r = String(v.r);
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
  const out = { p: {} };
  if (!isObj(state) || !isObj(state.p)) return out;
  const keep = [];
  for (const k of Object.keys(state.p)) {
    if (!ID_RE.test(k) || !own(state.p, k)) continue;
    const log = sanitizeLog(state.p[k]); if (log.length) keep.push([k, log]);
  }
  // years of lapses: keep the ones logged most lately
  if (keep.length > MAX_POLICIES) keep.sort((a, b) => (b[1][b[1].length - 1].d < a[1][a[1].length - 1].d ? -1 : 1)).splice(MAX_POLICIES);
  for (const [k, log] of keep) out.p[k] = log;
  return out;
}
const isEmptyState = st => !st || !isObj(st.p) || !Object.keys(st.p).length;
function need(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * Apply one change from the agent (returns { state, id, entry? } with a new, tidied state; throws on bad input).
 *   log      {id | client + policy, outcome, date?, on?, reason?, note?}
 *            outcome: call (a save call booked, with `on`, its day) | noanswer | letter | saved | gone (reason: one of GONE).
 *            date: when (today if none).
 *   letters  {ids, off?}      a letter sent today about each of these policies; off takes today's back (Undo)
 *   remove   {id, i}          take one entry off a policy's log (by its place in the log)
 *   restore  {id, log}        Undo: put a policy's log back as it was (an empty log removes it)
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  if (action === 'letters') {
    need(Array.isArray(o.ids) && o.ids.length && o.ids.length <= MAX_POLICIES && o.ids.every(x => ID_RE.test(String(x))), 'pick who it went to');
    let n = 0;
    for (const k of new Set(o.ids)) {
      const log = st.p[k] || [], at = log.map(e => e.o === 'letter' && e.d === today).lastIndexOf(true);
      if (o.off ? at < 0 : at >= 0) continue;
      if (o.off) log.splice(at, 1); else { need(st.p[k] || Object.keys(st.p).length < MAX_POLICIES, `at most ${MAX_POLICIES} policies in the log`); log.push({ d: today, o: 'letter' }); }
      if (log.length) st.p[k] = log; else delete st.p[k];
      n++;
    }
    return { state: sanitizeState(st), n };
  }
  let id = String(o.id || '');
  if (!ID_RE.test(id) && action === 'log') {
    const nm = cleanText(o.client, 120), pol = cleanText(o.policy, 60);
    need(nm && pol, 'pick the policy'); id = policyId(nm, pol);
  }
  need(ID_RE.test(id), 'invalid policy id');
  if (action === 'restore') {
    const log = sanitizeLog(o.log);
    if (log.length) st.p[id] = log; else delete st.p[id];
    return { state: sanitizeState(st), id };
  }
  if (action === 'remove') {
    const log = st.p[id], i = Number(o.i);
    need(log && Number.isInteger(i) && i >= 0 && i < log.length, 'nothing to remove');
    log.splice(i, 1); if (!log.length) delete st.p[id];
    return { state: sanitizeState(st), id };
  }
  need(action === 'log', 'unknown action');
  const outcome = String(o.outcome || '');
  need(own(OUTCOMES, outcome), 'pick what happened');
  let d = today;
  if (o.date != null && o.date !== '') { need(validDate(o.date) && o.date >= '2000-01-01', 'the date must be a date'); need(o.date <= today, 'the date can’t be in the future'); d = o.date; }
  const e = { d, o: outcome };
  if (outcome === 'call') {
    need(validDate(o.on), 'put in the day to call');
    need(o.on >= d, 'that day has gone by');
    need(o.on <= addDays(d, 183), 'that’s more than six months away');
    e.on = o.on;
  }
  if (outcome === 'gone' && o.reason != null && o.reason !== '') { need(own(GONE, String(o.reason)), 'pick why they left'); e.r = String(o.reason); }
  const n = cleanText(o.note, NOTE_MAX); if (n) e.n = n;
  const log = st.p[id] || [];
  need(Object.keys(st.p).length < MAX_POLICIES || st.p[id], `at most ${MAX_POLICIES} policies in the log`);
  log.push(e); st.p[id] = log;
  return { state: sanitizeState(st), id, entry: e };
}

// ---- reading the statements ----
// When a policy was written: its first initial commission, else its first residual (one sold before the first statement: the
// first time it is seen here, which says nothing about its age).
const writtenOn = p => [p.firstAdvance, p.firstResidual, p.before ? p.lastChargeback : null].filter(validDate).sort()[0] || null;
const RUN_OUT = 'Sold before your first statement: some plans pay renewals for a set number of years, so see on the carrier’s site if it is still active before you call.';
// A real loss: charged back or residual stopped, with no replacement (a move or a rewrite isn't one).
const isLoss = p => !p.moved && (p.loss_type === 'chargeback' || p.loss_type === 'lapse');
// The day it was lost (when it shows on the statements) and the day it last paid (what the cohort marks use).
const lostOn = p => p.loss_type === 'chargeback' ? ([p.lastChargeback, p.firstAdvance].find(validDate) || null) : (validDate(p.lastResidual) ? p.lastResidual : null);
const paidUntil = p => validDate(p.lastResidual) ? p.lastResidual : writtenOn(p);

function likelyReason(p, together, risen) {
  if (p.loss_type === 'chargeback' && p.before && !together) return 'older';
  if (p.loss_type === 'chargeback' && !p.before) {
    const w = writtenOn(p), when = lostOn(p), d = w && when ? days(w, when) : 0;
    if (!(p.residualPayments > 0) && d <= RAPID_DAYS) return 'rapid';
    if (d <= FIRST_YEAR_DAYS) return 'first_year';
  }
  if (together) return 'together';
  if (risen) return 'price';
  // when it last paid (a chargeback past the first year: when it was charged back, if it never paid residual)
  const month = Number(String(validDate(p.lastResidual) ? p.lastResidual : lostOn(p) || '').slice(5, 7));
  if (p.family === 'Annuity') return 'annuity';
  if (p.family === 'Medicare Advantage' || p.family === 'Part D (PDP)') {
    if (p.every && p.missedOn && p.loss_type !== 'chargeback') return p.missedOn.slice(0, 4) !== p.lastResidual.slice(0, 4) ? 'aep' : 'midyear';   // paid by the quarter or the year: between which two payments
    if (month === 11 || month === 12 || month === 1) return 'aep';
    if (p.family === 'Medicare Advantage' && month >= 2 && month <= 4) return 'oep';
    return 'midyear';
  }
  if (PREMIUM_LINES.includes(p.family)) return 'nonpay';
  return 'other';
}

/**
 * state: the saved log. pols: the book's policies (aggregate's lifecycle rows, after Plan changes' applyMoves).
 * opts: { today, asOf (the newest statement), risen (policy -> { d, p }: its price went up by p% shortly before it stopped; premiums.js), fu (the Follow-ups marks, to show a save call done or snoozed there) }.
 */
function buildLapses(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const asOf = validDate(opts.asOf) ? opts.asOf : today;
  const st = sanitizeState(state);
  const list = (pols || []).filter(p => p && p.client && writtenOn(p));

  // a client whose every policy (two or more) stopped within TOGETHER_DAYS of each other
  const byClient = new Map();
  for (const p of list) { const k = normName(p.client); (byClient.get(k) || byClient.set(k, []).get(k)).push(p); }
  const together = new Set();
  for (const [k, ps] of byClient) {
    if (ps.length < 2 || !ps.every(isLoss)) continue;
    const ends = ps.map(lostOn).filter(Boolean).sort();
    if (ends.length === ps.length && days(ends[0], ends[ends.length - 1]) <= TOGETHER_DAYS) together.add(k);
  }

  // ---- cohorts: still paying 3, 6 and 12 months after it was written ----
  const blank = key => ({ key, written: 0, lost: 0, residual_lost: 0, m: MARKS.map(() => ({ n: 0, kept: 0 })) });
  const months = new Map(), carriers = new Map(), lines = new Map(), all = blank('all');
  const cut = addMonths(asOf.slice(0, 7) + '-01', -(COHORT_MONTHS - 1)).slice(0, 7);
  for (const p of list) {
    if (p.before) continue;                                     // no sale here: its age isn't known
    const w = writtenOn(p), loss = isLoss(p), until = paidUntil(p), ym = w.slice(0, 7);
    if (w > asOf) continue;
    const groups = [all, carriers.get(p.carrier || 'Unknown') || carriers.set(p.carrier || 'Unknown', blank(p.carrier || 'Unknown')).get(p.carrier || 'Unknown'),
      lines.get(p.family || 'Other') || lines.set(p.family || 'Other', blank(p.family || 'Other')).get(p.family || 'Other')];
    if (ym >= cut) groups.push(months.get(ym) || months.set(ym, blank(ym)).get(ym));
    const resid = loss ? annualResidual(p) : 0;
    for (const g of groups) {
      g.written++; if (loss) { g.lost++; g.residual_lost += resid; }
      MARKS.forEach((mk, i) => {
        const at = addMonths(w, mk);
        if (at > asOf) return;                                  // not that old yet
        g.m[i].n++;
        // charged back before any residual: lost from the start; a lapse: still paying if its last residual reached the mark
        if (!loss || (until && until >= at && !(p.loss_type === 'chargeback' && !(p.residualPayments > 0)))) g.m[i].kept++;
      });
    }
  }
  const finish = g => ({ key: g.key, label: g.key === 'all' ? 'All' : /^\d{4}-\d{2}$/.test(g.key) ? monthLabel(g.key) : g.key,
    written: g.written, lost: g.lost, residual_lost: round2(g.residual_lost),
    marks: g.m.map((x, i) => ({ months: MARKS[i], n: x.n, kept: x.kept, pct: x.n ? round0(x.kept / x.n * 100) : null,
      partial: x.n > 0 && x.n < g.written, few: x.n > 0 && x.n < MIN_RATED })) });
  const cohorts = {
    marks: MARKS,
    all: finish(all),
    by_month: [...months.values()].sort((a, b) => (a.key < b.key ? 1 : -1)).map(finish),
    by_carrier: [...carriers.values()].sort((a, b) => b.written - a.written || (a.key < b.key ? -1 : 1)).map(finish),
    by_line: [...lines.values()].sort((a, b) => b.written - a.written || (a.key < b.key ? -1 : 1)).map(finish),
  };
  // the weakest carrier and line at 12 months (or 6, early on), of those with enough to go on
  const weakest = rows => {
    for (const i of [2, 1, 0]) {
      const r = rows.filter(x => x.marks[i].n >= MIN_RATED && x.marks[i].pct != null).sort((a, b) => a.marks[i].pct - b.marks[i].pct || b.written - a.written)[0];
      if (r) return r.marks[i].pct < (cohorts.all.marks[i].pct == null ? 101 : cohorts.all.marks[i].pct) ? { key: r.key, months: MARKS[i], pct: r.marks[i].pct, n: r.marks[i].n } : null;
    }
    return null;
  };
  cohorts.weak_carrier = weakest(cohorts.by_carrier);
  cohorts.weak_line = weakest(cohorts.by_line);

  // ---- the lapses ----
  const out = { today, as_of: asOf, reasons: REASONS, rules: RULES, gone_reasons: GONE, outcomes: OUTCOMES, status_labels: STATUS, cohorts,
    lapses: [], by_reason: [], by_year: [], moved: 0, totals: null, followups: [], logged: [] };
  const since = addDays(asOf, -WORK_DAYS);
  const reasonN = {}, years = {};
  for (const p of list) {
    if (p.moved && (lostOn(Object.assign({}, p, { loss_type: p.moved_from })) || '') >= since) out.moved++;
    if (!isLoss(p)) continue;
    const when = lostOn(p); if (!when) continue;
    const seen = p.loss_type === 'lapse' && validDate(p.missedOn) ? p.missedOn : when;   // a carrier that pays by the quarter or the year: the day the next payment was due
    const id = policyId(p.client, p.policy), log = st.p[id] || [];
    const up = opts.risen && Object.prototype.hasOwnProperty.call(opts.risen, p.policy) ? opts.risen[p.policy] : null, reason = likelyReason(p, together.has(normName(p.client)), up);
    const resid = annualResidual(p), clawed = round2(Math.abs(Math.min(0, p.chargebacks || 0)));
    // the newest entry decides (a call after "gone" reopens it)
    const last = log.length ? log[log.length - 1] : null, cur = p.passed && !(last && last.o === 'gone') ? { d: when, o: 'gone', r: 'died' } : last;   // a client marked passed away: nobody to win back
    const rule = leftRule(p.family, seen, today);
    const status = !cur ? (rule === 'wait' ? 'wait' : 'open') : cur.o === 'letter' ? 'wrote' : cur.o === 'saved' ? 'saved' : cur.o === 'gone' ? 'gone' : cur.o === 'call' ? 'call' : 'tried';
    const attempts = log.filter(e => e.o === 'noanswer').length;
    const on = status === 'call' ? cur.on : status === 'tried' ? addDays(cur.d, RETRY_DAYS) : status === 'wait' ? today.slice(0, 4) + '-04-01' : null;
    const due_now = !!on && on <= today;
    const y = seen.slice(0, 4);
    if (status !== 'saved') {
      const Y = years[y] || (years[y] = { year: Number(y), policies: 0, residual_year: 0, clawed: 0 });
      Y.policies++; Y.residual_year += resid; Y.clawed += clawed;
    }
    const recent = seen >= since;
    if (recent && status !== 'saved') {
      const R = reasonN[reason] || (reasonN[reason] = { key: reason, label: REASONS[reason].label, policies: 0, residual_year: 0, clawed: 0 });
      R.policies++; R.residual_year += resid; R.clawed += clawed;
    }
    if (!recent && !log.length) continue;
    if (log.length) out.logged.push(id);
    // what they still have with you: a call about that is a call to a client
    const still = p.passed ? [] : [...new Set((byClient.get(normName(p.client)) || []).filter(q => !q.loss_type && !q.moved && q.family).map(q => q.family))].sort();
    let next;
    if (status === 'saved') next = `Saved ${short(cur.d)}${cur.n ? ` (${cur.n})` : ''}.`;
    else if (status === 'gone') next = `Gone${cur.r ? `: ${GONE[cur.r].toLowerCase()}` : ''} (${short(cur.d)}).`;
    else if (status === 'call') next = on < today ? `The save call was due ${short(on)}.` : on === today ? 'Save call today.' : `Save call ${short(on)}.`;
    else if (status === 'tried') next = `No answer ${attempts === 1 ? 'once' : attempts + ' times'}, last ${short(cur.d)}. ` + (attempts >= 3 ? 'Try a letter, or the family.' : due_now ? 'Call again now.' : `Call again from ${short(on)}.`);
    else if (status === 'wrote') next = `Letter sent ${short(cur.d)}. The next step is theirs.`;
    else if (rule) next = RULES[rule].next;
    else next = reason === 'together' ? 'Call the family first.' : p.loss_type === 'chargeback' ? 'Call to find out what happened.' : 'Call to save it or write a new plan.';
    out.lapses.push({ id, client: p.client, policy: p.policy || '', carrier: p.carrier || '', product: p.product || '', family: p.family || '',
      kind: p.loss_type, written: p.before ? null : writtenOn(p), ...(p.before ? { before: true } : {}), ended: when, months_paid: p.residualPayments || 0, reason, reason_label: REASONS[reason].label, reason_tag: REASONS[reason].tag,
      rule, still, hint: rule ? [RULES[rule].why, still.length ? `You can still call about the ${andList(still)} they have with you.` : '', PORTAL].filter(Boolean).join(' ') : (reason === 'price' ? REASONS.price.hint.replace('went up in their last months', `went up ${up.p}% around ${short(up.d)}`) : REASONS[reason].hint) + (p.before && p.loss_type === 'lapse' ? ' ' + RUN_OUT : ''), ...(up ? { up } : {}), residual_year: resid, clawed, at_stake: round2(resid + clawed), status, status_label: STATUS[status], on, due_now,
      attempts, next, recent,
      last: cur ? { d: cur.d, o: cur.o, label: cur.o === 'gone' && cur.r ? `Gone: ${GONE[cur.r]}` : OUTCOMES[cur.o], on: cur.on || null, r: cur.r || '', note: cur.n || '' } : null,
      history: log.map((e, i) => ({ i, d: e.d, o: e.o, label: e.o === 'gone' && e.r ? `Gone: ${GONE[e.r]}` : OUTCOMES[e.o], on: e.on || null, r: e.r || '', note: e.n || '' })).reverse(),
      log });
  }
  // the order to work through: due now, to work (newest first, most at stake), booked, tried, then done
  const rank = x => x.due_now ? 0 : x.status === 'open' ? 1 : x.status === 'call' ? 2 : x.status === 'tried' ? 3 : x.status === 'wait' || x.status === 'wrote' ? 3.5 : 4;
  out.lapses.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 1 ? (a.ended < b.ended ? 1 : a.ended > b.ended ? -1 : 0) : 0)
    || ((rank(a) === 0 || rank(a) === 2 || rank(a) === 3) ? ((a.on || '') < (b.on || '') ? -1 : (a.on || '') > (b.on || '') ? 1 : 0) : 0)
    || (rank(a) === 4 ? (a.last.d < b.last.d ? 1 : a.last.d > b.last.d ? -1 : 0) : 0)
    || b.at_stake - a.at_stake || (a.client < b.client ? -1 : a.client > b.client ? 1 : 0));
  out.by_reason = Object.values(reasonN).map(r => ({ ...r, residual_year: round2(r.residual_year), clawed: round2(r.clawed) }))
    .sort((a, b) => b.policies - a.policies || b.residual_year - a.residual_year);
  out.by_year = Object.values(years).map(Y => ({ ...Y, residual_year: round2(Y.residual_year), clawed: round2(Y.clawed), total: round2(Y.residual_year + Y.clawed) }))
    .sort((a, b) => b.year - a.year).slice(0, 4);

  const L = out.lapses.filter(x => x.recent);
  const T = { lost: 0, residual_year: 0, clawed: 0, open: 0, wait: 0, due_now: 0, call: 0, tried: 0, wrote: 0, saved: 0, gone: 0, saved_residual: 0, moved: out.moved,
    persist_12: cohorts.all.marks[2].pct, persist_12_n: cohorts.all.marks[2].n, persist_3: cohorts.all.marks[0].pct };
  for (const x of L) {
    T[x.status]++; if (x.due_now) T.due_now++;
    if (x.status === 'saved') { T.saved_residual += x.residual_year; continue; }
    T.lost++; T.residual_year += x.residual_year; T.clawed += x.clawed;
  }
  T.residual_year = round2(T.residual_year); T.clawed = round2(T.clawed); T.saved_residual = round2(T.saved_residual);
  out.totals = T;
  out.followups = saveFollowups(out, opts.fu, today);
  for (const x of out.lapses) delete x.log;
  return out;
}

// Follow-ups items for the save calls that are due: a save call booked for a day that has come, or a retry three days
// after no answer. Each id is new for each date, so a new call is a new item; marks (done, snoozed) come from the
// Follow-ups state as for every other item.
function saveFollowups(R, fu, today) {
  const items = [];
  for (const x of R.lapses) {
    if (!x.due_now || (x.status !== 'call' && x.status !== 'tried')) continue;
    const sub = x.status === 'call' ? 'call' : 'retry';
    const why = sub === 'call' ? `Save call booked for ${short(x.on)}: ${x.reason_label.toLowerCase()}, ${x.kind === 'chargeback' ? 'charged back' : 'last paid'} ${short(x.ended)}.${x.last && x.last.note ? ` (${x.last.note})` : ''}`
      : `No answer to the save call ${x.attempts === 1 ? 'once' : x.attempts + ' times'}, last ${short(x.last.d)}.${x.attempts >= 3 ? ' Try a letter, or the family.' : ' Call again.'}`;
    const asked = x.rule ? ' They left a Medicare plan, so call only if they asked you to.' : '';
    items.push({ kind: 'save', lid: x.id, id: hash12(`save|${sub}|${x.id}|${x.on}`), client: x.client, policy: x.policy, carrier: x.carrier,
      product: x.product, family: x.family, amount: x.residual_year || x.clawed || null, save: sub, date: x.on, due: x.on, why: why + asked });
  }
  const marks = isObj(fu) ? fu : {};
  return items.map(it => {
    const e = own(marks, it.id) && isObj(marks[it.id]) ? marks[it.id] : null;
    const status = !e ? 'open' : e.s === 'done' ? 'done' : e.s === 'snooze' && e.until && e.until > today ? 'snoozed' : 'open';
    return { ...it, status, done_at: status === 'done' ? (e.at || null) : null, until: status === 'snoozed' ? e.until : null };
  }).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.client < b.client ? -1 : 1));
}

module.exports = { buildLapses, leftRule, RULES, PLAN_LINES, saveFollowups, applyAction, sanitizeState, isEmptyState, policyId, likelyReason, annualResidual, writtenOn, isLoss, lostOn, paidUntil, addMonths,
  REASONS, GONE, OUTCOMES, STATUS, MARKS, COHORT_MONTHS, WORK_DAYS, RAPID_DAYS, FIRST_YEAR_DAYS, TOGETHER_DAYS, RETRY_DAYS, MIN_RATED, MAX_POLICIES, MAX_LOG, NOTE_MAX };
