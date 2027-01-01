'use strict';
// A page opens as fast as the small changes on it: a button added, a note cut to three lines. A style rule on body:has(...)
// makes the browser work out every style of the whole app again at each of them (5 ms on a laptop, 30 on a phone, for a
// page that makes a hundred). So no such rule, and a small change stays small; what those rules did is done by
// body[data-page]. The same file in Roost and HiStak. Run: node test/smallchange.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const css = fs.readFileSync(['app.css', 'index.html'].map(f => path.join(ROOT, f)).find(f => fs.existsSync(f)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const wide = s => [...s.matchAll(/(?:^|[\s,}>])((?:html|body|:root)[^\s,{>+~]*?:has\([^{]*)\{/gm)].map(m => m[1].trim()).filter(x => !/^html:has\(body\.print-[a-z]+\)/.test(x));
eq(wide('a{}\nbody:has(.x) .y{top:0} body.z:not(:has(.q)) p{} .row:has(.x){} html:has(body.print-month),body.print-month{}').length, 2, 'the check sees such a rule'); eq(wide(css), [], 'no rule that looks through the whole page for something');
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`smallchange: ${n} checks passed (no browser: the page part skipped)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start(); const S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = '2027-01-01';
  const b = await chromium.launch(), errs = [];
  for (const width of [390, 1280]) {
    const phone = width < 600, at = width + 'px: ', ctx = await b.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z')); let body = JSON.stringify(buildSummary(S.movedTo(DAY), S.sampleConfig()));
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body })); const open = async () => { await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA); await p.waitForTimeout(900); }; await open();

    // the smallest of five tries: another program on the machine makes one slow, not all of them
    const ms = await p.evaluate(async () => { const out = {}; for (const v of ['value', 'retention']) { gotoView(v); await new Promise(r => setTimeout(r, 300)); const el = document.querySelector(`#view-${v} p.hint`);
      let best = 1e9; for (let t = 0; t < 5; t++) { const t0 = performance.now(); for (let i = 0; i < 40; i++) { const b = document.createElement('button'); el.append(b); el.style.paddingRight = i % 2 + 'px'; void el.offsetHeight; b.remove(); } el.style.paddingRight = ''; best = Math.min(best, (performance.now() - t0) / 40); } out[v] = best; } return out; });
    if (process.env.SAY) console.log(ms); for (const v in ms) ok(ms[v] < 2, `${at}${v}: a button more takes ${ms[v].toFixed(2)} ms`);

    // the time range stands on the pages whose graphs follow it, and nowhere else
    const bar = () => p.evaluate(async () => { const on = []; for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))) { if (v === 'client') continue; gotoView(v); if (document.body.dataset.page !== v) on.push('not told: ' + v); if (document.getElementById('rangeBar').getClientRects().length) on.push(v); } return on; });
    const GRAPHS = ['overview', 'newbusiness', 'residuals', 'compare', 'carriers', 'downline', 'products', 'chargebacks']; eq(await bar(), GRAPHS, at + 'no bonuses in the sample, so none there');
    await p.evaluate(() => openClient(DATA.clients.list[0].client)); eq(await p.evaluate(() => [document.body.dataset.page, document.getElementById('rangeBar').getClientRects().length]), ['client', 0], at + 'not on a client');

    // a message goes to the top while a card is open, and back down
    const where = () => p.evaluate(() => { const t = document.getElementById('fuToast'); t.classList.add('show'); const r = t.getBoundingClientRect(); return r.top < innerHeight / 2 ? 'top' : 'bottom'; }); eq(await where(), 'bottom', at + 'a message');
    await p.evaluate(() => { const d = document.createElement('div'); d.className = 'td-bg'; d.id = 'tryBg'; document.body.append(d); }); eq(await where(), 'top', at + 'over an open card'); await p.evaluate(() => document.getElementById('tryBg').remove()); eq(await where(), 'bottom', at + 'the card closed');
    const low = await p.evaluate(() => document.getElementById('fuToast').getBoundingClientRect().bottom); await p.evaluate(() => { const d = document.createElement('div'); d.id = 'steadyBar'; document.body.append(d); }); ok(await p.evaluate(() => document.getElementById('fuToast').getBoundingClientRect().bottom) < low - 30, at + 'above the line about a save on its way');

    // a long list: cut before it is drawn, whole at a tap, every row foldable then
    await p.evaluate(() => gotoView('retention')); const few = await p.evaluate(() => { const t = document.getElementById('annTable'), shown = () => [...t.tBodies[0].rows].filter(r => r.getClientRects().length).length; return [t.classList.contains('few'), shown(), t.tBodies[0].rows.length]; });
    eq(few.slice(0, 2), [true, phone ? 6 : 10], at + 'its first rows at once'); await p.waitForTimeout(150); await p.click('#annTable + .few-more'); await p.waitForTimeout(250);
    eq(await p.evaluate(() => { const r = [...document.getElementById('annTable').tBodies[0].rows]; return [r.filter(x => x.getClientRects().length).length, r.filter(x => x.querySelector('.tr-x') && !x.querySelector('.card-more')).length]; }), [few[2], phone ? 0 : await p.evaluate(() => [...document.querySelectorAll('#annTable tbody tr')].filter(x => x.querySelector('.tr-x')).length)], at + 'all of them');
    await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`smallchange: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
