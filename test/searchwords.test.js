'use strict';
// Search finds a page by what people call it ("backup", "mileage", "cancelled"), not only by its name on the menu, and the
// things it can do anywhere really happen when picked: the tour, feedback, printing, the color theme, the account pages.
// Typed and picked in the open app. The same file in Roost and HiStak. Run: node test/searchwords.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const { buildSummary } = require('../aggregate.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// what is typed : what comes first, a page by its address or an action by how its name starts
const FINDS = {
  taxes: 'taxes', quarterly: 'taxes', deductions: 'taxes', irs: 'taxes', '1099': 'yearend', 'schedule c': 'yearend', accountant: 'yearend', mileage: 'expenses', budget: 'expenses',
  paycheck: 'month', payday: 'paycal', 'missing pay': 'check', underpaid: 'check', 'wrong amount': 'review', duplicate: 'review', 'delete statement': 'review', 'remove a statement': 'review', undo: 'review', appeal: 'disputes', cancelled: 'chargebacks', clawback: 'watch', lapse: 'retention',
  renewals: 'residuals', override: 'downline', team: 'downline', rate: 'rates', 'cms max': 'rates', license: 'ready', 'not contracted': 'ready', 'trip points': 'convention', 'sell my book': 'value', quota: 'goals',
  birthday: 'touch', texts: 'lists', leads: 'prospects', household: 'referrals', spouse: 'referrals', soa: 'soa', 'book of business': 'check', 'active members': 'check', onboarding: 'newclients', graph: 'overview', dashboard: 'welcome', reconcile: 'audit', 'what if': 'plan',
  print: 'Print this page', backup: 'Export ZIP', spreadsheet: 'Export to Excel', 'add pdf': 'Upload', import: 'Upload', 'dark mode': 'Toggle dark', color: 'Color theme', tutorial: 'Take the tour', 'contact support': 'Send feedback', 'report a bug': 'Send feedback',
  receipt: 'Log a drive', reminder: 'New to-do', meeting: 'New appointment', 'business card': 'My card', 'how do i print': 'Print a page', 'where are my taxes': 'taxes', milage: 'expenses' };
