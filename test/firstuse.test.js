'use strict';
// The first time an agent opens the app, before any statement is in: one page that says what to do, no tour of pages that
// aren't there yet, no button for a menu that is hidden, no errors, and words that fit the device. The tour comes by itself
// once, after the first statements are in and the Upload box is closed. The same file in Roost and HiStak.
// Run: node test/firstuse.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('firstuse: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const { buildSummary } = require('../aggregate.js'), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
  const now = JSON.parse((await A.request('GET', '/api/data')).body), book = Object.assign({}, now, buildSummary(demo.recs, {})), none = Object.assign({}, now, buildSummary([], {}));
  eq(none.statement_count, 0, 'a new book is empty'); ok(book.statement_count > 50, 'the demo book is not');
  const browser = await chromium.launch();
  try {
    for (const [at, o] of [['a laptop', { viewport: { width: 1280, height: 850 } }], ['a phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
      const ctx = await browser.newContext(Object.assign({ reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }, o)); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(), errors = []; let data = none; p.setDefaultTimeout(30000); p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
      const touring = () => p.evaluate(() => document.getElementById('tourModal').classList.contains('open')), shown = q => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.checkVisibility(); }, q);
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA); await p.waitForTimeout(900);
      ok(await shown('#firstRun'), `${at}: the welcome page is there`); ok(!await touring(), `${at}: no tour of pages that aren't there yet`);
      ok(!await shown('#nav') && !await shown('#navToggle'), `${at}: no menu yet, and no button for one`); ok(!await shown('.view.active'), `${at}: no empty dashboard under it`);
      const box = await p.evaluate(() => { const b = document.querySelector('#firstRun .btn'), r = b.getBoundingClientRect(); return { said: b.textContent, bottom: r.bottom, wide: document.documentElement.scrollWidth - innerWidth, all: document.getElementById('firstRun').innerText }; });
      ok(/first statement/i.test(box.said) && box.bottom < 800, `${at}: the button that starts it all is on the first screen`); ok(box.wide <= 0, `${at}: nothing runs off the side`);
      eq(/\b(or drag|or drop|click)\b/i.test(box.all), at === 'a laptop', `${at}: words that fit the device`); ok(!/undefined|NaN|null/.test(box.all), `${at}: whole sentences`);
      await p.click('#firstRun .btn'); ok(await shown('#uploadModal'), `${at}: it opens the Upload box`);
      // the statements arrive while the box is open; the tour waits for it to close
      data = book; await p.evaluate(() => loadData()); await p.waitForFunction(() => DATA.statement_count > 50); await p.waitForTimeout(800); ok(!await touring(), `${at}: the tour doesn't cover what the upload says`);
      ok(!await shown('#firstRun') && await shown('.view.active'), `${at}: the dashboard has taken the welcome page's place`);
      await p.evaluate(() => closeUpload()); await p.waitForTimeout(900); ok(await touring(), `${at}: then it opens by itself`);
      await p.evaluate(() => endTour()); await p.evaluate(() => loadData()); await p.waitForTimeout(900); ok(!await touring(), `${at}: once`);
      await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.waitForTimeout(900); ok(!await touring(), `${at}: and never again`);
      eq(errors, [], `${at}: no errors`); await ctx.close();
    }
    console.log(`firstuse: ${n} checks passed`);
  } finally { await browser.close(); }
  process.exit(0);
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
