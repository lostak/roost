'use strict';
// Agenda, Done: a week looked back on (todos.js lookBack, the page's lb* functions). Made-up entries first, added up by hand;
// then the real app with the sample book, a computer and a phone: every number against the book's own logs, the way from week to
// week, the kinds, the copied text without a name in it, the file, and the same figures from Ask.
// The same file in Roost and HiStak. Run: node test/lookback.test.js
const assert = require('assert'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const T = require('../todos.js');

// ---------- added up by hand ----------
eq(['2026-12-28', '2027-01-01', '2027-01-03', '2027-01-04'].map(T.weekOf), ['2026-12-28', '2026-12-28', '2026-12-28', '2027-01-04'], 'a week starts on Monday, over New Year too');
const e = (d, k, c, o) => ({ d, k, t: 'x', x: '', c: c || null, n: c || '', ...o });
const list = [
  e('2026-12-28', 'touch', 'A', { talk: true }), e('2026-12-29', 'review', 'A', { talk: true }), e('2026-12-29', 'list', 'B', { talk: true }), e('2026-12-30', 'newclient', 'C', { talk: false }),
  e('2027-01-03', 'appt', 'D', { talk: true }), e('2026-12-31', 'appt', 'E', { talk: false }), e('2026-12-31', 'appt', null, { talk: true, n: 'Walk-in' }),
  e('2026-12-28', 'app', 'A'), e('2027-01-02', 'app', 'F'), e('2027-01-02', 'todo'), e('2027-01-02', 'cost'),
  e('2026-12-27', 'app', 'G', { talk: true }), e('2027-01-04', 'app', 'H', { talk: true }),                     // the days on either side
  e('2026-12-30', 'todo', 'I', { ahead: true }), e(null, 'touch', 'J', { talk: true }), e('2026-12-30', 'touch', 'K', { t: 'Skipped this year' }), e('2026-12-30', 'newclient', 'K', { t: 'First weeks: skipped' }), { d: '2026-12-30', t: 'Label', c: 'L' }];
const calls = { list: ['2612280900a', '2612281000r', '2612291100v', '2701031700n', '2612271000r', '2701040900r', 'junk'] };
const S = T.lookBack(list, { from: '2026-12-28', to: '2027-01-03', calls, statements: [{ date: '2026-12-30', net: 100.1 }, { date: '2026-12-28', net: 20.2 }, { date: '2026-12-23', net: 999 }, { date: '2027-01-06', net: 5 }] });
eq([S.things, S.people, S.appts, S.apps, S.todos], [11, 4, 2, 2, 1], 'things, people (A once), appointments kept, applications, to-dos'); eq([S.statements, S.paid, S.calls, S.reached], [2, 120.3, 4, 2], 'and pay and calls');
eq(S.by_kind, { appt: 3, app: 2, todo: 1, cost: 1, list: 1, newclient: 1, review: 1, touch: 1 }, 'by kind'); eq(Object.values(S.by_kind).reduce((a, b) => a + b), S.things);
ok(S.items.every((x, i) => !i || S.items[i - 1].d >= x.d), 'newest first'); eq(T.lookBack([], { from: '2026-12-28', to: '2027-01-03' }).things, 0); eq(T.lookBack(null, { from: '2026-12-28', to: '2027-01-03' }).paid, 0, 'nothing at all');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (x) { if (process.env.SWEEP_REQUIRED === '1') throw x; console.log(`lookback: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start(); const Sample = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = '2027-01-01';
  const book = buildSummary(Sample.movedTo(DAY), Sample.sampleConfig(DAY)), b = await chromium.launch(), errs = [];
  // things the sample has none of this week: an appointment kept and one missed, an application, calls in Call mode
  const who = book.clients.list[3].client, appt = (id, day, out, c) => ({ id, title: 'Talk about Part D', date: day, done: day, client: c, name: T.plainName(c), appt: { where: '', out } });
  book.todos.done = [appt('lb1', '2026-12-29', 'kept', who), appt('lb2', '2026-12-30', 'noshow', book.clients.list[4].client), ...book.todos.done]; book.todos.calls = { goal: 0, list: ['2612290900r', '2612290930v', '2612221000a'] };
  book.apps.items[0].written = '2026-12-29';
  try {
    for (const [what, viewport, touch] of [['a computer', { width: 1280, height: 900 }], ['a phone', { width: 360, height: 780 }, true]]) {
      const ctx = await b.newContext({ viewport, isMobile: !!touch, hasTouch: !!touch, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.on('pageerror', x => errs.push(x.message)); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z'));
      await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(book) }));
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      // Home says what the week came to on a Friday, and opens it
      const line = await p.evaluate(() => { const e = document.querySelector('#welAg .lb-home'); return e && e.innerText; }); ok(/^This week: in touch with \d+ people, 1 appointment, 1 application, \$[\d,]+ paid\. See it all$/.test(line), line);
      await p.click('#welAg .lb-home a'); ok(await p.evaluate(() => document.querySelector('#view-agenda').classList.contains('active') && document.querySelector('#agShow [data-k="done"]').classList.contains('on')), what + ': opened at Done');
      for (const [day, said] of [['2027-01-04', 'Last week'], ['2027-01-05', 'Last week'], ['2027-01-06', null], ['2027-01-07', null]]) { await p.clock.setFixedTime(new Date(day + 'T18:00:00Z')); eq(await p.evaluate(() => (/">(.*)$/.exec(lbHomeHtml().split(':')[0]) || [])[1] || null), said, `${day}: ${said}`); } await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z'));
      await p.evaluate(() => agPick('all')); await p.click('#agShow [data-k="done"]');
      const read = () => p.evaluate(() => { const B = document.querySelector('#agBack'), on = x => x.getClientRects().length > 0, V = B.closest('.view'); return { head: B.querySelector('h3').innerText.replace(/\s+/g, ' '), tiles: Object.fromEntries([...B.querySelectorAll('.kpi')].map(k => [k.querySelector('.lbl').textContent, [k.querySelector('.val').textContent, k.querySelector('.sub').textContent]])),
        names: [...B.querySelectorAll('.lb-wk small')].map(x => x.innerText.replace(/\s+/g, ' ').trim()), weeks: [...B.querySelectorAll('.lb-wk')].map(w => [w.dataset.lbw, +w.querySelector('b').textContent, +w.querySelector('rect').getAttribute('height'), w.classList.contains('on')]), chips: [...B.querySelectorAll('[data-lbk]')].map(c => [c.dataset.lbk, +c.querySelector('small').textContent, c.getAttribute('aria-pressed')]),
        days: [...B.querySelectorAll('.ag-day')].map(d => [d.dataset.day, d.querySelectorAll('.ag-row').length]), rows: [...B.querySelectorAll('.ag-row')].map(r => r.innerText.replace(/\s+/g, ' ').trim()), ahead: ['agKpis', 'agStrip', 'agKinds', 'agBody', 'agAppts', 'agIcsBtn'].filter(i => on(document.getElementById(i))),
        past: [...B.querySelectorAll('.lb-wk small,.kpi .lbl,.kpi .val')].filter(x => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > x.closest('.kpi,.lb-wk').getBoundingClientRect().right + 1).map(x => x.textContent), wide: V.scrollWidth > innerWidth }; });
      let r = await read(); const w = what + ': ';
      eq(r.ahead, [], w + 'what is ahead has left the page'); ok(r.head.startsWith('This week Dec 28, 2026 to Jan 3, 2027'), r.head); eq([r.past, r.wide], [[], false], w + 'every word inside its tile');

      // against the logs themselves, added up here: everything with a day from Monday on
      const own = (from, to) => { const D = book, inn = d => d && d >= from && d <= to, P = new Set(), c = {}; const add = (k, name, talk) => { c[k] = (c[k] || 0) + 1; if (talk) P.add(name); };
        for (const x of D.reviews.clients) for (const h of x.history || []) if (inn(h.d)) add('review', x.client, h.o !== 'noanswer');
        for (const x of D.prospects.people) if (inn(x.moved || x.added)) add('prospect'); for (const x of D.t65.people) if (inn(x.called || x.added)) add('t65'); for (const x of D.apps.items) if (inn(x.written)) add('app'); for (const x of D.soa.items) if (inn(x.signed)) add('soa');
        for (const x of D.costs.items || []) if (inn(x.d)) add('cost'); for (const x of D.todos.done) if (inn(x.done)) add(x.appt ? 'appt' : 'todo', x.client, x.appt && x.appt.out !== 'noshow'); return { c, P }; };
      const mine = own('2026-12-28', DAY), chips = Object.fromEntries(r.chips); for (const k of Object.keys(mine.c)) eq(chips[k], mine.c[k], `${w}${k}, as in its own log`); ok(Object.keys(mine.c).length >= 5, 'kinds: ' + Object.keys(mine.c));
      eq(r.tiles.Appointments[0], '1', w + 'the one missed is not counted'); eq(r.tiles.Applications[0], '1'); ok(+r.tiles['In touch with'][0] >= mine.P.size && mine.P.has(who)); eq(r.tiles['In touch with'][1], '2 calls, 1 picked up');
      const paid = (from, to) => book.review.all.filter(s => s.date >= from && s.date <= to).reduce((a, s) => a + s.net, 0); eq(r.tiles.Paid[0], '$' + Math.round(paid('2026-12-28', DAY)).toLocaleString('en-US'), w + 'paid');
      const total = r.chips.reduce((a, c) => a + c[1], 0); eq(r.rows.length, total, w + 'a line for each'); eq(r.days.reduce((a, d) => a + d[1], 0), total); ok(r.days.every((d, i) => !i || d[0] < r.days[i - 1][0]) && r.days[0][0] <= DAY && r.days[r.days.length - 1][0] >= '2026-12-28', 'by day, newest first');
      eq(r.names, touch ? ['Nov 9', '16', '23', '30', 'Dec 7', '14', '21', '28'] : ['Nov 9', 'Nov 16', 'Nov 23', 'Nov 30', 'Dec 7', 'Dec 14', 'Dec 21', 'Dec 28'], w + 'the weeks by their Monday'); eq(r.weeks.length, 8); eq(r.weeks[7], ['2026-12-28', total, r.weeks[7][2], true], w + 'this week is the last bar'); const top = Math.max(...r.weeks.map(x => x[1])); ok(r.weeks.every(x => x[2] === (x[1] ? Math.max(6, Math.round(x[1] / top * 100)) : 0)), 'bars as tall as the count');
      ok(!r.rows.some(x => /: skipped$/.test(x)), 'what was skipped was not done'); ok(!r.rows.some(x => /^(.{5,}) Turning 65: \1/.test(x)), 'a name is said once');

      // the kinds, the other weeks, and back
      await p.click('#agBack [data-lbk="review"]'); r = await read(); eq(r.rows.length, total - mine.c.review, w + 'reviews left out'); eq(r.chips.find(c => c[0] === 'review')[2], 'false'); await p.click('#agBack [data-lbk="review"]');
      await p.click('#agBack [data-lbact="prev"]'); r = await read(); ok(r.head.startsWith('Last week Dec 21 to 27, 2026'), r.head); const before = own('2026-12-21', '2026-12-27'); for (const k of Object.keys(before.c)) eq(Object.fromEntries(r.chips)[k], before.c[k], `${w}last week, ${k}`); eq(r.tiles.Paid[0], '$' + Math.round(paid('2026-12-21', '2026-12-27')).toLocaleString('en-US'));
      eq(await p.evaluate(() => document.activeElement.dataset.lbact), 'prev', w + 'the button keeps the keyboard'); await p.click('#agBack .lb-wk:first-child'); r = await read(); eq(r.weeks[0][3], true); for (let i = 0; i < 3; i++) await p.click('#agBack [data-lbact="prev"]'); r = await read(); eq([r.weeks[0][3], r.weeks[0][0]], [true, '2026-10-19'], w + 'further back, the weeks move along');
      await p.evaluate(() => lbShow('2026-12-29'));

      // the numbers, for an upline: nobody's name in them
      await p.click('#agBack [data-lbact="copy"]'); const said = await p.evaluate(() => navigator.clipboard.readText()); ok(said.startsWith('Week of Dec 28, 2026 to Jan 3, 2027\nIn touch with ') && said.includes('1 appointment kept\n1 application written: 1 ') && said.includes('Paid $' + paid('2026-12-28', DAY).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), said);
      ok(!book.clients.list.some(c => T.plainName(c.client).split(' ').some(x => x.length > 2 && new RegExp(`\\b${x}\\b`, 'i').test(said))), 'no client is named');

      // Ask says the same, and opens it; a row opens what it is about; the list of what is ahead is a tap away
      const a = await p.evaluate(() => { const a = askNow('what happened this week'), L = askNow('how many appointments did i have this week'); return { kind: a.kind, v: a.value, rows: Object.fromEntries(a.rows.map(r => [r.l, r.v])), week: a.week, kept: L.value }; });
      r = await read(); eq([a.kind, a.v, a.kept], ['did', total, 1], w + 'Ask'); eq([a.rows['In touch with'].split(' ')[0], a.rows['Applications written']], [r.tiles['In touch with'][0], '1']);
      await p.evaluate(() => { gotoView('welcome'); askOpen(askNow('recap of last week')); }); r = await read(); ok(r.head.startsWith('Last week'), w + 'opened at that week');
      await p.click('#agBack .ag-row a >> nth=0'); await p.waitForTimeout(60); ok(await p.evaluate(() => !document.querySelector('#view-agenda').classList.contains('active') || !!document.querySelector('.sheet:not([hidden]),dialog[open],[role=dialog]:not([hidden])')), w + 'a line opens what it is about');
      await p.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); gotoView('agenda'); agPick('all'); }); eq(await p.evaluate(() => [document.querySelector('#agBack').getClientRects().length, document.querySelector('#agBody').getClientRects().length > 0]), [0, true], w + 'and what is ahead is back');
      await ctx.close();
    }
    eq(errs, [], 'no error on the page');
    console.log(`lookback: ${n} checks passed`);
  } finally { await b.close(); }
  process.exit(0);
})().catch(x => { console.error(x); process.exit(1); });
