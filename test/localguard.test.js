'use strict';
// Local server guards (localguard.js): Roost listens on this computer only by default, refuses DNS-rebinding Host
// names, refuses cross-site writes (CSRF) and can't be framed; the tailnet sync keeps working through Serve.
// Synthetic data only (one fake statement seeded through the parse cache). Run: node test/localguard.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const { spawn } = require('child_process');
const lg = require('../localguard.js');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };

// ---------- localguard.hostAllowed ----------
for (const h of ['127.0.0.1:5000', 'localhost:5000', '[::1]:5000', 'localhost', 'DESKTOP-AB12:5000', '192.168.1.20:5000',
  'roost.localhost:5000', 'my-pc.local:5000', 'desk.tail1234.ts.net', '100.101.102.103:47813', undefined, ''])
  ok(lg.hostAllowed(h), `answers Host ${h}`);
for (const h of ['evil.example:5000', 'attacker.example.com', '127.0.0.1.nip.io:5000', 'localhost.evil.example', 'ts.net.evil.example', '[::1'])
  ok(!lg.hostAllowed(h), `refuses Host ${h}`);
ok(lg.hostAllowed('roost.home.lan:5000', ['roost.home.lan']), 'a name listed in allowed_hosts is answered');
ok(lg.hostAllowed('Roost.Home.Lan', () => ['roost.home.lan:5000']), 'case and port in the list don’t matter');
let called = 0;
lg.hostAllowed('127.0.0.1:5000', () => { called++; return []; });
eq(called, 0, 'config is only read for an unusual name');

// ---------- localguard.crossSite ----------
const cs = h => lg.crossSite({ headers: Object.assign({ host: '127.0.0.1:5000' }, h) });
eq(cs({ 'sec-fetch-site': 'cross-site' }), true, 'cross-site refused');
eq(cs({ 'sec-fetch-site': 'same-site' }), true, 'another local app on another port (same-site) refused');
eq(cs({ 'sec-fetch-site': 'same-origin' }), false, 'Roost’s own page allowed');
eq(cs({ 'sec-fetch-site': 'none' }), false, 'typed into the address bar allowed');
eq(cs({ origin: 'https://evil.example' }), true, 'foreign Origin refused');
eq(cs({ origin: 'null' }), true, 'Origin: null refused');
eq(cs({ origin: 'http://127.0.0.1:5000' }), false, 'own Origin allowed');
eq(cs({}), false, 'no browser headers (scripts, the Windows app) allowed');

// ---------- server.js ----------
const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[1]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-guard-'));
const home = path.join(root, 'roost');
const year = path.join(root, 'Statements', '2026');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(year, { recursive: true });
const pdf = path.join(year, 'Statement 2026-03-06.pdf');
fs.writeFileSync(pdf, '%PDF-1.4 synthetic');
const rec = { file: 'Statement 2026-03-06.pdf', date: '2026-03-06', year: 2026, net: 1234.5, pay_period_net: 20, items: [
  { section: 'commission', policy: 'P-1', client: 'Test Client', product: 'Med Supp', carrier: 'Demo Life', premium: 100, comm_pct: 20, payable: 20, agents: [] }] };
fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify({ [pdf]: { mtime: fs.statSync(pdf).mtimeMs, v: PARSE_VERSION, rec } }));
const CONFIG = path.join(home, 'config.json');
fs.writeFileSync(CONFIG, JSON.stringify({ tailnet_owner: 'owner@example.com' }));

const PORT = require('./fixtures/port.js').freePort();
const env = { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_TAILNET_ONLY: '' };
delete env.ROOST_HOST;   // the default bind is what's under test
const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });

