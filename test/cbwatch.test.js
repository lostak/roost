'use strict';
// Chargeback watch (cbwatch.js, in the summary as DATA.cbwatch). The same test in Roost and HiStak.
// Synthetic policies only. Run: node test/cbwatch.test.js
const assert = require('assert');
const { buildCbWatch, windowOf, unearnedAt, planYear, KINDS } = require('../cbwatch.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 1e-9, `${m}: ${a} vs ${b}`); n++; };
const t = d => Date.parse(d + 'T00:00:00Z');

// ---- windows by line ----
eq([planYear('2026-10-14'), planYear('2026-10-15'), planYear('2026-12-31'), planYear('2027-01-05')], [2026, 2027, 2027, 2027],
  'Medicare sold from Oct 15 belongs to the next plan year');
// Medicare Advantage sold in AEP: all of it until 90 days into the plan (Apr 1), then the months left in the plan year
let w = windowOf('Medicare Advantage', '2026-11-01');
eq([new Date(w.full).toISOString().slice(0, 10), new Date(w.end).toISOString().slice(0, 10)], ['2027-04-01', '2028-01-01'], 'AEP sale: window from January');
eq([unearnedAt(w, t('2026-12-01')), unearnedAt(w, t('2027-03-31'))], [1, 1], 'all of it before the plan starts and in its first three months');
near(unearnedAt(w, t('2027-04-01')), 275 / 365, 'then the share of the plan year left');
eq(unearnedAt(w, t('2028-01-01')), 0, 'earned when the plan year ends');
// sold mid-year (a special enrollment): from the sale to the end of that plan year
w = windowOf('Part D (PDP)', '2026-06-10');
eq(new Date(w.full).toISOString().slice(0, 10), '2026-09-08', 'mid-year Part D: all of it for 90 days');
near(unearnedAt(w, t('2026-10-01')), 92 / 205, 'then pro rata to Dec 31');
eq(unearnedAt(w, t('2027-01-01')), 0, 'earned at the end of the plan year');
// sold in early October: the 90 days run past the plan year's end, so the window does too
w = windowOf('Medicare Advantage', '2026-10-10');
eq([unearnedAt(w, t('2027-01-05')), unearnedAt(w, t('2027-01-08'))], [1, 0], 'never shorter than the rapid-disenrollment window');
// Med Supp, life, dental...: pro rata over 12 months
w = windowOf('Med Supp', '2026-01-01');
eq(unearnedAt(w, t('2026-01-01')), 1, 'all of it on day one');
near(unearnedAt(w, t('2026-07-02')), 183 / 365, 'half-way through the year, about half');
eq(unearnedAt(w, t('2027-01-01')), 0, 'earned after 12 months');
ok(windowOf('Life / Final Expense', '2026-01-01').rule === 'year' && windowOf('Other', '2026-01-01').rule === 'year', 'every other line: 12 months pro rata');
// annuities: all of it for six months, half until twelve
w = windowOf('Annuity', '2026-01-01');
eq([unearnedAt(w, t('2026-04-11')), unearnedAt(w, t('2026-08-01')), unearnedAt(w, t('2027-01-02'))], [1, 0.5, 0], 'annuity: 100%, then 50%, then earned');

// ---- the watch list ----
const AS_OF = '2026-11-18';
const pol = (o) => Object.assign({ client: 'SAMPLE, ANN', carrier: 'Aetna', product: 'MED SUPP G', family: 'Med Supp', advances: 300,
  status: 'Yes', hasChargeback: false, loss_type: null, reenrolled: false, firstAdvance: '2026-09-01', lastResidual: '2026-11-04' }, o);
const pols = [
  pol({ policy: 'A1', client: 'SAMPLE, ANN', advances: 600, firstAdvance: '2026-05-18', status: 'No', lastResidual: '2026-08-18', loss_type: 'lapse' }),
  pol({ policy: 'B1', client: 'DEMO, BO', carrier: 'Humana', product: 'HUMANA MEDADVANTAGE', family: 'Medicare Advantage', advances: 400,
    firstAdvance: '2026-11-02', lastResidual: null }),
  pol({ policy: 'C1', client: 'MOCK, CY', advances: 300 }),
  pol({ policy: 'D1', client: 'TESTER, DEE', carrier: 'Mutual of Omaha', advances: 250 }),
  pol({ policy: 'E1', client: 'FICTION, EVE', carrier: 'Americo', product: 'FINAL EXPENSE', family: 'Life / Final Expense', advances: 500,
    firstAdvance: '2026-10-01', status: 'No Residual', lastResidual: null }),
  pol({ policy: 'F1', client: 'SAMPLE, FAY', advances: 280, hasChargeback: true, loss_type: 'chargeback', status: 'No', lastChargeback: '2026-10-01' }),
  pol({ policy: 'G1', client: 'DEMO, GUS', advances: 320, firstAdvance: '2026-06-01', status: 'No', loss_type: 'rewrite', rewritten_into: 'G2' }),
  pol({ policy: 'H1', client: '', advances: 300 }),                              // no client: not listed
  pol({ policy: 'I1', client: 'MOCK, IVY', advances: 0 }),                       // no advance: nothing to take back
];
// history: ten Med Supp past the window, two of them charged back (one at 120 days, one at 200); two MA past it, none charged back
for (let i = 0; i < 10; i++) pols.push(pol({ policy: 'M' + i, client: 'HIST, ' + i, firstAdvance: '2024-03-01',
  ...(i < 2 ? { hasChargeback: true, loss_type: 'chargeback', status: 'No', lastChargeback: i ? '2024-09-17' : '2024-06-29' } : {}) }));
for (let i = 0; i < 2; i++) pols.push(pol({ policy: 'N' + i, client: 'HIST, N' + i, family: 'Medicare Advantage', firstAdvance: '2024-11-01' }));
// a rewrite's chargeback is the old policy making way for the new one: not a chargeback on the record
pols.push(pol({ policy: 'R1', client: 'HIST, R', firstAdvance: '2024-02-01', hasChargeback: true, loss_type: 'rewrite', status: 'No', lastChargeback: '2024-05-01' }));
const check = { carriers: [
  { carrier: 'Aetna', batch: false, items: [{ policy: 'C1', kind: 'missed' }, { policy: 'A1', kind: 'missed' }] },
  { carrier: 'Mutual of Omaha', batch: true, items: [{ policy: 'D1', kind: 'missed' }] },   // most of the carrier missed at once: a late payment
] };
const W = buildCbWatch(pols, AS_OF, { check });
const by = p => W.items.find(i => i.policy === p);
eq(W.as_of, AS_OF, 'as of the newest statement');
eq(W.items.map(i => i.policy), ['A1', 'G1', 'C1', 'B1', 'E1', 'D1'], 'listed trouble first, then the 3-month window, waiting, paying; biggest first within a kind');
eq(W.items.map(i => i.kind), ['likely', 'likely', 'check', 'early', 'waiting', 'paying'], 'each policy\'s kind');
ok(!by('F1') && !by('H1') && !by('I1') && !by('M2'), 'not listed: charged back already, no client, no advance, past the window');
ok(W.items.every(i => !('_w' in i)), 'no internals in the output');
const a = by('A1');
eq([a.advance, a.at_risk, a.share, a.safe_on, a.full_until, a.days_left], [600, Math.round(600 * 181 / 365 * 100) / 100, 50, '2027-05-18', null, 181],
  'residual stopped: the unearned half could come back, earned by its first anniversary');
ok(/Residual stopped after Aug 18 /.test(a.why), 'and says when the residual stopped');
ok(/policy G2/.test(by('G1').why) && by('G1').replaced_by === 'G2', 'a rewrite names the newer policy');
ok(/residual didn't come in/.test(by('C1').why), 'Carrier Check\'s missed residual is a thing to check');
eq(by('D1').kind, 'paying', 'a carrier that missed most payments at once is a late payment, not trouble');
const b = by('B1');
eq([b.at_risk, b.full_until, b.safe_on], [400, '2027-04-01', '2028-01-01'], 'MA sold in AEP: all 400 until 90 days into the plan');
ok(/until Apr 1, 2027/.test(b.why), 'the window\'s end in words');
ok(/normal early on/.test(by('E1').why), 'no residual yet on a new policy is normal');

// your record: Med Supp 2 of 10 past the window charged back (20%); MA has too few, so the whole book's 2 of 13
const L = Object.fromEntries(W.lines.map(l => [l.family, l]));
eq([L['Med Supp'].matured, L['Med Supp'].charged_back, L['Med Supp'].rate, L['Med Supp'].own_rate], [11, 2, 18.18, true],
  'Med Supp: 2 of 11 past the window charged back (a rewrite\'s chargeback doesn\'t count)');
eq(L['Med Supp'].median_days, 120, 'and when they were charged back (the middle one)');
eq([L['Medicare Advantage'].matured, L['Medicare Advantage'].own_rate, L['Medicare Advantage'].rate], [2, false, 15.38],
  'MA: too few past the window, so the whole book\'s rate (2 of 13)');
eq(W.totals.rate, 15.38, 'the whole book\'s rate');
// expected: the likely ones in full, the rest at the line's rate
const r2 = x => Math.round(x * 100) / 100;
eq(by('A1').expected, by('A1').at_risk, 'likely: all of it expected');
ok(W.totals.learned && by('C1').expected > 0 && by('C1').expected < by('C1').at_risk * 2 / 11, 'others: what the line lost from that age on, less than its whole rate');
eq(W.totals.expected, r2(W.items.reduce((s, i) => s + i.expected, 0)), 'the total is the sum');
// A line whose whole story is known: 200 plans sold three years ago, every fifth charged back 100 days on for 55% of it
{ const hist = Array.from({ length: 200 }, (_, i) => pol({ policy: 'K' + i, client: 'K, ' + i, advances: 400, firstAdvance: '2023-11-15', ...(i % 5 ? {} : { hasChargeback: true, loss_type: 'chargeback', status: 'No', lastChargeback: '2024-02-23', chargebacks: -220 }) }));
  const now = (d, o) => pol({ policy: 'N' + d, client: 'N, ' + d, advances: 1000, firstAdvance: d, ...o }), K = buildCbWatch(hist.concat(now('2026-11-18'), now('2026-10-25'), now('2026-05-18')), AS_OF), g = p => K.items.find(i => i.policy === p).expected;
  ok(Math.abs(g('N2026-11-18') - 1000 * 0.2 * 0.55) < 2, `a new one: one in five, 55% of it: ${g('N2026-11-18')}`); ok(Math.abs(g('N2026-10-25') - 110) < 2, 'and three weeks on, still'); eq(g('N2026-05-18'), 0, 'past the day they went, nothing more is expected');
  ok(Math.abs(K.totals.count - 0.4) < 0.01, `two in five of a policy: ${K.totals.count}`);
  const small = buildCbWatch([now('2026-11-18'), now('2026-10-25')], AS_OF).totals; eq([small.learned, small.expected, small.count], [false, 0, 0], 'two new policies say nothing yet'); }
const T = W.totals;
eq([T.policies, T.likely.count, T.check.count, T.early.count, T.waiting.count, T.paying.count], [6, 2, 1, 1, 1, 1], 'counts by kind');
near(T.at_risk, r2(W.items.reduce((s, i) => s + i.at_risk, 0)), 'total that could come back');
near(T.expected, r2(W.items.reduce((s, i) => s + i.expected, 0)), 'total expected');
eq(T.advanced, 600 + 400 + 300 + 250 + 500 + 320, 'advanced on the listed policies');
ok(T.safe_30 > 0 && T.safe_90 > T.safe_30 && T.safe_90 < T.at_risk, 'earned in the next 30 and 90 days');
// the schedule: twelve month-ends from the newest statement's month, never going up
eq(W.schedule.length, 12, 'twelve months');
eq([W.schedule[0].month, W.schedule[0].label, W.schedule[11].month], ['2026-11', 'Nov 2026', '2027-10'], 'from the newest statement\'s month');
ok(W.schedule.every((m, i) => i === 0 ? m.unearned <= T.at_risk : m.unearned <= W.schedule[i - 1].unearned), 'what is unearned only goes down');
near(r2(W.schedule.reduce((s, m) => s + m.earned, 0)), r2(T.at_risk - W.schedule[11].unearned), 'what is earned adds up');
ok(W.schedule[11].unearned >= r2(400 * 61 / 365) - 0.01, 'the AEP sale is still partly unearned at the end of October 2027');
// by carrier: biggest first
eq(W.by_carrier.map(c => c.carrier), ['Aetna', 'Americo', 'Humana', 'Mutual of Omaha'], 'carriers, most at risk first');
eq(W.by_carrier[0].likely, 2, 'with the likely chargebacks counted');
eq(KINDS, ['likely', 'check', 'early', 'waiting', 'paying'], 'the kinds, in order');

// nothing to go on
const E = buildCbWatch([], null);
eq([E.as_of, E.items, E.schedule, E.totals.at_risk, E.totals.rate], [null, [], [], 0, null], 'no statements: an empty watch');
eq(buildCbWatch(pols, '0000-00-00').items, [], 'no dated statement: nothing');
const quiet = buildCbWatch(pols.filter(p => /^M/.test(p.policy)), AS_OF);
eq([quiet.items.length, quiet.totals.at_risk, quiet.totals.rate], [0, 0, 20], 'everything past its window: nothing to watch, the record still there');

console.log(`cbwatch: ${n} checks passed`);
