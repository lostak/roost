'use strict';
// Phone sync over Tailscale: tailnet.js rules, and server.js run as the background
// phone-sync copy (ROOST_TAILNET_ONLY=1) against a throwaway Commissions folder with
// one synthetic statement (seeded through the parse cache, so no real PDF is needed).
// Run: node test/tailnet.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const zlib = require('zlib');
const { spawn } = require('child_process');
const tn = require('../tailnet.js');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };

// ---------- tailnet.js ----------
const req = (addr, login) => ({ socket: { remoteAddress: addr }, headers: login ? { 'tailscale-user-login': login } : {} });
ok(tn.isLoopback('127.0.0.1') && tn.isLoopback('::1') && tn.isLoopback('::ffff:127.0.0.1'), 'loopback forms');
ok(!tn.isLoopback('100.64.0.3') && !tn.isLoopback('192.168.1.5') && !tn.isLoopback(''), 'non-loopback');
eq(tn.checkTailnetRequest(req('100.64.0.3', 'owner@example.com'), {}).ok, false, 'direct tailnet IP (not through Serve) is refused');
eq(tn.checkTailnetRequest(req('127.0.0.1'), {}).ok, false, 'local request without a Tailscale login is refused');
eq(tn.checkTailnetRequest(req('127.0.0.1', 'owner@example.com'), {}), { ok: true, login: 'owner@example.com' }, 'Serve request with a login');
eq(tn.checkTailnetRequest(req('127.0.0.1', 'Owner@Example.com'), { tailnet_owner: 'owner@example.com' }).ok, true, 'owner match ignores case');
eq(tn.checkTailnetRequest(req('127.0.0.1', 'someone@example.com'), { tailnet_owner: 'owner@example.com' }).code, 403, 'other login refused');
eq(tn.pathOf('/api/tailnet-sync/?x=1'), '/api/tailnet-sync', 'trailing slash and query ignored');
eq(tn.pathOf('/'), '/', 'root stays root');
ok(tn.etagFor('a') === tn.etagFor('a') && tn.etagFor('a') !== tn.etagFor('b'), 'etag is stable per body');

// ---------- server.js as the phone-sync copy ----------
const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[1]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-tailnet-'));
const home = path.join(root, 'roost');
const year = path.join(root, 'Statements', '2026');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(year, { recursive: true });
const pdf = path.join(year, 'Statement 2026-03-06.pdf');
fs.writeFileSync(pdf, '%PDF-1.4 synthetic');
const rec = { file: 'Statement 2026-03-06.pdf', date: '2026-03-06', net: 1234.5, items: [
  { section: 'Commission', policy: 'P-1', client: 'Test Client', product: 'Med Supp', carrier: 'Demo Life', premium: 100, comm_pct: 20, payable: 20, agents: [] }] };
fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify({ [pdf]: { mtime: fs.statSync(pdf).mtimeMs, v: PARSE_VERSION, rec } }));
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ tailnet_owner: 'owner@example.com' }));
const cacheBefore = fs.readFileSync(path.join(home, '.parse_cache.json'), 'utf8');

const PORT = require('./fixtures/port.js').freePort();
const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_TAILNET_ONLY: '1', ROOST_HOST: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

