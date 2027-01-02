'use strict';
// Say it in Search (quickadd.js): "call Alice Friday at 2", "lunch 24.50", "34 miles to Bo and back" are read as something to
// add, with the day, the amount and the client worked out here by hand; every question Ask answers and every page's name
// stays a search. Then the page: what is typed in Search opens the right form filled in, and nothing is saved before Save.
// The same file in Roost and HiStak. Run: node test/quickadd.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const Q = require('../quickadd.js'), Ask = require('../askbook.js'), S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const clients = [{ id: 'a1', name: 'EXAMPLE, ALICE' }, { id: 'a2', name: 'SAMPLE, BO' }, { id: 'a3', name: 'MAY, JUNE' }, { id: 'a4', name: 'SAMPLE, CY' }];
const read = (s, o) => Q.read(s, Object.assign({ today: '2027-01-06', now: 600, clients, log: [] }, o));   // a Wednesday, 10 AM

// ---- each line, and what it would add ----
for (const [s, kind, head, line] of [
  ['call alice friday at 2pm', 'todo', 'Call Alice Example', 'To-do for Friday, Jan 8 at 2:00 PM'],
  ['remind me to call bob tomorrow', 'todo', 'Call bob', 'To-do for tomorrow'],
  ['Remind me to call Alice', 'todo', 'Call Alice Example', 'To-do for today'],
  ['don\u2019t forget to renew my license by feb 1', 'todo', 'Renew my license', 'To-do for Feb 1'],
  ['to do: order business cards', 'todo', 'Order business cards', 'To-do for today'],
  ['add a to-do to review statements next week', 'todo', 'Review statements', 'To-do for Monday, Jan 11'],
  ['email alice the quote on jan 12 at 9', 'todo', 'Email Alice Example the quote', 'To-do for Tuesday, Jan 12 at 9:00 AM'],
  ['call 303-555-0142 tomorrow', 'todo', 'Call 303-555-0142', 'To-do for tomorrow'],
  ['send report monthly', 'todo', 'Send report', 'To-do for today, again and again'],
  ['call sample friday', 'todo', 'Call sample', 'To-do for Friday, Jan 8. Which one: Bo Sample, Cy Sample?'],
  ['lunch with alice friday at noon', 'appt', 'Lunch with Alice Example', 'Appointment for Friday, Jan 8 at 12:00 PM'],
  ['new appointment with bo sample tuesday 10am', 'appt', 'Appointment with Bo Sample', 'Appointment for Tuesday, Jan 12 at 10:00 AM'],
  ['lunch 24.50', 'cost', 'Lunch, $24.50', 'Business cost'], ['spent 45 on lunch', 'cost', 'Lunch, $45', 'Business cost'], ['paid $89 for dialer', 'cost', 'Dialer, $89', 'Business cost'],
  ['bought leads 1,200', 'cost', 'Leads, $1,200', 'Business cost'], ['log a cost: gas 40 yesterday', 'cost', 'Gas, $40', 'Business cost, yesterday'], ['cell phone 85 a month', 'cost', 'Cell phone, $85', 'Business cost that repeats'],
  ['34 miles to alice and back', 'drive', '68 miles to Alice Example', 'Drive, there and back'], ['drove to bend 120 miles', 'drive', '120 miles to Bend', 'Drive'], ['add a drive to alice 34', 'drive', '34 miles to Alice Example', 'Drive'],
  ['note alice: prefers mornings', 'note', 'Prefers mornings', 'Good to know about Alice Example'], ['note for bo sample that his wife is Di', 'note', 'His wife is Di', 'Good to know about Bo Sample'],
  ['new lead jane doe 303-555-0142', 'lead', 'Jane Doe', 'New prospect, (303) 555-0142'], ['Jane Doe (303) 555-0142, turning 65', 'lead', 'Jane Doe', 'New prospect, (303) 555-0142'], ['add a prospect Omar Newlead', 'lead', 'Omar Newlead', 'New prospect'],
]) { const r = read(s); eq(r && [r.kind, r.head, r.line], [kind, head, line], s); }
eq(read('Jane Doe (303) 555-0142, turning 65').lead, { name: 'Jane Doe', phone: '3035550142', note: 'Turning 65' });
eq(read('note alice: prefers mornings').client, 'EXAMPLE, ALICE'); eq([read('lunch 24.50').sure, read('spent 24.50 on lunch').sure], [false, true], 'a line that could be a search gives way to a good find');
eq(read('call alice at 9').line, 'To-do for tomorrow at 9:00 AM', 'nine has passed today');

