'use strict';
// Referrals & households (referrals.js, in the summary as DATA.referrals). The same test in Roost and HiStak.
// Synthetic policies only. Run: node test/referrals.test.js
const assert = require('assert');
const R = require('../referrals.js');
const { buildReferrals, buildHome, applyAction, sanitizeState, isEmptyState, clientId, pairId, cleanSource } = R;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

// ids: 12 hex digits, the same for the same name however it's spaced or cased, and no name inside
const A = clientId('SAMPLE, ANN'), B = clientId('SAMPLE, BEN'), C = clientId('DEMO, CY'), D = clientId('MOCK, DEE'), E = clientId('TESTER, EVE');
ok(/^[a-f0-9]{12}$/.test(A) && A === clientId('  sample,   ann ') && A !== B, 'client ids are opaque, stable, distinct');
eq(pairId(A, B), pairId(B, A), 'a pair id ignores order');
eq(cleanSource('  Dr.\tLee <office>  '), 'Dr. Lee office', 'a typed source is tidied');
ok(cleanSource('x'.repeat(200)).length === 60, 'a source is at most 60 characters');

// saved marks: only well-formed entries survive
const junk = sanitizeState({ by: { [A]: { c: B, at: '2026-01-02' }, [B]: { c: B }, nothex: { s: 'x' }, [C]: { s: '   ' }, [D]: { s: 'Dr. Lee', at: 'soon' } },
  thanked: { [A]: '2026-02-01', [B]: 'yes' }, asked: [1, 2], hh: { [A]: C, [B]: 'zz' }, no_pair: { [pairId(A, B)]: '2026-01-01' }, __proto__: { x: 1 }, other: 5 });
eq(junk, { by: { [A]: { c: B, at: '2026-01-02' }, [D]: { s: 'Dr. Lee' } }, thanked: { [A]: '2026-02-01' }, asked: {}, hh: {},
  no_pair: { [pairId(A, B)]: '2026-01-01' } }, 'marks are tidied (self-referral, blank source, junk dates, a household of one dropped)');
ok(isEmptyState(sanitizeState(null)) && !isEmptyState(junk), 'empty state is empty');

// actions
const T = '2026-11-20';
let st = applyAction({}, { action: 'refer', id: B, by_id: A }, T).state;
eq(st.by[B], { c: A, at: T }, 'refer: by another client');
st = applyAction(st, { action: 'refer', id: C, by_name: '  Dr. Lee\'s office ' }, T).state;
eq(st.by[C], { s: 'Dr. Lee\'s office', at: T }, 'refer: by a source');
throws(() => applyAction(st, { action: 'refer', id: A, by_id: A }, T), /themselves/, 'no self-referral');
throws(() => applyAction(st, { action: 'refer', id: A, by_id: B }, T), /referred by this one/, 'no two clients referring each other');
throws(() => applyAction(st, { action: 'refer', id: D, by_name: '  ' }, T), /who referred/, 'a blank source is refused');
throws(() => applyAction(st, { action: 'refer', id: 'Ann', by_name: 'x' }, T), /invalid client id/, 'a name is not an id');
throws(() => applyAction(st, { action: 'explode', id: A }, T), /unknown action/, 'unknown actions are refused');
st = applyAction(st, { action: 'thanked', id: B }, T).state;
eq(st.thanked[B], T, 'thanked');
st = applyAction(st, { action: 'unrefer', id: B }, T).state;
ok(!st.by[B] && !st.thanked[B], 'unrefer also clears the thank-you');
st = applyAction(st, { action: 'link', id: A, with_id: B }, T).state;
ok(st.hh[A] && st.hh[A] === st.hh[B], 'link: two clients, one household');
st = applyAction(st, { action: 'link', id: C, with_id: D }, T).state;
st = applyAction(st, { action: 'link', id: B, with_id: D }, T).state;
ok([A, B, C, D].every(x => st.hh[x] === st.hh[A]), 'linking across two households merges them');
st = applyAction(st, { action: 'unlink', id: D }, T).state;
ok(!st.hh[D] && st.hh[C] === st.hh[A], 'unlink takes one client out');
st = applyAction(applyAction(st, { action: 'unlink', id: A }, T).state, { action: 'unlink', id: B }, T).state;
ok(!st.hh[C], 'a household left with one client is gone');
throws(() => applyAction(st, { action: 'link', id: A, with_id: A }, T), /another client/, 'a client is not their own household');
let big = {};
const ids = Array.from({ length: R.MAX_HOUSEHOLD }, (_, i) => clientId('BIG, ' + i));
for (let i = 1; i < ids.length; i++) big = applyAction(big, { action: 'link', id: ids[0], with_id: ids[i] }, T).state;
throws(() => applyAction(big, { action: 'link', id: ids[0], with_id: E }, T), /at most/, 'a household holds at most eight clients');
st = applyAction(st, { action: 'asked', id: E }, T).state;
eq(st.asked[E], T, 'asked');
eq(applyAction(st, { action: 'unask', id: E }, T).state.asked, {}, 'unask');
const pid = pairId(A, B);
st = applyAction(st, { action: 'no_pair', id: pid }, T).state;
eq(st.no_pair[pid], T, 'a possible household dismissed');
ok(!applyAction(st, { action: 'pair', id: pid }, T).state.no_pair[pid], 'and brought back');

