'use strict';
// Never an old page (fresh.js; the same file in Roost and HiStak, and so is this test). Dec 26 2026: a phone kept the
// old page after an update, in several of our apps.
//  1. server half: the build changes when any file of the page changes (and only then), the page is stamped with it and
//     never kept, /build.json gives the same one.
//  2. in headless Chromium, against a server that is updated under an open page: coming back moves into the new page
//     at the same view and place; a glance away, a half-written box, an open box, call mode and a page still loading don't;
//     a quiet page moves by itself, a busy one waits; a server that keeps saying "newer" can't make it reload for ever;
//     no signal and a page with no server behind it do nothing.
//  3. the app is wired: the page loads fresh.js, the server serves it, Roost for Windows ships it, the phone build has none.
// Playwright is not a dependency: without it part 2 prints "skipped". Run: node test/fresh.test.js
const assert = require('assert');
const fs = require('fs');
const http = require('./fixtures/localhttp.js');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const F = require('../fresh.js');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const HISTAK = fs.existsSync(path.join(ROOT, 'app.css'));
let n = 0;
const ok = (v, m) => { assert.ok(v, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- 1. the server half, on a small page of its own ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-'));
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* the temp folder's own cleaning */ } });
let tick = 0;
const put = (f, t) => { const p = path.join(dir, f); fs.writeFileSync(p, t); const d = new Date(1.7e12 + ++tick * 1000); fs.utimesSync(p, d, d); };
const PAGE = v => `<!DOCTYPE html><html><head><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/app.css"><script src="/fresh.js"></script></head>
<body><h1 id="v">${v}</h1><input id="note"><input id="find" type="search"><div id="tall" style="height:3000px"></div><script src="app.js"></script></body></html>`;
put('index.html', PAGE('one')); put('app.css', 'h1{color:red}'); put('app.js', 'window.V=1;'); put('fresh.js', read('fresh.js')); put('server-only.js', '1');
eq(F.filesOf(PAGE('x')), ['index.html', 'app.css', 'fresh.js', 'app.js'], 'the page\'s own files are read from the page');
const b1 = F.build(dir);
ok(/^[0-9a-f]{16}$/.test(b1), 'a build is a short digest');
put('server-only.js', '2'); eq(F.build(dir), b1, 'a file the page doesn\'t load is not a new page');
put('app.js', 'window.V=1;'); eq(F.build(dir), b1, 'the same bytes saved again are the same build');
put('app.js', 'window.V=2;'); const b2 = F.build(dir); ok(b2 !== b1, 'a changed script is a new build');
put('app.css', 'h1{color:blue}'); const b3 = F.build(dir); ok(b3 !== b2, 'so is a changed style');
put('index.html', PAGE('two')); ok(F.build(dir) !== b3, 'and a changed page');
const all = F.filesOf(read('index.html'));
ok(all.includes('fresh.js') && all.includes('todos.js') && (!HISTAK || (all.includes('app.js') && all.includes('app.css'))), 'the app\'s real page: its scripts and styles count');

// ---- 3. wiring ----
const server = read('server.js');
ok(/<script src="\/?fresh\.js"><\/script>/.test(read('index.html').split('</head>')[0]), 'the page loads fresh.js');
ok(/fresh\.page\((?:res|squeeze\.through\(res\)), (HERE|APP_DIR)\)/.test(server) && /fresh\.PATH\)\s*return fresh\.answer\(res, (HERE|APP_DIR)\)/.test(server), 'the server sends the page and its build through fresh.js');
if (HISTAK) ok(/PAGE_SCRIPTS = new Set\(\[[^\]]*'\/fresh\.js'/.test(server), 'the server serves /fresh.js');
else {
  ok(/url === '\/fresh\.js'/.test(server), 'the server serves /fresh.js');
  ok(/"fresh\.js"/.test(read('desktop/scripts/sync-core.js')), 'Roost for Windows ships fresh.js');
  ok(/fresh\.js left out/.test(read('mobile/build.js')), 'the phone build has no server behind it, so no fresh.js');
}

// ---- 2. an open page while the server is updated ----
let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('fresh: browser part skipped (Playwright not installed)'); }

(async () => {
  let down = false, lie = '', asked = 0;
  const srv = http.createServer((q, r) => {
    const u = q.url.split('?')[0];
    if (u === F.PATH) { asked++; if (down) return q.socket.destroy(); if (lie) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ build: lie })); } return F.answer(r, dir); }
    if (u === '/') return F.page(r, dir);
    const f = path.join(dir, path.basename(u));
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': u.endsWith('.css') ? 'text/css' : 'text/javascript', 'Cache-Control': 'no-cache' }); r.end(fs.readFileSync(f));
  });
  await new Promise(done => srv.listen(0, '127.0.0.1', done));
  const at = `http://127.0.0.1:${srv.address().port}/`;
  const get = u => new Promise((done, bad) => http.get(u, r => { let t = ''; r.on('data', d => { t += d; }); r.on('end', () => done({ h: r.headers, t })); }).on('error', bad));
  const sent = await get(at);
  eq(sent.h['cache-control'], 'no-store', 'the page is never kept');
  ok(sent.t.includes(`<head><meta name="build" content="${F.build(dir)}">`), 'the page is stamped with its build');
  const told = await get(at + 'build.json');
  eq([JSON.parse(told.t).build, told.h['cache-control']], [F.build(dir), 'no-store'], '/build.json gives the same build');

  if (chromium) {
    const browser = await chromium.launch();
    try {
      let v = 0;
      const update = () => { put('index.html', PAGE('v' + ++v)); return 'v' + v; };
      const open = async (url) => {
        const p = await (await browser.newContext({ viewport: { width: 412, height: 800 } })).newPage();
        await p.clock.install();
        p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
        await p.addInitScript(() => { window.__hid = false; Object.defineProperty(document, 'hidden', { get: () => window.__hid }); });
        await p.goto(url || at);
        return p;
      };
      const away = async (p, ms) => {
        await p.evaluate(() => { window.__hid = true; document.dispatchEvent(new Event('visibilitychange')); });
        await p.clock.fastForward(ms);
        await p.evaluate(() => { window.__hid = false; document.dispatchEvent(new Event('visibilitychange')); });
        await p.waitForTimeout(400); await p.waitForLoadState();
      };
      const shows = p => p.textContent('#v');

      let was = update(), p = await open(at + '#/clients');
      await p.evaluate(() => { scrollTo(0, 900); window.__same = 1; });
      await away(p, 90e3);
      eq(await p.evaluate(() => window.__same), 1, 'nothing new: no reload');
      let now = update();
      await away(p, 30e3); eq(await shows(p), was, 'a glance at another app: left alone');
      await away(p, 90e3); eq(await shows(p), now, 'back after a while: the new page');
      await p.clock.runFor(1000); await p.waitForTimeout(100);
      eq(await p.evaluate(() => [location.hash, Math.round(scrollY)]), ['#/clients', 900], 'on the same view, at the same place');

      const held = async (what, set, clear) => {
        const old = await shows(p); const neu = update();
        await p.evaluate(set); await away(p, 90e3); eq(await shows(p), old, `${what}: the page stays`);
        await p.evaluate(clear); await away(p, 90e3); eq(await shows(p), neu, `${what} over: the new page`);
      };
      await held('a box being typed in', () => document.getElementById('note').focus(), () => document.activeElement.blur());
      await held('a half-written note', () => { const e = document.getElementById('note'); e.value = 'call Ann'; e.dispatchEvent(new Event('input', { bubbles: true })); e.blur(); }, () => { document.getElementById('note').value = ''; });
      await held('an open box', () => { const d = document.createElement('div'); d.id = 'bx'; d.setAttribute('aria-modal', 'true'); d.textContent = 'New call list'; document.body.prepend(d); }, () => document.getElementById('bx').remove());
      await held('call mode', () => document.body.classList.add('cm-on'), () => document.body.classList.remove('cm-on'));
      await held('something loading', () => { const d = document.createElement('div'); d.id = 'bz'; d.className = 'spinner'; d.textContent = '.'; document.body.prepend(d); }, () => document.getElementById('bz').remove());
      was = await shows(p); now = update();
      await p.evaluate(() => { const e = document.getElementById('find'); e.value = 'ann'; e.dispatchEvent(new Event('input', { bubbles: true })); e.style.display = 'none'; e.style.display = ''; });
      await away(p, 90e3); eq(await shows(p), now, 'a search left in its box is no reason to stay old');

      // in the middle of a visit
      was = await shows(p); now = update();
      await p.clock.runFor(9.5 * 60e3); await p.dispatchEvent('body', 'pointerdown'); await p.clock.runFor(60e3); await p.waitForTimeout(200);
      eq(await shows(p), was, 'someone is using it: not under their hands');
      await p.clock.runFor(3 * 60e3); await p.waitForTimeout(500); await p.waitForLoadState();
      eq(await shows(p), now, 'two quiet minutes later: the new page');

      down = true; was = await shows(p); update(); await away(p, 90e3); eq(await shows(p), was, 'no signal: the page goes on'); down = false;
      await away(p, 90e3); eq(await shows(p), 'v' + v, 'signal back: the new page');

      lie = 'feedfeedfeedfeed'; let loads = 0; p.on('load', () => loads++);
      for (let i = 0; i < 4; i++) await away(p, 90e3);
      eq(loads, 1, 'a server that always says "newer" is followed once, not for ever'); lie = '';
      eq(p.errors, [], 'no page errors');

      // a page with no server behind it: no stamp
      asked = 0; const q = await (await browser.newContext()).newPage();
      await q.route('**/plain', r => r.fulfill({ contentType: 'text/html', body: PAGE('app').replace('/fresh.js', at + 'fresh.js') }));
      await q.goto(at + 'plain'); eq(await q.evaluate(() => typeof window.Fresh), 'undefined', 'no stamp: nothing runs'); eq(asked, 0, 'and nothing is asked');
    } finally { await browser.close(); }
  }
  srv.close();
  console.log(`fresh: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
