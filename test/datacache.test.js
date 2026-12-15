'use strict';
// The /api/data cache (datacache.js), on its own: keys, scopes, invalidation, limits, the day turning over, and that
// it keeps nothing on disk and logs nothing. The server tests (test/data-cache-server.test.js) check it in place.
// The same file in Roost and HiStak. Synthetic data only. Zero dependencies.
// Run: node test/datacache.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createDataCache, dataKey, dayStamp, canonical } = require('../datacache.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- keys: every part counts, key order doesn't ----
{
  const base = { what: 'data', statements: ['a.pdf\t1\t10', 'b.pdf\t2\t20'], config: { goals: { 2026: { net: 1 } }, holder: '__all__' }, today: '2026-11-20|2026-11-20' };
  const k = dataKey(base);
  ok(/^[0-9a-f]{64}$/.test(k), 'a key is a SHA-256 digest (no settings or names held as text)');
  eq(dataKey(JSON.parse(JSON.stringify(base))), k, 'the same parts make the same key');
  eq(dataKey({ today: base.today, config: { holder: '__all__', goals: { 2026: { net: 1 } } }, statements: base.statements, what: 'data' }), k,
    'settings saved in another key order make the same key');
  const variants = {
    'a new statement': { ...base, statements: [...base.statements, 'c.pdf\t3\t30'] },
    'a statement changed on disk': { ...base, statements: ['a.pdf\t1\t10', 'b.pdf\t9\t20'] },
    'a statement removed': { ...base, statements: ['a.pdf\t1\t10'] },
    'a setting changed': { ...base, config: { ...base.config, goals: { 2026: { net: 2 } } } },
    'a setting added': { ...base, config: { ...base.config, ready: { certs: [] } } },
    'another book (holder)': { ...base, config: { ...base.config, holder: 'LLC' } },
    'the next day': { ...base, today: '2026-11-21|2026-11-21' },
    'the UTC day only': { ...base, today: '2026-11-20|2026-11-21' },
    'another kind of answer': { ...base, what: 'mobile-sync' },
    'an extra part': { ...base, account: { twofa: { totp: true } } },
  };
  const keys = new Set([k]);
  for (const [why, parts] of Object.entries(variants)) { const v = dataKey(parts); ok(v !== k, `${why} makes a new key`); keys.add(v); }
  eq(keys.size, Object.keys(variants).length + 1, 'every variant has its own key');
  ok(dataKey({ a: 'x|y' }) !== dataKey({ a: 'x', b: 'y' }) && dataKey({ a: ['1', '2'] }) !== dataKey({ a: ['12'] }), 'parts never run together');
  eq(canonical({ b: 1, a: [1, { d: 2, c: undefined }] }), '{"a":[1,{"d":2}],"b":1}', 'canonical JSON sorts keys and drops undefined');
}

// ---- today: a new day, local or UTC, is a new stamp ----
{
  const lateLocal = new Date(2026, 10, 20, 23, 59, 59).getTime();
  const [l1, l2] = [dayStamp(lateLocal), dayStamp(lateLocal + 2000)];
  ok(l1.split('|')[0] === '2026-11-20' && l2.split('|')[0] === '2026-11-21' && l1 !== l2, `local midnight turns the stamp over (${l1} -> ${l2})`);
  const lateUtc = Date.UTC(2026, 10, 20, 23, 59, 59);
  const [u1, u2] = [dayStamp(lateUtc), dayStamp(lateUtc + 2000)];
  ok(u1.split('|')[1] === '2026-11-20' && u2.split('|')[1] === '2026-11-21' && u1 !== u2, `UTC midnight turns the stamp over (${u1} -> ${u2})`);
  eq(dayStamp(lateLocal - 3600e3).split('|')[0], '2026-11-20', 'an hour earlier is the same local day');
  ok(/^\d{4}-\d\d-\d\d\|\d{4}-\d\d-\d\d$/.test(dayStamp()), 'with no time given it stamps now');
}

// ---- hit, miss, invalidate ----
{
  const c = createDataCache();
  const body = Buffer.from('{"x":1}');
  eq(c.get('u1', 'k1'), undefined, 'empty: a miss');
  const t = c.begin('u1');
  ok(c.set(t, 'k1', body), 'stored');
  ok(c.get('u1', 'k1') === body, 'the same key: a hit, the very same bytes');
  eq(c.get('u1', 'k2'), undefined, 'another key: a miss');
  eq(c.count('u1'), 1, 'one entry for the scope');
  eq(c.invalidate('u1'), 1, 'a write drops the scope’s entries');
  eq(c.get('u1', 'k1'), undefined, 'after a write: a miss');
  const s = c.stats();
  ok(s.hits === 1 && s.misses === 3 && s.entries === 0 && s.bytes === 0, `hits and misses are counted (${JSON.stringify(s)})`);
}

