'use strict';
// What time it is where somebody lives, before they are called (theirtime.js and the block THEIR TIME in the page): the zone of a
// ZIP code or an area code, the hours a call may be made in, and the line in Call mode, on a client's page and in Ask. The clock
// is set here, so it holds at any hour. The same file in Roost and HiStak. Run: node test/theirtime.test.js
const assert = require('assert');
const TT = require('../theirtime.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ZIP codes, county by county where a state lies in two zones
for (const [z, k] of Object.entries({ '02108': 'E', '10001': 'E', '33139': 'E', '32301': 'E', '32501': 'C', '32401': 'C', '32456': 'E', '30301': 'E', '35203': 'C', '37402': 'E', '37902': 'E', '37203': 'C', '37388': 'C', '38501': 'C', '40202': 'E', '42101': 'C', '42001': 'C', '42701': 'E', '42728': 'C', '46204': 'E', '46402': 'C', '47708': 'C', '46601': 'E', '46534': 'C', '47586': 'C', '48226': 'E', '49801': 'C', '49855': 'E', '49938': 'C',
  '60601': 'C', '55401': 'C', '64106': 'C', '67202': 'C', '67735': 'M', '67701': 'C', '68102': 'C', '69101': 'C', '69361': 'M', '69153': 'M', '57104': 'C', '57701': 'M', '57501': 'C', '58102': 'C', '58501': 'C', '58601': 'M', '73102': 'C', '75201': 'C', '77002': 'C', '79901': 'M', '79830': 'C', '79761': 'C', '80202': 'M', '82001': 'M', '59101': 'M', '83702': 'M', '83814': 'P', '83501': 'P', '84101': 'M', '87102': 'M', '85001': 'Z', '86515': 'M', '86001': 'Z', '89101': 'P', '97201': 'P', '97914': 'M', '98101': 'P', '90001': 'P', '99501': 'A', '96813': 'H', '00901': 'R' })) eq(TT.byZip(z), k, z);
for (const z of ['', '123', '96913', '96799', '09012', '34001', '00100', 'abcde']) eq(TT.byZip(z), '', z);
// area codes: one that lies in two zones says both, toll-free and made-up ones say nothing
for (const [a, k] of Object.entries({ 212: 'E', 303: 'M', 720: 'M', 312: 'C', 214: 'C', 915: 'M', 405: 'C', 918: 'C', 480: 'Z', 602: 'Z', 415: 'P', 702: 'P', 503: 'P', 541: 'MP', 208: 'MP', 850: 'CE', 219: 'CE', 270: 'CE', 605: 'CM', 308: 'CM', 907: 'A', 808: 'H', 787: 'R' })) eq(TT.byPhone(a + '5550142'), k, a);
for (const p of ['8005550142', '5550142', '', '9995550142']) eq(TT.byPhone(p), '', p); eq([TT.byPhone('+1 (303) 555-0142'), TT.byPhone('tel:+13035550142')], ['M', 'M']);
// the address goes before the number, which a cell phone keeps when it moves; an address with no ZIP code leaves the number
eq(TT.zones({ addr: '12 Test St, Portland, OR 97201', phone: '3035550142' }), 'h:P'); eq(TT.zones({ addr: '12 Test St, Portland, OR 97201-1234' }), 'h:P'); eq(TT.zones({ addr: '12 Test St', phone: '3035550142' }), 'n:M'); eq([TT.zones({}), TT.zones(null), TT.zones({ phone: '8005550142' })], ['', '', '']);

// every minute of two days, winter and summer, against the zone's own clock: 8 AM to 9 PM may be called, from 8 PM with a word
for (const day of ['2027-01-04', '2027-07-05']) for (const z of Object.keys(TT.ZONE)) for (let m = 0; m < 1440; m += 7) {
  const t = new Date(Date.parse(day + 'T00:00:00Z') + m * 6e4), s = t.toLocaleTimeString('en-US', { timeZone: TT.ZONE[z], hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' '), h = +t.toLocaleTimeString('en-GB', { timeZone: TT.ZONE[z], hour: '2-digit' }).slice(0, 2), r = TT.look('h:' + z, t, 'UTC');
  if (r.times[0] !== s || r.ok !== (h >= 8 && h < 21) || (r.state === 'latish') !== (h === 20) || (r.state === 'early') !== (h >= 5 && h < 8)) assert.fail(`${z} ${t.toISOString()}: ${JSON.stringify(r)} (${s})`); n++;
}
const at = (k, t, here) => TT.look(k, new Date(t), here || 'America/Denver');
eq(at('h:P', '2027-01-04T15:30:00Z').line, '7:30 AM where they live: too early to call'); eq(at('h:P', '2027-01-04T16:00:00Z').ok, true, '8:00 on the dot'); eq(at('h:E', '2027-01-05T02:00:00Z').line, '9:00 PM where they live: too late to call'); ok(at('h:E', '2027-01-05T01:59:00Z').ok, '8:59 PM');
eq(at('h:E', '2027-01-05T01:10:00Z').line, '8:10 PM where they live: some states stop sales calls at 8'); eq(at('n:E', '2027-01-04T18:10:00Z').line, '1:10 PM where their number is from');
eq([at('h:M', '2027-01-04T18:10:00Z').state, at('h:Z', '2027-01-04T18:10:00Z').state, at('h:Z', '2027-07-05T18:10:00Z').state], ['same', 'same', 'off'], 'Arizona keeps its clock in summer'); eq(at('h:M', '2027-01-05T04:10:00Z').state, 'late', 'the same clock, and still too late');
// two zones: both times are said, and the one that says no decides
eq(at('n:CM', '2027-01-04T14:30:00Z').line, '7:30 or 8:30 AM where their number is from: too early to call'); eq(at('n:CM', '2027-01-05T03:10:00Z').line, '8:10 or 9:10 PM where their number is from: too late to call'); eq(at('n:CE', '2027-01-04T17:30:00Z').line, '11:30 AM or 12:30 PM where their number is from'); eq(at('n:CE', '2027-01-05T05:30:00Z').line, '11:30 PM or 12:30 AM where their number is from: too late to call');
eq([at('h:E', '2027-01-04T18:10:00Z').zone, at('n:CM', '2027-01-04T18:10:00Z').zone, at('n:CM', '2027-01-04T18:10:00Z').by], ['Eastern', 'Central or Mountain', 'phone number']); eq([TT.look('', new Date()), TT.look('h:', new Date()), TT.look('x:E', new Date()), TT.look('h:Q', new Date())], [null, null, null, null]);

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`theirtime: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js'); await start(); const browser = await chromium.launch();
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'America/Denver', isMobile: w < 600, hasTouch: w < 600 }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
    await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    // the clock the line goes by, set to an hour; the page's own timers go on
    const clock = t => p.evaluate(t => { const L = TheirTime.__look || (TheirTime.__look = TheirTime.look); TheirTime.look = (k, now, here) => L(k, new Date(t), here); ttTick(); }, t), line = s => p.evaluate(s => { const e = document.querySelector(s + ' .tt'); return !e ? null : e.hidden ? '' : e.innerText; }, s);
    // Call mode: the first client with a number, whose address is put in Oregon
    const who = await p.evaluate(() => { const c = cmList(CM_SRC.followups).calls[0].client; const r = tcData().clients.find(x => x.client === c); r.addr = '12 Test St, Portland, OR 97201'; _ttOf = null; return c; });
    await clock('2027-01-04T15:30:00Z'); await p.evaluate(() => cmOpen('followups')); eq(await line('.cm-card'), '7:30 AM where they live: too early to call'); eq(await p.evaluate(() => document.querySelector('.cm-card .tt').dataset.s), 'early');
    { const b = await p.evaluate(() => { const e = document.querySelector('.cm-card .tt').getBoundingClientRect(); return [e.left, e.right, e.height]; }); ok(b[0] >= 0 && b[1] <= w && b[2] > 12, String(b)); }
    await clock('2027-01-04T16:10:00Z'); eq(await line('.cm-card'), '8:10 AM where they live', 'the line goes on with the clock'); await clock('2027-01-05T05:10:00Z'); eq(await line('.cm-card'), '9:10 PM where they live: too late to call');
    ok(await p.evaluate(c => !document.querySelector('.cm-card .tt').outerHTML.includes(c.split(',')[0]), who), 'no name in the page for it'); await p.evaluate(() => cmClose());
    // the same on their page; with the address in Colorado there is nothing to say by day
    await p.evaluate(c => openClient(c), who); await p.waitForSelector('.tc-cli-reach .tt', { state: 'attached' }); eq(await line('.tc-cli-reach'), '9:10 PM where they live: too late to call');
    await p.evaluate(c => { tcData().clients.find(x => x.client === c).addr = '12 Test St, Denver, CO 80202'; _ttOf = null; document.querySelector('.tc-cli-reach .tt').outerHTML = ttHtml(c, tcReachOf(c).tel); }, who); await clock('2027-01-04T18:10:00Z'); eq(await line('.tc-cli-reach'), '', 'the same clock'); await clock('2027-01-05T04:30:00Z'); eq(await line('.tc-cli-reach'), '9:30 PM where they live: too late to call');
    // Ask: by name, and somebody on Do not call comes first
    const nm = await p.evaluate(c => Todos.plainName(c), who), ask = q => p.evaluate(q => { const r = askNow(q); return r && [r.kind, r.head, r.line]; }, q);
    await p.evaluate(c => { tcData().clients.find(x => x.client === c).addr = '12 Test St, Portland, OR 97201'; _ttOf = null; DATA.lists.people.forEach(x => { if (x.client === c) x.g = []; }); }, who); await clock('2027-01-04T15:30:00Z');
    eq(await ask(`can i call ${nm} now`), ['theirtime', 'Too early', 'It is 7:30 AM where they live']); eq(await ask(`what time is it for ${nm}`), ['theirtime', '7:30 AM', `${nm}, Pacific time, going by their address`]); await clock('2027-01-04T18:30:00Z'); eq((await ask(`is it too early to call ${nm}`))[1], 'You can call');
    await p.evaluate(c => { DATA.lists.people.find(x => x.client === c).g = ['Do not call']; }, who); eq(await ask(`can i call ${nm}`), ['theirtime', 'No', `${nm} is on Do not call`]);
    eq((await ask('can i call people on sunday'))[0], 'rule'); eq(errs, []); await ctx.close();
  }
  await browser.close(); console.log(`theirtime: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
