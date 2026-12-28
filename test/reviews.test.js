'use strict';
// Annual reviews (reviews.js, in the summary as DATA.reviews): every Medicare client reviewed once a year before AEP,
// with the outcome logged. The same test in Roost and HiStak. Synthetic names and dates only. Run: node test/reviews.test.js
const assert = require('assert');
const R = require('../reviews.js');
const { buildReviews, applyAction, sanitizeState, isEmptyState, seasonOf, clientId, nextAnniversary, CHECKS, OUTCOMES, MAX_LOG } = R;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

// A small synthetic book: policies as aggregate's lifecycle rows (one residual payment counts as monthly).
const pol = (client, family, o) => Object.assign({ client, family, carrier: 'Carrier A', policy: client.slice(0, 3) + family.slice(0, 2), status: 'Yes',
  firstAdvance: '2023-03-10', firstResidual: '2025-09-15', lastResidual: '2026-08-15', residual: 20, residualPayments: 1, hasChargeback: false, loss_type: null }, o || {});
const POLS = [
  pol('ADAMS, ALICE', 'Medicare Advantage', { residual: 30, residualPayments: 1, firstResidual: '2025-09-15', lastResidual: '2026-08-15' }),
  pol('ADAMS, ALICE', 'Dental / Vision', { carrier: 'Carrier B' }),
  pol('BAKER, BOB', 'Med Supp', { firstAdvance: '2024-01-05', residual: 50, residualPayments: 1, firstResidual: '2025-09-15', lastResidual: '2026-08-15' }),
  pol('CRUZ, CARLA', 'Part D (PDP)', { residual: 5, residualPayments: 1, firstResidual: '2025-09-15', lastResidual: '2026-08-15' }),
  pol('DIAZ, DAN', 'Medicare Advantage', { firstAdvance: '2025-11-01', status: 'No Residual', residual: 0, residualPayments: 0, firstResidual: null, lastResidual: null }),
  pol('EVANS, EVE', 'Life / Final Expense'),                                     // no Medicare plan: not on the list
  pol('FOX, FRED', 'Medicare Advantage', { hasChargeback: true, loss_type: 'chargeback' }),   // gone: not on the list
];
const TODAY = '2026-08-20';
const build = (state, today, extra) => buildReviews(state, POLS, Object.assign({ today: today || TODAY, asOf: today || TODAY,
  clients: [{ client: 'BAKER, BOB', cross_sell: 'Dental / Vision' }] }, extra || {}));
const find = (out, name) => out.clients.find(c => c.client === name);
const log = (state, client, outcome, more, today) => applyAction(state, Object.assign({ action: 'log', client, outcome }, more || {}), today || TODAY).state;

// ---- the season ----
{
  const s = seasonOf('2026-08-20');
  eq([s.plan_year, s.start, s.end, s.phase, s.target.date], [2027, '2026-07-01', '2027-06-30', 'early', '2026-10-14'], 'August: reviews for next year, finish before AEP opens');
  eq(seasonOf('2026-06-30').plan_year, 2026, 'June 30 is still this year’s season');
  eq(seasonOf('2026-07-01').plan_year, 2027, 'July 1 starts next year’s season');
  eq(seasonOf('2026-10-05').phase, 'anoc', 'October before the 15th: ANOCs are out');
  eq([seasonOf('2026-10-15').phase, seasonOf('2026-12-07').phase, seasonOf('2026-12-07').target.date], ['aep', 'aep', '2026-12-07'], 'AEP Oct 15 to Dec 7');
  eq([seasonOf('2026-12-15').phase, seasonOf('2026-12-15').target.date, seasonOf('2026-12-15').plan_year], ['after', '2027-03-31', 2027], 'after AEP: OEP is next');
  eq([seasonOf('2027-02-01').phase, seasonOf('2027-02-01').plan_year], ['oep', 2027], 'February: OEP, still the 2027 season');
  eq([seasonOf('2027-05-01').phase, seasonOf('2027-05-01').target], ['off', null], 'May: off season, no target');
  ok(/Sep 30/.test(seasonOf('2026-08-01').lede) && /Mar 31/.test(seasonOf('2027-01-10').lede), 'each phase says what matters');
}

