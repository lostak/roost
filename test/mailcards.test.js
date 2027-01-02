'use strict';
// A client's email and mailing address: read as people write them, filled in from a contacts file, one tap to email each
// reason with its message, labels for the cards exactly where Avery 5160 has them, and the state their address says.
// The same file in Roost and HiStak. Run: node test/mailcards.test.js
const assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..'), T = require(path.join(ROOT, 'touch.js')), S = require(path.join(ROOT, 'samplebook.js')), { buildSummary } = require(path.join(ROOT, 'aggregate.js'));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const DAY = '2027-01-05', id = T.clientId('SAMPLE, ROBERT'), set = (o, st) => T.applyAction(st || null, { action: 'details', id, ...o }, DAY).state;

// ---- what counts as one ----
const ADDR = [['12 Main St\nDenver, CO 80202', '12 Main St, Denver, CO 80202'], ['12 Main St, Apt 4, Denver CO 80202-1234, USA', '12 Main St, Apt 4, Denver, CO 80202-1234'], ['PO Box 7, Fort Collins, co, 80521', 'PO Box 7, Fort Collins, CO 80521'],
  ['1 A St., St. Louis, MO 631011234', '1 A St., St. Louis, MO 63101-1234'], ['  9 Elm ,, Boston ,MA 02134 United States', '9 Elm, Boston, MA 02134'], ['12 Main St Denver CO 80202', ''], ['Denver, CO 80202', ''], ['5 Oak, Reno, ZZ 89501', ''], ['5 Oak, Reno, NV', ''], ['', '']];
const MAIL = [['bob@example.com', 'bob@example.com'], [' mailto:Bob.O\'Neil+x@mail.example.co ', 'Bob.O\'Neil+x@mail.example.co'], ['bob@example', ''], ['bob example.com', ''], ['a@b.com, c@d.com', ''], ['"><img>@x.com', ''], ['x'.repeat(80) + '@example.com', '']];
for (const [v, w] of ADDR) eq((T.normAddr(v) || {}).text || '', w, JSON.stringify(v)); for (const [v, w] of MAIL) eq(T.normMail(v) || '', w, JSON.stringify(v));
eq((({ street, town, st }) => [street, town, st])(T.normAddr(ADDR[1][0])), ['12 Main St, Apt 4', 'Denver, CO 80202-1234', 'CO'], 'street, and city with state and ZIP');
const a = set({ e: 'bob@example.com', a: ADDR[0][0], b: '01-08' }); eq(a.c[id], { b: '01-08', e: 'bob@example.com', a: ADDR[0][1] }, 'kept tidy'); eq(T.sanitizeState(JSON.parse(JSON.stringify(a))), a);
eq(set({ e: '', a: '', b: '' }, a).c, {}, 'and cleared'); for (const [o, re] of [[{ e: 'bob' }, /not an email/], [{ a: 'Denver' }, /street, the city, the state and the ZIP/]]) { assert.throws(() => set(o), re); n++; }
const list = T.applyAction(a, { action: 'birthdays', list: [{ id, e: 'rob@example.com' }, { id: 'aaaaaaaaaaaa', a: ADDR[2][0] }] }, DAY); eq([list.n, list.state.c[id].e, list.state.c[id].b, list.state.c.aaaaaaaaaaaa.a], [2, 'rob@example.com', '01-08', ADDR[2][1]], 'many at once: the birthday on file stays');

// ---- what it does ----
const pols = [{ client: 'SAMPLE, ROBERT', policy: 'P1', family: 'Med Supp', carrier: 'Carrier', status: 'Yes', firstAdvance: '2024-01-10', firstResidual: '2024-02-10', lastResidual: '2026-12-10', residual: 300, residualPayments: 30 }], build = o => T.buildTouch(set(o), pols, { today: DAY });
const D = build({ b: '01-08', e: 'bob@example.com', a: '12 Main St, Boise, ID 83702', p: '3035550142', g: 'Bob' }), c = D.clients[0], bd = D.upcoming.find(o => o.kind === 'birthday'), q = new URL(bd.mail);
eq([q.protocol, q.pathname, q.searchParams.get('subject'), q.searchParams.get('body')], ['mailto:', 'bob@example.com', 'Happy birthday!', bd.msg], 'the birthday message, written in'); eq(new URL(c.mail).searchParams.get('body'), c.msg_checkin); eq(D.mail, { 'SAMPLE, ROBERT': 'bob@example.com' });
eq([c.lives, D.windows.map(w => w.st)], ['ID', ['ID']], 'a Colorado phone, but they live in Idaho: Idaho’s Med Supp window'); eq(build({ b: '01-08', a: '12 Main St, Denver, CO 80202', p: '2085550142' }).windows, [], 'an Idaho phone, living in Colorado: none');
const W = build({ b: '01-08', a: '12 Main St, Boise, ID 83702' }).windows[0]; eq([W.st, W.tel, W.mail], ['ID', null, null], 'a window with no number yet'); eq(build({ b: '01-08', p: '2085550142' }).windows.map(w => w.st), ['ID'], 'without an address, the area code as before');