// ---- a search stays a search ----
for (const s of ['alice example', 'call alice', 'text alice', 'call list', 'call list birthdays today', 'call mode', 'call today', 'who to call today', 'who should i call today', 'call alice friday?', 'humana 200', 'humana march 5', 'aetna renewal march', 'top 5 leads', 'phone 5035', '5035', '303-555-0142', 'license 2026',
  'mileage 2026', 'mileage rate', 'miles this year', 'plan g', 'lunch', 'gas', 'med supp 400', 'get paid friday', 'pay calendar', 'pay calendar jan 5', 'birthdays this month', 'renewals this month', 'appointments friday', 'turning 65', 'to do list', 'note to self', 'review', 'over 200 leads', '', '   ', '12345 67890', 'how much did i spend on lunch'])
  eq(read(s), null, s);
{ // every line Ask's own test asks, as it is written there, and the questions it offers
  const today = '2027-01-06', m = buildSummary(S.records ? S.records(today) : [], { today }), said = [...new Set([...fs.readFileSync(path.join(__dirname, 'askbook.test.js'), 'utf8').matchAll(/'((?:how|what|who|which|when|did|am|is|does|do)\b[^'\\\n]{6,90})'/gi)].map(x => x[1]))];
  ok(said.length > 400, `questions found (${said.length})`); eq(said.filter(s => read(s)), [], 'no question is taken for something to add'); void m;
}
eq(read('x'.repeat(400)), null); eq(Q.read('call alice friday', {}), null, 'no day, no guess'); for (const t of Q.examples('EXAMPLE, ALICE')) ok(read(t), `the example works: ${t}`);
ok(!/<|>/.test(JSON.stringify(read('call <b>x</b> friday')).replace(/"text":"[^"]*"/, '')), 'code is not carried over');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`quickadd: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), browser = await chromium.launch(), c = now.clients.list[3].client;
  try {
    for (const width of [1280, 390]) {
      const ctx = await browser.newContext({ viewport: { width, height: 840 }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => { throw e; });
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now) }));
      const sent = []; await p.route(/\/api\/(?:todos|costs|prospects)/, r => { if (r.request().method() !== 'GET') sent.push(r.request().url()); return r.fulfill({ contentType: 'application/json', body: '{"ok":false,"error":"test"}' }); });
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const plain = await p.evaluate(c => Todos.plainName(c), c);
      // no page, no action is taken for something to add
      eq(await p.evaluate(() => cmdkCommands().map(x => x.label).filter(l => doItems(l).length)), [], 'a page or an action typed by its name stays one');
      const type = async s => { await p.evaluate(() => { closeCmdk(); }); await p.waitForTimeout(120); await p.evaluate(() => openCmdk()); await p.fill('#cmdkInput', s); return p.evaluate(() => { const r = document.querySelector('#cmdkList .cmdk-item'); return [r.querySelector('.cl-name') ? r.querySelector('.cl-name').textContent : '', r.querySelector('.cl-why') ? r.querySelector('.cl-why').textContent : '', r.scrollWidth <= r.clientWidth + 1]; }); };
      await p.evaluate(() => openCmdk()); ok(await p.evaluate(() => /Add something/.test(document.getElementById('cmdkList').textContent)), 'Search says it can add');
      let r = await type(`call ${plain} tomorrow at 2pm`); eq(r, [`Call ${plain}`, 'To-do for tomorrow at 2:00 PM', true]);
      await p.press('#cmdkInput', 'Enter'); await p.waitForSelector('#tdIn'); eq(await p.evaluate(() => [document.getElementById('tdIn').value, document.getElementById('tdTime').value]), [`call ${plain} tomorrow at 2pm`, '14:00'], 'its form, filled in'); await p.evaluate(() => tdClose());
      r = await type(`lunch with ${plain} friday at noon`); ok(/^Appointment for /.test(r[1]), r[1]); await p.press('#cmdkInput', 'Enter'); await p.waitForSelector('#tdIn'); ok(await p.evaluate(() => !!TD.meet), 'as an appointment'); await p.evaluate(() => tdClose());
      r = await type('spent 24.50 on parking'); eq(r.slice(0, 2), ['Parking, $24.50', 'Business cost']); await p.press('#cmdkInput', 'Enter'); await p.waitForSelector('#coIn'); ok(await p.evaluate(() => Costs.parse(CO.typed, { today: isoToday() }).amount === 24.5), 'the cost form has it'); await p.evaluate(() => coClose());
      r = await type(`note ${plain}: prefers mornings`); eq(r.slice(0, 2), ['Prefers mornings', `Good to know about ${plain}`]); await p.press('#cmdkInput', 'Enter'); await p.waitForSelector('#tdNote'); ok(await p.evaluate(() => /(?:^|\. )Prefers mornings$/.test(document.getElementById('tdNote').value)), 'after what was known already'); await p.evaluate(() => tdClose());
      r = await type('new lead Zadie Newlead 303-555-0181, turning 65'); eq(r[1], 'New prospect, (303) 555-0181'); await p.press('#cmdkInput', 'Enter'); await p.waitForFunction(() => document.getElementById('pqName').value === 'Zadie Newlead');
      eq(await p.evaluate(() => [document.getElementById('pqPhone').value, document.getElementById('pqNoteIn').value, document.getElementById('pqFormCard').hidden]), ['(303) 555-0181', 'Turning 65', false], 'and the prospect\u2019s');
      eq(sent, [], 'nothing was saved on the way');
      // Insights takes it too
      // a page asked for in words: Search looks for the page, Insights offers it instead of asking the AI
      eq(await p.evaluate(() => ['take me to pay rates', 'go to the call lists', 'open my taxes', 'where are my disputes?', 'open the agenda page', 'who has humana', 'open disputes'].map(srchGo)), ['pay rates', 'call lists', 'taxes', 'disputes', 'agenda', 'who has humana', 'open disputes']);
      for (const [q, want] of [['take me to pay rates', /^Pay Rates/], ['go to call lists', /^Call Lists/], ['how do i put two clients in one household', /^Referrals/]]) { const got = await p.evaluate(async q => { gotoView('insights'); document.getElementById('aiChat').textContent = ''; document.getElementById('aiAskInput').value = q; await aiAsk(); return [...document.querySelectorAll('#aiChat .ask-chip')].map(x => x.textContent); }, q); ok(got.some(x => want.test(x)) && got.length <= 4, `${q}: ${got}`); }
      await p.evaluate(async () => { document.getElementById('aiChat').textContent = ''; document.getElementById('aiAskInput').value = 'take me to pay rates'; await aiAsk(); }); await p.locator('#aiChat .ask-chip').first().click(); await p.waitForFunction(() => document.querySelector('.view.active').id === 'view-rates');
      eq(await p.evaluate(() => { openCmdk(); cmdkRender('take me to pay rates'); const r = [document.querySelector('#cmdkList .cl-name').textContent]; cmdkRender('how many workdays left this month'); r.push(/workday/.test(document.querySelector('#cmdkList .ask-card').textContent)); closeCmdk(); return r; }), ['Pay Rates', true], 'Search: the page first, and every answer Ask has'); await p.waitForTimeout(150);
      await p.evaluate(() => { gotoView('insights'); document.getElementById('aiChat').textContent = ''; }); await p.fill('#aiAskInput', 'remind me to order business cards friday'); await p.press('#aiAskInput', 'Enter'); await p.waitForSelector('#aiChat .ask-open');
      ok(await p.evaluate(() => /^Order business cards\. To-do for /.test(document.querySelector('#aiChat .aibubble.bot').textContent))); await p.click('#aiChat .ask-open'); await p.waitForSelector('#tdIn');
      if (process.env.SHOT) { await p.evaluate(() => tdClose()); await type(`call ${plain} tomorrow at 2pm`); await p.screenshot({ path: `${process.env.SHOT}/qa-${width}.png` }); await type(''); await p.screenshot({ path: `${process.env.SHOT}/qe-${width}.png` }); }
      await ctx.close();
    }
  } catch (e) { console.error(e); process.exit(1); }
  await browser.close(); console.log(`quickadd: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
