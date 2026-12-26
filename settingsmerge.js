'use strict';
// Two copies of Roost's settings (the desktop's config.json and the phone's) put together again.
//
// Calls logged, to-dos, prospects, reviews, goals: all of it lives in the settings, and it's changed on both sides. Each
// side is compared with what they last agreed on (base), all the way down, so what was added, changed or removed on
// either one is kept, and only that. Used by the phone (mobile/mobile-runtime.js), which does the putting together, and
// by server.js, which takes the result in only if nothing on the desktop changed in between.
//   - a field changed on one side only: that side's value
//   - removed on one side and untouched on the other: removed. Removed on one and changed on the other: kept
//   - a log or a list: entries added on either side are all there, an entry taken off is off, in the order of their dates
//   - changed on both sides to different things: the phone's (`mine`), or the desktop's when they never agreed (no base)
//   - numbered records (prospect q7, application a12): two new ones that got the same number on each side are two records,
//     and the phone's gets the next free number
// Nothing here knows what the sections mean; each module's own sanitizeState still tidies what it reads.

// What the stored sections look like. Raise it when a module starts keeping a new field (test/settingsmerge.test.js says
// so): a phone that doesn't know the field would drop it, and the desktop would take that for "removed on the phone".
const SETTINGS_V = 4;
// The settings the phone holds too: all the numbers use and everything typed in. No paths, no keys, no AI key.
const SYNC_KEYS = ['carrier_map', 'ma_reclass', 'downline_include', 'downline_exclude', 'downline_parents', 'goals', 'expenses', 'profile', 'dismissed_gaps'];

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// The same for equal content, however the keys are ordered (storage may reorder them).
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(x => (x === undefined ? 'null' : stable(x))).join(',') + ']';
  if (isObj(v)) return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v) || 'null';
}
const same = (a, b) => (a === undefined || b === undefined ? a === b : stable(a) === stable(b));
function pick(cfg) { const out = {}; for (const k of SYNC_KEYS) if (isObj(cfg) && cfg[k] !== undefined) out[k] = clone(cfg[k]); return out; }

const NUMBERED = /^([a-z])([1-9]\d{0,5})$/;
const numOf = k => Number(k.slice(1));
const dateOf = e => { const d = Array.isArray(e) ? e[0] : isObj(e) ? e.d : null; return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d : null; };

function value(base, mine, theirs, first) {
  if (same(mine, theirs)) return clone(theirs);
  if (same(mine, base)) return clone(theirs);
  if (same(theirs, base)) return clone(mine);
  if (mine === undefined) return clone(theirs);      // removed on one side, changed on the other: kept
  if (theirs === undefined) return clone(mine);
  if (isObj(mine) && isObj(theirs)) return record(isObj(base) ? base : {}, mine, theirs, first);
  if (Array.isArray(mine) && Array.isArray(theirs)) return list(Array.isArray(base) ? base : [], mine, theirs, first);
  return clone(first === 'theirs' ? theirs : mine);
}

function record(base, mine, theirs, first) {
  const out = {}, keys = [...new Set([...Object.keys(theirs), ...Object.keys(mine)])].filter(k => k !== '__proto__');
  const numbered = keys.length > 0 && keys.every(k => NUMBERED.test(k)) && keys.every(k => isObj(mine[k] || theirs[k]));
  const at = (o, k) => (own(o, k) ? o[k] : undefined);
  let next = numbered ? Math.max(0, ...keys.map(numOf), ...Object.keys(base).filter(k => NUMBERED.test(k)).map(numOf)) + 1 : 0;
  for (const k of keys) {
    const b = at(base, k), m = at(mine, k), t = at(theirs, k);
    if (numbered && b === undefined && m !== undefined && t !== undefined && !same(m, t)) {   // two new ones with one number
      out[k] = clone(t); out[k[0] + next++] = clone(m); continue;
    }
    const v = value(b, m, t, first); if (v !== undefined) out[k] = v;
  }
  // the counter beside numbered records: past every number given out
  if (typeof mine.n === 'number' && typeof theirs.n === 'number') {
    const box = Object.values(out).find(v => isObj(v) && Object.keys(v).length && Object.keys(v).every(k => NUMBERED.test(k)));
    if (box) out.n = Math.max(mine.n, theirs.n, ...Object.keys(box).map(k => numOf(k) + 1));
  }
  return out;
}

