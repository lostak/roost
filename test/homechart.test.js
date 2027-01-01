'use strict';
// Home's residual chart (the HOME CHART block): 24 months of residual on the top card, the same in Roost and HiStak.
// Made-up months first, with the numbers worked out by hand; then the real app on a made-up book and on the sample
// numbers, a computer and a phone: every bar against the month's own statements, the reading, and where it leads.
// The same file in Roost and HiStak. Run: node test/homechart.test.js
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).map(t => (t.match(/\/\/ =+ HOME CHART =+[\s\S]*?\/\/ =+ HOME CHART end =+/) || [])[0]).find(Boolean);
ok(src, 'the block is on the page');
const M = vm.runInNewContext(`${src.slice(0, src.indexOf('let _hcAt'))};({hcMonths,hcYear,hcYearSaid})`, { fmt0: v => '$' + Math.round(v) });
const plain = o => JSON.parse(JSON.stringify(o)), mon = (key, residual, partial) => ({ key, partial: !!partial, totals: { residual } });
const span = (from, count, v) => Array.from({ length: count }, (_, i) => { const x = from[0] * 12 + from[1] - 1 + i; return mon(`${Math.floor(x / 12)}-${String(x % 12 + 1).padStart(2, '0')}`, v(i)); });

// ---------- the months ----------
eq(plain(M.hcMonths([])), [], 'no statements, no bars');
eq(plain(M.hcMonths(undefined)), [], 'nor before the numbers are in');
const long = M.hcMonths(span([2024, 1], 36, i => 100 + i));
eq([long.length, long[0].key, long[0].v, long[23].key, long[23].v], [24, '2025-01', 112, '2026-12', 135], 'the newest 24 months, oldest first');
const gap = M.hcMonths([mon('2026-09', 40), mon('2026-12', 70, true), mon('2026-10', 50)]);
eq(plain(gap.map(b => [b.key, b.v, b.partial])), [['2026-09', 40, false], ['2026-10', 50, false], ['2026-11', null, false], ['2026-12', 70, true]], 'a month without a statement keeps its place, in order, and isn\'t a zero');
eq(M.hcMonths([mon('2026-08', 0), mon('2026-09', 0), mon('2026-10', 30), mon('2026-11', 0)]).map(b => b.key).join(), '2026-10,2026-11', 'it starts where the residual does; a later month of none stays');
eq(plain(M.hcMonths([mon('2026-08', 0), mon('2026-09', -12)])), [], 'never any residual, no chart');
// ---------- the newest three months against a year earlier ----------
const two = span([2025, 10], 15, i => [100, 200, 300, 0, 0, 0, 0, 0, 0, 0, 0, 0, 150, 250, 350][i]);   // Oct-Dec 2025: 600, Oct-Dec 2026: 750
eq(plain(M.hcYear(two)), { now: 750, then: 600, change: 0.25 }, 'three months against the same three');
eq(M.hcYearSaid(M.hcYear(two)), 'The last 3 months paid <b>$750</b>, <b>up 25%</b> from a year earlier.', 'said as a percent');
eq(plain(M.hcYear([...two, mon('2027-01', 9999, true)])), { now: 750, then: 600, change: 0.25 }, 'a month still under way doesn\'t count');
eq(M.hcYear(two.filter(m => m.key !== '2025-11')), null, 'nothing is said when a month of last year is missing');
eq(M.hcYear(two.slice(-3)), null, 'nor without last year');
eq(M.hcYear(two.slice(-2)), null, 'nor with two months');
const said = (now, then) => M.hcYearSaid({ now, then, change: now / then - 1 }).replace(/<\/?b>/g, '');
eq([said(450, 600), said(600, 600), said(1200, 600), said(1500, 600)].map(s => s.split(', ')[1]), ['down 25% from a year earlier.', 'the same as a year earlier.', '2 times what those months paid a year earlier.', '2.5 times what those months paid a year earlier.'], 'down, the same and times');
eq(M.hcYearSaid(null), '', 'and nothing at all without both');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`homechart: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const browser = await chromium.launch(); try {
    for (const [what, view, sample] of [['a computer', { width: 1360, height: 900 }, 1], ['a phone', { width: 360, height: 740 }, 1], ['a phone, its own book', { width: 412, height: 915 }, 0]]) {
      const phone = view.width < 600, c = await browser.newContext({ viewport: view, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block' });
      await c.addCookies(A.cookieFor());
      await c.addInitScript(s => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ }
        if (s) { const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; } }, sample);
      const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count && !document.querySelector('#welCh').hidden, null, { timeout: 60000 });
      await p.evaluate(() => Promise.all(document.querySelector('#welCh').getAnimations({ subtree: true }).map(a => a.finished)));
      // every bar against the month's statements, added up here
      const g = await p.evaluate(() => { const svg = document.querySelector('.hc-svg').getBoundingClientRect(), by = {};
        for (const m of DATA.ledger.months) by[m.key] = m.statements.reduce((s, x) => s + (x.counted ? x.residual : 0), 0);
        return { by, h: svg.height, bars: [...document.querySelectorAll('.hc-bar')].map(r => { const b = r.getBoundingClientRect(); return { h: svg.bottom - b.top, l: b.left, r: b.right, none: r.classList.contains('none') }; }), keys: _hcB.map(b => b.key),
          box: (() => { const b = document.querySelector('#welCh').getBoundingClientRect(), h = document.querySelector('.wel-hero').getBoundingClientRect(); return { l: b.left - h.left, r: h.right - b.right }; })(), wide: document.documentElement.scrollWidth - innerWidth }; });
      const top = Math.max(...g.keys.map(k => g.by[k] || 0));
      ok(g.bars.length === g.keys.length && g.bars.length >= 4 && g.bars.length <= 24, `${what}: ${g.bars.length} bars`);
      g.keys.forEach((k, i) => { const want = k in g.by ? Math.max(.02, Math.max(0, g.by[k]) / top) * g.h : .02 * g.h;
        ok(Math.abs(g.bars[i].h - want) < 1.6, `${what}: ${k} is as high as its ${Math.round(g.by[k] || 0)} (${g.bars[i].h.toFixed(1)}, ${want.toFixed(1)})`); eq(g.bars[i].none, !(k in g.by), `${what}: ${k} ${k in g.by ? 'has' : 'has no'} statements`); });
      ok(g.bars.every((b, i) => !i || b.l - g.bars[i - 1].r >= 1.5), `${what}: a gap between the bars`);
      ok(g.box.l >= 15 && g.box.r >= 15 && g.wide <= 0, `${what}: inside the card, nothing runs off`);
      // the reading: the newest finished month, then the one pointed at, then by key; it opens that month with the same number
      const read = () => p.evaluate(() => [document.querySelector('#welChRead').dataset.key, document.querySelector('#welChRead b').textContent, document.querySelectorAll('.hc-bar.on').length, Number((document.querySelector('.hc-bar.on') || { dataset: {} }).dataset.i)]);
      const money = v => (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
      const first = await p.evaluate(() => DATA.ledger.months.filter(m => !m.partial).pop().key);
      eq((await read()).slice(0, 3), [first, money(g.by[first]), 1], `${what}: opens on the newest finished month`);
      const i = Math.floor(g.keys.length / 2), at = g.bars[i], y = await p.evaluate(() => { const b = document.querySelector('.hc-svg'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return r.top + 20; });
      if (phone) await p.touchscreen.tap((at.l + at.r) / 2, y); else await p.mouse.move((at.l + at.r) / 2, y);
      eq(await read(), [g.keys[i], money(g.by[g.keys[i]]), 1, i], `${what}: reads the month under it`);
      await p.focus('#welChPlot'); await p.keyboard.press('ArrowLeft'); eq((await read())[3], i - 1, `${what}: the left arrow goes a month back`);
      await p.keyboard.press('End'); await p.keyboard.press('ArrowRight'); eq((await read())[3], g.keys.length - 1, `${what}: and stops at the newest`);
      await p.keyboard.press('Home'); const r0 = await read(); eq(r0[3], 0, `${what}: Home is the oldest`);
      await p.click('#welChRead'); await p.waitForFunction(() => document.querySelector('#view-month').classList.contains('active'));
      eq(await p.evaluate(() => [_monKey, Math.round(monMonths().find(m => m.key === _monKey).totals.residual)]), [g.keys[0], Math.round(g.by[g.keys[0]])], `${what}: the reading opens its month, with the same residual`);
      eq(errs, [], `${what}: no error on the page`); await c.close();
    }
    // a brand-new book: no chart, and the card is as it was
    const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' }); await c.addCookies(A.cookieFor());
    const p = await c.newPage(); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count, null, { timeout: 60000 });
    eq(await p.evaluate(() => { DATA.maturity = { tier: 'new', statements: 2, months_span: 1 }; renderWelcome(); return [document.querySelector('#welCh').hidden, document.querySelector('.wel-hero').classList.contains('has-ch')]; }), [true, false], 'a new agent\'s Home has no chart yet');
    eq(await p.evaluate(() => { DATA.maturity = { tier: 'established', statements: 9, months_span: 9 }; DATA.ledger.months = DATA.ledger.months.slice(-3); renderWelcome(); return document.querySelector('#welCh').hidden; }), true, 'nor one with three months');
    await c.close();
  } finally { await browser.close(); }
  console.log(`homechart: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
