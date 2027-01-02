'use strict';
// The Back button of a phone (or the browser's arrow) with something open: it closes that, the way Esc does, and the page
// behind it stays where it was; with nothing open it turns the page (hotkeys.js, "Back closes what is open"). In the real
// app, for every sheet, box and menu. The same file in Roost and HiStak. Run: node test/back.test.js
const assert = require('assert');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log('back: no browser, nothing checked'); return; }
  const { HOME, HISTAK, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }); await ctx.addCookies(cookieFor());
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const wait = ms => p.waitForTimeout(ms), at = () => p.evaluate(() => [location.hash, document.querySelector('.view.active').id.slice(5)]);
    const open = () => p.evaluate(() => [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(d => d.getClientRects().length).length + (document.body.classList.contains('nav-open') ? 1 : 0)
      + ['#settingsOverlay', '#palettePop', '#phoneSyncPop', '#holderWrap'].filter(s => document.querySelector(s + '.open')).length);
    const back = async () => { await p.evaluate(() => history.back()); await wait(180); };
    await p.evaluate(() => gotoView('goals')); await p.evaluate(() => gotoView('clients')); await wait(60);
    const here = await at(); eq(here[1], 'clients'); const len = await p.evaluate(() => history.length);

    // every sheet, box and menu there is: opened, then Back
    const WAYS = [['a to-do', 'tdOpen({})'], ['Call mode', "cmOpen('followups')"], ['times to offer', 'mtOffer({ client: DATA.clients.list[0].client })'], ['My card', 'mcOpen()'], ['a cost', 'coOpen({})'], ['a call list', 'lsEdit({})'], ['a scope', 'soOpen({})'],
      ['the upload box', 'openUpload()'], ['Contact us', 'openContact()'], ['the menu', 'toggleNav()'], ...(HISTAK ? [['Settings', 'openSettings()']] : [])];
    for (const [what, js] of WAYS) {
      await p.evaluate(js); await wait(120); eq(await open(), 1, `${what} is open`);
      await back(); eq([await open(), await at()], [0, here], `Back closes ${what}, and the page stays`);
      // closed with its own Esc or button: the next Back turns the page, not nothing
      await p.evaluate(js); await wait(120); await p.keyboard.press('Escape'); await wait(200); eq([await open(), await at(), await p.evaluate(() => (history.state || {}).layer || 0)], [0, here, 0], `${what} closed by itself leaves nothing behind`);
    }
    ok(await p.evaluate(() => history.length) <= len + 1, 'and the history has not grown');
    // the page behind is where it was left, also when it moved while the sheet was open
    for (const close of ['back', 'esc']) { await p.evaluate(() => { document.querySelector('.view.active').style.minHeight = '3000px'; window.scrollTo(0, 100); tdOpen({}); }); await wait(120); await p.evaluate(() => window.scrollTo(0, 260));
      if (close === 'back') await back(); else { await p.keyboard.press('Escape'); await wait(250); } eq(await p.evaluate(() => [Math.round(scrollY), history.scrollRestoration, !!TD]), [260, 'auto', false], close); }
    await p.evaluate(() => { document.querySelector('.view.active').style.minHeight = ''; window.scrollTo(0, 0); });
    await back(); eq((await at())[1], 'goals', 'then Back turns the page'); await p.evaluate(() => gotoView('clients')); await wait(60);

    // the page is turned while the menu is open: Back goes to the page before, in one press
    await p.evaluate(() => toggleNav()); await wait(100); await p.evaluate(() => document.querySelector('#nav a[data-view="residuals"]').click()); await wait(150); eq([await open(), (await at())[1]], [0, 'residuals']);
    await back(); await wait(150); eq((await at())[1], 'clients', 'one press, not two');

    // a page turned at any moment around a sheet's closing: that page stays, and one Back leads to the one before
    for (let ms = 0; ms <= 90; ms += 6) { const got = await p.evaluate(async t => { gotoView('clients'); await new Promise(r => setTimeout(r, 30)); tdOpen({}); await new Promise(r => setTimeout(r, 30)); tdClose(); const t0 = performance.now(); while (performance.now() - t0 < t) await new Promise(r => setTimeout(r, 1)); gotoView('residuals'); await new Promise(r => setTimeout(r, 160)); return [location.hash, document.querySelector('.view.active').id]; }, ms);
      assert.deepStrictEqual(got, ['#/residuals', 'view-residuals'], `${ms} ms`); await back(); await wait(60); assert.deepStrictEqual(await at(), ['#/clients', 'clients'], `Back, ${ms} ms`); } n++;
    // a step inside a sheet: Back undoes the step, then closes the sheet
    await p.evaluate(() => { cmOpen('followups'); }); await wait(100); await p.evaluate(() => cmAsk('later')); await wait(60); ok(await p.evaluate(() => !!CM.ask), 'a question in Call mode');
    await back(); eq(await p.evaluate(() => [!!CM, CM && CM.ask]), [true, ''], 'the question goes, Call mode stays'); await p.touchscreen.tap(200, 5); await back(); eq([await open(), (await at())[1]], [0, 'clients'], 'then Call mode');
    // one over another: the receipt's picture over the cost
    await p.evaluate(() => { coOpen({}); }); await wait(100);
    await p.evaluate(() => { const d = document.createElement('div'); d.id = 'coPic'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.textContent = 'over'; d.className = 'co-pic'; document.body.appendChild(d); }); await wait(100); eq(await open(), 2);
    await back(); eq(await p.evaluate(() => [!!document.getElementById('coPic'), !!document.getElementById('coBg')]), [false, true], 'the picture first'); await back(); eq([await open(), (await at())[1]], [0, 'clients'], 'then the cost');
    // the Search palette keeps its own entry, and still does
    await p.evaluate(() => openCmdk()); await wait(100); await back(); eq([await p.evaluate(() => document.querySelector('#cmdkOv').classList.contains('open')), (await at())[1]], [false, 'clients'], 'Back closes Search');
    await back(); eq((await at())[1], 'goals', 'and then turns the page');
    // a page turned while the entry of a sheet that closed is being taken off, and the data refreshed at that moment (a save
    // asks for one): the page stays the one just turned to, also when it was turned back at once
    for (const again of [false, true]) {
      const got = await p.evaluate(async again => {
        gotoView('clients'); await new Promise(r => setTimeout(r, 100)); tdOpen({}); await new Promise(r => setTimeout(r, 100));
        const go = history.go, off = new Promise(r => { history.go = n => { go.call(history, n); history.go = go; r(); }; }); tdClose(); await off;
        gotoView('residuals'); applyRoute(); if (again) { gotoView('clients'); applyRoute(); }
        const now = document.querySelector('.view.active').id; await new Promise(r => setTimeout(r, 200)); applyRoute(); return [now, location.hash, document.querySelector('.view.active').id];
      }, again);
      eq(got, again ? ['view-clients', '#/clients', 'view-clients'] : ['view-residuals', '#/residuals', 'view-residuals'], again ? 'turned back at once' : 'the page just turned to');
    }
    // a client opened from any page: the button on their page names that page and leads back to it, and so does one Back
    const seen = [], from = await p.evaluate(() => [...document.querySelectorAll('.view')].map(v => v.id.slice(5)).filter(v => v !== 'client'));
    for (const v of from) {
      await p.evaluate(x => gotoView(x), v); await wait(60);
      if (['rates', 'check', 'overview', 'retention'].includes(v)) await p.waitForSelector('.view.active a[href^="#/client/"]');   // drawn a moment later
      const kinds = await p.evaluate(() => [...new Set([...document.querySelectorAll('.view.active a[href^="#/client/"]')].filter(a => a.getClientRects().length).map(a => a.className))]);
      for (const k of kinds) for (const how of ['button', 'back']) {
        await p.evaluate(x => gotoView(x), v); await wait(30);
        const got = await p.evaluate(c => { [...document.querySelectorAll('.view.active a[href^="#/client/"]')].find(a => a.className === c && a.getClientRects().length).click(); return [document.querySelector('.view.active').id, document.getElementById('cliBack').textContent, _cliBackView]; }, k);
        eq([got[0], got[2]], ['view-client', v], `${v}, ${k}: Back knows the page`); ok(got[1].length > 7 && (v === 'clients' || !/to clients$/.test(got[1])), `${v}, ${k}: ${got[1]}`);
        if (how === 'button') { await p.evaluate(() => { applyRoute(); document.getElementById('cliBack').click(); }); await wait(40); } else await back();   // drawn again in between: it still knows
        eq((await at())[1], v, `${v}, ${k}: ${how} leads back`);
      }
      if (kinds.length) seen.push(v);
    }
    ok(seen.length >= 10 && ['rates', 'check', 'overview', 'retention'].every(v => seen.includes(v)), `client names on ${seen}`);
    eq(errs, []);
    // the way to another page (signing out) isn't called off by a sheet that closed just before
    await p.route('**/elsewhere', async r => { await wait(400); await r.fulfill({ contentType: 'text/html', body: '<p>Elsewhere</p>' }); });
    await p.evaluate(() => { tdOpen({}); }); await wait(120); await p.evaluate(() => { tdClose(); location.href = '/elsewhere'; }); await p.waitForURL('**/elsewhere', { timeout: 60000 }); eq(await p.innerText('p'), 'Elsewhere');
  } finally { await browser.close(); }
  console.log(`back: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
