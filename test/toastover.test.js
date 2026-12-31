'use strict';
// The bar that says what was just done, with its Undo, is on top of whatever card is open (Dec 31 2026: on the phone "Start day changed"
// was behind the New clients card, so the button looked dead and Undo was out of reach). In the real app, on a phone and a computer.
const path = require('path'), assert = require('assert');
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('toastover: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start(); const browser = await chromium.launch();
  try {
    for (const [width, height] of [[360, 740], [768, 1024], [1280, 900]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(); await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(A.HOME); await p.waitForFunction(() => typeof fuToast === 'function' && !!document.getElementById('fuToast'));
      for (const cls of ['', 'td-bg', 'cm-bg', 'ys-bg', 'modal-overlay', 'cmdk-ov']) {
        const at = `${width} px, ${cls || 'no card'}`;
        await p.evaluate(c => { document.querySelectorAll('.zz').forEach(e => e.remove()); window._did = 0; if (c) { const b = document.createElement('div'); b.className = c + ' zz'; b.style.display = 'flex'; b.innerHTML = '<div class="td-card" style="height:90vh">card</div>'; document.body.appendChild(b); }
          fuToast('Start day changed.', () => { window._did++; }); }, cls);
        await p.waitForFunction(() => { const t = document.getElementById('fuToast'); return getComputedStyle(t).opacity === '1' && !t.getAnimations().length; });
        const s = await p.evaluate(() => { const t = document.getElementById('fuToast'), r = t.getBoundingClientRect(), b = t.querySelector('button').getBoundingClientRect(), on = (x, y) => t.contains(document.elementFromPoint(x, y));
          return { text: on(r.left + 24, r.top + r.height / 2), undo: on(b.left + b.width / 2, b.top + b.height / 2), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, low: r.top > innerHeight / 2 }; });
        ok(s.text && s.undo, `${at}: the words and Undo are on top: ${JSON.stringify(s)}`); ok(s.inside, `${at}: all of it on the screen`);
        ok(s.low === !/^(?:td|cm|ys)-bg$/.test(cls), `${at}: ${s.low ? 'below' : 'above'}`);
        await p.locator('#fuToast button').click(); ok(await p.evaluate(() => window._did) === 1, `${at}: one press undoes`);
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`toastover: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