// ---- the pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`mailcards: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), recs = S.movedTo('2027-01-01');
  for (const width of [1280, 390]) {
    const phone = width < 600, ctx = await b.newContext({ viewport: { width, height: 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(), errs = [], sent = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z'));
    const cfg = S.sampleConfig(); for (const x of Object.values(cfg.touch.c)) delete x.a;   // the sample's own addresses out: this test gives its own
    const now = () => buildSummary(recs, cfg); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    await p.route('**/api/touch', r => { const o = JSON.parse(r.request().postData()); sent.push(o); cfg.touch = cfg.profile.touch = T.applyAction(cfg.touch, o).state; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    eq(await p.evaluate(([A, M]) => [A.map(tcAddrOk), M.map(tcMailOk)], [ADDR.map(x => x[0]), MAIL.map(x => x[0])]), [ADDR.map(x => x[1]), MAIL.map(x => x[1])], `${width}px: the page reads them as the server does`);
    // a contacts file: Google's columns, Outlook's, a CRM's, and a phone's vCard
    const read = await p.evaluate(() => [
      'Name,E-mail 1 - Value,Address 1 - Formatted,Address 1 - Street,Address 1 - City,Address 1 - Region,Address 1 - Postal Code\nAlice Demo,alice@example.com,"1 Oak\nDenver, CO 80202",1 Oak,Denver,CO,80202',
      'First Name,Last Name,E-mail Address,Home Street,Home City,Home State,Home Postal Code\nBob,Demo,bob@example.com,2 Elm,Boston,MA,2134', 'Client,Email,Address,City,State,Zip\n"Demo, Carol",carol@example.com,3 Fir,Reno,NV,89501', 'Name,Address\nDavid Demo,"4 Ash, Boise, ID 83702"',
      'BEGIN:VCARD\nFN:Eva Demo\nEMAIL;TYPE=HOME:eva@example.com\nADR;TYPE=HOME:;Apt 2;5 Yew St;Denver;CO;80203;USA\nEND:VCARD'].map(t => ctRead(t).map(x => [x.name, x.e || '', x.a || ''])[0]));
    eq(read, [['Alice Demo', 'alice@example.com', '1 Oak, Denver, CO 80202'], ['Bob Demo', 'bob@example.com', '2 Elm, Boston, MA 02134'], ['Demo, Carol', 'carol@example.com', '3 Fir, Reno, NV 89501'], ['David Demo', '', '4 Ash, Boise, ID 83702'], ['Eva Demo', 'eva@example.com', '5 Yew St, Apt 2, Denver, CO 80203']], 'every usual layout');
    await p.evaluate(() => { gotoView('touch'); tcPick('soon'); }); await p.evaluate(() => tcLabels()); ok(/Nobody in this list has a mailing address/.test(await p.locator('#fuToastMsg').innerText()) && !await p.evaluate(() => window.__printed), 'no address yet: said, nothing printed');
    const who = await p.evaluate(() => DATA.touch.clients.slice(0, 34).map(c => c.name)); const before = JSON.stringify(cfg.touch);
    await p.evaluate(w => { tcOpenPaste(); ctShow(ctRead('Name,Email,Address\n' + w.map((x, i) => `${x},c${i}@example.com,"${i + 1} Main St, Boise, ID 83702"`).join('\n'))); }, who);
    ok(/Save 34 emails and 34 addresses/.test(await p.locator('#tcPvSave').innerText()), await p.locator('#tcPvSave').innerText()); await p.click('#tcPvSave'); await p.waitForFunction(() => DATA.touch.totals.with_addr === 34); eq([DATA_n(sent), sent[0].list[0].b, sent[0].list[0].e], [34, undefined, 'c0@example.com'], 'only what is new is sent');
    await p.evaluate(() => tcPick('soon')); const row = p.locator('.tc-row:has(a.tc-mail)').first(); eq(await row.locator('a.tc-mail').isVisible(), true, 'Email is there on a computer too'); ok(/^mailto:c\d+@example\.com\?subject=/.test(await row.locator('a.tc-mail').getAttribute('href')), 'a row emails its own message');
    // the labels: everybody, 30 on the first sheet and 4 on the second, each exactly on its sticker
    await p.evaluate(() => tcPick('all')); if (phone) { await p.click('#tcLetBtn'); await p.click('#ltBg [data-lt="labels"]'); } else await p.click('#tcLabelBtn'); eq(await p.evaluate(() => window.__printed), 1); ok(/34 labels, 30 to a sheet.*without an address left out/.test(await p.locator('#fuToastMsg').innerText()), 'how many, and who is missing');
    await p.emulateMedia({ media: 'print' }); const at = await p.evaluate(() => [...document.querySelectorAll('.tc-sheet')].map(s => { const o = s.getBoundingClientRect(); return [...s.children].map(l => { const r = l.getBoundingClientRect(); return [r.x - o.x, r.y - o.y, r.width, r.height].map(v => Math.round(v / 96 * 1000) / 1000); }); }));
    eq(at.map(s => s.length), [30, 4]); ok(at.every(s => s.every((l, i) => [.1875 + i % 3 * 2.75, .5 + Math.floor(i / 3), 2.625, 1].every((v, k) => Math.abs(v - l[k]) < .006))), `on the stickers: ${JSON.stringify(at[0].slice(0, 4))}`);
    eq(await p.evaluate(() => [...document.body.children].filter(e => getComputedStyle(e).display !== 'none' && !/SCRIPT|STYLE|TEMPLATE/.test(e.tagName)).map(e => e.id)), ['tcLabelSheet'], 'nothing else of the page prints'); eq(await p.locator('.tc-label').first().innerText().then(s => s.split('\n')), [who[0], '1 Main St', 'Boise, ID 83702']);
    if (!phone) { const pdf = (await p.pdf({ preferCSSPageSize: true })).toString('latin1'); eq([(pdf.match(/\/Type\s*\/Page\b/g) || []).length, /\/MediaBox\s*\[\s*0 0 612 792\s*\]/.test(pdf)], [2, true], 'two sheets of letter paper'); }
    await p.evaluate(() => dispatchEvent(new Event('afterprint'))); await p.emulateMedia({ media: 'screen' }); eq(await p.locator('#tcLabelSheet').isVisible(), false, 'gone from the screen'); await p.evaluate(() => ltClose());
    // their page, and the plan-change page in the state they live in
    const cl = await p.evaluate(() => DATA.touch.clients[0].client); await p.evaluate(c => openClient(c), cl); eq([await p.locator('#cliReach a.tc-mail').getAttribute('href'), /1 Main St, Boise, ID 83702/.test(await p.locator('#cliReach .tc-know').innerText())], ['mailto:c0@example.com', true], 'on their page');
    await p.evaluate(() => { gotoView('periods'); document.getElementById('epState').value = 'CO'; }); await p.evaluate(c => openClient(c), cl); await p.click('#cliWhen'); eq([await p.inputValue('#epState'), await p.evaluate(() => localStorage.getItem('epState'))], ['ID', null], 'their state is filled in, and not remembered for the next person'); await p.click('#epClear'); eq(await p.inputValue('#epState'), 'CO', 'and the agent’s own state is back after them');
    await p.evaluate(c => openClient(c), cl); await p.click('#cliReach .tc-know .tc-cli-add'); await p.fill('#tcAddr', 'Boise'); await p.click('#tcForm button[type=submit]'); await p.waitForFunction(() => /street, the city, the state and the ZIP/.test(document.getElementById('tcMsg').innerText)); ok(true); await p.fill('#tcAddr', '77 Lake Rd\nApt 3, Denver, CO 80202'.replace('\n', ', ')); await p.fill('#tcMail', 'nope'); await p.click('#tcForm button[type=submit]'); await p.waitForFunction(() => /isn.t an email/.test(document.getElementById('tcMsg').innerText)); ok(true);
    await p.fill('#tcMail', 'new@example.com'); await p.click('#tcForm button[type=submit]'); await p.waitForFunction(() => document.getElementById('view-client').classList.contains('active') && /new@example/.test(document.querySelector('#cliReach .tc-know').innerText)); ok(/new@example\.com.*77 Lake Rd, Apt 3, Denver, CO 80202/s.test(await p.locator('#cliReach .tc-know').innerText()), 'changed from their page');
    await p.evaluate(() => { gotoView('touch'); }); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side'); ok(before.length > 2); eq(errs, [], 'no script errors'); await ctx.close();
  }
  await b.close(); console.log(`mailcards: ${n} checks passed`); process.exit(0);
  function DATA_n(s) { return s.filter(x => x.action === 'birthdays')[0].list.length; }
})().catch(e => { console.error(e); process.exit(1); });
