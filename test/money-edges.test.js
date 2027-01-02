'use strict';
// Money math at its edges, checked against figures worked out by hand (not against the code's own output): an
// empty book, zero and negative statements (chargebacks and clawed-back residual bigger than the week's pay),
// run rates on weekly, twice-a-month and monthly statements (the 90-day cutoff, a window across the new year, a
// leap February, two statements on one date), the calendar edges of quarters, IRS estimated-tax periods and
// years (Mar 31 / Apr 1, May 31 / Jun 1, Aug 31 / Sep 1, Dec 31 / Jan 1, Feb 29), rounding to the cent (half
// cents, and carriers + quarters + months adding up to the year exactly), share splits with a downline and a
// peer, the convention window, the 45-day as-earned guard and the 60-day replacement rule at their boundaries,
// Chargeback watch across a leap year, and a book in the millions.
// The same file in Roost and HiStak (listed in test/parity.test.js SHARED): the money math must agree.
// Every expected number below is derived in the comment beside it. Synthetic data only, zero dependencies.
// Run: node test/money-edges.test.js
process.env.TZ = 'UTC';
const assert = require('assert');
const { buildSummary, buildTaxYears, buildMonthLedger, buildMonthChanges } = require('../aggregate.js');
const cbwatch = require('../cbwatch.js');
const { annualResidual } = require('../scorecard.js');

let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const cents = x => Math.round(x * 100);   // compare sums to the cent, free of float noise

// No other writing agent listed: the line is all yours (a split lists the others and their share).
const AG = [];
const item = (section, policy, client, product, carrier, payable, premium, agents) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable, agents: agents || AG });
const mk = (date, items, extra) => {
  const sum = s => Math.round(items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0) * 100) / 100;
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return Object.assign({ file: date + '.pdf', holder: 'Pat Agent', date, year: +date.slice(0, 4), pending: false, paid: true,
    no_pay_reason: null, pay_period_net: Math.round((adv + res + cb) * 100) / 100, advances_total: adv, residual_total: res,
    chargebacks_total: cb, pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items }, extra || {});
};
const dayAfter = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const MA = ['HUMANA MEDADVANTAGE PPO', 'Humana'], MS = ['AETNA MEDICARE SUPP PLAN G', 'Aetna'];
const HOSP = ['AFLAC HOSPITAL INDEMNITY', 'Aflac'], ANN = ['ATHENE PERF ELITE 10', 'Athene'];
const res = (date, amt, carrier) => mk(date, [item('commission', 'R-' + (carrier || 'x'), 'SAMPLE, ANN', ...(carrier ? ['AETNA MEDICARE SUPP PLAN G', carrier] : MS), amt)]);

// Every number in a summary is finite: no NaN, no Infinity, wherever it sits.
function finiteEverywhere(v, path) {
  if (typeof v === 'number') { assert.ok(Number.isFinite(v), `${path} is ${v}`); return; }
  if (v && typeof v === 'object') for (const k of Object.keys(v)) finiteEverywhere(v[k], path + '.' + k);
}

// ---- an empty book: zeros and empty lists, nothing that divides by zero ----
{
  for (const [what, recs] of [['no statements', []], ['only a pending statement', [mk('2026-03-04', [], { pending: true, paid: false, pay_period_net: 0 })]]]) {
    const S = buildSummary(recs, { today: '2026-06-10', profile: {} });
    finiteEverywhere(JSON.parse(JSON.stringify(S)), what);
    n++;
    eq([S.statement_count, S.years, S.monthly, S.policies, S.residual_by_carrier, S.new_by_carrier], [0, [], [], [], [], []], what + ': nothing to count');
    eq(S.runrate, { window_days: 0, residual_in_window: 0, monthly: 0, annual: 0, recent_monthly: [], last_date: null }, what + ': no run rate');
    eq([S.chargebacks.total, S.chargebacks.count, S.chargebacks.total_advances, S.chargebacks.rate_vs_advances, S.chargebacks.count_rate],
      [0, 0, 0, null, null], what + ': no chargebacks and no rate (not 0%, not NaN)');
    eq(S.tax_years, { years: [], latest_year: null, default_year: null }, what + ': no tax years');
    eq(S.ledger, { months: [], latest_key: null }, what + ': no month summary');
    eq([S.convention.points, S.convention.apps, S.convention.fyc, S.convention.nonma_share, S.convention.downline_points],
      [0, 0, 0, null, 0], what + ': no convention points');
    eq([S.downline.totals.net, S.downline.agent_count], [0, 0], what + ': no downline');
  }
  eq(buildTaxYears([]), { years: [], latest_year: null, default_year: null }, 'buildTaxYears([])');
  eq(buildMonthLedger([], []), { months: [], latest_key: null }, 'buildMonthLedger([])');
}

// ---- zero and negative statements: chargebacks and a clawed-back residual bigger than the week's pay ----
{
  //   Mar 4   A1 Humana MA advance 300                                net  300
  //   Mar 11  A1 residual 25, B1 Aetna Med Supp residual 10           net   35
  //   Mar 18  A1 charged back -300, B1 10                             net -290 (nothing paid: chargebacks)
  //   Mar 25  A1 residual reversed -25, B1 10                         net  -15 (nothing paid: chargebacks)
  //   Apr 1   an empty statement                                      net    0 (nothing paid)
  const BOOK = [
    mk('2026-03-04', [item('advances', 'A1', 'SAMPLE, ANN', ...MA, 300)]),
    mk('2026-03-11', [item('commission', 'A1', 'SAMPLE, ANN', ...MA, 25), item('commission', 'B1', 'EXAMPLE, BO', ...MS, 10)]),
    mk('2026-03-18', [item('chargebacks', 'A1', 'SAMPLE, ANN', ...MA, -300), item('commission', 'B1', 'EXAMPLE, BO', ...MS, 10)]),
    mk('2026-03-25', [item('commission', 'A1', 'SAMPLE, ANN', ...MA, -25), item('commission', 'B1', 'EXAMPLE, BO', ...MS, 10)]),
    mk('2026-04-01', []),
  ];
  const S = buildSummary(BOOK, { today: '2026-04-05', profile: {} });
  finiteEverywhere(JSON.parse(JSON.stringify(S)), 'negative book');
  n++;
  // residual 25 + 10 + 10 - 25 + 10 = 30; net 300 + 30 - 300 = 30 over five statements = 6 each; gross 300 + 30 = 330
  eq(S.years.map(y => [y.year, y.statements, y.advances, y.residual, y.chargebacks, y.net, y.gross, y.avg_per_statement]),
    [[2026, 5, 300, 30, -300, 30, 330, 6]], 'the year: a clawback and a reversed residual net out');
  eq(S.monthly.map(m => [m.key, m.advances, m.residual, m.chargebacks, m.net, m.statements]),
    [['2026-03', 300, 30, -300, 30, 4], ['2026-04', 0, 0, 0, 0, 1]], 'March nets all 30; an empty April statement still makes a month of zeros');
  // run rate: all five inside the 90 days to Apr 1; Mar 4 - Apr 1 is 28 days for four periods, so five periods are
  // 35 days: 30 / 35 a day x 30.437 = 26.09 a month, x 365 = 312.86 a year
  eq([S.runrate.window_days, S.runrate.residual_in_window, S.runrate.monthly, S.runrate.annual], [35, 30, 26.09, 312.86], 'run rate nets the reversal');
  // chargebacks: -300 against 300 advanced = 100%, one policy of one
  eq([S.chargebacks.total, S.chargebacks.count, S.chargebacks.rate_vs_advances, S.chargebacks.policies_written, S.chargebacks.count_rate],
    [-300, 1, 100, 1, 100], 'chargebacks: all of the advance came back');
  // the month summary: a negative or empty statement is no check; March's checks are 300 + 35 = 335
  const mar = S.ledger.months.find(m => m.key === '2026-03'), apr = S.ledger.months.find(m => m.key === '2026-04');
  eq(mar.statements.map(s => [s.date, s.paid, s.no_pay_reason, s.net]),
    [['2026-03-04', true, null, 300], ['2026-03-11', true, null, 35], ['2026-03-18', false, 'chargebacks', -290], ['2026-03-25', false, 'chargebacks', -15]],
    'March statement by statement');
  eq([mar.totals.net, mar.paid, mar.statement_count], [30, { checks: 2, amount: 335 }, 4], 'March: net 30 though 335 was paid in checks');
  eq([apr.statements[0].paid, apr.statements[0].no_pay_reason, apr.totals.net, apr.ytd.net, apr.ytd.statements], [false, 'nothing', 0, 30, 5], 'April: an empty statement');
  // tax year: Q1 is March (30), Q2 is the empty Apr 1 (0); Humana nets 300 + 25 - 300 - 25 = 0 but is still listed
  const y = S.tax_years.years[0];
  eq(y.totals, { advances: 300, residual: 30, bonus: 0, chargebacks: -300, other: 0, net: 30 }, 'tax year totals');
  eq(y.quarters.map(q => [q.statements, q.net]), [[4, 30], [1, 0], [0, 0], [0, 0]], 'tax quarters');
  eq(y.by_carrier.map(c => [c.carrier, c.advances, c.residual, c.chargebacks, c.net]), [['Aetna', 0, 30, 0, 30], ['Humana', 300, 0, -300, 0]],
    'by carrier: Humana nets to zero');
  eq(y.unassigned, null, 'everything is on a carrier line');
}

