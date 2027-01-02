'use strict';
// ---- Paid twice ---------------------------------------------------------------------------------------------------------
// Carriers now and then pay the same up-front commission again a few weeks later, and take it back once they notice, often
// months on, from a check the agent was counting on. So: one policy, the same up-front amount on two statements within ten
// weeks, and nothing taken back since. It is said as a question, never as a fact, because a few things look alike and are left out:
//   - a commission paid in parts (three or more payments, or a carrier that pays most of a line's policies in two like parts)
//   - one that was taken back in between and paid again
//   - a plan enrolled anew (a year apart, not weeks)
// Nothing else counts on it: the money is in every figure, as it is on the statement.
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5, APART = 75, LAST = 365;   // days between the two; how long after the second it is still worth asking
const LEAST = 25;                            // under $25 nobody writes to a carrier
const ms = d => Date.parse(d + 'T00:00:00Z'), cents = n => Math.round((Number(n) || 0) * 100);
const DATE_RE = /^\d{4}-\d\d-\d\d$/;

/**
 * records: the statements that count. opts.asOf: the newest statement; opts.family(product) -> the line of business.
 * -> { items: [{ client, policy, carrier, product, family, first, second, days, amount }], total }, newest first.
 */
function build(records, opts) {
  const asOf = opts && opts.asOf, family = (opts && opts.family) || (() => ''), out = { items: [], total: 0 }, P = new Map();
  if (!DATE_RE.test(asOf || '')) return out;
  for (const r of records || []) {
    if (!r || r.pending || !DATE_RE.test(r.date || '') || r.date > asOf) continue;
    for (const it of r.items || []) {
      const pay = cents(it.payable); if (!it.policy || it.product === 'MISC' || !pay) continue;
      const adv = it.section === 'advances' && pay > 0, back = it.section === 'chargebacks' && pay < 0; if (!adv && !back) continue;
      const p = P.get(it.policy) || { policy: it.policy, client: '', carrier: '', product: '', paid: {}, back: [] }; P.set(it.policy, p);
      if (back) { p.back.push({ date: r.date, amt: -pay }); continue; }
      for (const k of ['client', 'carrier', 'product']) if (it[k]) p[k] = it[k];
      p.paid[r.date] = (p.paid[r.date] || 0) + pay;
    }
  }
  const lines = new Map();   // carrier and line: how many of its policies were paid at all, and how many in two like payments
  const found = [];
  for (const p of P.values()) {
    const days = Object.keys(p.paid).sort(); if (!days.length) continue;
    p.family = family(p.product); const k = p.carrier + '|' + p.family, L = lines.get(k) || { n: 0, two: 0 }; lines.set(k, L); L.n++;
    if (days.length < 2) continue;
    const i = days.findIndex((d, j) => j && p.paid[d] === p.paid[days[j - 1]] && (ms(d) - ms(days[j - 1])) / DAY <= APART); if (i < 0) continue;
    L.two++;
    const first = days[i - 1], second = days[i], amount = p.paid[second];
    if (days.filter(d => p.paid[d] === amount).length > 2 || amount < LEAST * 100 || (ms(asOf) - ms(second)) / DAY > LAST) continue;
    if (p.back.some(b => b.date >= first && b.amt >= amount / 2)) continue;   // taken back already, or put right in between
    found.push({ k, client: p.client, policy: p.policy, carrier: p.carrier, product: p.product, family: p.family, first, second, days: Math.round((ms(second) - ms(first)) / DAY), amount: amount / 100 });
  }
  for (const { k, ...x } of found) { const L = lines.get(k); if (L.two > 1 && L.two / L.n > 0.25) continue; out.items.push(x); }   // it pays that line in parts
  out.items.sort((a, b) => (a.second < b.second ? 1 : a.second > b.second ? -1 : b.amount - a.amount));
  out.total = Math.round(out.items.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  return out;
}

const api = { build, APART, LAST, LEAST };
if (typeof module !== 'undefined') module.exports = api;