// ---- a small synthetic book ----
const P = o => Object.assign({ client: 'SAMPLE, ANN', policy: 'P', carrier: 'Humana', product: 'HUMANA MEDADVANTAGE PPO', family: 'Medicare Advantage',
  advances: 300, residual: 0, chargebacks: 0, net: null, status: 'Yes', hasChargeback: false, loss_type: null, firstAdvance: '2024-11-01',
  firstResidual: null, lastResidual: null, residualPayments: 0, lastChargeback: null }, o);
const pols = [
  // Ann: with you two years, MA + dental, residual monthly
  P({ policy: 'A1', advances: 300, residual: 240, residualPayments: 12, firstResidual: '2025-01-20', lastResidual: '2025-12-20' }),
  P({ policy: 'A2', family: 'Dental / Vision', product: 'HUMANA DENTAL', advances: 60, residual: 60, residualPayments: 12, firstResidual: '2025-01-20', lastResidual: '2025-12-20' }),
  // Ben: Ann's husband, written the same week; MA only
  P({ client: 'SAMPLE, BEN', policy: 'B1', firstAdvance: '2024-11-08', residual: 200, residualPayments: 10, firstResidual: '2025-01-20', lastResidual: '2025-10-20' }),
  // Cy: referred by Ann, new this year
  P({ client: 'DEMO, CY', policy: 'C1', firstAdvance: '2026-03-02', advances: 320, status: 'No Residual' }),
  // Dee: referred by Dr. Lee, charged back
  P({ client: 'MOCK, DEE', policy: 'D1', firstAdvance: '2026-02-01', advances: 300, chargebacks: -300, hasChargeback: true, lastChargeback: '2026-04-01', loss_type: 'chargeback', status: 'No' }),
  // Eve: long-standing, three lines, but no household
  P({ client: 'TESTER, EVE', policy: 'E1', firstAdvance: '2023-10-20', residual: 900, residualPayments: 30, firstResidual: '2024-01-20', lastResidual: '2026-06-20' }),
  P({ client: 'TESTER, EVE', policy: 'E2', family: 'Hospital / Supplemental', product: 'AETNA HOSPITAL', advances: 180, firstAdvance: '2024-03-01', residual: 300, residualPayments: 20, firstResidual: '2024-04-01', lastResidual: '2026-06-20' }),
  P({ client: 'TESTER, EVE', policy: 'E3', family: 'Life / Final Expense', product: 'AETNA FINAL EXPENSE', advances: 640, firstAdvance: '2024-05-01' }),
  // Fay: Eve's sister by name only, written far apart; her policy ended
  P({ client: 'TESTER, FAY', policy: 'F1', firstAdvance: '2025-06-01', status: 'No', loss_type: 'lapse', residual: 100, residualPayments: 4, firstResidual: '2025-07-01', lastResidual: '2025-10-01' }),
];
const asOf = '2026-07-01';
const F = clientId('TESTER, FAY');
let marks = {};
for (const a of [{ action: 'refer', id: C, by_id: A }, { action: 'refer', id: D, by_name: 'Dr. Lee' }, { action: 'link', id: A, with_id: B },
  { action: 'link', id: E, with_id: F }]) marks = applyAction(marks, a, '2026-06-01').state;