// ---- who's on the list ----
{
  const out = build();
  eq(out.clients.map(c => c.client).sort(), ['ADAMS, ALICE', 'BAKER, BOB', 'CRUZ, CARLA', 'DIAZ, DAN'], 'every client with a Medicare plan in force; not life only, not charged back');
  const a = find(out, 'ADAMS, ALICE');
  eq([a.kind, a.lines, a.carriers, a.policies, a.status, a.due_now], ['ma', ['Medicare Advantage', 'Dental / Vision'], ['Carrier A', 'Carrier B'], 2, 'todo', false], 'Alice: MA and dental, to do');
  eq(a.residual_year, 600, 'residual a year across her policies in force');
  ok(a.points[0] === 'Their plan changes every January: go over the ANOC', 'MA: the ANOC first');
  eq(a.next, 'Book their review before AEP opens Oct 15.', 'August: book before AEP');
  const b = find(out, 'BAKER, BOB');
  eq(b.kind, 'ms', 'a Supplement only');
  ok(b.points.includes('Supplement renews Jan 5, 2027: the rate usually goes up then'), 'a Supplement’s renewal date, when the rate goes up');
  ok(b.points.includes('Not with you yet: Dental / Vision'), 'the line they don’t have with you');
  ok(!find(build(null, '2026-07-01'), 'BAKER, BOB').points.some(p => /renews/.test(p)), 'more than six months out: not yet');
  ok(find(out, 'CRUZ, CARLA').points[0].startsWith('Part D premiums'), 'Part D only: premiums and formularies');
  const d = find(out, 'DIAZ, DAN');
  ok(d.first_review && d.points.includes('First annual review with you'), 'written last AEP: their first review');
  ok(!find(out, 'ADAMS, ALICE').first_review, 'with you for years: not their first');
  eq(out.clients.map(c => c.client), ['ADAMS, ALICE', 'CRUZ, CARLA', 'DIAZ, DAN', 'BAKER, BOB'], 'to do: Medicare Advantage / Part D first, most residual first; Supplements after');
  eq([out.totals.clients, out.totals.todo, out.totals.done, out.totals.pct, out.totals.first], [4, 4, 0, 0, 1], 'totals');
  eq([out.totals.days_left, out.totals.weeks_left, out.totals.per_week], [55, 8, 1], '55 days to Oct 14: 8 weeks, 1 a week');
  eq(out.months.map(m => m.label), ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], 'the season Jul to Jun');
  eq(out.months.filter(m => m.now).map(m => m.month), ['2026-08'], 'this month marked');
  eq(out.followups, [], 'nothing due yet: no follow-ups');
  eq(buildReviews(null, [], { today: TODAY }).clients, [], 'an empty book: no one');
  eq(buildReviews(null, [], { today: TODAY }).home, null, '... and nothing for Home');
}

