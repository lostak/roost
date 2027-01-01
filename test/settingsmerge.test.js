'use strict';
// settingsmerge.js: the phone's settings and the desktop's put together. By hand first, then thousands of random days in
// which both sides log, add, change and remove things with the real modules: nothing logged on either side may be missing,
// nothing removed may come back, and sending twice changes nothing. Synthetic data only. Run: node test/settingsmerge.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const M = require('../settingsmerge.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (v, m) => { assert.ok(v, m); n++; };
const P = (profile, rest) => ({ profile, ...rest }), merge = (b, m, t) => M.mergeSettings(b, m, t);

// ---- by hand ----
const log = (...d) => ({ touch: { c: { aaaaaaaaaaaa: { t: d.map(([day, k]) => ({ d: day, k })) } } } });
eq(merge(P(log(['2026-12-01', 'call'])), P(log(['2026-12-01', 'call'], ['2026-12-20', 'call'])), P(log(['2026-12-01', 'call'], ['2026-12-18', 'text']))),
  P(log(['2026-12-01', 'call'], ['2026-12-18', 'text'], ['2026-12-20', 'call'])), 'a call logged on the phone and a text on the desktop: both, by date');
eq(merge(P(log(['2026-12-01', 'call'], ['2026-12-02', 'x'])), P(log(['2026-12-01', 'call'])), P(log(['2026-12-01', 'call'], ['2026-12-02', 'x'], ['2026-12-03', 'y']))),
  P(log(['2026-12-01', 'call'], ['2026-12-03', 'y'])), 'an entry taken off on the phone is off, the new one stays');
eq(merge({ goals: { 2026: { net: 1 } } }, { goals: { 2026: { net: 2 } } }, { goals: { 2026: { net: 1 }, 2027: { net: 9 } } }), { goals: { 2026: { net: 2 }, 2027: { net: 9 } } }, 'one goal changed here, one added there');
eq(merge({ goals: { 2026: { net: 1 } } }, { goals: { 2026: { net: 2 } } }, { goals: { 2026: { net: 3 } } }).goals[2026].net, 2, 'the same one changed on both: the phone\'s');
eq(merge(null, { goals: { 2026: { net: 2 }, 2025: { net: 7 } } }, { goals: { 2026: { net: 3 } } }).goals, { 2025: { net: 7 }, 2026: { net: 3 } }, 'never agreed before: both, and the desktop\'s where they differ');
eq(merge(P({ a: { x: 1 } }), P({}), P({ a: { x: 1 } })), P({}), 'removed on the phone, untouched on the desktop: removed');
eq(merge(P({ a: { x: 1 } }), P({}), P({ a: { x: 2 } })), P({ a: { x: 2 } }), 'removed on the phone, changed on the desktop: kept');
eq(merge(P({ a: { x: 1 } }), P({ a: { x: 2 } }), P({})), P({ a: { x: 2 } }), 'and the other way round');
eq(merge({ downline_include: ['A', 'B'] }, { downline_include: ['A', 'C'] }, { downline_include: ['A', 'B', 'D'] }), { downline_include: ['A', 'D', 'C'] }, 'a list of words: B off, C and D on');
eq(merge(P({ prospects: { n: 2, items: { q1: { name: 'A' } } } }), P({ prospects: { n: 3, items: { q1: { name: 'A' }, q2: { name: 'Phone' } } } }), P({ prospects: { n: 4, items: { q1: { name: 'A' }, q2: { name: 'Desk' }, q3: { name: 'Desk 2' } } } })),
  P({ prospects: { n: 5, items: { q1: { name: 'A' }, q2: { name: 'Desk' }, q4: { name: 'Phone' }, q3: { name: 'Desk 2' } } } }), 'two new prospects both numbered q2: two prospects');
