'use strict';
// Plan changes (switches.js, in the summary as DATA.switches) and Follow-ups x Carrier Check (fucheck.js).
// The same test in Roost and HiStak. Synthetic policies only. Run: node test/switches.test.js
const assert = require('assert');
const { buildSwitches, perYear, policiesFrom, applyMoves, movedList, moveNote } = require('../switches.js');
const { linkCarrierCheck, checkNote, checkText, indexCarrierCheck } = require('../fucheck.js');
const { buildSummary } = require('../aggregate.js');
const { buildCbWatch } = require('../cbwatch.js');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };

// A statement every Wednesday from Jan 1, 2025 to Nov 18, 2026.
const DAY = 864e5, START = Date.parse('2025-01-01T00:00:00Z');
const DATES = []; for (let t = START; t <= Date.parse('2026-11-18T00:00:00Z'); t += 7 * DAY) DATES.push(new Date(t).toISOString().slice(0, 10));
const LAST = DATES[DATES.length - 1];
const fam = p => /ADVANTAGE/.test(p) ? 'Medicare Advantage' : /SUPP/.test(p) ? 'Med Supp' : /PDP/.test(p) ? 'Part D (PDP)' : /ANNUITY/.test(p) ? 'Annuity' : 'Other';
const PROD = { huma: ['Humana', 'HUMANA MEDICARE ADVANTAGE PPO'], uhc: ['UnitedHealthcare', 'AARP MEDICARE ADVANTAGE'],
  aet: ['Aetna', 'AETNA MED SUPP PLAN G'], well: ['Wellcare', 'WELLCARE PDP VALUE'], well2: ['Wellcare', 'WELLCARE PDP PLUS'] };

// One policy: an advance on `adv` (if any), residual every fourth statement from `from` to `to`, a chargeback on `cb`.
function book(pols) {
  const recs = DATES.map(date => ({ file: date + '.pdf', date, year: +date.slice(0, 4), pending: false, items: [] }));
  const at = d => recs.find(r => r.date >= d);
  for (const p of pols) {
    const [carrier, product] = PROD[p.prod];
    const base = { policy: p.policy, client: p.client, carrier, product, premium: 0, comm_pct: 0, agents: [] };
    if (p.adv) at(p.adv).items.push({ ...base, section: 'advances', payable: p.advAmt || 300 });
    if (p.from) { let i = DATES.findIndex(d => d >= p.from); for (; i < DATES.length && DATES[i] <= (p.to || LAST); i += 4) recs[i].items.push({ ...base, section: 'commission', payable: p.res || 25 }); }
    if (p.cb) at(p.cb).items.push({ ...base, section: 'chargebacks', payable: -(p.cbAmt || 120) });
  }
  return recs;
}
const run = (pols, o) => buildSwitches(book(pols), LAST, Object.assign({ family: fam }, o));

// ---- an AEP move from one Medicare Advantage plan to another ----
{
  const W = run([
    { policy: 'OLD1', client: 'TEST, ANNA', prod: 'uhc', adv: '2025-01-08', advAmt: 340, from: '2025-02-05', to: '2025-12-31', res: 28 },
    { policy: 'NEW1', client: 'TEST, ANNA', prod: 'huma', adv: '2025-11-05', advAmt: 330, from: '2026-01-07', res: 30 },
  ]);
  eq(W.items.length, 1, 'a Medicare Advantage plan that stopped and a new one that started at AEP is one change');
  const it = W.items[0];
  eq([it.client, it.line, it.from.policy, it.to.policy, it.from.carrier, it.to.carrier, it.carrier_changed], ['TEST, ANNA', 'Medicare Advantage', 'OLD1', 'NEW1', 'UnitedHealthcare', 'Humana', true], 'who, from what, to what');
  eq([it.change, it.pay, it.advance, it.clawed, it.upfront], ['like', 'new', 330, 0, 330], 'a like-plan change paid as new business');
  ok(it.flags.includes('like_new') && !it.flags.includes('renewal') && !it.flags.includes('clawed'), 'flagged: a like-plan change usually earns renewal, the carrier may adjust it');
  ok(Math.abs(it.before - 28 * 365 / 28) < 0.01 && Math.abs(it.after - 30 * 365 / 28) < 0.01, `the residual a year before and after (every four weeks: ${it.before}, ${it.after})`);
  eq(it.yearly, Math.round((it.after - it.before) * 100) / 100, 'the change in residual a year');
  eq([it.date, it.year, it.ended], ['2025-11-05', 2025, '2025-12-10'], 'dated by the new policy\'s first payment; the old one\'s last');
  eq([W.years, W.by_year[2025].count, W.totals.count, W.totals.carrier_changed, W.totals.flags.like_new, W.totals.like_new_advance], [[2025], 1, 1, 1, 1, 330], 'totals by year');
  eq(W.flows, [{ from: 'UnitedHealthcare', to: 'Humana', count: 1, upfront: 330, yearly: it.yearly, known: 1 }], 'carrier to carrier');
  eq([W.by_year[2025].flows, W.by_year[2025].carriers], [W.flows, W.carriers], '... and for each year');
  eq(W.carriers.map(c => [c.carrier, c.in, c.out, c.net]), [['Humana', 1, 0, it.after], ['UnitedHealthcare', 0, 1, -it.before]], 'what each carrier gained and lost');
}

