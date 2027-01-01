'use strict';
// Phone parity rules shared by Roost and HiStak (this file is byte-identical in both repos; Roost and HiStak keep
// feature parity in lockstep). Bradley, Dec 18 2026: "The mobile versions of the projects should be lossless": every
// page and control of the desktop is on the phone. A repo's test opens its desktop page (1360px) and its phone page
// (Pixel 10: 412x923 CSS px, touch) on the same book, takes an inventory of each, then calls the checks below.
// Every check returns how many assertions it made, so the caller can count them.

const PIXEL10 = { width: 412, height: 923 };

// Runs in the page: what a person can reach. Views of the menu (#nav a[data-view]), the app bar's controls (by their
// aria-label or title, shown or not) and the Search (command menu) actions.
function inventory() {
  const shown = el => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const name = el => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim().replace(/\s+/g, ' ');
  const bar = document.querySelector('.appbar');
  const controls = bar ? [...bar.querySelectorAll('button,a.btn,select')].filter(el => !el.closest('.palettepop,.holderdd ul,[role="listbox"]'))
    .map(el => ({ name: name(el), shown: shown(el) })).filter(c => c.name && c.name !== 'Menu') : [];
  let actions = [];
  try { actions = cmdkCommands().filter(x => x.type === 'action').map(x => String(x.label)); } catch (e) {}
  return { width: document.documentElement.clientWidth, phone: matchMedia('(max-width:640px)').matches,
    views: [...document.querySelectorAll('#nav a[data-view]')].map(a => a.dataset.view), controls, actions };
}

// 1. The phone's menu has every page of the desktop's menu, in the same order.
function compareMenus(D, Ph, ok) {
  const lost = D.views.filter(v => !Ph.views.includes(v));
  ok(D.views.length > 20, `the desktop menu lists ${D.views.length} pages`);
  ok(!lost.length, `every desktop page is in the phone's menu; missing: ${lost.join(', ')}`);
  ok(JSON.stringify(D.views) === JSON.stringify(Ph.views.filter(v => D.views.includes(v))), 'the phone menu keeps the desktop order');
  return 0;
}

// Opens every page the way a person does on a phone: the menu button, then (when the page's group is closed) the
// group's name, which opens its overview and closes the drawer, the menu button again, then the page's link.
async function tapEveryPage(page, views) {
  const out = [];
  const state = () => page.evaluate(() => document.body.classList.contains('nav-open'));
  const tapIn = async sel => { const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await el.tap(); };
  for (const v of views) {
    await page.evaluate(() => window.scrollTo(0, 0));
    if (!(await state())) await tapIn('#navToggle');
    await page.waitForTimeout(260);
    const link = `#nav a[data-view="${v}"]`;
    const visible = await page.evaluate(sel => { const a = document.querySelector(sel); return !!a && !!a.getClientRects().length && getComputedStyle(a).display !== 'none'; }, link);
    if (!visible) {
      const g = await page.evaluate(sel => { const a = document.querySelector(sel), grp = a && a.closest('.navgroup'); return grp ? grp.dataset.group : null; }, link);
      if (g) {
        await tapIn(`#nav .navgroup[data-group="${g}"] .navgroup-header`);
        await page.waitForTimeout(260);
        if (!(await state())) await tapIn('#navToggle');
        await page.waitForTimeout(260);
      }
    }
    let tapped = true;
    try { await tapIn(link); } catch (e) { tapped = false; }
    await page.waitForTimeout(220);
    out.push(await page.evaluate(({ v, tapped }) => {
      const view = document.querySelector('.view.active'), W = document.documentElement.clientWidth, H = window.innerHeight;
      const h = view && [...view.querySelectorAll('h1,h2')].find(e => e.getClientRects().length);
      const hr = h && h.getBoundingClientRect(), bar = document.querySelector('.appbar'), br = bar && bar.getBoundingClientRect();
      return { v, tapped, active: view && view.id, navOpen: document.body.classList.contains('nav-open'),
        heading: h ? h.textContent.trim().replace(/\s+/g, ' ').slice(0, 60) : '',
        headingOnScreen: !!hr && hr.top >= (br ? br.bottom - 1 : 0) - 2 && hr.top < H && hr.left >= 0 && hr.right <= W + 1,
        overflow: document.documentElement.scrollWidth - W,
        // same-kind rows, one height: the top-level links, the group names, and the links inside a group
        // ... and stays that height when the computer draws a sign in another, taller font (Windows: ✦ in Segoe UI Symbol)
        tall: ['#nav > a[data-view]', '#nav .navgroup-header', '#nav .navgroup-items a'].map(sel => [...document.querySelectorAll(sel)].find(a => a.getClientRects().length && a.querySelector('.ic'))).filter(Boolean).filter(a => {
          const ic = a.querySelector('.ic'), h = a.getBoundingClientRect().height;
          ic.style.fontSize = '19px'; const now = a.getBoundingClientRect().height; ic.style.fontSize = ''; return Math.abs(now - h) > 0.1; }).map(a => a.textContent.trim().slice(0, 20)),
        rows: ['#nav > a[data-view]', '#nav .navgroup-header', '#nav .navgroup-items a'].map(sel => [...document.querySelectorAll(sel)]
          .filter(a => a.getClientRects().length).map(a => ({ v: a.dataset.view || a.textContent.trim(), h: Math.round(a.getBoundingClientRect().height) }))) };
    }, { v, tapped }));
  }
  return out;
}

