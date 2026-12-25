'use strict';
// Private settings that must never be in Roost's public source: where the Contact form sends feedback, and the
// developer-mode password. Both live in the gitignored .env in your Roost folder (or in real environment variables).
//
//   FEEDBACK_RELAY_BUG / FEEDBACK_RELAY_FEATURE   catch-hook URLs (e.g. a Make webhook) for each Contact toggle
//   FEEDBACK_RELAY                                one catch-hook for both
//   CONTACT_WEBHOOK_BUG / _FEATURE / CONTACT_WEBHOOK   your own Slack/Discord webhook, posted to directly
//   DEV_UNLOCK_HASH                               scrypt hash of the developer password (never the password itself)
//
// Nothing set: feedback is saved to feedback.jsonl on this computer and the Contact form offers to email or copy it,
// and developer mode is off. Set them with Set-Private-Settings.bat (Windows) or `node localsecrets.js setup`.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// ---------- feedback destinations ----------
// A usable URL: http(s) only; anything else (blank, a "<...>" placeholder, a typo) counts as unset.
function cleanUrl(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || s.includes('<')) return null;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname ? u.toString() : null;
  } catch { return null; }
}
// Where a submission of this kind goes: { mode: 'direct' | 'relay', url } or null when nothing is set up.
// A direct webhook (your own Slack/Discord) wins over a relay, and a per-kind setting over the shared one.
function feedbackTarget(kind, env = process.env) {
  const feature = kind === 'feature';
  const direct = cleanUrl(feature ? env.CONTACT_WEBHOOK_FEATURE : env.CONTACT_WEBHOOK_BUG) || cleanUrl(env.CONTACT_WEBHOOK);
  if (direct) return { mode: 'direct', url: direct };
  const relay = cleanUrl(feature ? env.FEEDBACK_RELAY_FEATURE : env.FEEDBACK_RELAY_BUG) || cleanUrl(env.FEEDBACK_RELAY);
  if (relay) return { mode: 'relay', url: relay };
  return null;
}

// ---------- developer-mode password ----------
// Stored as "scrypt$<salt hex>$<hash hex>". Checked with a constant-time compare.
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const HASH_RE = /^scrypt\$([0-9a-f]{32,128})\$([0-9a-f]{64})$/i;
function hashPassword(password, salt = crypto.randomBytes(16)) {
  const pw = String(password == null ? '' : password);
  if (!pw) throw new Error('empty password');
  const key = crypto.scryptSync(pw, salt, 32, SCRYPT);
  return 'scrypt$' + Buffer.from(salt).toString('hex') + '$' + key.toString('hex');
}
const isHash = (stored) => HASH_RE.test(String(stored == null ? '' : stored).trim());
function verifyPassword(password, stored) {
  const m = HASH_RE.exec(String(stored == null ? '' : stored).trim());
  if (!m || typeof password !== 'string' || !password || password.length > 1024) return false;
  const want = Buffer.from(m[2], 'hex');
  let got;
  try { got = crypto.scryptSync(password, Buffer.from(m[1], 'hex'), want.length, SCRYPT); } catch { return false; }
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
// Wrong guesses are capped: after `max` misses in `windowMs`, every try is refused until the window passes.
function guessLimiter(max = 10, windowMs = 10 * 60 * 1000, now = () => Date.now()) {
  let misses = [];
  const prune = () => { const t = now(); misses = misses.filter((x) => t - x < windowMs); };
  return {
    blocked() { prune(); return misses.length >= max; },
    miss() { prune(); misses.push(now()); },
    reset() { misses = []; },
  };
}

// ---------- .env editing ----------
function upsertEnv(file, key, value) {
  let lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  lines = lines.filter((l) => l.trim().split('=')[0].trim() !== key);
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (value !== null && value !== undefined) lines.push(key + '=' + value);
  require('./safestore.js').writeFileAtomic(file, lines.join('\n') + '\n');
}

// ---------- command line: Set-Private-Settings.bat / node localsecrets.js ----------
// Reads answers line by line (works typed at a console or piped in); a hidden question doesn't echo the typing.
function prompter(input, output) {
  const readline = require('readline');
  const tty = !!input.isTTY;
  const rl = readline.createInterface({ input, output, terminal: tty });
  const lines = []; const waiting = []; let closed = false; let muted = false;
  rl._writeToOutput = (str) => { if (!muted) output.write(str); };
  rl.on('line', (l) => { const w = waiting.shift(); if (w) w(l); else lines.push(l); });
  rl.on('close', () => { closed = true; while (waiting.length) waiting.shift()(''); });
  return {
    ask(q, { hidden = false } = {}) {
      muted = false; rl.setPrompt(q); rl.prompt(); muted = hidden && tty;
      return new Promise((resolve) => {
        const done = (l) => { if (muted) output.write('\n'); muted = false; resolve(l); };
        if (lines.length) done(lines.shift()); else if (closed) done(''); else waiting.push(done);
      });
    },
    close() { rl.close(); },
  };
}
async function cli(argv) {
  const di = argv.indexOf('--dir');
  const dir = path.resolve(di >= 0 && argv[di + 1] ? argv[di + 1] : (process.env.ROOST_HOME || __dirname));
  const envFile = path.join(dir, '.env');
  const cmd = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--dir') || 'setup';
  const rl = prompter(process.stdin, process.stdout);
  const ask = (_rl, q, o) => rl.ask(q, o);
  try {
    if (cmd === 'hash') {
      const pw = await ask(rl, 'Developer password: ', { hidden: true });
      console.log(hashPassword(pw));
      return 0;
    }
    console.log(`\n  Roost private settings -> ${envFile}\n  (Press Enter to keep what's there. Type "-" to clear a setting.)\n`);
    if (cmd === 'setup' || cmd === 'feedback') {
      for (const [key, label] of [['FEEDBACK_RELAY_BUG', 'Bug-report webhook URL'], ['FEEDBACK_RELAY_FEATURE', 'Feature-request webhook URL']]) {
        const a = (await ask(rl, `  ${label}: `)).trim();
        if (a === '-') { upsertEnv(envFile, key, null); console.log(`    cleared ${key}`); }
        else if (a) {
          if (!cleanUrl(a)) { console.log('    not an http(s) URL, left unchanged'); continue; }
          upsertEnv(envFile, key, a); console.log(`    saved ${key}`);
        }
      }
    }
    if (cmd === 'setup' || cmd === 'dev-password') {
      const a = await ask(rl, '  New developer password: ', { hidden: true });
      if (a.trim() === '-') { upsertEnv(envFile, 'DEV_UNLOCK_HASH', null); upsertEnv(envFile, 'DEV_UNLOCKED', null); console.log('    developer mode removed'); }
      else if (a) {
        const b = await ask(rl, '  Same password again: ', { hidden: true });
        if (a !== b) console.log('    the two didn\'t match, left unchanged');
        else { upsertEnv(envFile, 'DEV_UNLOCK_HASH', hashPassword(a)); console.log('    saved DEV_UNLOCK_HASH (a hash, not the password)'); }
      }
    }
    console.log('\n  Done. Restart Roost for the change to take effect.\n');
    return 0;
  } finally { rl.close(); }
}

module.exports = { cleanUrl, feedbackTarget, hashPassword, verifyPassword, isHash, guessLimiter, upsertEnv };

if (require.main === module) cli(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e && e.message || e); process.exit(1); });
