// Whose premium went up, read from the agent's own statements (the same file in Roost and HiStak). A rate increase is why most
// Medicare Supplement clients shop around; the one who calls first keeps them. Some statements show the premium on every renewal;
// where they don't, a renewal paid as a percent of it rises with it. Pure: no files, no dates of its own, no names kept.
'use strict';

const DAY = 864e5, ms = d => Date.parse(d + 'T00:00:00Z'), round2 = v => Math.round(v * 100) / 100, round1 = v => Math.round(v * 10) / 10;
const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Lines whose price goes up while the plan stays the same. Medicare Advantage and Part D are paid in flat dollars, an annuity has
// no premium to raise, and life insurance is sold at one price for good.
const LINES = new Set(['Med Supp', 'Hospital / Supplemental', 'Dental / Vision']);
const YEAR = 365, FRESH = 92, LEFT = 183, SAME = 0.012, LEAST = 0.02, MOST = { premium: 1.5, pay: 0.65 };   // under 2% is rounding; carriers have filed up to 40% a year, more with the client's age; a pay near double is two payments
const near = (a, b) => Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * SAME);

// Every price a policy has had: [{ v, n, from, to }], without one odd payment between two alike.
function levels(list) {
  const runs = [];
  for (const s of list) { const r = runs[runs.length - 1]; if (r && near(s.v, r.v)) { r.n++; r.to = s.date; } else runs.push({ v: s.v, n: 1, from: s.date, to: s.date }); }
  for (let i = 1; i < runs.length - 1;) {
    const a = runs[i - 1], b = runs[i + 1];
    if (runs[i].n === 1 && near(a.v, b.v)) { a.n += b.n; a.to = b.to; runs.splice(i, 2); } else i++;
  }
  return runs;
}

// The prices of one policy, and what they were read from: the premium itself when the statement shows it on all but a few
// renewals, else what was paid. null when there is nothing to go by.
function priced(pays) {
  const shown = pays.filter(s => s.prem > 0), last = pays[pays.length - 1];
  if (shown.length >= 2 && last.prem > 0 && shown.length >= pays.length * 0.6) return { basis: 'premium', runs: levels(shown.map(s => ({ v: s.prem, date: s.date }))) };
  const pct = pays.filter(s => s.pct > 0).map(s => s.pct); if (pct.length && !pct.every(v => near(v, pct[0]))) return null;   // the rate changed, so the pay says nothing of the premium
  return { basis: 'pay', runs: levels(pays.map(s => ({ v: s.amt, date: s.date }))) };
}

// The last increase in these prices, begun within so many days of `to`, that was not taken back: { a: before, b: after, p } or null.
function rise(P, every, to, within) {
  const R = P.runs, enough = r => P.basis === 'premium' || r.n >= 2 || every > 120;
  for (let i = R.length - 1; i > 0; i--) { const a = R[i - 1], b = R[i], p = b.v / a.v - 1; if ((ms(to) - ms(b.from)) / DAY > within) return null; if (p >= LEAST && p <= MOST[P.basis] && enough(a) && enough(b) && R.slice(i + 1).every(x => x.v >= b.v * (1 - SAME))) return { a, b, p }; }
  return null;
}
/** Every increase there ever was, for the policies that have one: { policy: [the days it began] }. */
function rises(samples, cad) {
  const by = {}, out = {}; for (const s of samples || []) if (s && s.kind === 'renewal' && s.amt > 0 && LINES.has(s.family)) (by[s.policy] ||= []).push(s);
  for (const [k, pays] of Object.entries(by)) { if (pays.length < 2) continue; pays.sort((a, b) => (a.date < b.date ? -1 : 1)); const P = priced(pays); if (!P) continue; const every = (cad || {})[k] || 30, days = [];
    for (let n = P.runs.length; n > 1; n--) { const x = rise({ basis: P.basis, runs: P.runs.slice(0, n) }, every, P.runs[n - 1].from, 1); if (x) days.push(x.b.from); } if (days.length) out[k] = days.reverse(); }
  return out;
}
/** Of the policies that stopped (a Set), the ones whose price went up within half a year of their last payment: { policy: { d, p } }. */
function before(samples, gone, cad) {
  const by = {}, out = {}; for (const s of samples || []) if (s && s.kind === 'renewal' && s.amt > 0 && LINES.has(s.family) && gone.has(s.policy)) (by[s.policy] ||= []).push(s);
  for (const [k, pays] of Object.entries(by)) { pays.sort((a, b) => (a.date < b.date ? -1 : 1)); const P = pays.length > 1 && priced(pays), every = (cad || {})[k] || 30, x = P && rise(P, every, pays[pays.length - 1].date, Math.max(LEFT, every + 7)); if (x) out[k] = { d: x.b.from, p: round1(x.p * 100) }; }
  return out;
}