function checkTaps(sweep, ok, what) {
  for (const r of sweep) {
    const at = `${what}, ${r.v}`;
    ok(r.tapped, `${at}: its link can be tapped in the phone's menu`);
    ok(r.active === 'view-' + r.v, `${at}: a tap opens the page (${r.active})`);
    ok(!r.navOpen, `${at}: the drawer closes after the tap`);
    if (r.v !== 'welcome') ok(r.headingOnScreen, `${at}: its heading "${r.heading}" shows on screen, below the app bar`);
    ok(r.overflow <= 0, `${at}: the page does not scroll sideways (${r.overflow}px too wide)`);
    ok(!r.tall.length, `${at}: a sign from another font doesn't make its menu row taller (${r.tall.join(', ')})`);
    for (const kind of r.rows) { const hs = [...new Set(kind.map(x => x.h))];
      ok(hs.length <= 1, `${at}: same-kind rows in the menu are one height: ${kind.map(x => x.v + ' ' + x.h).join(', ')}`); }
  }
  return 0;
}

// 2. Every desktop app-bar control is on the phone's app bar, or has a home on the phone (homes: name -> selector).
async function checkAppBar(page, D, Ph, homes, ok) {
  // the browser on a phone keeps the rest of the bar under one button: open it and see what is there
  const under = await page.evaluate(() => { const b = document.getElementById('abMore'); if (!b || !b.offsetWidth) return []; b.click(); const n = [...document.querySelectorAll('#abMenu .btn')].filter(x => x.offsetWidth && !x.closest('.palettepop')).map(x => x.getAttribute('aria-label') || x.textContent.trim()); b.click(); return n; });
  for (const c of D.controls.filter(c => c.shown)) {
    const onBar = Ph.controls.some(p => p.name === c.name && p.shown);
    if (onBar) { ok(true, `${c.name}: on the phone's app bar`); continue; }
    if (under.includes(c.name)) { ok(true, `${c.name}: under More in the phone's app bar`); continue; }
    const sel = homes[c.name];
    ok(!!sel, `"${c.name}" (desktop app bar) is hidden on the phone and has no home there`);
    ok(await page.evaluate(s => !!document.querySelector(s), sel), `"${c.name}" lives on the phone at ${sel}`);
  }
  return 0;
}

// 3. Every Search action of the desktop is offered on the phone too (leftOut: label -> reason).
function checkActions(D, Ph, leftOut, ok) {
  ok(D.actions.length > 5, `the desktop Search offers ${D.actions.length} actions`);
  const lost = D.actions.filter(a => !Ph.actions.includes(a) && !leftOut[a]);
  ok(!lost.length, `every desktop Search action is on the phone; missing: ${lost.join(' | ')}`);
  for (const [a, why] of Object.entries(leftOut)) ok(D.actions.includes(a) && !!why, `left out on purpose (${why}): ${a}`);
  return 0;
}

// 4. The strip a phone's browser draws above the page has the page's own colour, light and dark (it stayed white).
async function checkBrowserBar(page, ok) {
  const seen = [];
  for (let i = 0; i < 2; i++) {
    const r = await page.evaluate(() => { toggleTheme(); const c = document.createElement('canvas').getContext('2d'), hex = v => { c.fillStyle = '#123456'; c.fillStyle = v; return c.fillStyle; };
      return { dark: document.body.classList.contains('dark'), bar: hex(document.querySelector('meta[name="theme-color"]').content), page: hex(getComputedStyle(document.body).getPropertyValue('--surface').trim()) }; });
    ok(r.bar === r.page && r.bar !== '#123456', `the browser's bar matches the ${r.dark ? 'dark' : 'light'} page (${r.bar}, ${r.page})`);
    seen.push(r.bar);
  }
  ok(seen[0] !== seen[1], 'and it changes with the theme');
}

