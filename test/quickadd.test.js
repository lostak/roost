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

// ---- what to know about a client, a signed scope, an application, a goal, a dispute ----
const CAR = ['Aetna', 'Humana', 'Mutual of Omaha', 'UnitedHealthcare', 'Wellcare'], more = s => read(s, { carriers: CAR });
for (const [s, kind, head, line, set] of [
  ['Alice Example phone 303-555-0144', 'detail', '(303) 555-0144', 'Alice Example\u2019s phone number', { cid: 'a1', p: '3035550144' }], ['alice 303 555 0144', 'detail', '(303) 555-0144', 'Alice Example\u2019s phone number', { cid: 'a1', p: '3035550144' }], ['new cell number for bo sample: (303) 555-0144', 'detail', '(303) 555-0144', 'Bo Sample\u2019s phone number', { cid: 'a2', p: '3035550144' }],
  ['Alice\u2019s email is alice@example.com', 'detail', 'alice@example.com', 'Alice Example\u2019s email', { cid: 'a1', e: 'alice@example.com' }], ['email for alice example alice@example.com', 'detail', 'alice@example.com', 'Alice Example\u2019s email', { cid: 'a1', e: 'alice@example.com' }],
  ['alice example birthday March 4', 'detail', 'March 4', 'Alice Example\u2019s birthday', { cid: 'a1', b: '03-04' }], ['alice was born 2/29/1952', 'detail', 'February 29', 'Alice Example\u2019s birthday', { cid: 'a1', b: '02-29' }], ['add birthday for bo sample 4 Dec', 'detail', 'December 4', 'Bo Sample\u2019s birthday', { cid: 'a2', b: '12-04' }],
  ['alice moved to 12 Oak St, Denver, CO 80202', 'detail', '12 Oak St, Denver, CO 80202', 'Alice Example\u2019s address', { cid: 'a1', a: '12 Oak St, Denver, CO 80202' }], ['alice example goes by ally', 'detail', 'Ally', 'Alice Example\u2019s nickname', { cid: 'a1', g: 'Ally' }],
  ['alice example signed a scope yesterday', 'scope', 'Scope signed by Alice Example', 'Scope of Appointment, signed yesterday', { cid: 'a1', name: 'Alice Example', d: '2027-01-05' }], ['scope signed Alice', 'scope', 'Scope signed by Alice Example', 'Scope of Appointment, signed today', { cid: 'a1', name: 'Alice Example', d: '2027-01-06' }], ['log a scope of appointment for Omar Newperson', 'scope', 'Scope signed by Omar Newperson', 'Scope of Appointment, signed today', { cid: null, name: 'Omar Newperson', d: '2027-01-06' }],
  ['sold alice a humana dental plan', 'app', 'Application for Alice Example', 'Humana, Dental / Vision, written today', { who: 'Alice Example', car: 'Humana', f: 'dv', w: '2027-01-06' }], ['wrote an omaha med supp for bo sample on jan 4', 'app', 'Application for Bo Sample', 'Mutual of Omaha, Med Supp, written Monday, Jan 4', { who: 'Bo Sample', car: 'Mutual of Omaha', f: 'ms', w: '2027-01-04' }],
  ['sold Omar Newperson a UHC medicare advantage plan yesterday', 'app', 'Application for Omar Newperson', 'UnitedHealthcare, Medicare Advantage, written yesterday', { who: 'Omar Newperson', car: 'UnitedHealthcare', f: 'ma', w: '2027-01-05' }], ['new application for alice', 'app', 'Application for Alice Example', 'Application, written today', { who: 'Alice Example', car: '', f: '', w: '2027-01-06' }], ['enrolled alice in wellcare part d', 'app', 'Application for Alice Example', 'Wellcare, Part D, written today', { who: 'Alice Example', car: 'Wellcare', f: 'pdp', w: '2027-01-06' }],
  ['goal 150000', 'goal', '$150,000 in 2027', 'Goal for your take-home pay', { net: 150000, year: 2027 }], ['set my goal to $150k', 'goal', '$150,000 in 2027', 'Goal for your take-home pay', { net: 150000, year: 2027 }], ['goal for next year: 180,000', 'goal', '$180,000 in 2028', 'Goal for your take-home pay', { net: 180000, year: 2028 }],
  ['dispute aetna short $54.20', 'dispute', 'Dispute with Aetna', 'Paid less than usual, $54.20', { carrier: 'Aetna', amount: 54.2, kind: 'short' }], ['dispute with humana over $120 advance', 'dispute', 'Dispute with Humana', 'Advance not paid, $120', { carrier: 'Humana', amount: 120, kind: 'advance' }], ['open a dispute with omaha', 'dispute', 'Dispute with Mutual of Omaha', 'New dispute', { carrier: 'Mutual of Omaha', amount: 0, kind: '' }],
]) { const r = more(s); eq(r && [r.kind, r.head, r.line, r.set, r.sure], [kind, head, line, set, true], s); }
// the day said first, and an order without a day: for today, but after what Search finds
for (const [s, head, line, sure] of [['in 3 days call alice', 'Call Alice Example', 'To-do for Saturday, Jan 9', true], ['tomorrow call alice at 3', 'Call Alice Example', 'To-do for tomorrow at 3:00 PM', true], ['every month check carrier statements', 'Check carrier statements', 'To-do for today, again and again', true], ['send alice a birthday card', 'Send Alice Example a birthday card', 'To-do for today', false]]) { const r = more(s); eq(r && [r.head, r.line, r.sure], [head, line, sure], s); }
eq([more('$120 lunch with client').head, more('12 clients lunch')], ['Lunch with client, $120', null]);
for (const s of ['alice example', 'alice example phone', 'alice birthday', 'alice birthday month', 'alice born 2/30', 'alice email', 'alice example 30355501', 'sample 303-555-0144 x', 'scope of appointment', 'scope rule', 'signed scopes', 'alice scope', 'sold 3 policies yesterday', 'sold alice', 'sold humana plans', 'enrolled alice', 'new sale', 'goal', 'goal 2027', 'my goal', 'goal pace 50', 'dispute aetna', 'disputes', 'dispute nobody $50', 'did alice sign a scope', 'when is alice\u2019s birthday', 'in 2026 how much did i make', 'every month', 'tomorrow', 'next month income', 'alice moved', 'alice moved to another plan', 'who moved to denver']) eq(more(s), null, s);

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
      // the forms that keep what a client told you, filled in
      const at = async (s, sel, want) => { await type(s); await p.press('#cmdkInput', 'Enter'); await p.waitForSelector(sel, { state: 'visible' }); eq(await p.$eval(sel, x => x.value), want, `${width}px: ${s}`); };
      await at(`${plain} phone 303-555-0144`, '#tcPhone', '(303) 555-0144'); ok((await p.locator('#tcFormTitle').innerText()).includes(plain)); await at(`${plain} birthday march 31`, '#tcDay', '31'); eq(await p.$eval('#tcMonth', x => x.value), '03'); await at(`${plain}'s email is x@example.com`, '#tcMail', 'x@example.com'); await at(`${plain} moved to 12 Oak St, Denver, CO 80202`, '#tcAddr', '12 Oak St, Denver, CO 80202');
      await at(`${plain} signed a scope yesterday`, '#soWhoIn', plain); eq(await p.$eval('#soD', x => x.value), await p.evaluate(() => { const d = new Date(Date.parse(isoToday() + 'T12:00:00Z') - 864e5); return d.toISOString().slice(0, 10); })); await p.evaluate(() => soClose());
      await at(`sold ${plain} a humana dental plan`, '#apWho', plain); eq(await p.evaluate(() => [document.getElementById('apCar').value, document.getElementById('apLine').value, document.getElementById('apW').value === isoToday()]), ['Humana', 'dv', true]);
      await at('goal 150000', '#goalInput', '150000'); eq(await p.evaluate(() => document.getElementById('goalYear').value === isoToday().slice(0, 4)), true, 'this year\u2019s'); await at('dispute aetna short $54', '#dpCarrier', 'Aetna'); eq(await p.evaluate(() => [document.getElementById('dpKind').value, document.getElementById('dpAmount').value]), ['short', '54']);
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
