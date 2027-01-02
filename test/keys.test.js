'use strict';
// Standard keys and the right-click menu on the real page (hotkeys.js, the same file and the same checks as HiStak's
// test/keys.test.js), in headless Chromium on the demo book, served as Roost serves it (its real Content-Security-Policy):
//  - Ctrl+C / X / V / A / Z / Y in a field and on page text do what they say: Copy puts the selection on the
//    clipboard, Cut takes it out, Paste puts it at the cursor, Select all selects exactly the field's text, Undo / Redo;
//  - right-click: nothing on any page stops the browser's own menu, and the Windows app's menu (editMenu, the same four
//    items) is greyed out where an item can't apply and, item by item, does the same editing command a click does;
//  - F5 / Ctrl+R / the Refresh button fetch the data again and redraw it in place: the page (a client's page too),
//    the scroll and what's typed in a search box stay, nothing reloads; a failed refresh leaves the page as it was;
//    Ctrl+Shift+R is left to the browser;
//  - Esc closes the open dialog or menu, the top one first, from a field inside it too;
//  - Enter in a single-line field submits its form or presses the button it names (data-enter), and every data-enter
//    names a real button;
//  - Ctrl+F and / go to the page's search box, or the Search palette where a page has none;
//  - none of the app's shortcuts fire while typing in a field (a / is typed, Ctrl+F is the browser's find).
// The Windows app (desktop/): its app menu leaves Ctrl+R and F5 to the page and gives the editing keys their roles;
// every window gets the right-click menu.
// Playwright is not a Roost dependency: without it this prints "skipped" (as test/sweep.test.js).
// Run: node test/keys.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const required = process.env.SWEEP_REQUIRED === '1';
const skip = why => { if (required) { console.error('keys: ' + why); process.exit(1); } console.log('keys: skipped (' + why + ')'); process.exit(0); };