let out = buildReferrals(pols, asOf, { state: marks, today: '2026-07-02' });
eq(out.totals.clients, 6, 'six clients');
eq([out.totals.referred, out.totals.referrers], [2, 2], 'two referred clients, two referrers');
eq(out.referred.map(r => [r.client, r.by.name, r.by.is_client]), [['DEMO, CY', 'SAMPLE, ANN', true], ['MOCK, DEE', 'Dr. Lee', false]], 'referred clients, newest first, with who sent them');
const ann = out.referrers.find(r => r.name === 'SAMPLE, ANN');
eq([ann.count, ann.net, ann.active_clients, ann.id], [1, 320, 1, A], 'a referrer: count, earned, clients in force');
const lee = out.referrers.find(r => r.name === 'Dr. Lee');
eq([lee.count, lee.net, lee.active_clients, lee.is_client], [1, 0, 0, false], 'a source as a referrer (a chargeback nets to zero)');
eq(out.thank.map(t => t.client), ['DEMO, CY', 'MOCK, DEE'], 'new referrals to thank');
eq(out.totals.new_referred_year, 2, 'referred this year');
eq(out.sources, ['Dr. Lee'], 'typed sources, for the picker');
// who to ask: in force, with you six months, no chargeback in a year; Eve (three lines, longest) first
eq(out.ask.map(a => a.client), ['TESTER, EVE', 'SAMPLE, ANN', 'SAMPLE, BEN'], 'who to ask, best first (Cy too new, Dee charged back, Fay ended)');
ok(/with you 2 years, 3 policies in force/.test(out.ask[0].why), 'why to ask: ' + out.ask[0].why);
ok(/has referred 1 before/.test(out.ask[1].why), 'a past referrer says so');
// households: Ben lacks Ann's dental; Fay's policy ended while Eve's are in force
const hA = out.households.find(h => h.members.some(m => m.client === 'SAMPLE, ANN'));
eq(hA.gaps.map(g => [g.client, g.line, g.has, g.typical]), [['SAMPLE, BEN', 'Dental / Vision', ['SAMPLE, ANN'], 60]], 'a household gap, with what the line usually pays up front');
const hE = out.households.find(h => h.members.some(m => m.client === 'TESTER, EVE'));
eq([hE.gaps.length, hE.lost.map(l => l.client)], [0, ['TESTER, FAY']], 'a member whose policies all ended is a win-back, not a list of gaps');
eq(hA.members.find(m => m.client === 'SAMPLE, ANN').lines, ['Medicare plan', 'Dental / Vision'], 'lines in force per member');
eq([out.totals.households, out.totals.gaps, out.totals.lost], [2, 1, 1], 'household totals');
// an annuity with no trail is still in force; a member with nothing in force and nothing lost isn't a win-back
const ann2 = [...pols, P({ client: 'TESTER, GUS', policy: 'G1', family: 'Annuity', product: 'ATHENE', advances: 2600, firstAdvance: '2023-01-10', status: 'No Residual' }),
  P({ client: 'TESTER, HAL', policy: 'H1', firstAdvance: '2023-02-01', status: 'No Residual' })];
let m2 = applyAction({}, { action: 'link', id: clientId('TESTER, GUS'), with_id: clientId('TESTER, HAL') }, T).state;
m2 = applyAction(m2, { action: 'link', id: clientId('TESTER, GUS'), with_id: E }, T).state;
const hG = buildReferrals(ann2, asOf, { state: m2, today: '2026-07-02' }).households[0];
eq([hG.members.find(m => m.client === 'TESTER, GUS').active, hG.lost], [1, []], 'an annuity paying no trail is in force; never-paid is not a win-back');
// the client page
eq(out.by_client[C].by, { id: A, name: 'SAMPLE, ANN', is_client: true }, 'client page: referred by');
eq(out.by_client[A].sent, [{ id: C, client: 'DEMO, CY' }], 'client page: who they referred');
eq(out.by_client[A].household, hA.id, 'client page: their household');

// Home: the few calls most worth making, one of each kind first (thank, cover, ask), each person once
let H = out.home;
eq(H.calls.map(c => [c.kind, c.kind === 'thank' ? c.by.name : c.client]), [['thank', 'SAMPLE, ANN'], ['gap', 'SAMPLE, BEN'], ['ask', 'TESTER, EVE']],
  'Home: a referrer to thank, a household member to cover, a client to ask');
