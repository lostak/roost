'use strict';
// A tablet, and a phone held sideways. The menu is a strip of icons there, too narrow for names: every icon is in the middle
// of a 44 px place to tap, and the menu button opens the same list with the names, as on a phone. The top bar keeps to one
// line, and Call mode puts who it is beside how it went, so no button is below the edge of a low screen.
// The same file in Roost and HiStak. Run: node test/sideways.test.js
const assert = require('assert'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('sideways: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const data = Object.assign({}, JSON.parse((await A.request('GET', '/api/data')).body), require('../samplebook.js').sample()), browser = await chromium.launch(); delete data.sample;
  const open = async (width, height) => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.waitForTimeout(300);
    return p;
  };
  const strip = p => p.evaluate(() => ({
    bar: document.querySelector('.appbar').offsetHeight, toggle: document.querySelector('#navToggle').offsetWidth, names: [...document.querySelectorAll('#nav a .lbl')].filter(e => e.offsetWidth).length,
    off: [...document.querySelectorAll('#nav a[data-view]')].filter(a => a.offsetWidth).filter(a => { const r = a.getBoundingClientRect(), i = a.querySelector('.ic').getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - i.left - i.width / 2) > 1 || r.width < 44 || r.height < 43.5; }).map(a => a.dataset.view),
    main: Math.round(document.querySelector('.main').getBoundingClientRect().left) }));
  try {
    for (const [w, h] of [[660, 900], [768, 1024], [844, 390], [900, 700]]) {
      const at = `${w} by ${h}`, p = await open(w, h), a = await strip(p);
      eq(a.off, [], `${at}: every icon is in the middle of a place big enough to tap`); eq(a.names, 0, `${at}: the strip has no room for names`); ok(a.toggle >= 38, `${at}: there is a menu button`);
      if (w > 660) ok(a.bar < 70, `${at}: the top bar is one line (${a.bar} px)`);
      await p.tap('#navToggle'); await p.waitForTimeout(350);
      const b = await p.evaluate(() => { const nav = document.querySelector('#nav').getBoundingClientRect(), q = [...document.querySelectorAll('#nav a[data-view]')].filter(e => e.offsetWidth);
        return { top: nav.top, left: nav.left, wide: nav.width, high: nav.height === innerHeight, links: q.length, unnamed: q.filter(e => { const l = e.querySelector('.lbl'); return !l || !l.offsetWidth || l.scrollWidth > l.clientWidth + 1 && getComputedStyle(l).display !== 'inline'; }).length, groups: [...document.querySelectorAll('.navgroup-header')].filter(e => e.offsetWidth).length,
          front: document.elementFromPoint(100, 40).closest('#nav') !== null, main: Math.round(document.querySelector('.main').getBoundingClientRect().left), side: document.documentElement.scrollWidth - innerWidth }; });
      eq([b.top, b.left, b.high, b.unnamed, b.front, b.side], [0, 0, true, 0, true, 0], `${at}: the menu stands over the page, each page with its name`); ok(b.wide > 240 && b.links >= 5 && b.groups > 3, `${at}: with its sections (${JSON.stringify(b)})`); eq(b.main, a.main, `${at}: the page behind it stays where it was`);
      await p.tap('#nav a[data-view="followups"]'); await p.waitForTimeout(250);
      eq(await p.evaluate(() => [document.querySelector('.view.active').id, document.body.classList.contains('nav-open')]), ['view-followups', false], `${at}: a tap goes there and closes it`);
      await p.tap('#navToggle'); await p.waitForTimeout(350); await p.touchscreen.tap(w - 40, h - 40); await p.waitForTimeout(250);
      eq(await p.evaluate(() => document.body.classList.contains('nav-open')), false, `${at}: so does a tap beside it`); eq((await strip(p)).off, [], `${at}: and the strip is as it was`);
      const seen = await p.evaluate(async () => { const out = [], wait = () => new Promise(r => setTimeout(r, 40)); for (const v of ['clients', 'scorecard', 'overview', 'rates', 'touch']) { gotoView(v); await wait(); const r = document.querySelector('#nav a.active').getBoundingClientRect(), q = document.querySelector('#nav').getBoundingClientRect(); if (!r.height || r.top < q.top - 1 || r.bottom > q.bottom + 1) out.push(v); } return out; });
      eq(seen, [], `${at}: the page you are on is marked where the strip shows it`);
      await p.context().close();
    }
    // Call mode on phones held sideways: everything to tap at once, each part in its own half
    for (const [w, h] of [[844, 390], [740, 360], [932, 430]]) {
      const at = `Call mode, ${w} by ${h}`, p = await open(w, h);
      const r = await p.evaluate(async () => { cmOpen('followups'); const out = { below: [], over: [], cards: 0 }, wait = () => new Promise(r => setTimeout(r, 60));
        for (let i = 0; i < 12 && CM.i < CM.calls.length; i++) { await wait(); out.cards++; const box = document.querySelector('.cm').getBoundingClientRect(), L = document.querySelector('.cm-card').getBoundingClientRect();
          for (const b of document.querySelectorAll('.cm button,.cm a,.cm input')) if (b.offsetWidth) { const q = b.getBoundingClientRect(); if (q.bottom > innerHeight || q.bottom > box.bottom || q.right > box.right) out.below.push(`${CM.i}: ${b.textContent.trim() || b.id} ends at ${Math.round(q.bottom)}`);
            if (!b.closest('.cm-card,.cm-top') && q.left < L.right) out.over.push(b.textContent.trim()); }
          await cmOut('skip'); }
        return out; });
      ok(r.cards > 5, `${at}: ${r.cards} people were looked at`); eq(r.over, [], `${at}: how it went stands beside who it is`); if (h >= 390) eq(r.below, [], `${at}: every button shows at once`);
      const end = await p.evaluate(async () => { while (CM.i < CM.calls.length) CM.i++; cmRender(); await new Promise(r => setTimeout(r, 60)); const c = document.querySelector('.cm-end').getBoundingClientRect(), b = document.querySelector('.cm').getBoundingClientRect(); return { part: c.width / b.width, bottom: b.bottom <= innerHeight }; });
      ok(end.part > .9 && end.bottom, `${at}: the end of the list uses the whole box (${JSON.stringify(end)})`);
      await p.context().close();
    }
  } finally { await browser.close(); }
  console.log(`sideways: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
