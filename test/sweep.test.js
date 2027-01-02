'use strict';
// Route sweep: every view of the real page at 390px (a phone) and 1360px (a desktop) on the synthetic demo book
// (docs/demo-data.js), and on a two-statement book for the empty states. On every route it checks what a
// demanding user would notice (same checks as HiStak's sweep):
//  - no page errors; the page never scrolls sideways; nothing sticks out past the right edge of the screen, and no
//    button or link is cut off by a box that hides its overflow (a segmented switch running off its card);
//  - every visible field has a label (a <label for>, aria-label or title) and every visible button a name;
//  - summary numbers fit their card; every view but Home has a heading;
//  - light mode: every route's text reads at 4.5:1; excluded convention policies are struck through, not dimmed;
//    a Thanked / Asked from Home's referrals card that fails says so on the card;
//  - Home: at most four Money-on-the-table cards; render() draws Home and leaves the other views to the
//    background, and opening a view draws it at once; the keyboard focus ring shows on Home's cards;
//  - the menu: Money / Book / Clients with one group open; on a phone the drawer covers the app bar; Search shows
//    where a page sits; Year-End's Carrier disputes card;
//  - offline: the page is served with Roost's real Content-Security-Policy and every request to another site is
//    refused, yet Chart.js (vendor/, integrity-pinned) draws the charts and the vendored fonts load.
// Playwright is not a Roost dependency: without it this prints "skipped" (CI installs it in a job of its own and
// sets SWEEP_REQUIRED=1, so a missing Playwright fails there). Chart.js and the fonts come from vendor/, as Roost serves
// them; nothing is fetched from the internet.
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
const { CSP } = require(path.join(ROOT, 'localguard.js'));
const PLAN = require(path.join(ROOT, 'plan.js'));
const TOUCH = require(path.join(ROOT, 'touch.js'));
const APPS = require(path.join(ROOT, 'apps.js'));
const VENDOR_TYPES = { '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };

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
    let abs = getComputedStyle(el).position === 'absolute';
    for (let a = el.parentElement; a && a !== view.parentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (abs) { if (s.position === 'static') continue; abs = false; }   // placed by a box further up: the ones between don't cut it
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

// Runs in the page: text in the active view (and the menu) under 4.5:1 against what's behind it (3:1 for large text),
// counting the opacity of the element and its boxes. Text on a gradient or image, transparent (gradient-filled)
// text, hidden hover-only buttons and disabled controls are left out.
function contrastMisses() {
  const view = document.querySelector('.view.active'); if (!view) return [];
  const parse = c => { const k = c.match(/color\(srgb ([^)]+)\)/); if (k) { const p = k[1].split(/[ \/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; } const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { const chain = []; for (let a = el; a; a = a.parentElement) chain.push(a);
    let bg = [255, 255, 255, 1]; for (const a of chain.reverse()) { const s = getComputedStyle(a); if (s.backgroundImage !== 'none') return null; const c = parse(s.backgroundColor); if (c && c[3] > 0) bg = over(c, bg); } return bg; };
  const opac = el => { let o = 1; for (let a = el; a; a = a.parentElement) o *= Number(getComputedStyle(a).opacity); return o; };
  const out = [];
  for (const el of [...view.querySelectorAll('*'), ...document.querySelectorAll('#nav *')]) {
    if (!el.getClientRects().length) continue;
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none') continue;
    if (!/\S/.test([...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''))) continue;
    if (el.closest('[aria-hidden="true"],canvas,svg,option,select')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    if (el.disabled || el.closest('button:disabled')) continue;
    const bg = bgOf(el), fg0 = parse(s.color); if (!bg || !fg0 || fg0[3] === 0) continue;
    const o = opac(el); if (o < 0.05) continue; const fg = over([fg0[0], fg0[1], fg0[2], fg0[3] * o], bg);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700, large = size >= 24 || (bold && size >= 18.66);
    const need = large ? 3 : 4.5, cr = ratio(fg, bg);
    if (cr < need - 0.005) out.push({ cr: Math.round(cr * 100) / 100, need, el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''), text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40), fg: s.color, op: Math.round(o * 100) / 100 });
  }
  return out;
}

async function openPage(browser, book, width, errors, scheme) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, colorScheme: scheme || 'dark', reducedMotion: 'reduce', isMobile: width < 500, hasTouch: width < 500 });
  page.on('pageerror', e => errors.push(e.message));
  page.offsite = [];
  // Offline: anything the page asks of another site is refused (and noted, so the check below can name it).
  await page.route(u => u.host !== 'roost.sweep', r => { page.offsite.push(r.request().url()); return r.abort('internetdisconnected'); });
  await page.route('http://roost.sweep/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html.replace('<head>', '<head><meta name="build" content="sweep">'), headers: { 'Content-Security-Policy': CSP } });
    if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: page.touchState === undefined && page.appsState === undefined && !page.rvT6 && !page.tdState ? BOOKS[book].data   // after a Keep in touch or an Applications change, built again as server.js does
      : JSON.stringify(buildSummary(demo.recs, { convention_level: 'Gold', profile: { referrals: demo.DEMO_REFERRALS, disputes: demo.DEMO_DISPUTES, ready: demo.DEMO_READY, t65: page.rvT6 ? page.rvT6.t65 : demo.DEMO_T65,
        reviews: page.rvT6 ? page.rvT6.reviews : demo.DEMO_REVIEWS, plan: page.planState || demo.DEMO_PLAN, prospects: demo.DEMO_PROSPECTS, lapses: demo.DEMO_LAPSES, touch: page.touchState === undefined ? demo.DEMO_TOUCH : page.touchState,
        apps: page.appsState === undefined ? demo.DEMO_APPS : page.appsState, ...(page.tdState ? { todos: page.tdState } : {}) } })) });
    if (u.pathname === '/api/apps' && r.request().method() === 'POST') {   // as server.js answers it, on an Applications state kept per page
      try { const o = APPS.applyAction(page.appsState, JSON.parse(r.request().postData() || '{}')); page.appsState = o.state;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: o.id || null }) }); }
      catch (e) { return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: e.message }) }); }
    }
    if (u.pathname === '/api/touch' && r.request().method() === 'POST') {   // as server.js answers it, on a Keep in touch state kept per page
      try { const o = TOUCH.applyAction(page.touchState, JSON.parse(r.request().postData() || '{}')); page.touchState = o.state;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: o.id || null, n: o.n == null ? null : o.n }) }); }
      catch (e) { return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: e.message }) }); }
    }
    if (u.pathname === '/api/todos' && r.request().method() === 'POST') {   // as server.js answers it, on a to-do state kept per page
      try { const o = require('../todos.js').applyAction(page.tdState || null, JSON.parse(r.request().postData() || '{}')); page.tdState = o.state;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: o.id || null, copy: o.copy || null, next: o.next || null }) }); }
      catch (e) { return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: e.message }) }); }
    }
    const rt = { '/api/reviews': 'reviews', '/api/t65': 't65' }[u.pathname];
    if (rt && r.request().method() === 'POST') {   // as server.js answers them, on states kept per page
      page.rvT6 = page.rvT6 || { reviews: demo.DEMO_REVIEWS, t65: demo.DEMO_T65 };
      try { const o = require(`../${rt}.js`).applyAction(page.rvT6[rt], JSON.parse(r.request().postData() || '{}')); page.rvT6[rt] = o.state;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: o.id || null }) }); }
      catch (e) { return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: e.message }) }); }
    }
    if (u.pathname === '/api/plan' && r.request().method() === 'POST') {   // as server.js answers it, on a plan state kept per page
      try { const o = PLAN.applyAction(page.planState, JSON.parse(r.request().postData() || '{}')); page.planState = o.state;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: o.id, plans: o.state.s }) }); }
      catch (e) { return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: e.message }) }); }
    }
    if (u.pathname === '/plan.js' || u.pathname === '/todos.js' || u.pathname === '/costs.js' || u.pathname === '/lists.js' || u.pathname === '/hotkeys.js' || u.pathname === '/askbook.js' || u.pathname === '/quickadd.js' || u.pathname === '/theirtime.js' || u.pathname === '/happened.js' || u.pathname === '/lite.js' || u.pathname === '/fresh.js' || u.pathname === '/steady.js') return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, u.pathname.slice(1))) });   // as server.js serves it
    if (u.pathname.startsWith('/vendor/')) {   // as server.js serves them
      const f = path.join(ROOT, u.pathname.slice(1));
      if (!f.startsWith(path.join(ROOT, 'vendor') + path.sep) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ contentType: VENDOR_TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    }
    return r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript(() => {
    localStorage.setItem('roost.tourSeen', '1');
    // what the page copies (Keep in touch's Copy message: on http there's no navigator.clipboard, so it copies a selection)
    document.addEventListener('copy', () => { const a = document.activeElement; window.__copied = a && a.value != null ? a.value.slice(a.selectionStart, a.selectionEnd) : String(getSelection()); });
    window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  });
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
      ok(await page.evaluate(() => typeof Chart === 'function'), `${at}: the vendored Chart.js loaded offline, under the CSP, with its integrity hash`);
      if (book === 'demo') {
        const off = await page.evaluate(async () => {
          gotoView('overview'); const drawn = () => Object.keys(Chart.instances).length > 0 && [...document.querySelectorAll('#view-overview canvas')].some(c => c.width > 0 && c.height > 0);
          for (let k = 0; k < 100 && !drawn(); k++) await new Promise(r => setTimeout(r, 100));   // a busy computer takes longer than one tenth of a second
          const want = { Inter: [400, 500, 600, 700], 'Space Grotesk': [500, 600, 700], 'Roboto Mono': [400] }, loaded = [], missing = [];
          for (const [fam, ws] of Object.entries(want)) for (const w of ws) {
            const got = await document.fonts.load(`${w} 16px "${fam}"`);
            (got.length && got.every(x => x.status === 'loaded') ? loaded : missing).push(fam + ' ' + w);
          }
          const out = { charts: Object.keys(Chart.instances).length, drawn: [...document.querySelectorAll('#view-overview canvas')].filter(c => c.width > 0 && c.height > 0).length, loaded, missing };
          gotoView('welcome'); return out;
        });
        ok(off.charts > 0 && off.drawn > 0, `${at}: Overview draws its charts with no internet (${off.drawn} charts)`);
        ok(off.loaded.length === 8 && !off.missing.length, `${at}: all eight vendored font faces load with no internet (missing: ${off.missing.join(', ')})`);
      }
      ok(!page.offsite.length, `${at}: the page asks nothing of another site: ${page.offsite.slice(0, 3).join(' | ')}`);
      if (book === 'demo') {
        // Home first: render() leaves the other views queued; opening one draws it (and the rest) at once.
        const q = await page.evaluate(() => { render(); const left = _viewQ.length; document.querySelector('#polTable').innerHTML = '';
          gotoView('policies'); return { left, after: _viewQ.length, rows: document.querySelectorAll('#polTable tbody tr').length, steps: VIEW_STEPS.length }; });
        ok(q.left === q.steps && q.steps > 30, `${at}: on Home, render() queues the other ${q.steps} views instead of drawing them`);
        ok(q.after > 30 && q.after < q.left && q.rows > 10, `${at}: opening a view draws it at once and leaves the others for later (Policies has its ${q.rows} rows)`);
        await page.evaluate(() => gotoView('welcome')); await page.waitForFunction(() => !_viewQ.length);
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
        // Plan changes (#/switches): the newest year's changes, the year picker and the kinds filter; the rows fit the screen
        const sw = await page.evaluate(() => { location.hash = '#/switches'; applyRoute();
          const W = DATA.switches, y = String(W.years[0]), rows = () => document.querySelectorAll('#swTable tbody tr:not(.emptyrow)').length;
          const r = { active: document.getElementById('view-switches').classList.contains('active'), shown: rows(), want: W.by_year[y].count,
            on: (document.querySelector('#swYear button.on') || {}).dataset.y, y, kpis: document.querySelectorAll('#swKpis .kpi').length,
            inside: [...document.querySelectorAll('#swTable tr')].every(t => t.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) };
          document.querySelector('#swYear button[data-y="all"]').click(); r.all = rows(); r.total = W.items.length;
          document.querySelector('#swKind button[data-k="check"]').click(); r.check = rows();
          r.wantCheck = W.items.filter(i => i.flags.some(f => ['like_new', 'clawed', 'twice'].includes(f))).length;
          document.querySelector('#swKind button[data-k="all"]').click(); _swYear = null; renderSwitches();
          return r; });
        ok(sw.active && sw.on === sw.y && sw.shown === sw.want && sw.want >= 3 && sw.kpis === 4, `${at}: #/switches opens on the newest year's plan changes (${sw.shown})`);
        ok(sw.all === Math.min(sw.total, sw.total <= 17 ? sw.total : 12) && sw.check === Math.min(sw.wantCheck, sw.wantCheck <= 17 ? sw.wantCheck : 12), `${at}: the year picker and the To check filter narrow the list`);
        ok(sw.inside, `${at}: every plan change fits the screen`);
        // Follow-ups: a stopped residual Carrier Check also flags says it may be the carrier's late payment
        const fc = await page.evaluate(() => { location.hash = '#/followups'; applyRoute(); while (document.querySelector('#fuMoreBar button')) fuMore();
          const n = document.querySelector('#fuList .fu-chk'); return n ? { text: n.textContent, link: !!n.querySelector('a') } : null; });
        ok(fc && /Carrier Check: Missed/.test(fc.text) && /late payment, not the client leaving/.test(fc.text) && fc.link, `${at}: a follow-up Carrier Check flags says so, with a link`);
        // A client Plan changes shows moving to another line (the demo book's Tester, David: Medicare Advantage to a Med Supp)
        // is no "residual stopped" call: Follow-ups lists them under Moved, not lost, and Chargeback watch says where they went
        const mv = await page.evaluate(() => { location.hash = '#/followups'; applyRoute();
          const card = document.querySelector('#fuMoved .fu-moved'), W = document.documentElement.clientWidth;
          const row = card && [...card.querySelectorAll('.fu-mv')].find(x => /TESTER, DAVID/i.test(x.textContent));
          const r = { card: !!card, note: row ? row.querySelector('.fu-why').textContent : '',
            calls: [...document.querySelectorAll('#fuList .fu-k-lapse .fu-client, #fuList .fu-k-chargeback .fu-client')].map(e => e.textContent.trim()).filter(t => /TESTER, DAVID/i.test(t)).length,
            inside: !!card && [...card.querySelectorAll('*')].every(e => e.getBoundingClientRect().right <= W + 1), link: !!(card && card.querySelector('.hint a')) };
          if (row) { row.querySelector('.fu-client a').click(); r.opened = (document.querySelector('.view.active') || {}).id; }
          location.hash = '#/watch'; applyRoute();
          const cw = [...document.querySelectorAll('#cwTable tr')].find(x => /TESTER, DAVID/i.test(x.textContent));
          r.cw = cw ? cw.textContent : '';
          return r; });
        ok(mv.card && mv.link && /Moved to Med Supp with Aetna \u2014 not lost/.test(mv.note), `${at}: Follow-ups lists the move under Moved, not lost, with its note and a link to Plan changes`);
        ok(mv.calls === 0, `${at}: ... and not as a residual-stopped call`);
        ok(mv.inside, `${at}: the Moved, not lost card fits the screen`);
        ok(mv.opened === 'view-client', `${at}: a moved client's name opens the client`);
        ok(/Moved to Med Supp with Aetna/.test(mv.cw) && !/nothing has replaced/.test(mv.cw), `${at}: Chargeback watch says the client moved, not that nothing replaced the policy`);
      }
      if (book === 'demo') {
        // Carrier disputes (#/disputes): the open ones, the filters, a close panel and the Raise it form fit the screen;
        // Save posts one change to /api/disputes; Carrier Check and the client's page say what's disputed
        const posted = [];
        await page.route('**/api/disputes', r => { posted.push(JSON.parse(r.request().postData())); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: 'd99' }) }); });
        const dp = await page.evaluate(() => { location.hash = '#/disputes'; applyRoute();
          const D = DATA.disputes, W = document.documentElement.clientWidth, items = () => [...document.querySelectorAll('#dpList .dp-item')];
          const inside = el => [...el.querySelectorAll('*')].every(e => e.getBoundingClientRect().right <= W + 1);
          const r = { active: document.getElementById('view-disputes').classList.contains('active'), shown: items().length, open: D.totals.open,
            kpis: document.querySelectorAll('#dpKpis .kpi').length, inside: items().every(inside), first: (items()[0] || {}).className || '' };
          document.querySelector('#dpShow button[data-k="chase"]').click(); r.todo = items().length; r.wantTodo = D.totals.chase + D.totals.looks_paid;
          document.querySelector('#dpShow button[data-k="closed"]').click(); r.closed = items().length; r.wantClosed = D.totals.closed;
          document.querySelector('#dpShow button[data-k="open"]').click();
          items()[0].querySelector('button[data-act="close"]').click();
          const pn = document.querySelector('#dpList .dp-panel'); r.panel = !!pn && inside(pn) && [...pn.querySelectorAll('input,select')].every(f => f.closest('label'));
          r.got = pn && pn.querySelector('.dp-p-got').value;
          pn.querySelector('.dp-p-out').value = 'denied'; pn.querySelector('.dp-p-out').dispatchEvent(new Event('change', { bubbles: true }));
          r.gotHidden = pn.querySelector('.dp-p-gotf').hidden;
          pn.querySelector('button[data-act="pcancel"]').click(); r.panelGone = !document.querySelector('#dpList .dp-panel');
          const sug = D.suggest.findIndex(x => x.policy);
          document.querySelector(`#dpSuggest button[data-n="${sug}"]`).click();
          const f = document.getElementById('dpFormCard');
          r.form = !f.hidden && inside(f); r.pre = [document.getElementById('dpCarrier').value, document.getElementById('dpPolicy').value, document.getElementById('dpKind').value];
          r.wantPre = [D.suggest[sug].carrier, D.suggest[sug].policy, D.suggest[sug].kind]; r.hint = document.getElementById('dpPolHint').textContent;
          return r; });
        ok(dp.active && dp.shown === dp.open && dp.open >= 3 && dp.kpis === 4, `${at}: #/disputes opens on the ${dp.shown} open disputes with four summary cards`);
        ok(/dp-s-paidq/.test(dp.first), `${at}: the one that looks paid leads`);
        ok(dp.todo === dp.wantTodo && dp.todo >= 2 && dp.closed === dp.wantClosed, `${at}: To do and Closed narrow the list`);
        ok(dp.inside, `${at}: every dispute fits the screen`);
        ok(dp.panel && Number(dp.got) > 0 && dp.gotHidden && dp.panelGone, `${at}: Close opens a labeled panel with what came in; Denied hides the amount; Cancel closes it`);
        ok(dp.form && JSON.stringify(dp.pre) === JSON.stringify(dp.wantPre) && dp.hint.length > 5, `${at}: Raise it opens the form filled from Carrier Check, naming the client`);
        await page.click('#dpSaveBtn');
        await page.waitForFunction(() => document.getElementById('dpFormCard').hidden, null, { timeout: 60000 });
        ok(posted.length === 1 && posted[0].action === 'add' && posted[0].carrier === dp.wantPre[0] && posted[0].policy === dp.wantPre[1] && posted[0].amount > 0, `${at}: Save posts one new dispute (${JSON.stringify(posted[0] || {}).slice(0, 80)})`);
        await page.unroute('**/api/disputes');
        const linked = await page.evaluate(() => { openCheck(); const tags = [...document.querySelectorAll('#chkCarriers a.chk-dp')].map(a => a.textContent);
          const open = DATA.disputes.items.find(i => i.open && i.client && DATA.clients.list.some(c => c.client === i.client));
          gotoView('clients'); openClient(open.client);
          return { tags: tags.length, raise: document.querySelectorAll('#chkCarriers button.chk-raise').length, client: (document.getElementById('cliHistNext').textContent || '').includes('Disputed with ' + open.carrier) }; });
        ok(linked.tags >= 2 && linked.raise >= 1, `${at}: Carrier Check rows say Disputed (${linked.tags}) or offer Raise it`);
        ok(linked.client, `${at}: a client's page lists their open dispute`);
      }
      if (book === 'demo') {
        // Carrier scorecard (#/scorecard): a card per carrier, graded first; the filter; every card and the table fit the screen;
        // a card's link opens the page behind it
        const sc = await page.evaluate(() => { location.hash = '#/scorecard'; applyRoute();
          const W = document.documentElement.clientWidth, S = DATA.scorecard, v = document.getElementById('view-scorecard');
          const inside = () => [...v.querySelectorAll('.sc-card *, #scTable *')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          const r = { active: v.classList.contains('active'), cards: v.querySelectorAll('.sc-card').length, want: S.carriers.length, kpis: v.querySelectorAll('#scKpis .kpi').length,
            grades: [...v.querySelectorAll('.sc-card .sc-grade')].map(e => e.textContent), table: !document.getElementById('scTableCard').hidden && getComputedStyle(document.getElementById('scTableCard')).display !== 'none',
            inside: inside() };
          document.querySelector('#scShow button[data-k="watch"]').click();
          r.watch = v.querySelectorAll('.sc-card').length; r.wantWatch = S.totals.watch;
          r.pressed = document.querySelector('#scShow button[data-k="watch"]').getAttribute('aria-pressed');
          document.querySelector('#scShow button[data-k="all"]').click();
          const go = v.querySelector('.sc-card a.sc-go[data-go="check"]'); go.click();
          r.went = document.querySelector('.view.active').id;
          return r; });
        ok(sc.active && sc.cards === sc.want && sc.cards >= 5 && sc.kpis === 4, `${at}: #/scorecard shows a card for each of the ${sc.want} carriers, with four summary cards`);
        ok(sc.grades[0] === 'A' && sc.grades.includes('C'), `${at}: graded best first (${sc.grades.join(' ')})`);
        ok(sc.watch === sc.wantWatch && sc.watch >= 1 && sc.pressed === 'true', `${at}: Watch shows the ${sc.watch} carrier(s) to watch`);
        ok(sc.inside, `${at}: the scorecard fits the screen`);
        ok(sc.table === (width >= 500), `${at}: the side-by-side table is on a desktop, the cards alone on a phone`);
        ok(sc.went === 'view-check', `${at}: a card's "to chase" link opens Carrier Check`);
        // Home's Carriers to watch card: one row per carrier the scorecard marks Watch (hidden when none); a row opens the
        // scorecard on Watch. Home's Ready to sell card: the rows ready.js picked. Both fit the screen.
        const hc = await page.evaluate(() => { location.hash = '#/'; applyRoute(); gotoView('welcome');
          const W = document.documentElement.clientWidth, H = DATA.scorecard.home, RH = DATA.ready.home, sc = document.getElementById('welSc'), rd = document.getElementById('welRd');
          const fits = el => [...el.querySelectorAll('*')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          const r = { scShown: !sc.hidden, scWant: !!(H && H.count), scRows: sc.querySelectorAll('.sch-row').length, scWantRows: H ? H.carriers.length : 0, scFits: fits(sc),
            rdShown: !rd.hidden, rdWant: !!(RH && RH.count), rdRows: rd.querySelectorAll('.sch-row').length, rdWantRows: RH ? RH.rows.length : 0, rdFits: fits(rd) };
          const a = sc.querySelector('a.sch-go'); if (a) { a.click(); r.went = document.querySelector('.view.active').id;
            r.pressed = document.querySelector('#scShow button[data-k="watch"]').getAttribute('aria-pressed'); scPick('all'); }
          return r; });
        ok(hc.scShown === hc.scWant && hc.scRows === hc.scWantRows && hc.scRows >= 1 && hc.scFits, `${at}: Home lists the ${hc.scRows} carrier(s) to watch and fits the screen`);
        ok(hc.went === 'view-scorecard' && hc.pressed === 'true', `${at}: a carrier on Home opens the scorecard on Watch`);
        ok(hc.rdShown === hc.rdWant && hc.rdRows === hc.rdWantRows && hc.rdFits, `${at}: Home's Ready to sell card shows what's due (${hc.rdRows}) and fits the screen`);
        // Ready to sell (#/ready): AHIP and a row per carrier, the licenses; every row fits; the form opens with its fields
        // labelled and the state field only for a license
        const rdv = await page.evaluate(() => { location.hash = '#/ready'; applyRoute();
          const W = document.documentElement.clientWidth, R = DATA.ready, v = document.getElementById('view-ready');
          const r = { active: v.classList.contains('active'), year: v.querySelectorAll('#rdYear .rd-row').length, wantYear: 1 + R.carriers.length,
            dated: v.querySelectorAll('#rdDated .rd-row').length, wantDated: R.dated.length, kpis: v.querySelectorAll('#rdKpis .kpi').length,
            dates: v.querySelectorAll('#rdYear input.rd-date').length, todo: R.carriers.filter(c => ['todo', 'due', 'late'].includes(c.status)).length + (R.ahip.status === 'done' ? 0 : 1),
            inside: [...v.querySelectorAll('.rd-row *')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1) };
          rdOpenForm(); r.form = !document.getElementById('rdFormCard').hidden; r.stateLic = !document.getElementById('rdStateF').hidden;
          r.states = document.querySelectorAll('#rdState option').length;
          document.getElementById('rdKind').value = 'eo'; rdKindChange(); r.stateEo = !document.getElementById('rdStateF').hidden;
          r.formInside = [...document.querySelectorAll('#rdForm *')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          rdCloseForm();
          return r; });
        ok(rdv.active && rdv.year === rdv.wantYear && rdv.year >= 3 && rdv.dated === rdv.wantDated && rdv.dated >= 2 && rdv.kpis === 4, `${at}: #/ready lists AHIP, ${rdv.year - 1} carriers and ${rdv.dated} licenses, with four summary cards`);
        ok(rdv.dates === rdv.todo, `${at}: each thing still to do has a date and Mark done`);
        ok(rdv.inside && rdv.formInside, `${at}: Ready to sell and its form fit the screen`);
        ok(rdv.form && rdv.stateLic && !rdv.stateEo && rdv.states === 53, `${at}: the form asks for the state only for a license`);
        // Turning 65 (#/t65): Act now lists the people in or near a window, each with its twelve-month strip, the date that
        // matters, Log a call, a labelled stage picker and Edit; every row fits; the filters switch the list; the form opens
        // with its fields labelled, the Part B month only when Part B is put off, the client to link only with a relation.
        // Home's Turning 65 card: the rows t65.js picked, fitting the screen; a row opens the page on Act now.
        const t6 = await page.evaluate(() => { location.hash = '#/t65'; applyRoute();
          const W = document.documentElement.clientWidth, D = DATA.t65, v = document.getElementById('view-t65');
          const fits = sel => [...v.querySelectorAll(sel)].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          const r = { active: v.classList.contains('active'), rows: v.querySelectorAll('#t6List .t6-row').length, want: D.people.filter(p => ['window', 'medigap', 'soon'].includes(p.phase)).length,
            strips: v.querySelectorAll('#t6List .t6-strip .t6-c').length, keys: v.querySelectorAll('#t6List .t6-key b').length, calls: v.querySelectorAll('#t6List button[data-act="called"]').length,
            selects: v.querySelectorAll('#t6List select[aria-label^="Stage: "]').length, kpis: v.querySelectorAll('#t6Kpis .kpi').length, months: v.querySelectorAll('#t6Months .t6-m').length,
            inside: fits('.t6-row *') && fits('#t6Months *') && fits('#t6Kpis *') };
          t6Pick('all'); r.all = v.querySelectorAll('#t6List .t6-row').length; r.allWant = Math.min(innerWidth < 641 ? 10 : 20, D.people.length);
          t6Pick('closed'); r.closed = v.querySelectorAll('#t6List .t6-row').length; r.closedCalls = v.querySelectorAll('#t6List button[data-act="called"]').length; r.closedWant = D.people.filter(p => ['enrolled', 'missed', 'lost'].includes(p.phase)).length; r.missed = D.people.filter(p => p.phase === 'missed').length;
          r.insideAll = fits('.t6-row *'); t6Pick('now');
          t6OpenForm(); r.form = !document.getElementById('t6FormCard').hidden; r.pb = !document.getElementById('t6PbF').hidden; r.who = !document.getElementById('t6WhoF').hidden;
          document.getElementById('t6Delay').checked = true; t6DelayChange(); document.getElementById('t6Rel').value = 'spouse'; t6RelChange();
          r.pb2 = !document.getElementById('t6PbF').hidden; r.who2 = !document.getElementById('t6WhoF').hidden; r.clients = document.querySelectorAll('#t6Clients option').length; r.clientsWant = Math.min(3000, DATA.clients.list.length);
          r.months12 = document.querySelectorAll('#t6BornM option').length;
          r.formInside = fits('#t6Form *'); t6CloseForm();
          return r; });
        ok(t6.active && t6.rows === t6.want && t6.rows >= 4 && t6.strips === 12 * t6.rows && t6.keys === t6.rows && t6.calls === t6.rows && t6.selects === t6.rows, `${at}: #/t65 lists the ${t6.rows} people to act on, each with a strip, a date, Log a call and a stage`);
        ok(t6.kpis === 4 && t6.months === 12, `${at}: four summary cards and the twelve months ahead`);
        ok(t6.all === t6.allWant && t6.closed === t6.closedWant && t6.closed >= 3 && t6.closedCalls === t6.missed, `${at}: All shows everyone (${t6.all}); Done shows ${t6.closed}, a call to log only where the windows closed`);
        ok(t6.inside && t6.insideAll && t6.formInside, `${at}: Turning 65, its rows and its form fit the screen`);
        ok(t6.form && !t6.pb && !t6.who && t6.pb2 && t6.who2 && t6.months12 === 13 && t6.clients === t6.clientsWant && t6.clients > 10, `${at}: the form asks for Part B's month and the client only when they apply; the book's clients to pick from`);
        // a client a person came through opens the client's page, and Back returns to Turning 65
        const t6c = await page.evaluate(() => { location.hash = '#/t65'; applyRoute(); t6Pick('all');
          const a = document.querySelector('#t6List a.t6-cli'); if (!a) return {}; a.click();
          return { went: document.querySelector('.view.active').id, back: document.getElementById('cliBack').textContent }; });
        ok(/^view-clients?$/.test(t6c.went) && /Turning 65/.test(t6c.back), `${at}: a person's client opens the client page, with Back to Turning 65 (${t6c.back})`);
        const t6h = await page.evaluate(() => { location.hash = '#/'; applyRoute(); gotoView('welcome');
          const W = document.documentElement.clientWidth, H = DATA.t65.home, box = document.getElementById('welT6');
          const r = { shown: !box.hidden && !document.getElementById('welT6Lab').hidden, rows: box.querySelectorAll('.sch-row').length, want: H ? H.rows.length : -1,
            fits: [...box.querySelectorAll('*')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1) };
          _t6Show = 'all'; const a = box.querySelector('a.t6h-go'); if (a) { a.click(); r.went = document.querySelector('.view.active').id;
            r.on = document.querySelector('#t6Show button[aria-pressed="true"]').dataset.k; }
          return r; });
        ok(t6h.shown && t6h.rows === t6h.want && t6h.rows === 4 && t6h.fits, `${at}: Home's Turning 65 card lists ${t6h.rows} people and fits the screen`);
        ok(t6h.went === 'view-t65' && t6h.on === 'now', `${at}: a person on Home opens Turning 65 on Act now (${t6h.went}, ${t6h.on})`);
        // Annual reviews (#/reviews): To do lists the clients not reviewed yet and the calls due, each with Log review and No
        // answer and the residual a year; every row, the season card and the form fit; the filters split the list; the form
        // asks for the day only for a booking or a call back, the change only for a plan change, the call script only for a
        // review; Find narrows the list; a client opens their page with Back to Annual reviews. Home's card: its rows open
        // the client's review. A review call on Follow-ups links here.
        const rv = await page.evaluate(() => { location.hash = '#/reviews'; applyRoute();
          const W = document.documentElement.clientWidth, D = DATA.reviews, v = document.getElementById('view-reviews');
          const fits = sel => [...v.querySelectorAll(sel)].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          const n = sel => v.querySelectorAll(sel).length;
          const todo = D.clients.filter(c => c.status === 'todo' || c.status === 'tried' || c.due_now).length;
          const r = { active: v.classList.contains('active'), rows: n('#rvList .rv-row'), want: Math.min(innerWidth < 641 ? 10 : 20, todo), logs: n('#rvList button[data-act="log"]'), na: n('#rvList button[data-act="noanswer"]'),
            keys: n('#rvList .rv-key b'), kpis: n('#rvKpis .kpi'), months: n('#rvMonths .t6-m'), rects: n('#rvProgress rect'), more: !document.getElementById('rvMoreBar').hidden, todoAll: todo,
            inside: fits('.rv-row *') && fits('#rvPaceCard *') && fits('#rvKpis *') };
          rvPick('done'); r.done = n('#rvList .rv-row'); r.doneWant = Math.min(innerWidth < 641 ? 10 : 20, D.totals.done); r.doneNa = n('#rvList button[data-act="noanswer"]');
          rvPick('booked'); r.booked = n('#rvList .rv-row'); r.bookedWant = D.clients.filter(c => (c.status === 'booked' || c.status === 'callback') && !c.due_now).length;
          rvPick('all'); v.querySelector('#rvMoreBar button').click(); r.all = n('#rvList .rv-row'); r.allWant = D.clients.length; r.insideAll = fits('.rv-row *');
          rvPick('todo');
          const f = document.getElementById('rvFind'), name = D.clients.find(c => c.status === 'todo').client;
          f.value = name.slice(0, 6); f.dispatchEvent(new Event('input', { bubbles: true })); r.found = n('#rvList .rv-row'); r.foundWant = D.clients.filter(c => (c.status === 'todo' || c.status === 'tried' || c.due_now) && (c.client.includes(name.slice(0, 6).toUpperCase()) || c.carriers.some(x => x.toUpperCase().includes(name.slice(0, 6).toUpperCase())))).length;
          f.value = 'zzzz-nobody'; f.dispatchEvent(new Event('input', { bubbles: true })); r.none = !!v.querySelector('#rvList .rv-empty button[data-act="clearq"]');
          v.querySelector('#rvList .rv-empty button[data-act="clearq"]').click(); r.cleared = n('#rvList .rv-row') === r.rows && f.value === '';
          v.querySelector('#rvList button[data-act="log"]').click();
          const hid = id => document.getElementById(id).hidden, o = document.getElementById('rvOutcome'), set = val => { o.value = val; o.dispatchEvent(new Event('change', { bubbles: true })); };
          r.form = !hid('rvFormCard'); r.checks = n('#rvChecksGrid input[type="checkbox"]'); r.k1 = [hid('rvOnF'), hid('rvChangeF'), hid('rvChecks')];
          set('changed'); r.k2 = [hid('rvOnF'), hid('rvChangeF'), hid('rvChecks')];
          set('callback'); r.k3 = [hid('rvOnF'), hid('rvChangeF'), hid('rvChecks')];
          set('noanswer'); r.k4 = [hid('rvOnF'), hid('rvChangeF'), hid('rvChecks')];
          set('kept'); v.querySelector('button[data-act="checkall"]').click(); r.ticked = n('#rvChecksGrid input:checked');
          r.formInside = fits('#rvForm *'); v.querySelector('button[data-act="cancel"]').click(); r.closed = hid('rvFormCard');
          return r; });
        ok(rv.active && rv.rows === rv.want && rv.rows >= 10 && rv.logs === rv.rows && rv.na === rv.rows && rv.keys === rv.rows, `${at}: #/reviews lists the ${rv.rows} clients to do, each with Log review, No answer and the residual a year`);
        ok(rv.kpis === 4 && rv.months === 12 && rv.rects >= 3 && rv.more === (rv.todoAll > (width < 641 ? 10 : 20)), `${at}: four summary cards, the season's twelve months and its bar`);
        ok(rv.done === rv.doneWant && rv.done >= 10 && rv.doneNa === 0 && rv.booked === rv.bookedWant && rv.booked >= 1 && rv.all === rv.allWant, `${at}: Done (${rv.done}), Booked (${rv.booked}) and All (${rv.all}) switch the list`);
        ok(rv.found === Math.min(width < 641 ? 10 : 20, rv.foundWant) && rv.found >= 1 && rv.none && rv.cleared, `${at}: Find narrows the list, says when nothing matches, and clears`);
        ok(rv.inside && rv.insideAll && rv.formInside, `${at}: Annual reviews, its rows and its form fit the screen`);
        ok(JSON.stringify([rv.form, rv.checks, rv.k1, rv.k2, rv.k3, rv.k4, rv.ticked, rv.closed]) === JSON.stringify([true, 9, [true, true, false], [true, false, false], [false, true, true], [true, true, true], 9, true]),
          `${at}: the form asks for the day, the change and the call script only when they apply; Tick all; Cancel`);
        const rvc = await page.evaluate(() => { location.hash = '#/reviews'; applyRoute(); rvPick('todo');
          const a = document.querySelector('#rvList a.rv-name'); a.click();
          return { went: document.querySelector('.view.active').id, back: document.getElementById('cliBack').textContent }; });
        ok(/^view-clients?$/.test(rvc.went) && /Annual reviews/.test(rvc.back), `${at}: a client opens their page, with Back to Annual reviews (${rvc.back})`);
        const rvh = await page.evaluate(() => { location.hash = '#/'; applyRoute(); gotoView('welcome');
          const W = document.documentElement.clientWidth, H = DATA.reviews.home, box = document.getElementById('welRv');
          const r = { shown: !box.hidden && !document.getElementById('welRvLab').hidden, rows: box.querySelectorAll('.sch-row').length, want: H ? H.rows.length : -1,
            fits: [...box.querySelectorAll('*')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1) };
          const a = box.querySelector('a.rvh-go'); if (a) { a.click(); r.went = document.querySelector('.view.active').id; r.form = !document.getElementById('rvFormCard').hidden;
            r.title = document.getElementById('rvFormTitle').textContent; rvCloseForm(); }
          location.hash = '#/followups'; applyRoute(); fuFilter('review');
          const fa = document.querySelector('#fuList a.fu-rv-a'); r.fu = document.querySelectorAll('#fuList .fu-k-review').length;
          if (fa) { fa.click(); r.fuWent = document.querySelector('.view.active').id; r.fuForm = !document.getElementById('rvFormCard').hidden; rvCloseForm(); }
          fuFilter('all');
          return r; });
        ok(rvh.shown && rvh.rows === rvh.want && rvh.rows >= 2 && rvh.fits, `${at}: Home's Annual reviews card lists ${rvh.rows} calls and fits the screen`);
        ok(rvh.went === 'view-reviews' && rvh.form && /^Review: /.test(rvh.title), `${at}: a call on Home opens the client's review (${rvh.title})`);
        ok(rvh.fu >= 2 && rvh.fuWent === 'view-reviews' && rvh.fuForm, `${at}: Follow-ups lists ${rvh.fu} review calls, each opening the client's review`);
        // Prospects (#/prospects): Open lists the open prospects, due first, each with Log a call, a stage picker and Edit;
        // the four cards, the quick add, the funnel, the by-source table and the twelve months; Won / Lost / All switch the
        // list; a source and Find narrow it; the form shows the next step only while open and the client only once won; a
        // won prospect's client opens their page with Back to Prospects; everything fits. Home's card opens a prospect;
        // Follow-ups lists the next steps due; Turning 65 links the people already on Prospects.
        const pq = await page.evaluate(() => { location.hash = '#/prospects'; applyRoute();
          const W = document.documentElement.clientWidth, D = DATA.prospects, v = document.getElementById('view-prospects');
          const fits = sel => [...v.querySelectorAll(sel)].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          const n = sel => v.querySelectorAll(sel).length, ids = () => [...v.querySelectorAll('#pqList .pq-row')].map(r => r.dataset.id);
          const r = { active: v.classList.contains('active'), rows: n('#pqList .pq-row'), want: D.totals.open, calls: n('#pqList button[data-act="called"]'), stages: n('#pqList select[data-act="stage"]'),
            order: JSON.stringify(ids()) === JSON.stringify(D.people.filter(p => p.open).map(p => p.id)), firstDue: D.people[0].due, kpis: n('#pqKpis .kpi'), funnel: n('#pqFunnel .pq-st'),
            src: n('#pqSrcTable tbody tr'), srcWant: D.by_source.length, months: n('#pqMonths .pq-m'), quick: !!v.querySelector('#pqQuick #pqQName') && document.getElementById('pqQSrc').options.length === 7,
            inside: fits('.pq-row *') && fits('#pqKpis *') && fits('#pqQuickCard *') && fits('#pqConvCard *') };
          pqPick('won'); r.won = n('#pqList .pq-row'); r.wonWant = D.totals.won; r.wonCalls = n('#pqList button[data-act="called"]'); r.cliLinks = n('#pqList a.pq-cli'); r.insideWon = fits('.pq-row *');
          pqPick('lost'); r.lost = n('#pqList .pq-row'); r.lostWant = D.totals.lost;
          pqPick('all'); r.all = n('#pqList .pq-row'); r.allWant = Math.min(innerWidth < 641 ? 10 : 20, D.totals.people);
          pqPick('open'); const pick = document.getElementById('pqSrcPick'); pick.value = 'referral'; pick.dispatchEvent(new Event('change', { bubbles: true }));
          r.bySrc = n('#pqList .pq-row'); r.bySrcWant = D.people.filter(p => p.open && p.src === 'referral').length;
          const f = document.getElementById('pqFind'); f.value = 'zzzz-nobody'; f.dispatchEvent(new Event('input', { bubbles: true })); r.none = !!v.querySelector('#pqList .pq-empty button[data-act="clearq"]');
          v.querySelector('#pqList .pq-empty button[data-act="clearq"]').click(); r.cleared = n('#pqList .pq-row') === r.rows && f.value === '' && pick.value === '';
          const hid = id => document.getElementById(id).hidden;
          v.querySelector('#pqList button[data-act="edit"]').click(); r.form = !hid('pqFormCard'); r.openForm = [hid('pqNextF'), hid('pqCliF'), hid('pqDelBtn')]; r.formInside = fits('#pqForm *');
          v.querySelector('#pqForm button[data-act="cancel"]').click(); r.closed = hid('pqFormCard');
          pqPick('won'); v.querySelector('#pqList button[data-act="edit"]').click(); r.wonForm = [hid('pqNextF'), hid('pqCliF')]; pqCloseForm();
          v.querySelector('button[data-act="new"]').click(); r.newForm = [hid('pqNextF'), hid('pqCliF'), hid('pqDelBtn'), document.getElementById('pqFormTitle').textContent]; pqCloseForm();
          pqPick('open');
          return r; });
        ok(pq.active && pq.rows === pq.want && pq.rows >= 8 && pq.calls === pq.rows && pq.stages === pq.rows && pq.order && pq.firstDue, `${at}: #/prospects lists the ${pq.rows} open prospects, due first, each with Log a call and a stage`);
        ok(pq.kpis === 4 && pq.funnel === 4 && pq.src === pq.srcWant && pq.src >= 3 && pq.months === 12 && pq.quick, `${at}: four summary cards, quick add, the funnel, ${pq.src} sources and twelve months`);
        ok(pq.won === pq.wonWant && pq.won >= 5 && pq.wonCalls === 0 && pq.cliLinks >= 5 && pq.lost === pq.lostWant && pq.lost >= 3 && pq.all === pq.allWant, `${at}: Won (${pq.won}, linked to their clients), Lost (${pq.lost}) and All switch the list`);
        ok(pq.bySrc === pq.bySrcWant && pq.bySrc >= 1 && pq.none && pq.cleared, `${at}: a source and Find narrow the list, say when nothing matches, and clear`);
        ok(pq.inside && pq.insideWon && pq.formInside, `${at}: Prospects, its rows, cards and form fit the screen`);
        ok(JSON.stringify([pq.form, pq.openForm, pq.closed, pq.wonForm, pq.newForm]) === JSON.stringify([true, [false, true, false], true, [true, false], [false, true, true, 'Add a prospect']]),
          `${at}: the form asks for the next step only while open, the client only once won; Cancel closes it`);
        const pqc = await page.evaluate(() => { location.hash = '#/prospects'; applyRoute(); pqPick('won');
          const a = document.querySelector('#pqList a.pq-cli'); a.click();
          const r = { went: document.querySelector('.view.active').id, back: document.getElementById('cliBack').textContent }; pqPick('open'); return r; });
        ok(/^view-clients?$/.test(pqc.went) && /Prospects/.test(pqc.back), `${at}: a won prospect's client opens their page, with Back to Prospects (${pqc.back})`);
        const pqh = await page.evaluate(() => { location.hash = '#/'; applyRoute(); gotoView('welcome');
          const W = document.documentElement.clientWidth, H = DATA.prospects.home, box = document.getElementById('welPq'); welFoldSet('Pq', false);
          const r = { shown: !box.hidden && !document.getElementById('welPqLab').hidden, rows: box.querySelectorAll('.sch-row').length, want: H ? H.rows.length : -1,
            fits: [...box.querySelectorAll('*')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1) };
          const a = box.querySelector('a.pqh-go'); if (a) { a.click(); r.went = document.querySelector('.view.active').id; r.form = !document.getElementById('pqFormCard').hidden;
            r.title = document.getElementById('pqFormTitle').textContent; pqCloseForm(); }
          location.hash = '#/followups'; applyRoute(); fuFilter('prospect');
          r.fu = document.querySelectorAll('#fuList .fu-k-prospect').length; r.fuWant = DATA.prospects.followups.filter(f => f.status === 'open').length;
          const fa = document.querySelector('#fuList a.fu-pq-a'); if (fa) { fa.click(); r.fuWent = document.querySelector('.view.active').id; r.fuForm = !document.getElementById('pqFormCard').hidden; pqCloseForm(); }
          fuFilter('all');
          location.hash = '#/t65'; applyRoute(); t6Pick('all');
          r.t6 = document.querySelectorAll('#t6List a.t6-pq').length; r.t6Want = Object.keys(DATA.prospects.by_t65).length; r.t6Add = document.querySelectorAll('#t6List button[data-act="prospect"]').length;
          t6Pick('now');
          return r; });
        ok(pqh.shown && pqh.rows === pqh.want && pqh.rows >= 3 && pqh.fits, `${at}: Home's Prospects card lists ${pqh.rows} and fits the screen`);
        ok(pqh.went === 'view-prospects' && pqh.form && /^Edit: /.test(pqh.title), `${at}: a line on Home opens that prospect (${pqh.title})`);
        ok(pqh.fu === pqh.fuWant && pqh.fu >= 3 && pqh.fuWent === 'view-prospects' && pqh.fuForm, `${at}: Follow-ups lists the ${pqh.fu} prospect calls due, each opening the prospect`);
        ok(pqh.t6 === pqh.t6Want && pqh.t6 >= 2 && pqh.t6Add >= 3, `${at}: Turning 65 links the ${pqh.t6} people on Prospects and offers to add the rest`);
        // Lapses on Retention (#/retention): To work lists the lapses nobody has worked and the save call due, each with
        // Save call / No answer / Saved or gone; Booked, Done and All switch the list; a reason narrows it; the cohort table
        // switches between month written, carrier and line; the form shows the day only for a save call and the reason only
        // for gone; a client opens their page with Back to Retention; everything fits. Follow-ups lists the save call due and
        // links its Residual stopped / Chargeback calls here.
        const lp = await page.evaluate(() => { location.hash = '#/retention'; applyRoute();
          const W = document.documentElement.clientWidth, D = DATA.lapses, v = document.getElementById('view-retention');
          const fits = sel => [...v.querySelectorAll(sel)].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
          const n = sel => v.querySelectorAll(sel).length, hid = id => document.getElementById(id).hidden;
          const want = k => D.lapses.filter(x => k === 'work' ? x.recent && (x.status === 'open' || x.due_now) : k === 'booked' ? /^(call|tried|wait|wrote)$/.test(x.status) && !x.due_now
            : k === 'done' ? x.status === 'saved' || x.status === 'gone' : true).length;
          const r = { active: v.classList.contains('active'), rows: n('#lpList .lp-row'), want: want('work'), calls: n('#lpList button[data-act="call"]'), letters: n('#lpList button[data-lid]'), lettersWant: D.lapses.filter(x => x.recent && x.status === 'open' && x.rule === 'write').length, reachLeft: [...v.querySelectorAll('#lpList .lp-row')].filter(e => e.querySelector('[data-lid]') && e.querySelector('a[href^="tel:"],a[href^="sms:"]')).length, first: (v.querySelector('#lpList .lp-row .rd-pill') || {}).textContent,
            sum: document.getElementById('lpSum').textContent, why: n('#lpWhy .lp-why-b'), whyWant: D.by_reason.length, years: n('#lpYears tbody tr'), months: n('#lpCohort tbody tr'), monthsWant: D.cohorts.by_month.filter(m => m.lost || m.marks.some(k => k && k.pct != null)).length   /* the ones old enough for a figure */,
            foot: n('#lpCohort tfoot tr'), inside: fits('#lpListCard *') && fits('#lpCohortCard *') && fits('#lpWhyCard *') };
          lpPick('booked'); r.booked = n('#lpList .lp-row'); r.bookedWant = want('booked');
          lpPick('done'); r.done = n('#lpList .lp-row'); r.doneWant = want('done'); r.details = n('#lpList button[data-act="log"]'); r.insideDone = fits('#lpListCard *');
          lpPick('all'); r.all = n('#lpList .lp-row'); r.allWant = D.lapses.length;
          v.querySelector('#lpWhy .lp-why-b').click(); r.byReason = n('#lpList .lp-row'); r.byReasonWant = D.lapses.filter(x => x.reason === D.by_reason[0].key).length;
          r.filterNote = !!v.querySelector('#lpListHint button[data-act="clearreason"]'); v.querySelector('#lpListHint button[data-act="clearreason"]').click(); r.cleared = n('#lpList .lp-row') === r.all;
          v.querySelector('#lpDim button[data-k="carrier"]').click(); r.carriers = n('#lpCohort tbody tr'); r.carriersWant = D.cohorts.by_carrier.length; r.insideCo = fits('#lpCohortCard *');
          v.querySelector('#lpDim button[data-k="line"]').click(); r.lines = n('#lpCohort tbody tr'); r.linesWant = D.cohorts.by_line.length;
          v.querySelector('#lpDim button[data-k="month"]').click();
          lpPick('work'); v.querySelector('#lpList button[data-act="call"]').click();
          r.form = !hid('lpFormCard'); r.callForm = [document.getElementById('lpOutcome').value, hid('lpOnF'), hid('lpReasonF')]; r.formInside = fits('#lpForm *');
          const o = document.getElementById('lpOutcome'); o.value = 'gone'; o.dispatchEvent(new Event('change', { bubbles: true })); r.goneForm = [hid('lpOnF'), hid('lpReasonF'), document.getElementById('lpReason').options.length];
          v.querySelector('#lpForm button[data-act="cancel"]').click(); r.closed = hid('lpFormCard');
          return r; });
        ok(lp.active && lp.rows === lp.want && lp.rows >= 3 && lp.calls === lp.rows && lp.letters === lp.lettersWant && lp.reachLeft === 0 && /Call today|Call was due/.test(lp.first) && /lost in the last year/.test(lp.sum), `${at}: #/retention lists the ${lp.rows} lapses to work, the save call due first, each with Save call`);
        ok(lp.booked === lp.bookedWant && lp.booked >= 2 && lp.done === lp.doneWant && lp.done >= 2 && lp.details === lp.done && lp.all === lp.allWant, `${at}: Booked (${lp.booked}), Done (${lp.done}, with Details) and All (${lp.all}) switch the list`);
        ok(lp.why === lp.whyWant && lp.why >= 3 && lp.byReason === lp.byReasonWant && lp.byReason >= 1 && lp.filterNote && lp.cleared, `${at}: ${lp.why} reasons, each narrowing the list (and back)`);
        ok(lp.years >= 2 && lp.months === lp.monthsWant && lp.months >= 12 && lp.foot === 1 && lp.carriers === lp.carriersWant && lp.carriers >= 5 && lp.lines === lp.linesWant, `${at}: what lapses cost by year; still paying at 3/6/12 months by month (${lp.months}), carrier (${lp.carriers}) and line (${lp.lines})`);
        ok(JSON.stringify([lp.form, lp.callForm, lp.goneForm[0], lp.goneForm[1], lp.goneForm[2] >= 9, lp.closed]) === JSON.stringify([true, ['call', false, true], true, false, true, true]),
          `${at}: Save call opens the form with the day to call; Gone asks why; Cancel closes it`);
        ok(lp.inside && lp.insideDone && lp.insideCo && lp.formInside, `${at}: the lapses, the cohort table, the reasons and the form fit the screen`);
        const lpc = await page.evaluate(() => { location.hash = '#/retention'; applyRoute(); lpPick('work');
          const a = document.querySelector('#lpList a.lp-cli'); a.click();
          const r = { went: document.querySelector('.view.active').id, back: document.getElementById('cliBack').textContent };
          location.hash = '#/followups'; applyRoute(); fuFilter('save');
          r.fu = document.querySelectorAll('#fuList .fu-k-save').length; r.fuWant = DATA.lapses.followups.filter(f => f.status === 'open').length;
          const fa = document.querySelector('#fuList .fu-k-save a.fu-lp-a'); if (fa) { fa.click(); r.fuWent = document.querySelector('.view.active').id; r.fuForm = !document.getElementById('lpFormCard').hidden; lpCloseForm(); }
          location.hash = '#/followups'; applyRoute(); fuFilter('all');
          while (document.querySelector('#fuMoreBar button')) fuMore();
          r.links = document.querySelectorAll('#fuList .fu-k-lapse a.fu-lp-a, #fuList .fu-k-chargeback a.fu-lp-a').length;
          return r; });
        ok(/^view-clients?$/.test(lpc.went) && /Retention/.test(lpc.back), `${at}: a lapse's client opens their page, with Back to Retention (${lpc.back})`);
        ok(lpc.fu === lpc.fuWant && lpc.fu >= 1 && lpc.fuWent === 'view-retention' && lpc.fuForm && lpc.links >= 1, `${at}: Follow-ups lists the save call due (opening the lapse) and links ${lpc.links} of its own calls to Retention`);
        // Year-End (#/yearend/2026): the Carrier disputes card, what came back by carrier and what's still open, fits the screen;
        // 2025 notes the dispute open at Dec 31 that was paid in January
        const ye = await page.evaluate(() => { location.hash = '#/yearend/2026'; applyRoute();
          const W = document.documentElement.clientWidth, card = document.getElementById('yeDpCard'), B = DATA.disputes.by_year;
          const r = { shown: !card.hidden, rows: document.querySelectorAll('#yeDpTable tbody tr:not(.tot)').length, want: B[2026].carriers.length,
            sum: document.getElementById('yeDpSum').textContent, open: document.getElementById('yeDpOpen').textContent,
            inside: [...card.querySelectorAll('*')].every(e => e.getBoundingClientRect().right <= W + 1) };
          openYearEnd(2025); r.open25 = document.getElementById('yeDpOpen').textContent; r.shown25 = !card.hidden;
          openYearEnd(2024); r.hidden24 = card.hidden;
          return r; });
        ok(ye.shown && ye.rows === ye.want && ye.rows >= 3 && /recovered in 2026/.test(ye.sum), `${at}: Year-End 2026 lists what each carrier paid back on disputes (${ye.rows})`);
        // while 2026 is this year: "Still open: 3 disputes"; once it's over: "Open at the end of 2026: 3 disputes"
        ok((/Still open: 3 disputes/.test(ye.open) ? /2027 income/ : /Open at the end of 2026: 3 disputes[\s\S]*3 are still open/).test(ye.open), `${at}: ... and notes the disputes still open`);
        ok(ye.inside, `${at}: the disputes card fits the screen`);
        ok(ye.shown25 && /Open at the end of 2025: 1 dispute/.test(ye.open25) && /came in after the year ended/.test(ye.open25) && ye.hidden24, `${at}: 2025 notes the dispute paid after Dec 31; 2024 has no card`);
        // Print / Save as PDF (the browser's Print, or a page's Print / PDF button): the Month summary, Year-End, the
        // Scorecard and Ready to sell print on white whatever the theme, with dark text, without the app bar, the menu or
        // any button; nothing runs off the paper; cards aren't cut across two pages and a table's header repeats on each;
        // the print heading says what it covers; each fits a few Letter pages.
        if (width > 500) {
          for (const [hash, id, btn, pages] of [['#/month', 'view-month', 'monPrintBtn', 3], ['#/yearend/2026', 'view-yearend', 'yePrintBtn', 7], ['#/scorecard', 'view-scorecard', 'scPrintBtn', 5], ['#/ready', 'view-ready', 'rdPrintBtn', 3], ['#/t65', 'view-t65', 't6PrintBtn', 4], ['#/reviews', 'view-reviews', 'rvPrintBtn', 14], ['#/plan', 'view-plan', 'plPrintBtn', 4], ['#/prospects', 'view-prospects', 'pqPrintBtn', 6], ['#/touch', 'view-touch', 'tcPrintBtn', 12], ['#/apps', 'view-apps', 'apPrintBtn', 4]]) {
            const hasBtn = await page.evaluate(([h, b]) => { location.hash = h; applyRoute(); const e = document.getElementById(b);
              window.dispatchEvent(new Event('beforeprint')); return !!e && !!e.getClientRects().length && /Print \/ PDF/.test(e.textContent); }, [hash, btn]);
            await page.emulateMedia({ media: 'print' });
            await page.setViewportSize({ width: 720, height: 960 });
            const pr = await page.evaluate(id => {
              const shown = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
              const v = document.getElementById(id), W = document.documentElement.clientWidth, all = [...v.querySelectorAll('*')].filter(shown);
              const own = e => /\S/.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''));
              const rgb = c => (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
              const head = v.querySelector('.mon-print-head');
              return { active: v.classList.contains('active'), bg: getComputedStyle(document.body).backgroundColor,
                chrome: ['.appbar', '#nav', '#rangeBar'].filter(s => { const e = document.querySelector(s); return e && shown(e); }),
                buttons: all.filter(e => e.matches('button:not(.nc-open,.ls-card,.ls-start),.btn,.seg')).map(e => e.id || e.textContent.trim().slice(0, 20)),
                light: all.filter(own).filter(e => { const c = rgb(getComputedStyle(e).color); return (c[0] + c[1] + c[2]) / 3 > 140; }).map(e => e.tagName + ' ' + e.textContent.trim().slice(0, 30)),
                wide: all.filter(e => e.getBoundingClientRect().right > W + 1).map(e => e.tagName + '#' + e.id + '.' + e.className),
                cut: all.filter(e => e.matches('.kpi,tr,li')).filter(e => getComputedStyle(e).breakInside !== 'avoid').length,
                cards: all.filter(e => e.matches('.card')).length,
                thead: [...v.querySelectorAll('thead')].filter(shown).every(t => getComputedStyle(t).display === 'table-header-group'),
                head: head && shown(head) ? head.textContent.trim() : '' };
            }, id);
            const pdf = await page.pdf({ format: 'Letter' }), n = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
            await page.emulateMedia({ media: null });
            await page.setViewportSize({ width, height: 860 });
            ok(hasBtn, `${at}: ${hash} has a Print / PDF button`);
            ok(pr.active && pr.bg === 'rgb(255, 255, 255)' && !pr.chrome.length && !pr.buttons.length,
              `${at}: ${hash} prints alone, on white, without the app bar, menu or buttons (${pr.bg}; ${pr.chrome.concat(pr.buttons).slice(0, 4).join(', ')})`);
            ok(!pr.light.length, `${at}: ${hash} prints in dark text: ${pr.light.slice(0, 4).join(' | ')}`);
            ok(!pr.wide.length, `${at}: nothing on ${hash} runs off the paper: ${pr.wide.slice(0, 4).join(' | ')}`);
            ok(pr.cards > 0 && !pr.cut && pr.thead, `${at}: ${hash}'s ${pr.cards} cards don't cut a row or a tile across pages and table headers repeat`);
            ok(pr.head.length > 10 && (id === 'view-month' || id === 'view-yearend' || /printed/.test(pr.head)), `${at}: ${hash}'s print heading: ${pr.head}`);
            ok(n >= 1 && n <= pages, `${at}: ${hash} prints on ${n} Letter page(s)`);
          }
        }
        // The menu: Money / Book / Clients. One group open at a time (the one you're in); on a phone the drawer
        // covers the app bar, so Home is the first thing in it, and choosing a page closes it.
        const nav = await page.evaluate(async phone => {
          gotoView('disputes'); if (phone) toggleNav();
          await new Promise(r => setTimeout(r, 350));
          const N = document.getElementById('nav'), shown = el => !!el.getClientRects().length && getComputedStyle(el).display !== 'none';
          if (!phone) N.scrollTop = 0;   // it follows the page you are on (test/sideways.test.js); at its top, Home is clear of the app bar
          const home = N.querySelector('a[data-view="welcome"]').getBoundingClientRect();
          const hit = document.elementFromPoint(home.left + 30, home.top + home.height / 2);
          const r = { secs: [...N.querySelectorAll('.navsec')].filter(shown).map(e => e.textContent.trim()),
            open: [...N.querySelectorAll('.navgroup:not(.collapsed)')].map(g => g.dataset.group),
            visible: [...N.querySelectorAll('.navgroup-items a')].filter(shown).length,
            homeOnTop: !!hit && !!hit.closest('a[data-view="welcome"]'),
            clients: ['clients', 'lists', 'newclients', 'reviews', 'touch', 'referrals', 't65', 'prospects', 'soa', 'switches'].every(v => shown(N.querySelector(`a[data-view="${v}"]`))) };
          if (phone) { N.querySelector('.navgroup[data-group="taxes"] .navgroup-header').click();
            r.taxes = document.querySelector('.view.active').id; r.closed = !document.body.classList.contains('nav-open'); }
          return r; }, width < 500);
        ok(nav.secs.join() === 'Money,Book,Clients', `${at}: the menu has Money, Book and Clients sections (${nav.secs})`);
        ok(nav.open.join() === 'money' && nav.visible === 8, `${at}: only Pay is open on Disputes (${nav.open}, ${nav.visible} pages showing)`);
        ok(nav.homeOnTop && nav.clients, `${at}: Home and the Clients links can be seen and tapped`);
        if (width < 500) ok(nav.taxes === 'view-cat-taxes' && nav.closed, `${at}: a group's name opens its overview and closes the drawer`);
        const moved = await page.evaluate(() => { location.hash = '#/cat-records'; applyRoute(); return [document.querySelector('.view.active').id, location.hash]; });
        ok(moved[0] === 'view-cat-book' && moved[1] === '#/cat-book', `${at}: an old #/cat-records address opens the Book overview`);
        // Search: a page shows where it sits in the menu; a group's name finds its pages
        const sr = await page.evaluate(() => ({ tag: (cmdkResults('disputes').find(x => x.view === 'disputes') || {}).sub,
          taxes: cmdkResults('taxes costs').filter(x => x.type === 'view').map(x => x.view) }));
        ok(sr.tag === 'Money › Pay', `${at}: Search shows Disputes under Money › Pay (${sr.tag})`);
        ok(['yearend', 'expenses', 'cashflow'].every(v => sr.taxes.includes(v)), `${at}: searching "taxes costs" finds Year-End, Expenses and Cash Flow`);
      }
      // Income planner (#/plan; plan.js loaded by the page): seven lines with a count each, four summary cards, the chart
      // and the months; typing a count, + and 24 months redraw the plan at once; the goal card (from Goals) says how far
      // the plan gets and how many more a month would close the gap; Your own pay per line opens; everything fits. A book
      // with two statements shows the typical-figures note.
      const pl = await page.evaluate(async () => {
        keep('Goals', { [String(Number(DATA.plan.start.slice(0, 4)))]: { net: 400000 } });
        location.hash = '#/plan'; applyRoute();
        const W = document.documentElement.clientWidth, v = document.getElementById('view-plan');
        const fits = sel => [...v.querySelectorAll(sel)].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1);
        const n = sel => v.querySelectorAll(sel).length, total = () => document.querySelector('#plKpis .kpi .val').textContent;
        const r = { active: v.classList.contains('active'), lib: typeof window.IncomePlan, lines: n('#plLines .pl-line'), inputs: n('#plLines input[data-f="n"]'), kpis: n('#plKpis .kpi'),
          chart: !!(typeof charts !== 'undefined' && charts.plan), rows: n('#plTable tbody tr'), start: DATA.plan.start, empty: !document.getElementById('plEmpty').hidden, est: /An estimate/.test(document.getElementById('plEst').textContent),
          notes: n('#plNotes li'), chips: n('#plChips .pl-chip'), saved: DATA.plan.scenarios.length };
        r.t0 = total();
        const ma = document.getElementById('plN-ma'); ma.value = '9'; ma.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(res => requestAnimationFrame(() => setTimeout(res, 30)));
        r.t1 = total();
        v.querySelector('button[data-act="inc"][data-k="ms"]').click(); r.ms = document.getElementById('plN-ms').value; r.t2 = total();
        v.querySelector('#plHorizon button[data-m="24"]').click(); r.rows24 = n('#plTable tbody tr'); r.k24 = document.querySelector('#plKpis .kpi .label').textContent;
        r.goal = !document.getElementById('plGoalCard').hidden; r.close = n('#plClose li'); r.goalLine = document.getElementById('plGoalLine').textContent;
        document.getElementById('plPay').open = true; r.payInputs = n('#plPayGrid input');
        r.inside = fits('#plFormCard *') && fits('#plKpis *') && fits('#plGoalCard *') && fits('#plChartCard *') && fits('#plAssumeCard *');
        v.querySelector('#plHorizon button[data-m="12"]').click(); document.getElementById('plPay').open = false;
        v.querySelector('button[data-sel="pace"]').click(); r.back = total() === r.t0;
        keep('Goals', {});
        return r; });
      ok(pl.active && pl.lib === 'object' && pl.lines === 7 && pl.inputs === 7 && pl.kpis === 4 && pl.chart && pl.est, `${at}: #/plan shows seven lines, four summary cards, the chart, labelled an estimate`);
      // the months, a total, and a line per year when they run into another one: 13 rows from a January, 15 from a February
      const planRows = n => { const years = new Set(Array.from({ length: n }, (_, i) => Math.floor((+pl.start.slice(0, 4) * 12 + +pl.start.slice(5, 7) - 1 + i) / 12))).size; return n + 1 + (years > 1 ? years : 0); };
      ok(pl.rows === planRows(12) && pl.rows24 === planRows(24) && /24 months/.test(pl.k24), `${at}: the months from ${pl.start}: 12 and a total, 24 with each year's (${pl.rows}, ${pl.rows24})`);
      ok(pl.t1 !== pl.t0 && pl.t2 !== pl.t1 && pl.ms !== '' && pl.back, `${at}: typing a count and + redraw the plan (${pl.t0} -> ${pl.t1} -> ${pl.t2}); picking the plan again resets it`);
      ok(pl.goal && pl.close >= 1 && /of the goal/.test(pl.goalLine), `${at}: the goal card says how far the plan gets and how many more a month would close it`);
      ok(pl.payInputs === 14 && pl.inside, `${at}: Your own pay per line (two figures a line) and the whole page fit the screen`);
      // Save a plan, change it, save as new, delete it with Undo (the page posts to /api/plan; answered here as server.js does).
      await page.evaluate(() => { location.hash = '#/plan'; applyRoute(); });
      page.planState = await page.evaluate(() => ({ s: (DATA.plan.scenarios || []).slice() }));
      const before = page.planState.s.length;
      await page.evaluate(() => { const v = document.getElementById('view-plan'); v.querySelector('button[data-sel="pace"]').click();
        document.getElementById('plName').value = ''; document.getElementById('plForm').requestSubmit(); });
      const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 10000 }).catch(() => {});   // the save's answer, however slow the runner
      await until(() => !!document.getElementById('plMsg').textContent);
      const noName = await page.evaluate(() => document.getElementById('plMsg').textContent);
      await page.evaluate(() => { document.getElementById('plName').value = 'Sweep plan'; const i = document.getElementById('plN-ma'); i.value = '6'; i.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('plForm').requestSubmit(); });
      await until(n => (document.querySelector('#plChips .pl-chip.on') || {}).textContent === n, 'Sweep plan');
      const sv = await page.evaluate(() => ({ on: document.querySelector('#plChips .pl-chip.on').textContent, chips: document.querySelectorAll('#plChips .pl-chip').length,
        del: !document.getElementById('plDelBtn').hidden, as: !document.getElementById('plSaveAs').hidden, btn: document.getElementById('plSaveBtn').textContent }));
      await page.evaluate(() => { document.getElementById('plName').value = 'Sweep plan 2'; document.querySelector('#view-plan button[data-act="saveas"]').click(); });
      await until(n => (document.querySelector('#plChips .pl-chip.on') || {}).textContent === n + ' 2', 'Sweep plan');
      const n2 = page.planState.s.length;
      await page.evaluate(() => document.querySelector('#view-plan button[data-act="delete"]').click());
      await until(() => (document.querySelector('#plChips .pl-chip.on') || { dataset: {} }).dataset.sel === 'pace' && /Deleted/.test(document.getElementById('fuToastMsg').textContent));
      const del = await page.evaluate(() => ({ chips: document.querySelectorAll('#plChips .pl-chip').length, on: document.querySelector('#plChips .pl-chip.on').dataset.sel, toast: document.getElementById('fuToastMsg').textContent }));
      await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
      await until(n => (document.querySelector('#plChips .pl-chip.on') || {}).textContent === n + ' 2', 'Sweep plan');
      const undone = await page.evaluate(() => ({ chips: document.querySelectorAll('#plChips .pl-chip').length, on: document.querySelector('#plChips .pl-chip.on').textContent }));
      ok(/name/.test(noName) && page.planState.s.some(x => x.name === 'Sweep plan' && x.n.ma === 6), `${at}: a plan needs a name; Save plan keeps it (${noName})`);
      ok(sv.on === 'Sweep plan' && sv.chips === before + 2 && sv.del && sv.as && sv.btn === 'Save changes', `${at}: the saved plan is picked, with Save changes, Save as new and Delete`);
      ok(n2 === before + 2 && del.chips === before + 2 && del.on === 'pace' && /Deleted: Sweep plan 2/.test(del.toast), `${at}: Save as new adds one; Delete takes it away (${del.toast})`);
      ok(undone.chips === before + 3 && undone.on === 'Sweep plan 2' && page.planState.s.length === before + 2, `${at}: Undo puts it back`);
      await page.evaluate(() => { document.querySelector('#view-plan button[data-sel="pace"]').click(); });
      ok(pl.empty === (book === 'small') && pl.notes >= 4 && pl.chips === 1 + pl.saved, `${at}: ${book === 'small' ? 'a new book says the figures are typical ones' : 'a full book needs no note'}; the assumptions are listed`);
      // Applications (#/apps; apps.js on the server): To chase lists the ones not paid when due (the longest overdue first)
      // then the ones paid short; Enter in the form saves a new application for a client on the statements (by a coded
      // id, the day it takes effect filled in), Save and add another keeps the carrier, line and day; Not going ahead,
      // Paid in full and Link to a policy each change the row and the totals, and Undo puts every one back; Ask the
      // carrier opens a dispute filled in; Home's card opens the list at its row. The book ends as it began.
      if (book === 'demo') {
        page.appsState = JSON.parse(JSON.stringify(demo.DEMO_APPS));   // the page posts to /api/apps, answered here as server.js does
        const apState = () => page.evaluate(() => JSON.stringify(DATA.apps.items.map(i => [i.id, i.raw, i.status])));
        const ap0 = await apState();
        const a1 = await page.evaluate(() => {
          gotoView('apps'); apPick('chase');
          const D = DATA.apps, rows = [...document.querySelectorAll('#apList > .ap-row')], it = rows.map(li => D.items.find(i => i.id === li.dataset.id));
          return { active: document.querySelector('.view.active').id, n: rows.length, chase: D.totals.chase, st: it.map(i => i.status), late: it.filter(i => i.status === 'late').map(i => i.days_late),
            seg: document.querySelector('#apShow button[data-k="chase"] .pq-n').textContent, kpis: document.querySelectorAll('#apKpis .kpi').length,
            trs: document.querySelectorAll('#apMonTable tbody tr').length, months: D.months.length + D.months.reduce((s, m) => s + m.carriers.length, 0),
            ids: rows.every(li => /^a\d+$/.test(li.dataset.id)), links: [...document.querySelectorAll('#apList a')].every(a => a.getAttribute('href') === '#/apps') };
        });
        ok(a1.active === 'view-apps' && a1.n === a1.chase && a1.n >= 2 && a1.seg === String(a1.chase) && a1.kpis === 4 && a1.ids && a1.links, `${at}: #/apps To chase lists the ${a1.chase} not paid or paid short, with four summary cards`);
        ok(a1.st.indexOf('short') > a1.st.lastIndexOf('late') && a1.late.every((d, i) => !i || a1.late[i - 1] >= d), `${at}: not paid first (the longest overdue first), then paid short (${a1.st.join(', ')})`);
        ok(a1.trs === a1.months, `${at}: the month-by-month table has a line for each month and each carrier in it (${a1.trs})`);
        // a new application, saved with Enter: the client from the statements, the day it takes effect filled in
        const nw = await page.evaluate(() => {
          const D = DATA.apps, used = new Set(D.items.map(i => i.cid)), c = D.clients.find(x => !used.has(x.id) && D.clients.filter(y => y.name === x.name).length === 1);
          document.getElementById('apAddBtn').click();
          const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
          set('apWho', c.name); set('apCar', 'Humana'); set('apLine', 'ma'); set('apW', '2026-11-12');
          return { id: c.id, name: c.name, open: !document.getElementById('apFormCard').hidden, e: document.getElementById('apE').value, who: document.getElementById('apWhoNote').textContent,
            x: document.getElementById('apX').placeholder, n: D.items.length };
        });
        ok(nw.open && nw.e === '2027-01-01' && nw.who === 'On your statements.' && /^usually \$/.test(nw.x), `${at}: the form knows the client is on the statements, fills in Jan 1 for AEP Medicare Advantage and says what Humana usually pays (${nw.x})`);
        await until(() => document.activeElement && document.activeElement.id === 'apWho');   // the form puts the cursor in Client first
        await page.focus('#apNote'); await page.keyboard.type('Sweep note'); await page.keyboard.press('Enter');
        await until(n => DATA.apps.items.length === n + 1, nw.n);
        const nw2 = await page.evaluate(id => { const it = DATA.apps.items.find(i => i.cid === id); return { it: it && [it.f, it.carrier, it.written, it.effective, it.note, it.raw.c, it.raw.nm || null],
          closed: document.getElementById('apFormCard').hidden, toast: document.getElementById('fuToastMsg').textContent }; }, nw.id);
        ok(nw2.it && nw2.it.join('|') === `ma|Humana|2026-11-12|2027-01-01|Sweep note|${nw.id}|` && nw2.closed && nw2.toast === `Application for ${nw.name} added.`, `${at}: Enter saves it by the client's coded id (${nw2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(n => DATA.apps.items.length === n, nw.n);
        ok(await apState() === ap0, `${at}: Undo takes it away again`);
        // Save and add another: a new client, then the form stays open with the carrier, line and day kept
        const more = await page.evaluate(() => { document.getElementById('apAddBtn').click();
          const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
          set('apWho', 'Zelda Newperson'); set('apCar', 'Aetna'); set('apLine', 'ms'); set('apW', '2026-11-20');
          const r = { who: document.getElementById('apWhoNote').textContent, e: document.getElementById('apE').value, n: DATA.apps.items.length };
          document.getElementById('apSaveMore').click(); return r; });
        await until(n => DATA.apps.items.length === n + 1, more.n);
        const more2 = await page.evaluate(() => ({ open: !document.getElementById('apFormCard').hidden, who: document.getElementById('apWho').value, car: document.getElementById('apCar').value,
          f: document.getElementById('apLine').value, w: document.getElementById('apW').value, it: DATA.apps.items.find(i => i.name === 'Zelda Newperson') }));
        ok(/^A new client/.test(more.who) && more.e === '2026-12-01' && more2.open && more2.who === '' && more2.car === 'Aetna' && more2.f === 'ms' && more2.w === '2026-11-20' && more2.it && more2.it.new_client && more2.it.raw.nm === 'Zelda Newperson',
          `${at}: Save and add another saves a new client by name and keeps the carrier, line and day for the next one`);
        await page.evaluate(() => { document.querySelector('#apForm button[data-act="cancel"]').click(); if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(n => DATA.apps.items.length === n, more.n);
        ok(await apState() === ap0, `${at}: Undo takes it away`);
        // Not going ahead (withdrawn) on the longest overdue, then Undo
        const out = await page.evaluate(() => { const li = document.querySelector('#apList > .ap-row'), s = li.querySelector('select[data-act="out"]'), it = DATA.apps.items.find(i => i.id === li.dataset.id);
          s.value = 'withdrawn'; s.dispatchEvent(new Event('change', { bubbles: true })); return { id: it.id, gap: DATA.apps.totals.gap, mine: it.gap, chase: DATA.apps.totals.chase }; });
        await until(id => DATA.apps.items.find(i => i.id === id).status === 'out', out.id);
        const out2 = await page.evaluate(id => ({ gap: DATA.apps.totals.gap, chase: DATA.apps.totals.chase, row: !!document.querySelector(`#apList .ap-row[data-id="${id}"]`), seg: document.querySelector('#apShow button[data-k="chase"] .pq-n').textContent }), out.id);
        ok(Math.abs(out2.gap - (out.gap - out.mine)) < 0.005 && out2.chase === out.chase - 1 && !out2.row && out2.seg === String(out.chase - 1), `${at}: Not going ahead takes it off To chase and its ${out.mine} off the shortfall`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => DATA.apps.items.find(i => i.id === id).status === 'late', out.id);
        ok(await apState() === ap0, `${at}: Undo puts it back`);
        // Paid in full on a short one, then Undo
        const pf = await page.evaluate(() => { const it = DATA.apps.items.find(i => i.status === 'short'); document.querySelector(`#apList .ap-row[data-id="${it.id}"] button[data-act="ok"]`).click(); return { id: it.id, short: DATA.apps.totals.short }; });
        await until(id => DATA.apps.items.find(i => i.id === id).status === 'paid', pf.id);
        const pf2 = await page.evaluate(id => ({ it: DATA.apps.items.find(i => i.id === id), short: DATA.apps.totals.short, toast: document.getElementById('fuToastMsg').textContent }), pf.id);
        ok(pf2.it.ok && pf2.it.gap === 0 && pf2.short === pf.short - 1 && /accepted as paid in full\.$/.test(pf2.toast), `${at}: Paid in full accepts the payment (${pf2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => DATA.apps.items.find(i => i.id === id).status === 'short', pf.id);
        ok(await apState() === ap0, `${at}: Undo puts it back to paid short`);
        // Link to a policy: the one under a carrier name the statements don't use
        const lk = await page.evaluate(() => { apPick('all'); const it = DATA.apps.items.find(i => i.status === 'waiting' && i.maybe.length && i.typed_carrier === 'CVS Health');
          const s = document.querySelector(`#apList .ap-row[data-id="${it.id}"] select[data-act="link"]`); s.value = it.maybe[0].key; s.dispatchEvent(new Event('change', { bubbles: true }));
          return { id: it.id, carrier: it.maybe[0].carrier }; });
        await until(id => DATA.apps.items.find(i => i.id === id).status === 'paid', lk.id);
        const lk2 = await page.evaluate(id => { const it = DATA.apps.items.find(i => i.id === id), li = document.querySelector(`#apList .ap-row[data-id="${id}"]`);
          return { it, pill: li.querySelector('.rd-pill').textContent, unlink: !!li.querySelector('button[data-act="unlink"]') }; }, lk.id);
        ok(lk2.it.matched_by === 'hand' && lk2.it.carrier === lk.carrier && lk2.pill === 'Paid' && lk2.unlink, `${at}: Link to a policy marks it paid by ${lk.carrier}, with Unlink`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => DATA.apps.items.find(i => i.id === id).status === 'waiting', lk.id);
        ok(await apState() === ap0, `${at}: Undo unlinks it`);
        // Ask the carrier: a dispute filled in (an advance not paid, for the amount not paid)
        const rs = await page.evaluate(() => { apPick('chase'); const it = DATA.apps.items.find(i => i.status === 'late');
          document.querySelector(`#apList .ap-row[data-id="${it.id}"] button[data-act="raise"]`).click();
          const r = { view: document.querySelector('.view.active').id, car: document.getElementById('dpCarrier').value, kind: document.getElementById('dpKind').value, amt: Number(document.getElementById('dpAmount').value),
            note: document.getElementById('dpNoteIn').value, want: [it.carrier, it.gap] };
          dpCloseForm(); return r; });
        ok(rs.view === 'view-disputes' && rs.car === rs.want[0] && rs.kind === 'advance' && Math.abs(rs.amt - rs.want[1]) < 0.005 && /^Application written .*: no commission by /.test(rs.note),
          `${at}: Ask the carrier opens a dispute filled in (${rs.car}, advance not paid, ${rs.amt}: ${rs.note})`);
        // Home: the card lists what to chase; a line opens the list at its row
        const hm = await page.evaluate(() => { gotoView('welcome'); renderWelcome(); const box = document.getElementById('welAp');
          const a = box.querySelector('a.aph-go'), r = { shown: !box.hidden && !document.getElementById('welApLab').hidden, n: box.querySelectorAll('.sch-row').length, title: box.querySelector('h3').textContent, id: a.dataset.id };
          a.click(); const li = document.querySelector(`#apList .ap-row[data-id="${r.id}"]`);
          return Object.assign(r, { view: document.querySelector('.view.active').id, flash: !!li && li.classList.contains('jump-flash'), want: DATA.apps.home.title, rows: DATA.apps.home.rows.length }); });
        ok(hm.shown && hm.n === hm.rows && hm.title === hm.want && hm.view === 'view-apps' && hm.flash, `${at}: Home's card (${hm.title}) opens Applications at the row`);
      }
      // Keep in touch (#/touch; touch.js on the server): the week's birthdays and client anniversaries, today's first,
      // then the ones missed, then the days ahead; Copy message puts the row's message on the clipboard; Mark done
      // (a card) and Undo; a pasted list of birthdays matched to clients, with what's left out said, saved and undone;
      // one birthday (Feb 29) from Everyone; a message's wording saved and back to the defaults; Home's card opens the
      // list at its row; Not in touch and Everyone count right. Everything is undone, so the book ends as it began.
      if (book === 'demo') {
        page.touchState = JSON.parse(JSON.stringify(demo.DEMO_TOUCH));   // the page posts to /api/touch, answered here as server.js does
        const copied = () => page.evaluate(() => window.__copied || '');   // http: no navigator.clipboard, so the page copies from a selection
        const tcState = () => page.evaluate(() => JSON.stringify({ c: DATA.touch.clients.map(c => [c.id, c.b || null, c.history]), t: DATA.touch.templates }));
        const tc0 = await tcState();
        const t1 = await page.evaluate(() => {
          gotoView('touch'); tcPick('soon'); const mb = document.getElementById('tcMoreBar'); if (innerWidth < 641 && !mb.hidden) document.getElementById('tcMoreBtn').click();   // a phone starts with ten
          const D = DATA.touch, rows = [...document.querySelectorAll('#tcList > .tc-row')];
          const occ = rows.map(li => D.upcoming.find(o => o.id === li.dataset.id));
          const rk = o => o.in === 0 ? 0 : o.in < 0 ? 1 : 2;
          let sorted = true;
          for (let i = 1; i < occ.length; i++) { const a = occ[i - 1], b = occ[i];
            if (rk(a) > rk(b) || (rk(a) === rk(b) && (rk(a) === 1 ? a.in < b.in : a.in > b.in))) sorted = false; }
          const pills = rows.map(li => li.querySelector('.rd-pill').textContent.trim());
          return { active: document.querySelector('.view.active').id, n: rows.length, sorted, pills, ins: occ.map(o => o.in), kpis: document.querySelectorAll('#tcKpis .kpi').length,
            open: D.upcoming.filter(o => o.status === 'open' && o.in <= 30).length, seg: document.querySelector('#tcShow button[data-k="soon"] .pq-n').textContent,
            months: document.querySelectorAll('#tcMonths .tc-m').length, ids: rows.every(li => /^[a-f0-9]{12}$/.test(li.dataset.id)) };
        });
        const firstPast = t1.ins.findIndex(x => x < 0), firstAhead = t1.ins.findIndex(x => x > 0);
        ok(t1.active === 'view-touch' && t1.n > 10 && t1.kpis === 4 && t1.months === 12 && t1.ids, `${at}: #/touch lists ${t1.n} birthdays and anniversaries with four summary cards and the year ahead`);
        ok(t1.sorted && t1.pills[0] === 'Today' && firstPast > 0 && firstAhead > firstPast && t1.pills[firstPast] === 'Missed' && /^(Tomorrow|In \d+ days)$/.test(t1.pills[firstAhead]),
          `${at}: today's come first, then the missed ones, then the days ahead (${t1.pills.slice(0, firstAhead + 1).join(', ')})`);
        ok(t1.seg === String(t1.open), `${at}: Coming up counts the ${t1.open} still to do in the next 30 days`);
        // Copy message: the clipboard gets the row's message, filled in for that client
        const cp = await page.evaluate(() => { const li = document.querySelector('#tcList > .tc-row'); li.querySelector('button[data-act="copy"]').click();
          const o = DATA.touch.upcoming.find(x => x.id === li.dataset.id); return { msg: o.msg, first: DATA.touch.clients.find(c => c.id === o.cid).first }; });
        await until(() => /^Copied/.test(document.getElementById('fuToastMsg').textContent));
        const got = await copied(), toast1 = await page.evaluate(() => document.getElementById('fuToastMsg').textContent);
        ok(got === cp.msg && got.includes(cp.first) && !/[{}]/.test(got), `${at}: Copy message puts the row's message on the clipboard (${got.slice(0, 50)})`);
        ok(/^Copied the (birthday|anniversary) message for /.test(toast1), `${at}: and says so (${toast1})`);
        // Mark done (a card), then Undo
        const mk = await page.evaluate(() => { const o = DATA.touch.upcoming.find(x => x.status === 'open' && x.in === 0 && x.kind === 'birthday');
          const s = document.querySelector(`#tcList .tc-row[data-id="${o.id}"] select[data-act="mark"]`); s.value = 'card'; s.dispatchEvent(new Event('change', { bubbles: true })); return o.id; });
        await until(id => { const li = document.querySelector(`#tcList .tc-row[data-id="${id}"]`); return !!li && li.querySelector('.rd-pill').textContent === 'Card sent'; }, mk);
        const done = await page.evaluate(id => { const li = document.querySelector(`#tcList .tc-row[data-id="${id}"]`), o = DATA.touch.upcoming.find(x => x.id === id);
          return { pill: li.querySelector('.rd-pill').textContent.trim(), st: o.status, via: o.done && o.done.v, notDone: !!li.querySelector('button[data-act="unmark"]'), mark: !!li.querySelector('select[data-act="mark"]'),
            toast: document.getElementById('fuToastMsg').textContent }; }, mk);
        ok(done.pill === 'Card sent' && done.st === 'done' && done.via === 'card' && done.notDone && !done.mark, `${at}: Mark done: card sent marks the birthday (${done.pill}; ${done.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => { const o = DATA.touch.upcoming.find(x => x.id === id); return !!o && o.status === 'open' && !!document.querySelector(`#tcList .tc-row[data-id="${id}"] select[data-act="mark"]`); }, mk);
        ok(await tcState() === tc0, `${at}: Undo puts the birthday back to do`);
        // Paste a list: two clients without a birthday, one name that's no client, one line with no date
        const ps = await page.evaluate(() => {
          const C = DATA.touch.clients, ix = tcIndex(C);
          const free = C.filter(c => !c.b && tcFind(ix, c.name).length === 1).slice(0, 2);
          document.getElementById('tcPasteBtn').click();
          const ta = document.getElementById('tcPasteIn');
          ta.value = [`${free[0].name}\t3/14/1951`, `${free[1].client}, July 4`, 'Nobody Atall 5/5/1950', 'just a note'].join('\n');
          document.getElementById('tcPasteForm').requestSubmit();
          return { ids: free.map(c => c.id), open: !document.getElementById('tcPasteCard').hidden, sum: document.getElementById('tcPvSum').textContent,
            rows: document.querySelectorAll('#tcPvList li').length, miss: document.querySelectorAll('#tcPvList li.miss').length, save: document.getElementById('tcPvSave').textContent };
        });
        ok(ps.open && ps.sum === '2 to add. Left out: 1 not matched to a client, 1 with no birthday or phone number we could read.' && ps.rows === 4 && ps.miss === 2 && ps.save === 'Save 2 birthdays',
          `${at}: a pasted list is matched to clients and says what's left out (${ps.sum})`);
        await page.evaluate(() => document.getElementById('tcPvSave').click());
        await until(ids => DATA.touch.clients.filter(c => ids.includes(c.id) && c.b).length === 2, ps.ids);
        const pv = await page.evaluate(ids => ({ b: ids.map(id => DATA.touch.clients.find(c => c.id === id).b), card: document.getElementById('tcPasteCard').hidden, toast: document.getElementById('fuToastMsg').textContent }), ps.ids);
        ok(pv.b.join() === '03-14,07-04' && pv.card && pv.toast === '2 birthdays saved.', `${at}: Save adds both birthdays (${pv.b}) and closes the list`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(ids => DATA.touch.clients.filter(c => ids.includes(c.id) && c.b).length === 0, ps.ids);
        ok(await tcState() === tc0, `${at}: Undo takes the pasted birthdays away again`);
        // One birthday from Everyone: Feb 29
        const bd = await page.evaluate(() => {
          document.querySelector('#tcShow button[data-k="all"]').click();
          const btn = [...document.querySelectorAll('#tcList button[data-act="bday"]')].find(b => b.textContent === 'Add birthday'); btn.click();
          const mo = document.getElementById('tcMonth'); mo.value = '02'; mo.dispatchEvent(new Event('change', { bubbles: true }));
          const days = document.getElementById('tcDay').options.length; document.getElementById('tcDay').value = '29';
          const r = { id: btn.dataset.id, days, open: !document.getElementById('tcFormCard').hidden, title: document.getElementById('tcFormTitle').textContent };
          document.getElementById('tcForm').requestSubmit(); return r;
        });
        await until(id => (DATA.touch.clients.find(c => c.id === id) || {}).b === '02-29', bd.id);
        const bd2 = await page.evaluate(id => ({ b: DATA.touch.clients.find(c => c.id === id).b, card: document.getElementById('tcFormCard').hidden, toast: document.getElementById('fuToastMsg').textContent,
          btn: document.querySelector(`#tcList .tc-row[data-id="${id}"] button[data-act="bday"]`).textContent }), bd.id);
        ok(bd.open && /^What to know: /.test(bd.title) && bd.days === 29 && bd2.b === '02-29' && bd2.card && /birthday: Feb 29\.$/.test(bd2.toast) && bd2.btn === 'Birthday',
          `${at}: Add birthday on Everyone saves Feb 29 (${bd2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => !(DATA.touch.clients.find(c => c.id === id) || {}).b, bd.id);
        ok(await tcState() === tc0, `${at}: Undo takes it away`);
        // Add phone on Everyone: a number without an area code is refused on the page; a good one is saved as its digits and
        // the row shows it (Text and Call on a phone, the message written in); the birthday stays; Undo takes it off
        const ph = await page.evaluate(() => {
          document.querySelector('#tcShow button[data-k="all"]').click();
          const btn = document.querySelector('#tcList button[data-act="phone"]'); btn.click();
          const c = DATA.touch.clients.find(x => x.id === btn.dataset.id);
          const r = { id: btn.dataset.id, b: c.b || null, open: !document.getElementById('tcFormCard').hidden, month: document.getElementById('tcMonth').value, day: document.getElementById('tcDay').disabled };
          document.getElementById('tcPhone').value = '555-0188'; document.getElementById('tcForm').requestSubmit();
          r.bad = document.getElementById('tcMsg').textContent;
          document.getElementById('tcPhone').value = '720.555.0188'; document.getElementById('tcForm').requestSubmit();
          return r;
        });
        await until(id => (DATA.touch.clients.find(c => c.id === id) || {}).phone === '7205550188', ph.id);
        const ph2 = await page.evaluate(id => { const c = DATA.touch.clients.find(x => x.id === id), li = document.querySelector(`#tcList .tc-row[data-id="${id}"]`);
          return { b: c.b || null, num: li.querySelector('.tc-num').textContent, txt: li.querySelector('a.tc-txt').getAttribute('href'), call: li.querySelector('a.tc-call').getAttribute('href'), msg: c.msg_checkin,
            add: !!li.querySelector('button[data-act="phone"]'), card: document.getElementById('tcFormCard').hidden, toast: document.getElementById('fuToastMsg').textContent }; }, ph.id);
        ok(ph.open && ph.month === (ph.b ? ph.b.slice(0, 2) : '') && ph.day === !ph.b && ph.bad === 'A phone number is 10 digits, with the area code.', `${at}: Add phone opens at the number, the birthday as on file (${ph.month || 'none'}); a number without an area code is refused (${ph.bad})`);
        ok(ph2.b === ph.b && ph2.num === '(720) 555-0188' && ph2.txt === 'sms:+17205550188?&body=' + encodeURIComponent(ph2.msg) && ph2.call === 'tel:+17205550188' && !ph2.add && ph2.card && /phone: \(720\) 555-0188\.$/.test(ph2.toast),
          `${at}: the number is saved and the row can text (the check-in written in) or call it (${ph2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => !(DATA.touch.clients.find(c => c.id === id) || {}).phone, ph.id);
        ok(await tcState() === tc0, `${at}: Undo takes the number off`);
        // Home: the week's birthdays with a number on file have Text beside them (the message written in); the rest don't
        const tchm = await page.evaluate(() => { const H = DATA.touch.home; if (!H) return null;
          // some weeks everyone on the list has a number: take the last one's away for this check
          const last = H.rows[H.rows.length - 1], sms = last.sms; if (H.rows.length > 1 && H.rows.every(r => r.sms)) last.sms = null; if (typeof renderTcHome === 'function') renderTcHome();
          const lis = [...document.querySelectorAll('#welTc .tch-row')];
          const out = { n: lis.length, rows: H.rows.length, ok: lis.every((li, i) => { const a = li.querySelector('a.tch-txt'); return H.rows[i].sms ? !!a && a.getAttribute('href') === H.rows[i].sms : !a; }),
            withTxt: lis.filter(li => li.querySelector('a.tch-txt')).length };
          last.sms = sms; if (typeof renderTcHome === 'function') renderTcHome(); return out; });
        ok(tchm && tchm.n === tchm.rows && tchm.ok && tchm.withTxt >= 1 && tchm.withTxt < tchm.n, `${at}: Home's week has Text on the ${tchm && tchm.withTxt} with a number, none on the rest`);
        // Tapping Text or Call logs the touch (the phone opens the link; here the link is stopped): an open birthday is
        // marked texted, a client not in touch gets a call logged, Home's Text marks its birthday; Undo takes each back
        await page.evaluate(() => { window.__stopTel = e => { if (e.target.closest && e.target.closest('a.tc-txt, a.tc-call, a.tch-txt')) e.preventDefault(); }; window.addEventListener('click', window.__stopTel); gotoView('touch'); tcPick('soon'); });
        const tx = await page.evaluate(() => { const o = DATA.touch.upcoming.find(x => x.status === 'open' && x.tel && x.in >= 0);
          document.querySelector(`#tcList .tc-row[data-id="${o.id}"] a.tc-txt`).click(); return o.id; });
        await until(id => { const o = DATA.touch.upcoming.find(x => x.id === id); return !!o && o.status === 'done'; }, tx);
        const tx2 = await page.evaluate(id => { const o = DATA.touch.upcoming.find(x => x.id === id); return { v: o.done.v, toast: document.getElementById('fuToastMsg').textContent }; }, tx);
        ok(tx2.v === 'text' && /: texted\.$/.test(tx2.toast), `${at}: Text on a birthday marks it texted (${tx2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => { const o = DATA.touch.upcoming.find(x => x.id === id); return !!o && o.status === 'open'; }, tx);
        ok(await tcState() === tc0, `${at}: Undo puts it back to do`);
        const cl = await page.evaluate(() => { tcPick('quiet'); _tcAll = true; renderTouch(); const c = DATA.touch.clients.find(x => x.quiet && x.tel && document.querySelector(`#tcList .tc-row[data-id="${x.id}"]`));
          const n = (c.history || []).length; document.querySelector(`#tcList .tc-row[data-id="${c.id}"] a.tc-call`).click(); return { id: c.id, n }; });
        await until(x => (DATA.touch.clients.find(c => c.id === x.id).history || []).length === x.n + 1, cl);
        const cl2 = await page.evaluate(id => { const h = DATA.touch.clients.find(c => c.id === id).history[0]; return { k: h.k, v: h.v, toast: document.getElementById('fuToastMsg').textContent }; }, cl.id);
        ok(cl2.k === 'checkin' && cl2.v === 'call' && /: call logged\.$/.test(cl2.toast), `${at}: Call on a client not in touch logs a check-in call (${cl2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(x => (DATA.touch.clients.find(c => c.id === x.id).history || []).length === x.n, cl);
        ok(await tcState() === tc0, `${at}: Undo takes the call off`);
        const hx = await page.evaluate(() => { const H = DATA.touch.home, r = H.rows.find(x => x.sms); renderTcHome();
          const li = [...document.querySelectorAll('#welTc .tch-row')].find(l => l.querySelector('a.tch-go').dataset.id === r.id); li.querySelector('a.tch-txt').click(); return r.id; });
        await until(id => { const o = DATA.touch.upcoming.find(x => x.id === id); return !!o && o.status === 'done' && o.done.v === 'text'; }, hx);
        ok(true, `${at}: Home's Text marks that birthday texted`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(id => { const o = DATA.touch.upcoming.find(x => x.id === id); return !!o && o.status === 'open'; }, hx);
        ok(await tcState() === tc0, `${at}: and Undo puts it back`);
        // Med Supp windows: its button only when there is one, a row for each with what it allows, and the CSV the same
        const mw = await page.evaluate(() => { const D = DATA.touch, was = D.windows, b = document.querySelector('#tcShow button[data-k="win"]'), P = D.clients.filter(c => c.tel).slice(0, 2), out = {};
          const base = { letter: false, own: false, note: '', msg: 'Hi, until March 1 you can change your plan.', residual_year: 120, tel: P[0].tel, sms: P[0].sms, phone_fmt: P[0].phone_fmt };
          D.windows = []; tcPick('win'); out.none = [b.hidden, _tcShow]; out.real = was.every(w => P.length && D.clients.some(c => c.id === w.cid && c.lines.includes('Med Supp')));
          D.windows = [Object.assign({}, base, { cid: P[0].id, client: P[0].client, state: 'Idaho', opens: '2026-12-01', closes: '2027-02-01', open: true, in: 0, left: 9 }), Object.assign({}, base, { cid: P[1].id, client: P[1].client, state: 'Illinois', own: true, note: 'ages 65 to 75', opens: '2027-01-05', closes: '2027-02-18', open: false, in: 8, left: 52 })];
          tcPick('win'); const L = [...document.querySelectorAll('#tcList .tc-row')]; out.rows = L.map(r => [r.querySelector('.rd-pill').textContent, r.querySelector('.tc-sub').textContent.replace(/\u00a0/g, ' '), r.querySelector('.tc-key').innerText.replace(/\s+/g, ' ').trim()]); out.count = b.querySelector('.pq-n').textContent; out.shown = !b.hidden;
          out.csv = touchCsvRows(D).rows.map(r => r.slice(2, 8)); out.high = new Set(L.map(r => Math.round(r.offsetHeight))).size; out.past = L.some(r => r.getBoundingClientRect().right > innerWidth + 1); D.windows = was; return out; });
        assert.deepStrictEqual([mw.none, mw.real, mw.shown, mw.count, mw.high, mw.past], [[true, 'soon'], true, true, '2', 1, false], `${at}: the Med Supp windows list comes and goes with its clients`);
        assert.deepStrictEqual(mw.rows, [['Open now', 'Idaho \u00b7 since Dec 1 \u00b7 same or less, any insurer', 'Closes Feb 1 in 9 days'], ['In 8 days', 'Illinois \u00b7 until Feb 18 \u00b7 same or less, own insurer, ages 65 to 75', 'Opens Jan 5 in 8 days']], `${at}: when, and what they may change to`);
        ok(mw.csv[0].join() === 'Idaho,2026-12-01,2027-02-01,Any,Same or fewer benefits,' && mw.csv[1][3] === 'Their own', `${at}: and in the CSV`);
        await page.evaluate(() => { window.removeEventListener('click', window.__stopTel); _tcAll = false; tcPick('soon'); });
        // Call / Text on the other pages, from the numbers kept here: the client page (or Add a phone number), Annual
        // reviews and Follow-ups; every link is that client's own number
        const ot = await page.evaluate(() => {
          const R = DATA.touch.reach, tels = new Set(Object.values(R).map(r => r.tel)), names = Object.keys(R);
          const with1 = names.find(n => (DATA.clients.list || []).some(c => c.client === n));
          openClient(with1); const cp = { num: (document.querySelector('#cliReach .tc-num') || {}).textContent, want: R[with1].phone_fmt, call: (document.querySelector('#cliReach a.tc-call') || { getAttribute: () => '' }).getAttribute('href') === R[with1].tel };
          const none = DATA.touch.clients.find(c => !R[c.client]); if (none) openClient(none.client);
          cp.add = none ? !!document.querySelector('#cliReach button.tc-cli-add') && !document.querySelector('#cliReach .tc-num') : true;
          gotoView('reviews'); if (typeof renderReviews === 'function') renderReviews();
          const rv = [...document.querySelectorAll('#view-reviews a.tc-call')].map(a => a.getAttribute('href'));
          gotoView('followups'); if (typeof renderFollowups === 'function') renderFollowups();
          const fu = [...document.querySelectorAll('#view-followups a.tc-call')].map(a => a.getAttribute('href'));
          return { cp, rv: rv.length, rvOk: rv.every(h => tels.has(h)), fu: fu.length, fuOk: fu.every(h => tels.has(h)) };
        });
        ok(ot.cp.num === ot.cp.want && ot.cp.call && ot.cp.add, `${at}: the client page shows the number with Call and Text (${ot.cp.num}), or Add a phone number`);
        ok(ot.rv > 0 && ot.rvOk && ot.fu > 0 && ot.fuOk, `${at}: Annual reviews (${ot.rv}) and Follow-ups (${ot.fu}) call each client's own number`);
        // Call mode (the CALL MODE block, the same in both apps): the Follow-ups button counts the calls with a number;
        // one client at a time with their own number on Call; Reached marks their follow-ups done, No answer snoozes
        // them to tomorrow, Back puts each back exactly; Skip to the end says what you got through; Close leaves no trace
        const fuState = () => page.evaluate(() => fuItems().map(i => i.id + ':' + i.status + ':' + (i.until || '')).join('|'));
        const fu0 = await fuState(), tcCm0 = await tcState();
        const cm = await page.evaluate(() => { gotoView('followups'); renderFollowups(); const b = document.getElementById('cmStartBtn'), q = cmQueue(fuItems(), tcReachOf);
          const bad = q.calls.filter(c => c.tel !== tcReachOf(c.client).tel || c.items.some(i => i.status !== 'open' || i.kind === 'prospect' || i.client !== c.client)).length;
          const once = new Set(q.calls.map(c => c.client)).size === q.calls.length;
          b.click(); const bg = document.getElementById('cmBg'), dial = bg && [...bg.querySelectorAll('.cm-call, .cm-num')].find(e => e.getClientRects().length), r = dial && dial.getBoundingClientRect();
          return { shown: !b.hidden, n: +b.querySelector('.cm-n').textContent, calls: q.calls.length, bad, once, open: !!bg && document.body.classList.contains('cm-on'),
            step: bg && bg.querySelector('.cm-step').textContent, who: bg && bg.querySelector('.cm-who').textContent, first: q.calls[0].client, said: new DOMParser().parseFromString(titleize(q.calls[0].client), 'text/html').body.textContent,
            tel: bg && bg.querySelector('a.cm-call').getAttribute('href') === q.calls[0].tel, h: r ? r.height : 0, dial: dial ? dial.className + ':' + dial.textContent : '',
            ids0: q.calls[0].ids, ids1: q.calls[1] ? q.calls[1].ids : [], th0: ((DATA.touch.clients.find(c => c.client === q.calls[0].client) || {}).history || []).length }; });
        ok(cm.shown && cm.n === cm.calls && cm.calls > 1 && !cm.bad && cm.once, `${at}: Call mode counts ${cm.calls} calls, one per client, each open and not a prospect, with their own number`);
        ok(cm.open && cm.step === `1 of ${cm.calls}` && cm.who === cm.said && cm.tel && cm.h >= 48, `${at}: it opens on ${cm.first} (${cm.step}) with a big Call button on their number`);
        ok(width < 500 ? /^btn cm-call:/.test(cm.dial) : /^cm-num:Call from your phone/.test(cm.dial), `${at}: ${width < 500 ? 'a touch screen gets the Call link' : 'a computer shows the number to dial from the phone (no tel: link to ask which app)'}: ${cm.dial}`);
        const st = (ids) => page.evaluate(ids => ids.map(id => { const i = fuItems().find(x => x.id === id); return i.status + ':' + (i.until || ''); }), ids);
        const tmw = await page.evaluate(() => { const t = typeof fuToday === 'function' ? fuToday() : isoToday(); return new Date(Date.parse(t + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10); });
        await page.fill('#cmNote', 'Wants a <b>dental</b> quote');
        await page.click('#cmBg [data-out="reached"]');
        await until(ids => ids.every(id => fuItems().find(x => x.id === id).status === 'done') && /^2 of /.test(document.querySelector('#cmBg .cm-step').textContent), cm.ids0);
        ok((await page.textContent('#cmBg .cm-tally')) === '1 call: 1 reached', `${at}: Reached marks ${cm.first}'s ${cm.ids0.length} follow-up(s) done and the next client comes up`);
        await until(x => ((DATA.touch.clients.find(c => c.client === x.n) || {}).history || []).length === x.h + 1, { n: cm.first, h: cm.th0 });
        const cmT = await page.evaluate(n => { const c = DATA.touch.clients.find(x => x.client === n) || {}, h = c.history || [];
          const box = document.createElement('div'); box.innerHTML = tcNoteHtml(c); return { v: h[0] && h[0].v, n: h[0] && h[0].n, shown: box.textContent, html: box.innerHTML, cli: tcClientReach(n).includes('tc-note') }; }, cm.first);
        ok(cmT.v === 'call' && cmT.n === 'Wants a b dental /b quote', `${at}: and Keep in touch logs the call with ${cm.first}, with the note (no markup): ${cmT.n}`);
        ok(/: “Wants a b dental \/b quote”$/.test(cmT.shown) && !/<b>/.test(cmT.html) && cmT.cli, `${at}: the note shows on their Keep in touch row and their page: ${cmT.shown}`);
        await page.click('#cmBg [data-out="noanswer"]');
        await until(ids => ids.every(id => fuItems().find(x => x.id === id).status === 'snoozed'), cm.ids1);
        ok((await st(cm.ids1)).every(s => s === 'snoozed:' + tmw) && (await page.textContent('#cmBg .cm-tally')) === '2 calls: 1 reached, 1 no answer', `${at}: No answer snoozes them to tomorrow (${tmw})`);
        await page.click('#cmBg [data-cm="back"]');
        await until(ids => ids.every(id => fuItems().find(x => x.id === id).status === 'open') && /^2 of /.test(document.querySelector('#cmBg .cm-step').textContent), cm.ids1);
        await page.click('#cmBg [data-cm="back"]');
        await until(ids => ids.every(id => fuItems().find(x => x.id === id).status === 'open') && /^1 of /.test(document.querySelector('#cmBg .cm-step').textContent), cm.ids0);
        await until(s => JSON.stringify({ c: DATA.touch.clients.map(c => [c.id, c.b || null, c.history]), t: DATA.touch.templates }) === s, tcCm0);
        ok(await fuState() === fu0 && await tcState() === tcCm0, `${at}: Back twice puts both clients' follow-ups (and the call logged in Keep in touch) back exactly as they were`);
        const end = await page.evaluate(() => { let k = 0; while (document.querySelector('#cmBg [data-out="skip"]') && k < 500) { document.querySelector('#cmBg [data-out="skip"]').click(); k++; }
          const bg = document.getElementById('cmBg'); return { k, who: bg.querySelector('.cm-who').textContent, why: bg.querySelector('.cm-why').textContent, step: bg.querySelector('.cm-step').textContent }; });
        ok(end.k === cm.calls && end.who === 'That’s the list' && end.why === `No calls yet · ${cm.calls} skipped.` && end.step === '', `${at}: Skip through all ${end.k}: "${end.why}"`);
        ok(await fuState() === fu0, `${at}: skipping marks nothing`);
        await page.click('#cmBg .cm-x');
        ok(await page.evaluate(() => !document.getElementById('cmBg') && !document.body.classList.contains('cm-on')), `${at}: Close takes Call mode away`);
        // Home's "clients to call" card: on a phone it opens Call mode straight away; on a computer it opens the list
        const hc = await page.evaluate(() => { gotoView('welcome'); renderWelcome(); const c = [...document.querySelectorAll('#welMoney .hubcard')].find(x => / to call/.test(x.textContent));
          if (!c) return null; const cm = c.dataset.cm === 'start'; c.click(); const r = { cm, open: !!document.getElementById('cmBg'), view: document.querySelector('.view.active').id, d: c.querySelector('.hc-d').textContent };
          if (r.open) cmClose(); return r; });
        ok(hc && (width < 500 ? hc.cm && hc.open && /Call mode/.test(hc.d) : !hc.cm && !hc.open && hc.view === 'view-followups'), `${at}: Home's call card ${width < 500 ? 'opens Call mode' : 'opens the list'} (${JSON.stringify(hc)})`);
        ok(await fuState() === fu0, `${at}: opening it marks nothing`);
        // Call mode for Annual reviews and Turning 65: each page's button counts who to call now; a booked review asks for the
        // day first; an appointment and no answer save on the person; Back puts every one back exactly as it was
        const cmSt = () => page.evaluate(() => JSON.stringify([DATA.reviews.clients.map(c => [c.id, c.status, c.on, c.history]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), DATA.t65.people.map(p => [p.id, t6Raw(p)]), ((DATA.todos || {}).items || []).filter(t => t.appt).length]));
        const cmS0 = await cmSt();
        for (const [src, view, one, two] of [['reviews', 'reviews', 'booked', 'voicemail'], ['t65', 't65', 'appt', 'noanswer']]) {
          const o = await page.evaluate(([src, view]) => { gotoView(view); const b = document.querySelector(`#view-${view} .cm-start`), q = CM_SRC[src].queue(); b.scrollIntoView(); b.click();
            const bg = document.getElementById('cmBg'), W = document.documentElement.clientWidth;
            return { shown: !b.hidden, n: +b.querySelector('.cm-n').textContent, calls: q.calls.length, who: bg && bg.querySelector('.cm-who').textContent, first: q.calls[0] && q.calls[0].client, said: q.calls[0] && new DOMParser().parseFromString(titleize(q.calls[0].client), 'text/html').body.textContent, title: bg && bg.querySelector('.cm-top b').textContent,
              tel: bg && bg.querySelector('a.cm-call').getAttribute('href') === q.calls[0].tel, out: [...bg.querySelectorAll('*')].filter(e => e.getClientRects().length).filter(e => { const r = e.getBoundingClientRect(); return r.right > W + 1 || r.left < -1; }).map(e => e.className + ':' + Math.round(e.getBoundingClientRect().right)),
              small: [...bg.querySelectorAll('button,a.btn')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 36).map(e => e.textContent.trim()) }; }, [src, view]);
          ok(o.shown && o.n === o.calls && o.calls >= 2 && o.who === o.said && o.tel, `${at}: ${o.title}: ${o.calls} to call, opening on ${o.first} with their number (${JSON.stringify(o)})`);
          ok(!o.out.length && !o.small.length, `${at}: ${o.title} fits the screen, with buttons big enough to tap: ${o.out} ${o.small}`);
          await page.click(`#cmBg [data-out="${one}"]`);
          {
            ok(await page.evaluate(() => /day of the (?:review|appointment)/.test(document.getElementById('cmBg').textContent) && !!document.getElementById('cmOn').value && !document.querySelector('#cmBg [data-out]')), `${at}: Booked and Appointment set ask for the day first`);
            await page.click('#cmBg [data-cm="save"]');
          }
          await until(() => /^2 of /.test(document.querySelector('#cmBg .cm-step').textContent));
          await page.click(`#cmBg [data-out="${two}"]`);
          await until(k => document.querySelector('#cmBg .cm-step').textContent === (k > 2 ? `3 of ${k}` : ''), o.calls);
          const m = await page.evaluate(src => { const c = CM.calls; return { tally: document.querySelector('#cmBg .cm-tally').textContent,
            st: src === 'reviews' ? c.slice(0, 2).map(x => { const r = DATA.reviews.clients.find(y => y.id === x.rv.id); return r.status + (r.on ? '@' + (Date.parse(r.on) - Date.parse(isoToday())) / 864e5 : ''); })
              : c.slice(0, 2).map(x => { const r = DATA.t65.people.find(y => y.id === x.t6.id); return r.stage + (r.again ? '@' + (Date.parse(r.again) - Date.parse(isoToday())) / 864e5 : ''); }) }; }, src);
          ok(src === 'reviews' ? m.st.join() === 'booked@7,tried' && m.tally === '2 calls: 1 booked, 1 voicemail' : /^appt,\w+@1$/.test(m.st.join()) && m.tally === '2 calls: 1 appointment, 1 no answer', `${at}: ${o.title}: both saved (${m.st}; ${m.tally})`);
          await page.click('#cmBg [data-cm="back"]');
          await until(() => /^2 of /.test(document.querySelector('#cmBg .cm-step').textContent));
          await page.click('#cmBg [data-cm="back"]');
          await until(() => /^1 of /.test(document.querySelector('#cmBg .cm-step').textContent));
          ok(await cmSt() === cmS0, `${at}: ${o.title}: Back twice puts both back exactly as they were`);
          await page.click('#cmBg .cm-x');
        }
        const navInk = await page.evaluate(() => { gotoView('welcome'); return [...new Set([...document.querySelectorAll('#nav a[data-view]:not(.active)')].map(a => { a.style.transition = 'none'; const c = getComputedStyle(a).color; a.style.transition = ''; return c; }))]; });
        ok(navInk.length === 1, `${at}: every page in the menu is the same color, opened before or not (${navInk})`);
        // Your pages at the top of the menu: the most opened pages show; Choose stars a page (up to five) without opening it;
        // tapping one opens it, marks it, and leaves the menu's own groups as they were
        const np = await page.evaluate(phone => {
          for (const k of ['NavUse', 'NavPins']) localStorage.removeItem(APP_TAG + k); _npShown = npFresh(); npRender();
          for (const v of ['policies', 'touch', 'policies', 'welcome', 'touch', 'policies']) gotoView(v);
          const N = document.getElementById('nav'), list = () => [...N.querySelectorAll('#navPins a[data-np]')].map(a => a.dataset.np);
          const r = { grown: list() }; _npShown = npFresh(); npRender(); r.used = list(); r.on = (N.querySelector('#navPins a.on') || { dataset: {} }).dataset.np;
          if (phone) toggleNav(); return r; }, width < 500);
        ok(np.grown.join() === 'policies,touch' && np.used.join() === 'policies,touch' && np.on === 'policies', `${at}: Your pages: the two opened most, the one you're on marked (${JSON.stringify(np)})`);
        await page.waitForTimeout(350);
        await page.click('#navPins [data-npa="edit"]');
        await page.click('#nav a[data-view="yearend"]'); await page.click('#nav a[data-view="touch"]');
        const np2 = await page.evaluate(() => { const N = document.getElementById('nav'), W = N.getBoundingClientRect().right; return { view: document.querySelector('.view.active').id, list: [...N.querySelectorAll('#navPins a[data-np]')].map(a => a.dataset.np),
          star: N.querySelector('a[data-view="yearend"]').getAttribute('aria-checked'), fits: [...N.querySelectorAll('#navPins *')].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().right <= W + 1) }; });
        ok(np2.view === 'view-policies' && np2.list.join() === 'yearend,policies' && np2.star === 'true' && np2.fits, `${at}: Choose keeps Year-End first and takes Keep in touch off, opening nothing (${JSON.stringify(np2)})`);
        await page.click('#navPins [data-npa="edit"]');
        await page.click('#navPins a[data-np="yearend"]');
        const np3 = await page.evaluate(() => { const r = { view: document.querySelector('.view.active').id, hash: location.hash, on: document.querySelector('#navPins a.on').dataset.np, open: [...document.querySelectorAll('#nav .navgroup:not(.collapsed)')].map(g => g.dataset.group).join(),
          drawer: document.body.classList.contains('nav-open'), role: document.querySelector('#nav a[data-view="yearend"]').getAttribute('role') };
          for (const k of ['NavUse', 'NavPins']) localStorage.removeItem(APP_TAG + k); _npShown = npFresh(); npRender(); return r; });
        ok(np3.view === 'view-yearend' && np3.hash === '#/yearend' && np3.on === 'yearend' && np3.open === 'book' && !np3.drawer && np3.role === 'link', `${at}: a pinned page opens in one tap, the groups below stay put (${JSON.stringify(np3)})`);
        // The messages: a new birthday wording shows an example as you type, fills every birthday's message once saved
        const tp = await page.evaluate(() => { const t = document.getElementById('tcTplBirthday'); t.value = 'Happy birthday, {first}! Thinking of you today.';
          t.dispatchEvent(new Event('input', { bubbles: true })); const eg = document.getElementById('tcEgBirthday').textContent; document.getElementById('tcTplForm').requestSubmit(); return eg; });
        await until(() => DATA.touch.templates.birthday === 'Happy birthday, {first}! Thinking of you today.');
        const tp2 = await page.evaluate(() => { const bs = DATA.touch.upcoming.filter(o => o.kind === 'birthday');
          return { all: bs.every(o => o.msg === `Happy birthday, ${DATA.touch.clients.find(c => c.id === o.cid).first}! Thinking of you today.`), n: bs.length, toast: document.getElementById('fuToastMsg').textContent }; });
        ok(tp === 'For example: Happy birthday, Alice! Thinking of you today.' && tp2.all && tp2.n > 5 && tp2.toast === '1 message saved.', `${at}: a new birthday message fills in for all ${tp2.n} birthdays (${tp})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(() => DATA.touch.templates.birthday === DATA.touch.default_templates.birthday && document.getElementById('tcTplBirthday').value === DATA.touch.default_templates.birthday);
        ok(await tcState() === tc0, `${at}: Undo puts the old wording back`);
        const rs = await page.evaluate(() => { const was = DATA.touch.templates.anniv !== DATA.touch.default_templates.anniv; document.querySelector('#view-touch button[data-act="tpl-reset"]').click(); return was; });
        await until(() => DATA.touch.templates.anniv === DATA.touch.default_templates.anniv);
        const rs2 = await page.evaluate(() => ({ ta: document.getElementById('tcTplAnniv').value === DATA.touch.default_templates.anniv, toast: document.getElementById('fuToastMsg').textContent }));
        ok(rs && rs2.ta && rs2.toast === 'Messages back to the defaults.', `${at}: Back to the defaults resets the anniversary wording (${rs2.toast})`);
        await page.evaluate(() => { if (typeof _fuUndo === 'function') _fuUndo(); });
        await until(() => DATA.touch.templates.anniv !== DATA.touch.default_templates.anniv && document.getElementById('tcFormCard') && /Undone/.test(document.getElementById('fuToastMsg').textContent));
        ok(await tcState() === tc0, `${at}: Undo brings the agent's own wording back`);
        // Home's card: a line opens the list at its row
        const hm = await page.evaluate(() => { gotoView('welcome'); renderWelcome();
          const card = document.getElementById('welTc'), a = card.querySelector('a.tch-go'); const r = { shown: !card.hidden && card.getClientRects().length > 0, rows: card.querySelectorAll('a.tch-go').length, id: a.dataset.id, head: card.querySelector('h3').textContent };
          a.click(); const li = document.querySelector(`#tcList .tc-row[data-id="${r.id}"]`);
          r.active = document.querySelector('.view.active').id; r.row = !!li; r.flash = !!li && li.classList.contains('jump-flash'); r.win = document.getElementById('tcWin').value; return r; });
        ok(hm.shown && hm.rows >= 1 && hm.rows <= 4 && /this week/.test(hm.head) && hm.active === 'view-touch' && hm.row && hm.flash && hm.win === '90',
          `${at}: Home's Keep in touch card (${hm.head}) opens the list at its row`);
        // Not in touch and Everyone
        const tabs = await page.evaluate(() => { const T = DATA.touch.totals, n = () => document.querySelectorAll('#tcList > .tc-row').length;
          document.querySelector('#tcShow button[data-k="quiet"]').click(); if (innerWidth < 641 && !document.getElementById('tcMoreBar').hidden) document.getElementById('tcMoreBtn').click();
          const q = { n: n(), seg: document.querySelector('#tcShow button[data-k="quiet"] .pq-n').textContent, pills: [...document.querySelectorAll('#tcList > .tc-row .rd-pill')].every(p => p.textContent.trim() === 'Not in touch'),
            res: [...document.querySelectorAll('#tcList > .tc-row')].map(li => DATA.touch.clients.find(c => c.id === li.dataset.id).residual_year) };
          document.querySelector('#tcShow button[data-k="all"]').click();
          const a = { n: n(), more: !document.getElementById('tcMoreBar').hidden && document.getElementById('tcMoreBtn').textContent };
          document.getElementById('tcMoreBtn').click(); a.all = n();
          tcPick('soon'); _tcWin = 30; renderTouch();
          return { T: { quiet: T.quiet, clients: T.clients }, q, a }; });
        ok(tabs.q.n === tabs.T.quiet && tabs.q.seg === String(tabs.T.quiet) && tabs.q.pills && tabs.q.res.every((v, i) => !i || v <= tabs.q.res[i - 1]),
          `${at}: Not in touch lists the ${tabs.T.quiet} clients not reached in a year, the most residual first`);
        ok(tabs.a.n === Math.min(width < 641 ? 10 : 20, tabs.T.clients) && tabs.a.more === `Show all ${tabs.T.clients}` && tabs.a.all === tabs.T.clients, `${at}: Everyone lists ${tabs.a.n}, then all ${tabs.T.clients}`);
        ok(await tcState() === tc0, `${at}: Keep in touch ends as it began`);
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
      if (book === 'demo') {   // long tables: a phone starts with 30 rows (each is a card), a desktop with 300; the rest is a tap away
        const long = await page.evaluate(() => { const out = {}, n = id => document.querySelectorAll(id + ' tbody tr:not(.tot)').length, page = innerWidth <= 640 ? 30 : 300;
          for (const [v, w, id, all] of [['policies', 'pol', '#polTable', DATA.policies.length], ['clients', 'cli', '#cliTable', DATA.clients.list.length], ['downline', 'dl', '#dlPolTable', DATA.downline.policies.length]]) {
            const start = v !== 'downline' ? page : page === 30 ? 10 : 25, step = v === 'downline' && page > 30 ? 100 : page;   // the downline's stand under other things
            gotoView(v); const first = n(id), bar = document.getElementById(w + 'MoreBar').textContent; tableMore(w); const second = n(id); tableAll(w);
            out[v] = { ok: first === Math.min(start, all) && second === Math.min(start + step, all) && n(id) === all && (all <= start || bar.includes(`of ${all}`)), first, second, last: n(id), all, bar }; }
          return out; });
        for (const v in long) ok(long[v].ok, `${at}: ${v} opens with a page of rows and shows the rest (${JSON.stringify(long[v])})`);
      }
      ok(!errors.length, `${at}: no page errors: ${errors.slice(0, 3).join(' | ')}`);
      const csp = await page.evaluate(() => window.__csp);
      ok(!csp.length, `${at}: every route keeps to Roost's Content-Security-Policy: ${csp.slice(0, 3).join(' | ')}`);
      ok(!page.offsite.length, `${at}: no route asks anything of another site: ${page.offsite.slice(0, 3).join(' | ')}`);
      await page.close();
    }
    // Light mode (the demo book, both widths): every route's text reads at 4.5:1. An excluded convention policy is
    // struck through with an "excluded" tag rather than dimmed. A Thanked / Asked from Home's referrals card that
    // doesn't save says so on the card, not on the Referrals page (which isn't on screen).
    for (const width of BOOKS.demo.widths) {
      const errors = [], at = `demo book, light, ${width}px`;
      const page = await openPage(browser, 'demo', width, errors, 'light');
      ok(!(await page.evaluate(() => document.body.classList.contains('dark'))), `${at}: the page follows the light system theme`);
      await page.route('**/api/referrals', r => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'the server could not save it' }) }));
      await page.evaluate(() => gotoView('welcome')); await page.waitForFunction(() => !_viewQ.length);
      {   // Home opens with each page that has something waiting as one line; its arrow opens it
        ok(await page.evaluate(() => document.getElementById('welRef').classList.contains('wel-fold') && document.getElementById('welRefLab').getAttribute('aria-expanded') === 'false'), `${at}: Home's referrals start as one line`);
        await page.click('#welRefLab');
        ok(await page.evaluate(() => !document.getElementById('welRef').classList.contains('wel-fold')), `${at}: a tap on its label opens it`);
      }
      const btn = page.locator('#welRef button.rh-done').first();
      ok(await btn.count() === 1, `${at}: Home's referrals card has a Thanked / Asked button`);
      await btn.click();
      await page.waitForSelector('#welRef .rh-err:not([hidden])', { timeout: 60000 });
      const fail = await page.evaluate(() => ({ card: document.querySelector('#welRef .rh-err').textContent, role: document.querySelector('#welRef .rh-err').getAttribute('role'),
        refMsg: (document.getElementById('refMsg') || {}).textContent || '', view: document.querySelector('.view.active').id, still: document.querySelectorAll('#welRef button.rh-done').length }));
      ok(/could not save it/i.test(fail.card) && fail.role === 'alert', `${at}: the failed save is reported on Home's card (${fail.card})`);
      ok(!fail.refMsg && fail.view === 'view-welcome' && fail.still > 0, `${at}: nothing is said on the Referrals page, Home stays put and the call stays on the card`);
      await page.unroute('**/api/referrals');
      await page.mouse.move(0, 0);   // nothing left hovered from the tap
      for (const v of await page.$$eval('#nav a[data-view]', as => as.map(a => a.dataset.view))) {
        await page.evaluate(v => { gotoView(v); window.scrollTo(0, 0); }, v);
        await page.waitForTimeout(40);
        ok(await page.evaluate(() => Fresh.safe()), `${at}, ${v}: at rest, an updated page may take over (fresh.js finds nothing open)`);
        const m = await page.evaluate(contrastMisses);
        ok(!m.length, `${at}, ${v}: text reads at 4.5:1: ${m.slice(0, 4).map(x => `${x.el} "${x.text}" ${x.cr}:1`).join(' | ')}`);
      }
      const conv = await page.evaluate(() => { gotoView('convention'); const rows = [...document.querySelectorAll('#convPolTable tbody tr.conv-excl')];
        return { rows: rows.length, dimmed: rows.filter(r => Number(getComputedStyle(r).opacity) < 1).length, tagged: rows.filter(r => /excluded/i.test((r.querySelector('.conv-x') || {}).textContent || '')).length,
          struck: rows.filter(r => /line-through/.test(getComputedStyle(r.querySelector('td')).textDecorationLine)).length,
          checked: rows.filter(r => r.querySelector('input.convExcl').checked).length }; });
      ok(conv.rows > 0 && conv.dimmed === 0, `${at}: the ${conv.rows} excluded convention policies aren't dimmed`);
      ok(conv.tagged === conv.rows && conv.struck === conv.rows && conv.checked === conv.rows, `${at}: each excluded policy is struck through, tagged "excluded" and checked`);
      ok(!errors.length, `${at}: no page errors: ${errors.slice(0, 3).join(' | ')}`);
      const csp = await page.evaluate(() => window.__csp);
      ok(!csp.length, `${at}: nothing the page does breaks Roost's Content-Security-Policy: ${csp.slice(0, 3).join(' | ')}`);
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(`sweep: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
