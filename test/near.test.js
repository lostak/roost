'use strict';
// Where clients live: the town and ZIP code out of a kept address, who lives near whom, lists by town, an appointment at
// somebody's home that knows the way, Search by town or street, and "Did they move?" when the ZIP code changes.
// The same file in Roost and HiStak. Run: node test/near.test.js
const assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..'), M = f => require(path.join(ROOT, f)), L = M('lists.js'), T = M('touch.js'), O = M('todos.js'), S = M('samplebook.js'), { buildSummary } = M('aggregate.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- the address, read ----
for (const [a, w] of [['12 Oak St, Apt 4, Boulder, CO 80301-1234', { town: 'Boulder, CO', st: 'CO', zip: '80301' }], ['PO Box 7, St. Louis, MO 63101', { town: 'St. Louis, MO', st: 'MO', zip: '63101' }], ['Boulder', null], ['', null], [null, null]]) eq(L.placeOf(a), w, String(a));
for (const a of ['1 A St, Denver CO 80202', '5 Elm St, Apt 2\nColorado Springs, CO 80903-4455']) ok(L.placeOf(T.normAddr(a).text), 'whatever touch.js keeps has a town');
const P = (id, name, a, o) => Object.assign({ id, name, f: name, a, on: true, l: ['ma'], c: ['Aetna'], n: 1, y: 100, s: '2024-01-01', u: '2026-06-01', pm: [], b: null, p: null, g: [] }, o);
const me = P('1', 'Me', '1 A St, Boulder, CO 80301'), ppl = [me, P('2', 'Far', '2 B St, Denver, CO 80202'), P('3', 'Zip', '3 C St, Boulder, CO 80301'), P('4', 'Town', '4 D St, BOULDER, CO 80304', { u: null }), P('5', 'Old', '5 E St, Boulder, CO 80301', { u: '2025-01-01' }),
  P('6', 'Left', '6 F St, Boulder, CO 80301', { on: false }), P('7', 'No', '7 G St, Boulder, CO 80301', { g: [L.NO_CALL] }), P('8', 'None', null), P('9', 'Namesake', '9 H St, Boulder, MT 59632'), P('10', 'Next', '10 I St, Louisville, CO 80301')];
eq(L.near(ppl, me).map(x => [x.p.name, x.zip]), [['Old', true], ['Next', true], ['Zip', true], ['Town', false]], 'the same ZIP code first, the longest not in touch first; nobody who left, who said don’t call, or in Boulder, Montana'); eq(L.near(ppl, ppl[7]), [], 'no address: nobody');
const rule = L.sanitizeRules({ tw: ['Boulder, CO', 'Boulder, CO', 'nowhere', 7, 'x'.repeat(99)] }); eq(rule, { tw: ['Boulder, CO'] }, 'only towns'); eq(ppl.filter(p => L.fits(p, rule, '2027-01-05')).map(p => p.name), ['Me', 'Zip', 'Town', 'Old'], 'a list by town, in any spelling'); eq(L.describe({ tw: ['Boulder, CO', 'Denver, CO'], has: ['ma'] }), 'Have Medicare Advantage, living in Boulder or Denver');

