'use strict';
// Money math, checked against figures worked out by hand (not against the code's own output): what a small book
// pays by year, month and quarter, the estimated-tax periods and their IRS due dates, the 1099 check's year edges,
// chargebacks and their rates, residual by carrier and policy, the residual run rate, Chargeback watch's unearned
// advances, the carrier scorecard's marks and grade, the pay calendar's next statement dates and the income
// planner's month-by-month projection. Every expected number below is derived in the comment beside it.
// The same file in Roost and HiStak (the money math is the same in both): a change to one that moves a number here
// fails in the other until it's ported. Synthetic data only, zero dependencies.
// Run: node test/money.test.js
process.env.TZ = 'UTC';
const assert = require('assert');
const { buildSummary, buildTaxYears, irsDueDate } = require('../aggregate.js');
const cbwatch = require('../cbwatch.js');
const { buildScorecard, annualResidual, gradeOf } = require('../scorecard.js');
const { buildPayCalendar } = require('../paycal.js');
const plan = require('../plan.js');

let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.006, `${m}: ${a} != ${b}`); n++; };

const item = (section, policy, client, product, carrier, payable, premium) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable, agents: [{ name: 'PAT AGENT', level: 100 }] });
const mk = (date, items) => {
  const sum = s => Math.round(items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0) * 100) / 100;
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Pat Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null,
    pay_period_net: Math.round((adv + res + cb) * 100) / 100, advances_total: adv, residual_total: res, chargebacks_total: cb,
    pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items };
};
const MA = ['HUMANA MEDADVANTAGE PPO', 'Humana'], MS = ['AETNA MEDICARE SUPP PLAN G', 'Aetna'];
const ANN = ['ATHENE PERF ELITE 10', 'Athene'], PDP = ['WELLCARE PDP VALUE', 'Wellcare'];
// The hand book: five policies over seven statements.
//   P1 Humana MA      advance 300 (Jan 8), residual 25 + 25, charged back -150 (Apr 2)
//   P2 Aetna Med Supp advance 250 (Jan 8), residual 20 on each of the six statements from Feb 5
//   P3 Athene annuity advance 2,600 (Feb 5), no trail
//   P4 Wellcare PDP   advance 70 (Jul 9), residual 6 from Oct 1
//   P5 Humana MA      advance 320 (Jan 7 2026)
const BOOK = () => [
  mk('2025-01-08', [item('advances', 'P1', 'SAMPLE, ANN', ...MA, 300), item('advances', 'P2', 'EXAMPLE, BO', ...MS, 250, 2400)]),
  mk('2025-02-05', [item('commission', 'P1', 'SAMPLE, ANN', ...MA, 25), item('commission', 'P2', 'EXAMPLE, BO', ...MS, 20), item('advances', 'P3', 'DEMO, CY', ...ANN, 2600, 50000)]),
  mk('2025-04-02', [item('commission', 'P1', 'SAMPLE, ANN', ...MA, 25), item('commission', 'P2', 'EXAMPLE, BO', ...MS, 20), item('chargebacks', 'P1', 'SAMPLE, ANN', ...MA, -150)]),
  mk('2025-07-09', [item('commission', 'P2', 'EXAMPLE, BO', ...MS, 20), item('advances', 'P4', 'SAMPLE, ANN', ...PDP, 70)]),
  mk('2025-10-01', [item('commission', 'P2', 'EXAMPLE, BO', ...MS, 20), item('commission', 'P4', 'SAMPLE, ANN', ...PDP, 6)]),
  mk('2025-12-31', [item('commission', 'P2', 'EXAMPLE, BO', ...MS, 20), item('commission', 'P4', 'SAMPLE, ANN', ...PDP, 6)]),
  mk('2026-01-07', [item('commission', 'P2', 'EXAMPLE, BO', ...MS, 20), item('commission', 'P4', 'SAMPLE, ANN', ...PDP, 6), item('advances', 'P5', 'TEST, DEE', ...MA, 320)]),
];
const S = buildSummary(BOOK(), { today: '2026-01-20' });