eq(merge(P({ prospects: { n: 3, items: { q2: { name: 'Same' } } } }), P({ prospects: { n: 3, items: { q2: { name: 'Same', step: 'call' } } } }), P({ prospects: { n: 3, items: { q2: { name: 'Same', next: '2026-12-30' } } } })).profile.prospects.items,
  { q2: { name: 'Same', next: '2026-12-30', step: 'call' } }, 'the same prospect changed on both sides: one, with both changes');
{ // a prospect made from a Turning 65 person keeps pointing at that person when the number changes
  const m = merge(P({ t65: { n: 1, items: {} } }), P({ t65: { n: 2, items: { p1: { name: 'Phone' } } }, prospects: { n: 2, items: { q1: { name: 'Phone', t65: 'p1' } } } }), P({ t65: { n: 2, items: { p1: { name: 'Desk' } } } })).profile;
  eq([m.t65.items, m.prospects.items.q1.t65, m.t65.n], [{ p1: { name: 'Desk' }, p2: { name: 'Phone' } }, 'p2', 3], 'Turning 65: the prospect follows its person');
  const one = (nm, at) => P({ prospects: { n: 2, items: { q1: { name: nm } } }, todos: { i: at ? [{ id: 'a'.repeat(12), t: 'Meet {c}', d: '2027-01-08', m: 'phone', p: 'q1' }] : [] } });
  const a = merge(P({ prospects: { n: 1, items: {} }, todos: { i: [] } }), one('Phone', true), one('Desk', false)).profile;
  eq([a.prospects.items, a.todos.i.map(x => x.p), a.prospects.n], [{ q1: { name: 'Desk' }, q2: { name: 'Phone' } }, ['q2'], 3], 'an appointment follows its prospect');
}
eq(merge({}, { ai_key: 'x', statements_dir: 'y', goals: {} }, {}), { goals: {} }, 'only the settings both hold');
eq(M.stable({ b: 1, a: [{ d: 1, c: undefined }] }), M.stable({ a: [{ d: 1 }], b: 1 }), 'the order of the keys means nothing');
{ const evil = JSON.parse('{"profile":{"__proto__":{"x":1},"a":1}}'); merge({}, evil, { profile: { b: 1 } }); eq({}.x, undefined, 'nothing gets into Object itself'); }