eq(H.calls[0].referred, [{ id: C, client: 'DEMO, CY', first: '2026-03-02' }], 'Home: who the referrer sent');
eq([H.calls[1].lines, H.calls[1].has, H.calls[1].worth], [['Dental / Vision'], ['SAMPLE, ANN'], 60], 'Home: the line the member is missing, who has it, what it usually pays');
eq(H.top, { id: A, name: 'SAMPLE, ANN', is_client: true, count: 1, net: 320, residual_annual: 0 }, 'Home: the source that has earned the most (one that netted nothing is not a top source)');
eq([H.counts, H.noted], [{ thank: 2, cover: 2, ask: 3, pairs: 0 }, true], 'Home: how many of each');
const H10 = buildHome(out, 10).calls;
eq(H10.map(c => [c.kind, c.kind === 'thank' ? c.by.name : c.client]), [['thank', 'SAMPLE, ANN'], ['gap', 'SAMPLE, BEN'], ['ask', 'TESTER, EVE'], ['thank', 'Dr. Lee'],
  ['winback', 'TESTER, FAY']], 'Home: then the next of each; Ann is thanked before she is asked again, Ben is not listed twice');
eq([H10[4].has, buildHome(out, 1).calls.length], [['TESTER, EVE'], 1], 'Home: a win-back names who is still with you; the list is as long as asked');
const srcLee = { id: null, name: 'Dr. Lee', is_client: false }, noOne = { households: [], ask: [], suggestions: [], referrers: [], referred: [] };
const Hl = buildHome({ ...noOne, thank: [{ id: C, client: 'DEMO, CY', first: '2026-05-01', net: 100.1, by: srcLee }, { id: D, client: 'MOCK, DEE', first: '2026-02-01', net: 20.2, by: { ...srcLee, name: 'DR. LEE' } }] });
eq([Hl.calls.length, Hl.calls[0].referred.map(r => r.client), Hl.calls[0].net], [1, ['DEMO, CY', 'MOCK, DEE'], 120.3], 'Home: one call thanks a source for everyone they sent');
const fresh = buildReferrals(pols, asOf, { state: {}, today: '2026-07-02' });
eq([fresh.home.calls.map(c => c.kind), fresh.home.noted, fresh.home.top], [['ask', 'ask', 'ask'], false, null], 'Home: nothing noted yet, the clients worth asking (from the statements alone)');
eq(buildHome({ ...noOne, thank: [], suggestions: fresh.suggestions }).calls.map(c => [c.kind, c.a.client, c.b.client, c.days]), [['pair', 'SAMPLE, ANN', 'SAMPLE, BEN', 7]],
  'Home: a possible household only when there is nothing else');
eq(buildReferrals([], null, {}).home, { calls: [], counts: { thank: 0, cover: 0, ask: 0, pairs: 0 }, top: null, noted: false }, 'Home: no statements, nothing to call about');

// marks change the lists
marks = applyAction(marks, { action: 'thanked', id: C }, '2026-07-02').state;
marks = applyAction(marks, { action: 'asked', id: E }, '2026-07-02').state;
out = buildReferrals(pols, asOf, { state: marks, today: '2026-07-02' });
eq(out.thank.map(t => t.client), ['MOCK, DEE'], 'a thanked referral leaves the list');
eq([out.ask[0].client, out.asked.map(a => a.client)], ['SAMPLE, ANN', ['TESTER, EVE']], 'an asked client waits');
out = buildReferrals(pols, asOf, { state: marks, today: '2027-01-15' });
ok(out.ask.some(a => a.client === 'TESTER, EVE') && !out.asked.length, 'and comes back after 180 days');

// possible households: same last name, first policies within 30 days, not yet linked
out = buildReferrals(pols, asOf, { state: {}, today: '2026-07-02' });
eq(out.suggestions.map(s => [s.a.client, s.b.client, s.days]), [['SAMPLE, ANN', 'SAMPLE, BEN', 7]], 'a couple written the same week is suggested (Eve and Fay, 19 months apart, are not)');
out = buildReferrals(pols, asOf, { state: applyAction({}, { action: 'no_pair', id: out.suggestions[0].id }, '2026-07-02').state, today: '2026-07-02' });
eq(out.suggestions, [], 'a dismissed suggestion stays dismissed');
ok(!buildReferrals(pols, asOf, { state: marks, today: '2026-07-02' }).suggestions.length, 'a linked couple is no longer a suggestion');

// a referral to a client no longer on the statements is left out; nothing at all is fine
out = buildReferrals(pols, asOf, { state: applyAction({}, { action: 'refer', id: clientId('GONE, GUS'), by_id: A }, T).state });
eq(out.referred, [], 'unknown clients are skipped');
const none = buildReferrals([], null, {});
eq([none.totals.clients, none.ask, none.households, none.suggestions], [0, [], [], []], 'no statements: empty lists');
ok(!JSON.stringify(sanitizeState(marks)).includes('SAMPLE'), 'saved marks carry no client name');

console.log(`referrals: ${n} checks passed`);
