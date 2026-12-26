'use strict';
// Changed on another device while a page is open (fresh.js data(), /api/data-key; the same test in Roost and HiStak).
// The real server and the real page, on a small made-up book:
//  1. /api/data says what its numbers were made from (X-Data-Key) and /api/data-key says the same without building them;
//     a write, another holder view and nothing else change it, and it is no longer than a digest (no book data in it).
//  2. in headless Chromium: a to-do added on another device is on the page after coming back to it, at the same view and
//     place, without a word; a half-written to-do is never redrawn away; with nothing new nothing is read again; a page
//     nobody touches asks nothing (it can't keep a sign-in alive), one that is used gets it after two quiet minutes.
//  3. looking at pages saves nothing; Taxes follows the statements until something is typed; what was once set on this
//     device doesn't win over a later change made on another one; without a connection it is kept and saved later.
// Playwright is not a dependency: without it part 2 prints "skipped". Run: node test/otherdevice.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const http = require('./fixtures/localhttp.js');
const { bigBook } = require('./fixtures/big-book.js');
const ROOT = path.join(__dirname, '..');
const HISTAK = fs.existsSync(path.join(ROOT, 'app.css'));
let n = 0;
const ok = (v, m) => { assert.ok(v, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'))[1]);
const PORT = 7600 + Math.floor(Math.random() * 300), AT = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'otherdevice-'));
const BOOK = bigBook({ clients: 60, weeks: 40 });
let child = null, cookie = '';
process.on('exit', () => { if (child) child.kill(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* the temp folder's own cleaning */ } });

function request(method, p, body) {
  return new Promise((done, bad) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}) }, x => {
      const c = []; x.on('data', d => c.push(d)); x.on('end', () => done({ status: x.statusCode, headers: x.headers, body: Buffer.concat(c).toString() }));
    });
    r.on('error', bad); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function start() {
  if (HISTAK) {
    process.env.HISTAK_DATA = tmp; process.env.PORT = String(PORT); process.env.HISTAK_LOG = 'json';
    delete process.env.HISTAK_SECURE; delete process.env.NODE_ENV;
    const auth = require('../auth.js'), { db } = require('../db.js');
    require('../log.js').setSink(() => {});
    auth.createUser('agent', 'other-device-1', { status: 'active', email: 'agent@example.com' });
    const id = auth.getUserByName('agent').id;
    const ins = db.prepare('INSERT INTO statements(user_id, sha256, orig_name, canonical, date, year, bytes, uploaded, rec_json, parse_version) VALUES(?,?,?,?,?,?,?,?,?,?)');
    BOOK.forEach((r, i) => ins.run(id, 'h' + i, `s-${i}.pdf`, null, r.date, +String(r.date).slice(0, 4), 1000, '2026-11-20T12:00:00Z', JSON.stringify(r), PARSE_VERSION));
    require('../server.js');
  } else {
    const home = path.join(tmp, 'roost'), cache = {};
    fs.mkdirSync(home); fs.mkdirSync(path.join(tmp, 'Clients'));
    BOOK.forEach((rec, i) => {
      const dir = path.join(tmp, 'Statements', String(rec.year)), pdf = path.join(dir, `book-${i}.pdf`);
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(pdf, '%PDF-1.4 synthetic');
      cache[pdf] = { mtime: fs.statSync(pdf).mtimeMs, v: PARSE_VERSION, rec };
    });
    fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify(cache));
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ convention_level: 'Gold' }));
    child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_HOST: '127.0.0.1', ROOST_TAILNET_ONLY: '' }, stdio: 'ignore' });
  }
  for (let i = 0; i < 200; i++) { try { await request('GET', '/build.json'); break; } catch (e) { await wait(100); } }
  if (HISTAK) cookie = (await request('POST', '/api/login', { username: 'agent', password: 'other-device-1' })).headers['set-cookie'][0].split(';')[0];
}
const elsewhere = async text => eq((await request('POST', '/api/todos', { action: 'add', text })).status, 200, `the other device adds "${text}"`);