const ROOT = path.join(__dirname, '..');
const H = require(path.join(ROOT, 'hotkeys.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---------- the Windows app (no Electron needed: the menus are plain templates) ----------
{
  const menus = require(path.join(ROOT, 'desktop', 'menu.js'));
  const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'));
  const sync = fs.readFileSync(path.join(ROOT, 'desktop', 'scripts', 'sync-core.js'), 'utf8');
  const all = []; (function walk(t) { for (const i of t) { all.push(i); if (i.submenu) walk(i.submenu); } })(menus.appMenu());
  const accel = all.map(i => String(i.accelerator || '').replace(/\s/g, '').toLowerCase());
  ok(!all.some(i => /^reload$/i.test(i.role || '')), 'the app menu has no Reload role (its Ctrl+R would reload the whole window)');
  ok(!accel.some(a => /^(cmdorctrl|ctrl|commandorcontrol)\+r$|^f5$/.test(a)), 'no app-menu item takes Ctrl+R or F5: the page refreshes in place');
  const edit = menus.appMenu().find(m => m.label === 'Edit').submenu.filter(i => i.role);
  eq(edit.map(i => i.role + ' ' + i.accelerator), ['undo CmdOrCtrl+Z', 'redo CmdOrCtrl+Y', 'redo Shift+CmdOrCtrl+Z', 'cut CmdOrCtrl+X', 'copy CmdOrCtrl+C', 'paste CmdOrCtrl+V', 'selectAll CmdOrCtrl+A'],
    'Edit gives Ctrl+Z / Y / X / C / V / A (and Ctrl+Shift+Z) their editing roles');
  ok(all.some(i => i.role === 'forceReload' && /shift/i.test(i.accelerator)), 'Ctrl+Shift+R still reloads the whole window');
  const p = { isEditable: true, selectionText: 'x', editFlags: { canCut: true, canCopy: true, canPaste: false, canSelectAll: true } };
  eq(menus.contextMenu(p, H), H.editMenu(p), 'the right-click menu is hotkeys.js\'s editMenu, the same as HiStak\'s');
  ok(/app\.on\("web-contents-created"[\s\S]{0,200}wc\.on\("context-menu"[\s\S]{0,200}menus\.contextMenu\(params, hotkeys\)[\s\S]{0,120}\.popup\(/.test(main), 'every window (the dashboard and the year-end report) shows it on right-click');
  ok(/Menu\.setApplicationMenu\(Menu\.buildFromTemplate\(menus\.appMenu\(\)\)\)/.test(main), 'main.js installs the app menu');
  ok(/require\(path\.join\(CORE, "hotkeys\.js"\)\)/.test(main) && /"hotkeys\.js"/.test(sync), 'the app ships hotkeys.js in core/ and loads it from there');
  ok(require('../desktop/scripts/pkgcheck').isPacked('menu.js', pkg.build.files), 'menu.js is packaged');
  ok(/Reload statements[\s\S]{0,120}Hotkeys\.refresh\(\)/.test(main), 'the tray\'s Reload statements refreshes in place too');
}

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { skip('Playwright not installed'); }

// ---------- the page, as Roost serves it ----------
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const demo = require(path.join(ROOT, 'docs', 'demo-data.js'));
const { CSP } = require(path.join(ROOT, 'localguard.js'));
const ORIGIN = 'http://localhost:5281';   // localhost: a secure context, so the clipboard can be read back
const VENDOR_TYPES = { '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };
const V1 = demo.summary();
// The same book after a new statement: one more statement, and the first client's first policy renamed, so a
// refresh can be seen on the page.
const V2 = demo.summary(); V2.statement_count += 1; V2.clients.list[0].detail[0].product = 'REFRESHED PRODUCT ZQ';
const V3 = demo.summary(); V3.statement_count += 2; V3.clients.list[0].detail[0].product = 'SECOND REFRESH ZR';
const APP = {
  name: 'Roost',
  layers: [   // [what, open it, the selector that's open]
    ['the Search palette', 'openCmdk()', '#cmdkOv.open'],
    ['the tour', 'startTour()', '#tourModal.open'],
    ['Contact', 'openContact()', '#contactModal.open'],
    ['Upload', 'openUpload()', '#uploadModal.open'],
    ['the color picker', 'togglePalette()', '#palettePop.open'],
    ['the menu (phone)', "document.body.classList.add('nav-open')", 'body.nav-open'],
  ],
};

async function openPage(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: 'reduce', isMobile: width < 500, hasTouch: width < 500 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const page = await ctx.newPage();
  page.errors = []; page.posts = []; page.dataCalls = 0; page.book = V1; page.fail = false;
  page.on('pageerror', e => page.errors.push(e.message));
  await page.route(u => !u.href.startsWith(ORIGIN + '/'), r => r.abort('internetdisconnected'));
  await page.route(ORIGIN + '/**', r => {
    const u = new URL(r.request().url()), m = r.request().method();
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html, headers: { 'Content-Security-Policy': CSP } });
    if (u.pathname === '/api/data') {
      page.dataCalls++;
      if (page.fail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"status":"error"}' });
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(page.book) });
    }
    if (u.pathname === '/plan.js' || u.pathname === '/todos.js' || u.pathname === '/costs.js' || u.pathname === '/lists.js' || u.pathname === '/hotkeys.js' || u.pathname === '/askbook.js' || u.pathname === '/quickadd.js' || u.pathname === '/theirtime.js' || u.pathname === '/happened.js' || u.pathname === '/lite.js' || u.pathname === '/fresh.js' || u.pathname === '/steady.js') return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, u.pathname.slice(1))) });
    if (u.pathname.startsWith('/vendor/')) {
      const f = path.join(ROOT, u.pathname.slice(1));
      if (!f.startsWith(path.join(ROOT, 'vendor') + path.sep) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ contentType: VENDOR_TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    }
    if (m === 'POST') page.posts.push({ path: u.pathname, body: r.request().postData() });
    return r.fulfill({ contentType: 'application/json', body: '{"status":"ok"}' });
  });
  await page.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); window.addEventListener('keydown', e => { window.__kd = e; }, true); });
  await page.goto(ORIGIN + '/');
  await page.waitForSelector('#content', { state: 'visible', timeout: 20000 });
  return page;
}
// what a key press did: whether the page took it (defaultPrevented)
// (the listener is the page's first, added before its scripts, and keeps the event to read once it is dispatched)
async function pressed(page, combo) {
  await page.evaluate(() => { window.__kd = null; });
  await page.keyboard.press(combo);
  return page.evaluate(() => window.__kd && { key: window.__kd.key, prevented: window.__kd.defaultPrevented });
}
const clip = page => page.evaluate(() => navigator.clipboard.readText());
const setClip = (page, t) => page.evaluate(t => navigator.clipboard.writeText(t), t);
const field = (page, sel) => page.evaluate(sel => { const f = document.querySelector(sel); return { v: f.value, s: f.selectionStart, e: f.selectionEnd, focus: document.activeElement === f }; }, sel);
const select = (page, sel, a, b) => page.evaluate(([sel, a, b]) => { const f = document.querySelector(sel); f.focus(); f.setSelectionRange(a, b); }, [sel, a, b]);
// how far down the page (the view on screen) you are scrolled: what a refresh keeps, whatever comes or goes above it
const DOWN = "Math.round(-document.querySelector('.view.active').getBoundingClientRect().top)";
// waits (up to 3 s) until a request the page sent matches
const posted = async (page, test) => { for (let i = 0; i < 300; i++) { if (page.posts.some(test)) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
const go = (page, js) => page.evaluate(js => { (0, eval)(js); window.scrollTo(0, 0); }, js);

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { skip('no browser for Playwright: ' + String(e.message).split('\n')[0]); }
  try {
    const page = await openPage(browser, 1360);
    const cdp = await page.context().newCDPSession(page);
    // An editing command, as a menu item runs it: Electron's roles call webContents.cut() / copy() / paste() /
    // selectAll(), which run the focused frame's editing commands; CDP runs the very same ones.
    const command = async c => { await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', commands: [c] }); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp' }); };

    // ---- the text-editing keys, in a field (the Policies search box) ----
    await go(page, "gotoView('policies')");
    const S = '#polSearch';
    await page.click(S); await page.keyboard.type('Sample Alice');
    await select(page, S, 0, 6);
    let k = await pressed(page, 'Control+c');
    eq(await clip(page), 'Sample', 'Ctrl+C copies the selected text of a field');
    ok(!k.prevented, 'and the page leaves Ctrl+C to the browser');
    await select(page, S, 6, 12);
    await pressed(page, 'Control+x');
    eq(await clip(page), ' Alice', 'Ctrl+X puts the selection on the clipboard');
    eq((await field(page, S)).v, 'Sample', '... and takes it out of the field');
    await select(page, S, 0, 0);
    await pressed(page, 'Control+v');
    let f = await field(page, S);
    eq([f.v, f.s], [' AliceSample', 6], 'Ctrl+V pastes at the cursor, which ends up after the pasted text');
    await pressed(page, 'Control+z');
    eq((await field(page, S)).v, 'Sample', 'Ctrl+Z undoes the paste');
    await pressed(page, 'Control+y');
    eq((await field(page, S)).v, ' AliceSample', 'Ctrl+Y redoes it');
    await pressed(page, 'Control+z'); await pressed(page, 'Control+Shift+z');
    eq((await field(page, S)).v, ' AliceSample', 'Ctrl+Shift+Z redoes too');
    await pressed(page, 'Control+a');
    f = await field(page, S);
    eq([f.s, f.e, f.v.length], [0, 12, 12], 'Ctrl+A selects all of the field\'s text');
    eq(await page.evaluate(() => String(getSelection())), ' AliceSample', '... and nothing on the page around it (the selection is the field\'s text, exactly)');
    ok(await page.evaluate(() => document.getElementById('view-policies').classList.contains('active') && !document.querySelector('#cmdkOv.open')), 'none of these keys moved the page or opened anything');
    // ---- the text-editing keys on page text ----
    await page.evaluate(() => { document.getElementById('polSearch').value = ''; renderPolicies(DATA.all_years); document.activeElement.blur(); });
    const cellText = await page.evaluate(() => { const td = document.querySelector('#polTable tbody tr td'); const r = document.createRange(); r.selectNodeContents(td); getSelection().removeAllRanges(); getSelection().addRange(r); return String(getSelection()); });
    await pressed(page, 'Control+c');
    ok(cellText.trim().length > 2 && (await clip(page)) === cellText, `Ctrl+C copies selected page text ("${cellText.trim().slice(0, 30)}")`);

    // ---- text cut with an ellipsis shows in full on hover (rows keep one height) ----
    const LONGTXT = 'A very long carrier and product name that cannot fit in its column, so the row cuts it with an ellipsis';
    await page.evaluate(t => { const tds = document.querySelectorAll('#polTable tbody tr td'); tds[0].textContent = t; tds[0].removeAttribute('title'); document.getElementById('polTable').scrollIntoView(); }, LONGTXT);
    await page.hover('#polTable tbody tr td >> nth=0');
    const tip = await page.evaluate(() => { const td = document.querySelector('#polTable tbody tr td'); return { title: td.getAttribute('title'), cut: td.scrollWidth > td.clientWidth }; });
    ok(tip.cut && tip.title === LONGTXT, 'a cell cut with an ellipsis shows its full text on hover');
    await page.hover('#polTable tbody tr:nth-child(2) td.num >> nth=0').catch(() => {});
    ok(await page.evaluate(() => { const td = document.querySelector('#polTable tbody tr:nth-child(2) td.num'); return !td || td.scrollWidth > td.clientWidth || !td.hasAttribute('title'); }), 'text that fits gets no tooltip');
    await page.evaluate(() => renderPolicies(DATA.all_years));

    // ---- right-click ----
    // nothing on any page stops the browser's own menu, on a field or on text; and rows' text can be selected
    const views = await page.$$eval('#nav a[data-view]', as => as.map(a => a.dataset.view));
    const blocked = [], unselectable = [];
    for (const v of [...views, 'client']) {
      const r = await page.evaluate(v => {
        if (v === 'client') { gotoView('clients'); openClient(DATA.clients.list[0].client); } else gotoView(v);
        const view = document.querySelector('.view.active'), shown = el => el.getClientRects().length > 0;
        const targets = [...view.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea')].filter(shown).slice(0, 3);
        const text = [...view.querySelectorAll('h2,h3,p,td,li')].filter(el => shown(el) && /\w{3}/.test(el.textContent)).slice(0, 3);
        const out = { blocked: [], unselectable: [] };
        for (const el of [...targets, ...text]) {
          const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 });
          if (!el.dispatchEvent(ev)) out.blocked.push(el.tagName + (el.id ? '#' + el.id : ''));
        }
        for (const td of [...view.querySelectorAll('tbody td, li')].filter(shown).slice(0, 40)) if (getComputedStyle(td).userSelect === 'none') out.unselectable.push(td.tagName + '.' + td.className);
        return out;
      }, v);
      blocked.push(...r.blocked.map(x => v + ': ' + x)); unselectable.push(...r.unselectable.map(x => v + ': ' + x));
    }
    ok(views.length > 30, `right-click checked on all ${views.length + 1} pages`);
    eq(blocked, [], 'nothing stops the right-click menu, on a field or on text, on any page');
    eq(unselectable, [], 'the text in tables and lists can be selected (and so copied)');
    // the Windows app's menu, item by item, on a field: greyed out as the field stands, then each item does its command
    await go(page, "gotoView('policies')");
    // the flags Electron reports for the focused field (what can be cut / copied / pasted / selected right now)
    const flagsNow = () => page.evaluate(async () => {
      const f = document.activeElement, sel = f.value.slice(f.selectionStart, f.selectionEnd), clip = await navigator.clipboard.readText();
      return { isEditable: !f.readOnly, selectionText: sel, editFlags: { canCut: !!sel && !f.readOnly, canCopy: !!sel, canPaste: !f.readOnly && !!clip, canSelectAll: !!f.value } };
    });
    const menu = async () => (H.editMenu(await flagsNow()) || []).filter(i => i.role).map(i => i.label + (i.enabled ? '' : ' (greyed out)'));
    await page.evaluate(() => { const f = document.getElementById('polSearch'); f.value = ''; f.focus(); });
    await setClip(page, '');
    eq(await menu(), ['Cut (greyed out)', 'Copy (greyed out)', 'Paste (greyed out)', 'Select all (greyed out)'], 'an empty field and an empty clipboard: every item greyed out');
    await page.keyboard.type('Fiction Noah');
    eq(await menu(), ['Cut (greyed out)', 'Copy (greyed out)', 'Paste (greyed out)', 'Select all'], 'text typed, nothing selected: only Select all');
    await command('selectAll');
    f = await field(page, S);
    eq([f.s, f.e], [0, 12], 'Select all selects exactly the field\'s text');
    eq(await menu(), ['Cut', 'Copy', 'Paste (greyed out)', 'Select all'], 'with a selection, Cut and Copy light up');
    await select(page, S, 8, 12);
    await command('copy');
    eq(await clip(page), 'Noah', 'Copy puts the selected text on the clipboard');
    eq((await field(page, S)).v, 'Fiction Noah', '... and leaves the field as it was');
    eq(await menu(), ['Cut', 'Copy', 'Paste', 'Select all'], 'now there is something to paste: Paste lights up');
    await select(page, S, 0, 8);
    await command('cut');
    eq(await clip(page), 'Fiction ', 'Cut puts the selected text on the clipboard');
    eq((await field(page, S)).v, 'Noah', '... and takes it out of the field');
    await select(page, S, 4, 4);
    await command('paste');
    f = await field(page, S);
    eq([f.v, f.s], ['NoahFiction ', 12], 'Paste puts the clipboard at the cursor');
    const ro = await page.evaluate(() => { const i = document.createElement('input'); i.id = 'roProbe'; i.readOnly = true; i.value = 'read only'; document.querySelector('.view.active').appendChild(i); i.focus(); i.select(); return true; });
    ok(ro && (await menu()).join() === 'Cut (greyed out),Copy,Paste (greyed out),Select all', 'a read-only field: Copy and Select all only');
    await page.evaluate(() => document.getElementById('roProbe').remove());
    eq(H.editMenu({ isEditable: false, selectionText: 'Fiction', editFlags: { canCut: false, canCopy: true, canPaste: true, canSelectAll: true } }).filter(i => i.role).map(i => i.enabled), [false, true, false, true], 'selected page text: Copy and Select all only');

    // ---- F5 / Ctrl+R / the Refresh button: the data again, in place ----
    await page.evaluate(() => { document.getElementById('polSearch').value = ''; renderPolicies(DATA.all_years); window.__mark = 'same page'; });
    await go(page, "gotoView('policies')");
    await page.evaluate(() => window.scrollTo(0, 1500));
    await page.waitForTimeout(400);
    const before = await page.evaluate(d => ({ y: (0, eval)(d), hash: location.hash, count: DATA.statement_count }), DOWN);
    page.book = V2;
    const calls0 = page.dataCalls;
    k = await pressed(page, 'F5');
    await page.waitForFunction(n => DATA.statement_count === n && /Refreshed/.test(document.getElementById('fuToastMsg').textContent), V2.statement_count, { timeout: 10000 });
    let after = await page.evaluate(d => ({ y: (0, eval)(d), hash: location.hash, view: document.querySelector('.view.active').id, mark: window.__mark, meta: document.getElementById('meta').textContent, toast: document.getElementById('fuToastMsg').textContent, loading: document.getElementById('loading').style.display }), DOWN);
    ok(k.prevented, 'F5 is the page\'s: the browser does not reload');
    eq(page.dataCalls, calls0 + 1, 'F5 fetches the data once');
    eq([after.mark, after.view, after.hash], ['same page', 'view-policies', before.hash], 'F5 keeps the page: no reload, still on Policies, the same address');
    ok(Math.abs(after.y - before.y) <= 2 && before.y > 1000, `F5 keeps the scroll (${before.y} -> ${after.y})`);
    ok(after.meta.includes(V2.statement_count + ' statements') && after.toast === `Refreshed: ${V2.statement_count} statements`, `F5 shows the new data (${after.meta.slice(0, 30)}; "${after.toast}")`);
    ok(after.loading === 'none', 'the page never blanked to the loading screen');
    // Ctrl+R on a client's page, from inside a field, with a search typed: the client, the field and the scroll stay
    await go(page, "gotoView('clients'); openClient(DATA.clients.list[0].client)");
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.waitForTimeout(400);
    const c0 = await page.evaluate(d => ({ hash: location.hash, y: (0, eval)(d), text: document.getElementById('view-client').textContent.match(/second refresh zr/i) != null }), DOWN);
    page.book = V3;
    k = await pressed(page, 'Control+r');
    await page.waitForFunction(() => document.getElementById('view-client').textContent.match(/second refresh zr/i) != null, null, { timeout: 10000 });
    const c1 = await page.evaluate(d => ({ hash: location.hash, y: (0, eval)(d), view: document.querySelector('.view.active').id, mark: window.__mark }), DOWN);
    ok(k.prevented && !c0.text, 'Ctrl+R is the page\'s');
    eq([c1.view, c1.hash, c1.mark], ['view-client', c0.hash, 'same page'], 'Ctrl+R keeps the client\'s page open (same address, no reload)');
    ok(Math.abs(c1.y - c0.y) <= 2, `... at the same scroll (${c0.y} -> ${c1.y}), with the client's new figures`);
    await go(page, "gotoView('clients')");
    await page.click('#cliSearch'); await page.keyboard.type('fiction');
    page.book = V1;
    k = await pressed(page, 'F5');
    await page.waitForFunction(n => DATA.statement_count === n, V1.statement_count, { timeout: 10000 });
    const typed = await page.evaluate(() => ({ v: document.getElementById('cliSearch').value, view: document.querySelector('.view.active').id, rows: document.querySelectorAll('#cliTable tbody tr').length }));
    ok(k.prevented && typed.v === 'fiction' && typed.view === 'view-clients', 'F5 from a search box refreshes in place and keeps what was typed');
    ok(typed.rows >= 1 && typed.rows < V1.clients.list.length, `... and the list stays filtered by it (${typed.rows} rows)`);
    // the Refresh button does the same; two refreshes at once fetch once
    const calls1 = page.dataCalls;
    page.book = V2;
    await page.evaluate(() => { document.getElementById('refreshBtn').click(); document.getElementById('refreshBtn').click(); });
    await page.waitForFunction(n => DATA.statement_count === n, V2.statement_count, { timeout: 10000 });
    eq(page.dataCalls, calls1 + 1, 'the Refresh button refreshes in place, and a second press while it runs does not fetch again');
    // a failed refresh leaves the page as it was and says so
    page.fail = true;
    k = await pressed(page, 'F5');
    await page.waitForFunction(() => /Couldn.t refresh/.test(document.getElementById('fuToastMsg').textContent), null, { timeout: 10000 });
    const failed = await page.evaluate(() => ({ count: DATA.statement_count, view: document.querySelector('.view.active').id, content: document.getElementById('content').style.display }));
    eq([failed.count, failed.view, failed.content], [V2.statement_count, 'view-clients', 'block'], 'a failed refresh keeps the page and its data on screen');
    page.fail = false;
    // the browser's own full reload keys are left alone
    const leftAlone = await page.evaluate(() => ['R', 'F5'].map(key => { const e = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: key === 'R', bubbles: true, cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
    eq(leftAlone, [false, false], 'Ctrl+Shift+R and Ctrl+F5 are left to the browser (a full reload)');

    // ---- Esc ----
    for (const [what, open, sel] of APP.layers) {
      await page.evaluate(js => { (0, eval)(js); }, open);
      await page.waitForTimeout(40);
      const was = await page.evaluate(sel => !!document.querySelector(sel), sel);
      await page.keyboard.press('Escape');
      const still = await page.evaluate(sel => !!document.querySelector(sel), sel);
      ok(was && !still, `Esc closes ${what}`);
    }
    await page.evaluate(() => openContact());
    await page.click('#contactEmail');
    await page.keyboard.press('Control+k');
    ok(await page.evaluate(() => !!document.querySelector('#cmdkOv.open') && !!document.querySelector('#contactModal.open')), 'the Search palette opens over Contact');
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => !document.querySelector('#cmdkOv.open') && !!document.querySelector('#contactModal.open')), 'Esc closes the top one (the palette) and leaves Contact open');
    await page.focus('#contactEmail');
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => !document.querySelector('#contactModal.open')), 'Esc from a field inside Contact closes it');
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.querySelector('.view.active').id === 'view-clients'), 'Esc with nothing open does nothing');

    // ---- Enter ----
    await page.evaluate(() => openContact());
    await page.fill('#contactMsg', 'The keys test says hello');
    await page.fill('#contactEmail', 'tester');
    page.posts.length = 0;
    await page.focus('#contactEmail'); await page.keyboard.press('Enter');
    ok(await posted(page, p => p.path === '/api/contact' && /keys test says hello/.test(p.body)), 'Enter in Contact\'s single-line field sends the message');
    await page.evaluate(() => closeContact());
    await go(page, "gotoView('ready')");
    page.posts.length = 0;
    await page.fill('#rdCarrierIn', 'Keys Test Carrier'); await page.focus('#rdCarrierIn'); await page.keyboard.press('Enter');
    ok(await posted(page, p => p.path === '/api/ready' && /Keys Test Carrier/.test(p.body)), 'Enter in a form\'s field submits the form (Ready to sell: Add carrier)');
    await go(page, "gotoView('convention')");
    page.posts.length = 0;
    await page.evaluate(() => { document.getElementById('convRules').open = true; }); await page.fill('#convSelfExtra', 'KEYS TEST LLC'); await page.focus('#convSelfExtra'); await page.keyboard.press('Enter');
    ok(await posted(page, p => /KEYS TEST LLC/.test(p.body)), 'Enter in a field outside a form presses the button it names (Convention: Save my names)');
    await go(page, "gotoView('policies')");
    await page.waitForTimeout(300);   // what the saves above set off has landed
    page.posts.length = 0;
    await page.fill('#polSearch', 'fiction'); await page.focus('#polSearch'); await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    // (the page may save its own settings now and then: what counts is that nothing carried the search anywhere)
    const sent = page.posts.filter(p => /fiction/i.test(p.body || '')).map(p => p.path);
    ok(!sent.length && (await page.evaluate(() => document.querySelector('.view.active').id)) === 'view-policies', 'Enter in a search box only searches (nothing is sent, the page stays): ' + sent.join(' '));
    // a form whose browser would not submit it by itself (two fields, no submit button): hotkeys.js does
    const sub = await page.evaluate(() => new Promise(res => { const fm = document.createElement('form'); fm.innerHTML = '<input id="ka"><input id="kb"><button type="button">Go</button>';
      fm.addEventListener('submit', e => { e.preventDefault(); res(true); }); document.querySelector('.view.active').appendChild(fm); fm.querySelector('#kb').focus(); setTimeout(() => res(false), 500);
      fm.querySelector('#kb').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }));
    ok(sub, 'Enter submits a two-field form with no submit button');
    await page.evaluate(() => { const f = document.querySelector('#ka'); if (f) f.form.remove(); });
    // every data-enter names a real button
    const de = [];
    for (const v of views) de.push(...await page.evaluate(v => { gotoView(v); return [...document.querySelectorAll('[data-enter]')].map(i => { const t = i.getAttribute('data-enter'); const b = t === 'none' ? true : document.querySelector(t); return { id: i.id || i.className, t, ok: t === 'none' || (!!b && b.tagName === 'BUTTON') }; }); }, v));
    const bad = de.filter(x => !x.ok && !/dp-p-/.test(x.id));
    ok(de.length >= 12, `${de.length} fields say which button Enter presses`);
    eq(bad.map(x => x.id + ' -> ' + x.t), [], 'every data-enter names a button on the page');
    // the dispute panel's fields name its Save button once a panel is open
    await go(page, "location.hash='#/disputes'; applyRoute()");
    await page.evaluate(() => document.querySelector('#dpList .dp-item button[data-act="close"]').click());
    const dpe = await page.evaluate(() => [...document.querySelectorAll('#dpList .dp-panel [data-enter]')].map(i => { const b = document.querySelector(i.getAttribute('data-enter')); return !!b && /Save|Log/.test(b.textContent); }));
    ok(dpe.length >= 2 && dpe.every(Boolean), 'the dispute panel\'s fields press its Save button');
    page.posts.length = 0;
    await page.focus('#dpList .dp-panel .dp-p-note'); await page.keyboard.type('paid in full'); await page.keyboard.press('Enter');
    ok(await posted(page, p => /paid in full/.test(p.body)), 'Enter in the dispute panel saves it');

    // ---- Ctrl+F and / ----
    await go(page, "gotoView('policies')");
    await page.evaluate(() => { document.getElementById('polSearch').value = 'abc'; document.activeElement.blur(); });
    k = await pressed(page, 'Control+f');
    f = await field(page, S);
    ok(k.prevented && f.focus && f.s === 0 && f.e === 3, 'Ctrl+F goes to the page\'s search box and selects what is in it');
    await page.evaluate(() => document.activeElement.blur());
    await go(page, "gotoView('overview')");
    await pressed(page, 'Control+f');
    ok(await page.waitForFunction(() => !!document.querySelector('#cmdkOv.open') && document.activeElement.id === 'cmdkInput', null, { timeout: 60000 }).then(() => true, () => false), 'Ctrl+F on a page with no search box opens the Search palette, ready to type');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    k = await pressed(page, '/');
    ok(k.prevented && await page.waitForFunction(() => !!document.querySelector('#cmdkOv.open'), null, { timeout: 60000 }).then(() => true, () => false), '/ does the same');
    await page.keyboard.press('Escape');
    // ---- no shortcut while typing ----
    await go(page, "gotoView('goals')");
    await page.click('#goalInput');
    k = await pressed(page, 'Control+f');
    ok(!k.prevented && !(await page.evaluate(() => !!document.querySelector('#cmdkOv.open'))), 'Ctrl+F while typing in a field is left to the browser (its find bar)');
    await page.evaluate(() => openContact()); await page.click('#contactMsg'); await page.keyboard.type('a/b');
    ok((await page.evaluate(() => document.getElementById('contactMsg').value)).endsWith('a/b') && !(await page.evaluate(() => !!document.querySelector('#cmdkOv.open'))), 'a / typed in a field is typed, not a shortcut');
    await page.keyboard.press('Enter');
    ok((await page.evaluate(() => document.getElementById('contactMsg').value)).endsWith('a/b\n'), 'Enter in a text area is a new line, not submit');
    await page.keyboard.press('Escape');
    await page.click('#cliSearch').catch(() => {});
    await page.evaluate(() => { gotoView('clients'); });
    await page.click('#cliSearch'); await page.keyboard.press('Control+End');
    k = await pressed(page, 'Control+f');
    ok(!k.prevented, 'Ctrl+F in the search box itself is the browser\'s');
    // the keys work under the page's real CSP, with no errors
    eq(page.errors, [], 'no page errors');
    await page.context().close();

    // ---- the phone: the menu drawer closes with Esc; F5 keeps the scroll ----
    const phone = await openPage(browser, 390);
    await phone.evaluate(() => toggleNav());
    await phone.keyboard.press('Escape');
    ok(!(await phone.evaluate(() => document.body.classList.contains('nav-open'))), 'phone: Esc closes the menu drawer');
    await go(phone, "gotoView('policies')");
    await phone.evaluate(() => { window.scrollTo(0, 1500); window.__mark = 1; });
    await phone.waitForTimeout(400);   // let the page settle (the browser keeps what's on screen in place as the views fill in)
    const py = await phone.evaluate(DOWN);
    // the same book with one product renamed (more statements would add to the page above the scroll)
    phone.book = JSON.parse(JSON.stringify(V1)); phone.book.clients.list[0].detail[0].product = 'PHONE REFRESH ZP';
    await phone.keyboard.press('F5');
    await phone.waitForFunction(() => DATA.clients.list[0].detail[0].product === 'PHONE REFRESH ZP' && /Refreshed/.test(document.getElementById('fuToastMsg').textContent), null, { timeout: 10000 });
    const pa = await phone.evaluate(d => ({ y: (0, eval)(d), mark: window.__mark, view: document.querySelector('.view.active').id }), DOWN);
    ok(pa.mark === 1 && pa.view === 'view-policies' && Math.abs(pa.y - py) <= 2 && py > 1000, `phone: F5 keeps the page and the scroll (${py} -> ${pa.y})`);
    eq(phone.errors, [], 'phone: no page errors');
    await phone.context().close();
  } finally { await browser.close(); }
  console.log(`keys: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
