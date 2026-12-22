'use strict';
// Turning 65 (t65.js, in the summary as DATA.t65): the people about to come onto Medicare and their enrollment
// windows. The same test in Roost and HiStak. Synthetic names and dates only. Run: node test/t65.test.js
const assert = require('assert');
const { buildT65, t65Home, applyAction, sanitizeState, isEmptyState, windowsFor, nextAep, STAGES, PLANS, MAX_ITEMS, CALL_DAYS } = require('../t65.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };
const one = (it, today) => buildT65({ n: 2, items: { p1: Object.assign({ stage: 'new' }, it) } }, [], { today }).people[0];

// ---- the windows, by Medicare's rules ----
{
  const ym = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
  const W = windowsFor({ born: '1962-03' });
  eq([ym(W.t65), ym(W.eff), ym(W.win[0]), ym(W.win[1]), ym(W.medigap[0]), ym(W.medigap[1]), ym(W.talk), W.delayed],
    ['2027-03', '2027-03', '2026-12', '2027-06', '2027-03', '2027-08', '2026-09', false], 'turning 65 in March: IEP Dec-Jun, Medigap Mar-Aug, talk from Sep');
  const F = windowsFor({ born: '1962-03', first: true });
  eq([ym(F.eff), ym(F.win[0]), ym(F.win[1]), ym(F.medigap[1])], ['2027-02', '2026-11', '2027-05', '2027-07'], 'born on the 1st: everything a month earlier');
  const D = windowsFor({ born: '1960-05', partb: '2027-04' });
  eq([D.delayed, ym(D.eff), ym(D.win[0]), ym(D.win[1]), ym(D.medigap[0]), ym(D.medigap[1]), ym(D.talk)],
    [true, '2025-05', '2027-02', '2027-06', '2027-04', '2027-09', '2026-10'], 'Part B put off (still working): the windows follow Part B');
  eq(windowsFor({ born: '1962-03', partb: '2027-03' }).delayed, false, 'Part B in the month they turn 65 is not put off');
}

// ---- where a person is, and what to do ----
{
  const P = { name: 'Sample, Ruth', born: '1962-03' };
  eq(one(P, '2026-08-15').phase, 'later', 'more than six months out: later');
  ok(/Medicare from Mar 1, 2027\. Start the conversation in Sep 2026\./.test(one(P, '2026-08-15').next), 'later: when Medicare starts and when to talk');
  const soon = one(P, '2026-09-01');
  eq([soon.phase, soon.due, soon.closes_in], ['soon', true, 91], 'six months out: talk now, due a call, 91 days until the window opens');
  ok(/Their window opens Dec 1, 2026\. Talk now/.test(soon.next), '... the window opens Dec 1');
  const win = one(P, '2026-12-15');
  eq([win.phase, win.signup_by, win.cover_from, win.window, win.medigap], ['window', '2027-02-28', '2027-03-01',
    { start: '2026-12-01', end: '2027-06-30', kind: 'iep' }, { start: '2027-03-01', end: '2027-08-31' }], 'in the window: sign up by Feb 28 for cover from Mar 1');
  ok(/^Sign up by Feb 28, 2027 for cover from Mar 1, 2027\. The window closes Jun 30, 2027\.$/.test(win.next), '... in words');
  const late = one(P, '2027-04-10');
  eq([late.phase, late.signup_by], ['window', null], 'in the window after Medicare could start: no sign-up-by date');
  ok(/Cover starts the 1st of the month after they sign up\. Medicare Advantage or Part D until Jun 30, 2027; Medigap with no health questions until Aug 31, 2027\./.test(late.next), '... cover from the month after');
  const mg = one(P, '2027-07-01');
  eq([mg.phase, mg.phase_label, mg.closes_in], ['medigap', 'Medigap window', 61], 'after the IEP: the Medigap window, 61 days left');
  const gone = one(P, '2027-09-01');
  eq([gone.phase, gone.due], ['missed', false], 'after both: windows closed, no call due');
  ok(/Annual Enrollment Period, Oct 15, 2027 to Dec 7, 2027/.test(gone.next), '... next: AEP');
  eq(nextAep('2027-12-08'), { start: '2028-10-15', end: '2028-12-07' }, 'after Dec 7: next year’s AEP');
  const w = one({ name: 'Demo, Al', born: '1960-05', partb: '2027-04' }, '2026-08-01');
  eq([w.phase, w.delayed, w.window.kind], ['working', true, 'sep'], 'past 65, Part B put off: on employer cover');
  ok(/Part B from Apr 1, 2027\. Start the conversation in Oct 2026\./.test(w.next), '... when to talk');
  eq(one({ name: 'Demo, Al', born: '1960-05', partb: '2027-04' }, '2026-12-15').phase, 'soon', '... then talk now');
  // calls
  eq(one(Object.assign({ called: '2026-12-01', stage: 'contacted' }, P), '2026-12-15').due, false, 'a call two weeks ago: not due');
  eq(one(Object.assign({ called: '2026-11-01', stage: 'contacted' }, P), '2026-12-15').due, true, `no call for ${CALL_DAYS}+ days: due`);
  // enrolled
  const en = one(Object.assign({}, P, { stage: 'enrolled', plan: 'ma', enrolled: '2027-01-12' }), '2027-02-01');
  eq([en.phase, en.due, en.plan_label], ['enrolled', false, 'Medicare Advantage'], 'enrolled: off the call list');
  eq(en.next, 'Enrolled Jan 12, 2027 in Medicare Advantage. Trial right: if they leave the plan by Feb 29, 2028, a Medigap plan with no health questions.', 'Medicare Advantage at 65: the trial right for a year');
  ok(/Medigap with no health questions until Aug 31, 2027/.test(one(Object.assign({}, P, { stage: 'enrolled', plan: 'pdp' }), '2027-02-01').next), 'Part D only: Medigap still open');
  eq(one(Object.assign({}, P, { stage: 'enrolled', plan: 'ms', enrolled: '2027-01-12' }), '2027-02-01').next, 'Enrolled Jan 12, 2027 in Medicare Supplement.', 'a Supplement: nothing more');
  eq(one(Object.assign({}, P, { stage: 'lost' }), '2026-12-15').phase, 'lost', 'not going ahead');
}

// ---- saving ----
{
  const T = '2026-12-15';
  let st = null, r;
  r = applyAction(st, { action: 'add', name: '  Sample,   Ruth ', born: '1962-03', rel: 'spouse', who: 'SAMPLE, ALICE', note: 'Calls after 4' }, T); st = r.state;
  eq([r.id, st.items.p1], ['p1', { name: 'Sample, Ruth', born: '1962-03', rel: 'spouse', who: 'SAMPLE, ALICE', stage: 'new', added: T, note: 'Calls after 4' }], 'a person, tidied');
  r = applyAction(st, { action: 'add', name: 'Demo <b>Al</b>', born: '1960-05', partb: '2027-04', first: true }, T); st = r.state;
  eq(st.items.p2, { name: 'Demo b Al /b', born: '1960-05', first: true, partb: '2027-04', stage: 'new', added: T }, 'markup stripped; born on the 1st; Part B put off');
  r = applyAction(st, { action: 'called', id: 'p1' }, T); st = r.state;
  eq([st.items.p1.stage, st.items.p1.called], ['contacted', T], 'a call logged: contacted, today');
  r = applyAction(st, { action: 'stage', id: 'p1', stage: 'appt', date: '2026-12-10' }, T); st = r.state;
  eq([st.items.p1.stage, st.items.p1.called], ['appt', '2026-12-10'], 'an appointment, on a date');
  r = applyAction(st, { action: 'stage', id: 'p1', stage: 'enrolled', plan: 'mspd' }, T); st = r.state;
  eq([st.items.p1.stage, st.items.p1.plan, st.items.p1.enrolled], ['enrolled', 'mspd', T], 'enrolled in a Supplement and Part D, today');
  r = applyAction(st, { action: 'stage', id: 'p1', stage: 'contacted' }, T); st = r.state;
  ok(!st.items.p1.plan && !st.items.p1.enrolled, 'back from enrolled: no plan or date');
  r = applyAction(st, { action: 'edit', id: 'p2', partb: '', rel: 'referral', who: 'Bob Example', note: '' }, T); st = r.state;
  eq(st.items.p2, { name: 'Demo b Al /b', born: '1960-05', first: true, rel: 'referral', who: 'Bob Example', stage: 'new', added: T }, 'edit: Part B cleared, a referrer');
  r = applyAction(st, { action: 'edit', id: 'p2', rel: '' }, T); st = r.state;
  ok(!st.items.p2.rel && !st.items.p2.who, 'no relation: the name goes too');
  const was = st.items.p2;
  r = applyAction(st, { action: 'delete', id: 'p2' }, T); st = r.state;
  ok(!st.items.p2, 'deleted');
  r = applyAction(st, { action: 'restore', id: 'p2', item: was }, T); st = r.state;
  eq(st.items.p2, was, 'Undo puts them back');
  throws(() => applyAction(st, { action: 'add', born: '1962-03' }, T), /their name/, 'a name is needed');
  throws(() => applyAction(st, { action: 'add', name: 'X', born: '1962-13' }, T), /month and year/, 'a month that is not one');
  throws(() => applyAction(st, { action: 'add', name: 'X', born: '1990-01' }, T), /check the year/, 'turning 65 decades away');
  throws(() => applyAction(st, { action: 'add', name: 'X', born: '1940-01' }, T), /check the year/, 'turned 65 long ago');
  throws(() => applyAction(st, { action: 'add', name: 'X', born: '1962-03', partb: '2026-01' }, T), /after the month they turn 65/, 'Part B put off must be after 65');
  throws(() => applyAction(st, { action: 'add', name: 'X', born: '1962-03', rel: 'boss', who: 'Y' }, T), /how you know them/, 'a relation that is not one');
  throws(() => applyAction(st, { action: 'stage', id: 'p1', stage: 'sold' }, T), /pick a stage/, 'a stage that is not one');
  throws(() => applyAction(st, { action: 'stage', id: 'p1', stage: 'enrolled', plan: 'gold' }, T), /pick the plan/, 'a plan that is not one');
  throws(() => applyAction(st, { action: 'called', id: 'p1', date: '2026-12-16' }, T), /future/, 'not a call tomorrow');
  throws(() => applyAction(st, { action: 'edit', id: 'p99' }, T), /no one/, 'no such person');
  throws(() => applyAction(st, { action: 'edit', id: '__proto__' }, T), /invalid person id/, 'ids are checked');
  throws(() => applyAction(st, { action: 'noop' }, T), /invalid person id/, 'no action without an id');
  throws(() => applyAction(st, { action: 'nope', id: 'p1' }, T), /unknown action/, 'unknown action');
  const full = { n: 1, items: {} };
  for (let i = 1; i <= MAX_ITEMS; i++) full.items['p' + i] = { name: 'x' + i, born: '1962-01' };
  throws(() => applyAction(full, { action: 'add', name: 'one more', born: '1962-01' }, T), /at most/, `at most ${MAX_ITEMS}`);
  eq(sanitizeState({ n: 'x', items: { p3: { name: 'Ok', born: '1962-04', stage: 'zzz', plan: 'ma', called: '2026-02-30' }, bad: { name: 'x', born: '1962-01' }, p4: { name: '', born: '1962-01' }, p5: { name: 'No date' }, p6: { name: 'Proto', born: '1962-01', __proto__: { x: 1 } } } }),
    { n: 7, items: { p3: { name: 'Ok', born: '1962-04', stage: 'new' }, p6: { name: 'Proto', born: '1962-01', stage: 'new' } } }, 'saved state is tidied: bad ids, no name, no birth month, a bad stage and date dropped');
  eq([isEmptyState(null), isEmptyState({ items: {} }), isEmptyState(st)], [true, true, false], 'empty state');
  ok(Object.keys(STAGES).length === 5 && PLANS.mspd === 'Medicare Supplement + Part D', 'stages and plans');
}

// ---- the page's data ----
{
  const T = '2026-12-15';
  let st = null;
  for (const o of [
    { name: 'Window, Wendy', born: '1962-03', rel: 'spouse', who: 'Sample, Alice' },   // in the IEP, sign up by Feb 28
    { name: 'Closing, Carl', born: '1961-09' },                                        // IEP Jun-Dec 2026: closes Dec 31
    { name: 'Gap, Gina', born: '1961-07' },                                            // IEP to Oct; Medigap to Dec 31
    { name: 'Soon, Sam', born: '1962-06' },                                            // window opens Mar 1
    { name: 'Later, Lou', born: '1963-01' },
    { name: 'Past, Pat', born: '1960-01' },
    { name: 'Done, Dee', born: '1961-11' },
    { name: 'Lost, Lee', born: '1962-02' },
  ]) st = applyAction(st, Object.assign({ action: 'add' }, o), '2026-06-01').state;
  st = applyAction(st, { action: 'called', id: 'p4', date: '2026-12-10' }, T).state;
  st = applyAction(st, { action: 'stage', id: 'p7', stage: 'enrolled', plan: 'ma', date: '2026-11-20' }, T).state;
  st = applyAction(st, { action: 'stage', id: 'p8', stage: 'lost' }, T).state;
  const D = buildT65(st, [{ client: 'SAMPLE, ALICE' }, { client: 'EXAMPLE, BOB' }], { today: T });
  eq(D.people.map(p => [p.name, p.phase]), [['Closing, Carl', 'window'], ['Window, Wendy', 'window'], ['Gap, Gina', 'medigap'], ['Soon, Sam', 'soon'],
    ['Later, Lou', 'later'], ['Past, Pat', 'missed'], ['Done, Dee', 'enrolled'], ['Lost, Lee', 'lost']], 'most urgent first: closing soonest, then Medigap, then talk now');
  eq(D.people[1].client, 'SAMPLE, ALICE', 'the client they came through is linked to the book, whatever the case');
  eq(D.people[0].client, null, 'no one named: no link');
  const t = D.totals;
  eq([t.people, t.open, t.window, t.medigap, t.soon, t.later, t.missed, t.enrolled, t.lost, t.due, t.enrolled_year, t.by_plan],
    [8, 4, 2, 1, 1, 1, 1, 1, 1, 3, 1, { ma: 1 }], 'the totals: four to act on, three due a call (Sam was called last week)');
  eq(t.signup_month, 0, 'no one has to sign up by the end of this month');
  eq(D.months.length, 12, 'the year ahead, month by month');
  eq([D.months[0].month, D.months[0].label, D.months[3].month, D.months[3].starting, D.months[0].opening, D.months[3].opening, D.months[2].opening], ['2026-12', 'Dec', '2027-03', 1, 1, 1, 0],
    'Wendy’s window opened in December and her Medicare starts in March; Sam’s window opens in March');
  ok(D.months.every(m => m.starting >= 0) && !D.months.some(m => m.month === '2027-02' && m.starting), 'Lee (not going ahead) is not counted');
  const H = D.home;
  eq([H.count, H.due, H.window, H.rows.length, H.more], [4, 3, 3, 4, 0], 'Home: four people to act on');
  eq(H.rows.map(r => r.name), ['Closing, Carl', 'Window, Wendy', 'Gap, Gina', 'Soon, Sam'], '... in the same order');
  ok(/^In their window until Dec 31, 2026\. Not called yet\.$/.test(H.rows[0].text), 'Carl: the window closes this month, not called');
  ok(/^Sign up by Feb 28, 2027 for cover from Mar 1, 2027\./.test(H.rows[1].text), 'Wendy: sign up by');
  ok(/^Medigap with no health questions until Dec 31, 2026\./.test(H.rows[2].text), 'Gina: the Medigap window');
  eq(H.rows[3].text, 'Window opens Mar 1, 2027: talk now.', 'Sam: talk now (called last week, so no nudge)');
  eq(t65Home({ people: [], totals: { window: 0, medigap: 0 } }), null, 'no one to act on: no Home card');
  const E = buildT65(null, [], { today: T });
  eq([E.people.length, E.totals.people, E.home, E.months.length], [0, 0, null, 12], 'an empty list');
}

// ---- phone numbers, and a call with no answer ----
{
  const T = '2026-12-15', born = '1962-03';
  const add = o => applyAction(null, Object.assign({ action: 'add', name: 'Window, Wendy', born }, o), T).state;
  eq(['(303) 555-0142', '303.555.0142', '+1 303 555 0142 ext 9'].map(p => add({ phone: p }).items.p1.phone), ['3035550142', '3035550142', '3035550142'], 'a number however it is typed, kept as 10 digits');
  ok(!('phone' in add({ phone: '' }).items.p1), 'no number: nothing kept');
  for (const bad of ['555-0142', '303 555 0142 or 0143', 'call her son', '003 555 0142']) throws(() => add({ phone: bad }), /10 digits/, `not a phone number: ${bad}`);
  let st = add({ phone: '(303) 555-0142', note: 'Mornings' });
  const one = (s, t) => buildT65(s, [], { today: t || T }).people[0];
  eq([one(st).phone, one(st).phone_fmt, one(st).tel, one(st).sms], ['3035550142', '(303) 555-0142', 'tel:+13035550142', 'sms:+13035550142'], 'the page gets the number, and its Call and Text links');
  eq([one(add({})).phone, one(add({})).tel], ['', ''], 'none: empty');
  st = applyAction(st, { action: 'edit', id: 'p1', note: 'Evenings' }, T).state;
  eq(st.items.p1.phone, '3035550142', 'an edit that does not mention it keeps it');
  ok(!('phone' in applyAction(st, { action: 'edit', id: 'p1', phone: '' }, T).state.items.p1), 'cleared');
  // tried: not due a call until the day, then due again; nothing else changes
  const D0 = buildT65(st, [], { today: T });
  eq([D0.people[0].due, D0.totals.due, D0.home.due], [true, 1, 1], 'due a call');
  const tried = applyAction(st, { action: 'tried', id: 'p1', days: 3 }, T).state;
  eq([tried.items.p1.again, tried.items.p1.stage, tried.items.p1.called], ['2026-12-18', 'new', undefined], 'tried: again in three days, no call logged');
  const D1 = buildT65(tried, [], { today: T });
  eq([D1.people[0].due, D1.totals.due, D1.home.due, D1.home.count], [false, 0, 0, 1], 'not due while waiting; still on Home');
  eq(['2026-12-17', '2026-12-18', '2026-12-19'].map(d => one(tried, d).due), [false, true, true], 'due again on its day');
  eq(applyAction(st, { action: 'tried', id: 'p1', days: 5 }, '2026-12-29').state.items.p1.again, '2027-01-03', 'over the year end');
  for (const bad of [0, 15, 1.5, 'x', null]) throws(() => applyAction(st, { action: 'tried', id: 'p1', days: bad }, T), /1 to 14 days/, `days: ${bad}`);
  ok(!('again' in applyAction(tried, { action: 'called', id: 'p1' }, T).state.items.p1), 'a call logged clears it');
  ok(!('again' in applyAction(tried, { action: 'stage', id: 'p1', stage: 'appt' }, T).state.items.p1), 'so does an appointment');
  ok(!('again' in sanitizeState({ items: { p1: { name: 'X', born, stage: 'lost', again: '2026-12-18' } } }).items.p1), 'not kept for someone not going ahead');
  eq(sanitizeState({ items: { p1: { name: 'X', born, phone: '12', again: '2026-13-01' } } }).items.p1, { name: 'X', born, stage: 'new' }, 'a bad saved number or day is dropped');
}

console.log(`t65: ${n} checks passed`);
