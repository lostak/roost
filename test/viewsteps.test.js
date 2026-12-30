'use strict';
// A page opened from a link, a refresh or the phone's widget is drawn by its own steps only; the other views fill in
// behind it (VIEW_STEPS, viewReady). That is only right while no view needs something another view's steps leave
// behind. So each view is opened alone here, in a page of its own with the rest never drawn, and must read exactly as
// it does with everything drawn: the words, the boxes and what every chart is made of.
// The same file in Roost and HiStak. Without Playwright it prints "skipped" (SWEEP_REQUIRED=1 makes that a failure).
// Run: node test/viewsteps.test.js
const assert = require('assert');
const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
(async () => {
  const required = process.env.SWEEP_REQUIRED === '1'; let browser;
  try { browser = await require('playwright').chromium.launch(); } catch (e) { if (required) throw e; console.log('viewsteps: skipped (no browser)'); process.exit(0); }
  await start(); let n = 0;
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' }), cookies = cookieFor(); if (cookies.length) await ctx.addCookies(cookies);
  // The filling in behind is held back, so what a view has is what its own steps drew.
  await ctx.addInitScript(() => { localStorage.setItem('histak.tourSeen', '1'); localStorage.setItem('roost.tourSeen', '1'); document.addEventListener('DOMContentLoaded', () => { window.drainViews = () => {}; }); });
  const open = async hash => { const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await p.goto(HOME + hash); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.querySelector('.view.active') && _viewQ.length && getComputedStyle(document.getElementById('content')).display !== 'none', null, { timeout: 60000 }); return { p, errors }; };
  // What the page itself does to a view once it is on the screen (tables fitted to their card by a ResizeObserver) comes with
  // its next frames, on a busy PC long after any fixed time (Dec 29 2026): read once the words stand still for 5 frames.
  const settled = v => { const frame = () => new Promise(r => { const t = setTimeout(r, 1000); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); }), e = document.getElementById('view-' + v), end = Date.now() + 30000;
    return (async () => { for (let was = null, same = 0; same < 5 && Date.now() < end;) { await frame(); const now = e.innerHTML; same = now === was ? same + 1 : 0; was = now; } })(); };
  const read = v => {
    const e = document.getElementById('view-' + v), c = e.cloneNode(true); c.querySelectorAll('canvas,.chart-dl').forEach(x => x.remove()); c.querySelectorAll('[style]').forEach(x => x.removeAttribute('style'));
    const plain = x => JSON.stringify(x, (k, y) => typeof y === 'function' || (typeof CanvasGradient !== 'undefined' && y instanceof CanvasGradient) ? '-' : y);
    return { html: c.innerHTML.replace(/\s+/g, ' '), boxes: [...e.querySelectorAll('input,select,textarea')].map(i => `${i.id || i.name}=${i.type === 'checkbox' ? i.checked : i.value}`),
      charts: [...e.querySelectorAll('canvas')].map(cv => { const h = Chart.getChart(cv); return cv.id + ':' + (h ? plain([h.config.type, h.data.labels, h.data.datasets.map(d => [d.label, d.data])]) : 'none'); }) };
  };
  const all = await open(''); const views = await all.p.evaluate(() => { while (_viewQ.length) viewStep(_viewQ.shift()); return [...new Set(VIEW_STEPS.map(s => s[0]))].filter(v => v !== '*'); });
  assert.ok(views.length > 40, views.length + ' views'); n++;
  const want = {}; for (const v of views) { await all.p.evaluate(x => gotoView(x), v); await all.p.evaluate(settled, v); want[v] = await all.p.evaluate(read, v); }
  const queue = views.slice(), wrong = [];
  await Promise.all([1, 2, 3, 4].map(async () => { for (let v; (v = queue.shift());) {
    const { p, errors } = await open('#/' + v); await p.evaluate(settled, v);
    const got = await p.evaluate(read, v), left = await p.evaluate(x => [document.querySelector('.view.active').id, _viewQ.some(s => s[0] === x), _viewQ.length > 30], v);
    if (JSON.stringify(left) !== JSON.stringify(['view-' + v, false, true])) wrong.push(`${v}: opened as ${left}`);
    if (errors.length) wrong.push(`${v}: ${errors[0]}`);
    for (const k of ['html', 'boxes', 'charts']) { const a = JSON.stringify(got[k]), b = JSON.stringify(want[v][k]); if (a !== b) { let i = 0; while (a[i] === b[i]) i++; wrong.push(`${v} ${k}: alone "${a.slice(Math.max(0, i - 60), i + 80)}" with all "${b.slice(Math.max(0, i - 60), i + 80)}"`); } n++; }
    await p.close();
  } }));
  assert.deepStrictEqual(wrong, [], 'every view opened alone reads as it does with everything drawn');
  // left alone, the rest fills in by itself, and a new time range redraws what is on screen first
  const c2 = await browser.newContext(); if (cookies.length) await c2.addCookies(cookies); const p = await c2.newPage(); await p.goto(HOME + '#/agenda');
  await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && _viewQ.length === 0 && document.querySelector('#polTable tbody tr'), null, { timeout: 60000 }); n++;
  assert.deepStrictEqual(await p.evaluate(() => { gotoView('policies'); render(); return [_viewQ.some(s => s[0] === 'policies'), _viewQ.length > 30]; }), [false, true], 'the page on screen first'); n++;
  await p.waitForFunction(() => _viewQ.length === 0, null, { timeout: 60000 });
  console.log(`viewsteps: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