{ // calls counted on both sides since they last met are all there, one taken back on the phone is gone, and the goal is the last one set
  const D = require('../todos.js'), call = (st, at, out, on) => D.applyAction(st, { action: 'called', at, out, ...(on === false ? { on } : {}) }, '2026-12-26').state, P = st => ({ profile: { todos: st } });
  const base = call(call({}, '2026-12-22T10:00', 'r'), '2026-12-22T10:05', 'n'); let mine = call(call(base, '2026-12-26T09:00', 'a'), '2026-12-22T10:05', 'n', false); mine = D.applyAction(mine, { action: 'callgoal', n: 30 }, '2026-12-26').state;
  const out = D.sanitizeState(merge(P(base), P(mine), P(call(base, '2026-12-25T15:00', 'v'))).profile.todos, '2026-12-26').k;
  eq(out, { g: 30, l: ['2612221000r', '2612251500v', '2612260900a'] }, 'calls made on the phone and the desktop');
}
// ---- random days with the real modules ----
let seed = 7; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; };
const mod = f => require(`../${f}.js`), T = mod('touch'), D = mod('todos'), Q = mod('prospects'), S = mod('soa'), R = mod('reviews'), G = mod('ready'), K = mod('costs');
const today = '2026-12-26', day = () => `2026-12-${String(1 + rnd(26)).padStart(2, '0')}`, id = () => crypto.createHash('sha256').update('c' + rnd(6)).digest('hex').slice(0, 12);
let word = 0;
function act(cfg, side) {
  const p = cfg.profile = cfg.profile || {}, w = `${side}${++word}`, run = (k, m, o) => { try { p[k] = m.applyAction(p[k], o, today).state; return true; } catch (e) { return false; } };
  const some = o => { const k = Object.keys(o || {}); return k[rnd(k.length || 1)]; };
  switch (rnd(9)) {
    case 0: return run('touch', T, { action: 'log', id: id(), via: 'call', kind: 'other', note: w, date: day() }) && w;
    case 1: return run('todos', D, { action: 'add', text: 'call ' + w, date: day() }) && w;
    case 2: return run('prospects', Q, { action: 'add', name: 'Demo ' + w, src: 'other' }) && w;
    case 3: if (rnd(3) === 0) { run('costs', K, rnd(2) ? { action: 'drive', miles: 1 + rnd(90), where: w, date: day() } : { action: 'cost', amount: 1 + rnd(90), kind: 'meals', text: w, date: day() }); return w; }
      return run('soa', S, { action: 'add', nm: 'Demo ' + w, d: day(), p: ['ma'], h: 'esign' }) && w;
    case 4: return run('reviews', R, { action: 'log', id: id(), outcome: 'kept', note: w, date: day() }) && w;
    case 5: { const k = some(p.prospects && p.prospects.items); return k && run('prospects', Q, { action: 'edit', id: k, note: w }) ? { over: k, w } : null; }
    case 6: { const k = some(p.prospects && p.prospects.items); return k && run('prospects', Q, { action: 'delete', id: k }) ? { gone: k } : null; }
    case 7: { const l = (p.todos && p.todos.i || []).filter(x => !x.x), x = l[rnd(l.length || 1)]; return x && run('todos', D, { action: 'done', id: x.id }) ? null : null; }
    default: cfg.goals = { ...(cfg.goals || {}), [2020 + rnd(8)]: { net: ++word } }; return null;
  }
}
const names = c => Object.values(((c.profile || {}).prospects || { items: {} }).items).map(x => x.name).sort(), text = c => JSON.stringify(c);
let days = 0, kept = 0, clash = 0;
for (let i = 0; i < 1500; i++) {
  const base = {}; for (let k = rnd(8); k > 0; k--) act(base, 'B');
  const mine = JSON.parse(text(base)), theirs = JSON.parse(text(base)), a = [], b = [];
  if (!mine.profile) mine.profile = {}; if (!theirs.profile) theirs.profile = {};
  for (let k = rnd(6); k > 0; k--) { const r = act(mine, 'M'); if (r) a.push(r); }
  for (let k = rnd(6); k > 0; k--) { const r = act(theirs, 'T'); if (r) b.push(r); }
  const keep = [text(base), text(mine), text(theirs)], out = merge(base, mine, theirs), s = text(out); days++;
  assert.deepStrictEqual([text(base), text(mine), text(theirs)], keep, 'the three it was given are untouched');
  for (const [l, own] of [[a, mine], [b, theirs]]) for (const w of l) if (typeof w === 'string' && text(own).includes(w)) { assert.ok(s.includes(w), `day ${i}: ${w} is in the result`); kept++; }
  // prospects: the ones both kept, and each side's new ones; one more than the desktop's per clash of numbers
  // (one deleted on one side stays only when the other side changed it)
  const at = c => Object.values(((c.profile || {}).prospects || { items: {} }).items), by = (c, x) => at(c).find(q => q.name === x), was = x => by(base, x);
  const lost = (own, other, x) => was(x) && !by(own, x) && M.stable(by(other, x)) === M.stable(was(x));
  const want = [...new Set([...names(mine), ...names(theirs)])].filter(x => !lost(mine, theirs, x) && !lost(theirs, mine, x)).sort();
  assert.deepStrictEqual(names(out), want, `day ${i}: every prospect once, and no deleted one back`);
  const nm = Object.keys((mine.profile.prospects || { items: {} }).items), nt = Object.keys((theirs.profile.prospects || { items: {} }).items), nb = Object.keys((base.profile && base.profile.prospects || { items: {} }).items);
  if (nm.some(k => nt.includes(k) && !nb.includes(k))) clash++;
  // the modules read the result as it is: nothing they would throw away or renumber
  const pr = out.profile || {};
  for (const [k, m] of [['touch', T], ['prospects', Q], ['soa', S], ['reviews', R], ['costs', K]]) if (pr[k]) assert.strictEqual(M.stable(m.sanitizeState(pr[k])), M.stable(pr[k]), `day ${i}: ${k} is in order`);
  // sent again, or both sides already the same: nothing moves
  assert.strictEqual(M.stable(merge(out, out, out)), M.stable(out)); assert.strictEqual(M.stable(merge(theirs, out, theirs)), M.stable(out), `day ${i}: the desktop takes it as it is`);
  assert.strictEqual(M.stable(merge(base, out, out)), M.stable(out)); n += 5;
}
ok(kept > 3000 && clash > 60, `the random days had something in them: ${kept} entries, ${clash} clashes of numbers`);

// ---- the version ----
// A phone older than the desktop would drop a field it doesn't know, and that would look like "removed on the phone".
// So when what a section keeps changes, SETTINGS_V goes up (then put the new mark here).
{
  const files = ['followups', 'seasons', 'referrals', 'disputes', 'ready', 't65', 'reviews', 'prospects', 'todos', 'soa', 'newclients', 'lists', 'lapses', 'touch', 'apps', 'plan', 'costs', 'trueups'];
  const mark = files.map(f => { const s = fs.readFileSync(path.join(__dirname, '..', f + '.js'), 'utf8').replace(/\r\n/g, '\n');
    return [...s.matchAll(/^( *)function sanitize\w+\([\s\S]*?\n\1\}/gm)].map(m => m[0].replace(/\s*\/\/.*$/gm, '')).join('\n'); });
  mark.forEach((m, i) => ok(m.length > 100 || files[i] === 'seasons', files[i] + ': found what it keeps'));
  const now = crypto.createHash('sha256').update(mark.join('\n')).digest('hex').slice(0, 16);
  eq([M.SETTINGS_V, now], [15, '0e672104d8e5cc83'], 'what the sections keep changed: raise SETTINGS_V in settingsmerge.js and put the new mark here');
}
console.log(`settingsmerge: ${n} checks passed (${days} random days, ${kept} entries, ${clash} clashes)`);