// ---- commissions by year and month ----
{
  const [y25, y26] = S.years;
  // 2025: advances 300 + 250 + 2,600 + 70 = 3,220; residual 45 + 45 + 20 + 26 + 26 = 162; chargebacks -150;
  // net 3,220 + 162 - 150 = 3,232; gross (before chargebacks) 3,382; 3,232 / 6 statements = 538.67
  eq([y25.year, y25.statements, y25.advances, y25.residual, y25.chargebacks, y25.net, y25.gross, y25.avg_per_statement, y25.last_statement],
    [2025, 6, 3220, 162, -150, 3232, 3382, 538.67, '2025-12-31'], '2025 by hand');
  eq([y26.year, y26.statements, y26.advances, y26.residual, y26.net], [2026, 1, 320, 26, 346], '2026: 320 advance + 20 + 6 residual');
  eq(S.monthly.map(m => [m.key, m.advances, m.residual, m.chargebacks, m.net]), [
    ['2025-01', 550, 0, 0, 550], ['2025-02', 2600, 45, 0, 2645], ['2025-04', 0, 45, -150, -105], ['2025-07', 70, 20, 0, 90],
    ['2025-10', 0, 26, 0, 26], ['2025-12', 0, 26, 0, 26], ['2026-01', 320, 26, 0, 346]], 'each month by hand (months with no statement are left out)');
  eq(S.cumulative_by_year['2025'].map(p => p.net), [550, 3195, 3090, 3180, 3206, 3232], '2025 running net');
  eq(S.statement_count, 7, 'seven statements');
}

// ---- residuals ----
{
  // Aetna 20 x 5 in 2025 + 20 in 2026; Humana 25 + 25; Wellcare 6 + 6, then 6
  eq(S.residual_by_carrier.map(c => [c.carrier, c['2025'], c['2026'], c.total]),
    [['Aetna', 100, 20, 120], ['Humana', 50, 0, 50], ['Wellcare', 12, 6, 18]], 'residual by carrier and year');
  eq(S.policies.map(p => [p.policy, p.type, p.payments, p.total]),
    [['P2', 'Med Supp', 6, 120], ['P1', 'Medicare Advantage', 2, 50], ['P4', 'Part D (PDP)', 3, 18]], 'residual by policy, its family and payments');
  eq(S.new_by_carrier.map(c => [c.carrier, c.total]), [['Athene', 2600], ['Humana', 620], ['Aetna', 250], ['Wellcare', 70]],
    'new business by carrier (Humana: 300 + 320)');
  // run rate: the statements in the 90 days to Jan 7 2026 are Dec 31 and Jan 7 (26 + 26 = 52). Two statements pay for
  // two pay periods, but Dec 31 to Jan 7 spans only one (7 days), so the window is 7 x 2 / 1 = 14 days:
  // 52 / 14 a day: x 30.437 = 113.05 a month, x 365 = 1,355.71 a year
  eq([S.runrate.last_date, S.runrate.window_days, S.runrate.residual_in_window, S.runrate.monthly, S.runrate.annual],
    ['2026-01-07', 14, 52, 113.05, 1355.71], 'residual run rate');
  // weekly statements: 13 weeks of 70 (Jan 7 to Apr 1, 84 days apart) pay for 13 weeks = 91 days: 910 / 91 = 10 a day
  // (the old count divided by 84 days and read 8% high: 3,954.17)
  const weekly = [];
  for (let w = 0; w < 13; w++) weekly.push(mk(new Date(Date.UTC(2026, 0, 7) + w * 7 * 864e5).toISOString().slice(0, 10), [item('commission', 'W1', 'SAMPLE, ANN', ...MS, 70)]));
  const W = buildSummary(weekly, {}).runrate;
  eq([W.window_days, W.residual_in_window, W.annual, W.monthly], [91, 910, 3650, 304.37], '70 a week = 10 a day = 3,650 a year, 304.37 a month');
  // monthly statements: 1,000 on the 1st of Oct, Nov, Dec (61 days apart) pay for three months = 91.5 days:
  // 3,000 / 91.5 x 365 = 11,967.21 a year (about 1,000 a month: 3,000 / 91.5 x 30.437 = 997.93)
  const M = buildSummary(['2025-10-01', '2025-11-01', '2025-12-01'].map(d => mk(d, [item('commission', 'M1', 'SAMPLE, ANN', ...MS, 1000)])), {}).runrate;
  eq([M.window_days, M.annual, M.monthly], [92, 11967.21, 997.93], 'monthly statements: about 1,000 a month');
  // one statement alone: no cadence to read, so it counts as a month of pay, as most carriers pay it (the scorecard says the same)
  const O = buildSummary([mk('2025-10-01', [item('commission', 'O1', 'SAMPLE, ANN', ...MS, 900)])], {}).runrate;
  eq([O.window_days, O.annual], [30, 10800], 'one statement: 900 a month, 10,800 a year');
}

