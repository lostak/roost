'use strict';
// Two quick taps are two saves (the page's TAKING TURNS block). Working down a list fast, a second change used to be
// dropped without a word when the first was still being saved. Every section's saver, in the real page with a slow server:
// both changes arrive, in order and one at a time; a double tap is one; "the third entry" waits for a fresh page; a save
// that fails lets the next one through; and what still waits when the page is closed is sent.
// The same file in Roost and HiStak. Run: node test/turns.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const root = path.join(__dirname, '..'), page = fs.existsSync(path.join(root, 'app.js')) ? 'app.js' : 'index.html', src = fs.readFileSync(path.join(root, page), 'utf8').replace(/\r\n/g, '\n');
const SAVERS = [['saSend', 'set-aside'], ['duoSend', 'same-person'], ['zpSend', 'no-pay'], ['anuSend', 'annuities'], ['ktSend', 'contract'], ['dpPost', 'disputes'], ['rdPost', 'ready'], ['t6Post', 't65'], ['rvPost', 'reviews'], ['plPost', 'plan'], ['pqPost', 'prospects'],
  ['tuPost', 'trueups'], ['refPost', 'referrals'], ['apPost', 'apps'], ['tcPost', 'touch'], ['lpPost', 'lapses'], ['tdPost', 'todos'], ['coPost', 'costs'], ['ncPost', 'newclients'], ['lsPost', 'lists'], ['soPost', 'soa']];

// ---- no saver drops a change, and each gives its turn back ----
eq([...src.matchAll(/if\((_\w*Busy)\) return[^;]*;/g)].map(m => m[1]), ['_cgBusy'], 'only the calls counted keep a line of their own (cgWait)');
for (const [f, url] of SAVERS) {
  const i = src.indexOf(`async function ${f}(`), body = src.slice(i, src.indexOf('\nasync function ', i + 10)); ok(i > 0, f);
  ok(body.includes(`if(!await myTurn('${url}',`) && body.includes(`finally{ turnOver('${url}'); }`) && body.includes(`fetch('/api/${url}'`), `${f} waits for its turn and gives it back`);
}
eq((src.match(/await myTurn\(/g) || []).length, (src.match(/finally\{ turnOver\(/g) || []).length + 1, 'every turn taken is given back');   // the messages' own save gives it back in two places

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`turns: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(60000); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now) }));
    let log = [], open = 0, most = 0, fail = 0;
    await ctx.route(/\/api\/(?:set-aside|same-person|no-pay|annuities|contract|disputes|ready|t65|reviews|plan|prospects|trueups|referrals|apps|touch|lapses|todos|costs|newclients|lists|soa)$/, async r => {
      if (r.request().method() === 'GET') return r.continue();
      open++; most = Math.max(most, open); log.push(r.request().postDataJSON()); await new Promise(g => setTimeout(g, 120)); open--;
      if (fail > 0) { fail--; return r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }); }
      return r.fulfill({ contentType: 'application/json', body: '{"status":"ok"}' });
    });
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    for (const [f, url] of SAVERS) {
      log = []; most = 0;
      const mk = k => f === 'saSend' ? { file: k, date: '2026-01-01', net: 1, holder: 'x' } : { action: 'test', id: k };
      await p.evaluate(async ([f, a, b]) => { const go = window[f] || eval(f); await Promise.all([go(a, ''), go(a, ''), go(b, '')]); }, [f, mk('a'), mk('b')]);
      eq(log.map(x => x.id || x.file), ['a', 'b'], `${f}: both changes arrive in order, and a double tap is one`); eq(most, 1, `${f}: one at a time`);
      eq(await p.evaluate(u => [(_turns[u] || []).length, turnsWait()], url), [0, 0], `${f}: nothing left waiting`);
    }
    // one that fails says so, and the next goes through
    log = []; fail = 1; const got = await p.evaluate(() => Promise.all([tcPost({ action: 'test', id: 'a' }, ''), tcPost({ action: 'test', id: 'b' }, '')]).then(l => l.map(x => x && x.status)));
    eq([got, log.length], [[null, 'ok'], 2], 'a save that fails does not hold up the next');
    // entries are numbered: the second of two quick ones asks for a moment, another client's goes through
    log = []; await p.evaluate(() => Promise.all([tcPost({ action: 'remove', id: 'a', i: 0 }, ''), tcPost({ action: 'remove', id: 'a', i: 1 }, ''), tcPost({ action: 'remove', id: 'b', i: 1 }, '')]));
    eq(log.map(x => [x.id, x.i]), [['a', 0], ['b', 1]], 'never another entry than the one tapped');
    await p.evaluate(() => { tcPost({ action: 'remove', id: 'a', i: 0 }, ''); tcPost({ action: 'remove', id: 'a', i: 1 }, ''); }); ok(await p.evaluate(() => /Still saving the last change/.test(document.getElementById('fuToastMsg').textContent)), 'and it says so');
    await p.waitForFunction(() => !(_turns.touch || []).length);
    // the way it is used: three people on Keep in touch, as fast as the taps go
    log = []; await p.evaluate(() => gotoView('touch')); await p.waitForTimeout(300);
    const sel = '#view-touch select'; const many = await p.evaluate(sel => { const s = [...document.querySelectorAll(sel)].filter(x => [...x.options].some(o => o.value === 'called' || /^Called$/.test(o.textContent))).slice(0, 3);
      for (const x of s) { x.value = [...x.options].find(o => /^Called$/.test(o.textContent)).value; x.dispatchEvent(new Event('change', { bubbles: true })); } return s.length; }, sel);
    eq(many, 3); await p.waitForFunction(() => (_turns.touch || []).length === 0); eq([log.length, new Set(log.map(x => x.id)).size >= 2], [3, true], 'three taps are three calls logged');
    // a refused field in a folded part of a form: the fold opens and the field has the cursor (Save did nothing at all)
    await p.evaluate(() => { gotoView('rates'); ktOpen({ f: 'ms', k: 'p' }); const d = document.querySelector('.kt-more'); document.getElementById('ktT').value = '-5'; document.getElementById('ktC').value = 'Humana'; document.getElementById('ktN').value = '10'; d.open = false; });
    log = []; await p.click('#ktForm [type=submit]'); await p.waitForFunction(() => document.activeElement.id === 'ktT');
    eq([await p.evaluate(() => document.querySelector('.kt-more').open), log.length], [true, 0], 'the folded field that is refused is shown');
    // closing the page sends what waits
    await ctx.unrouteAll(); await p.unrouteAll(); const said = ['Closing one', 'Closing two', 'Closing three'];
    await p.evaluate(l => { for (const text of l) tdPost({ action: 'add', text, date: isoToday() }); }, said); await p.goto('about:blank');
    let has = [], last = null; for (let i = 0; i < 50 && has.length < 3; i++) { await A.wait(100); const d = JSON.parse((await A.request('GET', '/api/data')).body); has = said.filter(s => JSON.stringify(d.todos || {}).includes(s)); last = d; }
    eq(has, said, 'the page was closed with two still waiting, and the server has all three');
    eq(said.map(s => last.agenda.items.filter(i => i.kind === 'todo' && i.title === s).length), [1, 1, 1], 'each once');
    eq(errs, [], 'no script error'); await ctx.close();
  } catch (e) { console.error(e); process.exit(1); }
  await browser.close(); console.log(`turns: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
