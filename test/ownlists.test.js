'use strict';
// A book made only of companies' own statements (sheetread.js): four of them, once a month, all on the 15th, two without a plan's
// name. What they come to is worked out here line by line, and the figures that looked wrong on such a book on Jan 1 2027 are held:
// the Forecast's year is over once no statement is due in it, the Income planner counts policies whose line nobody knows, a plan is
// written the way people say it, and a statement that took money back says whose it was. Made-up people only.
// The same file in Roost and HiStak. Run: node test/ownlists.test.js
const assert = require('assert'), SR = require('../sheetread.js'), { buildSummary } = require('../aggregate.js'), IP = require('../plan.js'), L = require('../lists.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const CO = [['Humana', 'Humana Gold Plus H1036 (HMO)', 626, 26], ['UnitedHealthcare', 'AARP Medicare Advantage Choice (PPO)', 626, 26], ['Aetna', '', 0, 30], ['WellCare', 'Wellcare Value Script PDP', 100, 4]], NAMES = ['JANE', 'BOB', 'KATE', 'IRIS', 'SAM', 'HENRY', 'OLIVE', 'JACK', 'RUTH', 'PAUL', 'JO', 'ANN'];
// every company sells one policy a month from January 2025 on; what it pays by the calendar
const from = m => 2026 + Math.floor(m / 12) + (m % 12 >= 9 ? 1 : 0), truth = []; const book = (months, skip) => { const out = []; truth.length = 0;
  for (let m = 0; m < months; m++) { const y = 2025 + Math.floor(m / 12), day = `${y}-${String(m % 12 + 1).padStart(2, '0')}-15`;
    for (const [c, [co, plan, first, res]] of CO.entries()) { if (skip && skip(co, m)) continue; const rows = [['Member', 'Policy Number', 'Plan', 'Type', 'Amount Paid']];
      for (let s = 0; s <= m; s++) { const who = `TEST${'ABCDEFGHIJKLMNOPQRSTUVWX'[s]}, ${NAMES[(s + c) % 12]}`, id = co[0] + (700100 + s), kind = s === m && first ? 'New' : !first || y >= from(s) ? 'Renewal' : ''; if (!kind) continue; const v = kind === 'New' ? first : res; rows.push([who, id, plan, kind, v]); truth.push({ co, day, v, id }); }
      if (rows.length > 1) out.push(...SR.build(rows, { head: 0, map: { client: 0, policy: 1, product: 2, kind: 3, amount: 4 }, paid: day, carrier: co, kind: 'auto', order: 'last', holder: '' }).statements); } }
  return out; };
const sum = f => Math.round(truth.filter(f).reduce((t, x) => t + x.v, 0) * 100) / 100;

// --- two whole years
{ const R = book(24), S = buildSummary(R, { today: '2027-01-02' }), P = S.projections, yr = sum(x => x.day >= '2026');
  eq(S.years.map(y => y.net), [sum(x => x.day < '2026'), yr], 'every line of every company counts, in its year');
  eq([P.current_partial, P.net_annual, S.forecast.projection_band.low, S.forecast.projection_band.high], [false, yr, yr, yr], 'December 15 was the year\'s last statement: the year came to what it paid, no more and no less');
  const B = S.plan, paying = [...new Set(truth.filter(x => x.day === '2026-12-15' && x.v < 50).map(x => x.id))]; eq([B.book.in_force, B.rest.in_force, B.rest.book_monthly], [paying.length, 24, 24 * 30], 'the planner has every policy that pays, the 24 whose line nobody knows too'); eq(B.fams.some(f => f.k === 'other'), false, '... but nobody is asked how many of those to write');
  const none = IP.project(B, { s: [], n: {}, months: 12 }), other = none.by_family.find(f => f.k === 'other'); ok(other && other.book > 24 * 30 * 12 * .8 && other.book <= 24 * 30 * 12, 'they pay on in the plan, a little less each month: ' + (other && other.book));
  ok(Math.abs(IP.project(B, { n: {}, months: 12 }).parts.book - none.by_family.reduce((t, f) => t + f.book, 0)) < .05, 'the lines add up to the book');
  eq(S.carrier_check.total.count, 0, 'no carrier is asked for money it doesn\'t owe'); eq(S.retention.totals.lapsed, 0, 'and nobody is lost'); }
// --- a year still running: one more is due
{ const S = buildSummary(book(23), { today: '2026-12-02' }); ok(S.projections.current_partial && S.projections.net_annual > S.years[1].net, 'in November December is still to come');
  const one = buildSummary(book(24, (co, m) => co === 'Humana' && m === 23), { today: '2026-12-20' }); ok(one.projections.current_partial === true, 'three came in December and Humana\'s didn\'t: the year isn\'t over');
  const gone = buildSummary(book(24, (co, m) => co === 'WellCare' && m > 14), { today: '2026-12-20' }); eq(gone.projections.current_partial, false, 'one that stopped in the spring is not waited for'); }
// --- a statement that took money back says whose it was
{ const R = book(24); R.push(...SR.build([['Member', 'Policy Number', 'Plan', 'Type', 'Amount Paid'], ['TESTA, BOB', 'U700100', CO[1][1], 'Chargeback', -626]], { head: 0, map: { client: 0, policy: 1, product: 2, kind: 3, amount: 4 }, paid: '2026-12-22', carrier: 'UnitedHealthcare', kind: 'auto', order: 'last', holder: '' }).statements);
  const V = buildSummary(R, { today: '2027-01-02' }).review; eq(V.no_pay.map(x => [x.sheet, x.date, x.net]), [['UnitedHealthcare', '2026-12-22', -626]], 'whose it was, when and how much'); ok(V.all.filter(x => x.date === '2026-12-15').map(x => x.sheet).sort().join() === 'Aetna,Humana,UnitedHealthcare,WellCare', 'four of one day are told apart'); }
// --- a plan as people say it
eq([['Humana', 'MED ADV HUMANA GOLD PLUS H1036 (HMO)'], ['UnitedHealthcare', 'MED ADV AARP MEDICARE ADVANTAGE CHOICE (PPO)'], ['WellCare', 'PDP WELLCARE VALUE SCRIPT PDP'], ['Aetna', 'MED SUPP PLAN G'], ['Humana', 'HUMANA MEDADVANTAGE PPO']].map(x => L.planName(L.planKey(...x))),
  ['Humana Gold Plus H1036 (HMO)', 'UnitedHealthcare AARP Medicare Advantage Choice (PPO)', 'WellCare Value Script PDP', 'Aetna Med Supp Plan G', 'Humana MedAdvantage PPO'], 'the plan, and neither the line nor the carrier twice');
// --- what starts to renew in January is in the Pay calendar's January, and the year ahead says the same
{ const S = buildSummary(book(24), { today: '2027-01-02' }), N = S.paycal.totals.next_month, jan = S.value.cashflow[0]; ok(N.starting.n > 0 && jan.stepup > 0, 'plans of 2025\'s fall and 2026 begin');
  ok(Math.abs(N.starting.amount - jan.stepup) < .05, `the same amount on both: ${N.starting.amount} and ${jan.stepup}`); eq(N.key, '2027-01', 'January');
  // what the companies then do pay in January is exactly that (Aetna's pays from a policy's first month, so its own grows by one a month)
  const said = S.paycal.carriers.filter(c => c.carrier !== 'Aetna').map(c => [c.carrier, c.next_month]); book(25);
  eq(said, said.map(([c]) => [c, sum(x => x.co === c && x.day === '2027-01-15' && x.v < 50)]), 'each company\'s January, to the dollar'); eq(said.length, 3, 'three that have a first year'); }
console.log(`ownlists: ${n} checks passed`);