// ---- chargebacks ----
{
  const c = S.chargebacks;
  // -150 on P1; advances 3,220 + 320 = 3,540: 150 / 3,540 = 4.24%; 1 of 5 policies written = 20%
  eq([c.total, c.count, c.total_advances, c.rate_vs_advances, c.policies_written, c.policies_charged_back, c.count_rate],
    [-150, 1, 3540, 4.24, 5, 0, 0], 'chargebacks: total, rate against advances; half of it back within three months is a correction, not a client lost');
  eq([c.parts, c.true_chargebacks.policies], [{ amount: -150, policies: 1 }, 0], 'it stands apart');
  // all 300 of it back: 300 / 3,540 = 8.47%, 300 / 620 = 48.39%; 1 of 5 policies written = 20%
  const all = buildSummary(BOOK().map(r => ({ ...r, items: r.items.map(i => (i.section === 'chargebacks' ? { ...i, payable: -300 } : i)) })), {}).chargebacks;
  eq([all.total, all.rate_vs_advances, all.policies_charged_back, all.count_rate, all.by_carrier[0].rate, all.by_carrier[0].count_rate, all.top[0].loss_type], [-300, 8.47, 1, 20, 48.39, 50, 'chargeback'], 'all of it back: a client lost');
  // Humana advanced 300 + 320 = 620: 150 / 620 = 24.19%; neither of its 2 policies ended
  eq(c.by_carrier.map(x => [x.carrier, x.amount, x.advanced, x.rate, x.written, x.count_rate]), [['Humana', -150, 620, 24.19, 2, 0]], 'by carrier');
  eq(c.by_year, { 2025: -150, 2026: 0 }, 'by year');
  eq(c.top.map(t => [t.date, t.policy, t.amount, t.loss_type]), [['2025-04-02', 'P1', -150, 'part']], 'the chargeback itself');
}

// ---- Year-End: quarters, estimated-tax periods, the 1099 check's year edges ----
{
  const T = buildTaxYears(BOOK());
  eq(S.tax_years, T, 'the summary carries buildTaxYears as is');
  const y = T.years.find(x => x.year === 2025);
  eq([y.statements, y.complete, y.first, y.last], [6, true, '2025-01-08', '2025-12-31'], '2025 is complete (the next statement is in 2026)');
  eq(y.totals, { advances: 3220, residual: 162, bonus: 0, chargebacks: -150, other: 0, net: 3232 }, 'the year\'s totals');
  // Q1 Jan 550 + Feb 2,645 = 3,195; Q2 Apr -105; Q3 Jul 90; Q4 Oct 26 + Dec 26 = 52
  eq(y.quarters.map(q => [q.label, q.statements, q.net]), [['Q1', 2, 3195], ['Q2', 1, -105], ['Q3', 1, 90], ['Q4', 2, 52]], 'calendar quarters');
  eq(y.by_carrier.map(c => [c.carrier, c.net, c.quarters]), [
    ['Athene', 2600, [2600, 0, 0, 0]],
    ['Aetna', 350, [270, 20, 20, 40]],          // 250 + 20 | 20 | 20 | 20 + 20
    ['Humana', 200, [325, -125, 0, 0]],          // 300 + 25 | 25 - 150
    ['Wellcare', 82, [0, 0, 70, 12]]], 'what each carrier\'s 1099 should show, by quarter');
  // IRS estimated-tax periods: Jan-Mar, Apr-May, Jun-Aug, Sep-Dec; due Apr 15, Jun 15 (a Sunday in 2025: Monday the
  // 16th), Sep 15, and Jan 15 of the next year
  eq(y.est_periods.map(p => [p.from, p.to, p.due, p.net, p.income_to_date]), [
    ['2025-01-01', '2025-03-31', '2025-04-15', 3195, 3195],
    ['2025-04-01', '2025-05-31', '2025-06-16', -105, 3090],
    ['2025-06-01', '2025-08-31', '2025-09-15', 90, 3180],
    ['2025-09-01', '2025-12-31', '2026-01-15', 52, 3232]], 'estimated-tax periods and due dates');
  // 1099 edges: a payment dated Dec 31 may land on either year's 1099; the next year's first statement is shown too
  eq(y.edges, { last: { date: '2025-12-31', net: 26, by_carrier: { Aetna: 20, Wellcare: 6 } },
    next_first: { date: '2026-01-07', net: 346, by_carrier: { Aetna: 20, Wellcare: 6, Humana: 320 } } }, 'the year\'s edge statements');
  const y26 = T.years.find(x => x.year === 2026);
  eq([y26.complete, y26.totals.net, y26.quarters.map(q => q.net)], [false, 346, [346, 0, 0, 0]], '2026 is still open');
  eq(T.latest_year, 2026, 'latest year');
}

