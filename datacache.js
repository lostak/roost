'use strict';
// A small in-memory cache for /api/data, so opening the app again doesn't rebuild every page's numbers from scratch
// (about a second and a half on a book of 2,000 clients). The same file in Roost and HiStak.
//
// Safe by construction:
//  - An entry is found only by a key made from everything the answer depends on (dataKey): the statements (each
//    one's identity and version), the settings, the book being viewed, today's date (local and UTC, because
//    statuses and follow-ups use today), and anything else the server passes. Change any of it and the key changes,
//    so the cache misses and the data is built fresh. When in doubt, it misses.
//  - Every write also drops the scope's entries outright (invalidate), and a build that started before a write is
//    never stored (begin/set check the scope's generation).
//  - Entries belong to one scope (HiStak: one account; Roost: this computer). get() only answers from the scope it
//    was asked about, invalidate() and clear() drop them, and there are limits: entries per scope, entries and bytes
//    in all (least recently used goes first) and an age limit.
//  - Memory only: nothing is written to disk and nothing is logged. Keys are SHA-256 digests, so even the key
//    material (settings, statement ids) isn't held as text.
const crypto = require('crypto');

const FORMAT = 1;   // bump if what's stored changes shape
const pad = n => String(n).padStart(2, '0');

// Today, as both the local date and the UTC date: some parts of the data use one, some the other, so a new day
// in either is a new key.
function dayStamp(now) {
  const d = new Date(now === undefined ? Date.now() : now);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}|${d.toISOString().slice(0, 10)}`;
}

// JSON with object keys sorted, so the same settings saved in a different key order make the same key.
function canonical(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Buffer.isBuffer(v)) return JSON.stringify(v.toString('base64'));
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
const digest = s => crypto.createHash('sha256').update(s).digest('hex');
// The cache key for one answer: a digest of every part it depends on (an object of named parts).
function dataKey(parts) { return digest(FORMAT + '\n' + canonical(parts)); }

function createDataCache(opts) {
  const o = Object.assign({ maxEntries: 32, maxBytes: 256 * 1024 * 1024, perScope: 4, ttlMs: 15 * 60 * 1000, now: () => Date.now() }, opts || {});
  const entries = new Map();      // id -> { scope, key, value, bytes, at }, least recently used first
  const gens = new Map();         // scope -> generation, bumped by invalidate()
  let bytes = 0, hits = 0, misses = 0, epoch = 0;   // epoch: bumped by clear()
  const sid = s => String(s);
  const idOf = (scope, key) => sid(scope).length + ':' + sid(scope) + '|' + key;
  const drop = id => { const e = entries.get(id); if (e) { entries.delete(id); bytes -= e.bytes; } };
  const sizeOf = v => Buffer.isBuffer(v) ? v.length : typeof v === 'string' ? Buffer.byteLength(v) : canonical(v).length;
  const gen = scope => gens.get(sid(scope)) || 0;

  function get(scope, key) {
    const id = idOf(scope, key), e = entries.get(id);
    if (!e || e.scope !== sid(scope) || e.key !== key || o.now() - e.at > o.ttlMs) { if (e) drop(id); misses++; return undefined; }
    entries.delete(id); entries.set(id, e);   // most recently used
    hits++;
    return e.value;
  }
  // Note the scope's generation before building; set() stores only if no write came in between.
  function begin(scope) { return { scope: sid(scope), gen: gen(scope), epoch }; }
  // size: the value's size in bytes, when the caller knows it better (a value holding a Buffer, say).
  function set(token, key, value, size) {
    if (!token || gen(token.scope) !== token.gen || token.epoch !== epoch) return false;
    const b = Number.isFinite(size) && size >= 0 ? size : sizeOf(value);
    if (o.maxEntries <= 0 || b > o.maxBytes) return false;
    const id = idOf(token.scope, key);
    drop(id);
    entries.set(id, { scope: token.scope, key, value, bytes: b, at: o.now() });
    bytes += b;
    // Limits: this scope's oldest entries past perScope, then the least recently used overall.
    const mine = [...entries.entries()].filter(([, e]) => e.scope === token.scope);
    for (let i = 0; i < mine.length - o.perScope; i++) drop(mine[i][0]);
    for (const id2 of entries.keys()) { if (entries.size <= o.maxEntries && bytes <= o.maxBytes) break; drop(id2); }
    return entries.has(id);
  }
  // A write in this scope: drop its entries and make any build already under way unstorable.
  function invalidate(scope) {
    const s = sid(scope);
    gens.set(s, gen(s) + 1);
    let n = 0;
    for (const [id, e] of [...entries]) if (e.scope === s) { drop(id); n++; }
    return n;
  }
  function clear() { epoch++; entries.clear(); bytes = 0; }
  function stats() { return { entries: entries.size, bytes, hits, misses, scopes: new Set([...entries.values()].map(e => e.scope)).size }; }
  const count = scope => { let k = 0; for (const e of entries.values()) if (e.scope === sid(scope)) k++; return k; };
  return { get, begin, set, invalidate, clear, stats, count };
}

module.exports = { createDataCache, dataKey, dayStamp, canonical, FORMAT };