// ---- logging what happened ----
{
  const A = 'ADAMS, ALICE', id = clientId(A);
  ok(/^[a-f0-9]{12}$/.test(id) && id === clientId('  adams,   alice '), 'a client is a 12-hex id of the name, case and spacing ignored');
  let st = log(null, A, 'noanswer', { date: '2026-08-17' });
  ok(!JSON.stringify(st).includes('ADAMS'), 'no name in the saved state');
  let a = find(build(st), A);
  eq([a.status, a.attempts, a.retry_on, a.due_now], ['tried', 1, '2026-08-20', true], 'no answer three days ago: try again now');
  eq(a.next, 'No answer once, last Aug 17, 2026. Call again now.', '... in words');
  st = log(st, A, 'callback', { on: '2026-08-25', note: 'After her trip' });
  a = find(build(st), A);
  eq([a.status, a.on, a.due_now, a.next], ['callback', '2026-08-25', false, 'Call back Aug 25, 2026.'], 'call back next week: not due yet');
  a = find(build(st, '2026-08-27'), A);
  eq([a.due_now, a.overdue, a.next], [true, 2, 'Call back was due Aug 25, 2026.'], 'two days past: overdue');
  st = log(st, A, 'booked', { on: '2026-09-02' }, '2026-08-27');
  a = find(build(st, '2026-09-02'), A);
  eq([a.status, a.due_now, a.next], ['booked', true, 'Review booked for today.'], 'booked for today');
  st = log(st, A, 'changed', { change: 'carrier', checks: ['soa', 'anoc', 'doctors', 'drugs'], note: 'Moving for her doctor' }, '2026-09-02');
  const out = build(st, '2026-09-02');
  a = find(out, A);
  eq([a.status, a.last.o, a.last.checks, a.last.ticked, a.last.change, a.last.note], ['reviewed', 'changed', 4, ['soa', 'anoc', 'doctors', 'drugs'], 'carrier', 'Moving for her doctor'], 'reviewed: changing to a new carrier, 4 on the checklist');
  eq(a.next, `Changing plan: a new carrier. Reviewed Sep 2, 2026, 4 of ${CHECKS.length} on the checklist.`, '... in words');
  eq(a.history.length, 4, 'the whole log, newest first');
  eq(a.history[0].o, 'changed', '... newest first');
  eq([out.totals.reviewed, out.totals.done, out.totals.by_outcome.changed, out.totals.checks_avg, out.totals.pct], [1, 1, 1, 4, 25], 'one of four reviewed');
  eq(out.clients[out.clients.length - 1].client, A, 'reviewed: at the end of the list');
  eq(out.months.find(m => m.month === '2026-09').reviews, 1, 'counted in September');
  // a final outcome wins over a later booking in the same season
  a = find(build(log(st, A, 'booked', { on: '2026-09-20' }, '2026-09-03'), '2026-09-03'), A);
  eq(a.status, 'reviewed', 'reviewed stays reviewed');
  // a new season starts over, and remembers the last one
  a = find(build(st, '2027-07-05'), A);
  eq([a.status, a.prev.o], ['todo', 'changed'], 'July: a new season, to do again');
  ok(a.points.includes('Last review Sep 2, 2026: changing plan: a new carrier'), '... with what happened last year');
  // declined
  const d = find(build(log(null, 'CRUZ, CARLA', 'declined')), 'CRUZ, CARLA');
  eq([d.status, d.status_label, d.next], ['declined', 'Not this year', 'Not this year (Aug 20, 2026).'], 'not this year');
  // tried three times: a text or a letter
  let t = null;
  for (const day of ['2026-08-01', '2026-08-05', '2026-08-10']) t = log(t, 'CRUZ, CARLA', 'noanswer', { date: day });
  ok(/No answer 3 times, last Aug 10, 2026\. Try a text or a letter\./.test(find(build(t), 'CRUZ, CARLA').next), 'three tries: something else');
}

