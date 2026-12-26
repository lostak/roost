'use strict';
// The desktop's always-on phone-sync copy of Roost, keeping itself up to date.
//
// The Windows app updates itself, but the phone reads its numbers from a second copy that runs from a git clone
// (server.js with ROOST_TAILNET_ONLY=1, behind Tailscale Serve). That copy used to pull once, at sign-in: on Dec 14
// and Dec 18 2026 the PC wasn't online yet at that moment, so on Dec 25 the phone was still served by code from Dec 11.
//
// Now this process runs the server and looks for a newer main every half hour (every 2 minutes while it can't reach
// GitHub). A new version is first started next to the running one, on a spare port and from a folder of its own, and
// has to answer a sync with at least as many statements. Only then does the clone move to it, and this process ends
// with code 75: run.ps1 starts it again on the new code, seconds later. A version that fails is left alone for six
// hours or until main moves on, and the phone keeps getting its data from the one that works.
//
// It reads and writes nothing but the clone, the trial folder, status.json and a pointer to its data folder (no client
// data in any of them). What the phone sends goes into data\config.json, by server.js (takePhoneSettings).
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const { execFile, spawn } = require('child_process');

const RESTART = 75;
const MIN = 60e3;

function git(dir, args) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], { timeout: 15 * MIN, windowsHide: true, maxBuffer: 1e7, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, out, stderr) => err ? reject(new Error(('git ' + args[0] + ': ' + (stderr || err.message)).trim().slice(0, 300))) : resolve(String(out).trim()));
  });
}
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer(); s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
// The login Tailscale would add; only this computer can say it (tailnet.js answers loopback alone).
function loginFor(home) {
  try { return String(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).tailnet_owner || '').trim() || 'phone-sync-check'; }
  catch { return 'phone-sync-check'; }
}
// How many statements a phone-sync server would send: a number, or null when it isn't answering properly.
function statements(port, login, timeout) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/tailnet-sync', method: 'HEAD', agent: false, timeout,
      headers: { 'Tailscale-User-Login': login } }, (res) => {
      res.resume();
      const n = Number(res.headers['x-roost-statements']);
      resolve(res.statusCode === 200 && n > 0 ? n : res.statusCode === 404 ? 0 : null);
    });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', () => resolve(null));
    req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Starts the version in `dir` on a spare port and asks it for a sync. Resolves to its statement count (null: it failed).
async function trial(dir, { home, login, wait = 5 * MIN }) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(dir, 'server.js')], { windowsHide: true, stdio: 'ignore',
    env: { ...process.env, ROOST_HOME: home, PORT: String(port), ROOST_TAILNET_ONLY: '1', ROOST_HOST: '127.0.0.1' } });
  const gone = new Promise((r) => { child.on('exit', r); child.on('error', r); });
  let ended = false; gone.then(() => { ended = true; });
  try {
    for (const until = Date.now() + wait; Date.now() < until && !ended; await sleep(250)) {
      const n = await statements(port, login, wait);
      if (n !== null) return n;
    }
    return null;
  } finally { if (!ended) { child.kill(); await Promise.race([gone, sleep(5000)]); } }
}

