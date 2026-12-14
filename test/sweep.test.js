'use strict';
// Route sweep: every view of the real page at 390px (a phone) and 1360px (a desktop) on the synthetic demo book
// (docs/demo-data.js), and on a two-statement book for the empty states. On every route it checks what a
// demanding user would notice (same checks as HiStak's sweep):
//  - no page errors; the page never scrolls sideways; nothing sticks out past the right edge of the screen, and no
//    button or link is cut off by a box that hides its overflow (a segmented switch running off its card);
//  - every visible field has a label (a <label for>, aria-label or title) and every visible button a name;
//  - summary numbers fit their card; every view but Home has a heading;
//  - Home: at most four Money-on-the-table cards; render() draws Home and leaves the other views to the
//    background, and opening a view draws it at once; the keyboard focus ring shows on Home's cards.
// Playwright is not a Roost dependency: without it this prints "skipped" (CI installs it in a job of its own and
// sets SWEEP_REQUIRED=1, so a missing Playwright fails there). Chart.js comes from CHARTJS=/path/chart.umd.js
// when set (CI: npm pack chart.js@4.4.1), else from the page's CDN link.
// Run: node test/sweep.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const required = process.env.SWEEP_REQUIRED === '1';
const skip = why => { if (required) { console.error('sweep: ' + why); process.exit(1); } console.log('sweep: skipped (' + why + ')'); process.exit(0); };
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { skip('Playwright not installed'); }

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const demo = require(path.join(ROOT, 'docs', 'demo-data.js'));
const { buildSummary } = require(path.join(ROOT, 'aggregate.js'));
const BOOKS = {
  demo: { data: JSON.stringify(demo.summary()), widths: [390, 1360] },
  small: { data: JSON.stringify(buildSummary(demo.recs.slice(0, 2), {})), widths: [390] },
};
const CHART = process.env.CHARTJS && fs.existsSync(process.env.CHARTJS) ? fs.readFileSync(process.env.CHARTJS, 'utf8') : null;