function list(base, mine, theirs, first) {
  const all = [...base, ...mine, ...theirs], ids = l => new Set(l.map(x => x.id)).size === l.length;
  // things with an id of their own (to-dos, call lists, plans): one by one
  if (all.every(x => isObj(x) && typeof x.id === 'string') && ids(base) && ids(mine) && ids(theirs)) {
    const by = l => new Map(l.map(x => [x.id, x])), B = by(base), M = by(mine), T = by(theirs), out = [], extra = [];
    let next = Math.max(0, ...all.filter(x => NUMBERED.test(x.id)).map(x => numOf(x.id))) + 1;
    for (const id of [...T.keys(), ...[...M.keys()].filter(k => !T.has(k))]) {
      const b = B.get(id), m = M.get(id), t = T.get(id);
      if (!b && m && t && !same(m, t) && NUMBERED.test(id)) { out.push(clone(t)); extra.push({ ...clone(m), id: id[0] + next++ }); continue; }
      const v = value(b, m, t, first); if (v !== undefined) out.push(v);
    }
    return out.concat(extra);
  }
  // a log, or a set of words: what each side took off is off, what each side added is there
  const count = l => { const c = new Map(); for (const x of l) { const k = stable(x); c.set(k, (c.get(k) || 0) + 1); } return c; };
  const B = count(base), M = count(mine), T = count(theirs), left = new Map(), out = [];
  for (const k of new Set([...T.keys(), ...M.keys()])) {
    const b = B.get(k) || 0, m = M.get(k) || 0, t = T.get(k) || 0;
    left.set(k, Math.max(0, b ? t + (m - b) : Math.max(m, t)));    // the same new entry on both sides is one entry
  }
  for (const x of [...theirs, ...mine]) { const k = stable(x), n = left.get(k); if (n > 0) { out.push(clone(x)); left.set(k, n - 1); } }
  if (out.length && out.every(dateOf)) out.sort((a, b) => (dateOf(a) < dateOf(b) ? -1 : dateOf(a) > dateOf(b) ? 1 : 0));   // stable: a day keeps its order
  return out;
}

// A prospect remembers the Turning 65 person it came from by number: where the phone's new p7 has to become p9, its
// prospects follow. (The only number one section keeps of another's.)
function follow(base, mine, theirs) {
  const at = c => (isObj(c) && isObj(c.profile) && isObj(c.profile.t65) && isObj(c.profile.t65.items) ? c.profile.t65.items : {});
  const B = at(base), M = at(mine), T = at(theirs), clash = Object.keys(M).filter(k => NUMBERED.test(k) && !own(B, k) && own(T, k) && !same(M[k], T[k]));
  if (!clash.length) return mine;
  const out = clone(mine), items = out.profile.t65.items, people = isObj(out.profile.prospects) && isObj(out.profile.prospects.items) ? out.profile.prospects.items : {};
  let next = Math.max(0, ...[...Object.keys(B), ...Object.keys(M), ...Object.keys(T)].filter(k => NUMBERED.test(k)).map(numOf)) + 1;
  for (const k of clash) {
    const id = k[0] + next++; items[id] = items[k]; delete items[k];
    for (const q of Object.keys(people)) if (isObj(people[q]) && people[q].t65 === k && !(isObj(base) && base.profile && base.profile.prospects && base.profile.prospects.items && own(base.profile.prospects.items, q))) people[q].t65 = id;
  }
  if (typeof out.profile.t65.n === 'number') out.profile.t65.n = Math.max(out.profile.t65.n, next);
  return out;
}

/** base: what both last agreed on (null: never), mine: the phone's settings, theirs: the desktop's. Returns new settings. */
function mergeSettings(base, mine, theirs) {
  const b = isObj(base) ? base : null, out = {}; if (b) mine = follow(b, mine, theirs);
  for (const k of SYNC_KEYS) {
    const v = value(b ? b[k] : undefined, isObj(mine) ? mine[k] : undefined, isObj(theirs) ? theirs[k] : undefined, b ? 'mine' : 'theirs');
    if (v !== undefined) out[k] = v;
  }
  return out;
}

module.exports = { mergeSettings, stable, pick, SYNC_KEYS, SETTINGS_V };
