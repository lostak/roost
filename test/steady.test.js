'use strict';
// A save on a bad connection (steady.js; the same file and the same test in Roost and HiStak).
//  1. the server's half on its own: a save that comes in twice is answered twice and done once, also while the first is
//     still being worked on; a refusal isn't remembered; one account can't get another's answer; it stays bounded.
//  2. in headless Chromium, on the real server: a to-do added with no connection is kept on the page, said so, and saved
//     once when it's back; one whose answer got lost is there once; a server that is starting again (503) is waited for;
//     saves arrive in the order they were made; "Don't save" lets go; nothing is written on the device.
// Playwright is not a dependency: without it part 2 prints "skipped". Run: node test/steady.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const { HOME, HISTAK, start, request, cookieFor } = require('./fixtures/realapp.js');
const S = require('../steady.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let n = 0;
const ok = (v, m) => { assert.ok(v, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

async function serverHalf() {
  let done = 0, now = 0, hold = null, code = 200; const box = S.answers({ now: () => now, max: 5 });
  const srv = http.createServer((q, r) => {
    if (box.once(q.headers['x-who'] || 'me', q, r)) return;
    let t = ''; q.on('data', d => { t += d; }); q.on('end', async () => { if (hold) await hold; done++; r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ status: 'ok', n: done, t })); });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const post = (id, who, body) => new Promise((yes, no) => { const q = http.request({ host: '127.0.0.1', port: srv.address().port, method: 'POST', headers: Object.assign({ 'x-who': who || 'me' }, id ? { 'x-save-id': id } : {}) }, x => { let t = ''; x.on('data', d => { t += d; }); x.on('end', () => yes([x.statusCode, JSON.parse(t).n, x.headers['x-saved-before'] || '', x.headers['content-type']])); }); q.on('error', no); q.end(body || 'a'); });
  const id = c => c.repeat(24), J = 'application/json';
  eq([await post(id('a')), await post(id('a')), await post(id('b'))], [[200, 1, '', J], [200, 1, '1', J], [200, 2, '', J]], 'the same save twice: one done, the same answer');
  eq((await post(id('a'), 'other'))[1], 3, 'another account with the same id: its own');
  eq([(await post(''))[1], (await post(''))[1], (await post('short'))[1]], [4, 5, 6], 'without a proper id: every one is done, as before');
  let go; hold = new Promise(r => { go = r; }); const two = [post(id('c')), post(id('c'))]; await new Promise(r => setTimeout(r, 60)); go(); hold = null;
  eq((await Promise.all(two)).map(x => x[1]), [7, 7], 'the second try waits for the first one\'s answer');
  code = 500; await post(id('d')); code = 200; eq((await post(id('d')))[1], 9, 'one that failed is done at the next try');
  for (const c of 'efghijk') await post(id(c)); ok(box.size() <= 6, `it stays small (${box.size()})`);
  now += 21 * 60e3; await post(id('z')); eq(box.size(), 1, 'and forgets after twenty minutes');
  srv.close();
}

(async () => {
  await serverHalf();
  ok(S.SAVES.length > 20 && !S.SAVES.some(u => /login|password|account|2fa|upload|\/ai/.test(u)), 'only saves are sent again: no sign-in, no password, no file, no question');
  const KEPT = /^\/api\/(goals|expenses)$/;   // these have their own copy on the device until they're saved
  const src = read(HISTAK ? 'app.js' : 'index.html'), posts = [...new Set([...src.matchAll(/fetch\('(\/api\/[a-z0-9-]+)[^']*',\{method:'POST',(?!steady:false)/g)].map(m => m[1]))].filter(u => !KEPT.test(u));
  const NOT = /^\/api\/(logout|account|ai|ai-key|upload|contact|dev-unlock|mobile-sync-dir|admin|2fa|login|agency|org|import|statement|user|download|carriers?-?file)/;
  eq(posts.filter(u => !S.SAVES.includes(u) && !NOT.test(u)), [], 'every save the page makes is one of them');
  const html = read('index.html'); ok(html.indexOf('fresh.js"></script>') < html.indexOf('steady.js"></script>') && html.indexOf('steady.js"></script>') < html.indexOf('</head>'), 'the page loads it before anything saves');

  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (e) { console.log('steady: browser part skipped (Playwright not installed)'); }
  await start();
  const todos = async () => { const d = JSON.parse((await request('GET', '/api/data')).body); return d.agenda.items.filter(i => i.kind === 'todo').map(i => i.title); };
  if (chromium) {
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 800 } }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept());
      await p.goto(HOME + '#/agenda'); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.querySelector('#view-agenda.active')); await p.waitForTimeout(500);
      await p.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.__r = {}; window.save = t => { __r[t] = 'asked'; tdPost({ action: 'add', text: t, date: isoToday() }).then(j => { __r[t] = j ? 'saved' : 'not saved'; }); }; window.raw = t => fetch('/api/todos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', text: t, date: isoToday() }) }).then(r => r.json()).then(j => { __r[t] = j.status; }, e => { __r[t] = e.message; }); });
      const r = t => p.evaluate(x => window.__r[x], t), until = async (f, what) => { for (let i = 0; i < 60; i++) { if (await f()) return ok(true, what); await p.waitForTimeout(150); } ok(false, what); };
      const bar = () => p.evaluate(() => (document.getElementById('steadyBar') || {}).textContent || '');

      await p.evaluate(() => save('Order cards')); await until(async () => await r('Order cards') === 'saved', 'with a connection: as always'); eq(await bar(), '', 'and nothing is said');

      await ctx.setOffline(true); await p.evaluate(() => save('Call from the dead spot'));
      await until(async () => /1 change isn\u2019t saved yet: no connection\. Keep this page open/.test(await bar()), 'no connection: the page says that it is kept');
      eq([await r('Call from the dead spot'), await p.evaluate(() => Fresh.safe()), (await todos()).includes('Call from the dead spot')], ['asked', false, false], 'the save goes on, and the page isn\'t renewed under it');
      const b = await p.evaluate(() => { const x = document.getElementById('steadyBar').getBoundingClientRect(); return [x.left, innerWidth - x.right, x.top]; }); ok(b[0] >= 8 && b[1] >= 8 && b[2] >= 0, `the line fits on a phone (${b.map(Math.round)})`);
      ok(!(await p.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes('dead spot'), 'what was typed is not written on the device');
      await p.evaluate(() => { raw('second'); raw('third'); raw('third'); }); await until(async () => /^[34] changes aren/.test(await bar()), 'more wait behind it');
      await ctx.setOffline(false);
      await until(async () => await r('Call from the dead spot') === 'saved' && await r('third') === 'ok', 'connection back: saved by itself'); await until(async () => !(await bar()), 'and the line is gone');
      const now = await todos(); eq(['Call from the dead spot', 'second'].map(t => now.filter(x => x === t).length), [1, 1], 'each once');

      let cut = 1; await p.route('**/api/todos', async x => { if (cut-- > 0) { await x.fetch(); return x.abort(); } return x.continue(); });
      await p.evaluate(() => save('Answer got lost')); await until(async () => await r('Answer got lost') === 'saved', 'the first try arrived, its answer didn\'t'); await p.unroute('**/api/todos');
      eq((await todos()).filter(x => x === 'Answer got lost').length, 1, 'it is there once');
      let busy = 2; await p.route('**/api/todos', x => busy-- > 0 ? x.fulfill({ status: 503, body: 'starting' }) : x.continue());
      await p.evaluate(() => save('While it restarts')); await until(async () => await r('While it restarts') === 'saved', 'a server that is starting again is waited for'); await p.unroute('**/api/todos');

      await ctx.setOffline(true); await p.evaluate(() => save('Never mind')); await until(async () => !!(await bar()), 'waiting again');
      await p.click('#steadyBar button'); await until(async () => await r('Never mind') === 'not saved', '"Don\'t save" lets go of it'); await ctx.setOffline(false); await p.waitForTimeout(800);
      eq([(await todos()).includes('Never mind'), await bar()], [false, ''], 'and it isn\'t saved after all');
      await ctx.setOffline(true); await p.evaluate(() => { tdOpen(); const i = document.getElementById('tdIn'); i.value = 'From the sheet'; i.dispatchEvent(new Event('input', { bubbles: true })); tdSave(); }); await until(async () => !!(await bar()), 'the same from the to-do sheet');
      ok(await p.evaluate(() => { const b = document.querySelector('#steadyBar button').getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === document.querySelector('#steadyBar button'); }), 'with the line in front of the sheet');
      ok(await p.evaluate(() => { const b = document.getElementById('steadyBar'), at = () => b.getBoundingClientRect().bottom, low = at(); Object.defineProperty(visualViewport, 'height', { configurable: true, value: innerHeight - 300 }); visualViewport.dispatchEvent(new Event('resize')); const up = at(); delete visualViewport.height; visualViewport.dispatchEvent(new Event('resize')); return Math.round(low - up) === 300 && at() === low; }), 'and above the keyboard'); await p.evaluate(() => tdSave());
      eq(await p.evaluate(() => { const i = document.getElementById('tdIn'); i.focus(); return document.activeElement === i; }), false, 'nothing in the sheet can be changed meanwhile');
      await ctx.setOffline(false); await until(() => p.evaluate(() => !document.getElementById('tdIn')), 'the sheet closes once it is saved'); eq((await todos()).filter(x => x === 'From the sheet').length, 1, 'once, though Save was tapped twice');
      let hang = 1; await p.route('**/api/todos', async x => { if (hang-- > 0) await new Promise(r => setTimeout(r, 6000)); return x.continue(); }); await p.evaluate(() => { tdOpen(); const i = document.getElementById('tdIn'); i.value = 'A slow one'; i.dispatchEvent(new Event('input', { bubbles: true })); tdSave(); });
      eq(await bar(), '', 'one that takes a moment: nothing is said'); await until(async () => !!(await bar()), 'one that hangs: it is'); await until(async () => !(await bar()), 'until it is through'); await until(() => p.evaluate(() => !document.getElementById('tdIn')), 'and the sheet closes'); eq([await p.evaluate(() => [!!document.getElementById('tdIn'), document.querySelectorAll('[inert]').length]), (await todos()).filter(x => x === 'A slow one').length], [[false, 0], 1], 'saved once, and nothing is left standing still');
      eq(errors, [], 'no page errors');

      // On a plane with Tailscale the browser says it is online all the same: what the tries find counts. A server on
      // this very PC that doesn't answer is only starting again.
      const js = read('steady.js'); let gone = 2; const got = [];
      const far = http.createServer((q, r) => { if (q.method === 'POST') { if (gone-- > 0) return q.socket.destroy(); got.push(q.headers['x-save-id']); q.resume(); return r.end('{}'); } r.setHeader('Content-Type', 'text/html'); r.end(`<meta name="build" content="x"><div></div><script>${js}</script>`); });
      await new Promise(g => far.listen(0, '127.0.0.1', g));
      const away = await chromium.launch({ args: ['--host-resolver-rules=MAP agent.test 127.0.0.1', '--no-proxy-server'] });
      try {
        for (const [host, says] of [['agent.test', true], ['127.0.0.1', false]]) {
          gone = 2; got.length = 0; const q = await away.newPage(); await q.goto(`http://${host}:${far.address().port}/`);
          await q.evaluate(() => { fetch('/api/todos', { method: 'POST', body: '{}' }).then(() => { window.__done = 1; }); }); await q.waitForSelector('#steadyBar');
          eq(await q.evaluate(() => [navigator.onLine, /no connection/.test(document.getElementById('steadyBar').textContent)]), [true, says], `${host}: ${says ? 'nobody there is no connection, whatever the browser thinks' : 'the server on this PC is starting again'}`);
          await q.waitForFunction(() => window.__done); eq(got.length, 1, 'and it goes through once'); await q.close();
        }
      } finally { await away.close(); far.close(); }
    } finally { await browser.close(); }
  }
  console.log(`steady: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
