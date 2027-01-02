'use strict';
// One person under two spellings. Applications are typed by hand, so the statements can have JONES, MARY and JONES, MARY A for
// one client: two pages, half a history on each, and a dental plan that looks like it is missing. This module finds such pairs to
// ask about, and once the agent says "same person" every line is counted under one name, and what was typed on the one that goes
// (birthday, notes, labels, calls) moves to the one that stays. The PDFs and the statements stay as they are.
// Kept in the settings as `same_people`: [{ a, b }] a is the spelling that goes, b the one that stays; { a, b, no: true }: two
// people, don't ask again. Both are the coded ids the other pages use, never names. The same file in Roost and HiStak.
const { clientId } = require('./touch.js');
const MAX = 2000, MAX_ASK = 40, ID_RE = /^[a-f0-9]{12}$/;
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const list = config => (Array.isArray(config && config.same_people) ? config.same_people : []).filter(e => isObj(e) && ID_RE.test(e.a) && ID_RE.test(e.b) && e.a !== e.b);

// Where each joined spelling ends up, through a chain of them; a circle (two devices, two ways round) stops where it began.
function targets(config) {
  const to = new Map(); for (const e of list(config)) if (!e.no) to.set(e.a, e.b);
  const out = new Map();
  for (const a of to.keys()) { let x = a; const seen = new Set([a]); while (to.has(x) && !seen.has(to.get(x))) { x = to.get(x); seen.add(x); } if (x !== a) out.set(a, x); }
  return out;
}
// Every name on the statements by its id, as the newest statement writes it.
function namesOf(records) {
  const ids = new Map(), names = new Map(), day = new Map();
  for (const r of records) for (const it of r.items || []) {
    if (!it.client) continue; let id = ids.get(it.client); if (id === undefined) { id = String(it.client).trim() ? clientId(it.client) : ''; ids.set(it.client, id); } if (!id) continue;
    const d = r.date || ''; if (!names.has(id) || d >= day.get(id)) { names.set(id, String(it.client).trim()); day.set(id, d); }
  }
  return { ids, names };
}
/** The statements with one name for each person. Nothing to change: the same records back, so it costs nothing. */
function apply(records, config) {
  const { ids, names } = namesOf(records), to = targets(config), say = new Map();
  for (const [raw, id] of ids) { if (!id) continue; const t = to.get(id), n = t && names.has(t) ? names.get(t) : names.get(id); if (n !== raw) say.set(raw, n); }   // also capitals and spaces apart
  const joined = [...to].filter(([a, b]) => names.has(a) && names.has(b)).map(([a, b]) => ({ a, b, from: names.get(a), to: names.get(b) })).sort((x, y) => (x.from < y.from ? -1 : 1));
  if (!say.size) return { records, joined };
  return { records: records.map(r => ((r.items || []).some(it => say.has(it.client)) ? { ...r, items: r.items.map(it => (say.has(it.client) ? { ...it, client: say.get(it.client) } : it)) } : r)), joined };
}

