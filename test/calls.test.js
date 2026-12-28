'use strict';
// What your calls come to: the calls Call mode saves (todos.js, state k), what callStats adds up from them (worked out by
// hand here), Ask your book's answers about them, and in the real app: a call made in Call mode is counted, Back takes it
// off again, one that can't be saved is kept and goes later, and the card on Goals fits a phone and a desktop.
// The same file in Roost and HiStak. Run: node test/calls.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const path = require('path');
const T = require('../todos.js'), Ask = require('../askbook.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const today = '2026-12-26';   // a Saturday; its week starts on Monday, Dec 21

// ---- kept -----------------------------------------------------------------------------------------------------------
{
  let st = {}; const go = o => { st = T.applyAction(st, o, today).state; }, call = (at, out, on) => go({ action: 'called', at, out, ...(on === false ? { on } : {}) });
  call('2026-12-26T10:12', 'r'); call('2026-12-26T10:12', 'r'); call('2026-12-21T09:05', 'a'); call('2026-12-27T01:00', 'n');
  eq(st.k, { l: ['2612210905a', '2612261012r', '2612261012r', '2612270100n'] }, 'in the order of the clock; two in one minute are two; a phone may be a day ahead');
  call('2026-12-26T10:12', 'r', false); call('2026-12-26T11:00', 'r', false); eq(st.k.l, ['2612210905a', '2612261012r', '2612270100n'], 'one taken back; one that isn’t there takes nothing');
  go({ action: 'callgoal', n: 40 }); eq(st.k.g, 40); eq(T.buildTodos(st, [], { today }).calls, { goal: 40, list: st.k.l }); ok(!T.isEmptyState(st), 'it is something to keep'); go({ action: 'callgoal', n: 0 }); ok(!('g' in st.k), 'no goal');
  for (const o of [{ at: '2026-13-01T10:00', out: 'r' }, { at: '2026-02-30T10:00', out: 'r' }, { at: '2026-12-26T24:00', out: 'r' }, { at: '2026-12-26T10:00', out: 'x' }, { at: '2026-12-26T10:00', out: '' }, { at: '2026-12-29T10:00', out: 'r' }, { out: 'r' }, { at: '2026-12-26 10:00', out: 'r' }]) assert.throws(() => call(o.at, o.out), undefined, JSON.stringify(o));
  for (const g of [-1, 1.5, 1000, '40', null]) assert.throws(() => go({ action: 'callgoal', n: g }), undefined, String(g)); n += 13;
  eq(T.sanitizeState({ k: { g: 'x', l: ['2612261012r', 'bad', 7, '2601010900r', "2612261012r'"] } }, today).k, { l: ['2612261012r'] }, 'over 200 days old, or not a call: gone');
  eq(T.sanitizeState({ k: { l: ['2601010900r'] } }).k, { l: ['2601010900r'] }, 'with no day to go by, nothing is too old'); eq(T.apptDays({ k: { g: 5 } }), {}, 'read without a day');
}

// ---- added up ------------------------------------------------------------------------------------------------------
// 60 calls in 5 weeks from Monday Nov 23, 12 a week. 10 to noon: 20, 14 reached (2 appointments). 2 to 4 and 4 to 6: 20 each, 6 reached.
const list = [], at = (d, h, o) => { list.push(`${d.slice(2).replace(/-/g, '')}${h}15${o}`); }, day = i => new Date(Date.UTC(2026, 10, 23) + i * 864e5).toISOString().slice(0, 10);
for (let i = 0; i < 20; i++) { const d = day(Math.floor(i / 4) * 7 + i % 4); at(d, i % 2 ? '10' : '11', i < 2 ? 'a' : i < 14 ? 'r' : 'n'); at(d, '14', i % 10 < 3 ? 'r' : 'v'); at(d, '17', i % 10 < 3 ? 'r' : 'n'); }
const series = [{ date: '2026-11-18', enrollments: 9, advances: 9000 }, { date: '2026-12-02', enrollments: 3, advances: 1000.4 }, { date: '2026-12-16', enrollments: 2, advances: 500 }, { date: '2026-12-30', enrollments: 7, advances: 7000 }];
{
  const S = T.callStats({ goal: 12, list }, { today, series, appts: { kept: 2, noshow: 1 }, apps_week: 1.3 });
  eq(S.week, { made: 12, reached: 0, appts: 0, left: 0 }, 'this week (i 16 to 19): no one picked up');
  eq(S.weeks.map(w => w.made), [0, 0, 0, 12, 12, 12, 12, 12]); eq([S.weeks[0].week, S.weeks[7].week, S.streak], ['2026-11-02', '2026-12-21', 4], 'Mondays; 4 weeks in a row before this one');
  eq(S.span, { made: 60, reached: 26, appts: 2, since: '2026-11-23', days: 34, policies: 5, pay: 1500.4, kept: 2, noshow: 1 }, 'only the statements since the first call, up to today');
  eq(S.per, { calls: 12, pay: 25 }, '60 / 5 and 1500.40 / 60'); eq(S.suggest, 16, '1.3 a week x 12 = 15.6');
  eq(S.best, { from: '10 AM', to: 'noon', rate: 70, all: 43, calls: 20 }, '14 of 20 against 26 of 60');
  const few = T.callStats({ goal: 0, list: list.slice(0, 29) }, { today, series }); eq([few.per, few.best, few.suggest, few.week.left, few.streak], [null, null, null, null, 0], 'too few to say');
  const even = T.callStats({ goal: 0, list: list.map((x, i) => x.slice(0, 10) + (i % 2 ? 'r' : 'n')) }, { today }); eq([even.best, even.per], [null, null], 'no time of day stands out; no policy, no rate');
  const none = T.callStats(null, null); eq([none.total, none.span.made, none.span.since, none.per], [0, 0, null, null], 'nothing yet');
  const old = T.callStats({ goal: 0, list: ['2608010900r', ...list] }, { today, series }); eq([old.span.since, old.span.days >= 90, old.span.made, old.span.policies], ['2026-09-28', true, 60, 14], 'the last 90 days, once there are that many');
}

// ---- asked ---------------------------------------------------------------------------------------------------------
{
  const D = { series: series.map(s => ({ net: s.advances, residual: 0, chargebacks: 0, year: 2026, ...s })), todos: { items: [], calls: { goal: 12, list } }, records: [], policies: [] };
  const ask = q => { const r = Ask.ask(q, D, { today }); return r && [r.kind, r.head]; };
  for (const [q, want] of [['how many calls did I make this week', ['dials', '12 calls']], ['calls made last week', ['dials', '12 calls']], ['how many people did I reach last week', ['dials', '4 people']], ['what is the best time to call?', ['dialtime', '10 AM to noon']],
    ['how many calls does it take to write a policy', ['dialper', '12 calls']], ['when do people pick up the phone', ['dialtime', '10 AM to noon']], ['how many calls did I make in november', ['dials', '15 calls']]]) eq(ask(q), want, q);
  D.todos.calls.list = []; eq(ask('how many calls did I make this week'), ['dial', 'Not known yet'], 'none counted is not none made');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`calls: ${n} checks passed, no browser`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch();
  try {
    for (const [w, h, touch, dark] of [[360, 740, true, true], [1360, 900, false, false]]) {
      const px = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      const open = async () => { await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block'); await p.evaluate(d => { startTour = () => {}; if (d) document.body.classList.add('dark'); }, dark); };
      await open(); const post = (u, b) => p.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.status; }, [u, b]);
      const shot = async k => { if (process.env.SHOT) await p.locator('#callsCard').screenshot({ path: path.join(process.env.SHOT, `calls-${w}-${k}.png`) }); };
      const made = () => p.evaluate(() => (tdData().calls || { list: [] }).list.length), fits = async m => ok(await p.evaluate(() => { const c = document.getElementById('callsCard'), r = [...c.querySelectorAll('.cg-rows>div:not(.cg-h)')];
        return document.documentElement.scrollWidth <= document.documentElement.clientWidth && c.scrollWidth <= c.clientWidth && new Set(r.map(x => Math.round(x.getBoundingClientRect().height))).size < 2 && r.every(x => { const s = x.querySelector('span'); return s.scrollWidth <= s.clientWidth; }) && [...c.querySelectorAll('button')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 43.9); }), `${px}: ${m} fits`);
      const text = async () => (await p.innerText('#callsCard')).replace(/\s+/g, ' ');
      if (touch) { await p.evaluate(() => gotoView('goals')); ok(/Make your calls in Call mode/.test(await text()), `${px}: nothing yet`); await fits('the empty card'); await shot('empty'); }
      // two prospects to call; one reached, one not, and Back takes the last one off
      const had = await made(); for (const [name, phone] of [['Nora Example', '3035550141'], ['Owen Example', '3035550142'], ['Pia Example', '3035550143']]) eq(await post('/api/prospects', { action: 'add', name, src: 'online', phone }), 200);
      await p.evaluate(() => pqReload()); await p.evaluate(() => cmOpen('prospects')); await p.click('[data-out="reached"]'); await p.waitForFunction(k => tdData().calls.list.length === k, had + 1);
      ok(/r$/.test(await p.evaluate(() => tdData().calls.list.slice(-1)[0])), `${px}: reached`); await p.click('[data-out="noanswer"]'); await p.waitForFunction(k => tdData().calls.list.length === k, had + 2);
      await p.click('[data-cm="back"]'); await p.waitForFunction(k => tdData().calls.list.length === k, had + 1); ok(true, `${px}: Back takes it off`);
      // no signal while it's counted: kept here, still shown, and sent with the next one
      await p.route('**/api/todos', r => /called/.test(r.request().postData() || '') ? r.abort() : r.continue()); await p.click('[data-out="voicemail"]'); await p.waitForFunction(() => cgWait().length === 1);
      eq([await made(), await p.evaluate(() => cgCalls().list.length)], [had + 1, had + 2], `${px}: waiting, and counted here`); await p.unroute('**/api/todos'); await p.click('[data-out="skip"]'); await p.waitForSelector('.cm-end');
      { const end = await p.innerText('.cm-week'), wk = await p.evaluate(() => cgStats().week.made); eq(end, `${wk} calls this week.`, `${px}: the week's count at the end`); ok(had || wk === 2, `${px}: the two made just now`); } await p.evaluate(() => cmClose()); await p.evaluate(() => { gotoView('goals'); cgDraw(); }); await p.waitForFunction(k => tdData().calls.list.length === k && !cgWait().length, had + 2);
      await open(); eq(await made(), had + 2, `${px}: still there after a reload`);
      // a book's worth of calls, and a goal set on the card
      const now = await p.evaluate(() => isoToday()), back = i => new Date(Date.parse(now + 'T12:00:00Z') - i * 864e5).toISOString().slice(0, 10);
      if (touch) for (let i = 0; i < 60; i++) assert.strictEqual(await post('/api/todos', { action: 'called', at: `${back(i % 40)}T${['10', '14', '17'][i % 3]}:0${i % 10}`, out: i % 3 ? (i % 5 ? 'n' : 'r') : i % 4 ? 'r' : 'a' }), 200);
      eq([await post('/api/todos', { action: 'called', at: 'yesterday', out: 'r' }), await post('/api/todos', { action: 'callgoal', n: 1.5 })], [400, 400], `${px}: turned away`);
      await p.evaluate(() => tdReload()); await p.evaluate(() => { gotoView('goals'); cgDraw(); }); await p.click('#callsCard [data-cm="goal"]'); await p.fill('#cgGoal', '20'); await fits('the goal'); await shot('goal');
      await p.click('[data-cm="goalsave"]'); await p.waitForSelector('.cg-prog'); const want = await p.evaluate(() => { const S = cgStats(); return `${S.week.made} of 20 calls this week`; });
      const all = await text(); ok(all.includes(want) && /Best time to call: 10 AM to noon/.test(all) && /Policies on your statements/.test(all), `${px}: ${all}`); await fits('the card'); await shot('full');
      eq(errors, [], `${px}: no errors`); for (const x of await p.evaluate(() => pqData().people.map(x => x.id))) await post('/api/prospects', { action: 'delete', id: x }); await post('/api/todos', { action: 'callgoal', n: 0 });
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`calls: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error('FAILED', e.message.slice(0, 900), (/calls\.test\.js:\d+/.exec(e.stack) || [''])[0]); process.exit(1); });
