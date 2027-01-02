'use strict';
// To-dos (todos.js and the TO-DOS page block, the same files in Roost and HiStak): what a typed line is read as (the
// day, the time, how often, which client) against a table worked out by hand; repeating ones, the 31st and Feb 29
// included; every change and its Undo; a note to know before calling; how they sit on the Agenda and in its calendar
// file; that "today" is the day here and not in UTC, in every module that works it out; and, with Playwright, the box
// itself: read as you type, saved, changed, done and undone on a phone and a desktop, with the page's own script.
// Synthetic data only. Run: node test/todos.test.js
process.env.TZ = 'America/Denver';   // where the evening is already tomorrow in UTC
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const T = require('../todos.js');
const { buildAgenda, toIcs } = require('../agenda.js');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const has = f => fs.existsSync(path.join(ROOT, f));
const HISTAK = has('app.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const bad = (fn, re, m) => { assert.throws(fn, re, m); n++; };

const TODAY = '2026-12-22';   // a Tuesday
const NAMES = ['SAMPLE, ALICE M', 'EXAMPLE, BO', 'SAMPLE, CAROL', 'DEMO, WILL', 'DE LA CRUZ, MARIA', 'SMITH, ALICE'];
const clients = NAMES.map(name => ({ id: T.clientId(name), name }));
const read = (s, o) => T.parseQuick(s, Object.assign({ today: TODAY, now: 15 * 60, clients }, o));   // typed at 3 PM

// ---- what a line is read as: [typed, title, date, time, repeat] ----
for (const [s, title, date, time, repeat] of [
  ['call Alice Sample thursday 2pm about her dental card', 'Call Alice M Sample about her dental card', '2026-12-24', '14:00', null],
  ['call Carol tomorrow morning', 'Call Carol Sample', '2026-12-23', '09:00', null],
  ['every 3 months check in with Bo Example', 'Check in with Bo Example', TODAY, null, '3m'],
  ['text sample, alice m on 1/5', 'Text Alice M Sample', '2027-01-05', null, null],
  ["mail Maria De La Cruz's ANOC by friday", "Mail Maria De La Cruz's ANOC", '2026-12-25', null, null],
  ['Remind me to order business cards', 'Order business cards', TODAY, null, null],
  ['ask about monthly premium for Bo next tuesday at 10', 'Ask about monthly premium for Bo Example', '2026-12-29', '10:00', null],
  ['review Part D formulary jan 5 at 9:30am', 'Review Part D formulary', '2027-01-05', '09:30', null],
  ['call back at 2', 'Call back', '2026-12-23', '14:00', null],                       // 2 PM has gone by at 3 PM: tomorrow
  ['post the forms tomorrow 06:15', 'Post the forms', '2026-12-23', '06:15', null],   // the 24-hour clock
  ['post the forms tomorrow 6:15', 'Post the forms', '2026-12-23', '18:15', null],
  ['post the forms tomorrow at 06:15 pm', 'Post the forms', '2026-12-23', '18:15', null],
  ['call back at 4', 'Call back', TODAY, '16:00', null],
  ['bank deposit every friday', 'Bank deposit', '2026-12-25', null, '1w'],
  ['pay E&O dec 31 every year', 'Pay E&O', '2026-12-31', null, '1y'],
  ['Sun Life call monday', 'Sun Life call', '2026-12-28', null, null],                 // the carrier, not Sunday
  ['call Will on the 15th', 'Call Will Demo', '2027-01-15', null, null],               // a name that is a word, after "call"
  ['the office will close early', 'The office will close early', TODAY, null, null],   // ... and the word itself
  ['send bill 12/22', 'Send bill', TODAY, null, null],
  ['renew cards in 2 weeks', 'Renew cards', '2027-01-05', null, null],
  ['lunch noon tomorrow', 'Lunch', '2026-12-23', '12:00', null],
  ['email Bo weekly', 'Email Bo Example', TODAY, null, '1w'],
  ['Alice Sample', 'Follow up with Alice M Sample', TODAY, null, null],
  ['call Bo tonight', 'Call Bo Example', TODAY, '18:00', null],
  ['march 5 2027 review w/ Bo Example at 1:15', 'Review w/ Bo Example', '2027-03-05', '13:15', null],
  ['day after tomorrow call bo', 'Call Bo Example', '2026-12-24', null, null],
  ['pay the state tax next month', 'Pay the state tax', '2027-01-01', null, null],
  ['file receipts end of the month', 'File receipts', '2026-12-31', null, null],
  ['call Mark thursday', 'Call Mark', '2026-12-24', null, null],                       // not a client: the words stay
  ['tuesday call Bo', 'Call Bo Example', '2026-12-29', null, null],                    // said on a Tuesday: the next one
  ['every other wednesday lunch with Carol', 'Lunch with Carol Sample', '2026-12-23', null, '2w'],
  ['statement check every quarter', 'Statement check', TODAY, null, '3m'],
  ['raise rates 2/30', 'Raise rates 2/30', TODAY, null, null],                         // no such day: left as typed
  ['', '', TODAY, null, null],
]) { const r = read(s); eq([r.title, r.date, r.time, r.repeat], [title, date, time, repeat], `"${s}"`); }
{
  const r = read('call alice tomorrow');
  eq([r.title, r.cid, r.choices], ['Call alice', null, [{ id: clients[0].id, name: 'Alice M Sample' }, { id: clients[5].id, name: 'Alice Smith' }]], 'a first name two clients share: both offered, neither guessed');
  const p = read('call alice tomorrow', { pick: clients[5].id });
  eq([p.title, p.cid, p.text, p.choices], ['Call Alice Smith', clients[5].id, 'Call {c}', []], 'the one picked');
  eq(read('call Alice Smith about Bo').cid, clients[5].id, 'a full name wins over a first name');
  const c = read('call thursday at 11 about the card', { cid: clients[1].id });
  eq([c.cid, c.text, c.date, c.time], [clients[1].id, 'Call about the card', '2026-12-24', '11:00'], "for a client already: names aren't looked for");
  ok(!/alice|sample/i.test(read('call Alice Sample thursday').text), "the saved words don't hold the client's name");
  eq(read('x {c} y').text, 'X c y', 'typed braces are not a client');
}

// ---- repeating ----
for (const [d, r, today, a, want] of [
  ['2026-12-22', '1w', TODAY, null, '2026-12-29'], ['2026-12-01', '1w', TODAY, null, '2026-12-29'],   // done three weeks late: the next Tuesday, not one gone by
  ['2026-12-25', '2w', TODAY, null, '2027-01-08'],                                                     // done early: still the one after
  ['2026-12-31', '1m', '2026-12-31', 31, '2027-01-31'], ['2027-01-31', '1m', '2027-01-31', 31, '2027-02-28'], ['2027-02-28', '1m', '2027-02-28', 31, '2027-03-31'],
  ['2028-02-29', '1y', '2028-02-29', 29, '2029-02-28'], ['2029-02-28', '3y', '2029-02-28', 29, '2032-02-29'],
  ['2026-11-15', '3m', TODAY, null, '2027-02-15'], ['2026-12-22', '1d', '2026-12-25', null, '2026-12-26'], ['2026-12-22', null, TODAY, null, null],
]) eq(T.nextDate(d, r, today, a), want, `${d} every ${r} done ${today}`);
eq(['1d', '2w', '1m', '3m', '1y', 'x', ''].map(T.repeatLabel), ['Every day', 'Every 2 weeks', 'Every month', 'Every 3 months', 'Every year', '', ''], 'how often, in words');
eq(['00:05', '09:30', '12:00', '18:00'].map(T.fmtTime), ['12:05 AM', '9:30 AM', '12:00 PM', '6:00 PM'], 'the time');
eq(['2026-12-21', TODAY, '2026-12-23', '2026-12-25', '2027-01-05'].map(d => T.fmtDay(d, TODAY)), ['Yesterday', 'Today', 'Tomorrow', 'Fri, Dec 25', 'Tue, Jan 5, 2027'], 'the day');

// ---- changes and Undo ----
{
  let st = null;
  const act = (o, day) => { const r = T.applyAction(st, o, day || TODAY); st = r.state; return r; };
  const rawOf = id => JSON.parse(JSON.stringify(st.i.find(x => x.id === id)));
  const a = act({ action: 'add', text: 'Call {c}', cid: clients[0].id, date: '2026-12-24', time: '14:00' }).id;
  eq(rawOf(a), { id: a, t: 'Call {c}', d: '2026-12-24', h: '14:00', c: clients[0].id }, 'saved: the words, the day, the time, a coded client');
  const b = act({ action: 'add', text: 'Order cards' }).id;
  eq(rawOf(b), { id: b, t: 'Order cards', d: TODAY }, 'no day: today');
  ok(b !== act({ action: 'add', text: 'Order cards' }).id, 'the same words twice are two to-dos');
  const before = JSON.stringify(st), was = rawOf(a);
  act({ action: 'edit', id: a, text: 'Text {c}', date: '2026-12-28', time: '', repeat: '1m' });
  eq(rawOf(a), { id: a, t: 'Text {c}', d: '2026-12-28', r: '1m', c: clients[0].id }, 'changed: only what was sent, an empty time cleared');
  act({ action: 'restore', id: a, item: was }); eq(JSON.stringify(st), before, 'Undo a change: exactly as it was');
  act({ action: 'move', id: a, date: '2027-01-04' }); eq(rawOf(a).d, '2027-01-04', 'moved');
  act({ action: 'restore', id: a, item: was });
  act({ action: 'done', id: a }); eq(rawOf(a).x, TODAY, 'done today');
  bad(() => T.applyAction(st, { action: 'done', id: a }, TODAY), /done already/, 'not twice');
  act({ action: 'restore', id: a, item: was }); eq(JSON.stringify(st), before, 'Undo done');
  act({ action: 'delete', id: a }); eq(st.i.some(x => x.id === a), false, 'deleted');
  act({ action: 'restore', id: a, item: was }); eq(rawOf(a), was, 'Undo delete');
  act({ action: 'restore', id: a, item: null }); eq(st.i.some(x => x.id === a), false, 'Undo adding one takes it away');
  // a repeating one: done moves it on and leaves a done copy; Undo takes the copy away
  const r = act({ action: 'add', text: 'Pay quarterly tax', date: '2026-10-31', repeat: '3m' }).id, rb = JSON.stringify(st), rw = rawOf(r);
  eq(rw.a, 31, 'the 31st is remembered');
  const d = act({ action: 'done', id: r });
  eq([d.next, rawOf(r).d, rawOf(d.copy).x, rawOf(d.copy).d, rawOf(d.copy).r], ['2027-01-31', '2027-01-31', TODAY, '2026-10-31', undefined], 'it moves to the next date; the done copy keeps the day it was for');
  act({ action: 'restore', id: r, item: rw, drop: d.copy }); eq(JSON.stringify(st), rb, 'Undo: back as it was, the copy gone');
  bad(() => T.applyAction(st, { action: 'add', text: '  ' }, TODAY), /say what to do/); bad(() => T.applyAction(st, { action: 'add', text: 'x', date: '2026-02-30' }, TODAY), /pick a day/);
  bad(() => T.applyAction(st, { action: 'add', text: 'x', date: '2099-01-01' }, TODAY), /pick a day/); bad(() => T.applyAction(st, { action: 'add', text: 'x', time: '25:00' }, TODAY), /time of day/);
  bad(() => T.applyAction(st, { action: 'add', text: 'x', repeat: '0d' }, TODAY), /how often/); bad(() => T.applyAction(st, { action: 'add', text: 'x', cid: 'SAMPLE, ALICE' }, TODAY), /client/);
  bad(() => T.applyAction(st, { action: 'nope', id: b }, TODAY), /unknown/); bad(() => T.applyAction(st, { action: 'done', id: 'ffffffffffff' }, TODAY), /gone/);
  // the note to know before calling
  act({ action: 'note', cid: clients[0].id, text: '  Prefers   mornings <b>' }); eq(st.n, { [clients[0].id]: 'Prefers mornings b' }, 'a note, tidied');
  act({ action: 'note', cid: clients[0].id, text: '' }); eq('n' in st, false, 'cleared');
  bad(() => T.applyAction(st, { action: 'note', cid: 'x', text: 'y' }, TODAY), /client/);
  ok(T.isEmptyState(null) && T.isEmptyState({ i: [] }) && !T.isEmptyState(st), 'nothing saved is nothing');
}
// what's on disk is tidied when read: bad ones dropped, done ones kept 90 days, limits held
{
  const id = i => i.toString(16).padStart(12, '0');
  const st = T.sanitizeState({ i: [{ id: id(1), t: 'ok', d: TODAY, h: '99:00', r: '1q', c: 'NAME', evil: 1 }, { id: id(1), t: 'twice', d: TODAY }, { id: 'x', t: 'bad id', d: TODAY }, { id: id(2), t: 'bad day', d: '2026-13-01' },
    { id: id(3), t: 'old', d: '2026-01-01', x: '2026-09-22' }, { id: id(4), t: 'recent', d: '2026-01-01', x: '2026-09-23' }], n: { [id(5)]: 'fine', bad: 'no', __proto__: { a: 1 } } }, TODAY);
  eq(st, { i: [{ id: id(1), t: 'ok', d: TODAY }, { id: id(4), t: 'recent', d: '2026-01-01', x: '2026-09-23' }], n: { [id(5)]: 'fine' } }, 'only what belongs is kept');
  // an appointment held stays 550 days, so a season has the one before it to stand beside; the counts of the last 90 days stay those of the last 90 days
  const held = (i, x, o) => ({ id: id(i), t: 'Visit', d: x, x, m: 'office', ...(o ? { o } : {}) }), A = T.sanitizeState({ i: [held(1, '2025-06-19', 'kept'), held(2, '2025-06-20', 'kept'), held(3, '2026-09-22', 'noshow'), held(4, '2026-09-23', 'noshow'), held(5, '2026-12-01', 'kept'), { id: id(6), t: 'call', d: TODAY, x: '2026-12-02' }] }, TODAY);
  eq([new Date(Date.parse(TODAY) - T.APPT_DAYS * 864e5).toISOString().slice(0, 10), A.i.map(x => x.x).sort()], ['2025-06-20', ['2025-06-20', '2026-09-22', '2026-09-23', '2026-12-01', '2026-12-02']]);
  const B = T.buildTodos(A, [], { today: TODAY }); eq([B.done.map(x => x.done), B.appts, B.totals.done], [['2026-12-02', '2026-12-01', '2026-09-23', '2026-09-22', '2025-06-20'], { open: 0, kept: 1, noshow: 1, days: 90 }, 3], 'the latest first, whatever it was');
  const many = T.buildTodos({ i: Array.from({ length: 1300 }, (_, i) => held(i + 1, '2026-' + (i % 2 ? '11' : '04') + '-10', i % 4 > 1 ? 'noshow' : 'kept')) }, [], { today: TODAY });
  eq([many.done.length, many.past.length, many.past.filter(x => x.appt.out === 'noshow').length + many.done.filter(x => x.appt.out === 'noshow').length, many.past.every(x => x.title === 'Visit' && x.appt.where === '')], [20, T.MAX_APPTS - 20, 500, true], 'a missed one is missed in the short ones too');
  eq(T.sanitizeState({ i: Array.from({ length: 600 }, (_, i) => ({ id: id(i + 1), t: 't' + i, d: TODAY })) }, TODAY).i.length, T.MAX_OPEN, 'at most 500 open');
}

// ---- the list, and the Agenda ----
let st = null;
const add = o => { const r = T.applyAction(st, Object.assign({ action: 'add' }, o), TODAY); st = r.state; return r.id; };
const late = add({ text: 'Send {c} the brochure', cid: clients[2].id, date: '2026-10-01' });   // long overdue
const two = add({ text: 'Call {c}', cid: clients[0].id, date: TODAY, time: '14:00' }), nine = add({ text: 'Bank; deposit, slip', date: TODAY, time: '09:00', repeat: '1w' });
const any = add({ text: 'Order cards', date: TODAY }), gone = add({ text: 'Call {c} back', cid: T.clientId('LEFT, LOU'), date: '2026-12-26' });
add({ text: 'Far off', date: '2028-06-01' });
st = T.applyAction(st, { action: 'note', cid: clients[0].id, text: 'Prefers mornings' }, TODAY).state;
const L = T.buildTodos(st, NAMES, { today: TODAY });
eq(L.items.map(i => i.id).slice(0, 5), [late, nine, two, any, gone], 'soonest first; on a day, the ones with a time in order, then the rest');
eq([L.items[0].title, L.items[0].days, L.items[0].late, L.items[2].time_fmt], ['Send Carol Sample the brochure', -82, true, '2:00 PM'], 'a row');
eq([L.items[4].title, L.items[4].client], ['Call your client back', null], 'a client no longer on the statements');
eq(L.totals, { open: 6, late: 1, today: 3, week: 4, done: 0, notes: 1 }, 'the counts');
eq(L.notes, { 'SAMPLE, ALICE M': 'Prefers mornings' }, 'notes by client');
{
  const A = buildAgenda({ todos: L }, { today: TODAY }), t = A.items.filter(i => i.kind === 'todo');
  eq(t.map(i => i.src).slice(0, 5), [late, nine, two, any, gone], 'on the Agenda in the same order; one 82 days late has not dropped off');
  eq([t[0].late, t[0].task, t[2].detail, t[1].detail, t[3].detail], [true, true, '2:00 PM', '9:00 AM · Every week', ''], 'late, to do, and the time and how often under it');
  const ics = toIcs(A, { stamp: Date.parse('2026-12-22T22:00:00Z') }).replace(/\r\n[ \t]/g, '');
  const ev = s => ics.split('BEGIN:VEVENT').find(e => e.includes(s));
  ok(/\r\nDTSTART:20261222T140000\r\nDURATION:PT30M\r\n/.test(ev('Call Alice M Sample')) && /TRANSP:OPAQUE/.test(ev('Call Alice M Sample')) && /TRIGGER:-PT30M/.test(ev('Call Alice M Sample')), 'in the calendar file at its time, half an hour, a reminder half an hour before');
  ok(/DTSTART;VALUE=DATE:20261222/.test(ev('Order cards')) && /TRANSP:TRANSPARENT/.test(ev('Order cards')) && /TRIGGER:-PT15H/.test(ev('Order cards')), 'one with no time is all day');
  ok(ev('Bank\\; deposit\\, slip'), 'commas and semicolons escaped');
  // the page writes the same file from the same list
  const JS = HISTAK ? rd('app.js') : rd('index.html'), blk = JS.slice(JS.indexOf('// ================= AGENDA ================='), JS.indexOf('(function wireAgenda(){'));
  ok(blk.length > 1000 && /i\.time\?/.test(blk.slice(blk.indexOf('function agIcs'))), 'the page writes timed events too');
  const src = blk.slice(blk.indexOf('function agIcs'));
  ok(src.includes("i.kind==='appt'?'DURATION:PT1H':'DURATION:PT30M'") && src.includes("i.time?'TRANSP:OPAQUE':'TRANSP:TRANSPARENT'") && src.includes("i.time?i.kind==='appt'?'TRIGGER:-PT1H':'TRIGGER:-PT30M':'TRIGGER:-PT15H'"), 'with the same length, busy mark and reminder');
}
{   // through the app's own summary
  const { buildSummary } = require('../aggregate.js');
  const demo = require(path.join(ROOT, has('docs/demo-data.js') ? 'docs/demo-data.js' : 'test/fixtures/demo-book.js'));
  const S = buildSummary(demo.recs, { convention_level: 'Gold', todos: demo.DEMO_TODOS, prospects: demo.DEMO_PROSPECTS, profile: { todos: demo.DEMO_TODOS, soa: demo.DEMO_SOA, prospects: demo.DEMO_PROSPECTS } });
  eq(S.todos.totals, { open: 8, late: 1, today: 2, week: 6, done: 1, notes: 2 }, 'DATA.todos in the summary');
  eq(S.agenda.items.filter(i => i.kind === 'todo' || i.kind === 'appt').map(i => i.src).sort(), S.todos.items.map(i => i.id).sort(), 'and on its Agenda');
  eq(S.agenda.items.filter(i => i.kind === 'appt').map(i => i.src), S.todos.items.filter(i => i.appt).map(i => i.id), 'the appointments among them as appointments');
  ok(S.todos.items.every(i => !/your client|\{c\}/.test(i.title)), 'every demo to-do found its person');
}

// ---- "today" is the day here: at 6 PM on Dec 22 in Denver it is already Dec 23 in UTC ----
{
  const run = `const R = Date, at = R.parse('2026-12-23T01:00:00Z'); class D extends R { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } } globalThis.Date = D;
    const { buildSummary } = require(${JSON.stringify(path.join(ROOT, 'aggregate.js'))}); const demo = require(${JSON.stringify(path.join(ROOT, has('docs/demo-data.js') ? 'docs/demo-data.js' : 'test/fixtures/demo-book.js'))});
    const T = require(${JSON.stringify(path.join(ROOT, 'todos.js'))}), S = buildSummary(demo.recs, { convention_level: 'Gold' });
    const out = {}; for (const k of Object.keys(S)) if (S[k] && typeof S[k].today === 'string') out[k] = S[k].today;
    console.log(JSON.stringify({ out, add: T.applyAction(null, { action: 'add', text: 'x' }).state.i[0].d, quick: T.parseQuick('x').date }));`;
  const r = spawnSync(process.execPath, ['-e', run], { encoding: 'utf8', env: Object.assign({}, process.env, { TZ: 'America/Denver' }) });
  eq(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  ok(Object.keys(o.out).length >= 8, `the parts of the summary that say what day it is: ${Object.keys(o.out).join(', ')}`);
  eq([...new Set(Object.values(o.out)), o.add, o.quick], [TODAY, TODAY, TODAY], '6 PM on Dec 22 in Denver is Dec 22 everywhere');
  // and no shared module takes the day from UTC again
  for (const f of fs.readdirSync(ROOT).filter(f => f.endsWith('.js') && has('test') && /todayISO\s*=/.test(rd(f)))) ok(!/todayISO\s*=\s*\(\)\s*=>\s*(?:new Date\(\)\.toISOString|iso\(Date\.now)/.test(rd(f)), `${f}: today is the day here`);
}

// ---- the page block ----
const files = ['app.js', 'app.css', 'index.html'].filter(has).map(rd);
const grab = re => files.map(t => (t.match(re) || [])[0]).find(Boolean) || '';
const JSB = grab(/\/\/ ================= TAKING TURNS =================[\s\S]*?\/\/ ================= TAKING TURNS end =================/) + '\n' + grab(/\/\/ ================= TO-DOS =================[\s\S]*?\/\/ ================= TO-DOS end =================/);
const CSSB = grab(/\/\* ==== to-dos: begin[\s\S]*?to-dos: end ==== \*\//), PAGE = files.join('\n');
ok(JSB.length > 5000 && CSSB.length > 1000, 'the page has the to-dos block');
ok(!/ on(click|input|change|submit)=/.test(JSB) && !/ style="/.test(JSB) && !/(?:confirm|alert|prompt)\(/.test(JSB), 'no inline handlers or styles, no pop-up boxes');
ok(/<script src="\/?todos\.js"><\/script>/.test(rd('index.html')) && /\/todos\.js/.test(rd('server.js')) && /\/api\/todos/.test(rd('server.js')), 'the server hands out todos.js and takes the changes');
if (has('mobile/build.js')) ok(/'todos\.js'/.test(rd('mobile/build.js')) && /todos: __req\('todos\.js'\)/.test(rd('mobile/build.js')) && /'\/api\/todos'/.test(rd('mobile/mobile-runtime.js')) && /"todos\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone builds and the Windows app carry it');
// every page that reads its data again after a change refreshes the Agenda too
{
  const fns = [...PAGE.matchAll(/async function (\w+Reload)\(\)\{([\s\S]*?)\n\}/g)].filter(m => m[2].includes("fetch('/api/data?'"));
  ok(fns.length >= 10, `${fns.length} pages read the data again after a change`);
  for (const [, name, body] of fns) ok(/agTake\(d\);/.test(body), `${name} refreshes the Agenda with it`);
  ok((PAGE.match(/agRefresh\(\);/g) || []).length >= 1, 'a follow-up marked done refreshes it too');
}
eq([...PAGE.matchAll(/data-cid="\$\{([^}]+)\}/g)].map(m => m[1]), ['Todos.clientId(c.client)', 'nm', 'nm', 'nm', 'cid', 'id'], 'a client is named in the page only by a coded id');

// ---- the box itself, in a browser ----
(async () => {
  const required = process.env.SWEEP_REQUIRED === '1';
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (required) throw e; }
  let browser; if (chromium) try { browser = await chromium.launch(); } catch (e) { if (required) throw e; }
  if (!browser) { console.log(`todos.test.js: ${n} checks passed (the page part skipped: no browser)`); return; }
  try {
    const html = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><style>:root{--bg:#fff;--surface:#fff;--on-surface:#111;--on-surface-var:#444;--outline-var:#ccc;--primary:#0a6;--primary-c:#fff;--neg:#b00}
      body{margin:0;font:16px sans-serif}.btn{border:1px solid #ccc;border-radius:12px;padding:8px 14px;display:inline-flex;background:none}${CSSB}</style>
      <body><div id="view-welcome"></div><button id="go" data-td="new">+ To-do</button><div id="cliTodos"></div><div id="toast"></div><button id="undo">Undo</button>
      <script>${rd('todos.js')}</script><script>
      const $=s=>document.querySelector(s), esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
      const isoToday=()=>'${TODAY}'; const NAMES=${JSON.stringify(NAMES)}; const APP_TAG='roost', tcReachOf=n=>n===NAMES[1]?{tel:'tel:+13035550171'}:null; let holderView='__all__', CM=null, state=null, _undo=null, posts=[], fail=null;
      const data=()=>({todos:Todos.buildTodos(state,NAMES,{today:isoToday()}),clients:{list:NAMES.map(client=>({client}))}});
      let DATA=data(); const agTake=d=>{ DATA.todos=d.todos; }, renderWelcome=()=>{}, cmNote=()=>'', cmRender=()=>{};
      const fuToast=(m,u)=>{ $('#toast').textContent=m; _undo=u; }; $('#undo').onclick=()=>_undo&&_undo();
      window.fetch=async(u,o)=>{ if(!o) return {ok:true,json:async()=>data()}; const b=JSON.parse(o.body); posts.push(b); if(fail){ return {ok:false,json:async()=>({status:'error',message:fail})}; }
        try{ const r=Todos.applyAction(state,b,isoToday()); state=r.state; return {ok:true,json:async()=>({status:'ok',id:r.id,copy:r.copy,next:r.next})}; }catch(e){ return {ok:false,json:async()=>({status:'error',message:e.message})}; } };
      ${JSB}
      <\/script></body></html>`;
    for (const [w, h, touch] of [[390, 780, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
      const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.setContent(html);
      const got = () => page.evaluate(() => ({ read: document.querySelector('#tdRead').innerText.replace(/\s+/g, ' ').trim(), date: $('#tdDate').value, time: $('#tdTime').value, repeat: $('#tdRepeat').value, on: [...document.querySelectorAll('.td-days .on')].map(b => b.textContent) }));
      const toast = () => page.textContent('#toast');
      const closed = () => page.waitForFunction(() => !document.getElementById('tdBg'));
      await page.click('#go');
      eq(await page.evaluate(() => document.activeElement.id), 'tdIn', `${at}: the box opens ready to type`);
      await page.keyboard.type('call Bo thursday 2pm about his dental card');
      eq(await got(), { read: 'Thu, Dec 24, 2:00 PM · Bo Example ✕', date: '2026-12-24', time: '14:00', repeat: '', on: [] }, `${at}: read as it's typed`);
      ok(await page.evaluate(() => { const c = document.querySelector('.td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...c.querySelectorAll('.btn,.td-in,.td-more input,.td-more select')].filter(b => b.offsetParent).every(b => { const q = b.getBoundingClientRect(); return q.height >= 43.9 && q.right <= r.right && q.left >= r.left; }); }), `${at}: the box fits the screen, every control at least 44 px tall`);
      await page.click('[data-day="tomorrow"]'); eq((await got()).date, '2026-12-23', `${at}: Tomorrow wins over the day typed`);
      eq((await got()).on, ['Tomorrow'], `${at}: and is marked`);
      await page.focus('#tdIn'); await page.keyboard.press('Enter'); await closed();
      eq(await page.evaluate(() => posts.pop()), { action: 'add', text: 'Call {c} about his dental card', date: '2026-12-23', time: '14:00', cid: clients[1].id }, `${at}: Enter saves it, the client by a coded id`);
      eq(await toast(), '“Call Bo Example about his dental card” is on your Agenda: Tomorrow, 2:00 PM.', `${at}: says what it saved and where it went`);
      eq(await page.evaluate(() => document.activeElement.id), 'go', `${at}: back where you were`);
      await page.click('#undo'); await page.waitForFunction(() => $('#toast').textContent === 'Undone.'); eq(await page.evaluate(() => state.i.length), 0, `${at}: Undo takes it away`);
      // two clients with the name: pick one
      await page.click('#go'); await page.keyboard.type('text alice every 2 weeks');
      eq(await page.evaluate(() => [...document.querySelectorAll('.td-pick button')].map(b => b.textContent)), ['Alice M Sample', 'Alice Smith', 'Neither'], `${at}: which Alice?`);
      await page.click('.td-pick button:nth-of-type(2)'); eq(await got(), { read: 'Today · Every 2 weeks · Alice Smith ✕', date: TODAY, time: '', repeat: '2w', on: ['Today'] }, `${at}: picked`);
      await page.click('.td-save'); await closed();
      // on that client's page: the row, done (it repeats: the next date), Undo
      await page.evaluate(() => tdClientDraw('SMITH, ALICE'));
      eq(await page.evaluate(() => document.querySelector('.td-open').innerText.replace(/\s+/g, ' ')), 'Text Alice Smith Today · Every 2 weeks', `${at}: on the client's page`);
      ok(await page.evaluate(() => { const r = document.querySelector('.td-check').getBoundingClientRect(); return r.width >= 44 && r.height >= 43.9; }), `${at}: the Done circle is a full-size target`);
      const was = await page.evaluate(() => JSON.stringify(state));
      await page.click('.td-check'); await page.waitForFunction(() => /^Done/.test($('#toast').textContent)); eq(await toast(), 'Done. Next one: Tue, Jan 5, 2027.', `${at}: done moves it on`);
      await page.click('#undo'); await page.waitForFunction(() => $('#toast').textContent === 'Back on the list.'); eq(await page.evaluate(() => JSON.stringify(state)), was, `${at}: Undo puts it back just as it was`);
      // change it: its own day and time stay unless touched; a server's no is said in the box, nothing lost
      await page.click('.td-open'); eq([await page.textContent('#tdTitle'), await page.inputValue('#tdIn')], ['Change this to-do', 'Text Alice Smith'], `${at}: a tap opens it`);
      await page.fill('#tdIn', 'Text Alice Smith about Friday'); await page.evaluate(() => { fail = 'To-dos: at most 500 to-dos at a time'; }); await page.click('.td-save');
      await page.waitForFunction(() => !$('#tdErr').hidden); eq([await page.textContent('#tdErr'), await page.inputValue('#tdIn')], ['At most 500 to-dos at a time.', 'Text Alice Smith about Friday'], `${at}: why it wasn't saved, what was typed still there`);
      await page.evaluate(() => { fail = null; }); await page.fill('#tdTime', '16:30'); await page.click('.td-save'); await closed();
      eq(await page.evaluate(() => [state.i[0].t, state.i[0].d, state.i[0].h, state.i[0].r]), ['Text {c} about Friday', TODAY, '16:30', '2w'], `${at}: the words and the time changed, the day and how often kept`);
      // an empty one says so; Esc closes; Delete with Undo
      await page.click('#go'); await page.keyboard.press('Enter'); eq(await page.textContent('#tdErr'), 'Say what to do.', `${at}: an empty box`);
      await page.keyboard.press('Escape'); eq(await page.$('#tdBg'), null, `${at}: Esc closes it`);
      await page.click('.td-open'); await page.click('[data-td="delete"]'); await closed(); eq(await page.evaluate(() => state.i.length), 0, `${at}: deleted`);
      await page.click('#undo'); await page.waitForFunction(() => state.i.length === 1); n++;
      // the note to know before calling
      await page.click('[data-td="note"]'); await page.fill('#tdNote', 'Prefers mornings & <b>tea</b>'); await page.click('.td-save'); await closed();
      eq(await page.evaluate(() => [document.querySelector('.td-note').innerText, tdCallHtml('SMITH, ALICE').includes('Prefers mornings'), tdCallHtml('EXAMPLE, BO')]), ['Good to know Prefers mornings & b tea /b', true, ''], `${at}: on their page and in Call mode, for them only`);
      // a to-do from their page is for them, whatever name is typed
      await page.click('#cliTodos [data-td="new"]'); eq(await page.textContent('#tdTitle'), 'To-do for Alice Smith', `${at}: for this client`);
      await page.keyboard.type('ask Bo about the card friday'); await page.click('.td-save'); await closed();
      eq(await page.evaluate(() => { const p = posts.pop(); return [p.text, p.date, p.cid]; }), ['Ask Bo about the card', '2026-12-25', clients[5].id], `${at}: saved for them`);
      eq(errors, [], `${at}: no errors on the page`);
      await ctx.close();
    }
    // ---- reminded at its time: off until turned on, said once, put off, and nothing for what was over already ----
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, permissions: ['notifications'] }), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.route('http://todo.test/', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));   // a real address: what was said is kept between visits
      const at = async t => { await page.clock.install({ time: new Date(`${TODAY}T${t}:00`) }); await page.goto('http://todo.test/'); };
      const due = () => page.evaluate(() => [...document.querySelectorAll('.td-duerow .td-open')].map(b => b.innerText.replace(/\s+/g, ' '))), pass = m => page.clock.runFor(m * 60000);
      const add = async t => { await page.click('#go'); await page.keyboard.type(t); await page.click('.td-save'); await page.waitForFunction(() => !document.getElementById('tdBg')); };
      await at('13:50'); await add('call Bo today 1:55pm'); await pass(6); eq(await due(), [], 'off: nothing is said');
      await page.click('#go'); ok(await page.isHidden('#tdRemRow'), 'no time, no reminder to offer'); await page.keyboard.type('call Bo today 2:15pm about his card');
      eq([await page.textContent('#tdRemAt'), await page.isChecked('#tdRem')], ['2:15 PM', false], 'offered for its time, and off');
      ok(await page.evaluate(() => { const r = document.querySelector('#tdRemRow').getBoundingClientRect(), c = document.querySelector('.td-card').getBoundingClientRect(); return r.height >= 43.9 && r.right <= c.right && c.bottom <= innerHeight; }), 'a full-size target that fits a phone');
      await page.check('#tdRem'); await page.click('.td-save'); await page.waitForFunction(() => !document.getElementById('tdBg'));
      eq(await due(), [], 'turned on: the one from 1:55 is over, not said'); await pass(18); eq(await due(), [], 'not before its time');
      await pass(1.5); eq(await due(), ['Call Bo Example about his card Today, 2:15 PM'], 'said at its time'); if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
      ok(await page.evaluate(() => { const r = document.getElementById('tdDue').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && [...document.querySelectorAll('.td-dueacts button,.td-dueacts a')].every(b => { const q = b.getBoundingClientRect(); return q.height >= 39.9 && q.right <= r.right; }); }), 'it fits, with buttons a thumb can hit');
      eq(await page.evaluate(() => [...document.querySelectorAll('.td-dueacts a')].map(a => a.getAttribute('href'))), ['tel:+13035550171'], 'their number, one tap away');
      await page.click('[data-td="nap"]'); eq(await due(), [], 'put off'); await pass(9); eq(await due(), [], 'for ten minutes'); await pass(1.5); eq((await due()).length, 1, 'then said again');
      await page.click('[data-td="seen"]'); await pass(30); eq(await due(), [], 'closed: said once');
      await add('text alice smith today 1pm'); await pass(1); eq(await due(), [], 'one typed with a time gone by is not said');
      await add('call Bo today 3:30pm'); await pass(60);
      eq(await due(), ['Call Bo Example Today, 3:30 PM'], 'the next one'); await page.click('.td-dueacts [data-td="done"]'); await page.waitForFunction(() => !document.getElementById('tdDue')); n++;
      // opened again later: what came due while it was closed is said, what was said isn't, and hours later nothing is
      const reopen = async (t, st) => { await page.clock.setFixedTime(new Date(`${TODAY}T${t}:00`)); await page.reload(); await page.evaluate(s => { state = JSON.parse(s); DATA = data(); tdRemTick(); }, st); };
      const later = await page.evaluate(() => state); later.i.push({ id: 'abcabcabcabc', t: 'Send the form', d: TODAY, h: '17:00' });
      await reopen('17:20', JSON.stringify(later)); eq(await due(), ['Send the form Today, 5:00 PM'], 'due while it was closed'); eq(await page.$('.td-dueacts a'), null, 'no client, no number');
      later.i.push({ id: 'abcabcabcabd', t: 'Old one', d: TODAY, h: '17:30' }); await reopen('21:00', JSON.stringify(later)); eq(await due(), [], 'three hours on it is late on the Agenda, not a reminder');
      // off again; and Roost on Android has the phone do it
      await page.evaluate(() => { state = { i: [] }; DATA = data(); return tdRemSet(false); }); eq(await page.evaluate(() => tdRemOn()), false, 'off again');
      eq(await page.evaluate(async () => { const log = []; window.RoostReminders = { ask: async () => 'no', sync: () => log.push('sync'), later: (id, m) => log.push(id + ' ' + m), settings: () => log.push('settings') };
        tdOpen({ text: 'x 6pm' }); const first = await tdRemSet(true), said = document.getElementById('tdErr').textContent; document.querySelector('[data-td="remset"]').click();
        window.RoostReminders.ask = async () => 'ok'; const second = await tdRemSet(true); tdClose(); state = { i: [{ id: 'abcabcabcabc', t: 'Send it', d: isoToday(), h: '20:59' }] }; DATA = data(); tdRemTick(); const page = !!document.getElementById('tdDue');
        tdDue(tdItem('abcabcabcabc')); document.querySelector('[data-td="nap"]').click(); return { first, said, second, page, log, hint: tdRemHint() }; }),
      { first: false, said: 'Your phone doesn’t let Roost show notifications. Open its settings', second: true, page: false, log: ['settings', 'sync', 'abcabcabcabc 10'], hint: 'On this phone, also with Roost closed.' }, 'the phone keeps the time there, and is asked first');
      eq(errors, [], 'no errors'); await ctx.close();
      // behind other windows on a computer: its own notification, without the client's name
      const c2 = await browser.newContext(), p2 = await c2.newPage(); await p2.route('http://todo.test/', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html })); await p2.goto('http://todo.test/');
      eq(await p2.evaluate(() => { const shown = []; window.Notification = class { constructor(t, o) { shown.push([t, o.body]); } static permission = 'granted'; }; Object.defineProperty(document, 'hidden', { get: () => true });
        state = { i: [{ id: 'abcabcabcabc', t: 'Call {c} about the card', c: Todos.clientId(NAMES[1]), d: isoToday(), h: '14:00' }, { id: 'abcabcabcabd', t: 'Post the forms', d: isoToday(), h: '14:00' }] }; DATA = data(); tdDue(tdItem('abcabcabcabc')); tdDue(tdItem('abcabcabcabd')); return shown; }),
      [['Call your client about the card', 'To-do, 2:00 PM'], ['Post the forms', 'To-do, 2:00 PM']], 'no name in the notification');
      await c2.close();
    }
  } finally { await browser.close(); }
  console.log(`todos.test.js: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