// ---- who to ask about ----
const SUFFIX = { JR: 'JR', SR: 'SR', II: 'II', III: 'III', IV: 'IV', '2ND': 'II', '3RD': 'III' };
const NICK = [['ROBERT', 'BOB', 'ROB', 'BOBBY'], ['WILLIAM', 'BILL', 'WILL', 'BILLY'], ['RICHARD', 'RICK', 'DICK', 'RICH'], ['JAMES', 'JIM', 'JIMMY'], ['JOHN', 'JACK', 'JOHNNY'], ['MICHAEL', 'MIKE'], ['THOMAS', 'TOM', 'TOMMY'], ['CHARLES', 'CHUCK', 'CHARLIE'],
  ['JOSEPH', 'JOE'], ['EDWARD', 'ED', 'EDDIE'], ['DANIEL', 'DAN', 'DANNY'], ['DAVID', 'DAVE'], ['STEPHEN', 'STEVEN', 'STEVE'], ['KENNETH', 'KEN'], ['RONALD', 'RON'], ['DONALD', 'DON'], ['LAWRENCE', 'LARRY'], ['GERALD', 'JERRY'], ['ANTHONY', 'TONY'], ['GREGORY', 'GREG'],
  ['ELIZABETH', 'BETTY', 'LIZ', 'BETH', 'BETSY'], ['MARGARET', 'PEGGY', 'MAGGIE', 'MARGE'], ['PATRICIA', 'PAT', 'PATTY', 'TRISH'], ['KATHERINE', 'CATHERINE', 'KATHRYN', 'KATHY', 'CATHY', 'KATE'], ['BARBARA', 'BARB'], ['SUSAN', 'SUE', 'SUZANNE'], ['DEBORAH', 'DEBRA', 'DEB', 'DEBBIE'],
  ['JUDITH', 'JUDY'], ['DOROTHY', 'DOT', 'DOTTIE'], ['VIRGINIA', 'GINNY'], ['SANDRA', 'SANDY'], ['CYNTHIA', 'CINDY'], ['PAMELA', 'PAM'], ['CHRISTINE', 'CHRISTINA', 'CHRIS', 'TINA'], ['JENNIFER', 'JEN', 'JENNY'], ['REBECCA', 'BECKY'], ['THERESA', 'TERESA', 'TERRY']];
