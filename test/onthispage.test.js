'use strict';
// "On this page": the parts of a long page at the right edge of a computer and behind a button on a phone, the same in Roost and HiStak.
// In the real app on the sample book, every page: the list is the cards that are really there, each press lands on its part, the mark
// follows the scroll, and nothing at the end of a page lies under the button. Run: node test/onthispage.test.js
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), DAY = '2027-01-20';
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('onthispage: skipped (no browser)'); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [], body = JSON.stringify(buildSummary(S.movedTo(DAY).filter(r => !r.pending), { ...S.sampleConfig(), today: DAY }, { today: DAY }));
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z'));
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const views = (await p.evaluate(() => [...document.querySelectorAll('.view')].map(v => v.id.slice(5)))).filter(v => v !== 'client'); let long = 0, short = 0;
    for (const v of views) {
      const r = await p.evaluate(async v => {
        gotoView(v); window.scrollTo(0, 0); await new Promise(r => setTimeout(r, v === 'welcome' ? 700 : 90)); pmLook(); const a = document.querySelector('.view.active'), b = document.getElementById('pmBtn'), frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        // what the eye sees: every card with a heading, top to bottom, that is not inside another card
        const see = [...a.querySelectorAll('.card')].filter(c => c.offsetHeight && !c.parentElement.closest('.card') && ([...c.querySelectorAll('h3')].some(h => h.offsetHeight) || (c.previousElementSibling && c.previousElementSibling.matches('.wel-sectlab') && c.previousElementSibling.offsetHeight))).length, out = { long: a.offsetHeight >= innerHeight * 2.2 && see >= 4, see, n: pmParts.length, shown: !b.hidden, t: pmParts.map(x => x.t), miss: [], wrong: [] };
        if (!out.shown) return out;
        for (let i = 0; i < pmParts.length; i++) { pmGo(i); await frame(); const c = pmParts[i].s.getBoundingClientRect(), end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2, bar = document.querySelector('.appbar').getBoundingClientRect().bottom;
          if (!(c.top >= bar - 1 && c.top <= bar + 40) && !end) out.miss.push([pmParts[i].t, Math.round(c.top)]); if (pmAt !== i) out.wrong.push([pmParts[i].t, pmAt]); if (document.activeElement !== pmParts[i].h) out.miss.push([pmParts[i].t, 'focus']); }
        window.scrollTo(0, 1e7); await frame(); const q = b.getBoundingClientRect(); out.under = []; for (const e of a.querySelectorAll('p,td,li,button,a,small,.hint')) { const z = e.getBoundingClientRect(); if (z.width && e.checkVisibility() && z.right > q.left && z.left < q.right && z.bottom > q.top + 1 && z.top < q.bottom) out.under.push(e.textContent.trim().slice(0, 40)); }
        out.wide = document.documentElement.scrollWidth <= innerWidth + 1; out.on = q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight; out.big = [q.width, q.height]; return out;
      }, v);
      eq(r.shown, r.n > 0, w + v); if (!r.shown) { short++; ok(!r.long, `${w}${v}: a long page with ${r.see} parts has its list`); continue; } long++;
      ok(r.n >= 4 && r.n <= r.see && new Set(r.t).size === r.n && r.t.every(t => t.length > 1 && t.length < 90), `${w}${v}: ${r.n} of ${r.see}: ${r.t}`); eq([r.miss, r.wrong], [[], []], w + v + ': each press lands on its part, and the mark says so'); ok(r.wide && r.on, w + v + ': it fits'); if (phone) eq(r.under, [], w + v + ': nothing at the end lies under the button');
    }
    ok(long >= 8 && short >= 5, `${w}${long} long pages, ${short} short ones`);
    // opening, reading, closing
    await p.evaluate(() => { gotoView('retention'); window.scrollTo(0, 0); }); await p.waitForFunction(() => !$('#pmBtn').hidden); const box = () => p.locator('#pmBox').isVisible(); eq(await box(), false);
    if (phone) await p.tap('#pmBtn'); else await p.hover('#pmBtn'); await p.waitForFunction(() => !$('#pmBox').hidden); eq(await p.getAttribute('#pmBtn', 'aria-expanded'), 'true'); const size = await p.evaluate(() => { const r = $('#pmBox').getBoundingClientRect(); return [r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, Math.min(...[...document.querySelectorAll('#pmList button')].map(b => b.offsetHeight))]; }); ok(size[0] && size[1] >= (phone ? 44 : 30), w + size);
    eq(await p.locator('#pmList button').count(), await p.evaluate(() => pmParts.length)); eq(await p.locator('.pm-ticks i').count(), await p.evaluate(() => pmParts.length)); const last = await p.locator('#pmList button').nth(3).innerText(); if (phone) await p.locator('#pmList button').nth(3).tap(); else await p.locator('#pmList button').nth(3).click();
    await p.waitForFunction(t => $('#pmBox').hidden && $('#pmBtn .pm-n').textContent === t, last); ok(/^On this page: /.test(await p.getAttribute('#pmBtn', 'aria-label'))); eq(await p.evaluate(() => document.activeElement.nodeName), 'H3');
    if (!phone) { // by keyboard, and it goes when the mouse does
      await p.mouse.move(400, 300); await p.focus('#pmBtn'); await p.keyboard.press('Enter'); eq(await p.evaluate(() => document.activeElement.textContent), last, 'opens on the part you are in'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('End'); eq(await p.evaluate(() => document.activeElement.textContent === pmParts[pmParts.length - 1].t), true); await p.keyboard.press('Escape'); eq([await box(), await p.evaluate(() => document.activeElement.id)], [false, 'pmBtn']);
      await p.hover('#pmBtn'); await p.waitForFunction(() => !$('#pmBox').hidden); await p.mouse.move(400, 300); await p.waitForFunction(() => $('#pmBox').hidden);
    } else { await p.tap('#pmBtn'); eq(await box(), true); await p.touchscreen.tap(200, 120); eq(await box(), false, 'a tap beside it closes it');
      // typing: it is gone, and a tap on a button that lies where it stands reaches that button
      await p.evaluate(() => { const d = document.createElement('div'); d.id = 'tryBox'; d.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:50'; const i = document.createElement('input'), b = document.createElement('button'); i.id = 'tryIn'; b.id = 'tryGo'; b.textContent = 'Save it now'; b.style.cssText = 'height:46px;width:120px'; b.addEventListener('click', () => { window.tried = 1; }); d.append(i, b); document.body.append(d); });
      await p.focus('#tryIn'); eq(await p.locator('#pmBtn').isVisible(), false, 'not while you type'); const g = await p.locator('#tryGo').boundingBox(); await p.mouse.move(g.x + 40, g.y + 20); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); eq(await p.evaluate(() => window.tried), 1, 'the tap on Save is not taken'); await p.evaluate(() => $('#tryBox').remove()); await p.clock.runFor(1000).catch(() => 0); await p.waitForFunction(() => !document.body.classList.contains('pm-type')); }
    // a part that comes or goes is on the list or off it, and a page left behind takes its list along
    const was = await p.evaluate(() => pmParts.length); await p.evaluate(() => { pmParts[1].c.hidden = true; pmParts[1].c.style.display = 'none'; }); await p.waitForFunction(k => pmParts.length === k - 1 && document.querySelectorAll('.pm-ticks i').length === k - 1, was);
    await p.evaluate(() => gotoView('soa')); await p.waitForFunction(() => $('#pmBtn').hidden === !pmFind().length); await p.emulateMedia({ media: 'print' }); await p.evaluate(() => gotoView('retention')); eq(await p.evaluate(() => getComputedStyle($('#pmBtn')).display), 'none', 'not on paper'); await p.emulateMedia({ media: 'screen' });
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`onthispage: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
