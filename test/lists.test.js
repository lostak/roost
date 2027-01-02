'use strict';
// Call lists (lists.js and its page block, the same files in Roost and HiStak): who fits which rules, counted by hand and
// checked again by a second reading of every rule over the whole demo book; when a client comes back to a list; labels and
// "Do not call"; Undo; the days on the Agenda; and the page, on a phone and a computer. Browser parts are skipped where
// there's no Chromium (SWEEP_REQUIRED=1 makes them required). The page's own code is run, cut out of index.html or HiStak's
// app script. Synthetic data only. Run: node test/lists.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../lists.js');
const TC = require('../touch.js');
const { buildAgenda } = require('../agenda.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const bad = (f, re, m) => { assert.throws(f, re, m); n++; };
const ROOT = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'), has = f => fs.existsSync(path.join(ROOT, f));
const TODAY = '2026-12-28', id = TC.clientId;
const MA = 'Medicare Advantage', PDP = 'Part D (PDP)', MS = 'Med Supp', DV = 'Dental / Vision', LIFE = 'Life / Final Expense';
const pol = (client, policy, family, firstAdvance, o) => Object.assign({ client, policy, family, carrier: 'Humana', firstAdvance, firstResidual: firstAdvance, lastResidual: '2026-12-10', residual: 120, residualPayments: 1, status: 'Yes', advances: 300, hasChargeback: false, loss_type: null }, o);
const gone = { status: 'No', loss_type: 'lapse' };
// Six people: Ann has MA; Bo a supplement, a drug plan and dental; Cy a supplement since 2019; Di only dental, new; Ed left an
// MA plan; Flo left a life policy.
const POLS = [pol('ADAMS, ANN', 'A1', MA, '2024-05-02'), pol('BELL, BO', 'B1', MS, '2023-01-15', { carrier: 'Aetna', residual: 600 }), pol('BELL, BO', 'B2', PDP, '2023-01-20', { carrier: 'Wellcare' }), pol('BELL, BO', 'B3', DV, '2026-03-03', { carrier: 'Aetna' }),
  pol('COLE, CY', 'C1', MS, '2019-05-20', { residual: 240 }), pol('DUNN, DI', 'D1', DV, '2026-11-02', { residual: 10 }), pol('EVANS, ED', 'E1', MA, '2022-02-02', gone), pol('FOX, FLO', 'F1', LIFE, '2021-08-09', Object.assign({ carrier: 'Aetna' }, gone))];
const TOUCH = { c: { [id('ADAMS, ANN')]: { b: '05-09', p: '3035550101', t: [{ d: '2026-12-01', k: 'other', v: 'call' }] }, [id('BELL, BO')]: { p: '3035550102' }, [id('COLE, CY')]: { b: '01-30' }, [id('EVANS, ED')]: { b: '05-31', p: '3035550105', t: [{ d: '2026-10-05', k: 'other', v: 'call' }, { d: '2026-12-20', k: 'other', v: 'skip' }] } } };
const build = (state, pols, today) => {
  const t = today || TODAY, touch = TC.buildTouch(TOUCH, pols || POLS, { today: t, asOf: '2026-12-15', lists: state });
  return L.buildLists(state, pols || POLS, { today: t, touch, touchState: TOUCH, clientId: TC.clientId, plainName: TC.plainName, firstName: TC.firstName });
};
const D0 = build(null), P = D0.people, names = l => l.map(p => p.name.split(' ')[0]).join(' ');
const who = (r, D) => names((D || D0).people.filter(p => L.fits(p, L.sanitizeRules(r), TODAY)));

// ---- the people a rule asks about ----
eq(P.map(p => [p.name, p.on, p.l, p.c, p.n, p.y, p.s, p.u, p.pm, p.b, p.p]), [
  ['Ann Adams', true, ['ma'], ['Humana'], 1, P[0].y, '2024-05-02', '2026-12-01', [5], '05-09', '3035550101'],
  ['Bo Bell', true, ['pdp', 'ms', 'dv'], ['Aetna', 'Wellcare'], 3, P[1].y, '2023-01-15', '2026-03-03', [1, 3], null, '3035550102'],
  ['Cy Cole', true, ['ms'], ['Humana'], 1, P[2].y, '2019-05-20', '2019-05-20', [5], '01-30', null],
  ['Di Dunn', true, ['dv'], ['Humana'], 1, P[3].y, '2026-11-02', '2026-11-02', [11], null, null],
  ['Ed Evans', false, ['ma'], ['Humana'], 1, 0, '2022-02-02', '2026-10-05', [2], '05-31', '3035550105'],
  ['Flo Fox', false, ['life'], ['Aetna'], 1, 0, '2021-08-09', '2021-08-09', [8], null, null]], 'each client once, in force or not, with their lines, carriers, first day, last touch (not a skip) and number');

// ---- each rule, by hand ----
for (const [r, want, what] of [
  [{}, 'Ann Bo Cy Di', 'no rule: everyone in force'], [{ st: 'off' }, 'Ed Flo', 'who left'], [{ st: 'all' }, 'Ann Bo Cy Di Ed Flo', 'both'],
  [{ has: ['ma', 'pdp', 'ms'], not: ['dv'] }, 'Ann Cy', 'Medicare, no dental'], [{ has: ['dv'] }, 'Bo Di', 'dental'], [{ not: ['ma', 'pdp', 'ms'] }, 'Di', 'no Medicare'],
  [{ st: 'off', has: ['ma'] }, 'Ed', 'left an MA plan'], [{ car: ['Aetna'] }, 'Bo', 'a carrier'], [{ st: 'all', car: ['Aetna', 'Wellcare'] }, 'Bo Flo', 'any of the carriers'],
  [{ q: 3 }, 'Bo Cy', 'three months'], [{ q: 6 }, 'Bo Cy', 'six'], [{ q: 12 }, 'Cy', 'a year'], [{ st: 'off', q: 3 }, 'Flo', 'last spoken to in October: not yet three months'],
  [{ yr: 'new' }, 'Di', 'under a year'], [{ yr: '1' }, 'Ann Bo Cy', 'a year or more'], [{ yr: '3' }, 'Bo Cy', 'three'], [{ yr: '5' }, 'Cy', 'five'], [{ yr: '10' }, '', 'ten'],
  [{ bm: 5 }, 'Ann', 'birthday in May'], [{ bm: 1 }, 'Cy', 'in January'], [{ pm: 5 }, 'Ann Cy', 'a plan that started in May'], [{ pm: 1 }, 'Bo', 'in January'], [{ n: 'one' }, 'Ann Cy Di', 'one policy'], [{ n: 'more' }, 'Bo', 'two or more'],
  [{ ph: 'yes' }, 'Ann Bo', 'with a number'], [{ ph: 'no' }, 'Cy Di', 'without'], [{ has: ['ms'], yr: '5', ph: 'no' }, 'Cy', 'several rules at once'], [{ has: ['hosp'] }, '', 'no one']]) eq(who(r), want, what + ' ' + JSON.stringify(r));
eq([L.monthsBefore('2026-12-28', 3), L.monthsBefore('2026-05-31', 3), L.monthsBefore('2028-05-31', 3), L.monthsBefore('2026-01-15', 12), L.monthsBefore('2026-03-31', 1)], ['2026-09-28', '2026-02-28', '2028-02-29', '2025-01-15', '2026-02-28'], 'months back, into a shorter month');
{ // the day itself: three months to the day is three months
  const p = Object.assign({}, P[0], { u: '2026-09-28', s: '2023-12-28' });
  eq([L.fits(p, { q: 3 }, TODAY), L.fits(Object.assign({}, p, { u: '2026-09-29' }), { q: 3 }, TODAY), L.fits(p, { yr: '3' }, TODAY), L.fits(Object.assign({}, p, { s: '2023-12-29' }), { yr: '3' }, TODAY), L.fits(Object.assign({}, p, { s: '2025-12-28' }), { yr: 'new' }, TODAY)], [true, false, true, false, false], 'to the day'); }
eq([L.askedOnly(P[4]), L.askedOnly(P[5]), L.askedOnly(P[0])], [true, false, false], 'only someone who left MA or Part D has to have asked');

// ---- the rules in words, and only rules it knows ----
for (const [r, want] of [[{}, 'Every client with a policy in force'], [{ st: 'off' }, 'Clients who left'], [{ has: ['ma', 'pdp'], not: ['dv'], q: 12 }, 'Have Medicare Advantage or Part D, no dental or vision, not in touch for 12 months'],
  [{ st: 'off', has: ['life'], not: ['ann'] }, 'Clients who left: had life or final expense, never had an annuity'], [{ car: ['Humana', 'Aetna'], yr: '5', bm: 1, ph: 'yes' }, 'With Aetna or Humana, with you 5 years or more, birthday in January, with a phone number'],
  [{ lab: ['VIP'], nolab: ['Moved'], n: 'one', pm: 3, yr: '1' }, 'Only one policy, with you a year or more, a plan that started in March, labelled VIP, not labelled Moved']]) eq(L.describe(r), want, want);
eq(L.sanitizeRules({ st: 'on', has: ['ma', 'zz', 'ma'], not: ['ma', 'dv'], car: [' Aetna ', '', 5, 'Aetna'], q: 7, yr: 5, bm: 13, pm: 0, n: 'two', ph: true, lab: ['VIP', 'vip', 'Do not call'], nolab: ['VIP'], zz: 1, __proto__: { x: 1 } }),
  { has: ['ma'], not: ['dv'], car: ['Aetna'], yr: '5', lab: ['VIP'] }, 'anything else is dropped');

// ---- a list worked through ----
let st = null; const act = (o, day) => { const r = L.applyAction(st, o, day || TODAY); st = r.state; return r.id; };
const A = id('ADAMS, ANN'), B = id('BELL, BO'), C = id('COLE, CY');
const l1 = act({ action: 'save', n: '  Everyone  <b>', r: {}, m: L.DEFAULT_MSG });
eq(st, { l: [{ id: l1, n: 'Everyone b', r: {} }] }, 'a list is its name and its rules; the app’s own text isn’t stored');
const view = day => { const D = build(st, null, day), w = L.work(D.lists[0], D.people, D.today); return w.rows.map(r => `${r.p.f} ${r.status}${r.due ? ' ' + r.due.slice(5) : ''}`).join(', ') + ` | ${w.call}/${w.wait}/${w.done} ${w.no_phone}`; };
eq(view(), 'Bo call, Cy call, Ann call, Di call | 4/0/0 2', 'most residual a year first');
act({ action: 'log', id: l1, c: B, o: 'vm' }); act({ action: 'log', id: l1, c: C, o: 'na' }); act({ action: 'log', id: l1, c: A, o: 'cb', on: '2027-01-05', n: ' After  her trip ' });
eq(view(), 'Cy wait 12-29, Bo wait 12-31, Ann wait 01-05, Di call | 1/3/0 1'.replace(/^(.*), (Di call)/, '$2, $1'), 'no answer: tomorrow; a voicemail: three days; a call back: its day');
eq(view('2026-12-29'), 'Cy call 12-29, Di call, Bo wait 12-31, Ann wait 01-05 | 2/2/0 2', 'back the next day, before the ones not called yet');
eq(view('2027-01-05'), 'Ann call 01-05, Cy call 12-29, Bo call 12-31, Di call | 4/0/0 2', 'a call back comes first');
act({ action: 'log', id: l1, c: id('DUNN, DI'), o: 'tx' }); eq(view('2027-01-01').includes('Di wait 01-02'), true, 'texted: five days'); eq(view('2027-01-02').includes('Di call 01-02'), true, '... then back');
act({ action: 'log', id: l1, c: A, o: 'ok', n: 'Quote' }, '2027-01-05'); act({ action: 'log', id: l1, c: B, o: 'no' }, '2027-01-04');
eq(view('2027-01-05'), 'Cy call 12-29, Di call 01-02, Ann done, Bo done | 2/0/2 2', 'done with, the latest first');
{ const D = build(st, null, '2027-01-05'), w = L.work(D.lists[0], D.people, D.today), say = f => L.say(w.rows.find(r => r.p.f === f), D.today);
  eq([say('Ann'), say('Bo'), say('Cy'), L.say(L.work(build(st).lists[0], build(st).people, TODAY).rows.find(r => r.p.f === 'Cy'), TODAY)], ['Reached Jan 5: Quote', 'Not interested Jan 4', 'No answer Dec 28, call again now', 'No answer Dec 28, call again tomorrow'], 'where each one stands, in words'); }
{ // someone worked stays when they stop fitting: a list of people not heard from doesn't empty itself
  let s = L.applyAction(null, { action: 'save', n: 'Quiet', r: { q: 12 } }, TODAY); const q = s.id; s = L.applyAction(s.state, { action: 'log', id: q, c: C, o: 'ok' }, TODAY).state;
  const D = build(s), cy = D.people.find(p => p.f === 'Cy'), w = L.work(D.lists[0], D.people, TODAY);
  eq([cy.u, L.fits(cy, { q: 12 }, TODAY), w.rows.map(r => r.p.f + ' ' + r.status)], [TODAY, false, ['Cy done']], 'reached here is in touch, and still counted as done here');
  const t = TC.buildTouch(TOUCH, POLS, { today: TODAY, asOf: '2026-12-15', lists: s }).clients.find(c => c.client === 'COLE, CY');
  eq([t.last_touch, t.last_how, t.quiet], [TODAY, 'call', false], 'Keep in touch counts the call');
  eq(L.contacts({ l: [{ id: 'laaaaaaaa', n: 'x', r: {}, t: { [A]: [{ d: '2026-12-01', o: 'ok' }, { d: '2026-12-20', o: 'vm' }], [B]: [{ d: '2026-12-02', o: 'tx' }], [C]: [{ d: '2026-12-03', o: 'na' }] } }] }), { [A]: { d: '2026-12-01', v: 'call' }, [B]: { d: '2026-12-02', v: 'text' } }, 'a voicemail or no answer isn’t a contact');
}

// ---- labels ----
act({ action: 'labels', c: C, g: ['VIP', 'vip', ' Spanish  speaker '] }); act({ action: 'labels', c: B, g: ['vip', 'DO NOT CALL'] });
eq(st.g, { [C]: ['VIP', 'Spanish speaker'], [B]: ['VIP', 'Do not call'] }, 'one spelling for a label, once');
{ const D = build(st); eq([D.labels, D.no_call, who({ lab: ['VIP'] }, D), who({ nolab: ['vip'] }, D), who({}, D)], [[{ g: 'Do not call', n: 1 }, { g: 'Spanish speaker', n: 1 }, { g: 'VIP', n: 2 }], ['BELL, BO'], 'Cy', 'Ann Di', 'Ann Cy Di'], 'labels as rules; Do not call is off every list'); }
{ let s = L.applyAction(st, { action: 'log', id: l1, c: B, o: 'vm' }, '2027-01-05').state; const D = build(s, null, '2027-01-10'), w = L.work(D.lists[0], D.people, D.today); ok(!w.rows.some(r => r.p.f === 'Bo'), '... even with a try waiting'); }
act({ action: 'labels', c: C, g: [] }); act({ action: 'labels', c: B, g: [] }); eq('g' in st, false, 'none left: nothing kept');

// ---- changed, started again, deleted, Undo ----
act({ action: 'save', id: l1, n: 'Everyone', r: { ph: 'yes' }, m: 'Hi {first}' }); ok(st.l[0].t && st.l[0].m === 'Hi {first}', 'changing the rules keeps the calls');
const was = JSON.stringify(st.l[0]); act({ action: 'again', id: l1 }); eq('t' in st.l[0], false, 'from the top'); act({ action: 'undo' }); eq(JSON.stringify(st.l[0]), was, 'Undo');
const l2 = act({ action: 'save', n: 'Second', r: {} }); act({ action: 'delete', id: l1 }); eq(st.l.map(l => l.id), [l2], 'deleted'); act({ action: 'undo' }); eq([st.l.map(l => l.id), JSON.stringify(st.l[0]), 'u' in st], [[l1, l2], was, false], 'Undo puts it back in its place with its calls');
act({ action: 'person', id: l1, c: A, t: null }); ok(!(A in st.l[0].t), 'one client’s log put back to nothing');
for (const [o, re] of [[{}, /unknown action/], [{ action: 'save', n: ' ' }, /a name/], [{ action: 'save', n: 'second' }, /has that name/], [{ action: 'save', id: 'lzzzzzzzz', n: 'X' }, /is gone/], [{ action: 'log', id: l1, c: 'ADAMS, ANN', o: 'ok' }, /pick a client/], [{ action: 'log', id: l1, c: A, o: 'zz' }, /how it went/],
  [{ action: 'log', id: l1, c: A, o: 'cb' }, /from today/], [{ action: 'log', id: l1, c: A, o: 'cb', on: '2026-12-27' }, /from today/], [{ action: 'log', id: l1, c: A, o: 'cb', on: '2028-12-28' }, /from today/], [{ action: 'labels', c: A, g: 'VIP' }, /a list/], [{ action: 'labels', c: A, g: [1, 2, 3, 4, 5, 6, 7].map(x => 'L' + x) }, /at most 6/], [{ action: 'undo' }, /nothing to undo/], [{ action: 'again', id: l2 }, /no one/]]) bad(() => L.applyAction(st, o, TODAY), re, JSON.stringify(o));
ok(!/adams|bell|cole/i.test(JSON.stringify(st)), 'no client’s name is saved');
eq([L.sanitizeState(null), L.sanitizeState({ l: 'x', g: [], u: 1 }), L.sanitizeState({ l: [{ id: 'bad' }, null], g: { nope: ['x'], [A]: 'x' }, u: { k: 'list', l: {} } })], [{ l: [] }, { l: [] }, { l: [] }], 'broken saves start clean');
eq(L.sanitizeState(JSON.parse(JSON.stringify(st))), st, 'a good save is unchanged'); eq([L.isEmptyState(null), L.isEmptyState({ l: [] }), L.isEmptyState(st)], [true, true, false], 'empty or not');
{ let s = null; for (let i = 0; i < L.MAX_LISTS; i++) s = L.applyAction(s, { action: 'save', n: 'List ' + i }, TODAY).state; eq(new Set(s.l.map(l => l.id)).size, L.MAX_LISTS, 'an id each'); bad(() => L.applyAction(s, { action: 'save', n: 'One more' }, TODAY), /at most 30/, 'a limit'); }

// ---- the text ----
eq([L.fillMsg('Hi {first}, {NAME}!  ', P[0]), L.fillMsg('', P[1]).slice(0, 7), L.telOf(P[0]), L.smsOf('Hi {first} & co', P[0]), L.smsOf('x', P[2]), L.fmtPhone('3035550101')], ['Hi Ann, Ann Adams!', 'Hi Bo, ', 'tel:+13035550101', 'sms:+13035550101?&body=Hi%20Ann%20%26%20co', '', '(303) 555-0101'], 'filled in, and ready for the phone');
ok(!L.STARTERS.some(s => /switch|enroll|open enrollment|another plan/i.test(s.m + s.n)) && !L.STARTERS.some(s => s.r.st), 'no starter brings up switching plans or picks people who left');
// the wishes come in their own weeks only, first in the row, to people with a number
{ const pol = [{ client: 'DEMO, ANA', family: 'Med Supp', carrier: 'A', firstAdvance: '2024-01-10', status: 'Active' }], at = today => { const T = { clients: [{ client: 'DEMO, ANA', id: 'aaaaaaaaaaaa', name: 'Ana Demo', first: 'Ana', lines: ['Med Supp'], carriers: ['A'], policies: 1 }], reach: { 'DEMO, ANA': { phone: '3035550123' } } };
    return L.buildLists({}, pol, { today, touch: T, clientId: () => 'aaaaaaaaaaaa', plainName: x => x, firstName: () => 'Ana' }).starters.map(x => x.n).filter(x => /^Happy/.test(x)); };
  for (const [d, want] of [['2026-11-17', []], ['2026-11-18', ['Happy Thanksgiving']], ['2026-11-28', ['Happy Thanksgiving']], ['2026-12-09', []], ['2026-12-10', ['Happy holidays']], ['2026-12-25', ['Happy holidays']], ['2026-12-26', ['Happy New Year']], ['2027-01-15', ['Happy New Year']], ['2027-01-16', []], ['2027-07-01', []]]) eq(at(d), want, d);
  ok(L.STARTERS.filter(x => x.w).every(x => x.r.ph === 'yes' && !/medicare|plan|call me|quote/i.test(x.m)), 'a wish sells nothing'); }

// ---- the Agenda ----
{ let s = L.applyAction(null, { action: 'save', n: 'Dental' }, TODAY); const lid = s.id; s = L.applyAction(s.state, { action: 'log', id: lid, c: A, o: 'cb', on: '2027-01-05', n: 'After her trip' }, TODAY).state; s = L.applyAction(s, { action: 'log', id: lid, c: B, o: 'vm' }, TODAY).state;
  const ag = (x, day) => buildAgenda({ lists: build(x, null, day) }, { today: day || TODAY }).items.filter(i => i.kind === 'list').map(i => [i.date, i.task, i.title, i.detail, i.view]);
  eq(ag(s), [['2027-01-05', true, 'Call Ann Adams back', 'Dental: After her trip', 'lists']], 'a promised call is on its day; a voicemail isn’t a promise'); eq(ag(s, '2027-01-08').length, 1, 'late: still there');
  eq(ag(L.applyAction(s, { action: 'log', id: lid, c: A, o: 'ok' }, '2027-01-05').state), [], 'called: off it'); }

// ---- the app's own summary: every rule over the demo book, read a second way ----
{
  const { buildSummary } = require('../aggregate.js'), demo = require(path.join(ROOT, has('docs/demo-data.js') ? 'docs/demo-data.js' : 'test/fixtures/demo-book.js'));
  const all = {}; for (const k of Object.keys(demo)) if (/^DEMO_/.test(k)) all[k.slice(5).toLowerCase()] = demo[k];
  // the demo book is written around the day it's opened, so that day is the test's today: any other date only fits for a day
  const now = new Date(), today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10), lastYear = (today.slice(0, 4) - 1) + today.slice(4);
  const S = buildSummary(demo.recs, Object.assign({ convention_level: 'Gold', today }, all, { profile: all })), D = S.lists, T = S.touch, live = new Map(T.clients.map(c => [c.client, c]));
  eq([D.people.length, new Set(D.people.map(p => p.id)).size], [S.clients.list.length, S.clients.list.length], 'everyone on the Clients page, once');
  eq(D.people.filter(p => p.on).map(p => p.client).sort(), T.clients.map(c => c.client).sort(), 'in force: the same people as Keep in touch');
  const G = all.lists.g, F = { ma: MA, pdp: PDP, ms: MS, dv: DV, hosp: 'Hospital / Supplemental', life: LIFE, ann: 'Annuity' }, inForce = [...live.values()], dnc = c => (G[c.id] || []).includes('Do not call');
  const same = (r, want, what) => eq(D.people.filter(p => L.fits(p, r, D.today)).map(p => p.client).sort(), inForce.filter(c => !dnc(c) && want(c)).map(c => c.client).sort(), what);
  for (const k of Object.keys(F)) { same({ has: [k] }, c => c.lines.includes(F[k]), 'has ' + k); same({ not: [k] }, c => !c.lines.includes(F[k]), 'not ' + k); }
  for (const c0 of D.carriers) same({ car: [c0] }, c => c.carriers.includes(c0), c0);
  for (let m = 1; m <= 12; m++) same({ bm: m }, c => !!c.b && c.b.startsWith(String(m).padStart(2, '0')), 'birthday month ' + m);
  same({ q: 12 }, c => !c.last_touch || c.last_touch <= lastYear, 'a year'); same({ yr: '1' }, c => c.years >= 1, 'a year with you, as Keep in touch counts it'); same({ n: 'more' }, c => c.policies > 1, 'policies'); same({ ph: 'yes' }, c => !!c.phone, 'phone');
  for (const s of D.starters) eq(s.count, D.people.filter(p => L.fits(p, s.r, D.today)).length, s.n + ': the count shown');
  const w = L.work(D.lists[0], D.people, D.today); eq([w.call + w.wait + w.done, w.done, w.wait], [w.rows.length, 2, 2], 'the demo list adds up');
  ok(S.agenda.items.some(i => i.kind === 'list' && i.date === D.agenda[0].date) && !/NaN|undefined/.test(JSON.stringify(D)), 'on the Agenda; nothing missing');
}
{ // a big book: 5,000 clients, 30 lists
  const big = []; for (let i = 0; i < 5000; i++) big.push(pol(`BIG${i}, CLIENT${i}`, 'X' + i, [MA, MS, DV][i % 3], '2024-05-02'));
  let s = null; for (let i = 0; i < 30; i++) s = L.applyAction(s, { action: 'save', n: 'L' + i, r: { has: ['ma'] } }, TODAY).state;
  const touch = TC.buildTouch(null, big, { today: TODAY, asOf: '2026-12-15' });
  const { out: D, ms } = require('./fixtures/took.js').took(1500, () => L.buildLists(s, big, { today: TODAY, touch, clientId: TC.clientId, plainName: TC.plainName, firstName: TC.firstName }));
  eq(L.work(D.lists[0], D.people, TODAY).call, 1667, 'counted'); ok(ms < 1500, `5,000 clients and 30 lists in ${ms} ms`);
}

