'use strict';
// ---- True-ups: the other half of a first Medicare Advantage plan's commission ------------------------------------
// The same file in Roost and HiStak; only where the answers are saved differs.
//
// CMS allows a carrier twice as much for somebody's first Medicare Advantage year as for a renewal year (cmsmax.js). When an
// application comes in the carrier doesn't know yet which of the two it is, so most pay the renewal amount first. CMS's report
// says who was new, and the carrier then pays the rest: the true-up, for January starts in the middle of January (UnitedHealthcare,
// 2025 and 2026 commission notices). Nothing on a statement says that one is still missing, and a carrier that forgets it looks
// exactly like one that paid right. This finds every new plan paid at about half, asks the agent the one thing only they know
// (was it their first?), and watches for the second payment:
//   ask    paid at half; whether more is due depends on the answer
//   wait   a first plan (or Part D before): the rest is still to come, and when
//   late   ... and the statements run past that day without it
//   in     the second payment came, and when
//   no     they had Medicare Advantage before: half is right, nothing more is due
// What is due (42 CFR 422.2274(d)):
//   n  their first plan ever: the full year's amount, whichever month it starts. A carrier may pay it by the month instead
//      (BY_MONTH: Humana, for plans starting April 1, 2026 or later)
//   d  they had Part D (or another unlike plan) before: the first-year amount, by the months left in the year
//   o  they had Medicare Advantage before: the renewal amount, by the months left
// A client whose earlier Medicare Advantage or Part D policy is on these statements is answered from them.
// A carrier that pays about half the most allowed on every new member and has never sent a second payment may leave the other half
// with the agency: the agent can say so once, and its policies are left alone.
//
// Saved state: { p: { policy key: 'n' | 'd' | 'o' }, c: [carriers whose other half never comes to the agent] }. A policy is a
// short coded key (the same as disputes.js), so no name and no policy number is kept.
// Pure functions, no I/O (Roost's phone builds run this file in the browser).
const { cmsMax } = require('./cmsmax.js');
const { policyKey } = require('./disputes.js');

const DAY = 864e5, FAMILY = 'Medicare Advantage', KEY_RE = /^[a-f0-9]{12}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ANSWERS = { n: 'Their first one', d: 'Had Part D before', o: 'Had one before' };
const BY_MONTH = { Humana: '2026-04-01' };
const BACK_DAYS = 400, NEAR = 0.07, WAIT_DAYS = 60, MAX_P = 4000, MAX_C = 40, CAR_MAX = 60;
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const ms = d => Date.parse(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10), addDays = (d, n) => iso(ms(d) + n * DAY);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && iso(ms(s)) === s;
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const near = (a, b) => b > 0 && Math.abs(a - b) <= b * NEAR;
const sum = (l, f) => round2(l.reduce((s, x) => s + f(x), 0));
const cleanCar = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CAR_MAX);
function need(cond, msg) { if (!cond) throw new Error(msg); }

// ---- what is saved ----
function sanitizeState(state) {
  const out = { p: {}, c: [] }; if (!isObj(state)) return out;
  if (isObj(state.p)) for (const k of Object.keys(state.p).slice(-MAX_P)) if (KEY_RE.test(k) && Object.prototype.hasOwnProperty.call(ANSWERS, state.p[k])) out.p[k] = state.p[k];
  if (Array.isArray(state.c)) for (const x of state.c) { const c = typeof x === 'string' ? cleanCar(x) : ''; if (c && !out.c.includes(c) && out.c.length < MAX_C) out.c.push(c); }
  return out;
}
const isEmptyState = st => { const s = sanitizeState(st); return !Object.keys(s.p).length && !s.c.length; };
/**
 * One change: { action: 'answer', list: [{ id, a }] } (a: n, d, o, or '' to ask again) or { action: 'carrier', car, off } (off:
 * its other half doesn't come to the agent). Answers with { state, was }: the request that undoes it.
 */
function applyAction(state, o) {
  const st = sanitizeState(state); o = isObj(o) ? o : {};
  if (o.action === 'answer') {
    need(Array.isArray(o.list) && o.list.length && o.list.length <= 500, 'pick a policy');
    const was = [];
    for (const x of o.list) {
      need(isObj(x) && KEY_RE.test(String(x.id)), 'pick a policy'); need(x.a === '' || Object.prototype.hasOwnProperty.call(ANSWERS, x.a), 'their first plan, or not');
      was.push({ id: x.id, a: st.p[x.id] || '' }); if (x.a) st.p[x.id] = x.a; else delete st.p[x.id];
    }
    need(Object.keys(st.p).length <= MAX_P, 'too many answers');
    return { state: st, was: { action: 'answer', list: was } };
  }
  if (o.action === 'carrier') {
    const c = cleanCar(o.car); need(c, 'which carrier'); need(typeof o.off === 'boolean', 'on or off');
    const on = st.c.includes(c); if (o.off && !on) { need(st.c.length < MAX_C, 'too many carriers'); st.c.push(c); } if (!o.off) st.c = st.c.filter(x => x !== c);
    return { state: st, was: { action: 'carrier', car: c, off: on } };
  }
  throw new Error('unknown action');
}