// ---- IRS due dates: weekends, Emancipation Day (Apr 16, observed) and Martin Luther King Jr. Day roll them on ----
{
  const cases = [
    ['2025-04-15', '2025-04-15'],   // Tuesday
    ['2025-06-15', '2025-06-16'],   // Sunday -> Monday
    ['2025-09-15', '2025-09-15'],   // Monday
    ['2026-01-15', '2026-01-15'],   // Thursday
    ['2022-04-15', '2022-04-18'],   // Friday, but Emancipation Day (Sat the 16th) is observed that Friday -> Monday the 18th
    ['2023-04-15', '2023-04-18'],   // Saturday -> Monday the 17th is Emancipation Day observed (Sun the 16th) -> the 18th
    ['2024-01-15', '2024-01-16'],   // Monday, Martin Luther King Jr. Day -> Tuesday
    ['2027-04-15', '2027-04-15'],   // Thursday
    ['2028-01-15', '2028-01-18'],   // Saturday -> Monday the 17th is MLK Day -> Tuesday the 18th
    ['2028-04-15', '2028-04-18'],   // Saturday -> Monday the 17th is Emancipation Day observed -> the 18th
    ['2026-09-15', '2026-09-15'],   // Tuesday
  ];
  for (const [d, due] of cases) eq(irsDueDate(d), due, 'IRS due date for ' + d);
}

// ---- Chargeback watch: what can still be taken back ----
{
  const w = S.cbwatch, by = Object.fromEntries(w.items.map(i => [i.policy, i]));
  // P5 MA written Jan 7 2026: all of it for 90 days (to Apr 7), then the months left in the plan year (to Jan 1 2027)
  eq([by.P5.kind, by.P5.at_risk, by.P5.full_until, by.P5.safe_on, by.P5.days_left], ['early', 320, '2026-04-07', '2027-01-01', 359], 'P5: rapid-disenrollment window');
  // P3 annuity written Feb 5 2025: all of it for six months, then half until month twelve (Feb 5 2026, 29 days on)
  eq([by.P3.kind, by.P3.at_risk, by.P3.share, by.P3.safe_on, by.P3.days_left], ['waiting', 1300, 50, '2026-02-05', 29], 'P3: half the annuity advance');
  // P2 Med Supp written Jan 8 2025: pro rata over 365 days; on Jan 7 2026 one day is left: 250 x 1 / 365 = 0.68
  eq([by.P2.kind, by.P2.at_risk], ['paying', 0.68], 'P2: one day of the Med Supp advance left');
  eq(by.P1, undefined, 'P1 was already charged back: not listed');
  eq(by.P4, undefined, 'P4 (PDP, plan year 2025) is all earned by Jan 1 2026');
  // advanced 320 + 2,600 + 250 = 3,170; at risk 320 + 1,300 + 0.68 = 1,620.68; safe within 30 days: P3's 1,300 and
  // P2's 0.68; within 90 days also P5's first stretch ends: 320 - 320 x 269 / 359 = 80.22 -> 1,380.90
  eq([w.totals.policies, w.totals.advanced, w.totals.at_risk, w.totals.safe_30, w.totals.safe_90],
    [3, 3170, 1620.68, 1300.68, 1380.9], 'Chargeback watch totals');
  // An AEP sale: MA written Oct 20 belongs to next year's plan, so the 90 days run from Jan 1
  const aep = cbwatch.windowOf('Medicare Advantage', '2025-10-20');
  eq([new Date(aep.planStart).toISOString().slice(0, 10), new Date(aep.full).toISOString().slice(0, 10), new Date(aep.end).toISOString().slice(0, 10)],
    ['2026-01-01', '2026-04-01', '2027-01-01'], 'AEP sale: the window starts with the plan year');
  eq(cbwatch.unearnedAt(aep, Date.parse('2026-03-31T00:00:00Z')), 1, 'all of it before Apr 1');
  near(cbwatch.unearnedAt(aep, Date.parse('2026-07-02T00:00:00Z')), 183 / 365, 'Jul 2: 183 of the plan year\'s 365 days left');
  const ann = cbwatch.windowOf('Annuity', '2026-01-01');
  eq([cbwatch.unearnedAt(ann, Date.parse('2026-07-01T00:00:00Z')), cbwatch.unearnedAt(ann, Date.parse('2026-07-03T00:00:00Z')),
    cbwatch.unearnedAt(ann, Date.parse('2027-01-01T00:00:00Z'))], [1, 0.5, 0], 'annuity: all, then half after 182 days, then none at a year');
}