// ---- the page ----
const files = ['app.js', 'app.css', 'index.html'].filter(has).map(rd), PAGE = files.join('\n');
const grab = re => files.map(t => (t.match(re) || [])[0]).find(Boolean) || '';
const css = k => grab(new RegExp(`\\/\\* ==== ${k}: begin[\\s\\S]*?${k}: end ==== \\*\\/`));
const JSB = grab(/\/\/ ================= TAKING TURNS =================[\s\S]*?\/\/ ================= TAKING TURNS end =================/) + '\n' + grab(/\/\/ ================= CALL LISTS =================[\s\S]*?\/\/ ================= CALL LISTS end =================/), CMB = grab(/\/\/ ================= CALL MODE =================[\s\S]*?\/\/ ================= CALL MODE end =================/);
const VIEW = grab(/<section class="view" id="view-lists">[\s\S]*?<\/section>/);
ok(JSB.length > 8000 && css('call lists').length > 2000 && VIEW.length > 1000, 'the page has its block, styles and view');
ok(!/ on(click|input|change|submit)=/.test(JSB + VIEW) && !/ style="/.test(JSB + VIEW) && !/(?:confirm|alert|prompt)\(/.test(JSB), 'no inline handlers or styles, no pop-up boxes');
ok(/422\.2264 and 423\.2264/.test(VIEW) && /has to ask for the call first/.test(VIEW) && /Not legal advice/.test(VIEW), 'the Medicare calling rule is on the page');
ok(/\/api\/lists/.test(rd('server.js')) && /\/lists\.js/.test(rd('server.js')) && /<script src="\/?lists\.js"><\/script>/.test(rd('index.html')) && /<a data-view="lists"/.test(rd('index.html')) && /<div id="cliLs">/.test(rd('index.html')) && /\n  lists:\['/.test(PAGE), 'the server, the menu, the client page and Search have it');
if (has('mobile/build.js')) ok(/'lists\.js'/.test(rd('mobile/build.js')) && /lists: __req\('lists\.js'\)/.test(rd('mobile/build.js')) && /lists\.js inline/.test(rd('mobile/build.js')) && /'\/api\/lists'/.test(rd('mobile/mobile-runtime.js')) && /"lists\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone and Windows apps have it');

(async () => {
  const required = process.env.SWEEP_REQUIRED === '1';
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (required) throw e; }
  let browser; if (chromium) try { browser = await chromium.launch(); } catch (e) { if (required) throw e; }
  if (!browser) { console.log(`lists.test.js: ${n} checks passed (the page part skipped: no browser)`); return; }
  const fn = name => { const m = PAGE.match(new RegExp(`function ${name}\\([^\\n]*\\n?[\\s\\S]*?\\n?\\}\\n`)); const one = PAGE.match(new RegExp(`function ${name}\\([^\\n]*\\}\\n`)); return (one || m)[0]; };
  try {
    await Promise.all([[390, 780, true], [1360, 900, false]].map(async ([w, h, isTouch]) => {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: isTouch, isMobile: isTouch });
      const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      let state = null; const posts = [], data = () => ({ lists: build(state) });
      await page.exposeFunction('srv', b => { if (!b) return data(); posts.push(b); try { const r = L.applyAction(state, b, TODAY); state = r.state; return { status: 'ok', id: r.id }; } catch (e) { return { status: 'error', message: e.message }; } });
      await page.setContent(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}:root{--bg:#fff;--surface:#fff;--on-surface:#111;--on-surface-var:#444;--outline-var:#ccc;--primary:#067;--pos:#070;--neg:#b00;--gold:#a70}
        body{margin:0;font:16px sans-serif}[hidden]{display:none!important}.btn{border:1px solid #ccc;border-radius:12px;padding:8px 14px;display:inline-flex;background:none}${css('to-dos')}${css('call mode')}${css('new clients')}${css('call lists')}</style>
        <body>${VIEW}<div id="view-welcome"></div><div id="cliLs"></div><div id="toast"></div><button id="undo">Undo</button>
        <script>${rd('todos.js')}</script><script>${rd('lists.js')}</script><script>
        const $=s=>document.querySelector(s), esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
        const isoToday=()=>'${TODAY}', APP_TAG='test', keptName=k=>k, tdData=()=>DATA.todos||{}, titleize=s=>s, fmt0=v=>'$'+Math.round(v).toLocaleString('en-US'); let holderView='__all__', _undo=null, went=[], DATA=${JSON.stringify(data())}, saved=null;
        const fmtDate=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
        const rdPill=(s,l)=>'<span class="rd-pill p-'+s+'">'+esc(l)+'</span>', renderWelcome=()=>{}, gotoView=v=>went.push(v), openClient=(...a)=>went.push(a), tcOpenForm=(...a)=>went.push(a), tcPick=()=>{}, tcCopy=t=>went.push(t);
        const agTake=d=>{ DATA.lists=d.lists; renderLists(); }, renderTouch=()=>{}, fuItems=()=>[], tcReachOf=()=>null, tdCallHtml=()=>'', soCallHtml=()=>'', ttHtml=()=>'', hpMoved=()=>false, FU_KINDS={};
        const saveTextFile=(f,t)=>{ saved=[f,t]; }, toCsv=(h,r)=>[h,...r].map(x=>x.join('|')).join('\\n');
        const fuToast=(m,u)=>{ $('#toast').textContent=m; _undo=u; }; $('#undo').onclick=()=>_undo&&_undo();
        window.fetch=async(u,o)=>{ if(u==='/api/todos') return {ok:true,status:200,json:async()=>({status:'ok'})}; const j=await srv(o?JSON.parse(o.body):null); return {ok:j.status!=='error',json:async()=>j}; };
        ${fn('chkPlural')}${fn('apToks')}
        const mwCallHtml=()=>'';
        ${CMB}
        ${JSB}
        renderLists(); lsClientDraw('ADAMS, ANN');<\/script></body></html>`);
      const toast = t => page.waitForFunction(x => document.querySelector('#toast').textContent === x, t).then(() => n++);
      const closed = () => page.waitForFunction(() => !document.getElementById('lsBg'));
      const text = s => page.evaluate(q => [...document.querySelectorAll(q)].filter(e => e.offsetParent !== null || e.closest('.td-bg,.cm-bg')).map(e => e.innerText.replace(/\s+/g, ' ').trim()), s);
      const rule = (f, v) => page.click(`#lsRules [data-f="${f}"][data-v="${v}"]`);
      const fits = () => page.evaluate(() => $('#lsCount b').textContent);
      const boxOk = m => page.evaluate(() => { const c = document.querySelector('#lsBg .td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && c.scrollWidth <= c.clientWidth && [...c.querySelectorAll('button,input,a,select,textarea')].filter(b => b.offsetParent && b.checkVisibility({ contentVisibilityAuto: true })).every(b => b.getBoundingClientRect().height >= 43.9); }).then(x => ok(x, m));
      eq([await text('.ls-start b'), await text('.ls-start .ls-n')], [['Happy New Year', 'Medicare, no dental or vision', 'Not heard from in a year', 'Medicare, no life cover', 'Medicare Supplement, no Part D', 'With you 5 years or more', 'One policy, room for more', 'Phone number missing'], ['2', '2', '1', '3', '1', '1', '3', '2']], `${at}: lists to start from, with their counts`);
      // make one from a starter: the count follows every tap
      await page.locator('.ls-start').nth(1).click(); await boxOk(`${at}: the box fits, everything is big enough to tap`);
      eq([await page.inputValue('#lsNameIn'), await fits(), await text('#lsRules .ls-chip.on')], ['Medicare, no dental or vision', '2', ['In force', 'Medicare Advantage', 'Part D (PDP)', 'Med Supp', 'Dental / Vision']], `${at}: started off`);
      await rule('not', 'dv'); eq(await fits(), '3', `${at}: a rule off`); await rule('has', 'dv'); eq(await fits(), '4', `${at}: another on`); await rule('not', 'dv'); eq([await fits(), await text('#lsRules [data-f="has"].on')], ['2', ['Medicare Advantage', 'Part D (PDP)', 'Med Supp']], `${at}: have and don’t have never both`);
      await page.click('.ls-more summary'); await rule('yr', '5'); eq([await fits(), await page.evaluate(() => $('.ls-more').open)], ['1', true], `${at}: more rules, still open`); await rule('yr', '5'); eq(await fits(), '2', `${at}: tapped again, off`);
      await page.selectOption('#ls_bm', '5'); eq(await fits(), '1', `${at}: a month`); await page.selectOption('#ls_bm', ''); await rule('st', 'all'); eq([await fits(), /^1 of them left/.test((await text('#lsAsked'))[0])], ['3', true], `${at}: someone who left an MA plan is pointed out`); await rule('st', 'on');
      await page.fill('#lsNameIn', ''); await page.click('#lsForm .td-save'); eq(await text('#lsErr'), ['Give the list a name.'], `${at}: it needs a name`);
      await page.fill('#lsNameIn', 'Dental calls'); await page.fill('#lsMsg', 'Hi {first}, about dental'); ok((await text('#lsPrev'))[0] === 'Ann Adams gets: Hi Ann, about dental', `${at}: the text as they get it`);
      await page.click('#lsForm .td-save'); await closed(); await toast('Dental calls: ready to call.');
      eq(posts.pop(), { action: 'save', n: 'Dental calls', r: { has: ['ma', 'pdp', 'ms'], not: ['dv'] }, m: 'Hi {first}, about dental' }, `${at}: saved as rules`);
      eq([await text('#lsName'), await text('.ls-one > .ls-rule'), await text('#lsRows .nc-main'), await text('#lsShow button')], [['Dental calls'], ['Have Medicare Advantage, Part D or Medicare Supplement, no dental or vision'], ['Cy Cole Med Supp · Humana', 'Ann Adams Medicare Advantage · Humana'], ['To call 2', 'Waiting 0', 'Done 0']], `${at}: the list, most residual first`);
      eq((await text('#lsRows .nc-dial')).length, isTouch ? 1 : 0, `${at}: a call button only on a phone, for the one with a number`);
      ok(await page.evaluate(() => new Set([...document.querySelectorAll('.ls-row')].map(r => r.getBoundingClientRect().height)).size === 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${at}: rows one height, nothing wider than the screen`);
      // no phone number yet: Keep in touch's form at the number, then back on that person's card
      await page.click('#lsRows .ls-row:nth-child(1) .nc-open'); eq(await text('#lsTitle'), ['Cy Cole'], `${at}: no number yet`); await page.click('#lsBg [data-ls="phone"]');
      eq(await page.evaluate(() => [!document.getElementById('lsBg'), went.splice(-2).map(x => Array.isArray(x) ? (x[2](), [typeof x[0], x[1]]) : x), went.pop(), $('#lsTitle').textContent]), [true, ['touch', ['string', true]], 'lists', 'Cy Cole'], `${at}: and back`); await page.click('#lsBg [data-ls="close"]');
      // a person: what they have, the text, a call back on its day
      await page.click('#lsRows .ls-row:nth-child(2) .nc-open'); await boxOk(`${at}: their card fits`);
      eq([await text('#lsTitle'), await text('#lsText'), await page.getAttribute('.cm-txt', 'href')], [['Ann Adams'], ['Hi Ann, about dental'], 'sms:+13035550101?&body=Hi%20Ann%2C%20about%20dental'], `${at}: their text`);
      ok(!(await page.evaluate(() => [...document.querySelectorAll('[data-ls],a')].some(e => [...e.attributes].some(a => /^data-/.test(a.name) && /adams|cole|evans/i.test(a.value))))), `${at}: no names in data attributes`);
      await page.fill('#lsNote', 'After her trip'); await page.click('[data-ls="callback"]'); eq(await page.inputValue('#lsOn'), '2027-01-04', `${at}: a week on`); await page.click('#lsCb .btn'); await closed(); await toast('Ann Adams: call back.');
      eq(posts.pop(), { action: 'log', id: state.l[0].id, c: A, o: 'cb', n: 'After her trip', on: '2027-01-04' }, `${at}: saved by a coded id`);
      await page.click('#lsShow [data-k="wait"]'); eq(await text('#lsRows .nc-main'), ['Ann Adams Call back Jan 4: After her trip'], `${at}: waiting for her day`); await page.click('#undo'); await toast('Undone.'); eq('t' in state.l[0], false, `${at}: Undo`);
      // a label, from the card; then the list by it
      await page.click('#lsShow [data-k="call"]'); await page.click('#lsRows .ls-row:nth-child(2) .nc-open'); await page.click('#lsBg [data-ls="labels"]'); await page.fill('#lsLabIn', 'VIP'); await page.keyboard.press('Enter'); eq(await text('#lsLabs .on'), ['VIP'], `${at}: a new label`);
      await page.click('#lsLabForm .td-save'); await toast('Ann Adams: VIP.'); await page.waitForSelector('#lsOuts'); eq([posts.pop(), await text('#cliLs .ls-chip')], [{ action: 'labels', c: A, g: ['VIP'] }, ['VIP']], `${at}: back on her card, and on her page`);
      await page.click('#lsBg [data-ls="close"]');
      // Call mode works the same list, and never someone who asked not to be called
      await page.click('#view-lists .cm-start'); eq([await text('.cm-who'), await text('.cm-step'), await text('.cm-out')], [['ADAMS, ANN'], ['1 of 1'], ['✓ Reached', '☎︎ Call back later', '✉︎ Left a voicemail', '↻ No answer', '\ue119 Texted', '⊗ Not interested', '→ Skip'].map((x, i) => (i === 5 ? x.replace('⊗', '⊗') : x))], `${at}: Call mode`);
      await page.click('.cm-out[data-out="texted"]'); await page.waitForSelector('.cm-end'); eq([posts.pop(), await text('.cm-end .cm-why')], [{ action: 'log', id: state.l[0].id, c: A, o: 'tx' }, ['1 texted.', '1 client on the list has no phone number yet.']], `${at}: one tap for how it went`);
      await page.click('[data-cm="back"]'); await page.waitForSelector('.cm-out'); eq(posts.pop(), { action: 'person', id: state.l[0].id, c: A, t: null }, `${at}: Back`); await page.click('.cm-out[data-out="reached"]'); await page.waitForSelector('.cm-end'); eq(await text('.cm-end .cm-why'), ['1 call: 1 reached.', '1 client on the list has no phone number yet.'], `${at}: reached`); await page.click('[data-cm="close"]');
      eq(await page.evaluate(() => { DATA.lists.no_call = ['SAMPLE, A']; return [cmList({ queue: () => ({ calls: [{ client: 'SAMPLE, A' }, { client: 'SAMPLE, B' }], no_phone: 0 }) }).calls.map(c => c.client), lsNoCall('SAMPLE, B')]; }), [['SAMPLE, B'], false], `${at}: Do not call is off every list in Call mode`);
      await page.click('#lsCsvBtn'); const csv = await page.evaluate(() => saved); eq([csv[0], csv[1].split('\n').length, csv[1].split('\n')[2]], ['test-call-list-2026-12-28.csv', 3, 'Ann|Ann Adams|(303) 555-0101|05-09|Medicare Advantage|Humana|Yes|2024-05-02|2026-12-28|VIP|Done|Reached|2026-12-28|||Hi Ann, about dental'], `${at}: the CSV, a text each`);
      // all the lists again; the keyboard; delete and Undo
      await page.click('#lsBack'); eq([await text('.ls-card b'), await text('.ls-card .ls-n'), (await text('.ls-chips .ls-chip'))[0]], [['Dental calls'], ['1 to call'], 'VIP 1'], `${at}: all the lists`);
      await page.click('.ls-card'); await page.click('[data-ls="edit"]'); await page.keyboard.press('Shift+Tab'); ok(await page.evaluate(() => !!document.activeElement.closest('#lsBg')), `${at}: Tab stays in the box`); await page.keyboard.press('Escape'); await closed(); n++;
      await page.click('[data-ls="edit"]'); await page.click('[data-ls="delete"]'); await closed(); await toast('List deleted.'); eq(await text('.ls-card'), [], `${at}: gone`); await page.click('#undo'); await toast('List is back.'); eq(state.l[0].t[A].length, 1, `${at}: back, calls and all`);
      eq(errors, [], `${at}: no page errors`);
      await ctx.close();
    }));
  } finally { await browser.close(); }
  console.log(`lists.test.js: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
