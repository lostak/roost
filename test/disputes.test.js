'use strict';
// Carrier disputes (disputes.js, in the summary as DATA.disputes). The same test in Roost and HiStak.
// Synthetic policies only. Run: node test/disputes.test.js
const assert = require('assert');
const D = require('../disputes.js');
const { buildDisputes, buildHome, linkDisputes, applyAction, sanitizeState, isEmptyState, policyKey, cleanText } = D;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

// policy keys: 12 hex digits, the same however the number is spaced or cased, and no number inside
const K1 = policyKey('H-1001'), K2 = policyKey('h 1001'), K3 = policyKey('M2002');
ok(/^[a-f0-9]{12}$/.test(K1) && K1 === K2 && K1 !== K3, 'policy keys are opaque, stable, distinct');
eq(policyKey('  '), '', 'no number, no key');
eq(cleanText('  Case\t#<12>\n ', 40), 'Case # 12', 'typed text is tidied');

// adding
const T = '2026-11-20';
let r = applyAction({}, { action: 'add', carrier: ' Humana ', kind: 'missed', policy: 'H-1001', amount: '96.5', ref: 'CS-4471', note: 'Called the agent line', raised: '2026-11-02' }, T);
let st = r.state;
eq(r.id, 'd1', 'the first dispute is d1');
eq(st.items.d1, { carrier: 'Humana', kind: 'missed', raised: '2026-11-02', policy: K1, amount: 96.5, ref: 'CS-4471', note: 'Called the agent line',
  status: 'open', next: T, log: [['2026-11-02', 'raised']] }, 'add: saved tidy, policy as its key; raised 18 days ago, so the first chase is today');
ok(!JSON.stringify(st).includes('1001'), 'the saved state carries no policy number');
r = applyAction(st, { action: 'add', carrier: 'Mutual of Omaha', kind: 'other', note: 'October statement short' }, T); st = r.state;
eq([r.id, st.items.d2.raised, st.items.d2.policy], ['d2', T, undefined], 'add: raised defaults to today; a carrier-wide dispute has no policy');
r = applyAction(st, { action: 'add', carrier: 'Aetna', kind: 'chargeback', amount: 310, raised: '2026-08-01' }, T); st = r.state;
eq([st.items.d3.next, st.items.d2.next], [T, '2026-12-04'], 'the first chase is two weeks after it was raised, and never in the past');
eq(st.n, 4, 'the next number moves on');

// bad input
throws(() => applyAction(st, { action: 'add', kind: 'missed' }, T), /carrier/, 'a carrier is needed');
throws(() => applyAction(st, { action: 'add', carrier: 'X', kind: 'nope' }, T), /what went wrong/, 'a known kind is needed');
throws(() => applyAction(st, { action: 'add', carrier: 'X', kind: 'short', amount: -5 }, T), /amount/, 'a negative amount is refused');
throws(() => applyAction(st, { action: 'add', carrier: 'X', kind: 'short', amount: 2e6 }, T), /amount/, 'a huge amount is refused');
throws(() => applyAction(st, { action: 'add', carrier: 'X', kind: 'short', raised: '2026-12-01' }, T), /future/, 'a date raised in the future is refused');
throws(() => applyAction(st, { action: 'add', carrier: 'X', kind: 'short', raised: '2026-02-30' }, T), /date/, 'an impossible date is refused');
throws(() => applyAction(st, { action: 'add', carrier: 'X', kind: 'short', policy: 'P'.repeat(41) }, T), /too long/, 'a long policy number is refused');
throws(() => applyAction(st, { action: 'chase', id: 'd99' }, T), /no dispute/, 'an unknown id is refused');
throws(() => applyAction(st, { action: 'chase', id: '__proto__' }, T), /invalid/, 'a junk id is refused');
throws(() => applyAction(st, { action: 'frob', id: 'd1' }, T), /unknown action/, 'an unknown action is refused');

