'use strict';
// A line that is cut short to keep its row the height of the rest can be read whole: a tap on a phone, the mouse on a
// computer ("full text on a tap"). A table's cells: phoneparity.js. In the real app on a made-up book: every page's cut lines are found, the words shown are
// all of them, the box is on the screen, and a tap that opens something still does just that.
// The same file in Roost and HiStak. Run: node test/cutlines.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('cutlines: skipped, no browser'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f)))), extra = {};
  for (const k of Object.keys(demo)) if (/^DEMO_/.test(k)) extra[k.slice(5).toLowerCase()] = demo[k];
  const data = Object.assign(JSON.parse((await A.request('GET', '/api/data')).body), require('../aggregate.js').buildSummary(demo.recs, { convention_level: 'Gold', ...extra }));
  const browser = await chromium.launch(), errors = [];
  const open = async o => {
    const ctx = await browser.newContext({ timezoneId: 'America/Denver', serviceWorkers: 'block', ...o }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => errors.push(e.message)); await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); return p;
  };
  // a line of ours at a known place on the open page, so the figures don't hang on the made-up book
  const put = (p, css, html) => p.evaluate(([css, html]) => { const d = document.getElementById('cutT') || document.createElement('div'); d.id = 'cutT'; d.style.cssText = 'position:fixed;left:20px;width:200px;z-index:9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' + css; d.innerHTML = html; const v = document.querySelector('.view.active'); v.prepend(d); return Promise.all(v.getAnimations().map(a => a.finished.catch(() => {}))).then(() => {}); }, [css, html]);   // once the page has slid in: until then the line hangs on it, not on the screen
  const pop = p => p.evaluate(() => { const b = document.getElementById('fullText'); if (!b) return null; const r = b.getBoundingClientRect(); return { words: b.textContent, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, whole: b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1, top: r.top, bottom: r.bottom, count: document.querySelectorAll('.fulltext').length }; });
  const LONG = 'Medicare Advantage, Part D, dental, vision and hearing with Humana since May 2019';
  try {
    // ---- a phone ----
    const p = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await p.evaluate(() => gotoView('touch'));
    await put(p, 'top:200px', `<span>${LONG}</span>`); await p.touchscreen.tap(60, 210); let b = await pop(p);
    eq([b.words, b.in, b.whole, b.count], [LONG, true, true, 1], 'a tap shows the whole line'); ok(b.top >= 200, 'under it');
    await p.touchscreen.tap(60, 210); eq(await pop(p), null, 'another tap puts it away');
    await put(p, 'top:800px', LONG); await p.touchscreen.tap(60, 810); b = await pop(p); ok(b.in && b.whole && b.bottom <= 800, 'at the bottom of the screen it opens above: ' + JSON.stringify(b));
    await p.keyboard.press('Escape'); eq(await pop(p), null, 'Esc closes it');
    await put(p, 'top:200px', '<i>Annuity</i> <i>Dental / Vision</i> <i>Part D (PDP)</i> <i>Medicare Advantage</i>'); await p.touchscreen.tap(40, 210); eq((await pop(p)).words, 'Annuity Dental / Vision Part D (PDP) Medicare Advantage', 'tags too');
    await p.evaluate(() => scrollBy(0, 80)); await p.waitForFunction(() => !document.getElementById('fullText')); n++;
    await put(p, 'top:200px;white-space:normal;height:40px;line-height:20px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2', LONG); await p.touchscreen.tap(60, 210); eq((await pop(p)).words, LONG, 'one cut after two lines too');
    await put(p, 'top:200px', 'Short'); await p.touchscreen.tap(40, 210); eq(await pop(p), null, 'a line that fits has nothing more to show, and what was open closes');
    await put(p, 'top:200px', '<b>&lt;img src=x onerror=alert(1)&gt; and a good deal more than fits here</b>'); await p.touchscreen.tap(60, 210); eq([(await pop(p)).words, await p.evaluate(() => document.querySelectorAll('.fulltext *').length)], ['<img src=x onerror=alert(1)> and a good deal more than fits here', 0], 'words, never markup');
    await put(p, 'top:200px', `<button id="cutB" style="width:400px">${LONG}</button>`); await p.evaluate(() => { window.cutHit = 0; document.getElementById('cutB').addEventListener('click', () => { window.cutHit++; }); }); await p.touchscreen.tap(60, 212); eq([await pop(p), await p.evaluate(() => window.cutHit)], [null, 1], 'a tap that does something does only that');
    await p.evaluate(() => { document.getElementById('cutT').remove(); });
    // a client's row opens the client
    await p.evaluate(() => { gotoView('clients'); document.querySelector('#cliTable tbody tr.rowlink td.cl-lines').scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(150); await p.locator('#cliTable tbody tr.rowlink td.cl-lines').first().tap(); await p.waitForFunction(() => document.querySelector('.view.active').id === 'view-client'); eq(await pop(p), null);
    // every page: each line that ends in "…" is found from the words in it, with more to read than shows
    const found = await p.evaluate(() => {
      const out = { lines: 0, pages: 0, missed: [] };
      for (const v of document.querySelectorAll('.view')) {
        gotoView(v.id.slice(5)); let here = 0;
        for (const el of v.querySelectorAll('*')) {
          const s = getComputedStyle(el); if (!el.clientWidth || el.closest('.sr-only,button,select,option,svg') || el.children.length && ![...el.childNodes].some(x => x.nodeType === 3 && x.data.trim())) continue;
          const cut = s.display !== 'inline' && s.overflowX === 'hidden' && (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1 || s.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 2); if (!cut) continue;
          here++; const line = cutLine(el); if (!line || !cutTextIn(line).toLowerCase().includes(el.innerText.trim().split('\n')[0].slice(0, 12).toLowerCase())) out.missed.push(v.id + ' ' + el.className + ' ' + el.textContent.slice(0, 40));
        }
        out.lines += here; if (here) out.pages++;
      }
      return out;
    });
    eq(found.missed, []); ok(found.lines > 40 && found.pages > 8, `${found.lines} cut lines on ${found.pages} pages`); await p.context().close();

    // ---- a computer ----
    const d = await open({ viewport: { width: 1280, height: 900 } }); await d.evaluate(() => gotoView('touch')); const title = () => d.evaluate(() => document.getElementById('cutT').getAttribute('title'));
    await put(d, 'top:300px', LONG); await d.mouse.move(60, 310); eq([await title(), await pop(d)], [LONG, null], 'the mouse resting on it');
    await d.mouse.click(60, 310); eq(await pop(d), null, 'a click opens nothing');
    await d.mouse.move(600, 700); await d.evaluate(() => document.getElementById('cutT').removeAttribute('title')); await put(d, 'top:300px;white-space:normal;height:40px;line-height:20px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2', LONG); await d.mouse.move(60, 310); eq(await title(), LONG, 'one cut after two lines too');
    await d.context().close();
    eq(errors, []);
  } finally { await browser.close(); }
  console.log(`cutlines: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
