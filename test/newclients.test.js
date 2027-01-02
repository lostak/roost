'use strict';
// New clients, the first 90 days (newclients.js and its page block, the same files in Roost and HiStak): the days each
// call is due, against dates worked out by hand; who is on the list, from applications and from statements, once each;
// how one call answers the next list too; the pace; every change and its Undo; what the Agenda, Follow-ups and Keep in
// touch say; and, with Playwright, the page, a person's card and Call mode on a phone and a desktop with the page's own
// script. Synthetic data only. Run: node test/newclients.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const N = require('../newclients.js');
const { buildAgenda } = require('../agenda.js');
const { buildFollowups } = require('../followups.js');
const { buildTouch } = require('../touch.js');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const has = f => fs.existsSync(path.join(ROOT, f));

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const bad = (fn, re, m) => { assert.throws(fn, re, m); n++; };
const id = N.clientId, clone = o => JSON.parse(JSON.stringify(o));

// ---- the days ----
for (const [d, want] of [['2027-01-01', '2027-03-31'], ['2026-11-01', '2027-01-31'], ['2026-11-30', '2027-02-27'], ['2026-12-31', '2027-03-30'], ['2027-11-30', '2028-02-28'], ['2026-02-01', '2026-04-30']])
  eq(N.threeMonths(d), want, `three months from ${d}`);
const days = (f, start, w) => N.schedule(f, start, w).map(s => `${s.key} ${s.from} ${s.by}`);
eq(days('ma', '2027-01-01'), ['card 2026-12-22 2026-12-31', 'first 2027-01-06 2027-01-21', 'month 2027-01-29 2027-02-15', 'ninety 2027-03-06 2027-03-24'], 'Medicare Advantage from January 1: four calls');
eq(days('pdp', '2027-01-01').map(s => s.split(' ')[0]), ['card', 'first', 'ninety'], 'Part D: three');
eq([days('ms', '2027-01-01').length, days('dv', '2027-01-01'), days('oth', '2027-01-01').length], [3, ['first 2027-01-06 2027-01-21', 'ninety 2027-03-06 2027-03-24'], 2], 'Med Supp three, the rest two');
eq(days('ma', '2027-01-01', '2026-12-26').slice(0, 2), ['card 2026-12-29 2026-12-31', 'first 2027-01-06 2027-01-21'], 'written three days ago: not yet');
eq(days('ma', '2027-01-01', '2026-12-30')[0].split(' ')[0], 'first', 'written two days before it starts: straight to the first weeks');
eq([N.startGuess('ma', '2026-10-15'), N.startGuess('ma', '2026-10-14'), N.startGuess('pdp', '2027-01-20'), N.startGuess('dv', '2026-12-09')], ['2027-01-01', '2026-10-01', '2027-01-01', '2026-12-09'], 'the start read off a first payment');
eq([N.workdays('2026-12-26', '2026-12-31'), N.workdays('2026-12-24', '2027-01-04'), N.workdays('2026-12-26', '2026-12-27')], [4, 6, 1], 'workdays, without Christmas and New Year (a weekend counts as one)');
// Sat Dec 26: 9 calls by Thu Dec 31 is 4 workdays (3 a day); 20 more by Jan 21 is 29 over 18 (under 2): the first group sets the pace
const rows = (k, by) => Array.from({ length: k }, () => ({ by }));
eq(N.pace([...rows(9, '2026-12-31'), ...rows(20, '2027-01-21')], '2026-12-26'), { calls: 29, per_day: 3, until: '2026-12-31' }, 'the pace: the nearer days first');
eq(N.pace([...rows(1, '2026-12-31'), ...rows(80, '2027-01-08')], '2026-12-28').per_day, 9, '81 calls over 9 workdays');
eq(N.pace([], '2026-12-26'), { calls: 0, per_day: 0, until: null }, 'nothing to call');

