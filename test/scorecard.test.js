'use strict';
// Carrier scorecard (scorecard.js, in the summary as DATA.scorecard). The same test in Roost and HiStak.
// Synthetic policies only. Run: node test/scorecard.test.js
const assert = require('assert');
const { buildScorecard, scorecardHome, annualResidual, gradeOf, WEIGHTS, DIMS, MIN_POLICIES } = require('../scorecard.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const AS_OF = '2026-11-18';
let seq = 0;
// A policy as aggregate.js hands it over: written on `written`, still paying ('Yes'), lapsed or charged back.
function pol(carrier, written, o) {
  o = o || {};
  const p = { client: 'CLIENT ' + (++seq), policy: 'P' + seq, carrier, product: o.product || 'MED SUPP', family: o.family || 'Med Supp',
    advances: o.advances == null ? 300 : o.advances, residual: 0, chargebacks: 0, firstAdvance: written, status: 'Yes',
    hasChargeback: false, loss_type: null, residualPayments: 0, firstResidual: null, lastResidual: null };
  if (o.paying !== false && !o.cb && !o.lapsed) Object.assign(p, { residual: 240, residualPayments: 12, firstResidual: '2025-11-18', lastResidual: '2026-11-11' });
  if (o.lapsed) Object.assign(p, { status: 'No', loss_type: 'lapse', residual: 60, residualPayments: 3, firstResidual: '2025-12-01', lastResidual: '2026-02-01' });
  if (o.cb) Object.assign(p, { status: 'No Residual', loss_type: 'chargeback', hasChargeback: true, chargebacks: -(o.cb), residual: 0, residualPayments: 0 });
  if (o.moved) Object.assign(p, { status: 'No', loss_type: 'rewrite', reenrolled: true, moved: { policy: 'NEW' + seq } });
  if (o.paying === false) Object.assign(p, { status: 'No Residual' });
  return p;
}

// ---- helpers ----
eq(annualResidual({ residual: 240, residualPayments: 12, firstResidual: '2025-11-18', lastResidual: '2026-10-18' }) > 230, true, 'monthly residual: about a year of it');
eq(annualResidual({ residual: 50, residualPayments: 1 }), 600, 'one payment: twelve a year');
eq(annualResidual({ residual: 0, residualPayments: 0 }), 0, 'no residual: nothing');
eq([gradeOf(100), gradeOf(85), gradeOf(84), gradeOf(70), gradeOf(69), gradeOf(55), gradeOf(54), gradeOf(0)], ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D'], 'grades: A 85+, B 70+, C 55+, D');
eq(Object.values(WEIGHTS).reduce((s, w) => s + w, 0), 100, 'the weights add up to 100');
eq(DIMS.map(d => d[0]), ['stay', 'keep', 'right', 'time', 'disputes'], 'five marks, in order');

// ---- nothing yet ----
let S = buildScorecard([], '0000-00-00');
eq([S.as_of, S.carriers, S.totals.carriers, S.totals.best], [null, [], 0, null], 'no statements: an empty scorecard');
S = buildScorecard([], AS_OF);
eq([S.as_of, S.carriers.length, S.dims.length], [AS_OF, 0, 5], 'no policies: no carriers, the marks still listed');

// ---- a book with three carriers ----
const pols = [];
// Alpha: ten Med Supp, nine still paying, one lapsed; no chargebacks; pays on time; two disputes paid quickly.
for (let i = 0; i < 9; i++) pols.push(pol('Alpha Life', '2025-03-01'));
pols.push(pol('Alpha Life', '2025-03-01', { lapsed: true }));
// Beta: eight, four paying, two charged back, one lapsed, one moved to a new plan (not lost); late now; two to chase.
for (let i = 0; i < 4; i++) pols.push(pol('BETA HEALTH', '2025-06-01'));
pols.push(pol('BETA HEALTH', '2026-01-10', { cb: 300 }), pol('BETA HEALTH', '2026-01-10', { cb: 300 }));
pols.push(pol('BETA HEALTH', '2025-06-01', { lapsed: true }));
pols.push(pol('BETA HEALTH', '2025-06-01', { moved: true }));
// Gamma: two policies written last month: too new to grade.
pols.push(pol('Gamma', '2026-10-20', { paying: false }), pol('Gamma', '2026-10-25', { paying: false }));
const opts = {
  check: { carriers: [{ carrier: 'Beta Health', count: 2, gap: 80, paying: 4, kinds: { missed: 1, short: 1 } }] },
  paycal: { carriers: [
    { carrier: 'Alpha Life', kind: 'monthly', when: 'Once a month, usually the 8th–14th', status: 'paid', usual: 180, cells: Array.from({ length: 12 }, () => ({ status: 'paid' })) },
    { carriers: 'ignored' },
    { carrier: 'Beta Health', kind: 'monthly', when: 'Once a month', status: 'late', late_for: 'usually in by Nov 14', usual: 80,
      cells: [...Array.from({ length: 10 }, () => ({ status: 'paid' })), { status: 'missed' }, { status: 'late' }] }] },
  cbwatch: { by_carrier: [{ carrier: 'BETA HEALTH', policies: 2, at_risk: 150, expected: 60, likely: 1 }, { carrier: 'Gamma', policies: 2, at_risk: 600, expected: 30, likely: 0 }] },
  disputes: { carriers: [{ carrier: 'alpha life', open: 1, open_amount: 45, won: 2, denied: 0, recovered: 120, win_rate: 100, avg_days: 20 },
    { carrier: 'Beta Health', open: 0, open_amount: 0, won: 0, denied: 1, recovered: 0, win_rate: 0, avg_days: 70 }] },
};
S = buildScorecard(pols, AS_OF, opts);
const by = Object.fromEntries(S.carriers.map(c => [c.carrier, c]));
eq(S.carriers.map(c => c.carrier), ['Alpha Life', 'BETA HEALTH', 'Gamma'], 'graded carriers first, best first; carriers matched across pages whatever their case');

const A = by['Alpha Life'];
eq([A.policies, A.active, A.lost, A.moved], [10, 9, 1, 0], 'Alpha: nine paying, one lost');
eq([A.marks.stay.score, A.marks.stay.value], [100, '90%'], 'Alpha: 90% stay is full marks');
eq([A.marks.keep.score, A.marks.keep.value], [100, '100%'], 'Alpha: no advances charged back');
eq([A.marks.right.score, A.marks.right.value], [100, 'All in'], 'Alpha: nothing on Carrier Check');
eq([A.marks.time.score, A.marks.time.value], [100, 'On time'], 'Alpha: paid on its usual days');
ok(/once a month, usually the 8th–14th\./.test(A.marks.time.text), 'the rhythm is in the sentence, in lower case');
eq([A.marks.disputes.score, A.marks.disputes.value], [100, '100%'], 'Alpha: paid both disputes in 20 days');
ok(/1 dispute open, \$45 asked/.test(A.marks.disputes.text), '... and one still open');
eq([A.grade, A.score, A.verdict, A.verdict_label], ['A', 100, 'strong', 'Strong'], 'Alpha: an A, Strong');
eq(A.families, [{ family: 'Med Supp', n: 10 }], 'its lines');
eq([A.written_12, A.written_prev, A.avg_advance], [0, 10, null], 'written 20 months ago: none in the last twelve');
ok(A.notes.some(x => x.tone === 'good') && !A.notes.some(x => x.tone === 'bad'), 'Alpha: good notes only');

// An advance taken back because the client moved to a new plan isn't held against the carrier, but it is said: By carrier
// on Chargebacks counts it, and "none" alone would read as a mistake beside it.
const moves = (n, over) => Array.from({ length: 6 }, (_, i) => ({ carrier: 'Delta', family: 'Med Supp', policy: 'MV' + i, status: 'Yes', advances: 300, firstAdvance: '2025-01-10', residual: 20, residualPayments: 1, hasChargeback: i < n, chargebacks: i < n ? -100 : 0, moved: i < n, ...(over || {})[i] }));
const keepOf = list => buildScorecard(list, AS_OF, {}).carriers[0].marks.keep;
eq([keepOf(moves(0)).value, keepOf(moves(0)).text], ['100%', 'None of the $1,800 advanced on 6 policies was lost to a chargeback.'], 'nothing came back');
eq([keepOf(moves(2)).value, keepOf(moves(2)).text], ['100%', 'None of the $1,800 advanced on 6 policies was lost to a chargeback. $200 came back when clients moved to a new plan (not counted).'], 'two moves: said, not counted');
eq(keepOf(moves(2, { 5: { hasChargeback: true, chargebacks: -90, status: 'No' } })).text, '1 advance charged back: $90 of the $1,800 advanced on 6 policies. $200 more came back when clients moved to a new plan (not counted).', 'and beside a real one');

const B = by['BETA HEALTH'];
eq([B.policies, B.active, B.lost, B.moved], [8, 4, 3, 1], 'Beta: two chargebacks and a lapse are lost; the move is not');
ok(/1 client moved to a new plan \(not counted as lost\)/.test(B.marks.stay.text), 'the move is named');
eq(B.marks.stay.value, '57%', 'Beta: 4 of 7 stay');
eq(B.marks.stay.score, 18, 'Beta: (57% - 50) / 40 of the scale');
eq([B.marks.keep.value, B.marks.keep.score], ['75%', 0], 'Beta: $600 of $2,400 advanced charged back');
ok(/2 advances charged back: \$600 of the \$2,400 advanced on 8 policies/.test(B.marks.keep.text), 'the chargebacks in words');
eq([B.marks.right.score, B.marks.right.value], [clampN(100 - 2 / 4 * 250), '2 to chase'], 'Beta: two to chase on four paying');
ok(/1 missed, 1 short\), \$80 short/.test(B.marks.right.text), 'what Carrier Check flagged');
eq([B.marks.time.score, B.marks.time.value], [55, 'Late now'], 'Beta: a missed month and late now');
ok(/Late this month \(usually in by Nov 14\)/.test(B.marks.time.text), 'late, and by when it usually pays');
eq([B.marks.disputes.score, B.marks.disputes.value], [null, '1 answered'], 'one answered dispute is too few to mark');
eq(B.grade, 'D', 'Beta: a D');
eq(B.verdict, 'watch', 'Beta: Watch');
eq([B.at_risk, B.expected_cb, B.likely], [150, 60, 1], 'what could still come back, from Chargeback watch');
eq(B.check, { count: 2, gap: 80 }, 'Carrier Check on the card');
ok(B.notes[0].tone === 'bad' && /likely to be charged back/.test(B.notes[0].text), 'trouble first');
ok(B.notes.some(x => /Residual late this month/.test(x.text)), 'late pay is a note');
eq([B.written_12, B.written_prev, B.avg_advance], [2, 6, 300], 'two written in the last year, six the year before');
ok(B.notes.length <= 4, 'at most four notes');

const G = by.Gamma;
eq([G.grade, G.score, G.verdict, G.verdict_label], [null, null, 'new', 'Too little to grade'], `Gamma: under ${MIN_POLICIES} policies, no grade`);
eq([G.marks.stay.score, G.marks.keep.score, G.marks.right.score, G.marks.time.score], [null, null, null, null], 'nothing to mark yet');
eq([G.written_12, G.avg_advance, G.at_risk], [2, 300, 600], 'but its new business and advances show');

// totals
const T = S.totals;
eq([T.carriers, T.graded, T.strong, T.fine, T.watch, T.new], [3, 2, 1, 0, 1, 1], 'totals by verdict');
eq(T.best, { carrier: 'Alpha Life', grade: 'A', score: 100 }, 'the best carrier');
eq(T.top.carrier, 'Alpha Life', 'the biggest share of residual');
ok(T.top.share > 60 && T.top.share < 75, 'Alpha is about two thirds of the residual');
ok(A.notes.some(x => x.tone === 'warn' && /of your residual comes from Alpha Life/.test(x.text)), 'half or more of the residual with one carrier: a warning');
eq(T.at_risk, 750, 'what could come back, in all');

// ---- Home: the carriers marked Watch, each with its main reason ----
eq([A.reason, G.reason], [null, null], 'a Strong carrier and an ungraded one have no reason to watch');
eq([B.reason.key, B.reason.label, B.reason.value, B.reason.score], ['keep', 'Advances kept', '75%', 0], "Beta's main reason is its weakest mark");
ok(/2 advances charged back/.test(B.reason.text), '... in words');
let H = S.home;
eq([H.count, H.more, H.carriers.map(c => c.carrier), H.graded], [1, 0, ['BETA HEALTH'], 2], 'Home lists the one carrier to watch');
eq([H.carriers[0].grade, H.carriers[0].reason.label, H.carriers[0].at_risk, H.carriers[0].likely], ['D', 'Advances kept', 150, 1], 'with its grade, reason and what could come back');
eq(H.residual_year, B.residual_year, 'and the residual riding on it');
eq(buildScorecard([], AS_OF).home, null, 'no carriers: no Home card');
eq(buildScorecard([], '0000-00-00').home, null, 'no statements: no Home card');
eq(scorecardHome({ carriers: [A, G], totals: {} }), null, 'nothing marked Watch: no Home card');
const many = ['Delta', 'Echo', 'Fox', 'Golf', 'Hotel'].map((name, i) => ({ carrier: name, verdict: 'watch', grade: 'C', score: 60 - (i % 2) * 5, residual_year: 100 * i, share: 5, reason: { key: 'stay', label: 'Clients stay', value: '60%', score: 40, text: 't' } }));
H = scorecardHome({ carriers: many, totals: { graded: 5 } });
eq([H.count, H.carriers.length, H.more], [5, 4, 1], 'four on the card, the rest counted');
eq(H.carriers.map(c => c.carrier), ['Golf', 'Echo', 'Hotel', 'Fox'], 'lowest score first, the bigger residual first when level');
eq(H.share, 25, 'the share of residual at stake');

// ---- a mark under 50 makes a B a Watch; one carrier alone isn't a concentration warning ----
const solo = [];
for (let i = 0; i < 10; i++) solo.push(pol('Solo', '2025-01-01'));
S = buildScorecard(solo, AS_OF, { check: { carriers: [{ carrier: 'Solo', count: 3, gap: 90, paying: 10, kinds: { missed: 3 }, batch: true }] } });
const So = S.carriers[0];
eq([So.marks.right.score, So.grade], [25, 'B'], 'three of ten to chase: 25; still a B overall');
eq(So.verdict, 'watch', 'but a mark under 50 is worth watching');
ok(/more likely a late carrier payment/.test(So.marks.right.text), 'a carrier-wide miss says so');
ok(!So.notes.some(x => x.tone === 'warn'), 'no concentration warning with one carrier');

// ---- a stopped carrier, a new one, and an empty carrier name ----
S = buildScorecard([pol('', '2025-01-01'), pol(null, '2025-01-01')], AS_OF, { paycal: { carriers: [{ carrier: 'Other', kind: 'every', status: 'stopped', cells: [] }] } });
eq([S.carriers.length, S.carriers[0].carrier, S.carriers[0].policies], [1, 'Other', 2], 'no carrier name: Other');
eq([S.carriers[0].marks.time.score, /Stopped paying residual/.test(S.carriers[0].marks.time.text)], [null, true], 'a carrier that stopped paying is not marked on time');
S = buildScorecard([pol('Newco', '2026-11-01')], AS_OF, { paycal: { carriers: [{ carrier: 'Newco', kind: 'new', status: 'new', cells: [] }] } });
eq(S.carriers[0].marks.time.score, null, 'a carrier too new for a rhythm is not marked on time');
eq(S.carriers[0].marks.keep.score, null, 'advances under 90 days old are not marked');

// ---- one share: wherever the app says how much of your residual rides on a carrier, it is what the carrier pays a year ----
{
  const { residualShares } = require('../scorecard.js');
  const pay = (carrier, n, each, x) => ({ carrier, status: 'Yes', residual: n * each, residualPayments: n, firstResidual: '2026-01-15', lastResidual: '2026-12-15', ...x });
  const two = residualShares([pay('Long Ago Life', 12, 10), pay('Long Ago Life', 400, 90, { status: 'No' }), pay('New Life', 12, 30)], []);
  eq(two.map(s => [s.carrier, Math.round(s.share * 100)]), [['New Life', 75], ['Long Ago Life', 25]], 'what ended long ago is no share of what pays today');
  eq(residualShares([], []), [], 'nothing pays yet');
  const D = require('../samplebook.js').sample((process.env.BOOK_TEST_DAY || '2027-01-02').slice(0, 10));
  const top = D.scorecard.carriers.slice().sort((a, b) => b.residual_year - a.residual_year), pct = top[0].share;
  eq([D.health.concentration.top_carrier, Math.abs(D.health.concentration.top_share * 100 - pct) <= 0.51], [top[0].carrier, true], 'the health mark and the scorecard name one carrier and one share');
  const anchor = D.insights.working.find(x => /residual anchor/.test(x.title)), said = Number((anchor.body.match(/ is (\d+)%/) || [])[1]);
  ok(anchor.title.startsWith(top[0].carrier) && Math.abs(said - pct) <= 0.51, `the insight says the same: ${anchor.body}`);
  ok(anchor.body.includes('$' + Math.round(top[0].residual_year).toLocaleString('en-US') + ' a year'), anchor.body);
  const three = top.slice(0, 3).reduce((s, c) => s + c.share, 0), W = D.insights.watch.find(x => /^Concentration/.test(x.title));
  eq(!!W, three >= 59.5 && top.filter(c => c.residual_year > 0).length > 3, 'three carriers are a warning only among four or more');
  if (W) ok(Math.abs(Number(W.title.match(/(\d+)%/)[1]) - three) <= 0.6, W.title);
  ok(D.insights.working.indexOf(anchor) === 1, 'right after how the book grows');
}

function clampN(x) { return Math.max(0, Math.min(100, Math.round(x))); }
console.log(`scorecard: ${n} checks passed`);
