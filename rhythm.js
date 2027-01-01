'use strict';
// ---- How often a policy pays ---------------------------------------------------------------------------------------
// Most carriers pay residual every month, some every quarter, twice a year or once a year. A policy counted as gone after two
// months without a payment, so until Jan 1 2027 every policy of a carrier that pays by the quarter read as a client who left
// for a month out of three: on the call list, out of the book's value, and out of persistency. Here each policy's own payments
// say how often it pays; one with too few of them goes by the others like it (the same plan, then the same carrier).
//
// rhythm(records) -> { every(policy, carrier, product), wait(policy, carrier, product), known(policy), pays(policy) }
//   every   days between payments when that is clearly more than a month (91, 182, 365 or what it measures), else 0
//   wait    how long after a payment it is still on time: 62 days for a monthly one, a payment and a half for a slower one
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const MONTHLY_WAIT = 62;      // a monthly payer: nothing for two months
const SLOW = 45;              // more than this between payments: not a monthly payer
const ONE_PAYMENT = 20;       // lines this close together are one payment (a carrier that pays twice a month, a correction)
const LATE_MOST = 60;         // a slow payer is given half its rhythm again, and no more than this
const ALONE = 3;              // this many policies of a carrier, each paid once, all at one time and not since: it pays once a year

const ms = d => Date.parse(d + 'T00:00:00Z');
const normPol = s => String(s || '').toUpperCase().replace(/\s+/g, '');
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };   // the lower of two: in doubt, the shorter
const snap = g => g >= 80 && g <= 100 ? 91 : g >= 165 && g <= 200 ? 182 : g >= 340 && g <= 390 ? 365 : Math.round(g);
const usual = g => [91, 182, 365].includes(snap(g));

function rhythm(records) {
  const P = new Map(), own = new Set(), newest = new Map(), see = (src, d) => { if (!(newest.get(src) >= d)) newest.set(src, d); };   // each source's newest day: the agency's own statements (''), a company's lists
  for (const r of records || []) {
    if (!r || r.pending || !r.date) continue;
    if (!r.sheet) { see('', r.date); own.add(r.date); }
    for (const it of r.items || []) {
      const src = it.src || r.sheet || ''; if (src) see(src, r.date);
      if (it.section !== 'commission' || !it.policy || !(it.payable > 0)) continue;
      const k = normPol(it.policy); let p = P.get(k); if (!p) P.set(k, p = { on: new Map() });
      p.carrier = norm(it.carrier) || p.carrier || ''; p.plan = norm(it.product) || p.plan || ''; p.src = src; p.on.set(r.date, (p.on.get(r.date) || 0) + it.payable);
    }
  }
  // Two payments far apart say nothing when no statement came between them: the policy was paid on every statement there is.
  const days = [...own].sort().map(ms), seen = (a, b) => days.some(t => t > a + ONE_PAYMENT * DAY && t < b - ONE_PAYMENT * DAY);
  const groups = new Map(), group = k => groups.get(k) || groups.set(k, { gaps: [], sure: false, once: [] }).get(k);
  for (const p of P.values()) {
    p.pays = [];
    for (const d of [...p.on.keys()].sort()) { const last = p.pays[p.pays.length - 1]; if (last && (ms(d) - ms(last.d)) / DAY <= ONE_PAYMENT) last.v += p.on.get(d); else p.pays.push({ d, v: p.on.get(d) }); }
    p.on = null;
    const at = p.pays.map(x => ms(x.d)), g = at.slice(1).map((t, i) => p.src || (t - at[i]) / DAY <= SLOW || seen(at[i], t) ? (t - at[i]) / DAY : null).filter(x => x != null).slice(-3);
    p.gap = g.length ? median(g) : at.length > 1 ? 0 : null; p.n = p.pays.length;
    for (const k of [p.carrier + '|' + p.plan, p.carrier + '|']) { const G = group(k); if (p.gap == null) { if ((ms(newest.get(p.src)) - ms(p.pays[0].d)) / DAY > MONTHLY_WAIT) G.once.push(p.pays[0].d); else G.fresh = true; } else { G.gaps.push(p.gap); if (p.n > 2) G.sure = true; } }
  }
  for (const G of groups.values()) {
    if (G.gaps.length && (G.sure || G.gaps.length > 1 || (G.once.length >= ALONE && usual(G.gaps[0])))) { const g = median(G.gaps); G.every = g > SLOW ? snap(g) : 0; }
    else if (!G.gaps.length && !G.fresh && G.once.length >= ALONE) { const s = G.once.sort(); if ((ms(s[s.length - 1]) - ms(s[0])) / DAY <= SLOW) { G.every = 365; G.guess = true; } }
  }
  const memo = new Map(), guessed = new Set();
  const every = (policy, carrier, product) => {
    const k = normPol(policy), m = memo.get(k); if (m != null) return m;
    const p = P.get(k), c = p ? p.carrier : norm(carrier), plan = p ? p.plan : norm(product); let e = null;
    if (p && p.n > 2) e = p.gap > SLOW ? snap(p.gap) : 0;
    for (const g of [c + '|' + plan, c + '|']) if (e == null && groups.has(g) && groups.get(g).every != null) { e = groups.get(g).every; if (groups.get(g).guess) guessed.add(k); }
    if (e == null) e = p && p.gap > SLOW && usual(p.gap) ? snap(p.gap) : 0;
    memo.set(k, e); return e;
  };
  const wait = (policy, carrier, product) => { const e = every(policy, carrier, product); return e ? Math.round(e + Math.min(LATE_MOST, e / 2)) : MONTHLY_WAIT; };
  // measured from payments, not guessed from one: a whole carrier that paid once and is a month behind may simply be late
  const known = policy => { const e = every(policy); return guessed.has(normPol(policy)) ? 0 : e; };
  // its payments, oldest first: [{ d, v }], lines days apart put together
  return { every, known, wait, pays: policy => (P.get(normPol(policy)) || { pays: [] }).pays };
}
// The day a payment that didn't come was due: what a slow payer's loss is dated by (its last payment can be a year old).
const dueAfter = (d, every) => every ? new Date(ms(d) + every * DAY).toISOString().slice(0, 10) : d;
const EVERY_WORDS = e => !e ? 'every month' : e <= 120 ? 'every three months' : e <= 240 ? 'twice a year' : 'once a year';

module.exports = { rhythm, dueAfter, EVERY_WORDS, MONTHLY_WAIT };
