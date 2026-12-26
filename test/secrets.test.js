'use strict';
// No secrets in the public source (localsecrets.js): the Contact form's feedback destination and the developer-mode
// password come only from the gitignored .env. Configured, feedback is forwarded exactly as before; not configured,
// it's saved locally and the page offers email / copy. Developer mode needs an scrypt hash in .env.
// Synthetic data only. Run: node test/secrets.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const ls = require('../localsecrets.js');
const OLD_PW_SHA256 = '99937fcd8c4d9d46321467ce27c1e66d7121eaf214317a95e2412e8efe5df9fc';

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---------- nothing secret in the tracked source ----------
const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT }).toString().split('\n')
  .filter((f) => f && /\.(js|html|md|json|bat|ya?ml|example|kts)$|^\.env\.example$/.test(f) && !f.startsWith('docs/') && fs.existsSync(path.join(ROOT, f)));
ok(tracked.length > 20, 'scanned the tracked source files');
for (const f of tracked) {
  const s = read(f);
  ok(!/hook\.[a-z0-9]+\.make\.com\/[a-z0-9]{8,}/i.test(s), `${f}: no Make webhook URL`);
  ok(!/hooks\.slack\.com\/services\/T[A-Z0-9]{6,}/.test(s), `${f}: no Slack webhook URL`);
  // The retired plain-text developer password, matched by its sha256 so this test doesn't republish it.
  ok(!(s.match(/[A-Za-z]{12,40}/g) || []).some((w) => crypto.createHash('sha256').update(w).digest('hex') === OLD_PW_SHA256), `${f}: no retired developer password`);
}
const server = read('server.js');
ok(!/\.password\s*===?\s*['"][^'"]/.test(server.replace(/typeof o\.password === 'string'/g, '')), 'server.js compares no password literal');
ok(/localsecrets\.verifyPassword\(/.test(server) && /process\.env\.DEV_UNLOCK_HASH/.test(server), 'dev unlock checks the .env hash');
ok(/localsecrets\.feedbackTarget\(entry\.kind\)/.test(server), 'feedback destination comes from config');
ok(read('desktop/scripts/sync-core.js').includes('"localsecrets.js"'), 'the Windows app ships localsecrets.js');
ok(/^\.env$/m.test(read('.gitignore')), '.env stays gitignored');
ok(/node localsecrets\.js setup/.test(read('Set-Private-Settings.bat')), 'one double-click sets the private settings');
ok(/Rotation needed/.test(read('SECURITY.md')), 'SECURITY.md says what to rotate');

// ---------- feedbackTarget / cleanUrl ----------
eq(ls.feedbackTarget('bug', {}), null, 'nothing set: no destination');
eq(ls.feedbackTarget('feature', { FEEDBACK_RELAY_BUG: 'https://relay.example/bug' }), null, 'a bug hook doesn’t catch feature requests');
eq(ls.feedbackTarget('bug', { FEEDBACK_RELAY_BUG: 'https://relay.example/bug' }), { mode: 'relay', url: 'https://relay.example/bug' }, 'bug relay');
eq(ls.feedbackTarget('feature', { FEEDBACK_RELAY_FEATURE: 'https://relay.example/f', FEEDBACK_RELAY: 'https://relay.example/all' }).url, 'https://relay.example/f', 'per-kind relay beats the shared one');
eq(ls.feedbackTarget('feature', { FEEDBACK_RELAY: 'https://relay.example/all' }).url, 'https://relay.example/all', 'shared relay for both');
eq(ls.feedbackTarget('bug', { FEEDBACK_RELAY_BUG: 'https://relay.example/b', CONTACT_WEBHOOK: 'https://chat.example/w' }), { mode: 'direct', url: 'https://chat.example/w' }, 'a direct webhook wins over a relay');
eq(ls.feedbackTarget('feature', { CONTACT_WEBHOOK_BUG: 'https://chat.example/b' }), null, 'direct bug webhook doesn’t catch features');
for (const bad of ['', '   ', 'https://hook.example.com/<your-hook>', 'javascript:alert(1)', 'file:///etc/passwd', 'not a url', 'ftp://x.example/'])
  eq(ls.cleanUrl(bad), null, `"${bad}" counts as unset`);
eq(ls.cleanUrl(' http://127.0.0.1:9/x '), 'http://127.0.0.1:9/x', 'trimmed http URL accepted');

// ---------- password hashing ----------
const h = ls.hashPassword('correct horse battery');
ok(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(h), 'scrypt$salt$hash');
ok(!h.includes('correct horse'), 'the hash doesn’t contain the password');
ok(ls.hashPassword('correct horse battery') !== h, 'salted: same password, different hash');
ok(ls.isHash(h) && !ls.isHash('') && !ls.isHash('PlainTextValue') && !ls.isHash(undefined), 'isHash');
ok(ls.verifyPassword('correct horse battery', h), 'right password verifies');
ok(ls.verifyPassword('correct horse battery', '  ' + h + '\n'), 'whitespace around the stored hash is fine');
for (const wrong of ['correct horse batter', 'Correct horse battery', '', 'x'.repeat(5000)])
  ok(!ls.verifyPassword(wrong, h), `wrong password "${wrong.slice(0, 20)}" refused`);
ok(!ls.verifyPassword(undefined, h) && !ls.verifyPassword({}, h), 'non-string refused');
ok(!ls.verifyPassword('anything', '') && !ls.verifyPassword('anything', undefined) && !ls.verifyPassword('', ''), 'no hash set: nothing verifies');
ok(!ls.verifyPassword('correct horse battery', 'correct horse battery'), 'a plain-text value in DEV_UNLOCK_HASH is not accepted');
ok(/timingSafeEqual/.test(read('localsecrets.js')), 'constant-time compare');
assert.throws(() => ls.hashPassword(''), /empty/); pass++;

// ---------- guess limiter ----------
let t = 0; const lim = ls.guessLimiter(3, 1000, () => t);
ok(!lim.blocked(), 'starts open');
lim.miss(); lim.miss(); ok(!lim.blocked(), '2 misses: still open');
lim.miss(); ok(lim.blocked(), '3 misses: blocked');
t = 1001; ok(!lim.blocked(), 'open again once the window passes');
lim.miss(); lim.miss(); lim.reset(); ok(!lim.blocked(), 'reset clears');

// ---------- upsertEnv ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-secrets-'));
const envf = path.join(tmp, '.env');
fs.writeFileSync(envf, '# mine\nPORT=5001\nDEV_UNLOCK_HASH=old\n');
ls.upsertEnv(envf, 'DEV_UNLOCK_HASH', 'new'); ls.upsertEnv(envf, 'FEEDBACK_RELAY_BUG', 'https://r.example/b');
eq(fs.readFileSync(envf, 'utf8'), '# mine\nPORT=5001\nDEV_UNLOCK_HASH=new\nFEEDBACK_RELAY_BUG=https://r.example/b\n', 'replaces in place, keeps the rest');
ls.upsertEnv(envf, 'DEV_UNLOCK_HASH', null);
ok(!/DEV_UNLOCK_HASH/.test(fs.readFileSync(envf, 'utf8')), 'null removes');

// ---------- CLI ----------
const cliHash = execFileSync(process.execPath, [path.join(ROOT, 'localsecrets.js'), 'hash'], { input: 'pw-from-cli\n' }).toString().trim().split(/\s+/).pop();
ok(ls.verifyPassword('pw-from-cli', cliHash), '`node localsecrets.js hash` prints a working hash');
const cliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-secrets-cli-'));
const outCli = execFileSync(process.execPath, [path.join(ROOT, 'localsecrets.js'), 'setup', '--dir', cliDir],
  { input: 'https://relay.example/bug\nnot-a-url\nnew-dev-pw\nnew-dev-pw\n' }).toString();
const written = fs.readFileSync(path.join(cliDir, '.env'), 'utf8');
ok(/^FEEDBACK_RELAY_BUG=https:\/\/relay\.example\/bug$/m.test(written), 'setup saves the bug hook');
ok(!/FEEDBACK_RELAY_FEATURE/.test(written) && /not an http\(s\) URL/.test(outCli), 'a bad URL is refused, not saved');
const savedHash = (/^DEV_UNLOCK_HASH=(.+)$/m.exec(written) || [])[1];
ok(ls.verifyPassword('new-dev-pw', savedHash), 'setup saves the password as a working hash');
ok(!written.includes('new-dev-pw') && !outCli.includes('new-dev-pw'), 'the password is neither saved nor echoed');

// ---------- page wiring ----------
const html = read('index.html');
ok(/\(DATA&&DATA\.dev_available\)\|\|_devUnlocked\?\[\{type:'action',label:\(_devUnlocked\?'Developer mode/.test(html), 'Developer mode only listed where it’s set up');
ok(/j\.forwarded===false\)\{ showContactFallback\(j,message,from\)/.test(html), 'not forwarded: the page offers the fallback');
ok(/id="contactMail"/.test(html) && /id="contactCopy"/.test(html) && /#contactAlt\[hidden\]\{display:none\}/.test(html), 'Email it / Copy message buttons, hidden until needed');
ok(/'mailto:'\+encodeURIComponent\(/.test(html) && /encodeURIComponent\(_contactText/.test(html), 'mailto is encoded');
ok(/navigator\.clipboard\.writeText\(_contactText\)/.test(html), 'copy to clipboard');
ok(/\$\('#contactAlt'\)\.hidden=true; _contactText=''; \$\('#contactSend'\)\.style\.display='';/.test(html), 'reopening the form hides the fallback and brings Send back');
ok(/\$\('#contactSend'\)\.style\.display='none'; \$\('#contactCancel'\)\.textContent='Close'/.test(html), 'once saved, Send gives way to Close');

// ---------- the server ----------
function startServer(home, port, extraEnv = {}) {
  const env = { ...process.env, ROOST_HOME: home, PORT: String(port), ...extraEnv };
  for (const k of ['FEEDBACK_RELAY', 'FEEDBACK_RELAY_BUG', 'FEEDBACK_RELAY_FEATURE', 'CONTACT_WEBHOOK', 'CONTACT_WEBHOOK_BUG',
    'CONTACT_WEBHOOK_FEATURE', 'CONTACT_EMAIL', 'DEV_UNLOCK_HASH', 'DEV_UNLOCKED', 'ROOST_HOST']) if (!(k in extraEnv)) delete env[k];
  return spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
}
function call(port, p, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'Content-Type': 'application/json' } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const b = Buffer.concat(chunks).toString('utf8'); let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: b, json: j }); });
    });
    r.on('error', reject);
    if (body) r.write(typeof body === 'string' ? body : JSON.stringify(body));
    r.end();
  });
}
async function waitUp(port) {
  for (let i = 0; i < 300; i++) { try { await call(port, '/api/tailnet-ping'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function makeHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-sec-srv-'));
  const home = path.join(root, 'roost');
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(path.join(root, 'Statements'), { recursive: true });
  return home;
}

(async () => {
  // A local catch-hook standing in for Make.
  const got = [];
  const hook = http.createServer((req, res) => {
    const c = []; req.on('data', (d) => c.push(d));
    req.on('end', () => { got.push({ path: req.url, body: JSON.parse(Buffer.concat(c).toString('utf8')) }); res.end('Accepted'); });
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  const hookBase = `http://127.0.0.1:${hook.address().port}`;
  const kids = [];
  try {
    // 1) Nothing configured.
    const homeA = makeHome();
    fs.writeFileSync(path.join(homeA, '.env'), 'DEV_UNLOCKED=1\n');   // left over from the old plain-text password
    const pA = 6600 + Math.floor(Math.random() * 300);
    const a = startServer(homeA, pA); kids.push(a); await waitUp(pA);
    let r = await call(pA, '/api/contact', { method: 'POST', body: { kind: 'bug', message: 'Chart is blank', email: 'demo@example.com' } });
    eq(r.status, 200, 'contact answered');
    eq(r.json.forwarded, false, 'nothing configured: not forwarded');
    ok(/Saved on this computer/.test(r.json.message), 'says it’s saved here');
    eq(r.json.email_to, '', 'no address baked in');
    ok(/^\[Roost bug\] from demo@example\.com$/.test(r.json.subject), 'subject for the email');
    const fb = fs.readFileSync(path.join(homeA, 'feedback.jsonl'), 'utf8');
    ok(/Chart is blank/.test(fb), 'saved to feedback.jsonl');
    await sleep(200); eq(got.length, 0, 'and nothing was posted anywhere');
    r = await call(pA, '/api/data');
    eq(r.json.dev_available, false, 'no hash: developer mode not available');
    eq(r.json.dev_unlocked, false, 'a stale DEV_UNLOCKED=1 doesn’t turn it on');
    r = await call(pA, '/api/dev-unlock', { method: 'POST', body: { action: 'unlock', password: 'any-password-at-all' } });
    eq(r.json.unlocked, false, 'no hash set: no password unlocks (the retired one included)');
    eq(r.json.available, false, 'and the server says it isn’t set up');
    r = await call(pA, '/api/contact', { method: 'POST', body: { kind: 'bug', message: 'pretend dev', dev: true } });
    ok(!/Running:/.test(fs.readFileSync(path.join(homeA, 'feedback.jsonl'), 'utf8').split('\n').filter(Boolean).pop()), 'dev:true from a locked page adds nothing');
    a.kill();

    // 2) Relay hooks + developer password configured in .env.
    const homeB = makeHome();
    fs.writeFileSync(path.join(homeB, '.env'), [`FEEDBACK_RELAY_BUG=${hookBase}/bug`, `FEEDBACK_RELAY_FEATURE=${hookBase}/feature`,
      `DEV_UNLOCK_HASH=${ls.hashPassword('synthetic-dev-pw')}`, 'CONTACT_EMAIL=feedback@example.com'].join('\n') + '\n');
    const pB = pA + 301;
    const b = startServer(homeB, pB); kids.push(b); await waitUp(pB);
    r = await call(pB, '/api/contact', { method: 'POST', body: { kind: 'bug', message: 'Totals look off', email: 'demo@example.com' } });
    eq(r.json.forwarded, true, 'configured: forwarded');
    ok(/was sent/.test(r.json.message), 'says it was sent');
    r = await call(pB, '/api/contact', { method: 'POST', body: { kind: 'feature', message: 'Dark charts please' } });
    for (let i = 0; i < 30 && got.length < 2; i++) await sleep(50);
    eq(got.length, 2, 'both reached the catch-hook');
    eq(got[0], { path: '/bug', body: { kind: 'bug', message: 'Totals look off', email: 'demo@example.com', source: 'Roost' } }, 'bug → bug hook, same payload as before');
    eq(got[1].path, '/feature', 'feature → feature hook');
    eq(got[1].body.message, 'Dark charts please', 'with the message');
    r = await call(pB, '/api/data');
    eq(r.json.dev_available, true, 'hash set: developer mode available');
    eq(r.json.dev_unlocked, false, 'but locked');
    r = await call(pB, '/api/dev-unlock', { method: 'POST', body: { action: 'unlock', password: 'nope' } });
    eq(r.json.unlocked, false, 'wrong password refused');
    r = await call(pB, '/api/dev-unlock', { method: 'POST', body: { action: 'unlock', password: { $ne: 1 } } });
    eq(r.json.unlocked, false, 'non-string password refused');
    r = await call(pB, '/api/dev-unlock', { method: 'POST', body: { action: 'unlock', password: 'synthetic-dev-pw' } });
    eq(r.json.unlocked, true, 'right password unlocks');
    ok(/^DEV_UNLOCKED=1$/m.test(fs.readFileSync(path.join(homeB, '.env'), 'utf8')), 'and persists to .env');
    ok(!fs.readFileSync(path.join(homeB, '.env'), 'utf8').includes('synthetic-dev-pw'), 'the password itself is never written');
    eq((await call(pB, '/api/data')).json.dev_unlocked, true, '/api/data reports it on');
    got.length = 0;
    await call(pB, '/api/contact', { method: 'POST', body: { kind: 'bug', message: 'dev note', dev: true } });
    for (let i = 0; i < 30 && !got.length; i++) await sleep(50);
    ok(/dev note\n\nRunning: /.test(got[0].body.message), 'unlocked dev reports carry the running version');
    r = await call(pB, '/api/dev-unlock', { method: 'POST', body: { action: 'lock' } });
    eq(r.json.unlocked, false, 'lock turns it off');
    ok(!/DEV_UNLOCKED/.test(fs.readFileSync(path.join(homeB, '.env'), 'utf8')), 'and clears .env');
    for (let i = 0; i < 10; i++) await call(pB, '/api/dev-unlock', { method: 'POST', body: { action: 'unlock', password: 'guess' + i } });
    r = await call(pB, '/api/dev-unlock', { method: 'POST', body: { action: 'unlock', password: 'synthetic-dev-pw' } });
    eq(r.status, 429, 'after 10 wrong guesses even the right one waits');
    eq(r.json.unlocked, false, 'still locked');
    b.kill();

    // 3) A direct webhook (own Slack/Discord) still works as before.
    const homeC = makeHome();
    fs.writeFileSync(path.join(homeC, '.env'), `CONTACT_WEBHOOK=${hookBase}/direct\n`);
    const pC = pB + 1;
    const c = startServer(homeC, pC); kids.push(c); await waitUp(pC);
    got.length = 0;
    r = await call(pC, '/api/contact', { method: 'POST', body: { kind: 'feature', message: 'Export to PDF', email: 'demo@example.com' } });
    eq(r.json.forwarded, true, 'direct webhook: forwarded');
    for (let i = 0; i < 30 && !got.length; i++) await sleep(50);
    eq(got[0].path, '/direct', 'to the direct webhook');
    ok(/Feature request — via Roost\nFrom: demo@example\.com\n\nExport to PDF/.test(got[0].body.text), 'Slack-style text');
    c.kill();

    console.log(`secrets: ${pass} checks passed`);
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally {
    for (const k of kids) { try { k.kill(); } catch {} }
    hook.close();
  }
})();
