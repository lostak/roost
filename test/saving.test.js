'use strict';
// A button whose save is on the way shows it (the SAVING page block, the same in Roost and HiStak): from the press until
// the new numbers are in, also when the save is refused or lost; a press that only reads shows nothing; and while the
// pages at the top of the menu are being chosen, the ones that can't be chosen say so. In headless Chromium, on the real
// server with a slow line. Playwright is not a dependency: without it this prints "skipped". Run: node test/saving.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const { HOME, HISTAK, start, cookieFor } = require('./fixtures/realapp.js');
let n = 0;
const ok = (v, m) => { assert.ok(v, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const A = '// ================= SAVING =================', B = '// ================= SAVING end =================';
const block = root => { const f = ['app.js', 'index.html'].map(x => path.join(root, x)).find(x => fs.existsSync(x) && fs.readFileSync(x, 'utf8').includes(A)); if (!f) return null; const s = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); return s.slice(s.indexOf(A), s.indexOf(B)); };

(async () => {
  const mine = block(path.join(__dirname, '..')); ok(mine && mine.length > 500, 'the page has the block');
  const other = path.join(__dirname, '..', '..', HISTAK ? 'roost' : 'HiStak'); if (fs.existsSync(path.join(other, 'index.html')) && block(other)) eq(block(other), mine, 'the same block in the other app');
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`saving: ${n} checks passed, the browser part skipped (Playwright not installed)`); process.exit(0); }
  await start();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await ctx.addCookies(cookieFor());
    const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(() => { for (const a of ['roost', 'histak']) localStorage.setItem(a + '.tourSeen', '1'); });
    let slow = 0, answer = null; const log = [];
    await p.route('**/api/**', async r => { const q = r.request(), post = q.method() === 'POST'; if (slow) await new Promise(go => setTimeout(go, slow)); if (post) log.push(new URL(q.url()).pathname); if (post && answer) return answer === 'lost' ? r.abort() : r.fulfill({ status: 400, contentType: 'application/json', body: '{"status":"error","message":"No"}' }); return r.continue().catch(() => {}); });
    await p.goto(HOME + '#/agenda'); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.querySelector('#view-agenda.active')); await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
    // a button of our own, wired like the page's: save, then read the new numbers
    await p.evaluate(() => { const b = document.createElement('button'); b.id = 'tryIt'; b.textContent = 'Save'; b.style.cssText = 'position:fixed;left:40px;top:40px;z-index:99999';
      const post = () => fetch('/api/todos', { method: 'POST', steady: false, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', text: 'Order cards', date: isoToday() }) });
      window.how = 'save'; b.addEventListener('click', async () => { window.__done = false; try { if (how === 'read') await fetch('/api/data'); else { const r = await post(); if (r.ok) await (await fetch('/api/data')).json(); } } catch (e) { window.__lost = true; } window.__done = true; }); document.body.appendChild(b); });
    const state = () => p.evaluate(() => { const b = document.getElementById('tryIt'); return [b.classList.contains('saving'), b.getAttribute('aria-busy')]; }), done = () => p.waitForFunction(() => window.__done === true);
    slow = 500; await p.click('#tryIt'); eq(await state(), [true, 'true'], 'pressed: at once');
    await p.waitForTimeout(700); eq(await state(), [true, 'true'], 'the answer is in, the new numbers are not: still');
    await done(); await p.waitForTimeout(150); eq(await state(), [false, null], 'and gone when they are'); eq(log, ['/api/todos'], 'saved once');
    answer = 'no'; await p.click('#tryIt'); eq((await state())[0], true, 'one that is refused'); await done(); await p.waitForTimeout(150); eq(await state(), [false, null], 'lets go too');
    answer = 'lost'; await p.click('#tryIt'); eq((await state())[0], true, 'one that gets lost'); await done(); await p.waitForTimeout(150); eq([await state(), await p.evaluate(() => window.__lost)], [[false, null], true], 'lets go too, and the page hears of it');
    answer = null; await p.evaluate(() => { window.how = 'read'; }); await p.click('#tryIt'); eq(await state(), [false, null], 'only reading: nothing'); await done();
    // a save nobody pressed for
    await p.waitForTimeout(700); const quiet = p.evaluate(() => fetch('/api/todos', { method: 'POST', steady: false, headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(r => r.status)); await p.waitForTimeout(100);
    eq(await p.evaluate(() => document.querySelectorAll('.saving').length), 0, 'no press, no button'); await quiet; slow = 0;

    // choosing the menu's own pages: the ones that can't be chosen are off, for eyes and for a screen reader, and only meanwhile
    const off = () => p.evaluate(() => [...document.querySelectorAll('#nav a[data-view][aria-disabled="true"]')].map(a => a.dataset.view));
    eq(await off(), [], 'the menu as always'); await p.evaluate(() => document.querySelector('#nav [data-npa="edit"]').click());
    const got = await off(); ok(['welcome', 'overview', 'review', 'followups', 'agenda'].every(v => got.includes(v)) && got.every(v => v.startsWith('cat-') || got.indexOf(v) < 5), 'choosing: Home and the others that always stand there are off: ' + got.join());
    ok(await p.evaluate(() => [...document.querySelectorAll('#nav a:not([aria-disabled])')].every(a => Number(getComputedStyle(a).opacity) === 1)), 'everything else is as strong as before');
    await p.evaluate(() => document.querySelector('#nav [data-npa="edit"]').click()); eq(await off(), [], 'done: all as before');
    // "All" over the carriers and the products: pressed while nothing is picked, and it takes a pick back
    for (const [view, all, one] of [['carriers', '#carrierAll', '#carrierPick button'], ['products', '#prodAll', '#prodPick button']]) {
      const said = () => p.evaluate(([a, b]) => [document.querySelector(a).getAttribute('aria-pressed'), document.querySelectorAll(b + '[aria-pressed="true"]').length], [all, one]);
      await p.evaluate(v => gotoView(v), view); await p.waitForSelector(one); eq(await said(), ['true', 0], `${view}: nothing picked is All`);
      await p.click(one); eq(await said(), ['false', 1], `${view}: one picked`); await p.click(all); eq(await said(), ['true', 0], `${view}: All again`);
    }
    eq(errors, [], 'no errors on the page');
  } finally { await browser.close(); }
  console.log(`saving: all ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