const FINDS_ACCOUNT = { password: 'Account', 'change my password': 'Account', 'agent name': 'Account', 'two factor': 'Security', 'log out': 'Sign out', logout: 'Sign out', profile: 'Account' };   // only where there are accounts

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('searchwords: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data')).body), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
  const data = Object.assign({}, now, buildSummary(demo.recs, {})), browser = await chromium.launch();
  try {
    for (const [width, height] of [[1280, 900], [390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } window.print = () => { window._printed = (window._printed || 0) + 1; }; });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const first = q => p.evaluate(q => { const r = cmdkResults(q).filter(x => x.type === 'view' || x.type === 'action')[0]; return r ? { view: r.view || '', label: r.label } : null; }, q);
      const accounts = await p.evaluate(() => typeof openSettingsPane === 'function');

      if (width > 600) {
        // the list of words fits the app: each page on the menu has some, and none is for a page or an action that is gone
        const fit = await p.evaluate(() => { const c = cmdkCommands(), views = c.filter(x => x.type === 'view').map(x => x.view), acts = c.filter(x => x.type === 'action').map(x => x.label);
          return { none: views.filter(v => !SRCH_ALSO[v] && !/^cat-/.test(v)), gone: Object.keys(SRCH_ALSO).filter(v => !views.includes(v)), goneDo: SRCH_ALSO_DO.map(d => d[0]).filter(d => !acts.some(a => a.indexOf(d) === 0)), twice: acts.filter((a, i) => acts.indexOf(a) !== i) }; });
        const oneApp = ['Download', 'Phone sync', 'Refresh', 'Toggle dark'];   // named in one of the two apps only
        assert.deepStrictEqual(fit.none, [], 'every page has everyday words'); assert.deepStrictEqual(fit.gone, [], 'no words for a page that is gone'); assert.deepStrictEqual(fit.goneDo.filter(d => !oneApp.includes(d)), [], 'no words for an action that is gone'); assert.deepStrictEqual(fit.twice, [], 'no action twice'); n += 4;
        for (const [q, want] of Object.entries(Object.assign({}, FINDS, accounts ? FINDS_ACCOUNT : {}))) { const r = await first(q); ok(r && (r.view === want || r.label.indexOf(want) === 0), `"${q}" finds ${want}, got ${r && (r.view || r.label)}`); }
        for (const q of ['zebra', 'qqq']) ok((await first(q)) === null, `"${q}" finds nothing rather than something wrong`);
      }

      // a way to do something, in a sentence: the closest page or action first, never a shrug
      if (width > 600) { const how = Object.assign({ 'how do i change my goal': 'goals', "how do i add a client's phone number": 'touch', 'how do i put two clients in one household': 'referrals', 'how do i change the colors': 'Change the color', 'how do i turn on dark mode': 'Dark or light', 'where do i put my mileage': 'expenses',
          'how do i add an appointment': 'agenda', 'how do i set a reminder': 'agenda', 'how do i fix a wrong carrier': 'review', 'how do i delete a statement': 'review', 'how do i dispute a missing payment': 'disputes', 'how do i add my license': 'ready', 'how do i mark a client as reviewed': 'reviews', 'how do i find a policy': 'policies', 'how do i pin a page': 'Choose your pages' },
          accounts ? { 'how do i change my password': 'Change your password', 'how do i sign out': 'Sign out' } : {});
        const top = q => p.evaluate(q => { cmdkRender(q); const x = _cmdkItems[0]; return x ? x.type === 'ask' ? x.a.view || x.a.head : x.view || x.label : ''; }, q);
        for (const [q, want] of Object.entries(how)) { const r = await top(q); ok(r === want || r.indexOf(want) === 0, `"${q}" offers ${want} first, got ${r}`); }
        ok(await p.evaluate(() => { cmdkRender('how much did i make in bananas'); return /bananas/.test(document.getElementById('cmdkList').innerText || document.getElementById('cmdkList').textContent); }), 'a question about the numbers still says which word it does not know'); }

      // every page and action, one row each: the same height, no words cut off, down to a small phone
      for (const w of width < 600 ? [360, 390] : [width]) { await p.setViewportSize({ width: w, height });
        const rows = await p.evaluate(async () => { openCmdk(); const out = [], all = cmdkCommands(); await document.fonts.ready;
          for (let k = 0; k < all.length; k += 40) { document.getElementById('cmdkList').innerHTML = all.slice(k, k + 40).map((x, i) => cmdkRowHtml(x, i + 1)).join('');
            for (const [i, e] of [...document.querySelectorAll('#cmdkList .cmdk-item')].entries()) { const L = document.getElementById('cmdkList').getBoundingClientRect(), x = all[k + i]; if (x.type !== 'view' && x.type !== 'action') continue;
              out.push({ label: x.label, h: Math.round(e.getBoundingClientRect().height), cut: [...e.querySelectorAll('.cl-name,.cl-why,.tag')].some(s => s.getClientRects().length && (s.scrollWidth > s.clientWidth + 1 && s.clientWidth || s.getBoundingClientRect().right > L.right - 6)) }); } }
          closeCmdk(); return out; });
        ok(rows.length > 60, 'all of them'); assert.deepStrictEqual([...new Set(rows.map(r => r.h))].length, 1, `${w}: rows of one height ${[...new Set(rows.map(r => r.h))]}`); assert.deepStrictEqual(rows.filter(r => r.cut).map(r => r.label), [], `${w}: nothing cut off`); n += 2;
        await p.waitForFunction(() => !(history.state && history.state.cmdk)); }

      // typed and picked
      const pick = async (q, want) => { await p.evaluate(() => { openCmdk(); }); await p.fill('#cmdkInput', q);
        const row = p.locator('#cmdkList >> text=' + want).first(); await row.waitFor(); if (width < 600) await row.tap(); else await row.click(); };
      const seen = sel => p.waitForFunction(s => [...document.querySelectorAll(s)].some(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'), sel, { timeout: 60000 }).then(() => true, () => false);
      await pick('print', 'Print this page'); await p.waitForFunction(() => window._printed, null, { timeout: 60000 }); ok(await p.evaluate(() => window._printed === 1 && !document.querySelector('#cmdkOv.open')), `${width}: prints the page, Search closed first`);
      await pick('color', 'Color theme'); ok(await seen('#palettePop.open'), `${width}: the color themes open`);
      const box = await p.evaluate(() => { const r = document.querySelector('#palettePop').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map(Math.round); }); ok(box.every(v => v >= 0), `${width}: and fit the screen ${box}`);
      await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('#palettePop').classList.remove('open'));
      await pick('pin a page', 'Choose your pages'); ok(await p.waitForFunction(() => { const b = document.querySelector('[data-npa="edit"][aria-pressed="true"]'), r = b && b.getBoundingClientRect(); return b && r.width && r.left >= 0 && r.top >= 0 && r.bottom <= innerHeight; }, null, { timeout: 60000 }).then(() => true, () => false), `${width}: the menu opens to choose your pages`);
      // closing the menu steps back in the history: on a busy computer that is reported late, and would close the next Search
      await p.evaluate(() => new Promise(r => { addEventListener('popstate', () => setTimeout(r, 50), { once: true }); setTimeout(r, 3000); document.querySelector('[data-npa="edit"]').click(); document.body.classList.remove('nav-open'); }));
      await pick('mileage', 'Expenses'); await p.waitForFunction(() => document.querySelector('.view.active').id === 'view-expenses'); n++;
      await pick('report a bug', 'Send feedback'); ok(await seen('#contactModal.open'), `${width}: feedback opens`);
      await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      if (accounts) for (const [q, want, pane] of [['password', 'Your name, email', 'account'], ['two factor', 'Sign-in codes', 'security'], ['notifications', 'Preferences', 'prefs']]) {
        await pick(q, want); ok(await seen(`section[data-pane="${pane}"]`), `${width}: ${pane} opens`); await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); }
      if (width < 600) { await p.evaluate(() => openCmdk()); await p.locator('.cmdk-x').tap(); ok(await p.waitForFunction(() => !document.querySelector('#cmdkOv.open'), null, { timeout: 60000 }).then(() => true, () => false), 'Cancel closes Search on a phone'); }
      await pick('tutorial', 'Take the tour'); ok(await seen('#tourModal.open'), `${width}: the tour starts`);
      assert.deepStrictEqual(errors, [], `${width}: no errors`); n++;
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`searchwords: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error('searchwords FAILED:', e.message); process.exit(1); });