// ---- run rate: twice-a-month, monthly, the 90-day cutoff, the new year, a leap February, an LLC ----
{
  const rr = recs => buildSummary(recs, {}).runrate;
  // twice a month, the 1st and 15th, Jun 1 - Sep 15, 500 each. 90 days before Sep 15 is Jun 17: Jun 1 and Jun 15
  // are out. Jul 1 - Sep 15 is 76 days for five periods: six periods = 91.2 days, 3,000 / 91.2 a day
  //   x 365 = 12,006.58 a year, x 30.437 = 1,001.22 a month (about 1,000: two 500s)
  const semi = [];
  for (const m of ['06', '07', '08', '09']) for (const d of ['01', '15']) semi.push(res(`2026-${m}-${d}`, 500));
  const SM = rr(semi);
  eq([SM.window_days, SM.residual_in_window, SM.annual, SM.monthly], [91, 3000, 12006.58, 1001.22], 'twice a month: about 1,000 a month');
  // the cutoff is inclusive: Jan 1 2026 is exactly 90 days before Apr 1 and counts; Dec 31 2025 (91 days) doesn't.
  // In: Jan 1, Feb 15, Apr 1 (300 each) = 900 over 90 days for two periods, three periods = 135 days:
  //   900 / 135 x 365 = 2,433.33 a year, x 30.437 = 202.91 a month
  const YE = rr([res('2025-12-31', 999), res('2026-01-01', 300), res('2026-02-15', 300), res('2026-04-01', 300)]);
  eq([YE.window_days, YE.residual_in_window, YE.annual, YE.monthly], [135, 900, 2433.33, 202.91], 'the 90-day cutoff across the new year');
  // monthly on the 15th, 600 each: Jan 15 - Mar 15 is 60 days in 2028 (Feb 29) and 59 in 2027.
  //   2028: three periods = 90 days, 1,800 / 90 = 20 a day: 7,300 a year, 608.74 a month
  //   2027: 88.5 days (shown as 89): 1,800 / 88.5 x 365 = 7,423.73, x 30.437 = 619.06
  const L = rr(['2028-01-15', '2028-02-15', '2028-03-15'].map(d => res(d, 600)));
  const NL = rr(['2027-01-15', '2027-02-15', '2027-03-15'].map(d => res(d, 600)));
  eq([L.window_days, L.annual, L.monthly], [90, 7300, 608.74], 'leap year: Feb 29 is a day of pay');
  eq([NL.window_days, NL.annual, NL.monthly], [89, 7423.73, 619.06], 'the same statements a year earlier');
  // an LLC's statement on the same date as yours is one pay period, not two: Jun 3 (200 + 100), Jun 10, Jun 17 (300
  // each) = 900 over 14 days for two periods, 21 days for three: 900 / 21 x 365 = 15,642.86, x 30.437 = 1,304.44
  const llc = mk('2026-06-03', [item('commission', 'L1', 'SAMPLE, ANN', ...MS, 100)], { holder: 'Pat Agent LLC' });
  const LLC = buildSummary([res('2026-06-03', 200), llc, res('2026-06-10', 300), res('2026-06-17', 300)], {});
  eq([LLC.statement_count, LLC.runrate.window_days, LLC.runrate.residual_in_window, LLC.runrate.annual, LLC.runrate.monthly],
    [3, 21, 900, 15642.86, 1304.44], 'an LLC statement on the same date merges into one period');
  eq([LLC.years[0].statements, LLC.years[0].residual, LLC.series[0].merged], [3, 900, true], 'and counts once in the year');
  // a very large book: 13 weekly statements of 1,234,567.89 = 16,049,382.57 over 91 days
  //   = 1,234,567.89 / 7 a day: x 365 = 64,373,897.12 a year, x 30.437 = 5,368,077.55 a month
  const big = [];
  for (let w = 0; w < 13; w++) big.push(res(dayAfter('2026-01-07', 7 * w), 1234567.89));
  const B = buildSummary(big, {});
  eq([B.runrate.window_days, B.runrate.residual_in_window, B.runrate.annual, B.runrate.monthly], [91, 16049382.57, 64373897.12, 5368077.55], 'millions: to the cent');
  eq([B.years[0].residual, B.years[0].net, B.years[0].avg_per_statement, B.tax_years.years[0].totals.net], [16049382.57, 16049382.57, 1234567.89, 16049382.57], 'millions in the year');
}