// ---- a like-plan change paid only renewal (no new initial commission) ----
{
  const W = run([
    { policy: 'OLD2', client: 'TEST, BEN', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'NEW2', client: 'TEST, BEN', prod: 'huma', from: '2026-01-07', res: 26 },
  ]);
  const it = W.items[0];
  ok(it && it.pay === 'renewal' && it.advance === 0 && it.flags.includes('renewal') && !it.flags.includes('like_new'), 'a new plan that pays only renewal is found too, and marked as paid at renewal');
  eq(policiesFrom(book([{ policy: 'NEW2', client: 'TEST, BEN', prod: 'huma', from: '2026-01-07' }]), fam)[0].firstAdvance, null, 'policies come from the statements, with or without an initial commission');
}

// ---- Medicare Advantage to a Med Supp, with the old plan charged back ----
{
  const W = run([
    { policy: 'OLD3', client: 'TEST, CARA', prod: 'huma', adv: '2026-01-07', from: '2026-02-04', to: '2026-04-30', cb: '2026-05-20', cbAmt: 150 },
    { policy: 'NEW3', client: 'TEST, CARA', prod: 'aet', adv: '2026-05-13', advAmt: 260, from: '2026-06-10', res: 21 },
  ]);
  const it = W.items[0];
  eq([it.line, it.from.family, it.to.family, it.change, it.pay], ['Medicare health', 'Medicare Advantage', 'Med Supp', 'unlike', 'new'], 'Medicare Advantage to Med Supp is a change in the same line');
  eq([it.clawed, it.upfront, it.ended], [-150, 110, '2026-05-20'], 'the chargeback on the old plan comes off what the new one paid up front');
  ok(it.flags.includes('clawed') && !it.flags.includes('like_new'), 'flagged: charged back; not a like-plan change');
  eq([W.totals.clawed, W.totals.upfront], [-150, 110], 'totals net the chargeback');
}

