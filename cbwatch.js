'use strict';
// ---- Chargeback watch --------------------------------------------------------------------------
// The advances you've been paid that a carrier can still take back. The same file in Roost and HiStak.
//
// An initial commission isn't earned the day it's paid. If the policy lapses, cancels or is replaced early,
// the carrier charges back the part that wasn't earned yet. How long that lasts depends on the line:
//   Medicare Advantage, Part D   all of it for the first three months of the plan (rapid disenrollment), then
//                                the months left in the plan year (a member who leaves mid-year takes the rest)
//   Annuities                    all of it for six months, half of it until month twelve
//   Everything else              Med Supp, dental / vision, hospital, life and final expense: the unearned part,
//                                pro rata over the first twelve months (most advances cover 9 to 12 months)
// These are the usual contract terms, not any one carrier's; the page says so.
//
// For every policy still inside its window, from the statements: the advance, how much of it is still unearned
// as of the newest statement, when that drops and when it's all earned, and what the statements say about it:
//   likely    residual started and then stopped with nothing replacing it, or the policy was replaced by a newer
//             one (a rewrite or a switch): a chargeback usually follows
//   check     Carrier Check flagged it (residual missed when due, or hasn't started after the usual wait)
//   early     Medicare Advantage / Part D inside the rapid-disenrollment window: a drop reverses all of it
//   waiting   no residual yet, which is normal early on
//   paying    residual coming in: the usual, earning out on schedule
// Expected chargebacks: everything "likely", plus the rest as your own sales went: month by month since the sale, how many
// were charged back and how much of the advance went (every policy counts for the months it has been seen, so a young book
// says something too). A line of its own counts first, pulled toward the whole book where it has little. So a policy that
// has come through eight months is expected to lose what policies lost after their eighth month, not the whole book's rate.
// The rate shown is that of the policies whose window has passed. A schedule shows how much is still unearned at the end
// of each of the next twelve months.
// Policies already charged back aren't listed (they're on Chargebacks). Pure functions, no I/O, no Node modules
// (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const RAPID_DAYS = 90;          // CMS rapid disenrollment: a drop in the first three months reverses all of it
const ANNUITY_FULL_DAYS = 182;  // annuities: all of it for six months...
const YEAR_DAYS = 365;          // ...and everything else is earned by month twelve
const MIN_HISTORY = 5;          // policies past their window on a line before its own chargeback rate is used
const MONTHS_AHEAD = 12;
const MON = 30.4375 * DAY;
const ENOUGH = 60;             // policy-months seen before what's still to come is estimated at all
const PULL = 15;               // a line's month is read as if this many more policies had gone the whole book's way
const LATE_DAYS = 60;          // a chargeback can arrive this long after the window
const PART_MOST = 0.7;         // more than this share taken back early is the sale itself, not a part of it
const PART_LATE = 30;          // the statement it is on can come this long after the three months
const AGAIN_DAYS = 25;         // one payment this long after a chargeback is not a leftover of the month before
const KINDS = ['likely', 'check', 'early', 'waiting', 'paying'];
const CMS = new Set(['Medicare Advantage', 'Part D (PDP)']);
const RULES = {
  cms: 'All of it for the first 3 months of the plan (rapid disenrollment), then the months left in the plan year',
  annuity: 'All of it for 6 months, then half until month 12',
  year: 'The unearned part, pro rata over the first 12 months',
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const day = (d, asOf) => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}${String(y) === String(asOf).slice(0, 4) ? '' : ', ' + y}`; };
const ruleOf = family => (CMS.has(family) ? 'cms' : family === 'Annuity' ? 'annuity' : 'year');
// Medicare Advantage / Part D sold from Oct 15 takes effect in January: it belongs to the next plan year.
const planYear = d => Number(d.slice(0, 4)) + (d.slice(5) >= '10-15' ? 1 : 0);
// A charge-back that ended the policy (a rewrite's chargeback is the old policy making way for the new one).
const chargedBack = p => !!p.hasChargeback && p.loss_type !== 'rewrite';

/** The window for one policy: when it was written, when the "all of it" stretch ends, when it's all earned. */
function windowOf(family, written) {
  const start = ms(written), rule = ruleOf(family);
  if (rule === 'cms') {
    const py = planYear(written);
    const planStart = py > Number(written.slice(0, 4)) ? Date.UTC(py, 0, 1) : start;
    const full = Math.max(start, planStart) + RAPID_DAYS * DAY;
    return { rule, start, planStart, full, end: Math.max(Date.UTC(py + 1, 0, 1), full) };
  }
  if (rule === 'annuity') return { rule, start, planStart: start, full: start + ANNUITY_FULL_DAYS * DAY, end: start + YEAR_DAYS * DAY };
  return { rule, start, planStart: start, full: start, end: start + YEAR_DAYS * DAY };
}
/** The day the "all of it" stretch of a Medicare Advantage or Part D plan ends (three months from its start); null for the other lines. */
function rapidEnd(family, written) { return CMS.has(family) && DATE_RE.test(written || '') ? iso(windowOf(family, written).full) : null; }
/**
 * Chargebacks that did not end the policy: policy number -> { amount, on, kind }.
 *   before  Medicare Advantage or Part D: only a part went back, and early. A member who leaves in the first three months
 *           takes all of it along, so a part means the carrier trued the sale down to what it pays on somebody who had
 *           a plan like it before. The client is still there.
 *   paid    the carrier has paid on the policy again since (twice, or once a good while after).
 * Later on a part is what a member who left takes back, so without a payment since it stays a chargeback. Somebody with a
 * newer plan in its place has moved on: that one counts.
 * family: product -> line of business.
 */
function partsBack(records, family) {
  const P = new Map(), newest = new Map(), who = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const r of records || []) {
    if (!r || r.pending || !DATE_RE.test(r.date || '')) continue;
    for (const i of r.items || []) {
      const v = Number(i && i.payable) || 0, s = i && i.section; if (!i || !i.policy || i.product === 'MISC' || !v) continue;
      const back = s === 'chargebacks' && v < 0; if (!back && !((s === 'advances' || s === 'commission') && v > 0)) continue;
      const p = P.get(i.policy) || P.set(i.policy, { back: [], paid: [], adv: 0, first: null }).get(i.policy);
      p.client = i.client || p.client; p.product = i.product || p.product; (back ? p.back : p.paid).push({ d: r.date, v });
      if (s === 'advances') { p.adv += v; if (!p.first || r.date < p.first) p.first = r.date; }
    }
  }
  // who has a newer plan that takes the place of this one: Medicare Advantage makes way for another or a Med Supp, Part D for another or Medicare Advantage
  for (const p of P.values()) if (p.paid.length && p.client) { const k = who(p.client) + '|' + family(p.product), d = p.paid.reduce((a, x) => (!a || x.d < a ? x.d : a), ''); if (!newest.has(k) || newest.get(k) < d) newest.set(k, d); }
  const moved = (p, fam) => ['Medicare Advantage', fam === 'Medicare Advantage' ? 'Med Supp' : fam].some(f => newest.get(who(p.client) + '|' + f) > p.first);
  const out = new Map();
  for (const [policy, p] of P) {
    if (!p.back.length) continue;
    const on = p.back.reduce((a, x) => (x.d > a ? x.d : a), ''), amount = round2(-p.back.reduce((a, x) => a + x.v, 0)), since = new Set(p.paid.filter(x => x.d > on).map(x => x.d));
    const again = since.size > 1 || [...since].some(d => ms(d) - ms(on) >= AGAIN_DAYS * DAY), fam = family(p.product);
    const before = p.adv > 0 && CMS.has(fam) && amount <= p.adv * PART_MOST && ms(on) <= windowOf(fam, p.first).full + PART_LATE * DAY && (again || !moved(p, fam));
    if (before || again) out.set(policy, { amount, on, kind: before ? 'before' : 'paid' });
  }
  return out;
}
/** The share of the advance a carrier could still take back at time t (0..1). */
function unearnedAt(w, t) {
  if (t >= w.end) return 0;
  if (t < w.full) return 1;
  if (w.rule === 'annuity') return 0.5;
  return Math.max(0, Math.min(1, (w.end - t) / (w.end - w.planStart)));
}

/**
 * pols: aggregate's policy rows (client, policy, carrier, product, family, advances, status, hasChargeback,
 *   loss_type, reenrolled, rewritten_into, moved, firstAdvance, firstResidual, lastResidual, lastChargeback). p.moved
 *   (switches.js applyMoves) is a client who moved to a new plan: replaced, with its note in why and item.moved.
 * asOf: the newest statement's date. opts.check: Carrier Check's result (its carriers and their items); a missed
 *   residual counts only when the carrier didn't miss most of its payments at once (that's a late carrier payment).
 */
function buildCbWatch(pols, asOf, opts) {
  opts = opts || {};
  const flags = {};
  for (const c of ((opts.check && opts.check.carriers) || []))
    for (const i of (c.items || [])) if (i && i.policy && (i.kind === 'not_started' || (i.kind === 'missed' && !c.batch))) flags[i.policy] = i.kind;
  const out = { as_of: DATE_RE.test(asOf || '') && asOf !== '0000-00-00' ? asOf : null, rules: RULES, items: [], schedule: [],
    by_carrier: [], lines: [], totals: { policies: 0, advanced: 0, at_risk: 0, expected: 0, safe_30: 0, safe_90: 0, rate: null } };
  for (const k of KINDS) out.totals[k] = { count: 0, at_risk: 0 };
  if (!out.as_of) return out;
  const T = ms(out.as_of);
  const all = (pols || []).filter(p => p && p.firstAdvance && DATE_RE.test(p.firstAdvance) && Number(p.advances) > 0);

  // Your own record: of the policies whose window has passed, how many were charged back, and how long after the sale.
  const hist = {}, line = f => (hist[f] ||= { family: f, matured: 0, charged_back: 0, days: [] });
  let matured = 0, cbAll = 0;
  for (const p of all) {
    const fam = p.family || 'Other', w = windowOf(fam, p.firstAdvance);
    if (chargedBack(p) && p.lastChargeback && DATE_RE.test(p.lastChargeback)) {
      const d = Math.round((ms(p.lastChargeback) - w.start) / DAY);
      if (d >= 0) line(fam).days.push(d);
    }
    if (w.end > T) continue;
    line(fam).matured++; matured++;
    if (chargedBack(p)) { line(fam).charged_back++; cbAll++; }
  }
  const went = {}, seenAt = (k, m) => ((went[k] ||= [])[m] ||= { n: 0, c: 0, k: 0 }); let months = 0;
  for (const p of all) {
    const fam = p.family || 'Other', w = windowOf(fam, p.firstAdvance), cb = p.hasChargeback && DATE_RE.test(p.lastChargeback || '') ? Math.max(ms(p.lastChargeback), w.start) : null, until = cb == null ? Math.min(T, w.end + LATE_DAYS * DAY) : cb;
    const back = cb != null && chargedBack(p) ? Math.min(1, p.chargebacks < 0 ? -p.chargebacks / Number(p.advances) : unearnedAt(w, cb)) : null;
    for (let m = 0; w.start + m * MON <= until; m++) { const last = w.start + (m + 1) * MON > until, part = last && back == null ? (until - w.start) / MON - m : 1;
      for (const k of [fam, '*']) { const s = seenAt(k, m); s.n += part; if (last && back != null) { s.c += back; s.k++; } } months += part; }
  }
  const learned = months >= ENOUGH, cell = (fam, m) => { const a = (went['*'] || [])[m], o = (went[fam] || [])[m], A = a && a.n > 0 ? [a.c / a.n, a.k / a.n] : [0, 0]; return o ? [(o.c + PULL * A[0]) / (o.n + PULL), (o.k + PULL * A[1]) / (o.n + PULL)] : A; };
  /** What a policy of this line still loses on average from now on: the share of its advance, and the chance of it. */
  const ahead = (fam, w) => { let here = 1, c = 0; const a = Math.max(0, (T - w.start) / MON), to = (w.end + LATE_DAYS * DAY - w.start) / MON; for (let m = Math.floor(a); m < to; m++) { const part = Math.min(m + 1, to) - Math.max(m, a), x = cell(fam, m); c += here * part * x[0]; here *= 1 - Math.min(1, part * x[1]); } return { share: c, chance: 1 - here }; };
  const overall = matured >= MIN_HISTORY ? cbAll / matured : null;
  const rateOf = fam => { const h = hist[fam]; return h && h.matured >= MIN_HISTORY ? h.charged_back / h.matured : overall; };
  out.totals.learned = learned; out.totals.count = 0;
  out.totals.rate = overall == null ? null : round2(overall * 100);

  // Every policy still inside its window.
  const items = [];
  for (const p of all) {
    if (p.hasChargeback || !p.client) continue;
    const fam = p.family || 'Other', w = windowOf(fam, p.firstAdvance), share = unearnedAt(w, T);
    if (share <= 0) continue;
    const advance = round2(Number(p.advances) + (p.part ? Number(p.chargebacks) : 0)), atRisk = round2(advance * share);
    if (atRisk < 0.01) continue;
    const replaced = p.status === 'No' && (p.loss_type === 'rewrite' || !!p.reenrolled);
    const stopped = p.status === 'No' && !replaced && !!p.lastResidual;
    const flag = flags[p.policy] || null;
    const kind = replaced || stopped ? 'likely' : flag ? 'check' : (w.rule === 'cms' && T < w.full) ? 'early'
      : !p.lastResidual ? 'waiting' : 'paying';
    const fullUntil = T < w.full && w.full > w.start ? iso(w.full) : null, safeOn = iso(w.end);
    let why;
    if (replaced && p.moved && p.moved.note) why = `${p.moved.note}. The first carrier usually takes back what wasn't earned on the old policy.`;
    else if (replaced) why = `Replaced by ${p.rewritten_into ? 'policy ' + p.rewritten_into : 'a newer policy on the same line'}. The first carrier usually takes back what wasn't earned.`;
    else if (stopped) why = `Residual stopped after ${day(p.lastResidual, out.as_of)} and nothing has replaced it. A chargeback usually follows; a call may still save it.`;
    else if (flag === 'missed') why = 'Carrier Check: residual didn\'t come in when due. Maybe a late carrier payment, maybe the start of a lapse.';
    else if (flag === 'not_started') why = 'Carrier Check: residual hasn\'t started after the usual wait for this carrier and line.';
    else if (kind === 'early') why = `Rapid-disenrollment window until ${day(fullUntil, out.as_of)}: a drop before then reverses all of it.`;
    else if (kind === 'waiting') why = w.rule === 'annuity' ? 'No trail, as usual for an annuity.' : 'No residual yet, which is normal early on.';
    else why = `Paying residual. ${share < 1 ? 'Earning out' : 'Starts earning out'} on schedule.`;
    const more = kind === 'likely' ? { share, chance: 1 } : learned ? ahead(fam, w) : { share: 0, chance: 0 };
    const expected = kind === 'likely' ? atRisk : round2(Math.min(atRisk, advance * more.share)); out.totals.count += more.chance;
    items.push({ client: p.client, policy: p.policy || '', carrier: p.carrier || '', product: p.product || '', family: fam,
      written: p.firstAdvance, advance, at_risk: atRisk, share: Math.round(share * 100), full_until: fullUntil, safe_on: safeOn,
      days_left: Math.max(0, Math.round((w.end - T) / DAY)), kind, why, expected, last_residual: p.lastResidual || null,
      replaced_by: replaced ? (p.rewritten_into || null) : null, moved: replaced && p.moved ? p.moved.note : null, _w: w });
  }
  items.sort((a, b) => (KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)) || (b.at_risk - a.at_risk)
    || (a.client < b.client ? -1 : a.client > b.client ? 1 : 0));

  // Totals, by carrier and by line.
  const t = out.totals, byC = {}, byL = {};
  const later = days => items.reduce((s, i) => s + i.advance * unearnedAt(i._w, T + days * DAY), 0);
  for (const i of items) {
    t.policies++; t.advanced += i.advance; t.at_risk += i.at_risk; t.expected += i.expected;
    t[i.kind].count++; t[i.kind].at_risk += i.at_risk;
    const c = (byC[i.carrier] ||= { carrier: i.carrier, policies: 0, at_risk: 0, likely: 0, expected: 0 });
    c.policies++; c.at_risk += i.at_risk; c.expected += i.expected; if (i.kind === 'likely') c.likely++;
    const l = (byL[i.family] ||= { policies: 0, at_risk: 0 });
    l.policies++; l.at_risk += i.at_risk;
  }
  t.safe_30 = round2(t.at_risk - later(30)); t.safe_90 = round2(t.at_risk - later(90));
  for (const k of ['advanced', 'at_risk', 'expected']) t[k] = round2(t[k]);
  t.count = round2(t.count);
  for (const k of KINDS) t[k].at_risk = round2(t[k].at_risk);
  out.by_carrier = Object.values(byC).map(c => ({ ...c, at_risk: round2(c.at_risk), expected: round2(c.expected) }))
    .sort((a, b) => b.at_risk - a.at_risk || (a.carrier < b.carrier ? -1 : 1));
  const fams = new Set([...Object.keys(byL), ...Object.keys(hist)]);
  out.lines = [...fams].map(f => {
    const h = hist[f] || { matured: 0, charged_back: 0, days: [] }, l = byL[f] || { policies: 0, at_risk: 0 };
    const d = h.days.slice().sort((a, b) => a - b), r = rateOf(f);
    return { family: f, rule: RULES[ruleOf(f)], policies: l.policies, at_risk: round2(l.at_risk), matured: h.matured,
      charged_back: h.charged_back, rate: r == null ? null : round2(r * 100), own_rate: h.matured >= MIN_HISTORY,
      median_days: d.length ? d[Math.floor((d.length - 1) / 2)] : null };
  }).sort((a, b) => b.at_risk - a.at_risk || b.matured - a.matured || (a.family < b.family ? -1 : 1));

  // Still unearned at the end of each of the next twelve months (the month of the newest statement first).
  const y0 = Number(out.as_of.slice(0, 4)), m0 = Number(out.as_of.slice(5, 7)) - 1;
  let prev = t.at_risk;
  for (let k = 0; k < MONTHS_AHEAD; k++) {
    const endT = Date.UTC(y0, m0 + k + 1, 1), d = new Date(Date.UTC(y0, m0 + k, 1));
    const left = round2(later((endT - T) / DAY));
    out.schedule.push({ month: d.toISOString().slice(0, 7), label: MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(),
      unearned: left, earned: round2(Math.max(0, prev - left)) });
    prev = left;
  }
  out.items = items.map(i => { const { _w, ...rest } = i; return rest; });
  return out;
}

module.exports = { buildCbWatch, partsBack, windowOf, rapidEnd, unearnedAt, planYear, RULES, KINDS, RAPID_DAYS, MIN_HISTORY };
