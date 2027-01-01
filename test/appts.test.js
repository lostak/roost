'use strict';
// Appointments (todos.js: a to-do with a place): what a typed line says about where and with whom, the text to confirm one and
// the one after a no-show, the reminder an hour before, what a change does to a yes, how it went and how many are kept; the
// Agenda, Prospects and the calendar file they are on; then the real page on the real server, phone and desktop size. The same
// file in Roost and HiStak. Run: node test/appts.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const path = require('path');
const T = require('../todos.js');
const { buildAgenda, toIcs } = require('../agenda.js');
const { buildProspects } = require('../prospects.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };
const TODAY = '2026-12-26';   // a Saturday
const ALICE = 'SAMPLE, ALICE', BO = 'EXAMPLE, BO', A = T.clientId(ALICE), B = T.clientId(BO);
const PEOPLE = [{ id: A, name: ALICE }, { id: B, name: BO }, { id: 'q3', name: 'Zoe Demo' }, { id: 'p2', name: 'Will Placeholder' }];

// ---- the line ----
const read = (s, o) => { const r = T.parseQuick(s, Object.assign({ today: TODAY, now: 600, clients: PEOPLE }, o)); return [r.title, r.date, r.time, r.how, r.where, r.cid || r.pid]; };
for (const [s, want] of [
  ['meet Alice Sample Thursday 2pm at 12 Oak St', ['Meet Alice Sample', '2026-12-31', '14:00', 'place', '12 Oak St', A]],
  ['meet with Alice Sample at 2 tomorrow at Blue Spruce Cafe', ['Meet with Alice Sample', '2026-12-27', '14:00', 'place', 'Blue Spruce Cafe', A]],
  ['meet Alice Sample at 4 W Main Street, Apt 2B monday at 9', ['Meet Alice Sample', '2026-12-28', '09:00', 'place', '4 W Main Street, Apt 2B', A]],
  ['home visit Alice Sample monday 11am, 4450 S Ash Ave Apt 3', ['Home visit Alice Sample', '2026-12-28', '11:00', 'home', '4450 S Ash Ave Apt 3', A]],
  ['visit Bo Example at his house friday at noon', ['Visit Bo Example', '2027-01-01', '12:00', 'home', '', B]],
  ['phone appointment with Bo Example Jan 8 at 9:30', ['Phone appointment with Bo Example', '2027-01-08', '09:30', 'phone', '', B]],
  ['appointment with Bo Example at my office friday 1pm', ['Appointment with Bo Example', '2027-01-01', '13:00', 'office', '', B]],
  ['zoom with Zoe Demo friday 10am', ['Zoom with Zoe Demo', '2027-01-01', '10:00', 'video', '', 'q3']],
  ['video call with Bo Example wed 4pm https://zoom.us/j/12345?pwd=ab', ['Video call with Bo Example', '2026-12-30', '16:00', 'video', 'https://zoom.us/j/12345?pwd=ab', B]],
  ['Lunch with Zoe Demo tuesday 12:30 at The Corner Room', ['Lunch with Zoe Demo', '2026-12-29', '12:30', 'place', 'The Corner Room', 'q3']],
  ['Alice Sample appointment tomorrow at 3', ['Alice Sample appointment', '2026-12-27', '15:00', 'open', '', A]],
  ['meet Will Placeholder tomorrow 5pm', ['Meet Will Placeholder', '2026-12-27', '17:00', 'open', '', 'p2']],
  // things to do, not appointments
  ['schedule a meeting with Bo Example tomorrow', ['Schedule a meeting with Bo Example', '2026-12-27', null, '', '', B]],
  ['prepare for the appointment with Alice Sample monday', ['Prepare for the appointment with Alice Sample', '2026-12-28', null, '', '', A]],
  ['call Alice Sample at 2', ['Call Alice Sample', '2026-12-26', '14:00', '', '', A]],
  ['call Zoe Demo tomorrow', ['Call Zoe Demo', '2026-12-27', null, '', '', 'q3']],
  ['meeting at 12 Oak St monday 9am', ['Meeting at 12 Oak St', '2026-12-28', '09:00', '', '', null]],
  ['lunch noon tomorrow', ['Lunch', '2026-12-27', '12:00', '', '', null]],
]) eq(read(s), want, s);
eq(read('Thursday 2pm at 12 Oak St', { cid: 'q3', meet: true }), ['Appointment with Zoe Demo', '2026-12-31', '14:00', 'place', '12 Oak St', 'q3'], 'the box for one person: only when and where');
eq(read('tomorrow 9:30 at the Blue Spruce', { cid: 'q3', meet: true }), ['Appointment with Zoe Demo', '2026-12-27', '09:30', 'place', 'the Blue Spruce', 'q3'], '... at a place by its name');
eq(read('tomorrow at 10 by phone', { cid: A, meet: true }), ['Appointment with Alice Sample', '2026-12-27', '10:00', 'phone', '', A], '... or by phone');

// ---- the texts ----
const text = (o, k, today) => T.apptText(k || 'confirm', Object.assign({ first: 'Alice', date: '2026-12-27', time: '14:00', how: 'place', where: '12 Oak St' }, o), o.words, today || TODAY);
eq(text({}), 'Hi Alice, this is to confirm our appointment tomorrow at 2:00 PM at 12 Oak St. Does that still work for you?', 'tomorrow, at a place');
eq(text({ how: 'home', where: '12 Oak St' }), 'Hi Alice, this is to confirm our appointment tomorrow at 2:00 PM at your home. Does that still work for you?', 'their own address isn’t told to them');
eq(text({ how: 'office', where: '100 Main St', date: '2027-01-08', time: '09:05' }), 'Hi Alice, this is to confirm our appointment on Friday, Jan 8 at 9:05 AM at my office, 100 Main St. Does that still work for you?', 'a day further off, at the office');
eq(text({ how: 'phone', where: '', date: TODAY, time: null }), 'Hi Alice, this is to confirm our appointment today by phone (I’ll call you). Does that still work for you?', 'today, with no time');
eq(text({ how: 'video', where: 'https://zoom.us/j/1' }), 'Hi Alice, this is to confirm our appointment tomorrow at 2:00 PM on video. Does that still work for you? The link: https://zoom.us/j/1', 'the link goes with it');
eq(text({ how: 'open', where: '', first: '' }), 'Hi there, this is to confirm our appointment tomorrow at 2:00 PM. Does that still work for you?', 'nothing made up about where or who');
eq(text({ date: TODAY }, 'missed'), 'Hi Alice, sorry we missed each other today at 2:00 PM. When would be a better time for you?', 'after a no-show');
eq(text({ date: '2026-12-24' }, 'missed'), 'Hi Alice, sorry we missed each other on Thursday at 2:00 PM. When would be a better time for you?', '... two days on');
eq(text({ words: 'See you {when}{place}, {first}! {other}' }), 'See you tomorrow at 2:00 PM at 12 Oak St, Alice! {other}', 'the agent’s own words');

// ---- kept, changed, done ----
let st = null; const act = (o, d) => { const r = T.applyAction(st, o, d || TODAY); st = r.state; return r; }, item = id => st.i.find(x => x.id === id);
const id = act({ action: 'add', text: 'Meet {c}', date: '2026-12-27', time: '14:00', cid: A, how: 'place', where: ' 12  Oak <b>St ' }).id;
eq(item(id), { id, t: 'Meet {c}', d: '2026-12-27', h: '14:00', c: A, m: 'place', w: '12 Oak b St' }, 'kept, tidied');
act({ action: 'asked', id }); act({ action: 'sure', id }); eq([item(id).s, item(id).k], [TODAY, 1], 'texted, and they said yes');
act({ action: 'edit', id, text: 'Meet {c} about Plan G' }); eq(item(id).k, 1, 'new words change nothing about it');
act({ action: 'edit', id, time: '14:00', where: '12 Oak b St' }); eq(item(id).k, 1, 'nor does saving it as it was');
act({ action: 'edit', id, time: '15:00' }); eq([item(id).s, item(id).k], [undefined, undefined], 'another time: their yes was to the old one');
act({ action: 'sure', id }); act({ action: 'move', id, date: '2026-12-28' }); eq(item(id).k, undefined, 'another day too'); act({ action: 'sure', id }); act({ action: 'edit', id, where: 'Blue Spruce Cafe' }); eq(item(id).k, undefined, 'and another place');
act({ action: 'sure', id }); act({ action: 'sure', id, on: false }); eq(item(id).k, undefined, 'taken back');
act({ action: 'edit', id, pid: 'q3' }); eq([item(id).c, item(id).p], [undefined, 'q3'], 'with a prospect instead: one person at a time'); act({ action: 'edit', id, cid: A }); eq([item(id).c, item(id).p], [A, undefined], 'and back');
act({ action: 'done', id, out: 'kept' }); eq([item(id).x, item(id).o], [TODAY, 'kept'], 'they were there');
const id2 = act({ action: 'add', text: 'Zoom with {c}', date: '2026-12-27', time: '00:30', pid: 'q3', how: 'video' }).id, id3 = act({ action: 'add', text: 'Call {c}', date: TODAY, cid: B }).id, id4 = act({ action: 'add', text: 'Review {c}', date: TODAY, time: '10:00', cid: B, how: 'office', repeat: '1y' }).id;
act({ action: 'sure', id: id4 }); const rep = act({ action: 'done', id: id4, out: 'noshow' }); eq([item(rep.copy).o, item(id4).d, item(id4).k, item(id4).o], ['noshow', '2027-12-26', undefined, undefined], 'a yearly one: this one missed, the next one not confirmed yet');
act({ action: 'edit', id: id3, how: 'phone' }); act({ action: 'edit', id: id3, how: '' }); eq(item(id3).m, undefined, 'back to a plain to-do');
throws(() => act({ action: 'sure', id: id3 }), /no open appointment/, 'a to-do has no yes'); throws(() => act({ action: 'done', id: id3, out: 'kept' }), /no appointment/, 'nor a no-show');
throws(() => act({ action: 'add', text: 'x', how: 'moon' }), /how you meet/, 'a way to meet there is'); throws(() => act({ action: 'add', text: 'x', pid: 'q3; drop' }), /pick the person/, 'a person by number'); throws(() => act({ action: 'done', id: id2, out: 'late' }), /how it went/, 'kept or a no-show'); throws(() => act({ action: 'words', kind: 'other', text: 'x' }), /unknown message/, 'two texts');
act({ action: 'words', kind: 'confirm', text: '{first}, see you {when}!' });
const V = T.buildTodos(st, [ALICE, BO], { today: TODAY, people: { q3: { name: 'Zoe Demo', phone: '3035550142' } } }), z = V.items.find(x => x.id === id2);
eq([z.title, z.name, z.phone, z.appt.how_label, z.appt.said, z.appt.text], ['Zoom with Zoe Demo', 'Zoe Demo', '3035550142', 'On video', 'Not confirmed', 'Zoe, see you tomorrow at 12:30 AM!'], 'a prospect by name, with your words');
eq(V.appts, { open: 2, kept: 1, noshow: 1, days: 90 }, 'how many are kept'); eq(T.buildTodos(st, [], { today: TODAY }).items.find(x => x.id === id2).title, 'Zoom with your client', 'someone deleted since');
act({ action: 'words', kind: 'confirm', text: T.WORDING.confirm }); eq(st.t, undefined, 'the usual words aren’t kept'); act({ action: 'words', kind: 'missed', text: 'Call me' }); ok(!T.isEmptyState({ i: [], t: { missed: 'Call me' } }), 'your words alone are worth keeping'); act({ action: 'words', kind: 'missed', text: '' }); eq(st.t, undefined, '... until taken back');
eq(T.sanitizeState({ i: [{ id, t: 'x', d: TODAY, m: 'nope', w: 'y', s: TODAY, k: 1 }, { id: id2, t: 'x', d: TODAY, m: 'phone', k: 'yes', o: 'kept', p: 'z9' }] }).i, [{ id, t: 'x', d: TODAY }, { id: id2, t: 'x', d: TODAY, m: 'phone' }], 'only what it knows is kept');

// ---- when to remind, and the next one of each person ----
eq([T.remindAt({ d: TODAY, h: '14:00' }), T.remindAt({ d: TODAY, h: '14:00', m: 'phone' }), T.remindAt({ d: '2027-01-01', h: '00:30', m: 'open' }), T.remindAt({ d: TODAY, m: 'open' })],
  [{ d: TODAY, h: '14:00' }, { d: TODAY, h: '13:00' }, { d: '2026-12-31', h: '23:30' }, null], 'a to-do at its time, an appointment an hour before');
act({ action: 'add', text: 'Meet {c}', date: '2026-12-29', time: '09:00', pid: 'q3', how: 'phone' }); eq(T.apptDays(st, TODAY).q3, { date: '2026-12-27', time: '00:30', id: id2 }, 'the next one with each person');

// ---- times to offer ----
{
  let s = null; const go = (o, d) => { const r = T.applyAction(s, o, d || TODAY); s = r.state; return r.id; }, free = o => T.freeTimes(s, Object.assign({ today: TODAY }, o)), on = d => free().filter(x => x.startsWith(d)).map(x => x.slice(11, 13)).join();
  eq([free()[0], on('2026-12-27'), on('2026-12-28')], ['2026-12-28T09:00', '', '09,10,11,12,13,14,15,16'], 'every hour of the working week, from the next day on');
  eq([on('2026-12-31'), on('2027-01-01'), on('2027-01-04').length > 0], ['09,10,11,12,13,14,15,16', '', true], 'not on New Year’s Day');
  eq(['2027-05-31', '2027-07-04', '2027-09-06', '2027-11-25', '2027-11-26', '2027-12-25', '2027-01-01'].map(T.isHoliday).concat(['2027-05-24', '2027-09-13', '2027-11-18', '2027-11-19', '2027-12-24'].map(T.isHoliday)), [true, true, true, true, true, true, true, false, false, false, false, false], 'the holidays nobody meets on');
  eq(T.pickTimes(free()), ['2026-12-28T10:00', '2026-12-28T14:00', '2026-12-29T11:00'], 'to start with: a morning and an afternoon, then the next day');
  go({ action: 'add', text: 'Meet {c}', date: '2026-12-28', time: '10:30', cid: A, how: 'home' }); go({ action: 'add', text: 'Call the bank', date: '2026-12-28', time: '14:00' });
  eq(on('2026-12-28'), '09,12,13,15,16', 'an hour and a half around an appointment, only its own hour for a to-do'); eq(T.pickTimes(free()), ['2026-12-28T09:00', '2026-12-28T13:00', '2026-12-29T11:00'], 'around them');
  const of = go({ action: 'add', text: 'Set a time with {c}', pid: 'q3', date: '2026-12-27', offer: ['2026-12-29T11:00', '2026-12-28T09:00', '2026-12-28T13:00'] }), it = () => s.i.find(x => x.id === of);
  eq(it().f, ['2026-12-28T09:00', '2026-12-28T13:00', '2026-12-29T11:00'], 'kept, soonest first'); eq([on('2026-12-28'), on('2026-12-29')], ['12,15,16', '09,10,12,13,14,15,16'], 'nobody else is offered those'); ok(free({ not: of }).includes('2026-12-28T09:00'), '... they are');
  const v = T.buildTodos(s, [ALICE], { today: TODAY, people: { q3: { name: 'Zoe Demo' } } }), o = v.items.find(x => x.id === of); eq([o.title, o.offer.times.map(x => x.label)], ['Set a time with Zoe Demo', ['Mon, Dec 28, 9:00 AM', 'Mon, Dec 28, 1:00 PM', 'Tue, Dec 29, 11:00 AM']], 'to pick from');
  const ag = buildAgenda({ todos: v, prospects: buildProspects({ n: 5, items: { q3: { name: 'Zoe Demo', src: 'online', stage: 'contacted', added: '2026-12-20', next: TODAY, step: 'Set a new time' } } }, [], { today: TODAY }) }, { today: TODAY }).items.filter(i => i.src === of || i.kind === 'prospect'); eq(ag.map(i => [i.kind, i.date, i.detail]), [['todo', '2026-12-27', 'Waiting for an answer · You offered Mon, Dec 28, 9:00 AM; Mon, Dec 28, 1:00 PM; Tue, Dec 29, 11:00 AM']], 'on the Agenda in place of the prospect’s step');
  go({ action: 'edit', id: of, text: 'Appointment with {c}', date: '2026-12-29', time: '11:00', how: 'phone' }); eq([it().k, it().f, it().h], [1, undefined, '11:00'], 'the one they picked: an appointment they said yes to');
  const o2 = go({ action: 'add', text: 'Set a time with {c}', cid: A, date: TODAY, offer: ['2026-12-30T11:00'] }); go({ action: 'edit', id: o2, date: '2026-12-30', time: '12:00', how: 'phone' }); eq(s.i.find(x => x.id === o2).k, undefined, 'another time than the ones offered isn’t');
  eq(text({ times: ['2026-12-27T10:00', '2026-12-29T14:00', '2027-01-05T09:00'] }, 'offer'), 'Hi Alice, would one of these times work for you: tomorrow at 10:00 AM, Tuesday at 2:00 PM or Tuesday, Jan 5 at 9:00 AM? If not, tell me what does.', 'the text'); eq(text({ times: ['2026-12-28T10:00'], words: 'Free {times}, {first}?' }, 'offer'), 'Free Monday at 10:00 AM, Alice?', '... in your words');
  go({ action: 'hours', from: '10:30', to: '13:00', days: '62' }); eq([s.h, on('2026-12-29'), on('2026-12-28'), on('2027-01-02')], [{ a: '10:30', b: '13:00', d: '26' }, '', '', '11,12'], 'your own hours and days'); go({ action: 'hours', from: '09:00', to: '17:00', days: '12345' }); eq(s.h, undefined, 'the usual ones aren’t kept');
  throws(() => go({ action: 'hours', from: '17:00', to: '09:00', days: '1' }), /end at least an hour/, 'the right way round'); throws(() => go({ action: 'hours', from: '09:00', to: '17:00', days: '' }), /day you work/, 'a day at least'); throws(() => go({ action: 'add', text: 'x', offer: ['2026-12-29T11:00'] }), /pick the person/, 'to someone'); throws(() => go({ action: 'add', text: 'x', cid: A, offer: ['soon'] }), /up to three/, 'times are times');
}

// ---- on the other pages ----
{
  const s = { n: 5, items: { q3: { name: 'Zoe Demo', src: 'online', stage: 'appt', added: '2026-12-20', next: '2026-12-22', step: 'Call' }, q4: { name: 'Bo Other', src: 'online', stage: 'contacted', added: '2026-12-20', next: TODAY } } };
  const D = buildProspects(s, [], { today: TODAY, appts: T.apptDays(st, TODAY) }), p = D.people.find(x => x.id === 'q3');
  eq([p.next, p.step, p.due, p.in_days, p.to_call, p.next_text], ['2026-12-27', 'Appointment', false, 1, false, 'Appointment: Dec 27, 2026 at 12:30 AM (tomorrow).'], 'a prospect’s next step is the appointment, and no call before it');
  eq([D.totals.due, D.followups.map(f => f.client || f.name).length], [1, 1], 'the other one is still due');
  const todos = T.buildTodos(st, [ALICE, BO], { today: TODAY, people: { q3: { name: 'Zoe Demo' } } }), ag = buildAgenda({ todos, prospects: D, soa: { missing: { 'prospect|q3': true } }, reviews: { clients: [{ id: 'r1', client: BO, status: 'booked', on: '2027-12-26', next: '' }] } }, { today: TODAY, days: 366 });
  eq(ag.items.filter(i => i.kind === 'appt').map(i => [i.title, i.date, i.time, i.detail]), [['Zoom with Zoe Demo', '2026-12-27', '00:30', 'Needs a Scope of Appointment · 12:30 AM · On video · Not confirmed'], ['Meet Zoe Demo', '2026-12-29', '09:00', 'Needs a Scope of Appointment · 9:00 AM · By phone · Not confirmed'], ['Review Bo Example', '2027-12-26', '10:00', '10:00 AM · At your office · Not confirmed · Every year']], 'on the Agenda, with the place and whether they said yes');
  eq(ag.items.filter(i => i.kind === 'prospect' || i.kind === 'review').map(i => i.title), ['Bo Other: next step'], 'and not a second time as the prospect’s step or the booked review');
  act({ action: 'edit', id: id2, how: 'place', where: '12 Oak St, Denver' }); const ics = toIcs(buildAgenda({ todos: T.buildTodos(st, [], { today: TODAY }) }, { today: TODAY }), { stamp: 0 }).replace(/\r\n /g, '');
  ok(/DTSTART:20261227T003000\r\nDURATION:PT1H/.test(ics) && ics.includes('LOCATION:12 Oak St\\, Denver') && ics.includes('TRIGGER:-PT1H'), 'the calendar file has the hour, the address and the reminder');
}

// ---- the page ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`appts: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch();
  try {
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(30000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const shot = async k => { if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `appt-${w}-${k}.png`) }); };
      const till = async (f, a) => { const end = Date.now() + 15000; for (;;) { const v = await p.evaluate(f, a); if (v) return v; if (Date.now() > end) throw new Error(`${at}: never came: ${f}`); await p.waitForTimeout(60); } };
      const bad = sel => p.evaluate(([s, W]) => {
        if (innerWidth !== W) return [`the page is ${innerWidth} wide: ${[...document.querySelectorAll('body *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > W + 1).slice(-3).map(e => e.outerHTML.slice(0, 120)).join(' | ')}`];
        const c = document.querySelector(s), r = c.getBoundingClientRect(), out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push('the page is wider than the screen'); if (c.scrollWidth > c.clientWidth + 1 || r.left < 0 || r.right > innerWidth || s.includes('.td-card') && Math.abs(r.left - (innerWidth - r.right)) > 1) out.push('it is cut off at the side');
        for (const b of c.querySelectorAll('button,a.btn,select,input')) if (b.offsetParent && b.type !== 'checkbox') { const q = b.getBoundingClientRect(); if (q.height < 43.5) out.push(`${b.id || b.textContent.trim()} is ${q.height} high`); if (b.tagName !== 'INPUT' && b.scrollWidth > b.clientWidth + 1) out.push(`${b.id || b.textContent.trim()} is cut off`); }
        return out;
      }, [sel, w]), fits = async (sel, m) => eq(await bad(sel), [], `${at}: ${m}`);
      const who = await p.evaluate(async () => { startTour = () => {}; await pqPost({ action: 'add', name: 'Zoe Sample', src: 'online', phone: '3035550142' }, ''); gotoView('agenda'); return DATA.clients.list.map(c => c.client).find(c => tdClients().filter(x => Todos.plainName(x.name) === Todos.plainName(c)).length === 1); });
      const nm = await p.evaluate(c => Todos.plainName(c), who), noon = await p.evaluate(() => Todos.parseQuick('x tomorrow', { today: isoToday() }).date);
      // a client without a number: typed in one line, on the card, no text to send by itself
      await p.click('#agApptBtn'); await fits('.td-card', 'the empty box'); await p.fill('#tdIn', `${nm} tomorrow 2pm at 12 Oak St`);
      eq([await p.inputValue('#tdDate'), await p.inputValue('#tdTime'), await p.inputValue('#tdHow'), await p.inputValue('#tdWhere')], [noon, '14:00', 'place', '12 Oak St'], `${at}: read as it's typed`);
      ok(/1:00 PM, an hour before/.test(await p.innerText('#tdRemRow')), `${at}: the reminder comes an hour before`); await fits('.td-card', 'filled in'); await shot('box');
      await p.click('.td-save'); await till(() => !document.getElementById('tdBg') && document.querySelectorAll('#agAppts .mt-row').length === 1);
      eq(await p.innerText('#agAppts .td-open b'), nm, `${at}: on the card at the top of Agenda`); ok(!(await p.innerHTML('#agAppts')).match(/(?:data-|href=|id=")[^"]*Sample/), `${at}: no name in an attribute`);
      // the prospect, with a number: the sheet opens with the text
      await p.evaluate(() => { gotoView('prospects'); }); if (await p.isVisible('.pq-row .row-more')) await p.click('.pq-row .row-more'); await p.click('[data-td="meeting"][data-pid]'); eq(await p.innerText('#tdTitle'), 'Appointment with Zoe Sample', `${at}: from their row`);
      await p.fill('#tdIn', 'tomorrow 9:30am at Blue Spruce Cafe'); await p.click('.td-save'); await p.waitForSelector('#mtBg'); await till(() => pqData().people[0].stage === 'appt'); await fits('#mtBg .td-card', 'the sheet'); await shot('sheet');
      const msg = 'Hi Zoe, this is to confirm our appointment tomorrow at 9:30 AM at Blue Spruce Cafe. Does that still work for you?'; eq(await p.innerText('#mtMsg'), msg, `${at}: the text to confirm it`);
      ok((await p.getAttribute('.mt-facts a', 'href')).endsWith('Blue%20Spruce%20Cafe'), `${at}: the place opens in maps`);
      if (touch) { eq(decodeURIComponent(await p.getAttribute('[data-mt="sent"]', 'href')), `sms:+13035550142?&body=${msg}`, `${at}: opens in Messages, to their number`); await p.evaluate(() => document.querySelector('[data-mt="sent"]').addEventListener('click', e => e.preventDefault())); await p.click('[data-mt="sent"]'); }
      else { await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await p.click('[data-mt="copy"]'); await till(async () => /Copied/.test(document.getElementById('fuToastMsg').textContent)); eq(await p.evaluate(() => navigator.clipboard.readText()), msg, `${at}: copied`); }
      await till(() => /Texted today/.test(document.getElementById('mtBg').textContent)); await p.click('[data-mt="edit"]'); await p.fill('#mtWords', '{first}, still good for {when}?'); await p.click('[data-mt="words"]'); await till(() => document.getElementById('mtMsg') && document.getElementById('mtMsg').textContent === 'Zoe, still good for tomorrow at 9:30 AM?'); ok(true, `${at}: in your own words`);
      await p.click('[data-mt="edit"]'); await p.click('[data-mt="usual"]'); await till(m => document.getElementById('mtMsg') && document.getElementById('mtMsg').textContent === m, msg);
      await p.click('[data-mt="sure"]'); await till(() => /They said yes/.test(document.querySelector('.mt-q') && document.querySelector('.mt-q').textContent)); await p.click('[data-mt="close"]');
      ok(/^Appointment: .* at 9:30 AM \(tomorrow\)\.$/.test(await p.innerText('.pq-row .pq-next')), `${at}: it is the prospect's next step`);
      await p.evaluate(() => gotoView('agenda')); eq(await p.evaluate(() => [...document.querySelectorAll('.mt-row')].map(r => r.lastElementChild.textContent.trim())), ['✓ Confirmed', 'Confirm'], `${at}: the soonest first, who said yes`);
      ok(await p.evaluate(() => new Set([...document.querySelectorAll('.mt-row')].map(r => Math.round(r.getBoundingClientRect().height))).size === 1), `${at}: rows of one height`); await fits('#agAppts', 'the card'); await shot('card');
      // the reminder an hour before: who to call, no Done on something still to come, a tap opens its sheet
      await p.evaluate(() => { tdDue(tdItem(tdData().items.find(x => x.pid).id)); }); eq(await p.evaluate(() => [...document.querySelectorAll('#tdDue .btn')].map(b => [b.textContent.trim(), b.getAttribute('href')])), [['Call', 'tel:+13035550142'], ['In 10 min', null], ['✕', null]], `${at}: reminded`); await fits('#tdDue', 'the reminder'); await shot('due');
      await p.click('#tdDue .td-open'); eq(await p.innerText('#mtTitle'), 'Appointment with Zoe Sample', `${at}: ... and opened`); await p.click('[data-mt="close"]'); ok(!(await p.$('#tdDue')), `${at}: and the reminder is gone`);
      // its time has come: how it went. A no-show brings the other text, and the prospect is to be called
      await p.evaluate(async () => { const t = tdData().items.find(x => x.pid); await tdPost({ action: 'edit', id: t.id, date: isoToday(), time: '00:00' }, ''); }); await till(() => /How was it/.test(document.querySelector('.mt-row').textContent)); await p.click('[data-ask="1"]'); await fits('#mtBg .td-card', 'how did it go'); await shot('ask');
      await p.click('[data-out="noshow"]'); await till(() => /^Missed/.test(document.getElementById('mtTitle').textContent)); eq(await p.innerText('#mtMsg'), 'Hi Zoe, sorry we missed each other today at 12:00 AM. When would be a better time for you?', `${at}: the text after a no-show`); await shot('missed');
      await till(() => { const x = pqData().people[0]; return x.next === isoToday() && x.step === 'Set a new time' && x.due; }); await p.click('[data-mt="again"]'); eq([await p.innerText('#tdTitle'), await p.inputValue('#tdHow'), await p.inputValue('#tdWhere')], ['Appointment with Zoe Sample', 'place', 'Blue Spruce Cafe'], `${at}: a new time, the same place`);
      await p.fill('#tdIn', 'tomorrow noon'); await p.click('.td-save'); await p.waitForSelector('#mtBg'); await p.click('[data-mt="close"]');
      // no time that suits yet: three free ones in a text, and a tap on the one they pick
      await p.evaluate(async () => { const t = tdData().items.find(x => x.pid); await tdPost({ action: 'delete', id: t.id }, ''); gotoView('prospects'); }); if (await p.isVisible('.pq-row .row-more')) await p.click('.pq-row .row-more'); await p.click('[data-td="meeting"][data-pid]'); await p.click('#tdOffer'); await fits('#mtBg .td-card', 'times to offer'); await shot('offer');
      const slots = () => p.evaluate(() => [...document.querySelectorAll('.mt-times b')].map(b => b.textContent)), s0 = await slots(); eq(s0.length, 3, `${at}: three times`); await p.click('.mt-times li:first-child [data-mt="next"]'); const s1 = await slots(); ok(s1.length === 3 && s1.join() !== s0.join() && new Set(s1).size === 3, `${at}: another one: ${s0} -> ${s1}`);
      ok((await p.innerText('#mtMsg')).startsWith('Hi Zoe, would one of these times work for you: '), `${at}: the text says them`);
      await p.click('[data-kind="hours"]'); await fits('#mtBg .td-card', 'my hours'); await shot('hours'); await p.selectOption('#mtFrom', '13:00'); await p.click('[data-mt="hours"]'); await till(() => document.querySelectorAll('.mt-times li').length === 3); ok((await slots()).every(x => /, (?:1|2|3|4):00\sPM$/.test(x)), `${at}: only afternoons now`);
      if (touch) { await p.evaluate(() => document.querySelector('[data-mt="sent"]').addEventListener('click', e => e.preventDefault())); await p.click('[data-mt="sent"]'); } else await p.click('[data-mt="copy"]');
      await till(() => /Which one did they pick/.test(document.getElementById('mtBg').textContent) && pqData().people[0].step === 'Waiting for an answer'); await fits('#mtBg .td-card', 'waiting'); await shot('wait'); await p.click('[data-mt="close"]');
      await p.evaluate(() => gotoView('agenda')); eq(await p.evaluate(() => [...document.querySelectorAll('#view-agenda .ag-row')].filter(r => /Zoe Sample/.test(r.textContent)).length), 1, `${at}: once on the Agenda, waiting`); await p.evaluate(() => tdShow(tdData().items.find(x => x.offer).id)); await p.click('[data-mt="picked"]');
      eq([await p.innerText('#tdTitle'), await p.inputValue('#tdIn'), /^1[3-6]:00$/.test(await p.inputValue('#tdTime'))], ['Set this appointment', 'Appointment with Zoe Sample', true], `${at}: the one they picked`); await p.selectOption('#tdHow', 'phone'); await fits('#tdBg .td-card', 'set it'); await p.click('.td-save');
      await till(() => /They said yes/.test((document.getElementById('mtBg') || { textContent: '' }).textContent)); eq(await p.evaluate(() => { const t = tdData().items.find(x => x.pid); return [t.appt.sure, t.appt.how, t.offer]; }), [true, 'phone', null], `${at}: an appointment, and they said yes`); await p.click('[data-mt="close"]'); await p.evaluate(() => tdPost({ action: 'hours', from: '09:00', to: '17:00', days: '12345' }, ''));
      // the client's: Done on it asks how it went; Undo puts it back as it was
      await p.evaluate(async () => { const t = tdData().items.find(x => x.cid); await tdDone(t.id); }); await p.click('[data-out="kept"]'); await till(() => document.getElementById('mtMiles') && !tdData().items.some(x => x.cid)); await fits('#mtBg .td-card', 'the drive there'); await shot('drive');
      await p.evaluate(() => _fuUndo()); await till(() => !document.getElementById('mtBg') && tdData().items.some(x => x.cid && x.appt.where === '12 Oak St') && tdData().appts.kept === 0); ok(true, `${at}: Undo`); await p.evaluate(() => tdDone(tdData().items.find(x => x.cid).id)); await p.click('[data-out="kept"]'); await till(() => document.getElementById('mtMiles'));
      await p.click('[data-mt="drive"]'); eq(await p.innerText('#mtErr'), 'How many miles was it?', `${at}: no miles, no drive`); await p.fill('#mtMiles', '18.4'); await p.click('[data-mt="drive"]'); await till(() => !document.getElementById('mtBg') && coData().items.some(x => x.m === 18.4));
      eq(await p.evaluate(() => { const d = coData().items.find(x => x.m === 18.4); return [d.t, d.p, d.c === Todos.clientId(DATA.clients.list.find(c => Todos.clientId(c.client) === d.c).client)]; }), ['{c}', 'Client visit', true], `${at}: the drive is in the log, for the client`); eq(await p.evaluate(() => mtDrive({ client: 'x', cid: coData().items.find(x => x.m === 18.4).c, appt: { where: '' } }).miles), 18.4, `${at}: and known the next time`);
      await p.evaluate(async () => { const d = coData().items.find(x => x.m === 18.4); await coPost({ action: 'delete', id: d.id }, ''); }); const kept = await p.evaluate(() => tdData().done.find(x => x.appt && x.appt.out === 'kept').id); eq(await p.evaluate(() => [tdData().appts.kept, tdData().appts.noshow]), [1, 1], `${at}: counted`);
      await p.evaluate(id => { const x = tdData().done.find(y => y.id === id); return tdPost({ action: 'restore', id, item: Object.assign({}, x.raw, { x: undefined, o: undefined }) }, ''); }, kept); await till(() => tdData().items.some(x => x.cid && x.appt.where === '12 Oak St')); eq(await p.evaluate(() => tdData().appts.kept), 0, `${at}: put back`);
      // Call mode: Appointment set asks when and where, and Back takes both off
      await p.evaluate(async () => { const t = tdData().items.find(x => x.pid); await tdPost({ action: 'delete', id: t.id }, ''); await pqPost({ action: 'next', id: pqData().people[0].id, next: isoToday(), step: 'Call' }, ''); gotoView('prospects'); cmOpen('prospects'); });
      await p.click('[data-out="meet"]'); await p.fill('#cmAtTime', '10:15'); await p.selectOption('#cmHow', 'home'); await p.fill('#cmWhere', '7 Elm Rd'); await fits('#cmBg .cm', 'Call mode asks'); await shot('call'); await p.click('[data-cm="save"]');
      eq((await till(() => { const t = tdData().items.find(x => x.pid); return t && !CM.busy && [t.title, t.time, t.appt.how, t.appt.where]; })), ['Appointment with Zoe Sample', '10:15', 'home', '7 Elm Rd'], `${at}: made on the call`);
      await p.click('[data-cm="back"]'); await till(() => !tdData().items.some(x => x.pid) && !CM.busy); ok(true, `${at}: Back takes it off`); await p.evaluate(() => cmClose());
      eq(errors, [], `${at}: no page errors`);
      await p.evaluate(async () => { for (const t of tdData().items.filter(x => x.appt)) await tdPost({ action: 'delete', id: t.id }, ''); for (const x of tdData().done) await tdPost({ action: 'delete', id: x.id }, ''); await pqPost({ action: 'delete', ids: pqData().people.map(x => x.id) }, ''); });
      await ctx.close();
    }
    console.log(`appts: ${n} checks passed`);
  } finally { await browser.close(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
