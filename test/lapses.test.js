'use strict';
// Lapses (lapses.js, in the summary as DATA.lapses): persistency by the month written, by carrier and by line at 3, 6
// and 12 months; the policies clients really left, with the likely reason and what it cost; the save log and its
// Follow-ups calls. The same test in Roost and HiStak. Synthetic names and dates only. Run: node test/lapses.test.js
const assert = require('assert');
const L = require('../lapses.js');
const { buildLapses, applyAction, sanitizeState, isEmptyState, policyId, likelyReason, annualResidual, addMonths, REASONS, GONE, OUTCOMES, MARKS, MAX_LOG } = L;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

const TODAY = '2026-12-15', AS_OF = '2026-12-10';
// a policy: written on `w`; residual monthly from `from` to `to` at $20 (none when from is null)
const pol = (client, policy, family, carrier, w, from, to, o) => {
  const months = from && to ? (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1 : 0;
  return Object.assign({ client, policy, family, carrier, product: family + ' plan', firstAdvance: w, advances: 300, chargebacks: 0,
    firstResidual: from, lastResidual: to, residualPayments: months, residual: months * 20, status: months ? 'Yes' : 'No Residual', loss_type: null }, o || {});
};
const lapse = (o) => Object.assign({ status: 'No', loss_type: 'lapse' }, o);
const cb = (when, o) => Object.assign({ hasChargeback: true, loss_type: 'chargeback', lastChargeback: when, chargebacks: -300 }, o);
const POLS = [
  pol('ACTIVE, AMY', 'A1', 'Medicare Advantage', 'Carrier A', '2025-01-15', '2025-02-01', '2026-12-01'),
  pol('ACTIVE, ABE', 'A2', 'Medicare Advantage', 'Carrier A', '2026-02-10', '2026-03-01', '2026-12-01'),
  pol('RAPID, RAY', 'R1', 'Medicare Advantage', 'Carrier B', '2026-08-05', null, null, cb('2026-10-20', { status: 'No Residual' })),
  pol('FIRSTYR, FAY', 'F1', 'Med Supp', 'Carrier B', '2026-01-10', '2026-02-01', '2026-05-01', cb('2026-07-15', { status: 'No' })),
  pol('AEP, AL', 'E1', 'Medicare Advantage', 'Carrier A', '2024-12-01', '2025-01-01', '2026-01-01', lapse()),
  pol('OEP, OLA', 'O1', 'Medicare Advantage', 'Carrier C', '2025-01-05', '2025-02-01', '2026-03-01', lapse()),
  pol('NONPAY, NED', 'N1', 'Dental / Vision', 'Carrier C', '2025-06-01', '2025-07-01', '2026-08-01', lapse()),
  pol('MIDYR, MAE', 'M1', 'Part D (PDP)', 'Carrier A', '2025-01-02', '2025-02-01', '2026-07-01', lapse()),
  pol('TOGETHER, TOM', 'T1', 'Medicare Advantage', 'Carrier A', '2024-03-01', '2024-04-01', '2026-09-01', lapse()),
  pol('TOGETHER, TOM', 'T2', 'Life / Final Expense', 'Carrier D', '2024-03-05', '2024-04-01', '2026-10-01', lapse()),
  pol('ANNUITY, ANN', 'Y1', 'Annuity', 'Carrier E', '2023-05-01', '2023-06-01', '2026-06-01', lapse()),
  pol('OLDLAPSE, OLD', 'X1', 'Med Supp', 'Carrier B', '2022-01-01', '2022-02-01', '2024-06-01', lapse()),
  pol('MOVED, MO', 'V1', 'Medicare Advantage', 'Carrier A', '2024-01-01', '2024-02-01', '2026-11-01',
    { status: 'No', loss_type: 'rewrite', moved: { policy: 'V2' }, moved_from: 'lapse', reenrolled: true }),
  pol('REWRITE, RITA', 'W1', 'Annuity', 'Carrier E', '2023-01-01', '2023-02-01', '2026-01-01', { status: 'No', loss_type: 'rewrite' }),
];
const build = (st, extra) => buildLapses(st, POLS, Object.assign({ today: TODAY, asOf: AS_OF }, extra || {}));
const find = (out, policy) => out.lapses.find(x => x.policy === policy);
const idOf = (client, policy) => policyId(client, policy);
const act = (st, o, today) => applyAction(st, o, today || TODAY).state;

// ---- small helpers ----
{
  eq(addMonths('2026-01-31', 1), '2026-02-28', 'the 31st plus a month is the month’s last day');
  eq(addMonths('2026-11-15', 3), '2027-02-15', 'months roll into the next year');
  eq(addMonths('2026-03-01', -3), '2025-12-01', 'and back');
  eq(policyId('active,  amy', 'a-1'), policyId('ACTIVE, AMY', 'A1'), 'a policy id ignores case, spacing and punctuation');
  ok(/^[a-f0-9]{12}$/.test(policyId('ACTIVE, AMY', 'A1')), 'a policy id is 12 hex digits');
  ok(policyId('ACTIVE, AMY', 'A1') !== policyId('ACTIVE, AMY', 'A2'), 'each policy has its own id');
  ok(Math.abs(annualResidual({ residual: 240, residualPayments: 12, firstResidual: '2025-01-01', lastResidual: '2025-12-01' }) - 240) < 2, 'monthly: about a year of residual');
  eq(annualResidual({ residual: 0, residualPayments: 0 }), 0, 'no residual, nothing a year');
  eq(MARKS, [3, 6, 12], 'marks at 3, 6 and 12 months');
  ok(Object.keys(REASONS).length >= 8 && Object.keys(GONE).includes('died') && Object.keys(GONE).includes('agent'), 'reasons and what the agent learned');
}

// ---- likely reasons ----
{
  const out = build();
  eq(find(out, 'R1').reason, 'rapid', 'charged back inside ~90 days with no residual: left inside 90 days');
  eq(find(out, 'F1').reason, 'first_year', 'charged back after paying residual: left in the first year');
  eq(find(out, 'E1').reason, 'aep', 'Medicare Advantage last paid in December: changed plan at AEP');
  eq(find(out, 'O1').reason, 'oep', 'Medicare Advantage last paid in March: changed plan in OEP');
  eq(find(out, 'N1').reason, 'nonpay', 'dental stopped mid-year: stopped paying the premium');
  eq(find(out, 'M1').reason, 'midyear', 'Part D stopped in July: left mid-year');
  eq([find(out, 'T1').reason, find(out, 'T2').reason], ['together', 'together'], 'every policy a client had stopped within two months: everything at once');
  eq(find(out, 'Y1').reason, 'annuity', 'an annuity trail that stopped');
  eq(likelyReason({ loss_type: 'lapse', family: 'Other', lastResidual: '2026-05-01' }, false), 'other', 'anything else: stopped paying');
  eq(likelyReason({ loss_type: 'chargeback', family: 'Part D (PDP)', firstAdvance: '2024-06-18', firstResidual: '2024-07-01', lastResidual: '2025-12-01', residualPayments: 18, lastChargeback: '2026-02-11' }, false), 'aep',
    'charged back past the first year: read like a lapse (Part D, last paid in December: an AEP switch)');
  eq(likelyReason({ loss_type: 'chargeback', family: 'Med Supp', firstAdvance: '2024-01-10', residualPayments: 0, lastChargeback: '2025-08-01' }, false), 'nonpay', '... by the chargeback’s month when it never paid residual');
  ok(Object.values(REASONS).every(r => r.tag && r.tag.length <= 14), 'each reason has a short tag (it fits a pill)');
  eq(find(out, 'R1').reason_tag, 'Inside 90 days', 'the row carries the tag');
  ok(!find(out, 'V1') && !find(out, 'W1'), 'a client who moved to a new plan, or a rewrite, isn’t a lapse');
  ok(!find(out, 'X1'), 'a lapse more than a year old, never logged, isn’t on the list to work');
  ok(!find(out, 'A1') && !find(out, 'A2'), 'policies still paying aren’t lapses');
  eq(out.moved, 1, 'the moves in the last year are counted (not lost)');
  ok(find(out, 'R1').hint.length > 20 && find(out, 'R1').reason_label === REASONS.rapid.label, 'each lapse says what to ask');
}

// ---- what it cost ----
{
  const out = build();
  const r1 = find(out, 'R1'), e1 = find(out, 'E1');
  eq([r1.residual_year, r1.clawed, r1.at_stake], [0, 300, 300], 'a rapid chargeback costs what was clawed back');
  ok(Math.abs(e1.residual_year - 240) < 2 && e1.clawed === 0, 'a lapse costs the residual a year it was paying');
  eq(out.totals.lost, 9, 'nine policies lost in the last year');
  eq(out.totals.residual_year, Math.round(out.lapses.filter(x => x.recent).reduce((s, x) => s + x.residual_year, 0) * 100) / 100, 'the residual a year lost adds up');
  eq(out.totals.clawed, 600, 'two chargebacks of $300');
  const y26 = out.by_year.find(y => y.year === 2026), y24 = out.by_year.find(y => y.year === 2024);
  eq([y26.policies, y24.policies], [9, 1], '2026: nine policies lost; the old lapse counts in 2024');
  eq(y26.total, Math.round((y26.residual_year + y26.clawed) * 100) / 100, 'each year totals residual and clawbacks');
  eq(out.by_year.map(y => y.year), [2026, 2024], 'newest year first, only years with a loss');
  const rs = out.by_reason.map(r => r.key);
  ok(rs.includes('together') && rs.includes('rapid') && !rs.includes('other'), 'the reasons of the last year, counted');
  eq(out.by_reason[0], { key: 'together', label: REASONS.together.label, policies: 2, residual_year: Math.round((find(out, 'T1').residual_year + find(out, 'T2').residual_year) * 100) / 100, clawed: 0 }, 'most first: two policies stopped together');
}

// ---- cohorts ----
{
  const out = build(), C = out.cohorts;
  eq(C.all.written, POLS.length, 'every policy counts in All');
  eq(C.all.lost, 10, 'ten lost in all (the move and the rewrite aren’t)');
  const aug = C.by_month.find(m => m.key === '2026-08');
  eq([aug.written, aug.lost, aug.marks[0].n, aug.marks[0].kept, aug.marks[0].pct], [1, 1, 1, 0, 0], 'Aug 2026: one written, charged back with no residual: 0% at 3 months');
  eq([aug.marks[1].n, aug.marks[1].pct, aug.marks[2].pct], [0, null, null], '... not old enough for 6 or 12 months');
  const jan26 = C.by_month.find(m => m.key === '2026-01');
  eq([jan26.marks[0].kept, jan26.marks[1].kept, jan26.marks[1].n], [1, 0, 1], 'Jan 2026 Med Supp: paid to May (still paying at 3 months), not at 6');
  eq(C.by_month.map(m => m.key), ['2026-08', '2026-02', '2026-01'], 'the months written in the last 18, newest first');
  eq(C.by_month[1].label, 'Feb 2026', 'a month reads as Mon YYYY');
  const carA = C.by_carrier.find(c => c.key === 'Carrier A');
  eq([carA.written, carA.lost], [6, 3], 'Carrier A: six written, three lost (the client who moved isn’t)');
  eq([carA.marks[2].n, carA.marks[2].kept, carA.marks[2].partial], [5, 5, true], '... five a year old, all still paying at 12 months; one too young (partial)');
  const carB = C.by_carrier.find(c => c.key === 'Carrier B');
  eq(carB.marks.map(x => x.pct), [67, 50, 100], 'Carrier B: 67% at 3 months, 50% at 6');
  eq(carB.marks[2].few, true, 'one policy at 12 months is too few to rate');
  eq(C.by_carrier[0].key, 'Carrier A', 'carriers with the most written first');
  eq(C.by_line.find(l => l.key === 'Med Supp').lost, 2, 'by line: Med Supp lost both');
  eq(C.all.marks.map(x => x.n), [14, 13, 11], 'All: how many are old enough at each mark');
  eq([C.weak_carrier, C.weak_line], [null, null], 'no carrier or line below the book (with enough to rate)');
  const many = [];
  for (let i = 0; i < 4; i++) many.push(pol('GOOD, G' + i, 'G' + i, 'Medicare Advantage', 'Carrier A', '2025-01-10', '2025-02-01', '2026-12-01'));
  for (let i = 0; i < 4; i++) many.push(pol('WEAK, W' + i, 'K' + i, 'Med Supp', 'Carrier Z', '2025-01-10', '2025-02-01', i < 2 ? '2025-05-01' : '2026-12-01', i < 2 ? lapse() : {}));
  const W = buildLapses(null, many, { today: TODAY, asOf: AS_OF }).cohorts;
  eq(W.weak_carrier, { key: 'Carrier Z', months: 12, pct: 50, n: 4 }, 'the carrier that holds worst at 12 months, below the book');
  eq(W.weak_line && W.weak_line.key, 'Med Supp', '... and the line');
  eq(buildLapses(null, [], { today: TODAY }).cohorts.all.marks.map(x => x.pct), [null, null, null], 'an empty book: no figures, no errors');
}

// ---- the save log ----
{
  const id = idOf('RAPID, RAY', 'R1');
  let r = applyAction(null, { action: 'log', id, outcome: 'call', on: '2026-12-17', note: 'Daughter <answers>' }, TODAY);
  eq(r.state, { p: { [id]: [{ d: TODAY, o: 'call', on: '2026-12-17', n: 'Daughter answers' }] } }, 'a save call booked, saved tidied');
  eq(applyAction(null, { action: 'log', client: 'rapid,  ray', policy: 'r-1', outcome: 'noanswer' }, TODAY).id, id, 'a policy can be named by client and policy number');
  throws(() => applyAction(null, { action: 'log', id, outcome: 'call' }, TODAY), /day to call/, 'a save call needs its day');
  throws(() => applyAction(null, { action: 'log', id, outcome: 'call', on: '2026-12-01' }, TODAY), /gone by/, 'not a day gone by');
  throws(() => applyAction(null, { action: 'log', id, outcome: 'call', on: '2027-09-01' }, TODAY), /six months/, 'not more than six months away');
  throws(() => applyAction(null, { action: 'log', id, outcome: 'maybe' }, TODAY), /what happened/, 'an unknown outcome is refused');
  throws(() => applyAction(null, { action: 'log', id, outcome: 'gone', reason: 'aliens' }, TODAY), /why they left/, 'an unknown reason is refused');
  throws(() => applyAction(null, { action: 'log', id, outcome: 'saved', date: '2027-01-01' }, TODAY), /future/, 'not logged in the future');
  throws(() => applyAction(null, { action: 'log', id: 'nope', outcome: 'saved' }, TODAY), /pick the policy/, 'a bad id with no client is refused');
  throws(() => applyAction(null, { action: 'wipe', id }, TODAY), /unknown action/, 'unknown actions are refused');
  let st = act(r.state, { action: 'log', id, outcome: 'gone', reason: 'agent', date: '2026-12-14' });
  eq(st.p[id].map(e => e.o), ['gone', 'call'], 'the log is kept in date order');
  st = act(st, { action: 'remove', id, i: 1 });
  eq(st.p[id].map(e => e.o), ['gone'], 'one entry removed');
  throws(() => applyAction(st, { action: 'remove', id, i: 5 }, TODAY), /nothing to remove/, 'removing what isn’t there is refused');
  st = act(st, { action: 'remove', id, i: 0 });
  ok(isEmptyState(st), 'the last entry removed: nothing saved');
  st = act(null, { action: 'restore', id, log: r.state.p[id] });
  eq(st, r.state, 'Undo puts the log back');
  ok(isEmptyState(act(st, { action: 'restore', id, log: [] })), 'restoring an empty log removes it');
  let big = null;
  for (let i = 0; i < MAX_LOG + 3; i++) big = act(big, { action: 'log', id, outcome: 'noanswer' });
  eq(big.p[id].length, MAX_LOG, `at most ${MAX_LOG} entries a policy`);
  eq(sanitizeState({ p: { nothex: [{ d: TODAY, o: 'saved' }], [id]: [{ d: 'x', o: 'saved' }, { d: TODAY, o: 'gone', r: 'bogus' }, { d: TODAY, o: 'call' }] } }),
    { p: { [id]: [{ d: TODAY, o: 'gone' }] } }, 'saved state is tidied: bad ids, dates, reasons and calls without a day dropped');
  eq(sanitizeState('junk'), { p: {} }, 'junk is an empty state');
  eq(Object.keys(OUTCOMES), ['call', 'noanswer', 'letter', 'saved', 'gone'], 'five things to log');
}

// ---- working the list, and Follow-ups ----
{
  const r1 = idOf('RAPID, RAY', 'R1'), t1 = idOf('TOGETHER, TOM', 'T1'), n1 = idOf('NONPAY, NED', 'N1'), x1 = idOf('OLDLAPSE, OLD', 'X1'), e1 = idOf('AEP, AL', 'E1');
  let st = act(null, { action: 'log', id: r1, outcome: 'call', on: TODAY });
  st = act(st, { action: 'log', id: t1, outcome: 'noanswer', date: '2026-12-10' });
  st = act(st, { action: 'log', id: n1, outcome: 'saved', note: 'Paid the premium' });
  st = act(st, { action: 'log', id: e1, outcome: 'call', on: '2026-12-20' });
  st = act(st, { action: 'log', id: x1, outcome: 'gone', reason: 'died', date: '2024-07-01' });
  const out = build(st, { fu: {} });
  const R1 = find(out, 'R1'), T1 = find(out, 'T1'), N1 = find(out, 'N1'), X1 = find(out, 'X1'), E1 = find(out, 'E1');
  eq([R1.status, R1.due_now, R1.next], ['call', true, 'Save call today.'], 'a save call due today');
  eq([T1.status, T1.due_now, T1.on, T1.attempts], ['tried', true, '2026-12-13', 1], 'no answer: try again three days later');
  eq([N1.status, N1.status_label, N1.last.note], ['saved', 'Saved', 'Paid the premium'], 'saved, with the note');
  eq([E1.status, E1.due_now, E1.next], ['call', false, 'Save call Dec 20, 2026.'], 'a call booked ahead');
  ok(X1 && X1.status === 'gone' && X1.last.label === 'Gone: Passed away' && !X1.recent, 'an old lapse that was logged stays on the list, as gone');
  eq(out.lapses.slice(0, 2).map(x => x.policy).sort(), ['R1', 'T1'], 'due now first');
  eq(out.lapses[out.lapses.length - 1].status === 'saved' || out.lapses[out.lapses.length - 1].status === 'gone', true, 'done ones last');
  eq([out.totals.saved, out.totals.lost, out.totals.due_now], [1, 8, 2], 'a saved policy isn’t counted as lost');
  ok(Math.abs(out.totals.saved_residual - N1.residual_year) < 0.01, 'the residual a year saved');
  eq(out.by_year.find(y => y.year === 2026).policies, 8, '... nor in the year’s losses');
  eq(out.by_reason.find(r => r.key === 'nonpay'), undefined, '... nor in the reasons');
  eq(out.logged.sort(), [r1, t1, n1, e1, x1].sort(), 'the logged policies, so Follow-ups drops its own call for them');
  const F = out.followups;
  eq(F.map(f => [f.kind, f.save, f.lid]), [['save', 'retry', t1], ['save', 'call', r1]], 'Follow-ups: the call due and the retry, soonest first');
  ok(F.every(f => /^[a-f0-9]{12}$/.test(f.id) && f.status === 'open' && f.why.length > 20), 'each with an opaque id and why');
  ok(!F.some(f => f.lid === e1), 'a call booked ahead isn’t due yet');
  ok(F[1].why.includes('Left inside 90 days'.toLowerCase()) && F[1].amount === 300, 'the why says the reason; the amount at stake');
  const done = build(st, { fu: { [F[1].id]: { s: 'done', at: TODAY } } }).followups.find(f => f.lid === r1);
  eq(done.status, 'done', 'a save call marked done on Follow-ups');
  const snz = build(st, { fu: { [F[1].id]: { s: 'snooze', until: '2026-12-29', at: TODAY } } }).followups.find(f => f.lid === r1);
  eq([snz.status, snz.until], ['snoozed', '2026-12-29'], '... or snoozed');
  ok(!('log' in R1), 'the raw log isn’t sent to the page');
  ok(!JSON.stringify(st).includes('RAPID') && !JSON.stringify(st).includes('R1'), 'no name or policy number in the saved state');
}

// ---- who may be called (42 CFR 422.2263(b)(7)(ii)(D), 422.2264 and 423.2264 (a)(2)(iv)) ----
{
  const { leftRule, RULES } = L, MA = 'Medicare Advantage', PDP = 'Part D (PDP)';
  eq([[MA, '2026-12-09', '2027-01-01'], [PDP, '2026-10-15', '2027-03-31'], [MA, '2027-02-01', '2027-03-31']].map(a => leftRule(...a)), ['wait', 'wait', 'wait'], 'left at AEP or since: no contact from January 1 to March 31');
  eq([[MA, '2026-12-09', '2027-04-01'], [MA, '2026-10-14', '2027-01-01'], [PDP, '2026-07-01', '2026-12-31'], [MA, '2026-11-20', '2026-12-15']].map(a => leftRule(...a)), ['write', 'write', 'write', 'write'], 'any other time, or left before AEP: a letter, not a call');
  eq(['Med Supp', 'Dental / Vision', 'Hospital / Supplemental', 'Life / Final Expense', 'Annuity', '', undefined].map(f => leftRule(f, '2026-12-09', '2027-01-01')), ['', '', '', '', '', '', ''], 'every other line: call as usual');
  eq(leftRule(MA, '2026-12-09', undefined), '', 'no day, no rule'); ok(Object.values(RULES).every(r => r.tag && r.why && r.next), 'each rule is said in words');

  const left = [...POLS, pol('LATE, LIV', 'L1', MA, 'Carrier A', '2025-01-05', '2025-02-01', '2026-12-02', lapse()), pol('LATE, LIV', 'L2', 'Dental / Vision', 'Carrier C', '2025-01-05', '2025-02-01', '2026-12-02')];
  const on = (today, st) => buildLapses(st || null, left, { today, asOf: '2026-12-16', fu: {} }), id = idOf('LATE, LIV', 'L1');
  const jan = find(on('2027-01-04'), 'L1'), apr = find(on('2027-04-01'), 'L1');
  eq([jan.status, jan.rule, jan.on, jan.due_now, jan.still], ['wait', 'wait', '2027-04-01', false, ['Dental / Vision']], 'in January: waiting for April 1, with what they still have with you');
  ok(jan.hint.startsWith(RULES.wait.why) && jan.hint.includes('You can still call about the Dental / Vision they have with you.') && jan.next === RULES.wait.next, 'and it says so');
  eq([apr.status, apr.rule, apr.next], ['open', 'write', RULES.write.next], 'on April 1: on the list again, for a letter');
  eq([on('2027-01-04').totals.wait, on('2027-04-01').totals.wait], [2, 0], 'counted, with the one charged back on October 20');
  eq(['N1', 'F1', 'Y1'].map(k => find(on('2027-01-04'), k).rule), ['', '', ''], 'a dental plan, a Med Supp and an annuity: a call is fine');
  ok(find(on('2027-01-04'), 'N1').hint === L.REASONS.nonpay.hint, 'with the same words as before');
  // a letter sent waits for them; a call they asked for is a call
  const wrote = on('2027-04-06', act(null, { action: 'log', id, outcome: 'letter', date: '2026-12-20' }, '2026-12-20')), w = find(wrote, 'L1');
  eq([w.status, w.due_now, w.next, wrote.followups.length, wrote.totals.wrote], ['wrote', false, 'Letter sent Dec 20, 2026. The next step is theirs.', 0, 1], 'a letter sent: nothing due');
  const asked = on('2027-01-20', { p: { [id]: [{ d: '2027-01-11', o: 'call', on: '2027-01-20' }] } });
  eq([find(asked, 'L1').status, asked.followups.length], ['call', 1], 'a call they asked for comes up on its day'); ok(/call only if they asked you to\.$/.test(asked.followups[0].why), 'with the reminder');
}

// ---- a carrier that pays no renewals has no persistency (it said 0%, and "your weakest book") ----
{
  const S = require('../aggregate.js').buildSummary(require('../samplebook.js').recs, { convention_level: 'Gold' }), R = S.retention;
  const none = R.by_carrier.concat(R.by_family).filter(g => g.no_residual && !g.residual), paid = R.by_carrier.filter(g => g.residual > 0);
  ok(none.length >= 2 && none.every(g => g.persistency === null), 'annuities: no figure, not 0%');
  ok(paid.length >= 4 && paid.every(g => Math.abs(g.persistency - g.active / (g.active + g.lapsed)) <= 0.005), 'the others: still paying, of those that paid');
  ok(!S.forecast.persistency.weak_carriers.some(w => none.some(g => g.key === w.carrier)), 'and it is never the weakest book on Forecast');
}

console.log(`lapses: ${n} checks passed`);