// ---- follow-ups ----
{
  const A = 'ADAMS, ALICE';
  let st = log(null, A, 'callback', { on: '2026-08-20', note: 'Mornings' });
  let out = build(st);
  eq(out.followups.length, 1, 'a call back due today is a follow-up');
  const f = out.followups[0];
  eq([f.kind, f.review, f.client, f.date, f.status, f.amount], ['review', 'callback', A, '2026-08-20', 'open', 600], '... a review call, open, with her residual a year');
  ok(/^[a-f0-9]{12}$/.test(f.id) && /Asked you to call back Aug 20, 2026 for their annual review \(Mornings\)\./.test(f.why), '... an opaque id and why');
  out = build(st, null, { fu: { [f.id]: { s: 'done', at: TODAY } } });
  eq([out.followups[0].status, out.followups[0].done_at], ['done', TODAY], 'marked done on Follow-ups');
  out = build(st, null, { fu: { [f.id]: { s: 'snooze', until: '2026-09-01', at: TODAY } } });
  eq([out.followups[0].status, out.followups[0].until], ['snoozed', '2026-09-01'], 'snoozed on Follow-ups');
  const st2 = log(st, A, 'callback', { on: '2026-08-20' });
  eq(build(st2).followups[0].id, f.id, 'the same call back date: the same item');
  const st3 = log(st, A, 'callback', { on: '2026-08-22' });
  eq(build(st3, '2026-08-22').followups[0].id !== f.id, true, 'a new call back date: a new item');
  // a plan change to confirm, from a week after for three months
  st = log(null, A, 'changed', { date: '2026-08-01' });
  eq(build(st, '2026-08-05').followups, [], 'a plan change: not yet');
  out = build(st, '2026-08-10');
  eq([out.followups.length, out.followups[0].review, out.followups[0].due], [1, 'confirm', '2026-08-08'], 'a week on: confirm it went through');
  eq(build(st, '2026-11-15').followups, [], 'three months on: dropped');
  eq(build(log(null, A, 'kept')).followups, [], 'staying on their plan: nothing to follow up');
}

// ---- Home ----
{
  let H = build().home;
  ok(H && H.title === '0 of 4 clients reviewed for 2027', 'August: the season’s count on Home');
  eq(H.pace, '4 clients to go: about 1 a week to finish before AEP opens (Oct 14, 2026).', '... and the pace');
  eq(H.rows.map(r => r.status), ['todo', 'todo', 'todo', 'todo'], '... the first to do');
  eq(H.more, 0, '... no more');
  const st = log(null, 'BAKER, BOB', 'callback', { on: '2026-08-20' });
  H = build(st).home;
  eq([H.due, H.rows[0].client, H.rows[0].tag], [1, 'BAKER, BOB', 'Call back'], 'a call back due leads');
  eq(build(null, '2027-05-01').home, null, 'off season with nothing due: no card');
  ok(build(log(null, 'BAKER, BOB', 'callback', { on: '2027-05-01' }, '2027-04-28'), '2027-05-01').home.due === 1, 'off season, a call back due: shown');
  let all = null;
  for (const c of ['ADAMS, ALICE', 'BAKER, BOB', 'CRUZ, CARLA', 'DIAZ, DAN']) all = log(all, c, 'kept');
  eq(build(all).home, null, 'everyone reviewed: no card');
  eq(build(all).totals.pct, 100, '... 100%');
}