const nickOf = new Map(); NICK.forEach((g, i) => g.forEach(n => nickOf.set(n, i)));
function partsOf(name) {
  const clean = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/['’.]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const i = String(name).indexOf(','); let last = clean(i < 0 ? '' : name.slice(0, i)), rest = clean(i < 0 ? name : name.slice(i + 1)), suf = '';
  const take = l => l.filter(w => { if (l.length > 1 && SUFFIX[w]) { suf = SUFFIX[w]; return false; } return true; });
  last = take(last); rest = take(rest); if (i < 0 && rest.length > 1) last = [rest.pop()];
  return { last: last.join(''), first: rest[0] || '', mid: rest.slice(1).join(' '), suf, all: [...last, ...rest].filter(w => w.length > 1).sort().join(' ') };
}
// One letter more, less, other, or two changed round.
function oneApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** Could these two be one person, going by the names alone? null, or { how, sure }: sure needs nothing else to be worth asking. */
function alike(x, y) {
  if (!x.last || !y.last || !x.first || !y.first) return null;
  if (x.suf !== y.suf) return null;                                       // a father and his son
  const midOk = !x.mid || !y.mid || x.mid === y.mid || ((x.mid.length === 1 || y.mid.length === 1) && x.mid[0] === y.mid[0]);
  if (x.last === y.last && x.first === y.first) return midOk ? { how: x.mid === y.mid ? 'the same name' : 'only the middle name differs', sure: true } : null;
  if (x.all === y.all && x.all.includes(' ')) return { how: 'first and last name changed round', sure: true };
  if (!midOk) return null;
  if (x.first === y.first) {
    if (oneApart(x.last, y.last) && Math.min(x.last.length, y.last.length) >= 5) return { how: 'one letter of the last name differs', sure: true };
    if (Math.min(x.last.length, y.last.length) >= 4 && (x.last.startsWith(y.last) || y.last.startsWith(x.last) || x.last.endsWith(y.last) || y.last.endsWith(x.last))) return { how: 'one last name is part of the other', sure: false };
    return null;
  }
  if (x.last !== y.last) return null;
  if (nickOf.has(x.first) && nickOf.get(x.first) === nickOf.get(y.first)) return { how: 'a short form of the first name', sure: true };
  if (x.first[0] === y.first[0] && (x.first.length === 1 || y.first.length === 1)) return { how: 'one has only the first initial', sure: false };
  if (oneApart(x.first, y.first) && Math.min(x.first.length, y.first.length) >= 4) return { how: 'one letter of the first name differs', sure: false };   // Francis and Frances can be a couple: only with more to go by
  return null;
}
const ONE_AT_A_TIME = ['Medicare Advantage', 'Part D (PDP)', 'Med Supp'];
/**
 * Pairs to ask about. pols: the policies as aggregate.js lists them (client, policy, family, carrier, status, lastResidual,
 * firstAdvance, net); known: touch.js's saved state (birthdays, phones); records: the statements, where a payment can carry another
 * spelling than the sale of the same policy. The newest statement's spelling is the one that stays.
 */
function suggest(pols, config, known, records) {
  const by = new Map(), C = (isObj(known) && isObj(known.c) && known.c) || {}, seen = new Set(list(config).map(e => [e.a, e.b].sort().join()));
  for (const p of pols) {
    if (!p.client) continue; let c = by.get(p.client);
    if (!c) { const id = clientId(p.client); by.set(p.client, c = { id, client: p.client, n: partsOf(p.client), pol: [], last: '', net: 0, k: isObj(C[id]) ? C[id] : {} }); }
    c.pol.push(p); c.net += p.net || 0; const d = p.lastDate || p.lastResidual || p.firstAdvance || ''; if (d > c.last) c.last = d;
  }
  const nums = new Map(); for (const r of records || []) for (const it of r.items || []) if (it.policy && it.client && ['advances', 'commission', 'chargebacks'].includes(it.section)) { let s = nums.get(it.policy); if (!s) nums.set(it.policy, s = new Map()); const x = s.get(it.client); if (!x || (r.date || '') > x.d) s.set(it.client, { d: r.date || '', carrier: it.carrier }); }
  for (const [num, s] of nums) if (s.size > 1 && [...s.keys()].some(n => by.has(n))) for (const [client, x] of s) {
    let c = by.get(client); if (!c) { const id = clientId(client); by.set(client, c = { id, client, n: partsOf(client), pol: [], last: '', net: 0, k: isObj(C[id]) ? C[id] : {} }); }
    if (!c.pol.some(p => p.policy === num)) c.pol.push({ policy: num, carrier: x.carrier, family: '' }); if (x.d > c.last) c.last = x.d;
  }
  const groups = new Map(), put = (k, c) => { const g = groups.get(k); if (!g) groups.set(k, [c]); else if (!g.includes(c)) g.push(c); };
  for (const c of by.values()) { if (!c.n.last || !c.n.first) continue; put('L' + c.n.last, c); put('F' + c.n.first, c); put('A' + c.n.all, c); for (const p of c.pol) if (p.policy) put('P' + p.policy, c); }
  // every pair is looked at once: its key is a number, and a client's policy numbers are put in a set once, not for each pair
  const out = [], done = new Set(), at = new Map(); for (const c of by.values()) { let i = at.get(c.id); if (i === undefined) at.set(c.id, i = at.size); c.at = i; } const N = at.size;
  const ownOf = c => c.own || (c.own = new Set(c.pol.map(p => p.policy).filter(Boolean)));
  for (const g of groups.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    let x = g[i], y = g[j]; if (x.at === y.at) continue; const key = x.at < y.at ? x.at * N + y.at : y.at * N + x.at; if (done.has(key)) continue; done.add(key); if (seen.size && seen.has([x.id, y.id].sort().join())) continue;
    const own = ownOf(x), number = y.pol.some(p => own.has(p.policy));
    const how = alike(x.n, y.n) || (number && x.n.first === y.n.first && x.n.suf === y.n.suf ? { how: 'a different last name', sure: false } : null); if (!how) continue;
    const bday = x.k.b && y.k.b ? x.k.b === y.k.b : null, tel = !!x.k.p && x.k.p === y.k.p;
    if (bday === false) continue;
    // two Medicare plans of one kind in force under two names are two people
    if (!number && ONE_AT_A_TIME.some(f => { const on = c => c.pol.filter(p => p.family === f && p.status === 'Yes' && p.lastResidual); return on(x).length && on(y).length; })) continue;
    if (!how.sure && !number && !bday && !tel) continue;
    if (x.last < y.last || (x.last === y.last && (x.pol.length < y.pol.length || (x.pol.length === y.pol.length && x.client < y.client)))) [x, y] = [y, x];   // x stays: the newest statement's spelling
    const lines = c => [...new Set(c.pol.map(p => [p.carrier, p.family].filter(Boolean).join(' ')))].slice(0, 3);
    out.push({ a: y.id, b: x.id, from: y.client, to: x.client, why: [how.how, number && 'the same policy number', bday && 'the same birthday', tel && 'the same phone number'].filter(Boolean), from_has: lines(y), to_has: lines(x), number, score: (number ? 8 : 0) + (bday ? 4 : 0) + (tel ? 2 : 0) + (how.sure ? 1 : 0), net: Math.abs(x.net) + Math.abs(y.net) });
  }
  return out.sort((p, q) => q.score - p.score || q.net - p.net || (p.from < q.from ? -1 : 1)).slice(0, MAX_ASK).map(({ score, net, ...r }) => r);
}

// ---- saying so ----
// What was typed on a goes to b, wherever it is kept: every 12-sign id is unique to a client, so it is changed wherever it stands.
function both(keep, add) {
  if (keep === undefined) return add; if (add === undefined) return keep;
  if (Array.isArray(keep) && Array.isArray(add)) { const has = new Set(keep.map(x => JSON.stringify(x))), l = [...add.filter(x => !has.has(JSON.stringify(x))), ...keep], d = x => (isObj(x) && typeof x.d === 'string' ? x.d : Array.isArray(x) && /^\d{4}-\d\d-\d\d/.test(x[0]) ? x[0] : null); return l.every(d) ? l.sort((p, q) => (d(p) < d(q) ? -1 : d(p) > d(q) ? 1 : 0)) : l; }
  if (isObj(keep) && isObj(add)) { const o = { ...keep }; for (const k of Object.keys(add)) o[k] = both(o[k], add[k]); return o; }
  return keep;
}
function move(v, a, b) {
  if (typeof v === 'string') return v.includes(a) ? v.split(a).join(b) : v;
  if (Array.isArray(v)) { const l = v.map(x => move(x, a, b)); return v.includes(a) ? l.filter((x, i) => typeof x !== 'string' || l.indexOf(x) === i) : l; }
  if (!isObj(v)) return v;
  const o = {}; for (const k of Object.keys(v)) if (!k.includes(a)) o[k] = move(v[k], a, b);
  for (const k of Object.keys(v)) if (k.includes(a)) { const t = k.split(a).join(b); o[t] = both(o[t], move(v[k], a, b)); }
  return o;
}
/**
 * One answer from the page: { a, b, do: 'same' | 'no' | 'ask' | 'apart' }. cfg is changed. 'ask' takes a "two people" back; 'apart'
 * (only a) gives a spelling its own page again; notes that moved stay where they are. Throws in plain words.
 */
function change(records, cfg, o) {
  const refuse = m => { const e = new Error(m); e.plain = true; throw e; };
  if (!isObj(o) || !['same', 'no', 'ask', 'apart'].includes(o.do) || !ID_RE.test(o.a) || (o.do !== 'apart' && (!ID_RE.test(o.b) || o.a === o.b))) refuse('Pick two clients.');
  const { names } = namesOf(records), old = list(cfg), pair = e => (e.a === o.a && e.b === o.b) || (e.a === o.b && e.b === o.a);
  if (!names.has(o.a) || (o.do !== 'apart' && !names.has(o.b))) refuse('That client isn’t on a statement any more. Refresh and try again.');
  let l;
  if (o.do === 'apart') l = old.filter(e => e.no || e.a !== o.a);
  else if (o.do === 'ask') l = old.filter(e => !(e.no && pair(e)));
  else {
    if (old.length >= MAX) refuse('That is as many as it can keep.');
    l = old.filter(e => !pair(e));
    if (o.do === 'no') l.push({ a: o.a, b: o.b, no: true });
    else {
      const to = targets({ same_people: l }), a = to.get(o.a) || o.a, b = to.get(o.b) || o.b; if (a === b) refuse('They are one person already.');
      l = l.filter(e => e.no || e.a !== a).concat({ a, b });
      for (const k of Object.keys(cfg)) if (k !== 'same_people') cfg[k] = move(cfg[k], a, b);
    }
  }
  if (l.length) cfg.same_people = l; else delete cfg.same_people;
  return { same_people: l.length };
}
module.exports = { apply, suggest, change, alike, partsOf, oneApart, targets, namesOf, move, MAX };