// ---- what the statements say ----
// The months a plan can have started in, seen from its first payment: the day the agent gave, or near the payment (a payment from
// October 15 on is for January first).
function starts(first, given) {
  if (given) return [given];
  const y = Number(first.slice(0, 4)), m = Number(first.slice(5, 7)), at = k => iso(Date.UTC(y, m - 1 + k, 1)), l = [at(0), at(1), at(-1), at(2)];
  return first.slice(5) >= '10-15' ? [`${y + 1}-01-01`, ...l] : l;
}
const left = start => 13 - Number(start.slice(5, 7));
/** What is due in all for an answer. full: the carrier's amount for a whole first year; start: the day the plan started. */
function dueFor(a, full, start, carrier) {
  const part = left(start) / 12, byMonth = BY_MONTH[carrier] && start >= BY_MONTH[carrier];
  return round2(a === 'o' ? full / 2 * part : a === 'd' || byMonth ? full * part : full);
}
const dueDay = (start, paid) => { const d = start.slice(5) === '01-01' ? start.slice(0, 5) + '01-31' : addDays(start, WAIT_DAYS), e = addDays(paid, 30); return d > e ? d : e; };

/**
 * state: the saved answers. records: the statements. pols: the policies (aggregate's lifecycle rows). opts: { asOf (the newest
 * statement), cms (rates.js's out.cms: what each carrier pays on a new member), starts: { policy: day } (days the agent gave) }.
 */