// ---- input checks ----
{
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'maybe' }, TODAY), /pick what happened/, 'unknown outcome');
  throws(() => applyAction(null, { action: 'log', outcome: 'kept' }, TODAY), /pick the client/, 'no client');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'callback' }, TODAY), /day to call back/, 'call back needs a day');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'booked', on: '2026-08-01' }, TODAY), /gone by/, 'a booking in the past');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'booked', on: '2027-12-01' }, TODAY), /more than a year/, 'a booking too far out');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'kept', date: '2026-09-01' }, TODAY), /future/, 'a review in the future');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'kept', date: '2026-02-30' }, TODAY), /must be a date/, 'not a date');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'kept', checks: ['soa', 'nope'] }, TODAY), /unknown checklist/, 'unknown checklist item');
  throws(() => applyAction(null, { action: 'log', client: 'X', outcome: 'changed', change: 'nope' }, TODAY), /pick the change/, 'unknown change');
  throws(() => applyAction(null, { action: 'wipe', id: clientId('X') }, TODAY), /unknown action/, 'unknown action');
  throws(() => applyAction(null, { action: 'remove', id: 'nothex' }, TODAY), /invalid client id/, 'a bad id');
  throws(() => applyAction(null, { action: 'remove', id: clientId('X'), i: 0 }, TODAY), /nothing to remove/, 'nothing to remove');
  const r = applyAction(null, { action: 'log', client: 'X', outcome: 'kept', checks: ['soa'], change: 'carrier', note: '<b>hi</b>\n there' + 'x'.repeat(300) }, TODAY);
  eq([r.entry.k, r.entry.ch, r.entry.n.length, /[<>\n]/.test(r.entry.n)], [1, undefined, 200, false], 'kept: checks kept, no change, note cleaned and capped');
  const nb = applyAction(null, { action: 'log', client: 'X', outcome: 'noanswer', checks: ['soa'] }, TODAY).entry;
  eq(nb.k, undefined, 'no answer: no checklist');
  // remove and restore (Undo)
  const id = clientId('X');
  let st = log(log(null, 'X', 'noanswer', { date: '2026-08-01' }), 'X', 'kept');
  const before = st.c[id];
  st = applyAction(st, { action: 'remove', id, i: 1 }, TODAY).state;
  eq(st.c[id].map(e => e.o), ['noanswer'], 'remove one entry');
  st = applyAction(st, { action: 'restore', id, log: before }, TODAY).state;
  eq(st.c[id].map(e => e.o), ['noanswer', 'kept'], 'restore puts it back');
  st = applyAction(st, { action: 'restore', id, log: [] }, TODAY).state;
  ok(isEmptyState(st), 'restore to nothing: removed');
  // the log per client is capped
  let big = null;
  for (let i = 0; i < MAX_LOG + 5; i++) big = log(big, 'X', 'noanswer', { date: `2026-08-${String(i % 19 + 1).padStart(2, '0')}` });
  eq(big.c[id].length, MAX_LOG, 'at most MAX_LOG entries a client');
}

// ---- saved state tidied ----
{
  const id = clientId('X');
  const dirty = { c: { [id]: [{ d: '2026-08-01', o: 'kept', k: 3, n: ' ok ', extra: 1 }, { d: 'nope', o: 'kept' }, { d: '2026-08-02', o: 'booked' },
    { d: '2026-07-01', o: 'callback', on: '2026-07-05' }, { d: '2026-08-03', o: 'kept', k: 99999 }], bad: [{ d: '2026-08-01', o: 'kept' }],
    ['__proto__']: [{ d: '2026-08-01', o: 'kept' }] }, other: 1 };
  const s = sanitizeState(dirty);
  eq(Object.keys(s), ['c'], 'only the log');
  eq(Object.keys(s.c), [id], 'only 12-hex ids');
  eq(s.c[id], [{ d: '2026-07-01', o: 'callback', on: '2026-07-05' }, { d: '2026-08-01', o: 'kept', k: 3, n: 'ok' }, { d: '2026-08-03', o: 'kept' }],
    'bad dates, a booking with no day and out-of-range checks dropped; sorted by date');
  eq(sanitizeState('x'), { c: {} }, 'junk: empty');
  ok(isEmptyState(null) && isEmptyState({ c: {} }) && !isEmptyState(s), 'isEmptyState');
}

// ---- dates ----
{
  eq(nextAnniversary('2024-03-05', '2026-08-20'), '2027-03-05', 'next anniversary');
  eq(nextAnniversary('2024-08-20', '2026-08-20'), '2026-08-20', 'an anniversary today');
  eq(nextAnniversary('2024-02-29', '2026-01-10'), '2026-02-28', 'Feb 29: Feb 28 in other years');
  eq(nextAnniversary('2026-08-01', '2026-07-10'), '2027-08-01', 'written this year: the first anniversary is next year');
  eq(Object.keys(OUTCOMES).length, 7, 'seven outcomes');
  eq(CHECKS.length, 9, 'nine checklist items');
}

console.log(`reviews: ${n} checks passed`);