// ---- not changes ----
{
  const still = run([
    { policy: 'A1', client: 'TEST, DAN', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05' },
    { policy: 'A2', client: 'TEST, DAN', prod: 'aet', adv: '2026-03-04', from: '2026-04-01' },
  ]);
  eq(still.items.length, 0, 'a new policy while the old one still pays is added business, not a change');
  const late = run([
    { policy: 'B1', client: 'TEST, EVE', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2025-05-31' },
    { policy: 'B2', client: 'TEST, EVE', prod: 'huma', adv: '2026-01-07', from: '2026-02-04' },
  ]);
  eq(late.items.length, 0, 'a new policy more than six months after the old one stopped: the client came back, not a change');
  const other = run([
    { policy: 'C1', client: 'TEST, FAY', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'C2', client: 'TEST, GUS', prod: 'huma', adv: '2025-11-05', from: '2026-01-07' },
  ]);
  eq(other.items.length, 0, 'another client\'s new policy is not a change');
  const line = run([
    { policy: 'D1', client: 'TEST, HAL', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'D2', client: 'TEST, HAL', prod: 'well', adv: '2025-11-05', from: '2026-01-07' },
  ]);
  eq(line.items.length, 0, 'a Part D plan after a Medicare Advantage plan is another line');
  const renum = run([
    { policy: 'E1', client: 'TEST, IDA', prod: 'well', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'E2', client: 'TEST, IDA', prod: 'well', from: '2026-01-07' },
  ]);
  eq([renum.items.length, renum.renumbered], [0, 1], 'the same plan with the same carrier under a new number, no new commission: counted as renumbered');
  const plan = run([
    { policy: 'E3', client: 'TEST, IDA', prod: 'well', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'E4', client: 'TEST, IDA', prod: 'well2', from: '2026-01-07' },
  ]);
  eq([plan.items.length, plan.items[0].carrier_changed, plan.items[0].pay], [1, false, 'renewal'], 'a different plan with the same carrier is a change');
  const before = run([
    { policy: 'F1', client: 'TEST, JO', prod: 'uhc', from: '2025-01-01', to: '2025-06-30' },
    { policy: 'F2', client: 'TEST, JO', prod: 'huma', from: '2025-01-01' },
  ]);
  eq(before.items.length, 0, 'a policy already paying on the first statement isn\'t new');
}

// ---- the second change in a year, waiting for residual, newest first ----
{
  const W = run([
    { policy: 'G1', client: 'TEST, KIM', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'G2', client: 'TEST, KIM', prod: 'huma', adv: '2025-11-05', from: '2026-01-07', to: '2026-07-31' },
    { policy: 'G3', client: 'Test, Kim', prod: 'uhc', adv: '2026-08-05' },
  ]);
  eq(W.items.map(i => i.to.policy), ['G3', 'G2'], 'two changes, newest first (names matched whatever their case)');
  ok(W.items[0].flags.includes('twice') && !W.items[1].flags.includes('twice'), 'the second change within a year is flagged');
  ok(W.items[0].after === null && W.items[0].yearly === null && W.items[0].flags.includes('waiting'), 'a new policy with no residual yet: after isn\'t known');
  eq([W.totals.known, W.totals.waiting], [1, 1], 'totals count only known residual');
  eq(W.items[0].flags, ['like_new', 'twice', 'waiting'], 'flags in a fixed order');
}

// ---- edges ----
{
  eq(buildSwitches([], null).items, [], 'no statements: nothing');
  eq(buildSwitches(book([]), LAST, { family: fam }).totals.count, 0, 'no policies: zero totals');
  eq(perYear({ resN: 1, residual: 20 }), 240, 'one payment is taken as monthly');
  eq(perYear({ resN: 0, residual: 0 }), null, 'no residual: unknown');
  const S = buildSummary(book([
    { policy: 'H1', client: 'TEST, LEE', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2025-12-31' },
    { policy: 'H2', client: 'TEST, LEE', prod: 'huma', adv: '2025-11-05', from: '2026-01-07' },
  ]), {});
  ok(S.switches && S.switches.items.length === 1 && S.switches.items[0].to.policy === 'H2', 'the summary carries it as switches');
}

// ---- Moved, not lost: a move on Plan changes is the replacement Follow-ups and Chargeback watch look for ----
{
  eq(moveNote({ family: 'Medicare Advantage' }, { family: 'Med Supp', carrier: 'Aetna' }), 'Moved to Med Supp with Aetna — not lost', 'to another line: names the line');
  eq(moveNote({ family: 'Medicare Advantage' }, { family: 'Medicare Advantage', carrier: 'Humana' }), 'Moved to a new Medicare Advantage plan with Humana — not lost', 'same line: a new plan');
  eq(moveNote({ family: 'Other' }, { family: 'Other', carrier: '' }), 'Moved to a new plan — not lost', 'no line or carrier known');
  // Medicare Advantage whose residual stopped, then a Med Supp with another carrier (new business: aggregate's own
  // same-line rewrite check misses it); a client who simply left; an MA charged back, then a Med Supp paid only renewal.
  const POLS = [
    { policy: 'MA1', client: 'TEST, DAVE', prod: 'uhc', adv: '2025-01-08', from: '2025-02-05', to: '2026-07-22', res: 28 },
    { policy: 'MS1', client: 'TEST, DAVE', prod: 'aet', adv: '2026-06-17', advAmt: 260, from: '2026-07-15', res: 22 },
    { policy: 'MA2', client: 'TEST, EVE', prod: 'huma', adv: '2025-01-08', from: '2025-02-05', to: '2026-07-22', res: 30 },
    { policy: 'MA3', client: 'TEST, FAY', prod: 'huma', adv: '2026-05-06', advAmt: 320, cb: '2026-09-02' },
    { policy: 'MS3', client: 'TEST, FAY', prod: 'aet', from: '2026-09-16', res: 20 },
  ];
  const W = run(POLS);
  eq(W.items.map(i => [i.from.policy, i.to.policy, i.change]).sort(), [['MA1', 'MS1', 'unlike'], ['MA3', 'MS3', 'unlike']], 'Plan changes finds both moves to a Med Supp');
  const pols = [
    { client: 'TEST, DAVE', policy: 'MA1', status: 'No', loss_type: 'lapse', lastResidual: '2026-07-22' },
    { client: 'TEST, EVE', policy: 'MA2', status: 'No', loss_type: 'lapse', lastResidual: '2026-07-22' },
    { client: 'TEST, FAY', policy: 'MA3', status: 'No Residual', loss_type: 'chargeback', firstAdvance: '2026-05-06', lastChargeback: '2026-09-02' },
    { client: 'TEST, DAVE', policy: 'MS1', status: 'Yes', loss_type: null },
  ];
  eq(applyMoves(pols, W), 2, 'two lost-looking policies were moves');
  eq([pols[0].loss_type, pols[0].rewritten_into, pols[0].reenrolled, pols[0].moved.note, pols[0].moved.line_changed, pols[0].moved.carrier_changed],
    ['rewrite', 'MS1', true, 'Moved to Med Supp with Aetna — not lost', true, true], 'the stopped MA counts as replaced by the Med Supp');
  eq([pols[1].loss_type, pols[1].moved, pols[1].reenrolled], ['lapse', undefined, undefined], 'a client who left is still a lapse');
  eq([pols[2].loss_type, pols[2].moved_from, pols[2].reenrolled, pols[2].moved.policy], ['rewrite', 'chargeback', undefined, 'MS3'], 'a charge-back followed by a move: replaced (no residual stopped, so not re-enrolled)');
  eq([pols[3].loss_type, pols[3].moved], [null, undefined], 'the new policy itself is untouched');
  eq(applyMoves(pols, W), 0, 'applying again changes nothing');
  eq(applyMoves(pols, null), 0, 'no Plan changes: nothing');
  const M = movedList(pols, LAST);
  eq(M.map(m => [m.client, m.was, m.date, m.to.policy, m.to.family, m.line_changed]),
    [['TEST, FAY', 'chargeback', '2026-09-02', 'MS3', 'Med Supp', true], ['TEST, DAVE', 'lapse', '2026-07-22', 'MS1', 'Med Supp', true]], 'Moved, not lost: newest first');
  eq(M[1].note, 'Moved to Med Supp with Aetna — not lost', 'each with its note');
  eq(movedList(pols, LAST, { stopDays: 90, cbDays: 30 }).map(m => m.client), [], 'only moves recent enough to have been a call');
  eq(movedList(pols, null), [], 'no statements: nothing');

  // Chargeback watch: the moved MA still has an unearned advance, but its row says where the client went.
  const cbp = [{ client: 'TEST, GIL', policy: 'MA9', carrier: 'Humana', product: 'HUMANA MEDICARE ADVANTAGE PPO', family: 'Medicare Advantage',
    advances: 320, status: 'No', hasChargeback: false, firstAdvance: '2026-02-04', lastResidual: '2026-07-01', loss_type: 'lapse' }];
  const before = buildCbWatch(cbp, LAST).items[0];
  ok(/nothing has replaced it/.test(before.why) && before.moved == null, 'before: residual stopped, nothing has replaced it');
  applyMoves(cbp, { items: [{ date: '2026-07-08', ended: '2026-07-01', carrier_changed: true, from: { policy: 'MA9', family: 'Medicare Advantage' },
    to: { policy: 'MS9', carrier: 'Aetna', product: 'AETNA MED SUPP PLAN G', family: 'Med Supp' } }] });
  const after = buildCbWatch(cbp, LAST).items[0];
  eq([after.kind, after.replaced_by, after.moved], ['likely', 'MS9', 'Moved to Med Supp with Aetna — not lost'], 'after: replaced by the Med Supp, with the note');
  ok(/^Moved to Med Supp with Aetna — not lost\. The first carrier usually takes back/.test(after.why) && !/nothing has replaced/.test(after.why), '... and says so instead of "nothing has replaced it"');

  // Through the whole summary: Follow-ups, persistency, the rewrite split and client history agree with Plan changes.
  const S = buildSummary(book(POLS), { today: '2026-11-20' });
  const fu = S.followups.items.filter(i => i.kind === 'lapse' || i.kind === 'chargeback').map(i => i.client);
  ok(!fu.includes('TEST, DAVE') && !fu.includes('TEST, FAY'), 'Follow-ups: the moved clients are not a call');
  ok(fu.includes('TEST, EVE'), '... the client who left still is');
  eq(S.followups.moved.map(m => [m.client, m.policy, m.to.policy]), [['TEST, FAY', 'MA3', 'MS3'], ['TEST, DAVE', 'MA1', 'MS1']], '... and the moved ones are listed under it');
  const lapses = Object.fromEntries(S.retention.lapses.map(l => [l.policy, l.loss_type]));
  eq([lapses.MA1, lapses.MA2], ['rewrite', 'lapse'], 'Retention: the move is a rewrite, the departure a lapse');
  eq(S.retention.totals.true_lapses, 1, '... one true lapse');
  eq(S.retention.totals.lapsed, 1, '... the moved MA counts as neither active nor lapsed');
  eq(S.rewrites.residual_stops_lapsed, 1, 'the rewrite split: one of the stopped residuals was a true lapse');
  const dave = S.clients.list.find(c => c.client === 'TEST, DAVE');
  const ev = (dave.history || []).find(e => e.k === 'rewritten');
  eq([ev && ev.p, ev && ev.to, ev && ev.moved], ['MA1', 'MS1', 'Moved to Med Supp with Aetna — not lost'], "client history: the old policy's end is the move");
  ok(!(S.cbwatch.items.find(i => i.policy === 'MA1') || { why: '' }).why.includes('nothing has replaced'), 'Chargeback watch never says nothing replaced it');
}

// ---- Follow-ups x Carrier Check ----
{
  const CC = { carriers: [
    { carrier: 'Humana', batch: false, items: [{ kind: 'missed', client: 'TEST, ANNA', policy: 'P1', carrier: 'Humana', gap: 60.5, why: 'Paid every month through Aug 5; nothing since.' },
      { kind: 'short', client: 'TEST, BEN', policy: 'P2', carrier: 'Humana', gap: 12, why: 'Paid $12 less than usual on Nov 4.' }] },
    { carrier: 'Aetna', batch: true, items: [{ kind: 'not_started', client: 'TEST, CARA', policy: 'P3', carrier: 'Aetna', gap: 30, why: 'Written in August; no residual yet.' }] },
  ] };
  const items = [
    { kind: 'lapse', client: 'TEST, ANNA', policy: 'P1' }, { kind: 'chargeback', client: 'Test, Ben', policy: 'P2' },
    { kind: 'ma_window', client: 'TEST, CARA', policy: 'P3' }, { kind: 'cross_sell', client: 'TEST, ANNA', policy: 'P1' },
    { kind: 'lapse', client: 'TEST, DAN', policy: 'P9', check: { kind: 'missed' } },
  ];
  eq(linkCarrierCheck(items, CC), 3, 'three follow-ups are on policies Carrier Check lists');
  eq(items[0].check, { kind: 'missed', label: 'Missed', carrier: 'Humana', gap: 60.5, ask: 'carrier', batch: false, why: 'Paid every month through Aug 5; nothing since.',
    text: 'Carrier Check: Missed. $60.50 that should have come in. It may be Humana\'s late payment, not the client leaving. Check with Humana first.' }, 'missed residual: ask the carrier first');
  eq([items[1].check.kind, items[1].check.ask], ['short', 'review'], 'paid short: review it on Carrier Check (names matched whatever their case)');
  eq([items[2].check.ask, items[2].check.batch], ['carrier', true], 'a carrier that missed most of its policies at once: ask the carrier');
  ok(!items[3].check, 'a cross-sell isn\'t about a policy: never linked');
  ok(!items[4].check, 'a stale note from an earlier build is cleared');
  eq(checkText(items[0].check), 'Carrier Check: Missed. $60.50 that should have come in. It may be Humana\'s late payment, not the client leaving. Check with Humana first.', 'as plain text');
  eq(checkText(items[2].check), 'Carrier Check: Not started. $30.00 that should have come in. Aetna missed most of its policies at once: likely a late carrier payment. Check with Aetna first.', 'a batch, as plain text');
  eq(checkText(items[1].check), 'Carrier Check: Paid less. Paid $12 less than usual on Nov 4.', 'a short payment, as plain text');
  eq(checkText(null), '', 'no note: empty');
  eq(checkNote({ kind: 'lapse', client: 'X', policy: '' }, indexCarrierCheck(CC)), null, 'no policy number: no note');
  eq(linkCarrierCheck(items, null), 0, 'no Carrier Check: nothing linked');
  ok(items.every(i => !i.check), '... and every note is cleared');
}

console.log(`switches: ${pass} checks passed`);
