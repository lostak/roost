'use strict';
// Keep in touch (touch.js, in the summary as DATA.touch): birthdays the agent keeps, each client's years with you from
// the statements, the clients not in touch for a year, and message templates. The same test in Roost and HiStak.
// Synthetic names and dates only. Run: node test/touch.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const K = require('../touch.js');
const { buildTouch, applyAction, sanitizeState, isEmptyState, clientId, firstName, plainName, fillTemplate, validMD, onYear, DEFAULT_TPL, MAX_LOG,
  normPhone, fmtPhone, telHref, smsHref } = K;
const { clientId: reviewId, applyAction: reviewLog } = require('../reviews.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

// ---- Med Supp windows: a client's own birthday and the state of their area code ----
{ const W = K.switchWindow, at = (md, area, today) => { const w = W(md, area + '5550101', today); return w && [w.st, w.opens, w.closes, w.open, w.in, w.left]; };
  eq(at('01-13', '208', '2026-12-28'), ['ID', '2027-01-13', '2027-03-16', false, 16, 78], 'Idaho: 63 days, the birthday the first of them');
  eq(at('12-10', '916', '2026-12-28'), ['CA', '2026-12-10', '2027-02-07', true, 0, 41], 'one that is open runs over New Year');
  eq(at('01-20', '503', '2026-12-28'), ['OR', '2026-12-21', '2027-02-19', true, 0, 53], 'Oregon: from 30 days before to 30 days after');
  eq(at('01-20', '702', '2026-12-28'), ['NV', '2027-01-01', '2027-03-01', false, 4, 63], 'Nevada: from the 1st of the birth month');
  eq(at('12-20', '505', '2026-12-28'), ['NM', '2027-01-01', '2027-01-29', false, 4, 32], 'New Mexico: nothing before its rule begins, January 1, 2027');
  eq(at('12-20', '505', '2027-12-28'), ['NM', '2027-12-01', '2028-01-29', true, 0, 32], 'and the whole window the year after');
  eq(at('06-15', '410', '2027-07-15'), ['MD', '2027-06-15', '2027-07-15', true, 0, 0], 'Maryland: 30 days after the birthday, the last one still in'); eq(at('06-15', '410', '2027-07-16')[1], '2028-06-15', 'the day after it, next year\u2019s');
  eq(at('02-29', '804', '2027-01-15'), ['VA', '2027-02-28', '2027-04-28', false, 44, 103], 'a birthday on Feb 29');
  eq([at('01-13', '303', '2026-12-28'), at('01-13', '212', '2026-12-28'), W('01-13', '', '2026-12-28'), W('', '2085550101', '2026-12-28')], [null, null, null, null], 'Colorado has no such rule, New York is open all year; without a number or a birthday there is nothing to say');
  eq(Object.keys(K.WINDOWS).sort().join(' '), 'CA DE ID IL IN KY LA MD NM NV OK OR UT VA WV WY', 'the 16 states of the KFF list of October 2026');
  eq(Object.entries(K.WINDOWS).filter(([, r]) => r.own).map(x => x[0]).sort().join(' '), 'IL LA UT WV', 'where only their own insurer has to'); eq(Object.entries(K.WINDOWS).filter(([, r]) => r.letter).map(x => x[0]).sort().join(' '), 'IN KY VA', 'where only the same plan letter');
  // in the list: only a Med Supp in force, the open ones first (the soonest to close), then by the day they open
  const today = '2026-12-28', pol = (client, family) => ({ client, family, carrier: 'Aetna', status: 'Yes', firstAdvance: '2025-03-01', firstResidual: '2025-04-01', lastResidual: '2026-12-01', residual: 240, residualPayments: 20 });
  const book = [pol('SAMPLE, ANN', 'Med Supp'), pol('SAMPLE, BEA', 'Med Supp'), pol('SAMPLE, CAL', 'Medicare Advantage'), pol('SAMPLE, DEE', 'Med Supp'), pol('SAMPLE, EVE', 'Med Supp'), pol('SAMPLE, FAY', 'Med Supp')];
  const st = applyAction(null, { action: 'birthdays', list: [['ANN', '01-13', '208'], ['BEA', '12-10', '916'], ['CAL', '12-10', '916'], ['DEE', '01-13', '303'], ['EVE', '11-20', '405'], ['FAY', '06-01', '804']].map(([f, b, a]) => ({ client: 'SAMPLE, ' + f, b, p: a + '5550101' })) }, today).state;
  const D = buildTouch(st, book, { today, asOf: today }), L = D.windows;
  eq(D.upcoming.filter(o => o.win).map(o => [o.kind, o.date, o.win]), [['birthday', '2027-01-13', { state: 'Idaho', closes: L.find(w => w.first === 'Ann').closes }]], 'a birthday coming up says when the client may switch (the one in Colorado, and a policy that isn’t Med Supp, do not)');
  eq(L.map(w => [w.first, w.state, w.open]), [['Eve', 'Oklahoma', true], ['Bea', 'California', true], ['Ann', 'Idaho', false]], 'who is on it, in order');
  eq(L.map(w => w.msg.replace(' Would you like me to check what that could save you?', '')), ['Hi Eve, until January 18 you can change your Medicare Supplement plan with no health questions.', 'Hi Bea, until February 7 you can change your Medicare Supplement plan with no health questions.', 'Hi Ann, from January 13 you can change your Medicare Supplement plan with no health questions.'], 'and what to send them');
  ok(L.every(w => w.sms.startsWith('sms:+1') && decodeURIComponent(w.sms).endsWith(w.msg) && w.residual_year > 0), 'one tap to text it');
}

// ---- names, days and messages ----
eq([firstName('SAMPLE, ALICE M'), firstName('SAMPLE, J ALICE'), firstName("O'NEIL, JOSÉ"), firstName('Alice Sample'), firstName('SAMPLE, J'), firstName('')],
  ['Alice', 'Alice', 'José', 'Alice', 'J', ''], 'the first name: the first word after the comma that isn’t an initial');
eq([plainName('SAMPLE, ALICE M'), plainName("O'NEIL-SMITH, MARY ANN"), plainName('alice sample')], ['Alice M Sample', "Mary Ann O'Neil-Smith", 'Alice Sample'], 'a name as it reads');
eq(['01-31', '02-29', '12-31', '02-30', '04-31', '13-01', '00-10', '1-5', '2026-01-05', ''].map(validMD), [true, true, true, false, false, false, false, false, false, false], 'a birthday is a real month and day (Feb 29 too)');
eq([onYear('02-29', 2027), onYear('02-29', 2028), onYear('12-18', 2026)], ['2027-02-28', '2028-02-29', '2026-12-18'], 'Feb 29 falls on Feb 28 in a year without one');
eq(fillTemplate('Happy birthday, {first}! {years} with me since {since}. {name}', { first: 'Alice', name: 'Alice Sample', years: 5, since: '2021-12-20' }),
  'Happy birthday, Alice! 5 years with me since December 2021. Alice Sample', 'a template filled in for a client');
eq(fillTemplate("it's been {years} since", { first: 'Bo', years: 1 }), "it's been a year since", 'one year reads "a year"');
eq(fillTemplate('Hi {first}, {nope}', {}), 'Hi there, {nope}', 'no first name: "there"; an unknown word is left alone');
eq(clientId('SAMPLE,  alice '), reviewId('SAMPLE, ALICE'), 'a client’s id is the same as on Annual reviews (any spacing or case)');

// ---- saving ----
const T0 = '2026-12-18';
{
  let r = applyAction(null, { action: 'birthday', client: 'SAMPLE, ALICE', b: '03-14' }, T0);
  const id = clientId('SAMPLE, ALICE');
  eq([r.id, r.state], [id, { c: { [id]: { b: '03-14' } } }], 'a birthday is kept as the month and day, by a coded id');
  ok(!JSON.stringify(r.state).includes('SAMPLE') && !JSON.stringify(r.state).includes('ALICE'), 'no name in what’s saved');
  throws(() => applyAction(r.state, { action: 'birthday', client: 'SAMPLE, ALICE', b: '02-30' }, T0), /month and a day/, 'Feb 30 is refused');
  throws(() => applyAction(r.state, { action: 'birthday', client: 'SAMPLE, ALICE', b: '1951-03-14' }, T0), /month and a day/, 'a full date of birth is refused (the page drops the year first)');
  throws(() => applyAction(r.state, { action: 'birthday', id: 'nothex', b: '03-14' }, T0), /invalid client id/, 'a bad id is refused');
  const cleared = applyAction(r.state, { action: 'birthday', id, b: '' }, T0).state;
  ok(isEmptyState(cleared), 'clearing the only birthday leaves nothing saved');
  // a pasted list: how many changed
  r = applyAction(r.state, { action: 'birthdays', list: [{ id, b: '03-14' }, { client: 'BAKER, BOB', b: '07-04' }, { client: 'CRUZ, CARLA', b: '02-29' }] }, T0);
  eq(r.n, 2, 'a list sets two new birthdays (Alice’s was already the same)');
  eq(Object.keys(r.state.c).length, 3, 'three clients on file');
  throws(() => applyAction(r.state, { action: 'birthdays', list: [{ client: 'BAKER, BOB', b: '07-04' }, { client: 'X', b: '99-99' }] }, T0), /month and a day/, 'one bad birthday refuses the whole list');
  throws(() => applyAction(r.state, { action: 'birthdays', list: [] }, T0), /nothing to add/, 'an empty list is refused');
  // Undo of a list: the earlier birthdays back, the new ones cleared
  const undone = applyAction(r.state, { action: 'birthdays', list: [{ client: 'BAKER, BOB', b: '' }, { client: 'CRUZ, CARLA', b: '' }] }, T0);
  eq([undone.n, undone.state], [2, { c: { [id]: { b: '03-14' } } }], 'Undo of the list clears the two it added, Alice’s stays');
  // touches
  let s = r.state;
  s = applyAction(s, { action: 'log', id, kind: 'birthday', via: 'skip', y: 2026 }, T0).state;
  s = applyAction(s, { action: 'log', id, kind: 'birthday', via: 'card', y: 2026, date: '2026-12-17' }, T0).state;
  eq(s.c[id].t, [{ d: '2026-12-17', k: 'birthday', v: 'card', y: 2026 }], 'a second mark on the same birthday replaces the first (skipped, then a card sent)');
  s = applyAction(s, { action: 'log', id, kind: 'birthday', via: 'call', y: 2025, date: '2025-03-14' }, T0).state;
  eq(s.c[id].t.length, 2, 'last year’s birthday is its own mark');
  throws(() => applyAction(s, { action: 'log', id, kind: 'birthday', via: 'card', y: 2024 }, T0), /which year/, 'a birthday more than a year away from now is refused');
  throws(() => applyAction(s, { action: 'log', id, kind: 'birthday', via: 'card' }, T0), /which year/, 'a birthday mark needs its year');
  throws(() => applyAction(s, { action: 'log', id, kind: 'checkin', via: 'skip' }, T0), /only a birthday or an anniversary/, 'a check-in can’t be skipped');
  throws(() => applyAction(s, { action: 'log', id, kind: 'checkin', via: 'fax' }, T0), /how you were in touch/, 'an unknown way is refused');
  throws(() => applyAction(s, { action: 'log', id, kind: 'party', via: 'call' }, T0), /what the touch was for/, 'an unknown kind is refused');
  throws(() => applyAction(s, { action: 'log', id, kind: 'checkin', via: 'call', date: '2026-12-19' }, T0), /future/, 'a touch can’t be in the future');
  s = applyAction(s, { action: 'log', id, kind: 'checkin', via: 'call', date: '2026-06-01', y: 2026 }, T0).state;
  eq(s.c[id].t.find(e => e.k === 'checkin'), { d: '2026-06-01', k: 'checkin', v: 'call' }, 'a check-in keeps no year');
  const was = JSON.parse(JSON.stringify(s.c[id]));
  const i = s.c[id].t.findIndex(e => e.k === 'checkin');
  const removed = applyAction(s, { action: 'remove', id, i }, T0).state;
  ok(!removed.c[id].t.some(e => e.k === 'checkin') && removed.c[id].b === '03-14', 'Remove takes one touch off, the birthday stays');
  eq(applyAction(removed, { action: 'restore', id, rec: was }, T0).state.c[id], was, 'Undo puts the record back as it was');
  ok(!applyAction(s, { action: 'restore', id, rec: null }, T0).state.c[id], 'restoring nothing removes the client');
  throws(() => applyAction(s, { action: 'remove', id, i: 9 }, T0), /nothing to remove/, 'removing what isn’t there is refused');
  // the log is capped, the newest kept
  let big = s;
  for (let k = 0; k < MAX_LOG + 5; k++) big = applyAction(big, { action: 'log', id, kind: 'other', via: 'text', date: `2026-0${1 + (k % 9)}-${String(1 + (k % 28)).padStart(2, '0')}` }, T0).state;
  eq(big.c[id].t.length, MAX_LOG, `a client keeps at most ${MAX_LOG} touches`);
  // templates: only a changed one is kept
  let t = applyAction(s, { action: 'template', kind: 'birthday', text: '  Happy <b>birthday</b>, {first}!  ' }, T0).state;
  eq(t.tpl, { birthday: 'Happy b birthday /b , {first}!' }, 'a template is trimmed, with no markup');
  t = applyAction(t, { action: 'template', kind: 'birthday', text: DEFAULT_TPL.birthday }, T0).state;
  ok(!t.tpl, 'the default again: nothing kept');
  throws(() => applyAction(s, { action: 'template', kind: 'holiday', text: 'x' }, T0), /unknown message/, 'an unknown template is refused');
  throws(() => applyAction(s, { action: 'nope' }, T0), /client|unknown/, 'an unknown action is refused');
  // junk from an older build is dropped on read
  eq(sanitizeState({ c: { [id]: { b: '02-31', t: [{ d: '2026-01-01', k: 'checkin', v: 'skip' }, { d: 'x' }] }, bad: { b: '01-01' } }, tpl: { birthday: 7, x: 'y' } }),
    { c: {} }, 'a bad birthday, a skipped check-in, a bad date, a bad id and a bad template are dropped');
  eq(sanitizeState({ c: { ['__proto__']: { b: '01-01' } } }), { c: {} }, 'no prototype keys');
}

// ---- a note on a touch (what was said on a call, Call mode's Reached) ----
{
  const id = clientId('SAMPLE, ALICE');
  let s = applyAction(null, { action: 'log', id, kind: 'checkin', via: 'call', note: '  Asked about <b>dental</b>;\n call back in Jan  ' }, T0).state;
  eq(s.c[id].t, [{ d: T0, k: 'checkin', v: 'call', n: 'Asked about b dental /b ; call back in Jan' }], 'the note is kept on the touch: one line, trimmed, no markup');
  s = applyAction(s, { action: 'log', id, kind: 'other', via: 'text', note: '   ' }, T0).state;
  ok(!('n' in s.c[id].t[1]), 'a blank note is no note');
  const long = applyAction(null, { action: 'log', id, kind: 'checkin', via: 'call', note: 'x'.repeat(500) }, T0).state.c[id].t[0].n;
  ok(long.length === K.NOTE_MAX && K.NOTE_MAX === 140, `a note is one short line (${K.NOTE_MAX} characters at most)`);
  throws(() => applyAction(null, { action: 'log', id, kind: 'checkin', via: 'call', note: 5 }, T0), /a note is text/, 'a note that is not text is refused');
  // Undo (restore) keeps the note; a saved state keeps it; a junk one is tidied
  const was = JSON.parse(JSON.stringify(s.c[id]));
  eq(applyAction(applyAction(s, { action: 'remove', id, i: 0 }, T0).state, { action: 'restore', id, rec: was }, T0).state.c[id], was, 'Undo puts the note back with its touch');
  eq(sanitizeState({ c: { [id]: { t: [{ d: T0, k: 'checkin', v: 'call', n: 7 }, { d: T0, k: 'other', v: 'call', n: ' a  b ' }] } } }).c[id].t,
    [{ d: T0, k: 'checkin', v: 'call' }, { d: T0, k: 'other', v: 'call', n: 'a b' }], 'a saved note that is not text is dropped; one that is gets tidied');
}

// ---- the book ----
// Policies as aggregate's lifecycle rows. TODAY is Friday, Dec 18, 2026.
const TODAY = '2026-12-18';
// Residual: $20 a payment, 13 monthly payments over the last year ($240 a year) unless a policy says otherwise.
const pol = (client, family, o) => Object.assign({ client, family, carrier: 'Carrier A', status: 'Yes', firstAdvance: '2023-03-10', firstResidual: '2025-12-11',
  lastResidual: '2026-12-11', residual: 260, residualPayments: 13, hasChargeback: false, loss_type: null }, o || {});
const POLS = [
  // with you since Dec 20, 2021 (its first initial commission): 5 years on Sunday
  pol('ADAMS, ALICE', 'Medicare Advantage', { firstAdvance: '2021-12-20', residual: 650 }),
  pol('ADAMS, ALICE', 'Dental / Vision', { firstAdvance: '2023-03-10', carrier: 'Carrier B' }),
  // a policy written before the statements begin (residual only): when Bob became a client can't be known
  pol('BAKER, BOB', 'Med Supp', { firstAdvance: null, firstResidual: '2019-05-01' }),
  pol('BAKER, BOB', 'Dental / Vision', { firstAdvance: '2024-02-01' }),
  pol('CRUZ, CARLA', 'Part D (PDP)', { firstAdvance: '2025-12-10' }),
  pol('DIAZ, DAN', 'Medicare Advantage', { hasChargeback: true, loss_type: 'chargeback' }),   // gone: not listed
  pol('EVANS, EVE', 'Med Supp', { firstAdvance: '2022-06-01' }),
  pol('FOX, FRED', 'Life / Final Expense', { firstAdvance: '2024-01-05' }),
];
const A = clientId('ADAMS, ALICE'), B = clientId('BAKER, BOB'), C = clientId('CRUZ, CARLA'), E = clientId('EVANS, EVE'), F = clientId('FOX, FRED');
const build = (state, extra) => buildTouch(state, POLS, Object.assign({ today: TODAY, asOf: '2026-12-11' }, extra || {}));
const set = (st, id, b) => applyAction(st, { action: 'birthday', id, b }, TODAY).state;
{
  // the client's history shows each touch's note; last_note is the newest touch with one
  let s = applyAction(null, { action: 'log', id: A, kind: 'checkin', via: 'call', date: '2026-10-02', note: 'Happy with the plan' }, TODAY).state;
  s = applyAction(s, { action: 'log', id: A, kind: 'other', via: 'text', date: '2026-11-20' }, TODAY).state;
  s = applyAction(s, { action: 'log', id: A, kind: 'checkin', via: 'call', date: '2026-12-01', note: 'Wants a dental quote' }, TODAY).state;
  s = applyAction(s, { action: 'log', id: A, kind: 'other', via: 'email', date: '2026-11-25' }, TODAY).state;
  const a = build(s).clients.find(c => c.id === A);
  eq(a.history.map(h => [h.d, h.v, h.n]), [['2026-12-01', 'call', 'Wants a dental quote'], ['2026-11-25', 'email', null], ['2026-11-20', 'text', null], ['2026-10-02', 'call', 'Happy with the plan']], 'newest first, each with its note (or none)');
  eq(a.last_note, { d: '2026-12-01', n: 'Wants a dental quote', v: 'call' }, 'the newest note');
  eq(build(null).clients.find(c => c.id === A).last_note, null, 'no note: null');
}
{
  const D0 = build(null);
  eq(D0.clients.map(c => c.client), ['ADAMS, ALICE', 'BAKER, BOB', 'CRUZ, CARLA', 'EVANS, EVE', 'FOX, FRED'], 'every client with a policy in force, by name; a charged-back one is not');
  const a = D0.clients[0], b = D0.clients[1];
  eq([a.since, a.years, a.first, a.name, a.lines, a.policies], ['2021-12-20', 4, 'Alice', 'Alice Adams', ['Medicare Advantage', 'Dental / Vision'], 2],
    'Alice: with you since her first initial commission, 4 full years (5 on Sunday), her lines');
  eq([b.since, b.years], [null, null], 'Bob: a policy from before the statements, so no client anniversary');
  eq(a.residual_year, 600 + 240, 'residual a year: $50 and $20 a month, 13 payments in the last year: $600 + $240');
  const ann = D0.upcoming.filter(o => o.kind === 'anniv').map(o => [o.client, o.date, o.in, o.years]);
  eq(ann, [['ADAMS, ALICE', '2026-12-20', 2, 5], ['CRUZ, CARLA', '2026-12-10', -8, 1], ['FOX, FRED', '2027-01-05', 18, 3]].sort((x, y) => (x[1] < y[1] ? -1 : 1)),
    'client anniversaries from 14 days back to 90 ahead: Carla 1 year (missed 8 days ago), Alice 5 years on Sunday, Fred 3 years in January; Eve’s (June) is too far off');
  const alice = D0.upcoming.find(o => o.client === 'ADAMS, ALICE');
  ok(alice.msg.startsWith("Alice, it's been 5 years since you became my client."), 'the anniversary message is filled in: ' + alice.msg.slice(0, 60));
  eq(D0.upcoming.find(o => o.client === 'CRUZ, CARLA').missed, true, 'an anniversary gone by unmarked is missed');
  // quiet: no touch for a year (a new policy counts as one)
  eq(D0.clients.map(c => [c.client, c.last_touch, c.last_how, c.quiet]), [
    ['ADAMS, ALICE', '2023-03-10', 'sale', true], ['BAKER, BOB', '2024-02-01', 'sale', true], ['CRUZ, CARLA', '2025-12-10', 'sale', true],
    ['EVANS, EVE', '2022-06-01', 'sale', true], ['FOX, FRED', '2024-01-05', 'sale', true]], 'the last touch is the newest policy written; every one more than a year ago');
  eq(D0.clients.find(c => c.client === 'CRUZ, CARLA').quiet_days, 373, 'Carla: 373 days since her policy (Dec 10, 2025)');
  eq([D0.totals.clients, D0.totals.reached, D0.totals.quiet, D0.totals.reached_pct, D0.totals.with_birthday, D0.totals.known_since], [5, 0, 5, 0, 0, 4], 'the counts');
  ok(D0.clients[0].msg_checkin.startsWith("Hi Alice, it's been a while"), 'a check-in message for each client');
}
{
  // birthdays: today, this week, missed, across the new year, on the edges of the window, and Feb 29
  let st = null;
  st = set(st, A, '12-18');   // today
  st = set(st, B, '12-10');   // 8 days ago: missed
  st = set(st, C, '01-05');   // next year
  st = set(st, E, '12-04');   // 14 days ago: the last day it's listed
  st = set(st, F, '03-18');   // 90 days ahead: the last day listed
  let D = build(st);
  const bd = D.upcoming.filter(o => o.kind === 'birthday').map(o => [o.client, o.date, o.y, o.in, o.status, o.missed]);
  eq(bd, [['EVANS, EVE', '2026-12-04', 2026, -14, 'open', true], ['BAKER, BOB', '2026-12-10', 2026, -8, 'open', true], ['ADAMS, ALICE', '2026-12-18', 2026, 0, 'open', false],
    ['CRUZ, CARLA', '2027-01-05', 2027, 18, 'open', false], ['FOX, FRED', '2027-03-18', 2027, 90, 'open', false]], 'birthdays in date order, each with its year and days from today');
  eq(build(set(st, F, '03-19')).upcoming.filter(o => o.client === 'FOX, FRED' && o.kind === 'birthday').length, 0, '91 days ahead: not yet');
  eq(build(set(st, E, '12-03')).upcoming.filter(o => o.client === 'EVANS, EVE' && o.kind === 'birthday').length, 0, '15 days ago: off the list');
  eq(D.clients.find(c => c.client === 'BAKER, BOB').birthday_next, '2027-12-10', 'a birthday gone by: the next one is next year');
  eq(buildTouch(set(null, C, '02-29'), POLS, { today: '2027-02-27' }).upcoming.filter(o => o.kind === 'birthday').map(o => [o.date, o.in]), [['2027-02-28', 1]], 'a Feb 29 birthday on Feb 28 in 2027');
  ok(D.upcoming.find(o => o.client === 'ADAMS, ALICE' && o.kind === 'birthday').msg.startsWith('Happy birthday, Alice!'), 'the birthday message, with her first name');
  // totals: today, the week (0 to 7 days), 30 days, missed
  eq([D.totals.today, D.totals.week, D.totals.week_birthdays, D.totals.week_anniv, D.totals.month, D.totals.missed, D.totals.with_birthday],
    [1, 2, 1, 1, 4, 3, 5], 'today 1; this week Alice’s birthday and her anniversary; 30 days adds Carla and Fred (Jan 5); missed: Eve, Bob and Carla’s anniversary');
  // marks: done, skipped; Home and the counts follow
  st = applyAction(st, { action: 'log', id: A, kind: 'birthday', via: 'card', y: 2026, date: '2026-12-16' }, TODAY).state;
  st = applyAction(st, { action: 'log', id: B, kind: 'birthday', via: 'skip', y: 2026 }, TODAY).state;
  D = build(st);
  const a = D.upcoming.find(o => o.client === 'ADAMS, ALICE' && o.kind === 'birthday'), b = D.upcoming.find(o => o.client === 'BAKER, BOB' && o.kind === 'birthday');
  eq([a.status, a.done, b.status, b.missed], ['done', { d: '2026-12-16', v: 'card', label: 'Card sent' }, 'skipped', false], 'a card sent; a birthday skipped is not missed');
  eq([D.totals.today, D.totals.week, D.totals.missed, D.totals.done, D.totals.skipped], [0, 1, 2, 1, 1], 'the counts leave the marked ones out');
  // the card is a touch: Alice is in touch now; a skip is not one
  eq([D.clients.find(c => c.client === 'ADAMS, ALICE').quiet, D.clients.find(c => c.client === 'ADAMS, ALICE').last_how, D.clients.find(c => c.client === 'BAKER, BOB').quiet], [false, 'card', true],
    'a card sent puts a client in touch; a skip doesn’t');
  eq([D.totals.touches_year, D.totals.by_via.card, D.totals.reached], [1, 1, 1], 'one touch this year, by card');
  // Home: the week first (soonest), then the week's missed (latest first), four at most
  eq(D.home.rows.map(r => [r.client, r.kind, r.tag]), [['ADAMS, ALICE', 'anniv', 'In 2 days']], 'Home: Alice’s anniversary on Sunday (her birthday card is sent; Carla’s anniversary was missed more than a week ago)');
  eq(D.home.title, '1 client anniversary this week', 'Home’s title');
  eq(D.home.top, 'In touch with 1 of 5 clients in the last year', 'Home’s line');
  // a missed one inside the week shows after the week's
  const D2 = build(set(st, F, '12-15'));
  eq(D2.home.rows.map(r => [r.client, r.tag, r.text]), [['ADAMS, ALICE', 'In 2 days', '5 years with you on Dec 20'], ['FOX, FRED', 'Missed', 'Birthday was Dec 15: a belated card']], 'a birthday missed 3 days ago, after the week’s');
  eq(D2.home.top, 'In touch with 1 of 5 clients in the last year · 1 missed', 'and the line says one was missed');
  // nothing open this week: no Home card
  const D3 = build(applyAction(null, { action: 'log', id: A, kind: 'anniv', via: 'call', y: 2026 }, TODAY).state);
  eq(D3.home, null, 'with the week’s one anniversary done, Home has no card');
}
{
  // touches from Annual reviews: a review that reached the client counts, a "no answer" doesn't
  let rv = reviewLog(null, { action: 'log', client: 'EVANS, EVE', outcome: 'kept', date: '2026-03-01' }, TODAY).state;
  rv = reviewLog(rv, { action: 'log', client: 'FOX, FRED', outcome: 'noanswer', date: '2026-11-01' }, TODAY).state;
  const D = build(null, { reviews: rv });
  const eve = D.clients.find(c => c.client === 'EVANS, EVE'), fred = D.clients.find(c => c.client === 'FOX, FRED');
  eq([eve.last_touch, eve.last_how, eve.quiet, eve.quiet_days], ['2026-03-01', 'review', false, 292], 'Eve’s annual review in March is her last touch');
  eq([fred.last_touch, fred.quiet], ['2024-01-05', true], 'Fred didn’t answer: still not in touch');
  // a touch a year and a day ago is not enough; 365 days ago still counts... exactly a year is the edge
  const st = applyAction(null, { action: 'log', id: F, kind: 'checkin', via: 'call', date: '2025-12-18' }, TODAY).state;
  eq(build(st).clients.find(c => c.client === 'FOX, FRED').quiet, true, 'a call exactly a year ago: due again');
  const st2 = applyAction(null, { action: 'log', id: F, kind: 'checkin', via: 'call', date: '2025-12-19' }, TODAY).state;
  eq(build(st2).clients.find(c => c.client === 'FOX, FRED').quiet, false, '364 days ago: still in touch');
  // Bob's Supplement: 13 payments of $20 spread from May 2019 to Dec 2026 (one every 231.75 days): 1.575 a year, $31.50
  eq(build(st2).totals.residual_quiet, 840 + 240 + 31.5 + 240 + 240, 'residual a year of the clients not in touch: Alice $840, Bob $271.50, Carla $240, Eve $240 (Fred is in touch)');
}
{
  // the year ahead: birthdays and anniversaries per month, from this month
  let st = set(null, A, '12-30'); st = set(st, B, '01-02'); st = set(st, C, '01-20');
  const M = build(st).months;
  eq(M.length, 12, 'twelve months');
  eq(M.slice(0, 3).map(m => [m.month, m.label, m.birthdays, m.anniv, m.now]), [['2026-12', 'Dec', 1, 2, true], ['2027-01', 'Jan', 2, 1, false], ['2027-02', 'Feb', 0, 0, false]],
    'December: Alice’s birthday, Alice’s and Carla’s anniversaries; January: two birthdays and Fred’s anniversary');
  eq(M.reduce((s, m) => s + m.anniv, 0), 4, 'each of the four clients with a known start has one anniversary in the year ahead (Eve’s in June)');
  // a client who started this month has no anniversary until next year
  const M2 = buildTouch(null, [pol('NEW, NINA', 'Medicare Advantage', { firstAdvance: '2026-12-04', firstResidual: null, status: 'No Residual', residual: 0, residualPayments: 0 })], { today: TODAY }).months;
  eq([M2[0].anniv, M2.reduce((s, m) => s + m.anniv, 0)], [0, 0], 'a client written this month: no anniversary in the year ahead');
}
{
  // templates: the agent's words, filled for each client
  const st = applyAction(null, { action: 'template', kind: 'anniv', text: 'Thank you, {first}: {years} together since {since}!' }, TODAY).state;
  const D = build(st);
  eq(D.upcoming.find(o => o.client === 'ADAMS, ALICE').msg, 'Thank you, Alice: 5 years together since December 2021!', 'the anniversary message in the agent’s words');
  eq(D.templates.birthday, DEFAULT_TPL.birthday, 'the others stay the default');
  eq(D.default_templates.anniv, DEFAULT_TPL.anniv, 'the defaults travel with the data (for Reset)');
}
{
  // the demo book: something to show on every list
  const demo = (() => { try { return require('../docs/demo-data.js'); } catch (e) { return require('./fixtures/demo-book.js'); } })();
  const { buildSummary } = require('../aggregate.js');
  const S = buildSummary(demo.recs, Object.assign({ convention_level: 'Gold', touch: demo.DEMO_TOUCH, reviews: demo.DEMO_REVIEWS }, { profile: { touch: demo.DEMO_TOUCH, reviews: demo.DEMO_REVIEWS } })).touch;
  ok(S.clients.length > 50 && S.totals.with_birthday > 40 && S.totals.today >= 1 && S.totals.week >= 2 && S.totals.missed >= 1 && S.totals.done >= 1 && S.home, 'the demo book has birthdays today, this week, missed and sent, and a Home card');
  ok(S.upcoming.every(o => o.in >= -14 && o.in <= 90) && S.upcoming.every((o, i, a) => !i || a[i - 1].date <= o.date), 'the list is in date order, inside the window');
  ok(!JSON.stringify(demo.DEMO_TOUCH).match(/[A-Z]{3,}, [A-Z]/), 'no client name in the demo’s saved state');
}
// ---- phone numbers: Call and Text in one tap ----
eq(['(303) 555-1234', '303.555.1234', '303-555-1234', '3035551234', '+1 303 555 1234', '1 (303) 555-1234', '303-555-1234 ext 12', '303 555 1234 x9'].map(normPhone),
  Array(8).fill('3035551234'), 'a US number in any common form is its 10 digits (an extension dropped)');
eq(['555-1234', '103-555-1234', '303-155-1234', '2-303-555-1234', '303 555 12345', 'call 303 555 1234', '', null].map(normPhone), Array(8).fill(null),
  'no area code, an area code or exchange starting 0/1, a non-US 11 digits, too many digits or words: not a number');
eq([fmtPhone('3035551234'), telHref('3035551234'), smsHref('3035551234', 'Hi Alice, how are you? 50% & more'), smsHref('3035551234', '')],
  ['(303) 555-1234', 'tel:+13035551234', 'sms:+13035551234?&body=Hi%20Alice%2C%20how%20are%20you%3F%2050%25%20%26%20more', 'sms:+13035551234'],
  'shown as (303) 555-1234; Call is tel:+1…, Text is sms:+1… with the message written in (encoded)');
eq([fmtPhone('123'), telHref(''), smsHref(null, 'x')], ['', '', ''], 'no links for a number that isn’t one');
{
  let st = applyAction(null, { action: 'details', id: A, p: '(303) 555-1234' }, TODAY).state;
  eq(st, { c: { [A]: { p: '3035551234' } } }, 'a number alone is kept (as digits), by the coded id');
  st = applyAction(st, { action: 'details', id: A, b: '03-14' }, TODAY).state;
  eq(st.c[A], { b: '03-14', p: '3035551234' }, 'details: only the field sent changes (the number stays)');
  st = applyAction(st, { action: 'birthday', id: A, b: '' }, TODAY).state;
  eq(st.c[A], { p: '3035551234' }, 'Remove birthday keeps the number');
  throws(() => applyAction(st, { action: 'details', id: A, p: '555-1234' }, TODAY), /10 digits, with the area code/, 'a number without an area code is refused, with why');
  throws(() => applyAction(st, { action: 'details', id: A }, TODAY), /nothing to change/, 'details with nothing in it is refused');
  const both = applyAction(st, { action: 'birthday', id: A, b: '07-04', p: '720 555 0199' }, TODAY).state;
  eq(both.c[A], { b: '07-04', p: '7205550199' }, 'the birthday form saves both at once (one Undo)');
  ok(isEmptyState(applyAction(st, { action: 'details', id: A, p: '' }, TODAY).state), 'clearing the only number leaves nothing saved');
  eq(sanitizeState({ c: { [A]: { p: '1035551234' }, [B]: { p: '3035551234x' }, [C]: { p: 3035551234 }, [E]: { b: '01-02', p: '7205550199' } } }),
    { c: { [E]: { b: '01-02', p: '7205550199' } } }, 'a saved number that isn’t 10 US digits (as text) is dropped');
  const rest = applyAction(both, { action: 'restore', id: A, rec: { p: '3035551234' } }, TODAY).state;
  eq(rest.c[A], { p: '3035551234' }, 'Undo puts the number back with the record');
  // a number with a log: removing the last touch keeps the client (the number)
  let lg = applyAction(st, { action: 'log', id: A, kind: 'other', via: 'call' }, TODAY).state;
  lg = applyAction(lg, { action: 'remove', id: A, i: 0 }, TODAY).state;
  eq(lg.c[A], { p: '3035551234' }, 'taking off the last touch keeps the number');
  // a pasted list: numbers, birthdays, or both, counted once per client; Undo ('' each) takes them back off
  const L = applyAction(null, { action: 'birthdays', list: [{ id: A, b: '03-14', p: '3035551234' }, { id: B, p: '7205550199' }, { id: C, b: '02-29' }] }, TODAY);
  eq([L.n, L.state.c[A], L.state.c[B], L.state.c[C]], [3, { b: '03-14', p: '3035551234' }, { p: '7205550199' }, { b: '02-29' }], 'a list sets numbers and birthdays (3 clients changed)');
  const L2 = applyAction(L.state, { action: 'birthdays', list: [{ id: B, p: '(720) 555-0199' }, { id: C, p: '3035550000' }] }, TODAY);
  eq([L2.n, L2.state.c[C]], [1, { b: '02-29', p: '3035550000' }], 'the same number again is no change; a number alone keeps the birthday');
  const U = applyAction(L.state, { action: 'birthdays', list: [{ id: A, b: '', p: '' }, { id: B, p: '' }, { id: C, b: '' }] }, TODAY);
  ok(isEmptyState(U.state) && U.n === 3, 'Undo of the list clears what it set');
  throws(() => applyAction(null, { action: 'birthdays', list: [{ id: A, p: '12345' }] }, TODAY), /10 digits/, 'a bad number in a list is refused');
  // in the data: Call / Text on a client, on their birthday or anniversary (message written in), and on Home
  const ph = applyAction(applyAction(null, { action: 'birthdays', list: [{ id: A, p: '3035551234' }, { id: B, b: '12-19' }] }, TODAY).state,
    { action: 'details', id: B, p: '7205550199' }, TODAY).state;
  const D = build(ph), ca = D.clients.find(c => c.id === A), cc = D.clients.find(c => c.id === C);
  eq([ca.phone, ca.phone_fmt, ca.tel], ['3035551234', '(303) 555-1234', 'tel:+13035551234'], 'a client with a number: shown and callable');
  eq(ca.sms, 'sms:+13035551234?&body=' + encodeURIComponent(ca.msg_checkin), 'Text on a client carries the check-in message');
  eq([cc.phone, cc.tel, cc.sms], [null, null, null], 'no number: no links');
  const oa = D.upcoming.find(o => o.cid === A && o.kind === 'anniv'), ob = D.upcoming.find(o => o.cid === B && o.kind === 'birthday');
  eq([oa.tel, oa.sms], ['tel:+13035551234', 'sms:+13035551234?&body=' + encodeURIComponent(oa.msg)], 'Text on an anniversary carries that anniversary’s message');
  eq([ob.phone_fmt, ob.sms.endsWith(encodeURIComponent(ob.msg))], ['(720) 555-0199', true], 'and on a birthday, the birthday message');
  ok(D.upcoming.filter(o => o.cid === C).every(o => o.tel === null && o.sms === null), 'no number: the occasion has no links');
  const hr = D.home.rows.find(r => r.cid === A);
  eq([hr.tel, hr.sms], [oa.tel, oa.sms], 'Home’s row calls or texts too');
  eq(D.totals.with_phone, 2, 'numbers on file counted');
  eq(D.reach['ADAMS, ALICE'], { phone: '3035551234', phone_fmt: '(303) 555-1234', tel: 'tel:+13035551234', sms: 'sms:+13035551234' }, 'other pages reach a client by name: a plain text, no message');
  eq(Object.keys(D.reach).sort(), ['ADAMS, ALICE', 'BAKER, BOB'], 'only the clients with a number');
  const gone = applyAction(ph, { action: 'details', client: 'DIAZ, DAN', p: '7205550111' }, TODAY).state;
  const DG = build(gone);
  ok(!DG.clients.some(c => c.client === 'DIAZ, DAN') && DG.reach['DIAZ, DAN'] && DG.reach['DIAZ, DAN'].tel === 'tel:+17205550111', 'a client no longer in force keeps their number for a save call (Retention)');
  ok(!build(applyAction(null, { action: 'details', client: 'NOBODY, NED', p: '7205550112' }, TODAY).state).reach['NOBODY, NED'], 'a number for a name not on the statements reaches no page');
  ok(!JSON.stringify(ph).match(/ADAMS|ALICE|BAKER/), 'still no name in what’s saved');
}
// speed: a big book (thousands of clients) builds in well under a second
{
  const big = [];
  for (let i = 0; i < 6000; i++) big.push(pol(`CLIENT${i}, PERSON${i}`, i % 3 ? 'Medicare Advantage' : 'Med Supp', { firstAdvance: `20${String(15 + (i % 10)).padStart(2, '0')}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` }));
  const list = []; for (let i = 0; i < 3000; i++) list.push({ client: `CLIENT${i}, PERSON${i}`, b: `${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` });
  const st = applyAction(null, { action: 'birthdays', list }, TODAY).state;
  const { out: D, ms: took } = require('./fixtures/took.js').took(1500, () => buildTouch(st, big, { today: TODAY }));
  ok(D.clients.length === 6000 && D.totals.with_birthday === 3000 && took < 1500, `6,000 clients, 3,000 birthdays: built in ${took}ms`);
}
// saved or cancelled, the form goes back to where it was opened from, once; someone gone from the book just closes it
{
  const page = ['app.js', 'index.html'].map(f => path.join(__dirname, '..', f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const line = page.match(/function tcCloseForm\(\)\{[^\n]*\}\n/)[0], set = page.match(/ {2}_tcEdit=c\.id;( _tcBack=back\|\|null;)\n/), gone = page.match(/if\(_tcEdit&&[^\n]*!tcClient\(D,_tcEdit\)\)(\{[^\n]*?\})/);
  ok(set && gone, 'the form remembers where it was opened from');
  const went = new Function('went', `let _tcEdit='x',_tcBack=null;const $=()=>({}),tcSay=()=>{};${line}
    const open=back=>{${set[1]}}; open(()=>went.push('lists')); tcCloseForm(); tcCloseForm(); open(()=>went.push('newclients')); open(); tcCloseForm(); open(()=>went.push('gone')); ${gone[1]} return went;`)([]);
  assert.deepStrictEqual(went, ['lists']); n++;
}
console.log(`touch: ${n} checks passed`);
