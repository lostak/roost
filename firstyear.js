'use strict';
// ---- When a Medicare Advantage or Part D plan starts to pay residual -------------------------------------------------
// Medicare pays by the calendar year: the first commission covers the plan's first year, whenever in it the plan started, and
// renewals begin the January after (42 CFR 422.2274 and 423.2274). A plan sold in spring 2026 renews in January 2027. One sold
// in the fall enrollment (first paid from October 15 on) starts on January 1, 2027, so it renews in January 2028. Until Jan 1
// 2027 both counted from the year of the sale: every fall sale would have read as a client who left from March on, and as
// residual the carrier forgot.
// Some books show it otherwise (a fall sale that pays from the very next January, or from its second month). Then the
// statements are right: with three or more such policies, and more of them than of the others, that is how the line is read,
// by carrier first and for the whole line after that.
//
// firstYear(records, family) -> { due(carrier, product, paid), family(product) is the line; due is the first of the January
//   the residual is due, null for a line that isn't Medicare Advantage or Part D; early(carrier, line); ma(product) }
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const FLAT = new Set(['Medicare Advantage', 'Part D (PDP)']);
const FALL = '10-15';         // paid from here on: for a plan that starts on January 1
const ENOUGH = 3;             // this many fall sales that paid sooner, before the book is believed over the rule
const SEEN_BY = '02-15';      // a fall sale with no residual by here in its first year: it waits for the year after

const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The year a plan belongs to, from the day its first commission was paid. */
const planYear = d => Number(d.slice(0, 4)) + (d.slice(5) >= FALL ? 1 : 0);

function firstYear(records, family) {
  const P = new Map(), newest = new Map();
  for (const r of records || []) {
    if (!r || r.pending || !r.date) continue;
    for (const it of r.items || []) {
      const src = it.src || r.sheet || ''; if (!(newest.get(src) >= r.date)) newest.set(src, r.date);
      if (!it.policy || it.product === 'MISC') continue;
      let p = P.get(it.policy);
      if (it.section === 'advances' && it.payable > 0) { if (!p) P.set(it.policy, p = {}); if (!p.adv || r.date < p.adv) p.adv = r.date; }
      else if (it.section === 'commission' && it.payable > 0) { if (!p) P.set(it.policy, p = {}); if (!p.res || r.date < p.res) p.res = r.date; }
      else if (it.section === 'chargebacks' && it.payable < 0) { if (!p) P.set(it.policy, p = {}); p.gone = true; }
      else continue;
      p.src = src; p.carrier = norm(it.carrier) || p.carrier || ''; p.product = it.product || p.product || '';
    }
  }
  const G = new Map(), group = k => G.get(k) || G.set(k, { soon: 0, later: 0 }).get(k);
  for (const p of P.values()) {
    if (!p.adv || p.adv.slice(5) < FALL) continue;
    const line = family(p.product); if (!FLAT.has(line)) continue;
    const y = planYear(p.adv), soon = p.res && p.res >= p.adv && p.res < `${y + 1}-01-01`;
    if (!soon && (p.gone || !(newest.get(p.src) >= `${y}-${SEEN_BY}`))) continue;   // too early to say, or it never got there
    for (const k of [p.carrier + '|' + line, '|' + line]) group(k)[soon ? 'soon' : 'later']++;
  }
  const early = (carrier, line) => {
    for (const k of [norm(carrier) + '|' + line, '|' + line]) { const g = G.get(k); if (g && g.soon + g.later >= ENOUGH) return g.soon >= ENOUGH && g.soon > g.later; }
    return false;
  };
  const due = (carrier, product, paid) => {
    const line = family(product); if (!paid || !FLAT.has(line)) return null;
    return `${early(carrier, line) ? Number(paid.slice(0, 4)) + 1 : planYear(paid) + 1}-01-01`;
  };
  return { due, early, ma: product => family(product) === 'Medicare Advantage' };
}

module.exports = { firstYear, planYear, FLAT };
