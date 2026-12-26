'use strict';
// "Roost on the desktop" for phone-check.js: the real server.js the way it runs for the phone (ROOST_TAILNET_ONLY=1), in
// a throwaway folder with the synthetic demo book, behind a small stand-in for Tailscale Serve: it answers on 47813 at
// /roost and adds the name of who's asking, as Serve does. The phone's 127.0.0.1:47813 is this one (adb reverse), which
// only a check build may use (android/app/src/debug, ROOST_CHECK_SYNC_URL).
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');

async function desktop({ recs, port = 47813, inner = 47814 }) {
  const V = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'))[1]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-desk-')), home = path.join(tmp, 'roost'), cache = {}, CONF = path.join(home, 'config.json');
  fs.mkdirSync(home);
  recs.forEach((rec, i) => {
    const dir = path.join(tmp, 'Statements', String(rec.date).slice(0, 4)), file = path.join(dir, `Demo ${rec.date} ${i}.pdf`);
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, '%PDF-1.4 synthetic');
    cache[file] = { mtime: fs.statSync(file).mtimeMs, v: V, rec: { ...rec, file: path.basename(file) } };
  });
  fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify(cache));
  fs.writeFileSync(CONF, JSON.stringify({ tailnet_owner: 'owner@example.com' }));
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ROOST_HOME: home, PORT: String(inner), ROOST_TAILNET_ONLY: '1', ROOST_HOST: '127.0.0.1' }, stdio: ['ignore', 'ignore', 'inherit'] });
  const seen = [];
  let away = false;   // out of reach: a request finds nobody, also on a connection the phone still had open
  const serve = http.createServer((req, res) => {
    if (away) return req.socket.destroy();
    const headers = { ...req.headers, 'tailscale-user-login': 'owner@example.com' };
    const q = http.request({ host: '127.0.0.1', port: inner, path: req.url.replace(/^\/roost\/?/, '/api/tailnet-sync'), method: req.method, headers, agent: false }, r => { seen.push(`${req.method} ${r.statusCode}`); res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    q.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(q);
  });
  await new Promise(r => serve.listen(port, '127.0.0.1', r));
  const count = () => new Promise(r => { http.get({ host: '127.0.0.1', port, path: '/roost', agent: false }, x => { x.resume(); r(x.statusCode === 200 ? Number(x.headers['x-roost-statements']) : 0); }).on('error', () => r(0)); });
  let n = 0; for (let i = 0; i < 150 && !n; i++) { n = await count(); if (!n) await new Promise(r => setTimeout(r, 200)); }
  const pdfs = () => fs.readdirSync(path.join(tmp, 'Statements'), { recursive: true }).filter(f => /\.pdf$/.test(f)).length;
  const receipts = () => { const d = path.join(home, 'receipts'); return fs.existsSync(d) ? fs.readdirSync(d) : []; };
  return { count: n, seen, pdfs, receipts, line: on => { away = !on; if (away) serve.closeAllConnections(); }, conf: () => JSON.parse(fs.readFileSync(CONF, 'utf8')), change: f => { const c = JSON.parse(fs.readFileSync(CONF, 'utf8')); f(c); fs.writeFileSync(CONF, JSON.stringify(c)); },
    stop: () => { serve.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); } };
}
module.exports = { desktop };
if (require.main === module) desktop({ recs: require('../docs/demo-data.js').recs }).then(d => { console.log(`statements: ${d.count} of ${require('../docs/demo-data.js').recs.length}`); d.stop(); });
