'use strict';
// Consistent row heights (Bradley, Dec 18 2026: "lets keep consistent height between rows - across everything"):
// every row of a table, and every row of a list, is as tall as the other rows of its kind; long text is cut with an
// ellipsis (its full text on hover) or wraps inside the row's fixed lines, so no row grows taller than its neighbours.
// The same rules and the same check as HiStak (test/rows.test.js there).
// Every view of the real page in headless Chromium, at 1360px (a desktop) and 390px (a phone, where tables become
// cards: table.mcards), on the demo book (docs/demo-data.js) with every fourth client, product, carrier and person's name
// made very long, so each list has short and long content side by side. For each table (its body rows: a total row and
// an empty-state row are rows of another kind) and each list below, all the rows on screen measure the same height,
// to within a pixel.
// Playwright is not a Roost dependency: without it this prints "skipped" (as test/sweep.test.js).
// Run: node test/rows.test.js        (ROWS_REPORT=1 lists every mismatch instead of stopping at the first)
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const required = process.env.SWEEP_REQUIRED === '1';
const skip = why => { if (required) { console.error('rows: ' + why); process.exit(1); } console.log('rows: skipped (' + why + ')'); process.exit(0); };
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { skip('Playwright not installed'); }

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const demo = require(path.join(ROOT, 'docs', 'demo-data.js'));
const { CSP } = require(path.join(ROOT, 'localguard.js'));
const VENDOR_TYPES = { '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };

// The lists whose items are rows (a list of cards in a grid, a chart legend or a paragraph of notes is not).
const LISTS = require('./fixtures/row-lists.js');
// Long content: every fourth distinct client / product / carrier / person's name, everywhere it appears (object keys
// too, so lookups by name still join up), gets a long tail.
function stretch(book) {
  const KEYS = /^(client|product|carrier|name|plan|referrer|by|who)$/;
  const seen = new Set();
  (function scan(v, k) {
    if (Array.isArray(v)) v.forEach(x => scan(x, k));
    else if (v && typeof v === 'object') for (const [kk, x] of Object.entries(v)) scan(x, kk);
    else if (typeof v === 'string' && KEYS.test(k || '') && v.length > 3 && v.length < 60) seen.add(v);
  })(book);
  const long = new Map([...seen].sort().filter((_, i) => i % 4 === 1).map(s => [s, s + (/,/.test(s) ? ' MARGARET-ELIZABETH VAN DER WESTHUIZEN-OKONKWO' : ' Extended Benefits Premier Plus Option With A Very Long Name')]));
  return (function rebuild(v) {
    if (Array.isArray(v)) return v.map(rebuild);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[long.get(k) || k] = rebuild(x); return o; }
    return typeof v === 'string' && long.has(v) ? long.get(v) : v;
  })(book);
}
const BOOK = JSON.stringify(stretch(demo.summary()));