function call(p, { method = 'GET', headers = {}, body, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host, port: PORT, path: p, method, headers }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}
async function waitUp() {
  for (let i = 0; i < 300; i++) { try { await call('/api/tailnet-ping'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}
const lanAddress = () => {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  return null;
};

(async () => {
  try {
    await waitUp();
    const local = `127.0.0.1:${PORT}`;

    // Listens on this computer only unless ROOST_HOST says otherwise.
    const lan = lanAddress();
    if (lan) {
      const reached = await call('/api/data', { host: lan }).then(() => true, () => false);
      eq(reached, false, `not reachable on the network address ${lan} by default`);
    } else ok(true, 'no network interface to try (container); bind checked in server.js below');
    ok(/server\.listen\(PORT, process\.env\.ROOST_HOST \|\| '127\.0\.0\.1'/.test(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8')),
      'server.js binds 127.0.0.1 unless ROOST_HOST is set');

    // DNS rebinding: a foreign Host name gets nothing, the page or the data.
    for (const p of ['/', '/api/data', '/api/export/zip', '/api/mobile-sync']) {
      const r = await call(p, { headers: { Host: 'rebind.evil.example:' + PORT } });
      eq(r.status, 403, `${p} refused for a rebinding Host`);
      ok(!r.body.includes('Test Client'), `${p} leaks no client data`);
    }
    const data = await call('/api/data', { headers: { Host: local } });
    eq(data.status, 200, 'normal local request answered');
    ok(data.body.includes('Test Client'), 'with the data');
    eq((await call('/api/data', { headers: { Host: `localhost:${PORT}` } })).status, 200, 'localhost answered');

    // Security headers.
    eq(data.headers['x-frame-options'], 'DENY', 'no framing');
    ok(/frame-ancestors 'none'/.test(data.headers['content-security-policy'] || ''), 'CSP frame-ancestors none');
    eq(data.headers['x-content-type-options'], 'nosniff', 'nosniff');
    eq(data.headers['referrer-policy'], 'no-referrer', 'no referrer');
    eq(data.headers['cache-control'], 'no-store', 'API answers not cached');
    eq((await call('/', { headers: { Host: local } })).headers['x-frame-options'], 'DENY', 'the page can’t be framed either');

    // CSRF: cross-site writes are refused and change nothing; the page's own writes work.
    const before = fs.readFileSync(CONFIG, 'utf8');
    const goal = JSON.stringify({ year: 2026, net: 99999 });
    let r = await call('/api/goals', { method: 'POST', body: goal, headers: { Host: local, 'Content-Type': 'text/plain', 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' } });
    eq(r.status, 403, 'cross-site form POST refused');
    r = await call('/api/goals', { method: 'POST', body: goal, headers: { Host: local, 'Content-Type': 'text/plain', Origin: 'https://evil.example' } });
    eq(r.status, 403, 'foreign Origin refused (browser without Sec-Fetch-Site)');
    r = await call('/api/mobile-sync-dir', { method: 'POST', body: JSON.stringify({ dir: root }), headers: { Host: local, 'Sec-Fetch-Site': 'cross-site' } });
    eq(r.status, 403, 'another site can’t point the phone sync file at a folder of its choosing');
    r = await call('/api/ai-key', { method: 'POST', body: JSON.stringify({ ai_key: 'sk-not-yours' }), headers: { Host: local, 'Sec-Fetch-Site': 'cross-site' } });
    eq(r.status, 403, 'or swap in its own AI key');
    r = await call('/api/organize?apply=1', { headers: { Host: local, 'Sec-Fetch-Site': 'cross-site' } });
    eq(r.status, 403, 'an <img src> on another site can’t run Organize');
    eq(fs.readFileSync(CONFIG, 'utf8'), before, 'config.json untouched');
    r = await call('/api/goals', { method: 'POST', body: goal, headers: { Host: local, 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Origin: `http://${local}` } });
    eq(r.status, 200, 'the page’s own save works');
    ok(fs.readFileSync(CONFIG, 'utf8') !== before, 'and is saved');

    // Tailnet sync through Serve keeps working; a rebinding page can't fake it.
    const owner = { 'Tailscale-User-Login': 'owner@example.com' };
    r = await call('/api/tailnet-sync', { headers: { ...owner, Host: 'desk.tail1234.ts.net' } });
    eq(r.status, 200, 'Serve request (ts.net Host) answered');
    r = await call('/api/tailnet-sync', { headers: { ...owner, Host: 'rebind.evil.example:' + PORT } });
    eq(r.status, 403, 'a rebinding page that adds the login header itself is refused');
    r = await call('/api/tailnet-sync', { headers: { ...owner, Host: local, Origin: 'https://app.example' } });
    eq(r.status, 200, 'the phone app’s own Origin doesn’t matter to the read-only sync');

    // allowed_hosts opts a custom name in.
    fs.writeFileSync(CONFIG, JSON.stringify({ allowed_hosts: ['roost.home.lan'] }));
    eq((await call('/api/data', { headers: { Host: `roost.home.lan:${PORT}` } })).status, 200, 'allowed_hosts name answered');
  } finally {
    child.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`localguard: ${pass} checks passed`);
})().catch((e) => { console.error(e); child.kill(); process.exit(1); });