// ---- Carrier scorecard ----
{
  // From the hand book: Aetna's P2 paid 120 in 6 payments over 336 days (Feb 5 2025 - Jan 7 2026): every 67.2 days,
  // 365 / 67.2 = 5.43 a year x 20 = 108.63; Wellcare's P4 paid 18 in 3 over 98 days: 365 / 49 x 6 = 44.69.
  // Shares: 108.63 / 153.32 = 70.85%, 29.15%. One policy each: too little to grade.
  const sc = Object.fromEntries(S.scorecard.carriers.map(c => [c.carrier, c]));
  eq([sc.Aetna.residual_year, sc.Aetna.share, sc.Aetna.verdict, sc.Aetna.grade], [108.63, 70.85, 'new', null], 'Aetna on the scorecard');
  eq([sc.Wellcare.residual_year, sc.Wellcare.share], [44.69, 29.15], 'Wellcare on the scorecard');
  eq(annualResidual({ residual: 120, residualPayments: 6, firstResidual: '2025-02-05', lastResidual: '2026-01-07' }), 108.63, 'annualResidual by hand');
  eq(annualResidual({ residual: 30, residualPayments: 1 }), 360, 'one payment: taken as monthly (x 12)');
  eq([gradeOf(85), gradeOf(84.9), gradeOf(70), gradeOf(55), gradeOf(54), gradeOf(0)], ['A', 'B', 'B', 'C', 'D', 'D'], 'grade bands');
  // A graded carrier: five policies, four still paying (stay: (0.8 - 0.5) / 0.4 = 75), 1,000 advanced at least 90
  // days ago with 100 clawed back (keep: 100 - 10% x 400 = 60), nothing on Carrier Check (right: 100), no pay
  // calendar or disputes (unmarked). Weighted: (75 x 30 + 60 x 20 + 100 x 20) / 70 = 77.86 -> 78, a B: Fine.
  const pol = (i, o) => Object.assign({ carrier: 'Sample Life', family: 'Med Supp', policy: 'S' + i, status: 'Yes', advances: 200,
    firstAdvance: '2025-01-15', residual: 120, residualPayments: 12, firstResidual: '2025-02-15', lastResidual: '2025-12-15' }, o);
  const pols = [pol(1), pol(2), pol(3), pol(4), pol(5, { status: 'No', loss_type: 'chargeback', hasChargeback: true, chargebacks: -100, residual: 0, residualPayments: 0 })];
  const card = buildScorecard(pols, '2025-12-31', {}).carriers[0];
  eq([card.marks.stay.score, card.marks.keep.score, card.marks.right.score, card.marks.time.score, card.marks.disputes.score],
    [75, 60, 100, null, null], 'the five marks by hand');
  eq([card.score, card.grade, card.verdict, card.policies, card.active, card.lost], [78, 'B', 'fine', 5, 4, 1], 'weighted score, grade, verdict');
  // 120 over 12 payments, Feb 15 - Dec 15 (303 days): every 27.55 days, 365 / 27.55 x 10 = 132.51 each, x 4 paying
  near(card.residual_year, 4 * Math.round(365 / (303 / 11) * 10 * 100) / 100, 'its residual a year');
}

// ---- Pay calendar: the next statement dates ----
{
  // Weekly statements every Wednesday, Jun 3 - Dec 2 2026: the next eight Wednesdays, across the new year
  const recs = [];
  for (let t = Date.parse('2026-06-03T00:00:00Z'); t <= Date.parse('2026-12-02T00:00:00Z'); t += 7 * 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    recs.push(mk(d, d.slice(8) <= '07' ? [item('commission', 'M1', 'SAMPLE, ANN', ...MA, 25)] : []));
  }
  const p = buildPayCalendar(recs, '2026-12-02', { statements: recs.map(r => r.date), missing: [] });
  eq([p.cadence, p.weekday], [7, 'Wednesday'], 'weekly, on Wednesdays');
  eq(p.next_statements, ['2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30', '2027-01-06', '2027-01-13', '2027-01-20', '2027-01-27'], 'the next eight statements');
  const hu = p.carriers.find(c => c.carrier === 'Humana');
  // Humana paid on the first Wednesday of each month (Jun 3, Jul 1, Aug 5, Sep 2, Oct 7, Nov 4, Dec 2): monthly, 1st-7th
  eq([hu.kind, hu.status, hu.usual, hu.next], ['monthly', 'paid', 25, { from: '2027-01-01', to: '2027-01-07' }], 'Humana: paid for December, next in Jan 1-7');
}

