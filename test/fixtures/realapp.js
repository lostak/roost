'use strict';
// The app itself for a test: the real server.js on a small made-up book (60 clients), in a throwaway folder, signed in
// where there's something to sign in to. The same file in Roost and HiStak. Used by otherdevice.test.js and steady.test.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const http = require('./localhttp.js');
const { bigBook } = require('./big-book.js');
const ROOT = path.join(__dirname, '..', '..');
const HISTAK = fs.existsSync(path.join(ROOT, 'app.css'));
const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'))[1]);
const PORT = 7600 + Math.floor(Math.random() * 300), AT = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'realapp-'));
const BOOK = bigBook({ clients: 60, weeks: 40 });
let child = null, cookie = '';
process.on('exit', () => { if (child) child.kill(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* the temp folder's own cleaning */ } });

function request(method, p, body, o) {
  const signed = cookie && !(o && o.signedOut);
  return new Promise((done, bad) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: Object.assign({ 'Content-Type': 'application/json' }, signed ? { Cookie: cookie } : {}, o && o.headers) }, x => {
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
    const auth = require('../../auth.js'), { db } = require('../../db.js');
    require('../../log.js').setSink(() => {});
    auth.createUser('agent', 'other-device-1', { status: 'active', email: 'agent@example.com' });
    const id = auth.getUserByName('agent').id;
    const ins = db.prepare('INSERT INTO statements(user_id, sha256, orig_name, canonical, date, year, bytes, uploaded, rec_json, parse_version) VALUES(?,?,?,?,?,?,?,?,?,?)');
    BOOK.forEach((r, i) => ins.run(id, 'h' + i, `s-${i}.pdf`, null, r.date, +String(r.date).slice(0, 4), 1000, '2026-11-20T12:00:00Z', JSON.stringify(r), PARSE_VERSION));
    require('../../server.js');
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
const cookieFor = () => cookie ? [{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: AT }] : [];
module.exports = { AT, HOME: AT + (HISTAK ? '/app' : '/'), HISTAK, start, request, cookieFor, wait };
