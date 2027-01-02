'use strict';
// Speed with a big book, in the browser: the real page on a synthetic book of about 2,000 clients and five years of
// weekly statements (test/fixtures/big-book.js), served with Roost's real Content-Security-Policy. It measures
//  - Home: from the data arriving to Home on screen. Home must paint before the other views are drawn (they fill in
//    behind it), so a big book doesn't hold Home back;
//  - five of the heaviest pages opened from their address (#/check, #/month, #/yearend, #/watch, #/clients): from
//    the data arriving to the page on screen;
// each against a generous budget, so a slow CI machine doesn't fail it but a regression that makes a page several
// times slower does. The numbers are printed. Same checks as HiStak's perf-ui test.
// Playwright is not a Roost dependency: without it this prints "skipped" (CI runs it in the sweep job, with
// SWEEP_REQUIRED=1). Synthetic data only.
// Run: node test/perf-ui.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const required = process.env.SWEEP_REQUIRED === '1';
const skip = why => { if (required) { console.error('perf-ui: ' + why); process.exit(1); } console.log('perf-ui: skipped (' + why + ')'); process.exit(0); };
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { skip('Playwright not installed'); }

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const { bigBook } = require('./fixtures/big-book.js');
const { buildSummary } = require('../aggregate.js');
const { CSP } = require('../localguard.js');
const DATA = JSON.stringify(buildSummary(bigBook(), { convention_level: 'Gold', profile: {}, today: '2026-11-20' }));
const VENDOR_TYPES = { '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };
// Budgets (ms), several times what a laptop takes (Home ~0.4 s, a page from its address ~0.6 s).
const BUDGET = { home: 4000, route: 6000 };
const ROUTES = [['#/check', 'view-check'], ['#/month', 'view-month'], ['#/yearend', 'view-yearend'], ['#/watch', 'view-watch'], ['#/clients', 'view-clients']];

// In the page, before its scripts: note when /api/data arrives, when render() first runs and the frame after it.
function instrument() {
  const T = window.__perf = { data: 0, render: 0, paint: 0, queued: -1 };
  const ofetch = window.fetch;
  window.fetch = async function () { const r = await ofetch.apply(this, arguments); if (String(arguments[0]).includes('/api/data') && !T.data) T.data = performance.now(); return r; };
  document.addEventListener('DOMContentLoaded', () => {
    const orender = window.render;
    window.render = function () {
      const x = orender.apply(this, arguments);
      if (!T.render) { T.render = performance.now(); requestAnimationFrame(() => { T.queued = _viewQ.length; setTimeout(() => { T.paint = performance.now(); }, 0); }); }
      return x;
    };
  });
}

async function open(browser, hash, want) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(u => u.host !== 'roost.perf', r => r.abort('internetdisconnected'));
  await page.route('http://roost.perf/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html, headers: { 'Content-Security-Policy': CSP } });
    if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: DATA });
    if (u.pathname === '/plan.js' || u.pathname === '/todos.js' || u.pathname === '/costs.js' || u.pathname === '/lists.js' || u.pathname === '/hotkeys.js' || u.pathname === '/askbook.js' || u.pathname === '/quickadd.js' || u.pathname === '/theirtime.js' || u.pathname === '/happened.js' || u.pathname === '/lite.js' || u.pathname === '/fresh.js' || u.pathname === '/steady.js') return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, u.pathname.slice(1))) });
    if (u.pathname.startsWith('/vendor/')) {
      const f = path.join(ROOT, u.pathname.slice(1));
      if (!f.startsWith(path.join(ROOT, 'vendor') + path.sep) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ contentType: VENDOR_TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    }
    return r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); });
  await page.addInitScript(instrument);
  await page.goto('http://roost.perf/' + hash);
  await page.waitForFunction(() => window.__perf && window.__perf.paint, null, { timeout: 60000 });
  const r = await page.evaluate(() => ({ ...window.__perf, view: (document.querySelector('.view.active') || {}).id }));
  await page.close();
  assert.ok(!errors.length, `${hash || '#/'}: no page errors: ${errors.slice(0, 3).join(' | ')}`);
  assert.strictEqual(r.view, want, `${hash || '#/'} opens ${want}`);
  return { ...r, ms: Math.round(r.paint - r.data) };
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { skip('no browser for Playwright: ' + String(e.message).split('\n')[0]); }
  let n = 0;
  const ok = (c, m) => { assert.ok(c, m); n++; };
  try {
    console.log(`perf-ui: big book, ${(DATA.length / 1e6).toFixed(1)} MB of data`);
    await open(browser, '', 'view-welcome');   // warm the browser up once, unmeasured
    const home = await open(browser, '', 'view-welcome');
    console.log(`perf-ui: Home on screen ${home.ms} ms after the data (${home.queued} views still to draw behind it)`);
    ok(home.ms < BUDGET.home, `Home paints within ${BUDGET.home} ms of the data on a big book (${home.ms} ms)`);
    ok(home.queued > 20, `Home paints before the other views are drawn (${home.queued} still queued)`);
    for (const [hash, want] of ROUTES) {
      const r = await open(browser, hash, want);
      console.log(`perf-ui: ${hash} on screen ${r.ms} ms after the data`);
      ok(r.ms < BUDGET.route, `${hash} paints within ${BUDGET.route} ms of the data on a big book (${r.ms} ms)`);
    }
  } finally { await browser.close(); }
  console.log(`perf-ui: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