// ---- Income planner: the projection, month by month ----
{
  // One line (Med Supp): 2 a month, first-year pay 500 paid the month after, a 10% chargeback (all of the first-year
  // pay) 2 months after that, residual 10 a month from the month after the first pay, persistency 100%, and a book
  // paying 100 a month. Twelve months from Jan 2027:
  //   book   100 x 12                                            = 1,200
  //   first  2 x 500 = 1,000 in months 2-12 (Dec's sale pays after) = 11,000
  //   cb     -100 for sales in months 1-9 (pay + 2 within the year) =  -900
  //   renew  2 x (1 - 0.1) x 10 = 18 a month for each sale, from 2 months after it: 18 x (10 + 9 + ... + 1) = 990
  //   total 12,290
  const base = { as_of: '2026-12-20', start: '2027-01', fams: [{ k: 'ms', label: 'Medicare Supplement', short: 'Med Supp', flat: false,
    adv: 1, first: 500, monthly: 10, lag: 1, keep: 1, cb: 0.1, cb_frac: 1, cb_lag: 2, book_monthly: 100, pipeline: [], src: {} }] };
  const P = plan.project(base, { name: 'Hand', n: { ms: 2 }, aep: 1, months: 12, goal: 20000 });
  eq(P.months.map(m => m.total).slice(0, 4), [100, 1100, 1118, 1036], 'Jan 100 (book); Feb + 1,000; Mar + 18 residual; Apr + 36 - 100 chargeback');
  eq(P.parts, { book: 1200, first: 11000, renew: 990, cb: -900 }, 'the year\'s parts by hand');
  eq([P.total, P.first12, P.written, P.run_rate_end], [12290, 12290, 24, 100 + 18 * 10], 'total; 24 written; Dec run rate = book + 10 sales x 18');
  // goal 20,000 for 2027: 12,290 planned, 7,710 short; one more Med Supp a month (bookless) pays 500 x 11 - 50 x 9 +
  // 9 x 55 = 5,545 a year -> 7,710 / 5,545 = 1.39, rounded up to 1.4 more a month
  eq([P.goal.year, P.goal.target, P.goal.planned, P.goal.gap, P.goal.pct], [2027, 20000, 12290, 7710, 61], 'the goal and the gap');
  eq(P.goal.close.map(c => [c.k, c.per, c.more]), [['ms', 5545, 1.4]], 'what closes the gap');
  // Medicare Advantage sold in AEP (Oct-Dec) pays in January when it takes effect; 3x the usual in AEP months
  const ma = { as_of: '2026-09-20', start: '2026-10', fams: [{ k: 'ma', label: 'Medicare Advantage', short: 'MA', flat: true,
    adv: 1, first: 600, monthly: 0, lag: 12, keep: 1, cb: 0, cb_frac: 1, cb_lag: 4, book_monthly: 0, pipeline: [], src: {} }] };
  const Q = plan.project(ma, { name: 'AEP', n: { ma: 1 }, aep: 3, months: 12 });
  // Oct, Nov, Dec: 3 each, all paid in Jan (9 x 600 = 5,400); Jan-Aug: 1 each, paid the month after; Sep's pays after
  eq(Q.months.map(m => [m.ym, m.written, m.first]), [
    ['2026-10', 3, 0], ['2026-11', 3, 0], ['2026-12', 3, 0], ['2027-01', 1, 5400], ['2027-02', 1, 600], ['2027-03', 1, 600],
    ['2027-04', 1, 600], ['2027-05', 1, 600], ['2027-06', 1, 600], ['2027-07', 1, 600], ['2027-08', 1, 600], ['2027-09', 1, 600]],
    'AEP sales pay in January');
  eq(Q.years.map(y => [y.year, y.total]), [[2026, 0], [2027, 10200]], 'by year: nothing in 2026, 5,400 + 8 x 600 in 2027');
}

console.log(`money: ${n} checks passed`);
