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
    for (const kind of r.rows) { const hs = [...new Set(kind.map(x => x.h))];
      ok(hs.length <= 1, `${at}: same-kind rows in the menu are one height: ${kind.map(x => x.v + ' ' + x.h).join(', ')}`); }
  }
  return 0;
}

// 2. Every desktop app-bar control is on the phone's app bar, or has a home on the phone (homes: name -> selector).
async function checkAppBar(page, D, Ph, homes, ok) {
  for (const c of D.controls.filter(c => c.shown)) {
    const onBar = Ph.controls.some(p => p.name === c.name && p.shown);
    if (onBar) { ok(true, `${c.name}: on the phone's app bar`); continue; }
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

module.exports = { PIXEL10, inventory, compareMenus, tapEveryPage, checkTaps, checkAppBar, checkActions };