function get(p, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.get({ host: '127.0.0.1', port: PORT, path: p, headers }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
  });
}
async function waitUp() {
  for (let i = 0; i < 300; i++) {
    try { await get('/api/tailnet-ping'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('server did not start');
}

(async () => {
  try {
    await waitUp();
    const owner = { 'Tailscale-User-Login': 'owner@example.com' };
    eq((await get('/api/tailnet-sync')).status, 403, 'no Tailscale login: refused');
    eq((await get('/api/tailnet-sync', { 'Tailscale-User-Login': 'other@example.com' })).status, 403, 'wrong login: refused');
    const ping = await get('/api/tailnet-ping', owner);
    eq(ping.status, 200, 'ping answers the owner');

    const r = await get('/api/tailnet-sync/', owner);
    eq(r.status, 200, 'owner gets the sync file (trailing slash from Serve is fine)');
    eq(r.headers['content-type'], 'application/gzip', 'gzip body');
    eq(r.headers['x-roost-statements'], '1', 'statement count header');
    const obj = JSON.parse(zlib.gunzipSync(r.body).toString('utf8'));
    eq(obj.records.length, 1, 'one statement');
    eq(obj.records[0].date, '2026-03-06', 'statement date');
    eq(obj.records[0].items[0].payable, 20, 'line items carried');
    ok(!JSON.stringify(obj).includes('%PDF'), 'no PDF bytes in the sync file');

    const again = await get('/api/tailnet-sync', { ...owner, 'If-None-Match': r.headers.etag });
    eq(again.status, 304, 'unchanged data: 304 with the same ETag');

    // A statement that can't be opened (a folder reads like a locked file) is named, so the phone keeps the one it has.
    eq('unread' in obj, false, 'every file read: nothing named');
    const busy = path.join(year, 'busy.pdf'); fs.mkdirSync(busy);
    const part = await get('/api/tailnet-sync', { ...owner, 'If-None-Match': r.headers.etag });
    eq([part.status, JSON.parse(zlib.gunzipSync(part.body).toString('utf8')).unread], [200, [{ file: '2026/busy.pdf', reason: 'locked' }]], 'the phone hears which file');
    fs.rmdirSync(busy);
    eq((await get('/api/tailnet-sync', { ...owner, 'If-None-Match': r.headers.etag })).status, 304, 'readable again: the same as before');

    // Everything else is closed on the phone-sync copy.
    for (const p of ['/', '/api/data', '/api/export', '/api/export/zip', '/api/mobile-sync', '/api/upload']) {
      eq((await get(p, owner)).status, 404, 'phone-sync copy refuses ' + p);
    }
    const ask = (method, headers, body) => new Promise((resolve) => {
      const q = http.request({ host: '127.0.0.1', port: PORT, path: '/api/tailnet-sync', method, headers }, (res) => { const c = []; res.on('data', x => c.push(x)); res.on('end', () => resolve([res.statusCode, Buffer.concat(c).toString()])); });
      q.end(body);
    });
    eq((await ask('PUT', owner, '{}'))[0], 405, 'nothing but reading and the app\'s own changes (phone-twoway.test.js)');
    const conf = fs.readFileSync(path.join(home, 'config.json'), 'utf8'), tag = obj.cfg_tag;
    const change = (o) => JSON.stringify({ settings_v: 99, push: 'abcdefgh1234', was: tag, config: { goals: { 2026: { net: 5 } } }, ...o }), app = { ...owner, 'X-Roost-Phone': '1' };
    ok(/^"[\w-]{27}"$/.test(tag), 'the sync file carries the mark of the settings');
    for (const [h, b, code, why] of [
      [owner, change(), 403, 'without the app\'s header (a form on a web page)'],
      [{ ...app, Origin: 'http://desktop.example.ts.net:47813' }, change(), 403, 'from a web page, even this address\'s own'],
      [{ ...app, 'Sec-Fetch-Site': 'none' }, change(), 403, 'from a browser at all'],
      [{ 'X-Roost-Phone': '1' }, change(), 403, 'with no Tailscale login'],
      [{ ...app, 'Tailscale-User-Login': 'other@example.com' }, change(), 403, 'from another login'],
      [app, 'not json', 400, 'that isn\'t JSON'], [app, change({ config: null }), 400, 'with no settings'], [app, change({ config: [] }), 400, 'that isn\'t settings'],
      [app, change({ config: { goals: 'x' } }), 400, 'of the wrong shape'], [app, change({ push: '../x' }), 400, 'with a bad mark'],
      [app, change({ settings_v: 0 }), 426, 'from a Roost older than the settings here'], [app, change({ was: '"old"' }), 409, 'made against older settings'],
    ]) { eq((await ask('POST', h, b))[0], code, 'a change ' + why + ': refused'); eq(fs.readFileSync(path.join(home, 'config.json'), 'utf8'), conf, 'and nothing was written'); }
    eq((await ask('POST', app, change({ config: { goals: { 2026: { net: 5 } }, ai_key: 'k', tailnet_owner: 'other@example.com', statements_dir: '/x', allowed_hosts: ['*'] } })))[0], 200, 'the app\'s own change is taken');
    eq(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')), { tailnet_owner: 'owner@example.com', goals: { 2026: { net: 5 } }, phone_push: 'abcdefgh1234' }, 'only what a phone holds: not who may sync, the folders or a key');

    // The background copy never writes the Roost app's files.
    eq(fs.readFileSync(path.join(home, '.parse_cache.json'), 'utf8'), cacheBefore, 'parse cache untouched');
    ok(!fs.existsSync(path.join(root, 'Clients')), 'no client folders written');

    console.log(`tailnet: ${pass} checks passed`);
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally {
    child.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