// ---- who is on the list ----
const MA = 'Medicare Advantage', TODAY = '2026-12-28';
const pol = (client, policy, family, first, o) => Object.assign({ client, policy, family, carrier: 'Humana', product: family, firstAdvance: first, advances: 500, residual: 0, status: 'No Residual' }, o);
const app = (name, f, w, e, o) => Object.assign({ id: 'a1', client: null, new_client: true, name, f, line: { ma: MA, dv: 'Dental / Vision', ms: 'Med Supp' }[f], carrier: 'Aetna', written: w, effective: e, status: 'waiting', paid: 0, expected: 300, policy: null, raw: { nm: name } }, o);
const build = (st, pols, apps, today, o) => N.buildNewClients(st, pols, Object.assign({ today: today || TODAY, apps: { items: apps || [] } }, o));
const line = r => [r.name, r.status, r.step, r.start, r.about, r.by];
{
  const D = build(null, [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20')], [app('Pat Newperson', 'ma', '2026-11-25', '2027-01-01')], TODAY, { cbwatch: { items: [{ policy: 'P1', at_risk: 500 }] } });
  eq(D.people.map(line), [['Alice M Sample', 'due', 'card', '2027-01-01', true, '2026-12-31'], ['Pat Newperson', 'due', 'card', '2027-01-01', false, '2026-12-31']], 'one from the statements (the start is a guess), one from an application; the most at risk first');
  eq([D.totals.call, D.totals.starting, D.totals.started, D.totals.no_phone], [2, 2, 0, 2], 'counted');
  ok(D.people.every(r => r.is_new) && /enrolled from Jan 1$/.test(D.people[0].ask[0]), 'both new; the questions name the day');
  // the application, once paid, is the same person: not twice
  const paid = build(null, [pol('NEWPERSON, PAT', 'P2', MA, '2027-01-08')], [app('Pat Newperson', 'ma', '2026-11-25', '2027-01-01', { client: 'NEWPERSON, PAT', policy: 'P2', paid: 500, status: 'paid' })], '2027-01-10');
  eq(paid.people.map(line), [['Pat Newperson', 'due', 'first', '2027-01-01', false, '2027-01-21']], 'an application that was paid: one line, with its own start day');
  // two policies bought together are one person, on Medicare Advantage's schedule, the dental questions with it
  const two = build(null, [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20'), pol('SAMPLE, ALICE M', 'P3', 'Dental / Vision', '2026-12-02')], []);
  eq([two.people.length, two.people[0].plans.length, two.people[0].line, two.people[0].ask.length > 4], [1, 2, MA, true], 'one person, two policies');
  // someone with a policy for years is on a new plan, not new
  eq(build(null, [pol('SAMPLE, ALICE M', 'P0', 'Med Supp', '2022-03-01', { status: 'Yes' }), pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20')]).people.map(r => [r.is_new, r.plans.length]), [[false, 1]], 'a client from before, on a new plan');
  // not on the list: marked as not going ahead, replaced by a newer policy, too far ahead
  eq(build(null, [pol('A, B', 'P1', MA, '2026-11-20', { loss_type: 'rewrite' }), pol('C, DD', 'P2', MA, '2026-11-20', { moved: { to: 'x' } })], [app('Lee Out', 'ma', '2026-11-25', '2027-01-01', { status: 'out' }), app('Far Away', 'ma', '2026-11-25', '2027-06-01')]).people, [], 'not going ahead, replaced, or months away');
  // charged back: off the calls, counted as left
  const gone = build(null, [pol('LEFT, EARLY', 'P1', MA, '2026-10-02', { hasChargeback: true, loss_type: 'chargeback', lastChargeback: '2026-11-18' }), pol('STAY, SAM', 'P2', 'Med Supp', '2026-08-05', { status: 'Yes' })]);
  eq([gone.people.length, gone.ended.map(e => [e.name, e.stayed, e.left_on]), gone.totals.stayed, gone.totals.left, gone.totals.past], [0, [['Early Left', false, '2026-11-18'], ['Sam Stay', true, null]], 1, 1, 2], 'one left early, one stayed');
  eq(build(null, [pol('OLD, TIMER', 'P2', 'Med Supp', '2025-08-05', { status: 'Yes' })]).ended.length, 0, 'over a year ago: not counted');
  // what's at risk comes from Chargeback watch, or what an unpaid application should bring
  const risk = build(null, [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20')], [app('Pat Newperson', 'ma', '2026-11-25', '2027-01-01')], TODAY, { cbwatch: { items: [{ policy: 'P1', at_risk: 412.5 }] } });
  eq([risk.people.map(r => r.risk), risk.totals.risk], [[412.5, 300], 712.5], 'the commission at risk');
  const back = build(null, [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20')], [app('Pat Newperson', 'ma', '2026-11-25', '2027-01-01')], TODAY, { cbwatch: { items: [{ policy: 'P1', at_risk: 412.5, expected: 33 }], totals: { at_risk: 1000, expected: 50 } } });
  eq([back.people.map(r => r.expected), back.totals.expected, risk.totals.expected], [[33, 15], 48, 0], "what usually goes back of it: the watch's own figure, and the usual share for a plan not paid yet");
}

// ---- a person's 90 days, call by call ----
{
  const P = [pol('SAMPLE, ALICE M', 'P1', MA, '2027-01-08')], A1 = [app('Alice Sample', 'ma', '2026-11-20', '2027-01-01', { client: 'SAMPLE, ALICE M', policy: 'P1', paid: 500 })], pid = id('SAMPLE, ALICE M');
  let st = null; const log = (day, o) => { st = N.applyAction(st, Object.assign({ action: 'log', id: pid }, o), day).state; };
  const on = (day, o) => { const r = build(st, P, A1, day, o).people[0]; return r ? [r.status, r.call, r.step, r.due, r.text] : null; };
  eq(on('2026-12-21'), ['next', false, 'card', '2026-12-22', 'From Dec 22: before it starts'], 'the day before');
  eq(on('2026-12-22'), ['due', true, 'card', '2026-12-22', 'Call by Dec 31: before it starts'], 'due');
  log('2026-12-22', { s: 'card', o: 'vm' });
  eq([on('2026-12-22'), on('2026-12-24')[4], on('2026-12-25')], [['tried', false, 'card', '2026-12-25', 'Call again Dec 25: before it starts'], 'Call again tomorrow: before it starts', ['due', true, 'card', '2026-12-25', 'Call by Dec 31: before it starts, 1 try so far']], 'a voicemail: again in three days');
  log('2026-12-28', { s: 'card', o: 'na' }); eq(on('2026-12-29')[4], 'Call by Dec 31: before it starts, 2 tries so far', 'no answer: again tomorrow');
  eq([on('2027-01-05')[4], on('2027-01-06')[2]], ['Was due by Dec 31: before it starts', 'first'], 'a call nobody made gives way to the next one');
  log('2027-01-07', { s: 'first', o: 'help', n: 'Pharmacy says  not covered <b>', on: '2027-01-11' });
  eq([on('2027-01-08'), on('2027-01-11')], [['help', false, 'first', '2027-01-11', 'Needs help, look again Jan 11: Pharmacy says not covered b'], ['help', true, 'first', '2027-01-11', 'Needs help: Pharmacy says not covered b']], 'needs help: back on the day picked');
  log('2027-01-11', { s: 'first', o: 'ok' }); eq(on('2027-01-11'), ['next', false, 'month', '2027-01-29', 'From Jan 29: a month in'], 'sorted out');
  eq(build(st, P, A1, '2027-01-11').people[0].steps.map(s => [s.key, s.st, s.on]), [['card', 'passed', null], ['first', 'done', '2027-01-11'], ['month', 'next', null], ['ninety', 'next', null]], 'the line of dots');
  // a call or visit on Keep in touch counts; a text doesn't
  const tc = (v, d) => ({ touchState: { c: { [pid]: { t: [{ d, k: 'other', v }] } } } });
  eq([on('2027-02-02', tc('call', '2027-02-01'))[0], on('2027-02-02', tc('text', '2027-02-01'))[0], on('2027-02-02', tc('call', '2027-01-20'))[0]], ['next', 'due', 'due'], 'a call logged on Keep in touch');
  eq([on('2027-02-15')[4], on('2027-02-22')[4], on('2027-02-23')[4]], ['Call by Feb 15: a month in', 'Was due by Feb 15: a month in', 'From Mar 6: third month'], 'late for a week, then let go');
  log('2027-03-10', { s: 'ninety', o: 'skip' }); eq(on('2027-03-10'), ['done', false, null, null, 'No more calls planned. Three months are up Mar 31'], 'skipped: done');
  eq([on('2027-03-31')[0], on('2027-04-01')], ['done', null], 'the last day, and off the list the day after');
  eq(build(st, P, A1, '2027-04-01').ended.map(e => [e.stayed, e.calls]), [[true, 2]], 'past 90 days: stayed, and reached twice');
  // another plan next year starts its own calls: last year's log isn't read into it
  eq(build(st, [...P, pol('SAMPLE, ALICE M', 'P9', MA, '2027-12-02')], A1, '2027-12-23').people.map(r => [r.status, r.start, r.history.length]), [['due', '2028-01-01', 0]], 'a new plan a year later starts over');
  // set aside for this plan, and back; the start day set by hand
  let s2 = N.applyAction(null, { action: 'aside', id: pid, start: '2027-01-01' }, '2026-12-23').state;
  const a = build(s2, P, A1, '2026-12-23'); eq([a.people[0].status, a.totals.people, a.totals.call, a.agenda.length], ['aside', 0, 0, 0], 'no calls for them');
  s2 = N.applyAction(s2, { action: 'back', id: pid }, '2026-12-23').state; ok(N.isEmptyState(s2), 'back: nothing left saved');
  s2 = N.applyAction(null, { action: 'start', id: pid, d: '2027-02-01' }, '2026-12-23').state;
  eq(build(s2, [pol('SAMPLE, ALICE M', 'P1', MA, '2026-12-20')], [], '2026-12-23').people.map(r => [r.start, r.about, r.set, r.due]), [['2027-02-01', false, true, '2027-01-22']], 'the day the agent set');
}

// ---- someone not on the statements yet, joined to their client later ----
{
  const wid = N.nameId('Walter Q. Newman'); eq(wid, N.nameId('NEWMAN, WALTER'), 'the words of the name, in any order');
  let st = N.applyAction(null, { action: 'phone', id: wid, p: '+1 303-555-0191' }, TODAY).state;
  st = N.applyAction(st, { action: 'log', id: wid, s: 'card', o: 'ok', n: 'Card came' }, TODAY).state;
  const A1 = [app('Walter Newman', 'ma', '2026-11-25', '2027-01-01')], before = build(st, [], A1, '2027-01-07').people[0];
  eq([before.id, before.phone_fmt, before.tel, before.steps[0].st, /^sms:\+13035550191\?&body=Hi%20Walter%2C/.test(before.sms)], [wid, '(303) 555-0191', 'tel:+13035550191', 'done', true], 'their number and their calls, before a statement has them');
  const W = [pol('NEWMAN, WALTER', 'P7', MA, '2027-01-05')], after = build(st, W, [Object.assign({}, A1[0], { client: 'NEWMAN, WALTER', policy: 'P7', paid: 500 })], '2027-01-07');
  eq([after.people.length, after.people[0].id, after.people[0].phone_fmt, after.people[0].steps[0].st], [1, id('NEWMAN, WALTER'), '(303) 555-0191', 'done'], 'a client now: the same calls and number');
  eq(build(st, W, A1, '2027-01-07').people.length, 1, 'also when the application was not matched to the policy');
  eq(build(st, W, [], '2027-01-07', { touch: { reach: { 'NEWMAN, WALTER': { phone: '7205550100' } } } }).people[0].phone_fmt, '(720) 555-0100', 'the number on Keep in touch comes first');
  // two clients whose names have the same words: an application with that name is neither of them
  eq(build(null, [pol('TWIN, JO A', 'P1', 'Med Supp', '2020-01-01'), pol('TWIN, JO B', 'P2', 'Med Supp', '2020-01-01')], [app('Jo Twin', 'ma', '2026-11-25', '2027-01-01')]).people.map(r => [r.name, r.client]), [['Jo Twin', null]], 'a name two clients share is not guessed');
}

// ---- changes ----
{
  const x = id('SAMPLE, ALICE M'), act = (st, o) => N.applyAction(st, Object.assign({ id: x }, o), TODAY).state;
  let st = act(null, { action: 'log', s: 'card', o: 'help' }); eq(st.c[x].t, [{ s: 'card', o: 'help', d: TODAY, on: '2026-12-31' }], 'needs help, no day picked: three days on');
  const was = clone(st.c[x]); st = act(st, { action: 'log', s: 'first', o: 'ok', n: 'y' }); eq(act(st, { action: 'remove', i: 1 }).c[x], was, 'an entry taken off');
  eq(act(st, { action: 'restore', rec: was }).c[x], was, 'Undo'); ok(N.isEmptyState(act(st, { action: 'restore', rec: null })), 'Undo the first one: nothing left');
  for (const [o, re] of [[{ action: 'log', s: 'zz', o: 'ok' }, /check-in/], [{ action: 'log', s: 'card', o: 'zz' }, /how it went/], [{ action: 'log', s: 'card', o: 'help', on: '2026-12-27' }, /from today/], [{ action: 'phone', p: '555' }, /10 digits/],
    [{ action: 'start', d: '2020-01-01' }, /day the plan starts/], [{ action: 'aside' }, /pick a client/], [{ action: 'remove', i: 9 }, /nothing to remove/], [{ action: 'nope' }, /unknown/], [{ action: 'log', id: 'SAMPLE, ALICE', s: 'card', o: 'ok' }, /pick a client/]]) bad(() => act(st, o), re);
  eq(N.sanitizeState({ c: { [x]: { t: [{ s: 'card', o: 'ok', d: 'x' }, { s: 'first', o: 'ok', d: TODAY, evil: 1 }], p: '12', x: 'no', z: 1 }, bad: was, __proto__: { q: 1 } }, q: 2 }), { c: { [x]: { t: [{ s: 'first', o: 'ok', d: TODAY }] } } }, 'only well-formed entries are kept');
  ok(!/SAMPLE|Alice/i.test(JSON.stringify(st)), 'no names in what is saved');
}

// ---- the other lists ----
{
  const P = [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20', { payments: 1 })], x = id('SAMPLE, ALICE M');
  const st = N.applyAction(null, { action: 'log', id: x, s: 'card', o: 'ok' }, '2026-12-23').state, help = N.applyAction(null, { action: 'log', id: x, s: 'card', o: 'help' }, '2026-12-23').state;
  const fu = (checkins, today) => buildFollowups({ pols: P, latestDate: '2026-12-16', today, checkins }).items.filter(i => i.kind === 'ma_window').length;
  eq([fu(null, TODAY), fu(st, TODAY), fu(st, '2027-01-22'), fu(st, '2027-01-23'), fu(help, TODAY)], [1, 0, 0, 1, 1], "Follow-ups doesn't ask for the same call for 30 days (someone who needs help stays)");
  const last = checkins => { const c = buildTouch(null, [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20')], { today: TODAY, checkins }).clients[0]; return [c.last_touch, c.last_how]; };
  eq([last(null), last(st), last(help)], [['2026-11-20', 'sale'], ['2026-12-23', 'call'], ['2026-12-23', 'call']], 'and it counts on Keep in touch');
  // the Agenda: each on its last day; many due the same day are one line; the day the plans start
  const many = k => Array.from({ length: k }, (_, i) => app(`Pat New${'abcdefghij'[i]}`, 'ma', '2026-11-25', '2027-01-01'));
  const ag = k => buildAgenda({ newclients: build(null, [], many(k)) }, { today: TODAY }).items.filter(i => i.kind === 'newclient').map(i => [i.date, i.task, i.title, i.view]);
  eq(ag(1), [['2026-12-31', true, 'Check in with Pat Newa', 'newclients'], ['2027-01-01', false, 'Pat Newa’s new plan starts', 'newclients']], 'one person');
  eq(ag(6), [['2026-12-31', true, 'Last day for 6 new-client calls: before it starts', 'newclients'], ['2027-01-01', false, '6 new clients’ plans start', 'newclients']], 'six: one line for the calls, one for the start');
  eq(build(null, [], many(2)).home, { title: '2 new clients to call', top: 'Make 1 a workday to reach everyone in time · $600 of commission still at risk', more: 0,
    rows: ['a', 'b'].map(c => ({ id: N.nameId('Pat New' + c), name: 'Pat New' + c, text: 'Call by Dec 31: before it starts', help: false, late: false, step_label: 'Before it starts', tel: '' })) }, 'the Home card');
  eq(build(null, [], []).home, null, 'no one to call: no card');
}
{   // the app's own summary, against the demo book's policies
  const { buildSummary } = require('../aggregate.js'), demo = require(path.join(ROOT, has('docs/demo-data.js') ? 'docs/demo-data.js' : 'test/fixtures/demo-book.js'));
  const all = {}; for (const k of Object.keys(demo)) if (/^DEMO_/.test(k)) all[k.slice(5).toLowerCase()] = demo[k];
  const S = buildSummary(demo.recs, Object.assign({ convention_level: 'Gold', today: '2026-12-26' }, all, { profile: all })), D = S.newclients;
  const seen = new Set(D.people.map(r => r.id)); eq(seen.size, D.people.length, 'everyone once');
  ok(D.people.length > 20 && D.totals.call === D.people.filter(r => r.call).length && D.totals.people === D.people.length && D.totals.started + D.totals.starting === D.people.length, 'the counts add up');
  ok(!D.people.some(r => /Leo Mock/.test(r.name)), 'the withdrawn application is not there');
  ok(D.people.some(r => r.name === 'Walter Newman' && !r.client && r.phone_fmt === '(303) 555-0191'), 'someone only on Applications is');
  const risk = D.people.reduce((s, r) => s + Math.round(r.risk * 100), 0); eq(Math.round(D.totals.risk * 100), risk, 'the money adds up to the cent');
  ok(S.agenda.items.some(i => i.kind === 'newclient') && !/NaN|undefined|\{start\}|\{first\}/.test(JSON.stringify(D)), 'on the Agenda; every text filled in');
}

// ---- the page ----
const files = ['app.js', 'app.css', 'index.html'].filter(has).map(rd), PAGE = files.join('\n');
const grab = re => files.map(t => (t.match(re) || [])[0]).find(Boolean) || '';
const css = k => grab(new RegExp(`\\/\\* ==== ${k}: begin[\\s\\S]*?${k}: end ==== \\*\\/`));
const JSB = grab(/\/\/ ================= TAKING TURNS =================[\s\S]*?\/\/ ================= TAKING TURNS end =================/) + '\n' + grab(/\/\/ ================= NEW CLIENTS =================[\s\S]*?\/\/ ================= NEW CLIENTS end =================/), CMB = grab(/\/\/ ================= CALL MODE =================[\s\S]*?\/\/ ================= CALL MODE end =================/);
const VIEW = grab(/<section class="view" id="view-newclients">[\s\S]*?<\/section>/);
ok(JSB.length > 8000 && css('new clients').length > 2000 && VIEW.length > 1000, 'the page has its block, styles and view');
ok(!/ on(click|input|change|submit)=/.test(JSB + VIEW) && !/ style="/.test(JSB + VIEW) && !/(?:confirm|alert|prompt)\(/.test(JSB), 'no inline handlers or styles, no pop-up boxes');
ok(/422\.2263\(b\)\(7\)/.test(VIEW) && /unless they ask/.test(VIEW) && /Not legal advice/.test(VIEW), 'the open enrollment rule is on the page');
ok(!Object.values(N.ASK).some(l => Object.values(l).flat().some(q => /switch|open enrollment|OEP|another plan/i.test(q))) && !Object.values(N.TEXT).some(q => /switch|enroll|another plan/i.test(q)), 'no question or message brings up switching plans');
ok(/\/api\/newclients/.test(rd('server.js')) && /<a data-view="newclients"/.test(rd('index.html')) && /<div id="cliNc"[ >]/.test(rd('index.html')) && /id="welNc"/.test(rd('index.html')) && /\n  newclients:\['/.test(PAGE), 'the server, the menu, the client page, Home and Search have it');
if (has('mobile/build.js')) ok(/'newclients\.js'/.test(rd('mobile/build.js')) && /newclients: __req\('newclients\.js'\)/.test(rd('mobile/build.js')) && /'\/api\/newclients'/.test(rd('mobile/mobile-runtime.js')) && /"newclients\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone and Windows apps have it');

(async () => {
  const required = process.env.SWEEP_REQUIRED === '1';
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (required) throw e; }
  let browser; if (chromium) try { browser = await chromium.launch(); } catch (e) { if (required) throw e; }
  if (!browser) { console.log(`newclients.test.js: ${n} checks passed (the page part skipped: no browser)`); return; }
  const fn = name => { const m = PAGE.match(new RegExp(`function ${name}\\([^\\n]*\\n?[\\s\\S]*?\\n?\\}\\n`)); const one = PAGE.match(new RegExp(`function ${name}\\([^\\n]*\\}\\n`)); return (one || m)[0]; };
  const POLS = [pol('SAMPLE, ALICE M', 'P1', MA, '2026-11-20'), pol('DEMO, WILL', 'P2', 'Med Supp', '2026-12-09'), pol('PAST, PENNY', 'P3', 'Med Supp', '2026-06-01', { status: 'Yes' })], APPS = [app('Walter Newman', 'ma', '2026-11-25', '2027-01-01')];
  const touch = { reach: { 'SAMPLE, ALICE M': { phone: '3035550174' } } };
  try {
    for (const [w, h, isTouch] of [[390, 780, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: isTouch, isMobile: isTouch });
      const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      let state = null; const posts = [];
      const data = () => ({ newclients: N.buildNewClients(state, POLS, { today: TODAY, apps: { items: APPS }, touch, cbwatch: { items: [{ policy: 'P1', at_risk: 500 }] } }) });
      await page.exposeFunction('srv', b => { if (!b) return data(); posts.push(b); try { const r = N.applyAction(state, b, TODAY); state = r.state; return { status: 'ok', id: r.id }; } catch (e) { return { status: 'error', message: e.message }; } });
      await page.setContent(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}:root{--bg:#fff;--surface:#fff;--on-surface:#111;--on-surface-var:#444;--outline-var:#ccc;--primary:#067;--pos:#070;--neg:#b00;--gold:#a70}
        body{margin:0;font:16px sans-serif}[hidden]{display:none!important}.btn{border:1px solid #ccc;border-radius:12px;padding:8px 14px;display:inline-flex;background:none}${css('to-dos')}${css('call mode')}${css('new clients')}</style>
        <body>${VIEW}<div id="view-welcome"></div><div id="welNcLab"></div><div id="welNc"></div><div id="cliNc"></div><div id="toast"></div><button id="undo">Undo</button>
        <script>${rd('todos.js')}</script><script>
        const $=s=>document.querySelector(s), esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
        const isoToday=()=>'${TODAY}', APP_TAG='test', keptName=k=>k, tdData=()=>DATA.todos||{}, titleize=s=>s, fmt0=v=>'$'+Math.round(v).toLocaleString('en-US'); let holderView='__all__', _undo=null, went=[], DATA=${JSON.stringify(data())}, saved=null;
        const fmtDate=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
        const rdPill=(s,l)=>'<span class="rd-pill p-'+s+'">'+esc(l)+'</span>', renderWelcome=()=>{}, gotoView=v=>went.push(v), openClient=(...a)=>went.push(a), apOpenForm=()=>went.push('form'), tcOpenForm=(...a)=>went.push(a), tcPick=()=>{};
        const agTake=d=>{ DATA.newclients=d.newclients; renderNewClients(); }, renderFollowups=()=>{}, renderTouch=()=>{}, fuItems=()=>[], tcReachOf=()=>null, tdCallHtml=()=>'', soCallHtml=()=>'', ttHtml=()=>'', FU_KINDS={};
        const saveTextFile=(f,t)=>{ saved=[f,t]; }, toCsv=(h,r)=>[h,...r].map(x=>x.join('|')).join('\\n');
        const fuToast=(m,u)=>{ $('#toast').textContent=m; _undo=u; }; $('#undo').onclick=()=>_undo&&_undo();
        window.fetch=async(u,o)=>{ if(u==='/api/todos') return {ok:true,status:200,json:async()=>({status:'ok'})}; const j=await srv(o?JSON.parse(o.body):null); return {ok:j.status!=='error',json:async()=>j}; };
        ${fn('chkPlural')}${fn('apToks')}
        const mwCallHtml=()=>'';
        ${CMB}
        ${JSB}
        renderNewClients(); ncClientDraw('SAMPLE, ALICE M');<\/script></body></html>`);
      const toast = t => page.waitForFunction(x => document.querySelector('#toast').textContent === x, t).then(() => n++);
      const closed = () => page.waitForFunction(() => !document.getElementById('ncBg'));
      const text = s => page.evaluate(q => [...document.querySelectorAll(q)].filter(e => e.offsetParent !== null || e.closest('.td-bg,.cm-bg')).map(e => e.innerText.replace(/\s+/g, ' ').trim()), s);
      eq(await text('#ncList .nc-main'), ['Alice M Sample Call by Dec 31: before it starts · Humana Medicare Advantage', 'Walter Newman Call by Dec 31: before it starts · Aetna Medicare Advantage', 'Will Demo Call by Dec 29: first weeks · Humana Med Supp'].sort((a, b) => /Dec 29/.test(b) - /Dec 29/.test(a)), `${at}: the calls, the nearest last day first, then the money`);
      eq([await text('#ncKpis .val'), (await text('#ncKpis .sub'))[0], await text('#ncShow button')], [['3', '1', '$800', '1 of 1'], 'make 1 a workday to reach everyone in time', ['To call 3', 'Coming up 0', 'Past 90 days 1']], `${at}: the numbers`);
      eq([await text('#welNc h3'), await text('#welNc .rh-top'), (await text('#cliNc .nc-line'))[0]], [['3 new clients to call'], ['Make 1 a workday to reach everyone in time · $800 of commission still at risk'], 'First 90 days Call by Dec 31: before it starts'], `${at}: Home and the client page`);
      ok(await page.evaluate(() => { const hs = new Set([...document.querySelectorAll('.nc-row')].map(r => r.getBoundingClientRect().height)); return hs.size === 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth; }), `${at}: rows one height, nothing wider than the screen`);
      eq((await text('.nc-dial')).length, isTouch ? 1 : 0, `${at}: a call button only on a phone, for the one with a number`);
      ok(!(await page.evaluate(() => [...document.querySelectorAll('[data-nc],a')].some(e => [...e.attributes].some(a => /^(data-|href)/.test(a.name) && /sample|alice|newman|walter|demo/i.test(a.value))))), `${at}: no names in links`);
      // the card: the questions, the line, what's big enough to tap
      await page.click('#ncList .nc-row:nth-child(2) .nc-open');
      eq([await text('#ncTitle'), await text('.nc-steps li'), (await text('.nc-ask li')).length], [['Alice M Sample'], ['Before it starts By Dec 31', 'First weeks From Jan 6', 'A month in From Jan 29', 'Third month From Mar 6'], 4], `${at}: their card`);
      ok(await page.evaluate(() => { const c = document.querySelector('.td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && c.scrollWidth <= c.clientWidth && [...c.querySelectorAll('button,input,a')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 43.9); }), `${at}: the card fits, everything is big enough to tap`);
      await page.fill('#ncNote', 'Card came Friday'); await page.click('#ncOuts [data-o="ok"]'); await closed(); await toast('Alice M Sample: All good.');
      eq(posts.pop(), { id: id('SAMPLE, ALICE M'), action: 'log', s: 'card', o: 'ok', n: 'Card came Friday' }, `${at}: saved by a coded id`);
      eq((await text('#ncShow button'))[0], 'To call 2', `${at}: off the list`);
      await page.click('#undo'); await toast('Undone.'); eq([(await text('#ncShow button'))[0], state], ['To call 3', { c: {} }], `${at}: Undo puts them back`);
      // needs help, with the day; then the start day and a phone number for someone not on the statements
      await page.click('#ncList .nc-row:nth-child(3) .nc-open'); eq(await text('#ncTitle'), ['Walter Newman'], `${at}: someone not on the statements`);
      await page.fill('#ncPhone', '12'); await page.click('[data-nc="phone"]'); await page.waitForFunction(() => /10 digits/.test($('#ncErr').textContent)); n++;
      await page.fill('#ncPhone', '303 555 0191'); await page.click('[data-nc="phone"]'); await toast('Phone number saved.'); await page.waitForSelector('#ncBg .cm-call', { state: 'attached' });
      await page.click('[data-nc="needhelp"]'); eq(await page.inputValue('#ncOn'), '2026-12-31', `${at}: three days on`);
      await page.fill('#ncOn', '2026-12-30'); await page.click('#ncHelp .btn'); await closed(); await toast('Walter Newman: Needs help.');
      eq(posts.pop(), { id: N.nameId('Walter Newman'), action: 'log', s: 'card', o: 'help', on: '2026-12-30' }, `${at}: needs help, looked at again that day`);
      // a start day no policy is near: nothing changes, and the card says so instead of "Start day changed."
      const kept = state; await page.click('#ncShow [data-k="soon"]'); await page.click('#ncList .nc-row:nth-child(1) .nc-open'); await page.fill('#ncSt', '2026-06-15'); await page.click('[data-nc="start"]');
      await toast('Start day not changed.'); eq([await text('#ncErr'), await page.inputValue('#ncSt')], [['Nothing on this card starts within four months of Jun 15, 2026, so it still goes by Jan 1, 2027.'], '2027-01-01'], `${at}: the day that wasn't taken`);
      await page.fill('#ncSt', '2027-02-01'); await page.click('[data-nc="start"]'); await toast('Start day changed.'); eq([await page.inputValue('#ncSt'), await page.evaluate(() => $('#ncErr').hidden)], ['2027-02-01', true], `${at}: a day near it is`);
      // the same day again changes nothing and says so; Undo on the open card puts the old day back in it
      const sent = posts.length; await page.click('[data-nc="start"]'); eq([await text('#ncErr'), posts.length], [['It already goes by Feb 1, 2027. Pick another day first.'], sent], `${at}: the same day`);
      await page.evaluate(() => document.querySelector('#undo').click()); await toast('Undone.'); await page.waitForFunction(() => $('#ncSt') && $('#ncSt').value === '2027-01-01'); n++;
      await page.click('[data-nc="close"]'); await closed(); state = kept; posts.length = 0; await page.evaluate(() => ncReload());
      await page.click('#ncShow [data-k="soon"]'); eq(await text('#ncList .nc-main'), ['Walter Newman Needs help, look again Dec 30 · Aetna Medicare Advantage'], `${at}: coming up`);
      await page.click('#ncShow [data-k="past"]'); eq(await text('#ncList .nc-row'), ['Penny Past Stayed past three months · Humana Med Supp, from about Jun 1, 2026 Stayed'], `${at}: past 90 days`);
      await page.click('#ncShow [data-k="call"]'); await page.click('#ncCsvBtn');
      const csv = await page.evaluate(() => saved); eq([csv[0], csv[1].split('\n').length, csv[1].split('\n').find(l => /^Walter/.test(l))], ['test-new-clients-2026-12-28.csv', 4, 'Walter Newman|No|Aetna|Medicare Advantage||2027-01-01||Before it starts|Needs help, look again Dec 30|2026-12-30||2026-12-28|Needs help||300|(303) 555-0191'], `${at}: the CSV`);
      // Call mode works the same list: the one with a number
      await page.click('#view-newclients .cm-start'); eq([await text('.cm-who'), await text('.cm-step'), (await text('.cm-more li')).length, await text('.cm-out')], [['SAMPLE, ALICE M'], ['1 of 1'], 4, ['✓ All good', '\ue113 Needs help', '✉︎ Left a voicemail', '↻ No answer', '→ Skip']], `${at}: Call mode`);
      await page.click('.cm-out[data-out="voicemail"]'); await page.waitForSelector('.cm-end'); eq([posts.pop(), await text('.cm-end .cm-why')], [{ action: 'log', id: id('SAMPLE, ALICE M'), s: 'card', o: 'vm' }, ['1 call: 1 voicemail.', '1 person on the list has no phone number yet.']], `${at}: one tap for how it went`);
      await page.click('[data-cm="back"]'); await page.waitForSelector('.cm-out'); eq(posts.pop(), { action: 'restore', id: id('SAMPLE, ALICE M'), rec: null }, `${at}: Back`);
      await page.click('[data-cm="close"]');
      // no calls for them, by the keyboard: Escape closes, Tab stays inside
      await page.click('#ncList .nc-row:nth-child(1) .nc-open'); await page.keyboard.press('Shift+Tab'); ok(await page.evaluate(() => !!document.activeElement.closest('#ncBg')), `${at}: Tab stays in the card`);
      await page.keyboard.press('Escape'); await closed(); n++;
      await page.click('#ncList .nc-row:nth-child(1) .nc-open'); await page.click('[data-nc="aside"]'); await closed(); await toast('No calls for Will Demo.');
      eq(errors, [], `${at}: no page errors`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`newclients.test.js: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