// chase, wait, close, reopen, edit, delete, restore
st = applyAction(st, { action: 'chase', id: 'd1', note: 'Rep says it is in review' }, T).state;
eq([st.items.d1.next, st.items.d1.log.slice(-1)[0]], ['2026-12-04', [T, 'chased', 'Rep says it is in review']], 'chase: logged, next chase two weeks out');
st = applyAction(st, { action: 'wait', id: 'd1', until: '2026-12-15' }, T).state;
eq([st.items.d1.status, st.items.d1.next], ['waiting', '2026-12-15'], 'wait: the carrier is fixing it, check back on the date given');
st = applyAction(st, { action: 'wait', id: 'd2' }, T).state;
eq(st.items.d2.next, '2026-12-20', 'wait: thirty days when no date is given');
throws(() => applyAction(st, { action: 'wait', id: 'd2', until: '2026-01-01' }, T), /next year/, 'wait: a date in the past is refused');
throws(() => applyAction(st, { action: 'close', id: 'd3', outcome: 'partial' }, T), /how much/, 'part paid needs the amount');
throws(() => applyAction(st, { action: 'close', id: 'd3', outcome: 'won' }, T), /how it ended/, 'an unknown outcome is refused');
let s2 = applyAction(st, { action: 'close', id: 'd3', outcome: 'paid' }, T).state;
eq([s2.items.d3.status, s2.items.d3.got, s2.items.d3.closed, s2.items.d3.next], ['paid', 310, T, undefined], 'close as paid: the amount asked for is what came in');
throws(() => applyAction(s2, { action: 'chase', id: 'd3' }, T), /closed/, 'a closed dispute is not chased');
s2 = applyAction(s2, { action: 'reopen', id: 'd3' }, T).state;
eq([s2.items.d3.status, s2.items.d3.got, s2.items.d3.closed, s2.items.d3.next], ['open', undefined, undefined, '2026-12-04'], 'reopen: open again, chase in two weeks');
s2 = applyAction(s2, { action: 'close', id: 'd3', outcome: 'partial', got: 120 }, T).state;
eq([s2.items.d3.status, s2.items.d3.got], ['partial', 120], 'close as part paid with the amount');
s2 = applyAction(s2, { action: 'edit', id: 'd2', amount: 210, ref: ' REF 9 ', policy: 'M2002' }, T).state;
eq([s2.items.d2.amount, s2.items.d2.ref, s2.items.d2.policy, s2.items.d2.note], [210, 'REF 9', K3, 'October statement short'], 'edit: only the fields sent change');
s2 = applyAction(s2, { action: 'edit', id: 'd2', amount: null, policy: '' }, T).state;
eq([s2.items.d2.amount, s2.items.d2.policy], [undefined, undefined], 'edit: an amount or policy can be cleared');
const gone = s2.items.d2;
let s3 = applyAction(s2, { action: 'delete', id: 'd2' }, T).state;
ok(!s3.items.d2 && s3.n === 4, 'delete: gone, and its number isn\'t reused');
s3 = applyAction(s3, { action: 'restore', id: 'd2', item: gone }, T).state;
eq(s3.items.d2, gone, 'restore: Undo puts it back as it was');
const before = s3.items.d1;
s3 = applyAction(applyAction(s3, { action: 'close', id: 'd1', outcome: 'denied' }, T).state, { action: 'restore', id: 'd1', item: before }, T).state;
eq(s3.items.d1, before, 'restore: Undo takes a change back too');
throws(() => applyAction(s3, { action: 'restore', id: 'd9', item: gone }, T), /no dispute/, 'restore: only a number already given out');

// saved state: only well-formed entries survive
const junk = sanitizeState({ n: 'x', items: { d7: { carrier: 'Humana', kind: 'short', raised: '2026-01-05', status: 'paid', got: 40, closed: '2025-01-01', log: [['2026-01-05', 'raised'], ['bad', 'raised'], ['2026-01-06', 'hacked']] },
  d8: { carrier: '', kind: 'short', raised: '2026-01-05' }, x9: { carrier: 'A', kind: 'short', raised: '2026-01-05' }, d10: { carrier: 'A', kind: 'short', raised: 'soon' },
  d11: { carrier: 'Aetna', kind: 'other', raised: '2026-03-01', status: 'denied', got: 5, policy: 'H1001' } }, __proto__: { polluted: 1 } }, T);
