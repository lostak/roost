'use strict';
// A big synthetic book for the speed checks (test/perf.test.js, test/perf-ui.test.js): about 2,000 clients and
// five years of weekly statements, several times the demo book, as parsed statement records. Every name, policy
// and number here is made up. The same file in Roost and HiStak.
// Usage: const { bigBook } = require('./fixtures/big-book.js'); const recs = bigBook();   (or { clients, weeks })
const FIRST = ['ALICE', 'BOB', 'CAROL', 'DAVID', 'EVA', 'FRANK', 'GRACE', 'HENRY', 'IRIS', 'JACK', 'KATE', 'LEO', 'MAYA', 'NOAH', 'OLIVE', 'PAUL',
  'QUINN', 'ROSE', 'SAM', 'TESS', 'URI', 'VERA', 'WADE', 'XENA', 'YARA', 'ZANE', 'ADA', 'BEN', 'CORA', 'DEAN', 'ELLA', 'FINN'];
const LAST_A = ['SAMP', 'EXAM', 'DEM', 'TEST', 'PLACE', 'FICT', 'MOCK', 'SPECI', 'DUMM', 'PROTO'];
const LAST_B = ['LE', 'PLER', 'ONTON', 'WICK', 'FIELD', 'DALE', 'STEAD', 'LEY'];
const PRODUCTS = [
  ['Humana', 'HUMANA MEDADVANTAGE PPO', 320, 0, 'ma'], ['UnitedHealthcare', 'AARP MEDICARE ADVANTAGE', 340, 0, 'ma'],
  ['Aetna', 'AETNA MEDICARE SUPP PLAN G', 260, 2400, 'ms'], ['Mutual of Omaha', 'MUTUAL MED SUPP PLAN N', 210, 1900, 'ms'],
  ['Athene', 'ATHENE PERF ELITE 10', 2600, 50000, 'ann'], ['Wellcare', 'WELLCARE PDP VALUE', 70, 0, 'pdp'],
  ['Humana', 'HUMANA DENTAL VISION PLUS', 60, 0, 'dv'], ['Aetna', 'AETNA HOSPITAL INDEMNITY', 180, 0, 'hosp'],
  ['Aetna', 'AETNA FINAL EXPENSE WHOLE LIFE', 640, 0, 'fe'], ['Cigna', 'CIGNA MEDICARE ADVANTAGE HMO', 330, 0, 'ma'],
];
const agents = [{ name: 'DEMO AGENT', level: 100 }];
const round2 = n => Math.round(n * 100) / 100;

function bigBook(opts) {
  opts = opts || {};
  const CLIENTS = opts.clients || 2000, WEEKS = opts.weeks || 260;
  let seed = opts.seed || 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const names = [];
  for (const f of FIRST) for (const a of LAST_A) for (const b of LAST_B) names.push(`${a}${b}, ${f}`);
  // a fixed shuffle, so clients arrive in no particular order
  for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
  const start = Date.parse('2021-12-01T12:00:00Z');
  const recs = [], book = [];
  let nextClient = 0, pol = 100000;
  const item = (section, b, payable) => ({ section, policy: b.id, client: b.client, product: b.p[1], carrier: b.p[0],
    premium: b.p[3], comm_pct: 0, payable, agents });
  for (let w = 0; w < WEEKS; w++) {
    const d = new Date(start + w * 7 * 864e5), date = d.toISOString().slice(0, 10), m = d.getUTCMonth();
    const items = [];
    // new clients arrive through the five years, more in AEP / OEP, until the book holds CLIENTS of them
    const want = Math.round(CLIENTS * (w + 1) / WEEKS), busy = (m >= 9 || m === 0) ? 1.6 : 0.7;
    const sales = Math.max(0, Math.min(names.length - nextClient, Math.round((want - nextClient) * busy + rnd() * 2)));
    for (let i = 0; i < sales; i++) {
      const client = names[nextClient++];
      const lines = rnd() < 0.3 ? 2 : 1;
      for (let k = 0; k < lines; k++) {
        const p = pick(PRODUCTS), b = { id: 'B' + (pol++), client, p, amt: Math.round(p[2] * (0.85 + rnd() * 0.3)), since: w, lapsed: false };
        items.push(item('advances', b, b.amt)); book.push(b);
      }
    }
    // residual: every four weeks per policy (annuities pay none), a few carriers on the second statement of the month
    for (const b of book) if (!b.lapsed && b.p[4] !== 'ann' && w > b.since + 4 && (w - b.since) % 4 === 0)
      items.push(item('commission', b, round2(b.amt / 12)));
    // now and then a client drops a plan (the residual stops); now and then a chargeback
    if (w > 20) for (let k = 0; k < 3; k++) if (rnd() < 0.5) { const b = book[Math.floor(rnd() * book.length)]; if (b && w > b.since + 8) b.lapsed = true; }
    if (w > 10 && rnd() < 0.6) { const b = book[Math.floor(rnd() * book.length)]; items.push(item('chargebacks', b, -Math.round(b.amt * 0.5))); }
    const sum = s => round2(items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0));
    const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
    recs.push({ file: date + '.pdf', holder: 'Demo Agent', date, year: +date.slice(0, 4), pending: false, paid: true,
      no_pay_reason: null, pay_period_net: round2(adv + res + cb), advances_total: adv, residual_total: res, chargebacks_total: cb,
      pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items });
  }
  return recs;
}

module.exports = { bigBook };
