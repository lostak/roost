'use strict';
// Applications (apps.js, in the summary as DATA.apps): the applications the agent logs, each matched to its first
// commission on the statements, what's waiting, not paid when due or paid short, and expected against paid by month
// and carrier. The same test in Roost and HiStak. Synthetic names, carriers and amounts only; every figure worked by
// hand. Run: node test/apps.test.js
const assert = require('assert');
const A = require('../apps.js');
const { buildApps, applyAction, sanitizeState, isEmptyState, clientId, policyKey, sameName, sameCarrier, defaultEffective, dueDate, typicalAdvances } = A;
const { clientId: reviewId } = require('../reviews.js');
const { clientId: touchId } = require('../touch.js');
const { policyKey: disputeKey } = require('../disputes.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

// ---- days, names and carriers ----
eq([['ma', '2026-10-15'], ['ma', '2026-12-07'], ['pdp', '2026-11-30'], ['ma', '2026-10-14'], ['ma', '2026-12-08'], ['ms', '2026-11-10'], ['ma', '2027-02-10'], ['dv', '2026-12-31'], ['ms', 'nope']]
  .map(([f, w]) => defaultEffective(f, w)),
  ['2027-01-01', '2027-01-01', '2027-01-01', '2026-11-01', '2027-01-01', '2026-12-01', '2027-03-01', '2027-01-01', null],
  'takes effect: Medicare Advantage and Part D written in AEP on Jan 1; anything else on the first of the next month');
eq([dueDate('2026-11-20', '2027-01-01'), dueDate('2026-11-20', '2026-12-01'), dueDate('2026-11-20', '2026-11-01'), dueDate('2026-02-01', '2026-02-01')],
  ['2027-02-15', '2027-01-15', '2026-12-20', '2026-03-18'], 'due 45 days after it takes effect, never sooner than 30 days after it was written');
eq([sameName('Alice Sample', 'SAMPLE, ALICE M'), sameName('alice m. sample', 'SAMPLE, ALICE'), sameName('José Núñez', 'NUNEZ, JOSE'), sameName('Alice Sample', 'SAMPLE, ALICIA'),
  sameName('Sample', 'SAMPLE, ALICE'), sameName('Mary Ann Lee', 'LEE, ANN'), sameName('', 'X')],
  [true, true, true, false, false, true, false], 'a new client by the words of the name: any order, accents and initials left out, a middle name on one side only');
eq([sameCarrier('Humana', 'HUMANA INC.'), sameCarrier('WellCare Health Plans', 'Wellcare'), sameCarrier('Aetna', 'CVS Health'), sameCarrier('UHC', 'UHC Medicare'), sameCarrier('Ace', 'Acme'), sameCarrier('', 'x')],
  [true, true, false, false, false, false], 'a carrier: the same once case and punctuation are dropped, or one name starts the other (four letters at least)');
eq(clientId('SAMPLE,  alice '), reviewId('SAMPLE, ALICE'), 'a client’s id is the same as on Annual reviews');
eq(clientId('SAMPLE, ALICE'), touchId('SAMPLE, ALICE'), '... and on Keep in touch');
eq(policyKey('h-123 456'), disputeKey('H123456'), 'a policy’s key is the same as on Disputes');

// ---- saving ----
const T0 = '2026-12-18';
{
  const X = clientId('SAMPLE, ALICE');
  let r = applyAction(null, { action: 'add', c: X, car: 'Humana', f: 'ma', w: '2026-11-02', x: '412.5', note: '  Gold  Plus <b>HMO</b> ' }, T0);
  eq([r.id, r.state], ['a1', { n: 2, a: { a1: { c: X, car: 'Humana', f: 'ma', w: '2026-11-02', x: 412.5, note: 'Gold Plus b HMO /b' } } }],
    'an application: the client by a coded id, the carrier, the line, the day written, the amount expected and a note (no markup)');
  r = applyAction(r.state, { action: 'add', client: 'baker, bob', car: 'Aetna', f: 'ms', w: '2026-11-03', e: '2026-12-01' }, T0);
  eq(r.state.a.a2, { c: clientId('BAKER, BOB'), car: 'Aetna', f: 'ms', w: '2026-11-03' }, 'a name on the statements is saved as its id; a day it takes effect that is the usual one isn’t kept');
  r = applyAction(r.state, { action: 'add', nm: 'Carla  Cruz', car: 'Mutual of Omaha', f: 'ms', w: '2026-11-04', e: '2027-01-01' }, T0);
  eq([r.id, r.state.a.a3], ['a3', { nm: 'Carla Cruz', car: 'Mutual of Omaha', f: 'ms', w: '2026-11-04', e: '2027-01-01' }], 'a new client is kept by the name typed; a day it takes effect that isn’t the usual one is kept');
  ok(!/SAMPLE|ALICE|BAKER|BOB/i.test(JSON.stringify(r.state)), 'no book client’s name in what’s saved');
  let st = r.state;
  throws(() => applyAction(st, { action: 'add', c: X, car: 'Humana', f: 'ma', w: '2026-12-19' }, T0), /can’t be in the future/, 'written tomorrow is refused');
  throws(() => applyAction(st, { action: 'add', c: X, car: 'Humana', f: 'auto', w: '2026-12-01' }, T0), /line of business/, 'a line that isn’t one is refused');
  throws(() => applyAction(st, { action: 'add', c: X, car: '  ', f: 'ma', w: '2026-12-01' }, T0), /which carrier/, 'a carrier is needed');
  throws(() => applyAction(st, { action: 'add', nm: '123', car: 'Humana', f: 'ma', w: '2026-12-01' }, T0), /who is the application for/, 'a name needs a letter');
  throws(() => applyAction(st, { action: 'add', c: 'SAMPLE', car: 'Humana', f: 'ma', w: '2026-12-01' }, T0), /invalid client id/, 'a bad id is refused');
  throws(() => applyAction(st, { action: 'add', c: X, car: 'Humana', f: 'ma', w: '2026-12-01', x: -5 }, T0), /up to \$100,000/, 'a negative amount is refused');
  throws(() => applyAction(st, { action: 'add', c: X, car: 'Humana', f: 'ma', w: '2026-12-01', e: '2028-06-01' }, T0), /within a year/, 'taking effect two years on is refused');
  throws(() => applyAction(st, { action: 'add', c: X, car: 'Humana', f: 'ma', w: '2026-02-30' }, T0), /must be a date/, 'Feb 30 is refused');
  // marks, each undone
  st = applyAction(st, { action: 'out', id: 'a2', why: 'declined' }, T0).state;
  eq(st.a.a2.out, 'declined', 'not going ahead: declined by the carrier');
  throws(() => applyAction(st, { action: 'out', id: 'a2', why: 'bored' }, T0), /why isn’t it going ahead/, 'an unknown reason is refused');
  st = applyAction(st, { action: 'out', id: 'a2', why: '' }, T0).state;
  ok(!st.a.a2.out, 'back on the list');
  st = applyAction(st, { action: 'ok', id: 'a1', v: true }, T0).state;
  eq(st.a.a1.ok, 1, 'paid in full: a short payment accepted');
  const edited = applyAction(st, { action: 'edit', id: 'a1', c: X, car: 'Humana', f: 'ma', w: '2026-11-02', x: 300 }, T0).state;
  eq(edited.a.a1, { c: X, car: 'Humana', f: 'ma', w: '2026-11-02', x: 300 }, 'an edit replaces the figures and drops "paid in full" (and the note left empty)');
  st = applyAction(st, { action: 'link', id: 'a3', lk: policyKey('P-9') }, T0).state;
  eq(st.a.a3.lk, policyKey('P-9'), 'linked by hand to a policy, by its key');
  throws(() => applyAction(st, { action: 'link', id: 'a3', lk: 'P-9' }, T0), /pick the policy/, 'a policy number is refused (the page sends the key)');
  const before = st.a.a1;
  st = applyAction(st, { action: 'remove', id: 'a1' }, T0).state;
  ok(!st.a.a1 && st.n === 4, 'removed; the next number stays where it was');
  st = applyAction(st, { action: 'restore', id: 'a1', rec: before }, T0).state;
  eq(st.a.a1, before, 'Undo puts it back as it was');
  eq(applyAction(st, { action: 'add', nm: 'Dee Dee', car: 'Aetna', f: 'dv', w: '2026-12-01' }, T0).id, 'a4', 'a new one after an Undo gets a new number');
  throws(() => applyAction(st, { action: 'ok', id: 'a9' }, T0), /gone/, 'a change to one that’s gone is refused');
  throws(() => applyAction(st, { action: 'edit', id: 'x1' }, T0), /invalid application/, 'a bad id is refused');
  throws(() => applyAction(st, { action: 'zap', id: 'a1' }, T0), /unknown action/, 'an unknown action is refused');
  // tidying what was saved
  const junk = { n: 'x', a: { a7: { c: X, car: 'Humana', f: 'ma', w: '2026-11-02', x: 1e9, e: '1990-01-01', ok: 'yes', lk: 'nope', out: 'gone' }, b1: { nm: 'X Y', car: 'A', f: 'ma', w: '2026-01-01' },
    a8: { nm: '   ', car: 'Humana', f: 'ma', w: '2026-11-02' }, a9: { c: X, car: 'Humana', f: 'ma', w: '2026-13-01' }, ['__proto__']: { polluted: 1 } } };
  eq(sanitizeState(junk), { n: 8, a: { a7: { c: X, car: 'Humana', f: 'ma', w: '2026-11-02' } } }, 'junk is dropped field by field; the next number is past the highest id');
  ok(isEmptyState(sanitizeState(null)) && isEmptyState(applyAction(applyAction(null, { action: 'add', nm: 'A B', car: 'C', f: 'ma', w: '2026-01-02' }, T0).state, { action: 'remove', id: 'a1' }, T0).state), 'nothing logged: empty');
}

// ---- matching to the statements, by hand ----
// A book: Humana Medicare Advantage advances 300, 320 and 340 in the last two years (median 320) and an old one of 100
// (three years back, left out); Aetna Med Supp 200 and 260 (median 230); a Part D line with 2 policies only.
const pol = (client, policy, carrier, family, first, adv, more) => Object.assign({ client, policy, carrier, family, product: family + ' plan', firstAdvance: first, advances: adv,
  residual: 0, chargebacks: 0, hasChargeback: false, status: 'No Residual', firstResidual: null }, more || {});
const POLS = [
  pol('OLDER, OTTO', 'H-0', 'Humana', 'Medicare Advantage', '2023-11-01', 100),
  pol('BASE, BEA', 'H-1', 'Humana', 'Medicare Advantage', '2025-11-05', 300),
  pol('BASE, BEN', 'H-2', 'Humana', 'Medicare Advantage', '2026-01-10', 340),
  pol('SAMPLE, ALICE', 'H-3', 'Humana', 'Medicare Advantage', '2026-11-20', 320),         // app 1: paid
  pol('YOUNG, YVES', 'H-4', 'Humana Inc.', 'Medicare Advantage', '2026-11-25', 350),      // app 2: expected 400 typed, short 50
  pol('ZED, ZOE', 'H-5', 'Humana', 'Medicare Advantage', '2025-02-01', 300, { status: 'No' }),  // Zoe's earlier MA (a like-plan change)
  pol('ZED, ZOE', 'H-6', 'Humana', 'Medicare Advantage', '2026-11-26', 150),              // app 3: short of the usual 320 (under 192)
  pol('TWO, TINA', 'A-1', 'Aetna', 'Med Supp', '2026-11-10', 200),                        // app 4 (the older app)
  pol('TWO, TINA', 'A-2', 'Aetna', 'Med Supp', '2026-11-24', 260),                        // app 5 (the newer)
  pol('EARLY, ED', 'A-3', 'Aetna', 'Med Supp', '2026-10-01', 230),                        // app 6: paid a month before it was written: not this one
  pol('SAMPLE, CARLA J', 'M-1', 'Mutual of Omaha', 'Med Supp', '2026-12-02', 0, { firstAdvance: null, firstResidual: '2026-12-02', residual: 41.5 }),   // app 7: new client, paid monthly
  pol('GREEN, GUS', 'A-4', 'Aetna', 'Med Supp', '2026-11-30', 240),                       // app 8: typed as "CVS Health": offered, then linked
  pol('BACK, BO', 'W-1', 'Wellcare', 'Part D (PDP)', '2026-11-12', 35, { hasChargeback: true, chargebacks: -35 }),   // app 9: charged back
  pol('BACK, BO', 'W-0', 'Wellcare', 'Part D (PDP)', '2025-11-12', 36),
];
const AS_OF = '2026-12-10', TODAY = '2026-12-18';
{
  // the usual advance: Humana and "Humana Inc." are one carrier (spelt as the statements spell it most); 2023's 100 is
  // more than two years before the newest statement
  const D0 = buildApps(null, POLS, { today: TODAY, asOf: AS_OF });
  eq(D0.carriers, ['Humana', 'Aetna', 'Wellcare', 'Humana Inc.', 'Mutual of Omaha'], 'the book’s carriers, most policies first');
  eq(D0.typical.carrier.Humana.ma, { n: 6, amount: 310 }, 'Humana Medicare Advantage: 150, 300, 300, 320, 340, 350 (Humana Inc. too; not 2023’s 100): the median, 310');
  eq(D0.typical.carrier.Aetna.ms, { n: 4, amount: 235 }, 'Aetna Med Supp: 200, 230, 240, 260: 235');
  eq(D0.typical.carrier.Wellcare.pdp, { n: 2, amount: 35.5 }, 'Wellcare Part D: 35 and 36 (two is enough for a carrier): 35.5');
  eq([D0.typical.line.ms, D0.typical.line.pdp], [{ n: 4, amount: 235 }, undefined], 'across carriers a line needs three: Med Supp 235 (a policy paid monthly has no advance); Part D has two');
  ok(isEmptyState(null) && D0.items.length === 0 && D0.home === null && D0.months.length === 0, 'nothing logged: no rows, no Home card');
  eq(D0.clients.find(c => c.client === 'SAMPLE, CARLA J'), { id: clientId('SAMPLE, CARLA J'), client: 'SAMPLE, CARLA J', name: 'Carla J Sample' }, 'the client picker: the name as it reads, and the coded id');

  let st = null, ids = {};
  const add = (k, o) => { const r = applyAction(st, Object.assign({ action: 'add' }, o), TODAY); st = r.state; ids[k] = r.id; };
  add('alice', { client: 'SAMPLE, ALICE', car: 'Humana', f: 'ma', w: '2026-11-02' });
  add('yves', { client: 'YOUNG, YVES', car: 'humana', f: 'ma', w: '2026-11-03', x: 400 });
  add('zoe', { client: 'ZED, ZOE', car: 'Humana', f: 'ma', w: '2026-11-04' });
  add('tina1', { client: 'TWO, TINA', car: 'Aetna', f: 'ms', w: '2026-11-01' });
  add('tina2', { client: 'TWO, TINA', car: 'Aetna', f: 'ms', w: '2026-11-05' });
  add('ed', { client: 'EARLY, ED', car: 'Aetna', f: 'ms', w: '2026-10-20', e: '2026-10-15' });
  add('carla', { nm: 'Carla Sample', car: 'Mutual of Omaha', f: 'ms', w: '2026-11-20' });
  add('gus', { client: 'GREEN, GUS', car: 'CVS Health', f: 'ms', w: '2026-11-20' });
  add('bo', { client: 'BACK, BO', car: 'Wellcare', f: 'pdp', w: '2026-11-10' });
  add('ola', { nm: 'Ola Out', car: 'Humana', f: 'ma', w: '2026-11-06' });
  add('ned', { nm: 'Ned None', car: 'Humana', f: 'ma', w: '2026-09-01', e: '2026-10-26' });
  add('nia', { nm: 'Nia None', car: 'Humana', f: 'ma', w: '2026-09-01', e: '2026-10-27' });
  st = applyAction(st, { action: 'out', id: ids.ola, why: 'withdrawn' }, TODAY).state;
  let D = buildApps(st, POLS, { today: TODAY, asOf: AS_OF });
  const at = k => D.items.find(i => i.id === ids[k]);
  const pick = (i, keys) => Object.fromEntries(keys.map(k => [k, i[k]]));
  const K = ['status', 'carrier', 'effective', 'due', 'expected', 'expected_from', 'paid', 'paid_on', 'gap'];
  eq(pick(at('alice'), K), { status: 'paid', carrier: 'Humana', effective: '2027-01-01', due: '2027-02-15', expected: 310, expected_from: 'carrier', paid: 320, paid_on: '2026-11-20', gap: 0 },
    'Alice: Humana Medicare Advantage written in AEP takes effect Jan 1; the advance of 320 on Nov 20 pays it (the usual is 310)');
  eq(pick(at('yves'), K), { status: 'short', carrier: 'Humana', effective: '2027-01-01', due: '2027-02-15', expected: 400, expected_from: 'you', paid: 350, paid_on: '2026-11-25', gap: 50 },
    'Yves: "Humana Inc." on the statement is Humana; 350 is under 90% of the 400 you typed: 50 short');
  eq(pick(at('zoe'), K).gap, 160, 'Zoe: 150 is under 60% of the usual 310: 160 short');
  ok(at('zoe').status === 'short' && at('zoe').before === true && at('yves').before === false, '... and she had Medicare Advantage before (a like-plan change can pay the renewal rate); Yves didn’t');
  eq([at('tina1').policy_key, at('tina2').policy_key, at('tina1').paid, at('tina2').paid], [policyKey('A-1'), policyKey('A-2'), 200, 260],
    'two applications for one client, carrier and line: the older application gets the earlier policy, the newer the later one');
  eq(pick(at('ed'), K), { status: 'late', carrier: 'Aetna', effective: '2026-10-15', due: '2026-11-29', expected: 235, expected_from: 'carrier', paid: 0, paid_on: null, gap: 235 },
    'Ed: Aetna’s advance of Oct 1 came before he was written (Oct 20, less 14 days): not his; due Nov 29, nothing by the Dec 10 statement: 235 not paid');
  eq([at('ed').days_late, at('ed').maybe], [11, []], '... 11 days late, and no new policy of his to offer');
  eq(pick(at('carla'), ['status', 'cid', 'client', 'name', 'in_book', 'new_client', 'paid', 'expected', 'expected_from']),
    { status: 'paid', cid: clientId('SAMPLE, CARLA J'), client: 'SAMPLE, CARLA J', name: 'Carla J Sample', in_book: true, new_client: true, paid: 41.5, expected: 235, expected_from: 'line' },
    'Carla, a new client: matched by name (her middle initial left out) to the Mutual of Omaha policy paid monthly: its first payment, never short');
  eq(pick(at('gus'), ['status', 'due', 'in_days', 'carrier']), { status: 'waiting', due: '2027-01-15', in_days: 28, carrier: 'CVS Health' }, 'Gus, typed as CVS Health: no match, waiting (due Jan 15, in 28 days)');
  eq(at('gus').maybe, [{ key: policyKey('A-4'), carrier: 'Aetna', line: 'Med Supp', product: 'Med Supp plan', start: '2026-11-30', paid: 240 }], '... his Aetna Med Supp from Nov 30 is offered to link');
  eq(pick(at('bo'), ['status', 'paid', 'chargeback', 'expected']), { status: 'cb', paid: 35, chargeback: -35, expected: 35.5 }, 'Bo: paid, then charged back');
  eq([at('ola').status, at('ola').out_label], ['out', 'Withdrawn by the client'], 'Ola: not going ahead');
  eq([at('ned').status, at('ned').due, at('ned').days_late, at('nia').status, at('nia').due], ['late', '2026-12-10', 0, 'waiting', '2026-12-11'],
    'due on the day of the newest statement: late; due the day after: still waiting');
  eq(buildApps(st, POLS, { today: TODAY }).items.filter(i => i.status === 'late').length, 0, 'with no statements, nothing is late');
  // month by month (the month it takes effect), carrier by carrier
  const M = D.months.map(m => [m.month, m.future, m.carriers.map(c => [c.carrier, c.apps, c.paid_n, c.waiting, c.late, c.short, c.cb, c.expected, c.paid, c.gap]), m.totals]);
  eq(M, [
    ['2027-01', true, [['Humana', 3, 3, 0, 0, 2, 0, 1020, 820, 210], ['Wellcare', 1, 1, 0, 0, 0, 1, 35.5, 35, 0]],
      { apps: 4, paid_n: 4, waiting: 0, late: 0, short: 2, cb: 1, none: 0, unknown: 0, expected: 1055.5, paid: 855, gap: 210 }],
    ['2026-12', false, [['Aetna', 2, 2, 0, 0, 0, 0, 470, 460, 0], ['CVS Health', 1, 0, 1, 0, 0, 0, 235, 0, 0], ['Mutual of Omaha', 1, 1, 0, 0, 0, 0, 235, 41.5, 0]],
      { apps: 4, paid_n: 3, waiting: 1, late: 0, short: 0, cb: 0, none: 0, unknown: 0, expected: 940, paid: 501.5, gap: 0 }],
    ['2026-10', false, [['Humana', 2, 0, 1, 1, 0, 0, 620, 0, 310], ['Aetna', 1, 0, 0, 1, 0, 0, 235, 0, 235]],
      { apps: 3, paid_n: 0, waiting: 1, late: 2, short: 0, cb: 0, none: 0, unknown: 0, expected: 855, paid: 0, gap: 545 }],
  ], 'expected against paid by month and carrier (Ola, withdrawn, left out): what to ask each carrier about');
  eq(pick(D.totals, ['apps', 'live', 'paid', 'paid_full', 'short', 'cb', 'waiting', 'late', 'out', 'chase', 'expected', 'paid_amt', 'gap', 'late_amt', 'short_amt', 'next_due']),
    { apps: 12, live: 11, paid: 7, paid_full: 4, short: 2, cb: 1, waiting: 2, late: 2, out: 1, chase: 4, expected: 2850.5, paid_amt: 1356.5, gap: 755, late_amt: 545, short_amt: 210, next_due: '2026-12-11' },
    'the totals');
  eq(D.home && [D.home.title, D.home.rows.map(r => [r.name, r.status, r.gap]), D.home.more, D.home.gap],
    ['2 applications not paid, 2 paid short', [['Ed Early', 'late', 235], ['Ned None', 'late', 310], ['Zoe Zed', 'short', 160], ['Yves Young', 'short', 50]], 0, 755],
    'Home: the longest overdue first, then the biggest shortfall');
  eq(D.items.map(i => i.id), [ids.gus, ids.carla, ids.bo, ids.ola, ids.tina2, ids.zoe, ids.yves, ids.alice, ids.tina1, ids.ed, ids.nia, ids.ned],
    'newest written first (the same day: the one logged last first)');
  // link by hand, then Paid in full, then the edit that drops it
  st = applyAction(st, { action: 'link', id: ids.gus, lk: policyKey('A-4') }, TODAY).state;
  D = buildApps(st, POLS, { today: TODAY, asOf: AS_OF });
  eq(pick(at('gus'), ['status', 'carrier', 'typed_carrier', 'paid', 'matched_by', 'expected', 'maybe']), { status: 'paid', carrier: 'Aetna', typed_carrier: 'CVS Health', paid: 240, matched_by: 'hand', expected: 235, maybe: [] },
    'Gus linked by hand: paid by Aetna (the carrier on the statement)');
  eq(D.months.find(m => m.month === '2026-12').carriers.map(c => [c.carrier, c.apps, c.paid]), [['Aetna', 3, 700], ['Mutual of Omaha', 1, 41.5]], '... and it counts under Aetna');
  st = applyAction(st, { action: 'ok', id: ids.zoe, v: true }, TODAY).state;
  D = buildApps(st, POLS, { today: TODAY, asOf: AS_OF });
  eq([at('zoe').status, at('zoe').gap, at('zoe').ok, D.totals.short, D.totals.gap], ['paid', 0, true, 1, 595], 'Paid in full: Zoe’s 150 accepted; 160 off the shortfall');
  // a link to a policy that is gone (or charged to another application first) falls back to waiting, and says so
  st = applyAction(st, { action: 'link', id: ids.ned, lk: policyKey('NOPE') }, TODAY).state;
  D = buildApps(st, POLS, { today: TODAY, asOf: AS_OF });
  eq([at('ned').status, at('ned').link_lost], ['late', true], 'a hand link to a policy no longer on the statements: back to not paid, marked');
  // a policy linked by hand to one application isn't matched to another
  st = applyAction(st, { action: 'link', id: ids.nia, lk: policyKey('H-3') }, TODAY).state;
  D = buildApps(st, POLS, { today: TODAY, asOf: AS_OF });
  eq([at('nia').status, at('nia').paid, at('alice').status], ['paid', 320, 'waiting'], 'Alice’s policy linked to Nia by hand: Alice waits again');
}

// ---- a big log: 3,000 applications over 20,000 policies, 600 for new clients ----
{
  const nm = k => { let w = ''; for (let j = 0; j < 4; j++) { w += String.fromCharCode(65 + k % 26); k = Math.floor(k / 26); } return w; };   // a made-up word for a number
  const big = [], car = ['Humana', 'Aetna', 'Wellcare', 'UnitedHealthcare'], fam = ['Medicare Advantage', 'Med Supp', 'Part D (PDP)', 'Medicare Advantage'];
  for (let i = 0; i < 20000; i++) big.push(pol(`${nm(i % 6000)}, ${nm(7000 + i % 997)}`, 'P' + i, car[i % 4], fam[i % 4], `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, 100 + (i % 300)));
  // the saved state of 3,000 (as applyAction leaves it: one add at a time would take a while to set up)
  const a = {};
  for (let i = 0; i < 3000; i++) a['a' + (i + 1)] = i % 5 ? { c: clientId(`${nm(i % 6000)}, ${nm(7000 + i % 997)}`), car: car[i % 4], f: ['ma', 'ms', 'pdp', 'ma'][i % 4], w: '2026-03-01' }
    : { nm: `${nm(7000 + i % 997)} ${nm(i % 6000)}`, car: car[i % 4], f: ['ma', 'ms', 'pdp', 'ma'][i % 4], w: '2026-03-01' };
  const st = sanitizeState({ n: 3001, a });
  eq(Object.keys(st.a).length, 3000, 'all 3,000 kept');
  throws(() => applyAction(st, { action: 'add', nm: 'One More', car: 'Humana', f: 'ma', w: '2026-03-01' }, TODAY), /at most 3000/, '3,000 applications at most');
  const { out: D, ms: took } = require('./fixtures/took.js').took(2000, () => buildApps(st, big, { today: TODAY, asOf: '2026-12-10' }));
  ok(D.items.length === 3000 && D.totals.paid > 2000 && D.items.filter(i => i.new_client && i.status === 'paid').length > 400 && took < 2000, `3,000 applications, 20,000 policies: built in ${took}ms (${D.totals.paid} paid)`);
}
console.log(`apps: ${n} checks passed`);