/**
 * samples: every payment as rates.js reads them. opts.asOf: the newest statement; opts.active: the policies in force (a Set);
 * opts.cad: policy -> the days between its payments.
 * Gives { as_of, items, lines, by, total }. items: the last increase of each policy within a year, newest first: { policy, client,
 * carrier, family, product, on, pct, basis, from, to, more (a year on the agent's pay, when it follows), all: { pct, since } }.
 * from and to are premiums, and only there when a statement shows them. lines: per carrier and line, how many clients it raised
 * and by how much as a rule.
 */
function build(samples, opts) {
  opts = opts || {}; const asOf = opts.asOf || '', active = opts.active || new Set(), cad = opts.cad || {}, by = {};
  const out = { as_of: asOf || null, fresh: FRESH, items: [], lines: [], by: {}, total: { seen: 0, up: 0, fresh: 0, pct: null } }; if (!asOf) return out;
  const ago = d => Math.round((ms(asOf) - ms(d)) / DAY);
  for (const s of samples || []) if (s && s.kind === 'renewal' && s.amt > 0 && s.date <= asOf && LINES.has(s.family) && active.has(s.policy)) (by[s.policy] ||= []).push(s);
  const L = {};
  for (const pays of Object.values(by)) {
    pays.sort((a, b) => (a.date < b.date ? -1 : 1)); const last = pays[pays.length - 1], every = cad[last.policy] || 30;
    if (ago(pays[0].date) < 300 || pays.length < 2) continue;   // not with the agent for a year yet: nothing could have gone up
    const P = priced(pays); if (!P) continue; const line = (L[last.carrier + '|' + last.family] ||= { carrier: last.carrier, family: last.family, seen: 0, up: 0, pcts: [] }); line.seen++;
    const R = P.runs, hit = rise(P, every, asOf, YEAR); if (!hit) continue;
    const pct = round1(hit.p * 100), first = R[0], all = round1((hit.b.v / first.v - 1) * 100), paid = d => pays.filter(s => d(s.date)).slice(-3).map(s => s.amt), was = paid(d => d < hit.b.from), now = paid(d => d >= hit.b.from), more = was.length && now.length ? round2((median(now) - median(was)) * 365 / Math.max(every, 7)) : 0;
    line.up++; line.pcts.push(pct);
    out.items.push({ policy: last.policy, client: last.client, carrier: last.carrier, family: last.family, product: last.product, on: hit.b.from, pct, basis: P.basis, ...(P.basis === 'premium' ? { from: round2(hit.a.v), to: round2(hit.b.v) } : {}), ...(more > 0 ? { more } : {}), ...(all > pct + 1 && R.indexOf(hit.a) > 0 ? { all: { pct: all, since: first.from } } : {}) });
  }
  out.items.sort((a, b) => (a.on === b.on ? b.pct - a.pct || (a.policy < b.policy ? -1 : 1) : a.on < b.on ? 1 : -1));
  out.lines = Object.values(L).map(l => ({ carrier: l.carrier, family: l.family, seen: l.seen, up: l.up, pct: l.pcts.length ? round1(median(l.pcts)) : null })).sort((a, b) => b.up - a.up || b.seen - a.seen || (a.carrier < b.carrier ? -1 : 1));
  out.total = { seen: out.lines.reduce((s, l) => s + l.seen, 0), up: out.items.length, fresh: out.items.filter(i => ago(i.on) <= FRESH).length, pct: out.items.length ? round1(median(out.items.map(i => i.pct))) : null };
  out.by = {}; for (const i of out.items) if (i.client && !out.by[i.client]) out.by[i.client] = { d: i.on, p: i.pct };   // each client's newest
  return out;
}

module.exports = { build, before, rises, levels, LINES, FRESH };