// One look for a newer version. Resolves to { state: 'current' | 'updated' | 'refused' | 'offline' | 'stuck', ... }.
async function check({ code, home, trialDir, port, refused, wait }) {
  const at = await git(code, ['rev-parse', 'HEAD']);
  try { await git(code, ['fetch', '--quiet', 'origin', 'main']); }
  catch (e) { return { state: 'offline', commit: at, note: e.message }; }
  const next = await git(code, ['rev-parse', 'FETCH_HEAD']);
  if (next === at) return { state: 'current', commit: at };
  if (next === refused) return { state: 'refused', commit: at, refused: next, note: 'waiting for the next version' };
  const clear = async () => {
    fs.rmSync(trialDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    await git(code, ['worktree', 'prune']);
  };
  const login = loginFor(home);
  let now, then;
  try {
    await clear();
    await git(code, ['worktree', 'add', '--detach', '--force', trialDir, next]);
    then = await trial(trialDir, { home, login, wait });
    now = await statements(port, login, MIN);
  } catch (e) { return { state: 'stuck', commit: at, note: e.message }; }
  finally { await clear().catch(() => {}); }
  if (then === null) return { state: 'refused', commit: at, refused: next, note: 'the new version did not answer' };
  if (then < (now || 0)) return { state: 'refused', commit: at, refused: next, note: `the new version found ${then} statements, this one has ${now}` };
  try { await git(code, ['merge', '--quiet', '--ff-only', next]); }
  catch (e) { return { state: 'stuck', commit: at, note: e.message }; }
  return { state: 'updated', commit: next, from: at, statements: then };
}

// A version that failed is left alone for 6 hours, not for ever: the PC may have been too busy, or a statement in use.
const stillRefused = (st, now) => st && st.refused && now - Date.parse(st.refused_at) < 360 * MIN ? st.refused : null;
const nextLook = (state) => state === 'offline' || state === 'stuck' ? 2 * MIN : 30 * MIN;

// Roost's window on this computer looks here for its folder when it has none of its own yet (desktop/main.js): then it
// opens with the statements, and with everything logged on the phone.
const pointerFile = () => process.env.ROOST_POINTER || path.join(require('os').homedir(), '.roost', 'home.json');
function leaveWord(home, file = pointerFile()) {
  const text = JSON.stringify({ home }) + '\n';
  try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* the first time */ }
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); } catch { /* the window asks instead */ }
}
// The scheduled task can end up running twice (Dec 25 2026: two copies, one failing over the other's git). One serves the
// phone and looks for updates; the other waits here in case that one stops.
const taken = (port) => new Promise((resolve) => {
  const s = net.connect({ host: '127.0.0.1', port }); s.setTimeout(3000, () => { s.destroy(); resolve(true); });
  s.on('connect', () => { s.destroy(); resolve(true); }); s.on('error', () => resolve(false));
});
async function myTurn(port, { every = MIN, log = console.log } = {}) {
  let said = false;
  while (await taken(port)) { if (!said) { said = true; log(`Another copy already answers the phone on port ${port}; waiting in case it stops`); } await sleep(every); }
}

async function main() {
  const code = path.join(__dirname, '..'), root = path.join(code, '..');
  const home = process.env.ROOST_HOME ? path.resolve(process.env.ROOST_HOME) : path.join(root, 'data');
  Object.assign(process.env, { ROOST_HOME: home, PORT: process.env.PORT || '5031', ROOST_TAILNET_ONLY: '1', ROOST_HOST: '127.0.0.1' });
  await myTurn(Number(process.env.PORT));
  leaveWord(home);
  require('../server.js');
  const file = path.join(root, 'status.json');
  let st = null, last = '';
  try { st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const look = async () => {
    const refused = stillRefused(st, Date.now()), now = new Date().toISOString(), was = st;
    let r;
    try { r = await check({ code, home, trialDir: path.join(root, 'trial'), port: Number(process.env.PORT), refused }); }
    catch (e) { r = { state: 'stuck', note: String((e && e.message) || e) }; }
    const line = [r.state, String(r.commit || '').slice(0, 7), r.note].filter(Boolean).join(' ');
    if (line !== last) console.log(`[${now}] [update] ${line}`);
    last = line;
    st = { checked_at: now, ...r };
    if (r.refused) st.refused_at = r.refused === refused ? was.refused_at : now;
    try { require('../safestore.js').writeFileAtomic(file, JSON.stringify(st, null, 1)); } catch { /* the next look writes it */ }
    if (r.state === 'updated') return process.exit(RESTART);
    setTimeout(look, nextLook(r.state));
  };
  setTimeout(look, 15e3);   // first the phone, then the updates
}

module.exports = { myTurn, taken, leaveWord, check, trial, statements, nextLook, stillRefused, RESTART };
if (require.main === module) main();
