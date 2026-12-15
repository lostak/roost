'use strict';
// Ready to sell (ready.js, in the summary as DATA.ready): licenses, AHIP and carrier certifications. The same test in
// Roost and HiStak. Synthetic carriers and dates only. Run: node test/ready.test.js
const assert = require('assert');
const { buildReady, readyHome, applyAction, sanitizeState, isEmptyState, planYear, KINDS, STATES, SOON_DAYS, MAX_ITEMS } = require('../ready.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

// ---- the plan year ----
eq(planYear('2026-06-30'), { year: 2026, ready_by: '2025-10-01', aep_start: '2025-10-15', home_from: '2025-08-01' }, 'before July: this year');
eq(planYear('2026-07-01').year, 2027, 'from July: next year');
eq(planYear('2026-12-15'), { year: 2027, ready_by: '2026-10-01', aep_start: '2026-10-15', home_from: '2026-08-01' }, 'December: next year, ready by Oct 1');

// ---- saving ----
const T = '2026-07-20';
let st = null, r;
r = applyAction(st, { action: 'done', kind: 'ahip', year: 2027, date: '2026-07-14' }, T); st = r.state;
eq([r.id, st.items.r1], ['r1', { kind: 'ahip', year: 2027, done: '2026-07-14' }], 'AHIP done on a date');
r = applyAction(st, { action: 'done', kind: 'ahip', year: 2027 }, T); st = r.state;
eq([r.id, st.items.r1.done, Object.keys(st.items).length], ['r1', T, 1], 'done again: the same entry, today');
r = applyAction(st, { action: 'done', kind: 'cert', carrier: '  Humana ', year: 2027 }, T); st = r.state;
eq(st.items[r.id], { kind: 'cert', carrier: 'Humana', year: 2027, done: T }, 'a carrier certified, the name trimmed');
r = applyAction(st, { action: 'skip', carrier: 'HUMANA', year: 2027 }, T); st = r.state;
eq([r.id, st.items[r.id]], ['r2', { kind: 'skip', carrier: 'HUMANA', year: 2027 }], 'not selling it: the same carrier whatever its case');
r = applyAction(st, { action: 'todo', carrier: 'Humana', year: 2027 }, T); st = r.state;
eq(st.items.r2, { kind: 'cert', carrier: 'Humana', year: 2027 }, 'back on the to-do list');
r = applyAction(st, { action: 'add', kind: 'license', state: 'tx', label: 'Health & Life', expires: '2026-09-01', note: 'CE: 24 hours' }, T); st = r.state;
eq(st.items[r.id], { kind: 'license', state: 'TX', label: 'Health & Life', expires: '2026-09-01', note: 'CE: 24 hours' }, 'a state license');
const lic = r.id;
r = applyAction(st, { action: 'add', kind: 'eo', label: 'Sample Mutual <b>', expires: '2026-07-10' }, T); st = r.state;
eq(st.items[r.id].label, 'Sample Mutual b', 'markup is stripped from what the agent typed');
r = applyAction(st, { action: 'add', kind: 'other', label: 'Annuity training', expires: '2027-03-01' }, T); st = r.state;
r = applyAction(st, { action: 'edit', id: lic, expires: '2028-09-01', note: '' }, T); st = r.state;
eq(st.items[lic], { kind: 'license', state: 'TX', label: 'Health & Life', expires: '2028-09-01' }, 'renewed: a new date, the note cleared');
const before = st.items[r.id];
r = applyAction(st, { action: 'delete', id: 'r5' }, T); st = r.state;
ok(!st.items.r5, 'deleted');
r = applyAction(st, { action: 'restore', id: 'r5', item: { kind: 'other', label: 'Annuity training', expires: '2027-03-01' } }, T); st = r.state;
eq(st.items.r5, { kind: 'other', label: 'Annuity training', expires: '2027-03-01' }, 'Undo puts it back');
ok(before, 'edit returned its id');
throws(() => applyAction(st, { action: 'add', kind: 'license', state: 'ZZ', expires: '2027-01-01' }, T), /pick the state/, 'a state that is not one');
throws(() => applyAction(st, { action: 'add', kind: 'eo', expires: '2027-02-30' }, T), /must be a date/, 'a date that is not one');
throws(() => applyAction(st, { action: 'add', kind: 'other', expires: '2027-01-01' }, T), /say what it is/, 'other needs a name');
throws(() => applyAction(st, { action: 'add', kind: 'ahip', expires: '2027-01-01' }, T), /pick what to add/, 'AHIP is marked done, not added');
throws(() => applyAction(st, { action: 'done', kind: 'cert', year: 2027 }, T), /which carrier/, 'a certification needs a carrier');
throws(() => applyAction(st, { action: 'done', kind: 'ahip', year: 1999 }, T), /plan year/, 'a plan year out of range');
throws(() => applyAction(st, { action: 'done', kind: 'ahip', year: 2027, date: '2026-08-01' }, T), /future/, 'not done in the future');
throws(() => applyAction(st, { action: 'edit', id: 'r99' }, T), /no entry/, 'no such entry');
throws(() => applyAction(st, { action: 'edit', id: '__proto__' }, T), /invalid entry id/, 'ids are checked');
throws(() => applyAction(st, { action: 'nope', id: 'r1' }, T), /unknown action/, 'unknown action');
let full = { n: 1, items: {} };
for (let i = 1; i <= MAX_ITEMS; i++) full.items['r' + i] = { kind: 'other', label: 'x' + i, expires: '2027-01-01' };
throws(() => applyAction(full, { action: 'add', kind: 'other', label: 'one more', expires: '2027-01-01' }, T), /at most/, `at most ${MAX_ITEMS}`);
eq(sanitizeState({ n: 'x', items: { r3: { kind: 'eo', expires: '2027-01-01' }, bad: { kind: 'eo' }, r4: { kind: 'ahip', year: 2027 }, r5: { kind: 'cert', year: 2027 }, r6: { kind: 'zzz' } } }),
  { n: 4, items: { r3: { kind: 'eo', expires: '2027-01-01' } } }, 'saved state is tidied: bad ids, AHIP with no date, a certification with no carrier dropped');
eq([isEmptyState(null), isEmptyState({ items: {} }), isEmptyState(st)], [true, true, false], 'empty state');
ok(Object.keys(STATES).length === 52 && KINDS.eo === 'E&O insurance', 'fifty states, DC and Puerto Rico');

// ---- the page ----
let seq = 0;
const pol = (carrier, family, firstAdvance, status) => ({ policy: 'P' + (++seq), carrier, family, firstAdvance, status: status || 'Yes' });
const pols = [
  pol('Humana', 'Medicare Advantage', '2026-01-10'), pol('Humana', 'Medicare Advantage', '2025-11-02'), pol('humana', 'Part D (PDP)', '2025-12-01'),
  pol('Wellcare', 'Part D (PDP)', '2025-10-20', 'No'),
  pol('Old Plan Co', 'Medicare Advantage', '2022-11-01', 'No'),          // ended long ago: not on the list
  pol('Paying Plan Co', 'Medicare Advantage', '2022-11-01', 'Yes'),      // old but still paying: on the list
  pol('Aetna', 'Med Supp', '2026-02-01'),                               // Med Supp: no yearly certification
];
st = null;
st = applyAction(st, { action: 'done', kind: 'cert', carrier: 'Humana', year: 2027, date: '2026-07-15' }, T).state;
st = applyAction(st, { action: 'done', kind: 'cert', carrier: 'Lastyear Health', year: 2026, date: '2025-07-10' }, T).state;
st = applyAction(st, { action: 'skip', carrier: 'Paying Plan Co', year: 2027 }, T).state;
st = applyAction(st, { action: 'done', kind: 'ahip', year: 2026, date: '2025-07-01' }, T).state;
st = applyAction(st, { action: 'add', kind: 'license', state: 'OK', expires: '2026-09-10' }, T).state;
st = applyAction(st, { action: 'add', kind: 'eo', label: 'Sample Mutual', expires: '2026-07-01' }, T).state;
st = applyAction(st, { action: 'add', kind: 'license', state: 'TX', label: 'Health & Life', expires: '2028-01-31' }, T).state;
let R = buildReady(st, pols, { today: T });
eq([R.plan_year, R.ready_by, R.aep_start, R.days_left], [2027, '2026-10-01', '2026-10-15', 73], 'July 20: certifying for 2027, 73 days to Oct 1');
eq([R.ahip.status, R.ahip.done, R.ahip.last], ['todo', null, { year: 2026, done: '2025-07-01' }], 'AHIP 2027 to do; 2026 done last summer');
eq(R.carriers.map(c => [c.carrier, c.status, c.source]),
  [['Wellcare', 'todo', 'book'], ['Lastyear Health', 'todo', 'last_year'], ['Humana', 'done', 'book'], ['Paying Plan Co', 'skipped', 'book']],
  'to do first (the one with more policies first), then done, then not selling; Med Supp and long-ended carriers left out');
const H = R.carriers.find(c => c.carrier === 'Humana');
eq([H.policies, H.lines, H.done, H.last_written], [3, [{ line: 'Medicare Advantage', n: 2 }, { line: 'Part D (PDP)', n: 1 }], '2026-07-15', '2026-01-10'], "Humana's lines from the book, matched whatever the case");
eq(R.carriers.find(c => c.carrier === 'Lastyear Health').last_year, '2025-07-10', 'when it was certified last year');
eq(R.dated.map(x => [x.name, x.status, x.days]), [['E&O insurance (Sample Mutual)', 'expired', -19], ['Oklahoma license', 'soon', 52], ['Texas license (Health & Life)', 'ok', 560]], 'soonest first: expired, due soon, current');
eq(R.totals, { carriers: 4, certified: 1, skipped: 1, to_do: 3, dated: 3, soon: 1, expired: 1, ready: false, next: { name: 'Oklahoma license', expires: '2026-09-10', days: 52 } }, 'totals');
let HM = R.home;
eq(HM.rows.map(x => [x.tag, x.what]), [['Expired', 'E&O insurance (Sample Mutual)'], ['Renew', 'Oklahoma license']], 'Home in July: the expired cover and the renewal; certifications wait until August');
ok(/Expires Sep 10, 2026, in 52 days/.test(HM.rows[1].text), 'when, in words');

R = buildReady(st, pols, { today: '2026-08-15' });
HM = R.home;
eq(HM.rows.map(x => [x.tag, x.what]), [['Expired', 'E&O insurance (Sample Mutual)'], ['Renew', 'Oklahoma license'], ['To do', 'AHIP for 2027'], ['To do', 'Wellcare 2027 certification']], 'from Aug 1, AHIP and the certifications to do; four rows');
eq([HM.count, HM.more], [5, 1], 'the rest counted');
eq([R.ahip.status, R.carriers[0].status], ['due', 'due'], 'within 60 days of Oct 1: due soon');
ok(/Due by Oct 1, 2026 \(in 47 days\), before AEP opens Oct 15, 2026/.test(HM.rows[2].text), 'by when');

R = buildReady(st, pols, { today: '2026-12-15' });
eq([R.plan_year, R.ahip.status, R.carriers[0].status], [2027, 'late', 'late'], 'December: not done by Oct 1 is past due');
eq([R.home.rows.map(x => x.tag), R.home.count], [['Expired', 'Expired', 'Past due', 'Past due'], 5], 'expired first, then past due on Home');

// done everything: nothing on Home
st = applyAction(st, { action: 'done', kind: 'ahip', year: 2027 }, '2026-12-15').state;
for (const c of ['Lastyear Health', 'Wellcare']) st = applyAction(st, { action: 'done', kind: 'cert', carrier: c, year: 2027 }, '2026-12-15').state;
st = applyAction(st, { action: 'edit', id: 'r6', expires: '2027-07-01' }, '2026-12-15').state;
st = applyAction(st, { action: 'edit', id: 'r5', expires: '2028-09-10' }, '2026-12-15').state;
R = buildReady(st, pols, { today: '2026-12-15' });
eq([R.totals.to_do, R.totals.expired, R.totals.ready, R.home], [0, 0, true, null], 'all done and current: ready, no Home card');
eq(readyHome({ dated: [], carriers: [], ahip: { status: 'done' }, today: '2026-01-01', plan_year: 2026 }), null, 'nothing to do: null');

// nothing saved, no book
R = buildReady(null, [], { today: '2026-03-01' });
eq([R.plan_year, R.ahip.status, R.carriers, R.dated, R.totals.to_do], [2026, 'late', [], [], 1], 'nothing yet: AHIP to do, no carriers');
eq(R.home.rows.map(x => x.what), ['AHIP for 2026'], 'Home asks for the AHIP');
ok(SOON_DAYS === 60, 'due soon is 60 days');

console.log(`ready: ${n} checks passed`);