// ---- the page ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`near: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), recs = S.movedTo('2027-01-01'), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-05T18:00:00Z'));
    const cfg = S.sampleConfig(); for (const x of Object.values(cfg.touch.c)) delete x.a;   // the sample's own addresses out: this test gives its own
    const now = () => buildSummary(recs, cfg, { today: '2027-01-05' }), D0 = now(), mods = { touch: T, lists: L, todos: O }, C = D0.touch.clients, ma = C.filter(c => c.lines.includes('Medicare Advantage')), A = ma[0], rest = C.filter(c => c !== A).slice(0, 5);
    const addr = (c, a) => { cfg.touch = cfg.profile.touch = T.applyAction(cfg.touch, { action: 'details', id: c.id, a }, '2027-01-05').state; };
    addr(A, '12 Oak St, Boulder, CO 80301'); addr(rest[0], '14 Oak St, Boulder, CO 80301'); addr(rest[1], '3 Pine St, Boulder, CO 80304'); addr(rest[2], '9 Elm St, Denver, CO 80202');
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    for (const k of Object.keys(mods)) await p.route('**/api/' + k, x => { const o = JSON.parse(x.request().postData()); let body; try { const z = mods[k].applyAction(cfg[k], o, '2027-01-05'); cfg[k] = cfg.profile[k] = z.state; body = { status: 'ok', id: z.id, n: z.n }; } catch (e) { body = { status: 'error', message: e.message }; } x.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const txt = s => p.locator(s).first().innerText(), click = s => p.click(s), rows = s => p.$$eval(s, l => l.map(e => e.innerText));

    // a client's page: who else is there
    await p.evaluate(c => openClient(c), A.client); eq(await txt('#cliReach [data-nr="open"]'), '2 clients nearby'); await click('#cliReach [data-nr="open"]');
    eq(await rows('#nrBg .nc-main b'), [rest[0].name, rest[1].name], w + 'the same ZIP code, then the same town'); eq(await rows('#nrBg h4'), ['ZIP code 80301', 'Elsewhere in Boulder, CO']); ok(/^14 Oak St · (last in touch|no contact)/.test((await rows('#nrBg .nc-main small'))[0]), w + 'the street, and when last in touch');
    await click('#nrBg [data-nr="letters"]'); ok(/2 of 2 have a mailing address/.test(await txt('.lt-n')), w + 'a letter to both'); await p.keyboard.press('Escape');
    await click('#cliReach [data-nr="open"]'); await click('#nrBg .nc-open'); eq(await p.evaluate(() => [_cliOpen, !!document.getElementById('nrBg')]), [rest[0].client, false], w + 'a tap opens them');

    // an appointment at their home: the address is there by itself, goes on the map, and says who else is near
    await p.evaluate(c => tdOpen({ client: c, meet: true }), A.client); await p.fill('#tdIn', 'Thursday 2pm'); await p.selectOption('#tdHow', 'home'); eq(await p.inputValue('#tdWhere'), '12 Oak St, Boulder, CO 80301', w + 'their address, filled in'); await click('#tdBg .td-save'); await p.waitForFunction(() => !document.getElementById('tdBg'));
    const it = cfg.todos.i.find(x => x.m === 'home' && x.c === A.id && x.w === '12 Oak St, Boulder, CO 80301'); ok(it, w + 'saved with it'); await p.evaluate(i => mtOpen(i), it.id); ok((await p.getAttribute('#mtBg .mt-facts a', 'href')).endsWith(encodeURIComponent('12 Oak St, Boulder, CO 80301')), w + 'the way there'); eq(await txt('#mtBg [data-nr="open"]'), '2 clients nearby');
    await click('#mtBg [data-nr="open"]'); await click('#nrBg [data-nr="list"]'); eq(await p.evaluate(() => [!!document.getElementById('mtBg'), $('#lsNameIn').value, LSE.r.tw]), [false, 'Boulder', ['Boulder, CO']]); ok(/^3 clients fit/.test(await txt('#lsCount')), w + 'all three of Boulder on the list'); await click('#lsForm .td-save'); await p.waitForFunction(() => document.querySelector('.ls-rule')); eq(await txt('.ls-one .ls-rule'), 'Living in Boulder');
    await p.evaluate(() => { _lsId = null; renderLists(); }); eq((await rows('[data-ls="bytown"]')).map(x => x.replace(/\s+/g, ' ')), ['Boulder, CO 3', 'Denver, CO 1'], w + 'the towns, the most first');
    // typed over, or cleared, it stays as typed
    await p.evaluate(c => tdOpen({ client: c, meet: true }), A.client); await p.fill('#tdIn', 'Friday 2pm'); await p.selectOption('#tdHow', 'home'); await p.fill('#tdWhere', ''); await p.fill('#tdIn', 'Friday 3pm'); eq(await p.evaluate(() => tdRead().where), '', w + 'cleared is cleared'); await p.evaluate(() => tdClose());

    // Search: a town, a ZIP code, a street
    const find = q => p.evaluate(s => clientSearch(DATA.clients.list, s, 9).map(x => x.c.client).sort(), q), want = l => l.map(c => c.client).sort();
    eq(await find('boulder'), want([A, rest[0], rest[1]])); eq(await find('80304'), want([rest[1]])); eq(await find('14 oak st'), want([rest[0]])); ok((await find(A.client.split(',')[0]))[0], w + 'names still first');

    // a new ZIP code
    const edit = async a => { await p.evaluate(c => openClient(c), A.client); await click('#cliReach .tc-know .tc-cli-add'); await p.fill('#tcAddr', a); await click('#tcFormCard [type="submit"]'); await p.waitForFunction(() => document.getElementById('tcFormCard').hidden).catch(async e => { console.error(await p.evaluate(() => JSON.stringify([document.getElementById('tcMsg')&&document.getElementById('tcMsg').textContent, _tcEdit, document.getElementById('tcAddr').value, document.activeElement.id, Object.entries(_turns).map(([k, q]) => [k, q.length]), document.querySelector('.view.active').id])).catch(x => x.message)); throw e; }); };
    // typing in the form right after it opens: the cursor stays where it was put (it went to the first field, and the address into the nickname)
    await p.evaluate(c => openClient(c), A.client); eq(await p.evaluate(async () => { document.querySelector('#cliReach .tc-know .tc-cli-add').click(); document.getElementById('tcAddr').focus(); await new Promise(r => setTimeout(r, 120)); return document.activeElement.id; }), 'tcAddr', w + 'the cursor is left alone');
    await p.evaluate(() => { document.activeElement.blur(); tcCloseForm(); }); eq(await p.evaluate(async c => { openClient(c); document.querySelector('#cliReach .tc-know .tc-cli-add').click(); await new Promise(r => setTimeout(r, 120)); return !!document.activeElement.closest('#tcFormCard'); }, A.client), true, w + 'and goes to the form when nobody types'); await p.evaluate(() => tcCloseForm());
    await edit('12 Oak Street, Boulder, CO 80301'); eq(await p.locator('#mvBg').count(), 0, w + 'the same ZIP code: nothing to ask'); await edit('5 River Rd, Boise, ID 83702'); await p.waitForSelector('#mvBg'); eq(await txt('#mvTitle'), `Did ${A.name} move?`); ok(/Boulder, CO 80301.*Boise, ID 83702/s.test(await txt('.mv-to')) && /can change until Mar\s31, 2027/.test(await txt('#mvBg .td-card')), w + 'two full months after the month they move: ' + await txt('#mvBg .td-card'));
    await click('#mvBg [data-nr="periods"]'); const ep = await txt('#view-periods'); ok(/Moved/.test(ep) && /Mar(ch)?\s31/.test(ep), w + 'the page agrees'); eq(await p.evaluate(() => [document.querySelector('[data-when="moved"]').value, document.getElementById('epState').value]), ['2027-01-05', 'ID'], w + 'today, in the new state');
    await edit('7 Hill St, Denver, CO 80202'); await p.waitForSelector('#mvBg'); await click('#mvBg [data-nr="todo"]'); ok(/after the move to Denver, tell the carrier/.test(await p.inputValue('#tdIn'))); await p.evaluate(() => tdClose()); await edit('8 Hill St, Golden, CO 80401'); await p.waitForSelector('#mvBg'); await click('#mvBg .mt-acts [data-nr="close"]'); eq(await p.locator('#mvBg').count(), 0, w + 'only a correction');
    eq(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, true); await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`near: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