// Runs in the page: each table's and list's row heights in the active view.
function measure(LISTS) {
  const view = document.querySelector('.view.active'), out = [];
  if (!view) return out;
  const shown = el => { if (!el.getClientRects().length) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none'; };
  const desc = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  const h = el => Math.round(el.getBoundingClientRect().height * 10) / 10, LONG = /margaret|very long name/i;
  for (const t of view.querySelectorAll('table')) {
    if (!shown(t)) continue;
    const rows = [...t.querySelectorAll(':scope > tbody > tr')].filter(r => shown(r) && !r.matches('.tot,.emptyrow,.sec,.grp,.total') &&
      !(r.cells.length === 1 && r.cells[0].colSpan > 1));
    if (rows.length < 2) continue;
    const hs = rows.map(h);
    const lo = Math.min(...hs), hi = Math.max(...hs);
    out.push({ what: 'table ' + desc(t), n: rows.length, lo, hi, tall: rows[hs.indexOf(hi)].textContent.trim().replace(/\s+/g, ' ').slice(0, 70), long: rows.some(r => LONG.test(r.textContent)) });
  }
  for (const sel of LISTS) for (const list of view.querySelectorAll(sel.split('>')[0].trim())) {
    if (!shown(list)) continue;
    const items = [...list.querySelectorAll(':scope > ' + sel.split('>')[1].trim())].filter(shown);
    if (items.length < 2) continue;
    const hs = items.map(h), lo = Math.min(...hs), hi = Math.max(...hs);
    out.push({ what: 'list ' + sel + (list.id ? ' (#' + list.id + ')' : ''), n: items.length, lo, hi, tall: items[hs.indexOf(hi)].textContent.trim().replace(/\s+/g, ' ').slice(0, 70), long: items.some(r => LONG.test(r.textContent)) });
  }
  // a heading or a note among the rows keeps its own height (a heading over a list once stood as tall as its tallest card)
  for (const e of view.querySelectorAll('h2,h3,h4,p.hint')) {
    if (!shown(e) || !e.textContent.trim()) continue;
    const r = document.createRange(), s = getComputedStyle(e); r.selectNodeContents(e);
    const words = r.getBoundingClientRect().height + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
    if (h(e) - words > 40) out.push({ blank: Math.round(h(e) - words), what: desc(e.parentElement) + ' > ' + desc(e), tall: e.textContent.trim().slice(0, 50) });
  }
  return out;
}

async function openPage(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: 'reduce', isMobile: width < 500, hasTouch: width < 500 });
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.route(u => u.host !== 'roost.rows', r => r.abort('internetdisconnected'));
  await page.route('http://roost.rows/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html, headers: { 'Content-Security-Policy': CSP } });
    if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: BOOK });
    if (u.pathname === '/plan.js' || u.pathname === '/todos.js' || u.pathname === '/costs.js' || u.pathname === '/lists.js' || u.pathname === '/hotkeys.js' || u.pathname === '/askbook.js' || u.pathname === '/quickadd.js' || u.pathname === '/theirtime.js' || u.pathname === '/happened.js' || u.pathname === '/lite.js' || u.pathname === '/fresh.js' || u.pathname === '/steady.js') return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, u.pathname.slice(1))) });
    if (u.pathname.startsWith('/vendor/')) {
      const f = path.join(ROOT, u.pathname.slice(1));
      if (!f.startsWith(path.join(ROOT, 'vendor') + path.sep) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ contentType: VENDOR_TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    }
    return r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); });
  await page.goto('http://roost.rows/');
  await page.waitForSelector('#content', { state: 'visible', timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { skip('no browser for Playwright: ' + String(e.message).split('\n')[0]); }
  let n = 0, groups = 0, rows = 0;
  const report = process.env.ROWS_REPORT === '1', misses = [];
  const ok = (c, m) => { if (report) { if (!c) misses.push(m); n++; return; } assert.ok(c, m); n++; };
  try {
    for (const width of [1360, 390]) {
      const page = await openPage(browser, width);
      const views = await page.$$eval('#nav a[data-view]', as => as.map(a => a.dataset.view));
      const routes = views.map(v => ({ name: v, go: `gotoView(${JSON.stringify(v)})` }));
      routes.push({ name: 'client (long name)', go: "gotoView('clients'); openClient(DATA.clients.list.find(c => c.client.length > 40).client)" });
      routes.push({ name: 'client', go: "gotoView('clients'); openClient(DATA.clients.list.find(c => c.client.length < 30 && c.policies > 2).client)" });
      routes.push({ name: 'search palette', go: "gotoView('welcome'); openCmdk(); document.getElementById('cmdkInput').value = 'a'; cmdkRender('a')", view: '#cmdkOv' });
      let longSeen = 0;
      for (const r of routes) {
        await page.evaluate(g => { (0, eval)(g); window.scrollTo(0, 0); }, r.go);
        await page.waitForTimeout(40);
        const got = r.view ? await page.evaluate(([sel, L, f]) => { const v = document.querySelector('.view.active'); v.classList.remove('active'); const o = document.querySelector(sel); o.classList.add('view', 'active');
          try { return (0, eval)('(' + f + ')')(L); } finally { o.classList.remove('view', 'active'); v.classList.add('active'); closeCmdk(); } }, [r.view, LISTS, measure.toString()])
          : await page.evaluate(([L, f]) => (0, eval)('(' + f + ')')(L), [LISTS, measure.toString()]);
        eq(got.filter(g => g.blank), [], `${width}px, ${r.name}: no heading or note with empty space under it`);
        for (const g of got.filter(g => !g.blank)) {
          groups++; rows += g.n;
          if (g.long) longSeen++;
          ok(g.hi - g.lo <= 1, `${width}px, ${r.name}: every row of ${g.what} is ${g.lo}px tall, but one is ${g.hi}px ("${g.tall}")`);
        }
      }
      ok(longSeen >= 20, `${width}px: long names sit beside short ones in ${longSeen} of the tables and lists measured`);
      eq(page.errors, [], `${width}px: no page errors`);
      await page.close();
    }
  } finally { await browser.close(); }
  if (report) { console.log(misses.join('\n')); console.log(`rows: ${misses.length} of ${n} checks fail`); process.exit(misses.length ? 1 : 0); }
  console.log(`rows: ${n} checks passed (${groups} tables and lists, ${rows} rows)`);
  function eq(a, b, m) { ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a)); }
})().catch(e => { console.error(e); process.exit(1); });