// 5. Nothing is lost to a narrow screen: the last lines of a page clear the back-to-top button, an amount and a table's
// "nothing here" are never cut, and a tap on a text that was cut to fit its row shows all of it (a phone has no hover).
async function checkNothingLost(page, views, ok) {
  const under = [], cut = []; let tapped = 0;
  for (const v of views) {
    const r = await page.evaluate(async v => {
      gotoView(v); window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 60)); window.scrollTo(0, 1e7); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const a = document.querySelector('.view.active'), b = document.getElementById('toTop').getBoundingClientRect(), over = [], bad = [];
      if (window.scrollY > 0) for (const e of a.querySelectorAll('p,td,li,button,a,small,.hint')) { const q = e.getBoundingClientRect(); if (q.width && e.checkVisibility() && q.right > b.left && q.bottom > b.top + 1 && q.top < b.bottom) over.push(e.textContent.trim().slice(0, 40)); }
      for (const td of a.querySelectorAll('table tbody td')) { if (!td.clientWidth || !cutTextIn(td)) continue;
        const t = td.innerText.replace(/\s+/g, ' ').trim(); if (td.matches(':only-child') || /^(\S+ )?[-−+]?\$[\d,.]+( → [-−+]?\$[\d,.]+)?$/.test(t)) bad.push(t); }
      return { over, bad };
    }, v);
    if (r.over.length) under.push(v + ': ' + r.over[0]); if (r.bad.length) cut.push(v + ': ' + r.bad[0]);
    if (tapped < 6) {
      const spot = await page.evaluate(() => { const td = [...document.querySelectorAll('.view.active table tbody td')].find(e => e.clientWidth && !e.querySelector('a,button,input') && [e, ...e.querySelectorAll('*')].every(x => getComputedStyle(x).cursor !== 'pointer') && cutTextIn(e));
        if (!td) return null; td.scrollIntoView({ block: 'center' }); const q = td.getBoundingClientRect(); return { x: q.left + 8, y: q.bottom - 6, text: cutTextIn(td) }; });
      if (spot) { await page.waitForTimeout(150); await page.touchscreen.tap(spot.x, spot.y); await page.waitForTimeout(80);
        const got = await page.evaluate(() => { const o = document.getElementById('fullText'); if (!o) return null; const q = o.getBoundingClientRect(); return { text: o.textContent, on: q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth }; });
        ok(got && got.text === spot.text && got.on, `${v}: a tap on a cut text shows all of it on screen ("${spot.text.slice(0, 40)}", got ${JSON.stringify(got).slice(0, 80)})`); tapped++;
        await page.touchscreen.tap(spot.x, spot.y); await page.waitForTimeout(60); ok(await page.evaluate(() => !document.getElementById('fullText')), `${v}: a second tap puts it away`); }
    }
  }
  ok(tapped > 2, `cut texts were tried (${tapped})`);
  ok(!under.length, `the last lines of every page clear the back-to-top button (${under.join(' | ')})`);
  ok(!cut.length, `no amount and no "nothing here" is cut (${cut.join(' | ')})`);
}

// Tips fit the device (Bradley, Dec 25 2026: "make sure it is applicable to the context of the device"). Every line in the
// page, its titles and hints too, shown or waiting in a dialog: none names a key, a mouse or "this computer".
async function checkWords(page, ok, where, skip) {
  const { offPhone, phoneLines } = await import('./devicewords.mjs');
  const lines = await page.evaluate(phoneLines, skip || '');
  const wrong = lines.map(l => ({ ...l, bad: offPhone(l.text) || (/(?:to |\/)config\.json|environment variable|API_KEY|console window|restart (?:Roost|HiStak)/i.exec(l.text) || [])[0] })).filter(l => l.bad).map(l => `${l.at} [${l.bad}] ${l.text.slice(0, 160)}`);
  ok(lines.length > 800, `${where}: the page was read (${lines.length} lines)`);
  ok(!wrong.length, `${where}: words that do not belong on a phone:\n  ${wrong.join('\n  ')}`);
  return lines;
}

module.exports = { PIXEL10, inventory, compareMenus, tapEveryPage, checkTaps, checkAppBar, checkActions, checkBrowserBar, checkNothingLost, checkWords };