eq(Object.keys(junk.items), ['d7', 'd11'], 'junk dropped (no carrier, a bad id, a bad date)');
eq([junk.items.d7.closed, junk.items.d7.log.length, junk.n], [T, 1, 12], 'a closed date before raised is today; unknown log events go; the next number is past the highest id');
eq([junk.items.d11.got, junk.items.d11.policy], [undefined, undefined], 'a denied dispute recovered nothing; a raw policy number is not kept');
ok(isEmptyState(sanitizeState(null)) && !isEmptyState(junk), 'empty state is empty');
let many = {};
for (let i = 0; i < 400; i++) many = applyAction(many, { action: 'add', carrier: 'C' + i, kind: 'other' }, T).state;
throws(() => applyAction(many, { action: 'add', carrier: 'X', kind: 'other' }, T), /at most 400/, 'at most 400 disputes');
let lg = applyAction({}, { action: 'add', carrier: 'X', kind: 'other' }, T).state;
for (let i = 0; i < 20; i++) lg = applyAction(lg, { action: 'chase', id: 'd1', note: 'try ' + i }, T).state;
eq([lg.items.d1.log.length, lg.items.d1.log[11][2]], [12, 'try 19'], 'the log keeps the newest twelve entries');

// building from statements
const pols = [
  { client: 'SAMPLE, ANN', policy: 'H-1001', carrier: 'Humana', product: 'HUMANA MEDADVANTAGE PPO', family: 'Medicare Advantage' },
  { client: 'DEMO, CY', policy: 'M2002', carrier: 'Mutual of Omaha', product: 'MUTUAL MED SUPP PLAN N', family: 'Med Supp' },
  { client: 'MOCK, DEE', policy: 'A3003', carrier: 'Aetna', product: 'AETNA MEDICARE SUPP PLAN G', family: 'Med Supp' },
];
const rec = (date, items) => ({ date, items: items.map(([section, policy, payable]) => ({ section, policy, payable, client: 'X', carrier: 'Y', product: 'Z' })) });
const records = [
  rec('2026-10-28', [['commission', 'H-1001', 32]]),
  rec('2026-11-04', [['commission', 'H-1001', 32], ['commission', 'M2002', 18]]),   // after d1 was raised (Nov 2)
  rec('2026-11-11', [['commission', 'H-1001', 64], ['commission', 'A3003', -5]]),
  { date: '2026-11-18', pending: true, items: [{ section: 'commission', policy: 'H-1001', payable: 500 }] },   // pending: not counted
];
const check = { carriers: [
  { carrier: 'Mutual of Omaha', batch: true, items: [
    { kind: 'missed', policy: 'M2002', client: 'DEMO, CY', carrier: 'Mutual of Omaha', gap: 54, why: 'Paid about $18 every month; nothing since.' },
    { kind: 'missed', policy: 'M5', client: 'DEMO, EVE', carrier: 'Mutual of Omaha', gap: 40, why: 'w' },
    { kind: 'missed', policy: 'M6', client: 'DEMO, FAY', carrier: 'Mutual of Omaha', gap: 30, why: 'w' }] },
  { carrier: 'Aetna', items: [{ kind: 'short', policy: 'A3003', client: 'MOCK, DEE', carrier: 'Aetna', gap: 22.5, why: 'Paid $5 on Nov 11; it usually pays $27.50.' }] },
  { carrier: 'Humana', items: [{ kind: 'missed', policy: 'H-1001', client: 'SAMPLE, ANN', carrier: 'Humana', gap: 32, why: 'x' }] },
] };
let S = applyAction({}, { action: 'add', carrier: 'Humana', kind: 'missed', policy: 'H-1001', amount: 120, raised: '2026-11-02' }, '2026-11-20').state;
S = applyAction(S, { action: 'add', carrier: 'Aetna', kind: 'chargeback', amount: 300, raised: '2026-03-02' }, '2026-03-02').state;
S = applyAction(S, { action: 'close', id: 'd2', outcome: 'paid', got: 300 }, '2026-04-15').state;
S = applyAction(S, { action: 'add', carrier: 'Aetna', kind: 'rate', amount: 80, raised: '2025-06-01' }, '2025-06-01').state;
S = applyAction(S, { action: 'close', id: 'd3', outcome: 'denied' }, '2025-07-01').state;
S = applyAction(S, { action: 'add', carrier: 'Wellcare', kind: 'advance', amount: 70, raised: '2026-11-01', policy: 'GONE-1' }, '2026-11-01').state;
S = applyAction(S, { action: 'add', carrier: 'Aetna', kind: 'other', raised: '2026-09-01' }, '2026-09-01').state;
S = applyAction(S, { action: 'close', id: 'd5', outcome: 'dropped' }, '2026-09-10').state;
const B = buildDisputes(records, '2026-11-11', { state: S, today: '2026-12-01', pols, check });
const by = id => B.items.find(i => i.id === id);
const d1 = by('d1');
eq([d1.client, d1.policy, d1.linked, d1.kind_label], ['SAMPLE, ANN', 'H-1001', true, 'Residual didn’t come in'], 'a dispute on a policy names its client and policy from the statements');
eq(d1.since, { amount: 96, count: 2, last: '2026-11-11' }, 'paid since it was raised: statements after the date only, pending left out');
ok(!d1.looks_paid, '$96 of $120 asked: not paid yet');
eq([d1.chase, d1.next, d1.days], [true, '2026-11-20', 29], 'no chase in two weeks: due a chase; days open counted to today');
eq(d1.flagged && d1.flagged.kind, 'missed', 'Carrier Check still flags the policy');
const B2 = buildDisputes(records, '2026-11-11', { state: applyAction(S, { action: 'edit', id: 'd1', amount: 90 }, '2026-11-20').state, today: '2026-12-01', pols, check });
const b2 = B2.items.find(i => i.id === 'd1');
ok(b2.looks_paid && !b2.chase && B2.items[0] === b2, '$96 since against $90 asked: looks paid (first on the list, and not a chase)');
const d4 = by('d4');
eq([d4.has_policy, d4.linked, d4.client, d4.since], [true, false, null, null], 'a policy not on these statements: kept, not linked');
eq(by('d2').days, 44, 'a closed dispute counts days to the day it closed');
eq(B.items.map(i => i.id), ['d4', 'd1', 'd5', 'd2', 'd3'], 'order: due a chase first (longest overdue first), then open, then closed, newest closed first');
const t = B.totals;
eq([t.count, t.open, t.open_amount, t.chase, t.closed, t.paid, t.denied, t.dropped], [5, 2, 190, 2, 3, 1, 1, 1], 'totals: open, in dispute, due a chase, closed by outcome');
eq([t.recovered, t.recovered_year, t.win_rate, t.avg_days], [300, 300, 50, 37], 'recovered (and this year), win rate and days to an answer leave out the dropped');
const ae = B.carriers.find(c => c.carrier === 'Aetna');
eq([ae.open, ae.closed, ae.won, ae.denied, ae.recovered, ae.win_rate], [0, 3, 1, 1, 300, 50], 'each carrier\'s record');
eq(B.carriers[0].carrier, 'Humana', 'carriers with the most in dispute first');
// not raised yet
const sb = B.suggest.find(s => s.batch);
eq([sb && sb.carrier, sb && sb.count, sb && sb.gap, sb && sb.policy], ['Mutual of Omaha', 3, 124, null], 'a carrier that missed most of its policies at once: one dispute for the carrier');
eq(B.suggest.filter(s => !s.batch).map(s => s.policy), ['A3003'], 'Carrier Check policies not raised yet (the disputed one and the batch ones left out)');
eq(B.suggest_total, { count: 4, gap: 146.5 }, 'what Carrier Check flags that has no dispute');
const B3 = buildDisputes(records, '2026-11-11', { state: applyAction(S, { action: 'add', carrier: 'mutual of omaha', kind: 'missed' }, '2026-11-20').state, today: '2026-12-01', pols, check });
ok(!B3.suggest.some(s => s.carrier === 'Mutual of Omaha'), 'an open carrier-wide dispute covers the batch miss');
// Carrier Check rows say when they are disputed
const chk = JSON.parse(JSON.stringify(check));
eq(linkDisputes(chk, B), 1, 'one Carrier Check row has an open dispute');
eq(chk.carriers[2].items[0].dispute, { id: 'd1', status: 'open', raised: '2026-11-02', next: '2026-11-20', chase: true }, '... and says so');
const chk3 = JSON.parse(JSON.stringify(check));
linkDisputes(chk3, B3);
ok(chk3.carriers[0].dispute && chk3.carriers[0].dispute.status === 'open' && !chk3.carriers[1].dispute, 'a carrier-wide dispute marks its carrier on Carrier Check');
// Home
const H = buildHome(B);
eq([H.chase, H.looks_paid, H.open, H.top.id], [2, 0, 2, 'd4'], 'Home: disputes due a chase');
eq(buildHome(buildDisputes(records, '2026-11-11', { state: {}, pols, check })), null, 'Home: nothing to chase, no card');
// none
const none = buildDisputes([], null, {});
eq([none.items, none.totals.open, none.totals.win_rate, none.suggest], [[], 0, null, []], 'nothing saved: empty');
ok(!JSON.stringify(sanitizeState(S)).match(/SAMPLE|H-1001|1001/), 'the saved log carries no client name or policy number');

