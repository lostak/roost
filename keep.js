'use strict';
// ---- Who is most likely to leave ---------------------------------------------------------------
// Which clients to call first so they stay, learned from this book alone: how often its own policies ended, by line and
// by how long they had been held, and whether clients with one policy, with a carrier, or after a price increase left more
// often than the rest. The same file in Roost and HiStak.
//
// Every policy is followed month by month over the last three years: in force or ended that month. A rate is events over
// time, and a small group is pulled toward the one around it (as if PULL more endings had been seen at the wider rate), so
// three clients who left say a little and thirty say a lot. A client who moved to another plan with the agent stayed.
// The newest two and a half months are left out: a policy that stopped then can't be told from a late payment yet.
//   chance    that at least one of the client's policies ends within a year
//   lose      what that costs on average: each policy's residual a year times its chance of ending
// It is checked the honest way: the same sum with only what was known a year before, against who did leave since (`check`).
// What can't be seen here (health, a move, service) is most of why people leave, so this orders calls; it knows nobody.
// Pure functions, no I/O, no Node modules (the phone builds run this file in the browser).
const DAY = 864e5, MON = 30.4375 * DAY, LAG = 75, BACK = 36, PULL = 4, LEAST = 10, LEAST_YEARS = 50, AFTER = 183, TOP = 0.2, FIRST = 25;
const ONCE = new Set(['Annuity']);   // paid once: nothing shows that it is still held
const ms = d => Date.parse(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const band = m => (m < 12 ? 0 : m < 24 ? 1 : m < 36 ? 2 : 3);

/** The policies as spans: { c: client, k: carrier, f: line, s: start, e: end or 0, left: ended for good, old: age not known, up: [rises] }. */
function spans(pols, rises) {
  const out = [];
  for (const p of pols || []) { if (!p || !p.client || !p.on || ONCE.has(p.family)) continue; const s = ms(p.on), e = p.off ? ms(p.off) : 0; if (!(s > 0) || e && e < s) continue;
    out.push({ p, c: p.client, k: p.carrier || 'Other', f: p.family || 'Other', s, e, left: !!(p.left && e), old: !!p.before, up: (rises && own(rises, p.policy) ? rises[p.policy] : []).map(ms) }); }
  return out;
}
const heldAt = (x, t) => x.s <= t && (!x.e || x.e > t), age = (x, t) => (t - x.s) / MON + (x.old ? 12 : 0), raised = (x, t) => x.up.some(u => u <= t && t - u < AFTER * DAY);

/** The rates, from what was known at T. */
function learn(X, T) {
  const C = {}; for (const x of X) (C[x.c] ||= []).push(x);
  const steps = []; let ends = 0;
  for (const x of X) for (let i = BACK; i > 0; i--) { const t = T - i * MON, to = t + MON; if (!heldAt(x, t)) continue;
    const end = x.left && x.e <= to; if (end) ends++;
    steps.push({ f: x.f, b: band(age(x, t)), k: x.k, one: C[x.c].every(y => y === x || !heldAt(y, t)), up: raised(x, t), n: end ? 1 : 0, y: !x.left && x.e && x.e <= to ? (x.e - t) / MON / 12 : 1 / 12 }); }
  const years = steps.reduce((s, q) => s + q.y, 0), M = { ends, years, base: years ? ends / years : 0, line: {}, cell: {}, one: 1, more: 1, up: 1, carrier: {} }; if (!ends) return M;
  const sum = (key, want) => { const g = {}; for (const q of steps) { const k = key(q), r = (g[k] ||= { n: 0, w: 0 }); r.n += q.n; r.w += want(q); } return g; }, pull = r => (r.n + PULL) / (r.w + PULL);
  const L = sum(q => q.f, q => q.y * M.base); for (const k in L) M.line[k] = M.base * pull(L[k]);
  const B = sum(q => q.f + '|' + q.b, q => q.y * M.line[q.f]); for (const k in B) M.cell[k] = M.line[k.slice(0, -2)] * pull(B[k]);
  let w = q => q.y * M.cell[q.f + '|' + q.b]; const O = sum(q => q.one, w); if (O.true) M.one = pull(O.true); if (O.false) M.more = pull(O.false);
  const w1 = w; w = q => w1(q) * (q.one ? M.one : M.more); const K = sum(q => q.k, w); for (const k in K) M.carrier[k] = pull(K[k]);
  const w2 = w; const U = sum(q => q.up, q => w2(q) * M.carrier[q.k]); if (U.true) M.up = pull(U.true) / (U.false ? pull(U.false) : 1);
  return M;
}
const rate = (M, x, t, one) => (own(M.cell, x.f + '|' + band(age(x, t))) ? M.cell[x.f + '|' + band(age(x, t))] : own(M.line, x.f) ? M.line[x.f] : M.base) * (one ? M.one : M.more) * (own(M.carrier, x.k) ? M.carrier[x.k] : 1) * (raised(x, t) ? M.up : 1);
/** The endings to expect of one policy over the year after t. */
function ahead(M, x, t, one) { let s = 0; for (let i = 0; i < 12; i++) s += rate(M, x, t + i * MON, one) / 12; return s; }

/** Everyone in force at t, with the chance that a policy of theirs ends within a year. */
function at(M, X, t) {
  const C = {}; for (const x of X) if (heldAt(x, t)) (C[x.c] ||= []).push(x);
  return Object.entries(C).map(([c, l]) => { const h = l.map(x => ahead(M, x, t, l.length === 1)); return { client: c, l, h, chance: 1 - Math.exp(-h.reduce((a, b) => a + b, 0)) }; }).sort((a, b) => b.chance - a.chance || (a.client < b.client ? -1 : 1));
}

/** The same sum a year ago, against who left since: of the fifth it puts first, and of the others, how many lost a policy. */
function check(X, T) {
  const t = T - 12 * MON, known = X.filter(x => x.s <= t).map(x => (x.e > t ? { ...x, e: 0, left: false } : x)).map(x => ({ ...x, up: x.up.filter(u => u <= t) })), M = learn(known, t); if (M.ends < LEAST || M.years < LEAST_YEARS) return null;
  const real = {}; for (const x of X) if (x.left && x.e > t && x.e <= T && x.s <= t) real[x.c] = 1;
  const l = at(M, known, t), n = Math.round(l.length * TOP); if (n < 10) return null; const left = a => a.filter(x => own(real, x.client)).length;
  return { first: { n, left: left(l.slice(0, n)) }, rest: { n: l.length - n, left: left(l.slice(n)) } };
}

/**
 * pols: { client, policy, carrier, family, product, on, off?, left?, before?, passed?, year: residual a year } for every policy, moved
 * ones with `off` and no `left`. opts.asOf: the newest statement; opts.rises: policy -> the days its price went up.
 */
function build(pols, opts) {
  opts = opts || {}; const asOf = opts.asOf || '', out = { as_of: asOf || null, ready: false, ends: 0, years: 0, base: null, check: null, people: [], first: [], by: {} }; if (!asOf) return out;
  const X = spans(pols, opts.rises), now = ms(asOf), T = now - LAG * DAY, M = learn(X, T); out.ends = M.ends; out.years = Math.round(M.years * 10) / 10;
  if (M.ends < LEAST || M.years < LEAST_YEARS) return out;
  out.ready = true; out.check = check(X, T);
  // a plan too new to pay a residual yet counts as much as others of its line usually pay
  const pay = {}; for (const x of X) if (heldAt(x, now) && x.p.year > 0) (pay[x.f] ||= []).push(x.p.year); const usual = f => { const a = (pay[f] || []).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0; };
  const L = at(M, X, now).filter(c => c.chance > 0); out.base = L.length ? round2(L.reduce((s, c) => s + c.chance, 0) / L.length) : null;
  for (const c of L) {
    if (c.l.some(x => x.p.passed)) continue;   // passed away: nobody to keep
    const y = c.l.map(x => x.p.year > 0 ? x.p.year : usual(x.f)), lose = c.h.reduce((s, h, i) => s + y[i] * (1 - Math.exp(-h)), 0), i = c.h.indexOf(Math.max(...c.h)), x = c.l[i], why = [], b = band(age(x, now)), cell = x.f + '|' + b;
    const up = x.up.filter(u => u <= now && now - u < AFTER * DAY).pop(); if (up) why.push({ k: 'price', d: iso(up) });
    if (b === 0 && own(M.cell, cell) && M.cell[cell] > M.line[x.f] * 1.1) why.push({ k: 'new' });
    if (c.l.length === 1 && M.one > M.more * 1.1) why.push({ k: 'one' });
    if (own(M.carrier, x.k) && M.carrier[x.k] > 1.15) why.push({ k: 'carrier', v: x.k });
    if (own(M.line, x.f) && M.line[x.f] > M.base * 1.15) why.push({ k: 'line', v: x.f });
    out.people.push({ client: c.client, chance: round2(c.chance), lose: round2(lose), year: round2(y.reduce((a, v) => a + v, 0)), n: c.l.length, carrier: x.k, family: x.f, product: x.p.product || '', why });
  }
  // called first: more likely to leave than most, and the most to lose
  const mid = L.length ? out.people.map(p => p.chance).sort((a, b) => a - b)[out.people.length >> 1] : 0;
  out.first = out.people.filter(p => p.chance >= mid && p.lose > 0).sort((a, b) => b.lose - a.lose || b.chance - a.chance || (a.client < b.client ? -1 : 1)).slice(0, FIRST);
  out.first.forEach((p, i) => { out.by[p.client] = i + 1; });   // the place on the list
  delete out.people; out.in_force = L.length; return out;
}

module.exports = { build, learn, at, check, spans, LEAST, FIRST };