// ---- scopes (HiStak accounts) never share ----
{
  const c = createDataCache();
  const A = Buffer.from('alice'), B = Buffer.from('bob');
  c.set(c.begin(1), 'same-key', A);
  eq(c.get(2, 'same-key'), undefined, 'another scope with the very same key: a miss');
  eq(c.get('1', 'same-key'), A, 'a scope is matched by its id (1 and "1" are the same account)');
  c.set(c.begin(2), 'same-key', B);
  ok(c.get(1, 'same-key') === A && c.get(2, 'same-key') === B, 'each scope gets only its own answer');
  c.invalidate(1);
  ok(c.get(1, 'same-key') === undefined && c.get(2, 'same-key') === B, 'a write in one scope leaves the other’s entries alone');
  c.set(c.begin('1|x'), 'k', A); c.set(c.begin('1'), 'x|k', B);
  ok(c.get('1|x', 'k') === A && c.get('1', 'x|k') === B, 'scope and key never run together');
  c.clear();
  ok(c.stats().entries === 0 && c.get(2, 'same-key') === undefined, 'clear() drops everything');
}

// ---- a build that started before a write is never stored ----
{
  const c = createDataCache();
  let t = c.begin('u');
  c.invalidate('u');
  ok(!c.set(t, 'k', Buffer.from('old')) && c.get('u', 'k') === undefined, 'a write during the build: the stale answer is not kept');
  t = c.begin('u');
  c.invalidate('someone-else');
  ok(c.set(t, 'k', Buffer.from('fine')), 'a write in another scope doesn’t stop it');
  t = c.begin('u');
  c.clear();
  ok(!c.set(t, 'k2', Buffer.from('old')) && c.stats().entries === 0, 'clear() during the build: not kept either');
  ok(!c.set(null, 'k', Buffer.from('x')), 'no token: not kept');
}

// ---- limits: per scope, entries, bytes, age ----
{
  const c = createDataCache({ maxEntries: 3, perScope: 2, maxBytes: 1000 });
  const v = s => Buffer.alloc(100, s);
  c.set(c.begin('a'), 'k1', v(1)); c.set(c.begin('a'), 'k2', v(2)); c.set(c.begin('a'), 'k3', v(3));
  ok(c.count('a') === 2 && c.get('a', 'k1') === undefined && c.get('a', 'k3'), 'a scope keeps at most perScope entries (its oldest goes)');
  c.set(c.begin('b'), 'k1', v(4));
  c.get('a', 'k2');                                     // a's k2 used most recently
  c.set(c.begin('c'), 'k1', v(5));
  ok(c.stats().entries === 3 && c.get('a', 'k2') && c.get('a', 'k3') === undefined, 'past maxEntries the least recently used goes first');
  const big = createDataCache({ maxBytes: 250 });
  big.set(big.begin('a'), 'k1', v(1)); big.set(big.begin('b'), 'k1', v(2)); big.set(big.begin('c'), 'k1', v(3));
  ok(big.stats().bytes <= 250 && big.stats().entries === 2 && big.get('a', 'k1') === undefined, `bytes stay under maxBytes (${big.stats().bytes})`);
  ok(!big.set(big.begin('d'), 'huge', Buffer.alloc(300)) && big.get('d', 'huge') === undefined, 'an answer bigger than the whole cache isn’t kept');
  ok(big.set(big.begin('d'), 'sized', { gz: Buffer.alloc(10) }, 10) && big.stats().bytes <= 250, 'a value can carry its own size');
  let now = 1e12;
  const aged = createDataCache({ ttlMs: 60e3, now: () => now });
  aged.set(aged.begin('a'), 'k', v(1));
  now += 59e3; ok(aged.get('a', 'k'), 'younger than ttlMs: a hit');
  now += 2e3; ok(aged.get('a', 'k') === undefined && aged.stats().entries === 0, 'older than ttlMs: a miss, and it’s gone');
  const off = createDataCache({ maxEntries: 0 });
  ok(!off.set(off.begin('a'), 'k', v(1)) && off.get('a', 'k') === undefined, 'maxEntries 0 turns the cache off');
}

// ---- memory only, nothing logged ----
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'datacache.js'), 'utf8');
  const requires = [...src.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(m => m[1]);
  eq(requires, ['crypto'], 'datacache.js loads only crypto (no fs, no logging)');
  ok(!/console\.|process\.std(out|err)|writeFile|appendFile|createWriteStream/.test(src), 'datacache.js has no console, stdout or file writes');
  const calls = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info, wf: fs.writeFileSync, af: fs.appendFileSync };
  console.log = console.warn = console.error = console.info = (...a) => calls.push(a);
  fs.writeFileSync = fs.appendFileSync = (...a) => calls.push(a);
  try {
    const c = createDataCache({ maxEntries: 2 });
    for (let i = 0; i < 5; i++) { c.set(c.begin('u' + i), 'k', Buffer.from('SAMPLE, ANN ' + i)); c.get('u' + i, 'k'); c.get('u' + i, 'nope'); }
    c.invalidate('u4'); c.clear(); c.stats();
  } finally {
    Object.assign(console, { log: saved.log, warn: saved.warn, error: saved.error, info: saved.info });
    fs.writeFileSync = saved.wf; fs.appendFileSync = saved.af;
  }
  eq(calls.length, 0, 'storing, finding, evicting and clearing write nothing to the console or to disk');
}

console.log(`datacache: ${n} checks passed`);
