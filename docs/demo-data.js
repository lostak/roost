'use strict';
// Synthetic demo book for README screenshots. Every name, policy and number here is made up.
// Usage: node docs/demo-data.js > /tmp/demo.json   (or require() it)
const { buildSummary } = require('../aggregate.js');

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let seed2 = 5;    // separate stream for lapses, so the rest of the book stays as it was
const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const FIRST = ['ALICE', 'BOB', 'CAROL', 'DAVID', 'EVA', 'FRANK', 'GRACE', 'HENRY', 'IRIS', 'JACK', 'KATE', 'LEO', 'MAYA', 'NOAH', 'OLIVE', 'PAUL'];
const LAST = ['SAMPLE', 'EXAMPLE', 'DEMO', 'TESTER', 'PLACEHOLDER', 'FICTION', 'MOCK', 'SPECIMEN'];
const PRODUCTS = [
  ['Humana', 'HUMANA MEDADVANTAGE PPO', 320, 0], ['UnitedHealthcare', 'AARP MEDICARE ADVANTAGE', 340, 0],
  ['Aetna', 'AETNA MEDICARE SUPP PLAN G', 260, 2400], ['Mutual of Omaha', 'MUTUAL MED SUPP PLAN N', 210, 1900],
  ['Athene', 'ATHENE PERF ELITE 10', 2600, 50000], ['Wellcare', 'WELLCARE PDP VALUE', 70, 0],
];
const item = (section, policy, client, [carrier, product], payable, premium) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable,
     agents: [{ name: 'DEMO AGENT', level: 100 }] });

const book = [], recs = [];
let pol = 1000;
const start = new Date('2024-10-02T12:00:00Z');
for (let w = 0; w < 112; w++) {
  const d = new Date(+start + w * 7 * 864e5), date = d.toISOString().slice(0, 10), m = d.getUTCMonth();
  const items = [];
  const busy = (m === 9 || m === 10 || m === 11) ? 4 : m === 0 ? 3 : 1.4;   // AEP / OEP bumps
  const sales = Math.floor(busy * (0.6 + rnd() * 0.9) + (w / 60));
  for (let i = 0; i < sales; i++) {
    const p = pick(PRODUCTS), c = `${pick(LAST)}, ${pick(FIRST)}`, id = 'D' + (pol++);
    const amt = Math.round(p[2] * (0.85 + rnd() * 0.3));
    items.push(item('advances', id, c, p, amt, p[3])); book.push({ id, c, p, amt, since: w });
  }
  for (const b of book) if (!b.lapsed && w > b.since + 4 && (w - b.since) % 4 === 0 && b.p[0] !== 'Athene')
    items.push(item('commission', b.id, b.c, b.p, Math.round(b.amt / 12 * 100) / 100));
  // now and then a client drops their plan: the residual just stops, with no chargeback
  if (w > 20 && rnd2() < 0.22) { const live = book.filter(b => !b.lapsed && b.p[0] !== 'Athene' && w > b.since + 8);
    if (live.length) live[Math.floor(rnd2() * live.length)].lapsed = true; }
  if (w > 10 && rnd() < 0.18) { const b = pick(book); items.push(item('chargebacks', b.id, b.c, b.p, -Math.round(b.amt * 0.5))); }
  const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  recs.push({ file: date + '.pdf', holder: 'Demo Agent', date, year: +date.slice(0, 4), pending: false, paid: true,
    no_pay_reason: null, pay_period_net: adv + res + cb, advances_total: adv, residual_total: res, chargebacks_total: cb,
    pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items });
}
const summary = () => buildSummary(recs, { convention_level: 'Gold' });
module.exports = { recs, summary };
if (require.main === module) process.stdout.write(JSON.stringify(summary()));