// Runs in the page: what's wrong with the view on screen.
function inspect() {
  const W = document.documentElement.clientWidth, view = document.querySelector('.view.active');
  const shown = el => { if (!el.getClientRects().length) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none'; };
  const desc = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '')
    + ' "' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"';
  const out = { view: view && view.id, pageOverflow: document.documentElement.scrollWidth - W, sticking: [], cutOff: [], unlabeled: [], unnamed: [], kpiOverflow: [], heading: null };
  if (!view) return out;
  const clippedBy = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
    if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX) && a.getBoundingClientRect().right <= W + 1) return true; } return false; };
  for (const el of view.querySelectorAll('*')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.right > W + 1 && !clippedBy(el)) out.sticking.push(desc(el) + ' right=' + Math.round(r.right));
  }
  // a control that a box with overflow:hidden cuts off can't be read or tapped (a scrolling box is fine)
  for (const el of view.querySelectorAll('button,a,input,select,[role="button"]')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    for (let a = el.parentElement; a && a !== view.parentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (!/(hidden|clip)/.test(s.overflowX)) continue;
      const b = a.getBoundingClientRect();
      if (r.right > b.right + 1 || r.left < b.left - 1) { out.cutOff.push(desc(el)); break; }
    }
  }
  for (const el of view.querySelectorAll('input,select,textarea')) {
    if (el.type === 'hidden' || !shown(el)) continue;
    if (!((el.labels && el.labels.length) || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title'))) out.unlabeled.push(desc(el));
  }
  for (const el of view.querySelectorAll('button,[role="button"]')) {
    if (!shown(el)) continue;
    if (!(el.textContent.trim() || el.getAttribute('aria-label') || el.getAttribute('title'))) out.unnamed.push(desc(el));
  }
  for (const el of view.querySelectorAll('.kpi .val')) if (shown(el) && el.scrollWidth > el.clientWidth + 1) out.kpiOverflow.push(desc(el));
  const h = view.querySelector('h1,h2,h3'); out.heading = h ? h.textContent.trim() : null;
  return out;
}

async function openPage(browser, book, width, errors) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, colorScheme: 'dark', reducedMotion: 'reduce', isMobile: width < 500, hasTouch: width < 500 });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('http://roost.sweep/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html });
    if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: BOOKS[book].data });
    return r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  if (CHART) await page.route(/chart\.umd/, r => r.fulfill({ contentType: 'text/javascript', body: CHART }));
  await page.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); });
  await page.goto('http://roost.sweep/');
  await page.waitForSelector('#content', { state: 'visible', timeout: 20000 });
  return page;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { skip('no browser for Playwright: ' + String(e.message).split('\n')[0]); }
  let n = 0;
  const ok = (c, m) => { assert.ok(c, m); n++; };
  try {
    for (const book of Object.keys(BOOKS)) for (const width of BOOKS[book].widths) {
      const errors = [], at = `${book} book, ${width}px`;
      const page = await openPage(browser, book, width, errors);
      if (!(await page.evaluate(() => typeof Chart === 'function'))) skip('Chart.js not reachable; set CHARTJS=/path/to/chart.umd.js');
      if (book === 'demo') {
        // Home first: render() leaves the other views queued; opening one draws it (and the rest) at once.
        const q = await page.evaluate(() => { render(); const left = _viewQ.length; document.querySelector('#polTable').innerHTML = '';
          gotoView('policies'); return { left, after: _viewQ.length, rows: document.querySelectorAll('#polTable tbody tr').length, steps: VIEW_STEPS.length }; });
        ok(q.left === q.steps && q.steps > 30, `${at}: on Home, render() queues the other ${q.steps} views instead of drawing them`);
        ok(q.after === 0 && q.rows > 10, `${at}: opening a view finishes the queue first (Policies has its ${q.rows} rows)`);
        await page.evaluate(() => gotoView('welcome'));
        const cards = await page.evaluate(() => document.querySelectorAll('#welMoney .hubcard').length);
        ok(cards >= 1 && cards <= 4, `${at}: Home shows ${cards} Money-on-the-table cards (at most four)`);
        await page.keyboard.press('Tab');
        const ring = await page.evaluate(() => { const c = document.querySelector('#welMoney .hubcard'); c.focus(); return getComputedStyle(c).outlineStyle; });
        ok(ring !== 'none', `${at}: a Home card shows the focus ring when focused from the keyboard`);
        // Pay calendar (#/paycal): every carrier gets a row of fourteen months, and a phone shows them as one strip
        const pc = await page.evaluate(() => { location.hash = '#/paycal'; applyRoute();
          const rows = [...document.querySelectorAll('#pcGrid .pc-row:not(.pc-head)')], card = document.getElementById('pcGridCard').getBoundingClientRect();
          const tops = rows.map(r => new Set([...r.querySelectorAll('.pc-c')].map(c => Math.round(c.getBoundingClientRect().top))).size);
          return { active: document.getElementById('view-paycal').classList.contains('active'), rows: rows.length, carriers: DATA.paycal.carriers.length,
            cells: rows.map(r => r.querySelectorAll('.pc-c').length), tops, inside: rows.every(r => [...r.querySelectorAll('.pc-c')].every(c => c.getBoundingClientRect().right <= card.right + 1)),
            late: document.querySelectorAll('#pcNow .pc-item.late').length }; });
        ok(pc.active && pc.rows === pc.carriers && pc.rows >= 4, `${at}: #/paycal opens the pay calendar with a row per carrier (${pc.rows})`);
        ok(pc.cells.every(c => c === 14) && pc.tops.every(t => t === 1), `${at}: each carrier's fourteen months sit on one line`);
        ok(width > 500 || pc.inside, `${at}: on a phone the months fit the card`);
        ok(pc.late === 1, `${at}: the demo book's late carrier is listed under Late`);
      }
      const views = await page.$$eval('#nav a[data-view]', as => as.map(a => a.dataset.view));
      ok(views.length > 35, `${at}: the menu lists ${views.length} views`);
      const routes = views.map(v => ({ name: v, go: `gotoView(${JSON.stringify(v)})` }));
      if (book === 'demo') routes.push({ name: 'client', go: "gotoView('clients');openClient(DATA.clients.list[0].client)" });
      for (const r of routes) {
        await page.evaluate(g => { (0, eval)(g); window.scrollTo(0, 0); }, r.go);
        await page.waitForTimeout(60);
        const x = await page.evaluate(inspect);
        const where = `${at}, ${r.name}`;
        ok(x.pageOverflow <= 0, `${where}: the page does not scroll sideways (${x.pageOverflow}px too wide)`);
        ok(!x.sticking.length, `${where}: nothing sticks out past the screen: ${x.sticking.slice(0, 4).join(' | ')}`);
        ok(!x.cutOff.length, `${where}: no button or link is cut off by its box: ${x.cutOff.slice(0, 4).join(' | ')}`);
        ok(!x.unlabeled.length, `${where}: every field has a label: ${x.unlabeled.slice(0, 4).join(' | ')}`);
        ok(!x.unnamed.length, `${where}: every button has a name: ${x.unnamed.slice(0, 4).join(' | ')}`);
        ok(!x.kpiOverflow.length, `${where}: summary numbers fit their cards: ${x.kpiOverflow.slice(0, 4).join(' | ')}`);
        if (r.name !== 'welcome') ok(!!x.heading, `${where}: the view has a heading`);
      }
      ok(!errors.length, `${at}: no page errors: ${errors.slice(0, 3).join(' | ')}`);
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(`sweep: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