// Year-End / 1099: what each tax year's disputes brought in, by carrier, and what was open at the year's end
{
  const steps = [
    ['2024-12-02', { action: 'add', carrier: 'Humana', kind: 'missed', amount: 80 }],              // d1: open at the end of 2024, paid 2025
    ['2025-01-20', { action: 'close', id: 'd1', outcome: 'partial', got: 60 }],
    ['2025-03-01', { action: 'add', carrier: 'Aetna', kind: 'chargeback', amount: 310 }],          // d2: paid in 2025
    ['2025-04-01', { action: 'close', id: 'd2', outcome: 'paid' }],
    ['2025-06-01', { action: 'add', carrier: 'aetna ', kind: 'short', amount: 40 }],              // d3: part paid 2025 (typed another way: its own row, as on Disputes)
    ['2025-07-01', { action: 'close', id: 'd3', outcome: 'partial', got: 25 }],
    ['2025-11-15', { action: 'add', carrier: 'Wellcare', kind: 'rate', amount: 84 }],             // d4: open at the end of 2025, denied 2026
    ['2026-01-10', { action: 'close', id: 'd4', outcome: 'denied' }],
    ['2025-12-20', { action: 'add', carrier: 'Humana', kind: 'advance', amount: 333 }],           // d5: open at the end of 2025, paid 2026
    ['2026-02-01', { action: 'close', id: 'd5', outcome: 'paid', got: 300 }],
    ['2026-09-01', { action: 'add', carrier: 'Aetna', kind: 'missed', amount: 128 }],             // d6: still open
    ['2026-10-01', { action: 'add', carrier: 'Athene', kind: 'other' }],                          // d7: dropped (no money)
    ['2026-10-15', { action: 'close', id: 'd7', outcome: 'dropped' }],
  ];
  let s = {}; for (const [day, o] of steps) s = applyAction(s, o, day).state;
  const Y = buildDisputes([], null, { state: s, today: '2026-12-01' }).by_year;
  eq(Object.keys(Y), ['2024', '2025', '2026'], 'a year for each with something recovered or open at its end');
  eq([Y[2024].recovered, Y[2024].open.count, Y[2024].open.asked, Y[2024].open.later, Y[2024].open.later_got, Y[2024].open.still, Y[2024].complete],
    [0, 1, 80, 1, 60, 0, true], '2024: nothing recovered; one open at Dec 31 whose $60 came in later (2025 income)');
  eq([Y[2025].recovered, Y[2025].recovered_count], [395, 3], '2025: recovered in the year each closed (paid, and part paid)');
  eq(Y[2025].carriers.map(c => [c.carrier, c.recovered, c.count, c.partial]), [['Aetna', 310, 1, 0], ['Humana', 60, 1, 1], ['aetna', 25, 1, 1]],
    '... by carrier, biggest first');
  eq([Y[2025].open.count, Y[2025].open.asked, Y[2025].open.later, Y[2025].open.later_got], [2, 417, 2, 300], '2025: two open at Dec 31; $300 came in during 2026');
  eq(Y[2025].open.carriers.map(c => c.carrier), ['Humana', 'Wellcare'], '... by carrier');
  eq([Y[2026].recovered, Y[2026].open.count, Y[2026].open.still, Y[2026].open.asked, Y[2026].complete], [300, 1, 1, 128, false], '2026 (under way): recovered so far and what is open today');
  eq(buildDisputes([], null, { today: '2026-12-01' }).by_year, {}, 'no disputes: no years');
}

console.log(`disputes: ${n} checks passed`);