function buildTrueups(state, records, pols, opts) {
  opts = opts || {}; const st = sanitizeState(state), asOf = opts.asOf, cms = opts.cms || {}, given = opts.starts || {};
  const out = { as_of: asOf || null, answers: ANSWERS, items: [], carriers: [], off: st.c.slice(), year: null, totals: { ask: 0, ask_more: 0, wait: 0, wait_more: 0, late: 0, late_more: 0, in: 0, in_sum: 0, no: 0 }, home: null };
  if (!validDate(asOf)) return out;
  const from = addDays(asOf, -BACK_DAYS), P = new Map((pols || []).filter(p => p && p.policy).map(p => [p.policy, p])), pays = new Map();
  for (const r of records || []) {
    if (!r || !r.date || r.pending || r.date > asOf) continue;
    for (const i of r.items || []) if (i && i.section === 'advances' && P.has(i.policy) && P.get(i.policy).family === FAMILY && Number(i.payable) > 0) {
      const l = pays.get(i.policy) || pays.set(i.policy, []).get(i.policy), same = l.find(x => x.d === r.date); if (same) same.v += Number(i.payable); else l.push({ d: r.date, v: Number(i.payable) });
    }
  }
  for (const l of pays.values()) l.sort((a, b) => (a.d < b.d ? -1 : 1));
  // what a whole first year pays at each carrier: what it paid you for that plan year, or its share of the most allowed then
  const rows = new Map((cms.rows || []).filter(r => r.family === FAMILY && r.new).map(r => [r.carrier, r.new.by_year]));
  const rate = (car, y) => {
    const max = cmsMax(FAMILY, 'new', y, cms.region); if (!max) return null;
    const by = rows.get(car) || [], b = by.find(x => x.year === y) || by.filter(x => x.year < y).pop() || by[0], share = b ? b.paid / b.max : 1;
    return share >= 0.42 && share <= 0.58 ? { full: max * share * 2, half: true } : { full: max * share, half: false };   // about half on every one of them: those are first payments
  };
  const mine = (pols || []).filter(p => p && p.client && (p.family === FAMILY || p.family === 'Part D (PDP)')), began = p => p.firstAdvance || p.firstResidual || '';
  const proven = new Set(), items = [], seen = {};
  for (const [policy, l] of pays) {
    const p = P.get(policy), car = p.carrier, first = l[0]; if (!car) continue;
    const g = validDate(given[policy]) ? given[policy] : '', hit = starts(first.d, g).map(s => ({ s, r: rate(car, Number(s.slice(0, 4))) })).find(x => x.r && (near(first.v, x.r.full / 2 * left(x.s) / 12) || near(first.v, x.r.full / 2)));
    if (!hit) continue;
    const { s: start, r } = hit, later = l.slice(1).filter(x => x.d <= addDays(first.d, BACK_DAYS)), more = sum(later, x => x.v), byMonth = dueFor('d', r.full, start, car);
    // a second payment: most of what was left, by the month at least
    const came = more >= (byMonth - first.v) * 0.7 && more >= first.v * 0.4 && later.length > 0; if (came) proven.add(car);
    (seen[car] = seen[car] || { carrier: car, n: 0, half: r.half }).n++;
    if (first.d < from || p.hasChargeback || p.loss_type) continue;
    const before = mine.filter(x => x.client === p.client && x.policy !== policy && began(x) && began(x) < first.d), book = before.some(x => x.family === FAMILY) || (p.part && p.part.kind === 'before') ? 'o' : before.length ? 'd' : '';
    const id = policyKey(policy), a = st.p[id] || book, paid = round2(first.v + more), due = {}; for (const k of Object.keys(ANSWERS)) due[k] = round2(Math.max(0, dueFor(k, r.full, start, car) - paid));
    items.push({ half: r.half, d: dueDay(start, first.d), id, policy, client: p.client, carrier: car, product: p.product, start, about: !g, months: left(start), paid, first: round2(first.v), paid_on: first.d, came: came ? round2(more) : 0, came_on: came ? later[later.length - 1].d : null,
      a: a || null, by: st.p[id] ? 'you' : book ? 'book' : null, due });
  }
  // A carrier that never sent a second payment isn't called late on the statements' word alone: the agent is asked first.
  for (const i of items) {
    const { half, d: day } = i; delete i.half; delete i.d; if (i.by === 'book' && i.a === 'd' && half && !proven.has(i.carrier)) { i.a = null; i.hint = 'd'; }
    const short = i.a && i.a !== 'o' ? i.due[i.a] : 0;
    const none = !Object.values(i.due).some(v => v >= 5);   // whoever they were, it is all here
    i.status = i.came && !(short > i.paid * 0.08) ? 'in' : none || i.a === 'o' || (i.a && short < 5) ? 'no' : !i.a ? 'ask' : asOf > day ? 'late' : 'wait';
    i.more = i.status === 'ask' ? i.due[i.hint || 'n'] : i.status === 'wait' || i.status === 'late' ? short : 0; i.by_day = day;
  }
  // a carrier the agent set aside is left out, unless it did send a second payment since
  const off = new Set(st.c.filter(c => !proven.has(c))); out.off = [...off];
  out.items = items.filter(i => !off.has(i.carrier));
  const order = { late: 0, ask: 1, wait: 2, in: 3, no: 4 };
  out.items.sort((a, b) => order[a.status] - order[b.status] || (a.status === 'in' ? (a.came_on < b.came_on ? 1 : -1) : 0) || (a.status === 'ask' && a.start !== b.start ? (a.start < b.start ? 1 : -1) : 0) || b.more - a.more || (a.client < b.client ? -1 : a.client > b.client ? 1 : 0) || (a.policy < b.policy ? -1 : 1));
  out.carriers = Object.values(seen).filter(c => c.half && !proven.has(c.carrier) && !off.has(c.carrier) && out.items.some(i => i.carrier === c.carrier)).map(c => c.carrier).sort();
  const T = out.totals; for (const i of out.items) { T[i.status]++; if (i.status === 'in') T.in_sum = round2(T.in_sum + i.came); else if (i.status !== 'no') T[i.status + '_more'] = round2(T[i.status + '_more'] + i.more); }
  out.year = out.items.reduce((m, i) => Math.max(m, Number(i.start.slice(0, 4))), 0) || null;
  return out;
}
/** Pay rates' list of new policies paid under the rate, without the ones watched here: one missing payment, asked about once. */
function withoutHalves(rates, tu) {
  const ids = new Set(tu.items.map(i => i.policy)), under = (rates.under || []).filter(u => !(u.kind === 'new' && ids.has(u.policy))); if (under.length === (rates.under || []).length) return rates;
  const gone = rates.under.length - under.length;
  return { ...rates, under, total: { ...rates.total, under_count: under.length, under_gap: sum(under, u => u.gap), new_checked: rates.total.new_checked - gone } };
}

module.exports = { buildTrueups, withoutHalves, applyAction, sanitizeState, isEmptyState, dueFor, dueDay, starts, ANSWERS, BY_MONTH, policyKey };