(async () => {
  await start();
  const key = async q => JSON.parse((await request('GET', '/api/data-key' + (q || ''))).body).key;
  const d = await request('GET', '/api/data');
  eq([d.status, await key()], [200, d.headers['x-data-key']], 'the page can tell what its numbers were made from');
  ok(/^[0-9a-f]{64}$/.test(await key()), 'by a digest, with nothing of the book in it');
  ok(await key('?holder=__personal__') !== await key(), 'one of the two books is something else');
  const before = await key(); await elsewhere('Order cards');
  const after = await key(); ok(after !== before, 'a change is a new key');
  eq([await key(), (await request('GET', '/api/data')).headers['x-data-key']], [after, after], 'and stays that one until the next');
  if (HISTAK) { const had = cookie; cookie = ''; eq((await request('GET', '/api/data-key')).status, 401, 'only signed in'); cookie = had; }

  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (e) { console.log('otherdevice: browser part skipped (Playwright not installed)'); }
  if (chromium) {
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 800 } });
      if (cookie) await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: AT }]);
      const p = await ctx.newPage(), errors = [], calls = { key: 0, data: 0 };
      p.on('pageerror', e => errors.push(e.message));
      p.on('request', r => { const u = new URL(r.url()).pathname; if (u === '/api/data-key') calls.key++; if (u === '/api/data') calls.data++; });
      await p.addInitScript(() => { window.__hid = false; Object.defineProperty(document, 'hidden', { get: () => window.__hid }); });
      await p.clock.install();
      await p.goto(AT + (HISTAK ? '/app' : '/') + '#/agenda');
      await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.querySelector('#view-agenda.active'));
      await p.clock.runFor(3000);
      if (await p.evaluate(() => !!document.querySelector('.tour,#tour,[aria-modal="true"]'))) await p.keyboard.press('Escape');
      const has = t => p.evaluate(x => (DATA.todos && JSON.stringify(DATA.todos).includes(x)) && document.querySelector('#view-agenda').textContent.includes(x), t);
      const away = async ms => {
        await p.evaluate(() => { window.__hid = true; document.dispatchEvent(new Event('visibilitychange')); });
        await p.clock.fastForward(ms);
        await p.evaluate(() => { window.__hid = false; document.dispatchEvent(new Event('visibilitychange')); });
        await p.waitForTimeout(900); await p.clock.runFor(1500); await p.waitForTimeout(150);
      };
      ok(await has('Order cards'), 'the page opens with the first to-do');
      await p.evaluate(() => { window.__same = 1; scrollTo(0, 260); }); const y = await p.evaluate(() => scrollY);

      let was = calls.data; await away(90e3);
      eq([calls.key, calls.data - was], [1, 0], 'nothing new: it asked, and read nothing again');
      await elsewhere('Call the bank'); await away(20e3);
      ok(!(await has('Call the bank')), 'a glance at another app: left alone');
      await away(90e3);
      ok(await has('Call the bank'), 'back after a while: the to-do from the other device is there');
      eq(await p.evaluate(() => [window.__same, location.hash, Math.round(scrollY)]), [1, '#/agenda', Math.round(y)], 'without a reload, on the same view, at the same place');
      ok(!(await p.evaluate(() => [...document.querySelectorAll('.toast,.fu-toast,#fuToast')].some(e => e.getClientRects().length && /Refreshed/.test(e.textContent)))), 'and without a word');

      await p.evaluate(() => { const i = document.createElement('input'); i.id = 'half'; i.type = 'text'; document.querySelector('#view-agenda').prepend(i); i.focus(); i.value = 'half a tho'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await elsewhere('Pick up forms'); await away(90e3);
      eq([await p.evaluate(() => (document.getElementById('half') || {}).value), await has('Pick up forms')], ['half a tho', false], 'something half written is never drawn over');
      await p.evaluate(() => { const i = document.getElementById('half'); i.value = ''; i.blur(); i.remove(); }); await away(90e3);
      ok(await has('Pick up forms'), 'and it comes once that is done');

      // in the middle of a visit
      const k = calls.key; await elsewhere('Send the renewal');
      for (let i = 0; i < 3; i++) { await p.clock.runFor(10 * 60e3 + 5e3); await p.waitForTimeout(150); }
      ok(calls.key - k <= 1 && !(await has('Send the renewal')) === (calls.key === k), 'a page nobody touches stops asking');
      const k2 = calls.key; await p.clock.runFor(10 * 60e3 + 5e3); eq(calls.key, k2, 'for good');
      await p.dispatchEvent('body', 'pointerdown'); await p.clock.runFor(10 * 60e3 + 5e3); await p.waitForTimeout(400); await p.clock.runFor(60e3); await p.waitForTimeout(700); await p.clock.runFor(1500);
      eq([calls.key - k2, await has('Send the renewal')], [1, true], 'one that is used asks, and has it when it is quiet');
      // nothing is written by looking, and what is typed here doesn't win over the other device for good
      const posts = []; p.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname + ' ' + r.postData()); });
      const go = async v => { await p.evaluate(x => gotoView(x), v); await p.clock.runFor(1200); await p.waitForTimeout(150); };
      const save = async (u, b) => eq((await request('POST', u, b)).status, 200, 'the other device saves ' + u + ' ' + JSON.stringify(b));
      const tax = () => p.evaluate(() => ({ income: +document.getElementById('taxIncome').value, def: taxDefaults().income, expenses: +document.getElementById('taxExpenses').value, note: document.getElementById('taxFollow').textContent }));
      const saved = async () => JSON.parse((await request('GET', '/api/data')).body);
      await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA); await p.clock.runFor(4000); await p.waitForTimeout(300);
      for (const v of ['tax', 'goals', 'expenses', 'convention', 'welcome']) if (await p.evaluate(x => !!document.getElementById('view-' + x), v)) await go(v);
      eq(posts, [], 'opening the app and looking around saves nothing');
      let t = await tax(); ok(t.def > 0 && t.income === t.def && t.note === '', 'the income on Taxes is what the statements point to');
      const yr = await p.evaluate(() => DATA.goals.current_year);
      await go('expenses'); await p.evaluate(() => { document.getElementById('exp_leads').value = '2400'; saveExpenses(); }); await p.waitForTimeout(400);
      await p.evaluate(() => renderTaxes()); eq((await tax()).expenses, 2400, 'and the expenses are the Expenses page\'s');
      const type = async (id, v) => { await p.evaluate(([i, x]) => { const e = document.getElementById(i); e.focus(); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); }, [id, v]); await p.clock.runFor(700); await p.waitForTimeout(300); };
      posts.length = 0; await type('taxIncome', '90000');
      eq(posts, ['/api/profile {"tax":{"income":90000}}'], 'only what was typed is saved');
      eq((await saved()).tax.config.income, 90000, 'and it is in the settings');
      ok(/Your saved income is \$90,000\./.test((await tax()).note), 'the page says that the statements point to something else');
      eq(await p.evaluate(() => Object.keys(localStorage).filter(k => /\.kept\./.test(k))), [], 'nothing stays behind on this device');
      await p.evaluate(() => document.querySelector('[data-taxfollow=income]').click()); await p.clock.runFor(700); await p.waitForTimeout(300);
      t = await tax(); eq([t.income, t.note, (await saved()).tax.config.income], [t.def, '', 0], 'one tap goes back to the statements\' figure');
      await type('taxOther', '50000'); await type('taxIncome', '80000'); await type('taxIncome', '');
      t = await tax(); eq([t.income, t.def > 0], [t.def, true], 'an emptied box does the same');

      await go('goals'); await p.evaluate(y => { document.getElementById('goalYear').value = y; document.getElementById('goalInput').value = '100000'; return saveGoal(); }, yr); await p.waitForTimeout(300);
      await save('/api/goals', { year: yr, net: 120000 }); await save('/api/profile', { tax: { other: 61000 } });
      await away(90e3); await p.waitForTimeout(300);
      eq(await p.evaluate(y => [goalsSaved()[y].net, +document.getElementById('taxOther').value], yr), [120000, 61000], 'a goal and a tax figure changed on the other device are the ones shown here');
      await p.route('**/api/goals', r => r.abort()); await p.evaluate(() => { document.getElementById('goalInput').value = '130000'; return saveGoal(); });
      eq(await p.evaluate(y => goalsSaved()[y].net, yr), 130000, 'no connection: it is kept here'); await p.unroute('**/api/goals');
      await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA); await p.waitForTimeout(500);
      eq([(await saved()).goals.config[yr].net, await p.evaluate(() => Object.keys(localStorage).filter(k => /\.kept\./.test(k)))], [130000, []], 'and saved when the page opens again');
      eq(errors, [], 'no page errors');
    } finally { await browser.close(); }
  }
  console.log(`otherdevice: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
