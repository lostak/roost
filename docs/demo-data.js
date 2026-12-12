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
// A few things for the Carrier check to find in the last weeks of the book:
//  - Mutual of Omaha's residual stops coming for the last five weeks (a late carrier payment);
//  - an Aetna Med Supp policy's commission rate drops on the same premium, and another just pays short;
//  - an Aetna Med Supp policy written about three months ago never starts paying residual.
{
  const last = recs.length - 1, aetna = b => b.p[0] === 'Aetna' && !b.lapsed;
  for (let w = last - 4; w <= last; w++) recs[w].items = recs[w].items.filter(i => !(i.section === 'commission' && i.carrier === 'Mutual of Omaha'));
  const paysIn = (b, w) => recs[w].items.find(i => i.section === 'commission' && i.policy === b.id);
  // (well clear of the policy anniversary, where a lower renewal rate is normal)
  const current = book.filter(b => aetna(b) && b.since < last - 40 && (last - b.since) % 52 >= 8 && (paysIn(b, last) || paysIn(b, last - 1)));
  const [cut, short] = current;
  for (const r of recs) for (const i of r.items) if (i.policy === cut.id && i.section === 'commission') { i.comm_pct = 20; i.premium = 2400; }
  const lastPay = b => { for (let w = last; w >= 0; w--) { const i = paysIn(b, w); if (i) return i; } };
  Object.assign(lastPay(cut), { comm_pct: 14 }).payable = Math.round(lastPay(cut).payable * 0.7 * 100) / 100;
  lastPay(short).payable = Math.round(lastPay(short).payable * 0.45 * 100) / 100;
  const fresh = book.find(b => aetna(b) && b.since >= last - 15 && b.since <= last - 12);
  for (const r of recs) r.items = r.items.filter(i => !(i.policy === fresh.id && i.section === 'commission'))
    .map(i => (i.policy === fresh.id ? { ...i, client: 'SAMPLE, ZOE' } : i));   // a name of its own
  for (const r of recs) {
    const sum = s => r.items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
    r.residual_total = sum('commission'); r.pay_period_net = r.advances_total + r.residual_total + r.chargebacks_total;
  }
}
// For Pay rates: Medicare Advantage and Part D pay a flat amount per new member, set each plan year (sales
// from Oct 15 count toward the next one). The 2026 plan year pays 4% more, except Wellcare, which cut its Part D
// commission in half. In the last weeks one Mutual of Omaha Med Supp and one UnitedHealthcare AEP enrollment
// came in at about half the carrier's usual rate.
{
  const last = recs.length - 1, base = Object.fromEntries(PRODUCTS.map(p => [p[0], p[2]]));
  for (const r of recs) for (const i of r.items) if (i.section === 'advances' && /ADVANTAGE|PDP/.test(i.product)) {
    const planYear = Number(r.date.slice(0, 4)) + (r.date.slice(5) >= '10-15' ? 1 : 0);
    i.payable = Math.round(base[i.carrier] * (planYear < 2026 ? 1 : i.carrier === 'Wellcare' ? 0.5 : 1.04));
  }
  const half = (carrier, from) => { for (let w = last - 1; w >= from; w--) { const i = recs[w].items.find(x => x.section === 'advances' && x.carrier === carrier);
    if (i) { i.payable = Math.round(i.payable * 0.5); return; } } };
  half('Mutual of Omaha', last - 8); half('UnitedHealthcare', last - 5);
  for (const r of recs) {
    const sum = s => r.items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
    r.advances_total = sum('advances'); r.pay_period_net = r.advances_total + r.residual_total + r.chargebacks_total;
  }
}
const summary = () => buildSummary(recs, { convention_level: 'Gold' });
module.exports = { recs, summary };
if (require.main === module) process.stdout.write(JSON.stringify(summary()));