// ---- pay periods: weekly, every two weeks, twice a month, monthly ----
{
  // When the next statement is due decides whether the newest month is still filling in (the month summary, What
  // changed), whether the year is complete (Year-End) and the statements still to come (Pay calendar). Weekly and
  // every-two-weeks statements come a fixed number of days apart; twice-a-month and monthly statements come on
  // the same days of the month, however long the month is.
  const { buildPayCalendar } = require('../paycal.js');
  const run = (from, step, until) => { const out = []; for (let d = from; d <= until; d = dayAfter(d, step)) out.push(d); return out; };
  const days = (months, doms) => months.flatMap(ym => doms.map(d => `${ym}-${d}`));
  const lastDom = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
  const due = dates => { const L = buildMonthLedger(dates.map(d => res(d, 100)), []), m = L.months[L.months.length - 1]; return [m.key, m.partial, m.next_due]; };
  const next = (dates, k) => buildPayCalendar(dates.map(d => res(d, 100)), dates[dates.length - 1], { statements: dates }).next_statements.slice(0, k || 8);
  // weekly on Wednesdays: after Sep 23 the next is Sep 30 (September is still filling in); after Sep 30, Oct 7
  eq(due(run('2026-07-01', 7, '2026-09-23')), ['2026-09', true, '2026-09-30'], 'weekly: one more statement in September');
  eq(due(run('2026-07-01', 7, '2026-09-30')), ['2026-09', false, null], 'weekly: September is done after Sep 30');
  // every two weeks on Fridays, Jun 5 - Sep 11: the next is Sep 25
  eq(due(run('2026-06-05', 14, '2026-09-11')), ['2026-09', true, '2026-09-25'], 'every two weeks: Sep 25 is still to come');
  // twice a month, the 1st and the 15th: after Sep 15 the next is Oct 1 (not Sep 30, fifteen days on), so September is done
  const semi = days(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'], ['01', '15']);
  eq(due(semi), ['2026-09', false, null], 'twice a month: September is done after the 15th');
  eq(due(semi.slice(0, -1)), ['2026-09', true, '2026-09-15'], 'twice a month: after Sep 1, the 15th is still to come');
  eq(next(semi), ['2026-10-01', '2026-10-15', '2026-11-01', '2026-11-15', '2026-12-01', '2026-12-15', '2027-01-01', '2027-01-15'],
    'twice a month: the next eight statements stay on the 1st and the 15th');
  // twice a month on the 15th and the last day: February ends on the 29th in 2028
  const eom = ['2027-09', '2027-10', '2027-11', '2027-12', '2028-01'].flatMap(ym => [`${ym}-15`, lastDom(ym)]);
  eq(next(eom, 6), ['2028-02-15', '2028-02-29', '2028-03-15', '2028-03-31', '2028-04-15', '2028-04-30'], 'the 15th and the month\'s last day, across Feb 29');
  // monthly on the 1st: the 1st of every month (a fixed 31 days would drift to Mar 4, Apr 4, ...)
  const monthly = days(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'], ['01']);
  eq(next(monthly, 4), ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01'], 'monthly on the 1st');
  eq(due(monthly), ['2026-12', false, null], 'monthly: December is done');
  // monthly on the last day of the month: Jan 31, then Feb 28, Mar 31, Apr 30
  eq(next(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'].map(lastDom), 3), ['2027-02-28', '2027-03-31', '2027-04-30'], 'monthly on the last day');
  // the year is complete when the next statement falls in the new year: twice a month through Dec 15 -> Jan 1
  const T = buildTaxYears(days(['2026-09', '2026-10', '2026-11', '2026-12'], ['01', '15']).map(d => res(d, 100)));
  eq([T.years[0].complete, T.years[0].next_due], [true, '2027-01-01'], 'twice a month: 2026 is complete after Dec 15');
  // What changed compares a month still filling in against as many statements of the month before:
  //   weekly: July 29 (100), August's four (100, 110, 120, 130); September's first three so far (100 each, Sep 23
  //   still to come) -> 300 against Aug's first three, 330: down 30 (not down 160 against all of August); the page
  //   opens on August, the newest whole month
  const wk = ['2026-07-29', '2026-08-05', '2026-08-12', '2026-08-19', '2026-08-26', '2026-09-02', '2026-09-09', '2026-09-16'];
  const W = buildMonthChanges(wk.map((d, i) => res(d, [100, 100, 110, 120, 130, 100, 100, 100][i])));
  const ws = W.months[W.months.length - 1];
  eq([ws.key, ws.partial, ws.net, ws.prev_net, ws.delta, ws.prev_statements, ws.prev_statements_all, W.default_key],
    ['2026-09', true, 300, 330, -30, 3, 4, '2026-08'], 'weekly: a part month against the same part of the month before');
  //   twice a month: July and August 500 + 500, September 500 + 400 and done after the 15th -> down 100, and the
  //   page opens on September
  const C2 = buildMonthChanges(days(['2026-07', '2026-08', '2026-09'], ['01', '15']).map((d, i) => res(d, [500, 500, 500, 500, 500, 400][i])));
  const cs = C2.months[C2.months.length - 1];
  eq([cs.key, cs.partial, cs.net, cs.prev_net, cs.delta, C2.default_key], ['2026-09', false, 900, 1000, -100, '2026-09'], 'twice a month: September is a whole month');
}

// ---- calendar edges: quarters, estimated-tax periods, the turn of the year, Feb 29 ----
{
  // One residual line a statement, a different power of two each so every bucket's sum names its statements:
  //   2027-03-31 1 | 04-01 2 | 05-31 4 | 06-01 8 | 06-30 16 | 07-01 32 | 08-31 64 | 09-01 128 | 09-30 256 |
  //   10-01 512 | 12-31 1,024 | 2028-01-01 2,048 | 2028-02-29 4,096
  const D = ['2027-03-31', '2027-04-01', '2027-05-31', '2027-06-01', '2027-06-30', '2027-07-01', '2027-08-31', '2027-09-01',
    '2027-09-30', '2027-10-01', '2027-12-31', '2028-01-01', '2028-02-29'];
  const recs = D.map((d, i) => res(d, 2 ** i));
  const T = buildTaxYears(recs), y = T.years[0], y2 = T.years[1];
  // calendar quarters: Q1 1; Q2 2 + 4 + 8 + 16 = 30; Q3 32 + 64 + 128 + 256 = 480; Q4 512 + 1,024 = 1,536; year 2,047
  eq([y.year, y.totals.net, y.quarters.map(q => [q.statements, q.net])], [2027, 2047, [[1, 1], [4, 30], [4, 480], [2, 1536]]], 'quarters split on Mar 31 / Apr 1, Jun 30 / Jul 1, Sep 30 / Oct 1');
  // IRS periods: Jan-Mar 1; Apr-May 2 + 4 = 6; Jun-Aug 8 + 16 + 32 + 64 = 120; Sep-Dec 128 + 256 + 512 + 1,024 = 1,920.
  // Due Apr 15 2027 (Thursday), Jun 15 (Tuesday), Sep 15 (Wednesday), and Jan 15 2028, a Saturday: Monday the 17th
  // is Martin Luther King Jr. Day, so Tuesday the 18th
  eq(y.est_periods.map(p => [p.from, p.to, p.statements, p.net, p.income_to_date, p.due, p.status]), [
    ['2027-01-01', '2027-03-31', 1, 1, 1, '2027-04-15', 'closed'],
    ['2027-04-01', '2027-05-31', 2, 6, 7, '2027-06-15', 'closed'],
    ['2027-06-01', '2027-08-31', 4, 120, 127, '2027-09-15', 'closed'],
    ['2027-09-01', '2027-12-31', 4, 1920, 2047, '2028-01-18', 'closed']], 'estimated-tax periods split on May 31 / Jun 1 and Aug 31 / Sep 1');
  // the turn of the year: Dec 31 is the last statement on or after Dec 15; Jan 1 2028 the first on or before Jan 15
  eq(y.edges, { last: { date: '2027-12-31', net: 1024, by_carrier: { Aetna: 1024 } }, next_first: { date: '2028-01-01', net: 2048, by_carrier: { Aetna: 2048 } } },
    'Dec 31 and Jan 1 are the two edge statements');
  eq([y.complete, y2.complete, T.latest_year, T.default_year], [true, false, 2028, 2027], '2027 is complete; in February the year to file is 2027');
  // 2028 so far: 2,048 + 4,096 = 6,144, all in Q1 and the first estimated-tax period, which is open. The months so far
  // run to Feb 29: 60 days of 2028's 366, x 12 = 1.97 months (365 days would read 1.97 too: 60 / 365 x 12 = 1.97,
  // so check the leap day itself counts: Jan 1 - Feb 29 is 60 days, not 59)
  eq([y2.totals.net, y2.quarters[0].net, y2.est_periods[0].status, y2.est_periods[0].months_so_far, y2.est_periods[0].net, y2.est_periods[1].status],
    [6144, 6144, 'open', 1.97, 6144, 'ahead'], '2028 to Feb 29');
  // the monthly view and the running total (a residual line that jumps to 3.5x the usual is read as a first-year
  // payout and moved to new business: these doubling amounts would trip that, so it's turned off here)
  const S = buildSummary(recs, { ma_reclass: { mult: 1e9 } });
  eq(S.monthly.slice(-3).map(m => [m.key, m.label, m.net]), [['2027-12', 'Dec 2027', 1024], ['2028-01', 'Jan 2028', 2048], ['2028-02', 'Feb 2028', 4096]], 'Feb 29 is February');
  // day of the year: Dec 31 2027 is day 365; Feb 29 2028 is day 60
  eq([S.cumulative_by_year['2027'].slice(-1)[0].doy, S.cumulative_by_year['2028'].map(p => [p.doy, p.net])], [365, [[1, 2048], [60, 6144]]], 'day of the year');
  eq(S.years.map(y => [y.year, y.statements, y.residual]), [[2027, 11, 2047], [2028, 2, 6144]], 'a Dec 31 statement is the old year, Jan 1 the new');
  // the month summary's year to date starts over in January
  const L = buildMonthLedger(recs, []);
  const dec = L.months.find(m => m.key === '2027-12'), jan = L.months.find(m => m.key === '2028-01'), feb = L.months.find(m => m.key === '2028-02');
  eq([dec.ytd.net, dec.ytd.statements, dec.ytd.from_key, jan.ytd.net, jan.ytd.statements, jan.ytd.from_key, feb.ytd.net],
    [2047, 11, '2027-01', 2048, 1, '2028-01', 6144], 'year to date resets on Jan 1');
}

// ---- rounding to the cent ----
{
  // Lines in cents whose float sums aren't exact (0.1 + 0.2 = 0.30000000000000004), a fee the lines don't carry,
  // three carriers and two years. Whatever the float noise, the parts add up to the whole exactly:
  //   2026-01-07  Aetna 0.10 + 0.20, Humana advance 19.99                       net 20.29
  //   2026-02-04  Aetna 0.70, Humana 33.33 x 3, fee -4.99 (on the net only)      net 95.70
  //   2026-05-06  Aflac 0.01, Humana charged back -19.99                        net -19.98
  //   2026-11-04  Aetna 0.10, Aflac 0.02                                        net  0.12
  const B = () => [
    mk('2026-01-07', [item('commission', 'C1', 'SAMPLE, ANN', ...MS, 0.1), item('commission', 'C2', 'EXAMPLE, BO', ...MS, 0.2), item('advances', 'H1', 'DEMO, CY', ...MA, 19.99)]),
    mk('2026-02-04', [item('commission', 'C3', 'SAMPLE, ANN', ...MS, 0.7), item('commission', 'H2', 'TEST, DEE', ...MA, 33.33),
      item('commission', 'H3', 'TEST, DEE', ...MA, 33.33), item('commission', 'H4', 'TEST, DEE', ...MA, 33.33)], { pay_period_net: 95.7 }),
    mk('2026-05-06', [item('commission', 'F1', 'SAMPLE, ANN', ...HOSP, 0.01), item('chargebacks', 'H1', 'DEMO, CY', ...MA, -19.99)]),
    mk('2026-11-04', [item('commission', 'C1', 'SAMPLE, ANN', ...MS, 0.1), item('commission', 'F1', 'SAMPLE, ANN', ...HOSP, 0.02)]),
  ];
  const T = buildTaxYears(B()), y = T.years[0];
  // net 20.29 + 95.70 - 19.98 + 0.12 = 96.13; residual 0.30 + 100.69 + 0.01 + 0.12 = 101.12; the fee is "other" -4.99
  eq(y.totals, { advances: 19.99, residual: 101.12, bonus: 0, chargebacks: -19.99, other: -4.99, net: 96.13 }, 'the year to the cent');
  // Aetna 0.30 + 0.70 + 0.10 = 1.10; Humana 19.99 + 99.99 - 19.99 = 99.99; Aflac 0.03; the fee is on no carrier's line
  eq(y.by_carrier.map(c => [c.carrier, c.net, c.quarters]), [['Humana', 99.99, [119.98, -19.99, 0, 0]], ['Aetna', 1.1, [1, 0, 0, 0.1]], ['Aflac', 0.03, [0, 0.01, 0, 0.02]]],
    'by carrier and quarter');
  eq([y.unassigned.net, y.unassigned.other, y.unassigned.quarters], [-4.99, -4.99, [-4.99, 0, 0, 0]], 'the fee is its own row');
  // carriers + that row = the year, kind by kind and quarter by quarter; the quarters, the estimated-tax periods and
  // the months each add up to the year
  for (const k of ['advances', 'residual', 'chargebacks', 'other', 'net'])
    eq(cents(y.by_carrier.reduce((s, c) => s + c[k], 0) + (y.unassigned ? y.unassigned[k] : 0)), cents(y.totals[k]), `carriers + the rest = the year's ${k}`);
  for (let q = 0; q < 4; q++)
    eq(cents(y.by_carrier.reduce((s, c) => s + c.quarters[q], 0) + y.unassigned.quarters[q]), cents(y.quarters[q].net), `carriers + the rest = Q${q + 1}`);
  eq(cents(y.quarters.reduce((s, q) => s + q.net, 0)), 9613, 'the quarters add up to 96.13');
  eq(cents(y.est_periods.reduce((s, p) => s + p.net, 0)), 9613, 'the estimated-tax periods add up to 96.13');
  eq(y.est_periods[3].income_to_date, 96.13, 'and the running total ends there');
  const L = buildMonthLedger(B(), []);
  eq(cents(L.months.reduce((s, m) => s + m.totals.net, 0)), 9613, 'the months add up to the year');
  eq(L.months[L.months.length - 1].ytd, { advances: 19.99, residual: 101.12, bonus: 0, chargebacks: -19.99, other: -4.99, net: 96.13, statements: 4, from_key: '2026-01' },
    'November\'s year to date is the year');
  for (const m of L.months) eq(cents(m.by_carrier.reduce((s, c) => s + c.net, 0) + m.totals.other), cents(m.totals.net), `${m.key}: carriers + other = the month`);
  const S = buildSummary(B(), {});
  eq(S.monthly.map(m => m.net), [20.29, 95.7, -19.98, 0.12], 'each month as a clean cent figure');
  eq([S.years[0].net, S.years[0].residual], [96.13, 101.12], 'the summary year agrees');
  eq(S.policies.find(p => p.policy === 'C1').total, 0.2, 'C1: 0.10 + 0.10');

  // Half cents round up (half a cent is a cent), at any size. 2.135, 4.015 and 1,234.565 are among the values whose
  // nearest double sits just under the half cent; each must still round up.
  //   2 statements netting 4.27 average 2.135 -> 2.14; 8.03 -> 4.015 -> 4.02; 2,469.13 -> 1,234.565 -> 1,234.57
  for (const [a, b, avg] of [[2.13, 2.14, 2.14], [4.01, 4.02, 4.02], [1234.56, 1234.57, 1234.57], [0.01, 0, 0.01]]) {
    const A = buildSummary([res('2026-03-04', a), res('2026-03-11', b)], {});
    eq(A.years[0].avg_per_statement, avg, `(${a} + ${b}) / 2 rounds the half cent up`);
  }
}

// ---- share splits: you, a peer and a downline agent ----
{
  // The convention counts your share and your downline's; a peer's share counts for neither. DOWN DANA is downline
  // (she wrote D0 alone, at 100). Med Supp at $100 a month: 100 x 12 x 125% = 1,500 points a policy.
  //   S1 you 50, peer 25, downline 25        -> 750 personal, 375 downline, 1,125 combined (the peer's 375 isn't yours)
  //   S2 your LLC 60 (a self name), peer 40  -> 900 personal (your LLC is you)
  //   S3 downline 50, you 50                 -> 750 + 750 = 1,500: together 100%
  //   S4 peer 60, downline 60 (sums to 120)  -> you hold nothing; the downline's 60% = 900; never more than the policy
  //   S5 two downline agents, 70 + 60        -> you hold nothing; their share is capped at the whole policy: 1,500
  const DL100 = [{ name: 'DOWN DANA', level: 100 }];
  const ag = (...xs) => xs.map(([name, level]) => ({ name, level }));
  const recs = [
    mk('2026-01-07', [item('advances', 'D0', 'DOWN, ZERO', ...MA, 80, 0, DL100)]),
    mk('2026-02-04', [
      item('advances', 'S1', 'SPLIT, ONE', ...MS, 100, 100, ag(['PEER PAULA', 25], ['DOWN DANA', 25])),
      item('advances', 'S2', 'SPLIT, TWO', ...MS, 100, 100, ag(['PAT AGENT LLC', 60], ['PEER PAULA', 40])),
      item('advances', 'S3', 'SPLIT, THREE', ...MS, 100, 100, ag(['DOWN DANA', 50])),
      item('advances', 'S4', 'SPLIT, FOUR', ...MS, 100, 100, ag(['PEER PAULA', 60], ['DOWN DANA', 60])),
      item('advances', 'S5', 'SPLIT, FIVE', ...MS, 100, 100, ag(['DOWN DANA', 70], ['DOWN DREW', 60])),
      item('advances', 'D9', 'DOWN, NINE', ...MA, 80, 0, ag(['DOWN DREW', 100])),
    ]),
  ];
  const C = buildSummary(recs, { today: '2026-03-01', profile: { self_names: ['Pat Agent LLC'] } }).convention;
  const by = Object.fromEntries(C.policies.map(p => [p.policy, [p.self_share, p.points]]));
  eq([by.S1, by.S2, by.S3, by.S4, by.S5], [[50, 750], [60, 900], [50, 750], [0, 0], [0, 0]], 'your share of each split');
  // personal 750 + 900 + 750 = 2,400; downline: S1 375 + S3 750 + S4 900 + S5 1,500 (capped) + D9 2,000 = 5,525
  eq([C.points, C.downline_points, C.combined_points], [2400, 5525, 7925], 'personal, downline and combined points');

  // The downline page: a line counts as your downline's production only when you're not on it (the listed levels
  // sum to 100); one you co-wrote is set aside. Two downline agents on one line share it by their levels, so the
  // agents add up to the total.
  //   X1 advance 200: DOWN DANA 100                    -> Dana 200
  //   X2 advance 100: DOWN DANA 50 (you hold 50)       -> co-written: set aside, 100
  //   X3 advance 300: DOWN DANA 50, DOWN DREW 50       -> 150 each
  //   X4 residual 40: DOWN DREW 75, PEER PAULA 25      -> Drew's line (you're not on it): 40
  const D = buildSummary([
    mk('2026-03-04', [item('advances', 'X1', 'DL, ONE', ...MA, 200, 0, ag(['DOWN DANA', 100])), item('advances', 'X2', 'DL, TWO', ...MA, 100, 0, ag(['DOWN DANA', 50])),
      item('advances', 'X3', 'DL, THREE', ...MA, 300, 0, ag(['DOWN DANA', 50], ['DOWN DREW', 50])), item('advances', 'D9', 'DOWN, NINE', ...MA, 0.01, 0, ag(['DOWN DREW', 100]))]),
    mk('2026-03-11', [item('commission', 'X4', 'DL, FOUR', ...MS, 40, 0, ag(['DOWN DREW', 75], ['PEER PAULA', 25]))]),
  ], {}).downline;
  // totals: X1 200 + X3 300 + D9 0.01 advances, X4 40 residual = 540.01; co-written X2 100
  eq([D.totals.advances, D.totals.residual, D.totals.net, D.co_written.advances], [500.01, 40, 540.01, 100], 'downline totals and the co-written line');
  const A = Object.fromEntries(D.agents.map(a => [a.name, a.total]));
  // Dana 200 + 150 = 350; Drew 150 + 0.01 + 40 = 190.01; 350 + 190.01 = 540.01
  eq(A, { 'Down Dana': 350, 'Down Drew': 190.01 }, 'each downline agent\'s production, a shared line split by level');
  eq(cents(D.agents.reduce((s, a) => s + a.total, 0)), cents(D.totals.net), 'the agents add up to the total');
}

// ---- the convention window, the as-earned guard and the replacement rule at their boundaries ----
{
  // The earliest statement is Jan 1 2026, so an as-earned policy counts from Feb 15 (45 days on).
  //   W1 MA, first pays Jan 31 2026   -> before the window (Feb 1 2026 - Jan 31 2027)
  //   W2 MA, Feb 1 2026               -> in: the first day
  //   W3 MA, Jan 31 2027              -> in: the last day
  //   W4 MA, Feb 1 2027               -> after
  //   E1 Aflac hospital as-earned, $10/mo, first pays Feb 14 2026 -> 44 days: could be an old policy, left out
  //   E2 Aflac hospital as-earned, $10/mo, first pays Feb 15 2026 -> 45 days: new, 10 x 12 x 250% = 300
  // Replacements (an earlier same-line policy for the same client that stopped paying within 60 days of the new one):
  //   O1 MA for SWAP, SAM pays Jan 1 - Apr 4 2026; N1 MA first pays Feb 3 -> Apr 4 is 60 days on: a replacement
  //   O2 MA for SWAP, SUE pays Jan 1 - Apr 5 2026; N2 MA first pays Feb 3 -> Apr 5 is 61 days on: both paying, counts
  //   O3 Med Supp for SWAP, SID; N3 MA first pays Feb 3        -> another line: not a replacement
  //   N4 and N5, two MA policies for TWIN, TOM both first paying Feb 3 -> neither is earlier: both count
  //   N6 MA for "Swap Sam" (the same client, written another way) first pays Mar 4 -> O1 last paid Apr 4: a replacement
  const recs = [
    mk('2026-01-01', [item('commission', 'O1', 'SWAP, SAM', ...MA, 30), item('commission', 'O2', 'SWAP, SUE', ...MA, 30), item('commission', 'O3', 'SWAP, SID', ...MS, 30)]),
    mk('2026-01-31', [item('advances', 'W1', 'WIN, ONE', ...MA, 300)]),
    mk('2026-02-01', [item('advances', 'W2', 'WIN, TWO', ...MA, 300)]),
    mk('2026-02-03', [item('advances', 'N1', 'SWAP, SAM', ...MA, 300), item('advances', 'N2', 'SWAP, SUE', ...MA, 300), item('advances', 'N3', 'SWAP, SID', ...MA, 300),
      item('advances', 'N4', 'TWIN, TOM', ...MA, 300), item('advances', 'N5', 'TWIN, TOM', ...MA, 300)]),
    mk('2026-02-14', [item('commission', 'E1', 'EARN, ONE', ...HOSP, 5, 10)]),
    mk('2026-02-15', [item('commission', 'E2', 'EARN, TWO', ...HOSP, 5, 10)]),
    mk('2026-03-04', [item('advances', 'N6', 'Swap Sam', ...MA, 300)]),
    mk('2026-04-04', [item('commission', 'O1', 'SWAP, SAM', ...MA, 30)]),
    mk('2026-04-05', [item('commission', 'O2', 'SWAP, SUE', ...MA, 30)]),
    mk('2027-01-31', [item('advances', 'W3', 'WIN, THREE', ...MA, 300)]),
    mk('2027-02-01', [item('advances', 'W4', 'WIN, FOUR', ...MA, 300)]),
  ];
  const C = buildSummary(recs, { today: '2027-02-05', profile: {} }).convention.last;   // closed on Jan 31: the next one has W4
  const by = Object.fromEntries(C.policies.map(p => [p.policy, [p.points, p.excluded, p.auto_replacement]]));
  eq(Object.keys(by).sort(), ['E2', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'W2', 'W3'], 'in the window: W2, W3, E2 and the N policies');
  eq([by.N1, by.N2, by.N3, by.N4, by.N5, by.N6], [[2000, true, true], [2000, false, false], [2000, false, false], [2000, false, false], [2000, false, false], [2000, true, true]],
    'replacements: 60 days is one, 61 is not; another line or the same day is not');
  eq(by.E2, [300, false, false], 'as-earned from the 45th day');
  // personal: W2, W3, N2, N3, N4, N5 at 2,000 + E2 300 = 12,300; apps 7; replacements 2
  eq([C.points, C.points_ma, C.apps, C.auto_replacements], [12300, 12000, 7, 2], 'the window\'s points');
  // a 29-day lag moves the window to Mar 2 2026 - Mar 1 2027 (2027 isn't a leap year): only N6 (a replacement) and
  // W3 and W4 first pay inside it
  const LG = buildSummary(recs, { today: '2027-03-05', profile: { convention_pay_lag_days: 29 } }).convention.last;
  eq([LG.pay_window, LG.policies.map(p => p.policy).sort(), LG.points], [{ start: '2026-03-02', end: '2027-03-01' }, ['N6', 'W3', 'W4'], 4000], 'a 29-day lag');
}

// ---- Chargeback watch: the plan year, a leap year, the boundaries of each window ----
{
  const D = d => new Date(d).toISOString().slice(0, 10), T = d => Date.parse(d + 'T00:00:00Z');
  // MA sold Oct 14 2027 belongs to 2027's plan: all of it for 90 days from the sale (Jan 12 2028), and that's past
  // Jan 1, so the window ends then too
  const a = cbwatch.windowOf('Medicare Advantage', '2027-10-14');
  eq([D(a.planStart), D(a.full), D(a.end)], ['2027-10-14', '2028-01-12', '2028-01-12'], 'MA sold Oct 14: this plan year');
  // sold Oct 15: 2028's plan, from Jan 1 2028; 90 days from Jan 1 in a leap year is Mar 31 (Jan 31 + Feb 29 + Mar 30)
  const b = cbwatch.windowOf('Medicare Advantage', '2027-10-15');
  eq([D(b.planStart), D(b.full), D(b.end)], ['2028-01-01', '2028-03-31', '2029-01-01'], 'MA sold Oct 15: next year\'s plan, a leap year');
  // Jul 2 2028 is day 184 of 366, so 183 days are left: exactly half
  eq([cbwatch.unearnedAt(b, T('2028-03-30')), cbwatch.unearnedAt(b, T('2028-07-02')), cbwatch.unearnedAt(b, T('2029-01-01'))], [1, 0.5, 0], 'half of the leap plan year left on Jul 2');
  // Med Supp written Feb 29 2028: earned pro rata over 365 days, all of it by Feb 28 2029; Aug 29 2028 is 182 days on
  const c = cbwatch.windowOf('Med Supp', '2028-02-29');
  eq([D(c.end), cbwatch.unearnedAt(c, T('2028-08-29')), cbwatch.unearnedAt(c, T('2029-02-27')), cbwatch.unearnedAt(c, T('2029-02-28'))],
    ['2029-02-28', 183 / 365, 1 / 365, 0], 'a Med Supp written on Feb 29');
  // an annuity: all of it through day 181, half from day 182, none from day 365
  const d = cbwatch.windowOf('Annuity', '2027-01-01');
  eq([181, 182, 364, 365].map(k => cbwatch.unearnedAt(d, T('2027-01-01') + k * 864e5)), [1, 0.5, 0.5, 0], 'annuity: the day each stretch ends');
  // the at-risk figure on a book: Med Supp advance 365.00 written Feb 29 2028, as of Aug 29 2028: 183 / 365 of it = 183
  const w = cbwatch.buildCbWatch([{ client: 'SAMPLE, ANN', policy: 'M1', carrier: 'Aetna', product: 'AETNA MEDICARE SUPP PLAN G', family: 'Med Supp',
    advances: 365, status: 'Yes', firstAdvance: '2028-02-29', lastResidual: '2028-08-01' }], '2028-08-29', {});
  eq([w.items[0].at_risk, w.items[0].safe_on, w.items[0].days_left, w.totals.at_risk], [183, '2029-02-28', 183, 183], 'one day of a 365.00 advance is 1.00');
}

// ---- Carrier scorecard: a year of residual, zero and very large ----
{
  // no residual: nothing a year (not NaN); one payment: x 12; 12 monthly payments Jan 15 - Dec 15 (334 days, so a
  // payment every 30.36 days, 12.02 a year) of 2,500,000.00: 2,500,000 x 365 x 11 / 334 = 30,052,395.21 a year
  eq(annualResidual({ residual: 0, residualPayments: 0 }), 0, 'no residual: 0 a year');
  eq(annualResidual({ residual: -40, residualPayments: 2, firstResidual: '2026-01-15', lastResidual: '2026-02-15' }) <= 0, true, 'a reversed residual is never a positive year');
  eq(annualResidual({ residual: 30000000, residualPayments: 12, firstResidual: '2026-01-15', lastResidual: '2026-12-15' }), 30052395.21, 'millions a year');
}

// ---- rounding to a tenth and to a whole percent: half rounds up, never -0 ----
{
  const fs = require('fs'), path = require('path');
  const ROOT = path.join(__dirname, '..');
  // Every rounding helper the money and page modules define (round0 to a whole number, round1 to a tenth, round2 and
  // switches.js's r2 to the cent), taken from its source and run on figures worked out by hand. A double can hold a
  // half as a hair under it (6.75 comes out of 3.51 / 52 x 100 as 6.749999999999999), so a plain Math.round(x x 10)
  // / 10 reads it down; the helpers round it up. On a negative half they round up too, toward zero (-0.25 -> -0.2, as
  // round2 does -2.135 -> -2.13), and they never return -0 (a "-0.0" or "-$0.00" on a page).
  const MODULES = ['aggregate.js', 'parser.js', 'cbwatch.js', 'clients.js', 'disputes.js', 'followups.js', 'fucheck.js', 'lapses.js',
    'paycal.js', 'plan.js', 'prospects.js', 'rates.js', 'cmsmax.js', 'trueups.js', 'askbook.js', 'referrals.js', 'reviews.js', 'scorecard.js', 'seasons.js', 'switches.js',
    't65.js', 'ready.js', 'touch.js', 'apps.js', 'todos.js', 'soa.js', 'newclients.js', 'lists.js', 'agenda.js'].filter(f => fs.existsSync(path.join(ROOT, f)));
  const DEF = /^[ \t]*const (round[012]|r2) = (n => .*?);[ \t]*(?:\/\/.*)?$/gm;
  const CASES = {
    round0: [
      [23 / 40 * 100, 58],           // 23 of 40 is 57.5%; the double reads 57.49999999999999
      [2.5, 3], [0.5, 1], [0.49, 0], [57.4, 57], [57.6, 58],
      [-0.4, 0], [-0.5, 0], [-2.5, -2], [-2.51, -3], [0, 0], [-0, 0],
      [1e9 + 0.5, 1000000001], [123456789.4, 123456789],
    ],
    round1: [
      [0.15, 0.2], [0.25, 0.3], [1.05, 1.1], [2.15, 2.2], [0.151, 0.2],
      [324 * 0.1 + 0.05, 32.5],      // 32.4 + 0.05 reads 32.449999999999996
      [3.51 / 52 * 100, 6.8],        // 3.51 paid on a 52.00 premium: 6.75%, read 6.749999999999999
      [120 / (150 / 30.4375), 24.4], // 120 policies in 150 days (4.93 months): 24.35 a month, read 24.349999999999998
      [0.149, 0.1], [0.1499, 0.1], [0.14999, 0.1],   // under the half: down
      [-0.26, -0.3], [-0.24, -0.2], [-0.25, -0.2], [-1.15, -1.1],
      [0, 0], [-0, 0], [-0.04, 0], [-0.05, 0],
      [1234567.85, 1234567.9], [123456789.05, 123456789.1], [2500000000.15, 2500000000.2], [98765.4321, 98765.4],
    ],
    round2: [
      [2.135, 2.14], [4.015, 4.02], [1234.565, 1234.57], [0.1 + 0.2, 0.3], [1.005, 1.01], [0.125, 0.13],
      [-2.135, -2.13], [-2.136, -2.14], [-0.004, 0], [-0.005, 0], [0, 0], [-0, 0],
      [1234567.895, 1234567.9], [30052395.205, 30052395.21],
    ],
  };
  CASES.r2 = CASES.round2;
  const found = {};
  for (const f of MODULES) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of src.matchAll(DEF)) {
      const fn = new Function(`const ${m[1]} = ${m[2]}; return ${m[1]};`)();
      (found[m[1]] ||= []).push(f);
      for (const [x, want] of CASES[m[1]]) {
        const got = fn(x);
        assert.ok(Object.is(got, want), `${f} ${m[1]}(${x}) is ${Object.is(got, -0) ? '-0' : got}, not ${want}`);
        n++;
      }
    }
    // and no figure rounded inline the old way: Math.round(x * 10) / 10, Math.round(x * 1000) / 10, Math.round(x * 100) / 100,
    // or the + Number.EPSILON nudge (too small to help past 1, where 3.2499999999999996 + EPSILON is still under 3.25)
    const bad = src.split('\n').map((s, i) => [s, i + 1]).filter(([s]) => !/^\s*const (round[012]|r2) = /.test(s)
      && /Math\.round\([^;]*\* ?(10|1000)\) ?\/ ?10(?![0-9])|Math\.round\([^;]*\* ?100\) ?\/ ?100(?![0-9])|Number\.EPSILON/.test(s));
    eq(bad.map(([s, i]) => `${f}:${i}: ${s.trim().slice(0, 90)}`), [], `${f}: no figure rounded inline`);
  }
  for (const [name, files] of [['round1', ['plan.js', 'prospects.js', 'rates.js', 'reviews.js', 'scorecard.js']], ['round0', ['lapses.js', 'plan.js', 'prospects.js', 'reviews.js', 'touch.js']],
    ['r2', ['switches.js']], ['round2', ['aggregate.js', 'fucheck.js', 'plan.js', 'rates.js', 'scorecard.js', 'touch.js', 'apps.js', 'agenda.js', 'trueups.js']]])
    eq(files.filter(f => !(found[name] || []).includes(f)), [], `${name} is defined (and checked) in ${files.join(', ')}`);

  // The figures on the pages that use them.
  const IP = require('../plan.js');
  const FAM = p => (/ADVANTAGE/.test(p) ? 'Medicare Advantage' : /SUPP/.test(p) ? 'Med Supp' : 'Other');
  const supp = (policy, payable) => item('commission', policy, 'SAMPLE, ' + policy, ...MS, payable);
  // Income planner pace. The book starts Jan 2 2026, so new business counts from Mar 3 (60 days on); by Jul 31 that's
  // 150 days, 150 / 30.4375 = 4.928 months. 120 new Supplements in it: 120 / 4.928 = 24.35 a month.
  const B = IP.buildPlan([mk('2026-01-02', [supp('OLD1', 30)]), mk('2026-07-31', Array.from({ length: 120 }, (_, i) => supp('NEW' + i, 30)))],
    '2026-07-31', { family: FAM, today: '2026-08-03' });
  const msF = B.fams.find(f => f.k === 'ms');
  eq([msF.recent, msF.pace, B.pace.n.ms, B.pace.total, B.pace.total_month, B.pace.months], [120, 24.35, 24.35, 120, 24.4, 5], 'planner: 120 new in 4.93 months is 24.35 a month');
  // a plan's count a month is kept to a tenth: 32.4 + 0.05 (read 32.449999999999996) -> 32.5, and a year of it 390
  const each = 324 * 0.1 + 0.05;
  eq(IP.sanitizeScenario({ n: { ms: each } }).n, { ms: 32.45 }, 'planner: 32.45 a month is kept as it is');
  const E = IP.buildPlan([], null, { family: FAM, today: '2026-12-15' });
  const W = IP.project(E, { n: { ms: each } }, {});
  eq([W.months[0].written, W.months[11].written, W.written], [32.5, 32.5, 390], 'planner: 32.5 a month, 390 in the year');
  // toward a goal: 23,000 so far of a 40,000 goal is 57.5% -> 58% (it read 57%)
  const G = IP.project(E, { n: {}, goal: 40000 }, { goal: { year: 2027, net: 0, ytd: 23000 } }).goal;
  eq([G.target, G.projected, G.pct, G.gap], [40000, 23000, 58, 17000], 'planner: 23,000 of 40,000 is 58% of the goal');

  // Pay rates. Gamma Med Supp pays new business 20% of the premium (4 policies, 20.00 on 100.00); GLOW got 3.51 on a
  // 52.00 premium: 3.51 / 52 = 6.75% -> "6.8%" (it read 6.7%); 20% of 52.00 is 10.40, so 6.89 short.
  // Medicare Advantage, flat a member: Delta 600 for the 2025 plan year, 624.30 for 2026: 24.30 / 600 = up 4.05% -> 4.1
  // (it read 4.0); Echo 600, then 421.50: 178.50 / 600 = down 29.75% -> 29.8, the same size as a rise of 29.75% (it read 29.7).
  const { buildRates } = require('../rates.js');
  const RF = p => (/SUPP/.test(p) ? 'Med Supp' : /ADVANTAGE/.test(p) ? 'Medicare Advantage' : 'Other');
  const adv = (date, carrier, product, policy, payable, premium) => mk(date, [Object.assign(item('advances', policy, 'SAMPLE, ' + policy, product, carrier, payable, premium || 0))]);
  const RR = [];
  for (let i = 0; i < 4; i++) RR.push(adv(`2026-0${i + 3}-04`, 'Gamma', 'GAMMA MED SUPP PLAN G', 'G' + i, 20, 100));
  RR.push(adv('2026-11-04', 'Gamma', 'GAMMA MED SUPP PLAN G', 'GLOW', 3.51, 52));
  for (let i = 0; i < 4; i++) {
    RR.push(adv(`2025-01-0${i + 5}`, 'Delta', 'DELTA MEDICARE ADVANTAGE HMO', 'D5' + i, 600), adv(`2026-01-0${i + 5}`, 'Delta', 'DELTA MEDICARE ADVANTAGE HMO', 'D6' + i, 624.3));
    RR.push(adv(`2025-01-1${i + 2}`, 'Echo', 'ECHO MEDICARE ADVANTAGE PPO', 'E5' + i, 600), adv(`2026-01-1${i + 2}`, 'Echo', 'ECHO MEDICARE ADVANTAGE PPO', 'E6' + i, 421.5));
  }
  const RT = buildRates(RR.sort((a, b) => (a.date < b.date ? -1 : 1)), '2026-11-18', { family: RF });
  const chg = Object.fromEntries(RT.changes.map(c => [c.carrier, [c.from, c.to, c.pct, c.dir]]));
  eq(chg, { Delta: [600, 624.3, 4.1, 'up'], Echo: [600, 421.5, -29.8, 'down'] }, 'rates: up 4.05% is 4.1%, down 29.75% is 29.8%');
  const low = RT.under.find(u => u.policy === 'GLOW');
  eq([low.rate_paid, low.rate, low.paid, low.expected, low.gap], [6.75, 20, 3.51, 10.4, 6.89], 'rates: GLOW paid 6.75% of 20%');
  eq(low.why.split(';')[0], 'Paid 6.8% of the $52 premium ($3.51) on Nov 4, 2026', 'rates: 6.75% reads 6.8%');

  // Carrier scorecard, advances kept: 2,002 of 4,000 advanced charged back is 50.05% -> 50.1% (it read 50%)
  const { buildScorecard } = require('../scorecard.js');
  const sp = (k, written, advances, cb) => Object.assign({ client: 'CLIENT ' + k, policy: 'K' + k, carrier: 'GAMMA LIFE', product: 'MED SUPP', family: 'Med Supp',
    advances, residual: 240, chargebacks: 0, firstAdvance: written, status: 'Yes', hasChargeback: false, loss_type: null, residualPayments: 12,
    firstResidual: '2025-11-18', lastResidual: '2026-11-11' }, cb ? { status: 'No Residual', loss_type: 'chargeback', hasChargeback: true, chargebacks: -cb,
    residual: 0, residualPayments: 0, firstResidual: null, lastResidual: null } : {});
  const SC = buildScorecard([sp(1, '2026-01-05', 999), sp(2, '2026-02-05', 999), sp(3, '2026-03-05', 1001, 1001), sp(4, '2026-04-06', 1001, 1001)], '2026-11-18', {});
  eq(SC.carriers[0].marks.keep.value, '49.9%', 'scorecard: 2,002 of 4,000 charged back is 50.1%, so 49.9% was kept');

  // Prospects: 23 won and 17 lost is a 57.5% win rate -> 58% (it read 57%); each closed in 10 days
  const PR = require('../prospects.js');
  let st = null;
  for (let i = 0; i < 40; i++) {
    const r = PR.applyAction(st, { action: 'add', name: 'Sample Prospect ' + i, src: 'referral', date: '2026-10-01' }, '2026-12-15'); st = r.state;
    st = PR.applyAction(st, { action: 'stage', id: r.id, stage: i < 23 ? 'won' : 'lost', date: '2026-10-11', reason: i < 23 ? undefined : 'price' }, '2026-12-15').state;
  }
  const PT = PR.buildProspects(st, [], { today: '2026-12-15', asOf: '2026-12-15' }).totals;
  eq([PT.won, PT.lost, PT.rate, PT.avg_days], [23, 17, 58, 10], 'prospects: 23 of 40 decided won is 58%');

  // Annual reviews: 23 of 40 Medicare clients reviewed is 57.5% -> 58% (it read 57%); 12 with 4 on the checklist and
  // 11 with 3: 81 / 23 = 3.52 -> 3.5
  const RV = require('../reviews.js');
  const rp = k => ({ client: 'SAMPLE, CLIENT ' + String(k).padStart(2, '0'), family: 'Medicare Advantage', carrier: 'Carrier A', policy: 'RV' + k, status: 'Yes',
    firstAdvance: '2023-03-10', firstResidual: '2025-09-15', lastResidual: '2026-08-15', residual: 20, residualPayments: 1, hasChargeback: false, loss_type: null });
  const RP = Array.from({ length: 40 }, (_, k) => rp(k));
  let rs = null;
  for (let k = 0; k < 23; k++) rs = RV.applyAction(rs, { action: 'log', client: RP[k].client, outcome: 'kept', checks: k < 12 ? ['soa', 'anoc', 'doctors', 'drugs'] : ['soa', 'anoc', 'doctors'] }, '2026-09-02').state;
  const RVT = RV.buildReviews(rs, RP, { today: '2026-09-02', asOf: '2026-09-02', clients: [] }).totals;
  eq([RVT.clients, RVT.done, RVT.pct, RVT.checks_avg], [40, 23, 58, 3.5], 'reviews: 23 of 40 is 58%; 3.5 on the checklist on average');
}

console.log(`money-edges: ${n} checks passed`);
