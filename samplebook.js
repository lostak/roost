'use strict';
// A made-up agent's book: 112 weekly statements and a little of everything an agent keeps in the app (referrals, disputes,
// licenses, reviews, plans, calls...). Every name, policy and number in it is made up. It has two uses:
//  - "Look around with sample numbers", for an agent with no statements yet: sample() is the same summary /api/data
//    gives, with the statements moved by whole weeks so that the newest is from this week (test/sample.test.js);
//  - the tests and the README's pictures, which read recs and the DEMO_ states as they are.
// The same file in Roost and HiStak; the servers load it only when somebody asks for the sample.
const { buildSummary } = require('./aggregate.js');

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let seed2 = 5;    // separate stream for lapses, so the rest of the book stays as it was
const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const FIRST = ['ALICE', 'BOB', 'CAROL', 'DAVID', 'EVA', 'FRANK', 'GRACE', 'HENRY', 'IRIS', 'JACK', 'KATE', 'LEO', 'MAYA', 'NOAH', 'OLIVE', 'PAUL'];
const LAST = ['SAMPLE', 'EXAMPLE', 'DEMO', 'TESTER', 'PLACEHOLDER', 'FICTION', 'MOCK', 'SPECIMEN'];
const PRODUCTS = [
  ['Humana', 'HUMANA MEDADVANTAGE PPO', 320, 0], ['UnitedHealthcare', 'AARP MEDICARE ADVANTAGE', 340, 0],
  ['Aetna', 'AETNA MEDICARE SUPP PLAN G', 260, 200], ['Mutual of Omaha', 'MUTUAL MED SUPP PLAN N', 210, 160],
  ['Athene', 'ATHENE PERF ELITE 10', 2600, 50000], ['Wellcare', 'WELLCARE PDP VALUE', 70, 0],
];
// Who wrote it, as statements list it: nobody but you on most; one policy in nine by an agent in your downline (level 100),
// one in thirteen together with them (their half listed, the rest yours).
const writers = policy => { const k = Number(String(policy).replace(/\D/g, '')) || 1; return k % 9 === 0 ? [{ name: 'RILEY DEMO', level: 100 }] : k % 13 === 0 ? [{ name: 'RILEY DEMO', level: 50 }] : []; };
const item = (section, policy, client, [carrier, product], payable, premium) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable,
     agents: writers(policy) });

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
  for (const b of book) if (!b.lapsed && !b.gone && w > b.since + 4 && (w - b.since) % 4 === 0 && b.p[0] !== 'Athene')
    items.push(item('commission', b.id, b.c, b.p, Math.round(b.amt / 12 * 100) / 100));
  // now and then a client drops their plan: the residual just stops, with no chargeback
  if (w > 20 && rnd2() < 0.22) { const live = book.filter(b => !b.lapsed && b.p[0] !== 'Athene' && w > b.since + 8);
    if (live.length) live[Math.floor(rnd2() * live.length)].lapsed = true; }
  // a chargeback ends the policy; early on a Medicare Advantage or Part D plan the half that goes back is the carrier's correction, and the client stays
  if (w > 10 && rnd() < 0.18) { const b = pick(book); if (!(w - b.since <= 13 && /MEDADV|MEDICARE ADV|PDP|DUAL/.test(b.p[1]))) b.gone = true; items.push(item('chargebacks', b.id, b.c, b.p, -Math.round(b.amt * 0.5))); }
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
  const last = recs.length - 1, aetna = b => b.p[0] === 'Aetna' && !b.lapsed && !b.gone;
  for (let w = last - 4; w <= last; w++) recs[w].items = recs[w].items.filter(i => !(i.section === 'commission' && i.carrier === 'Mutual of Omaha'));
  const paysIn = (b, w) => recs[w].items.find(i => i.section === 'commission' && i.policy === b.id);
  // (well clear of the policy anniversary, where a lower renewal rate is normal)
  const current = book.filter(b => aetna(b) && b.since < last - 40 && (last - b.since) % 52 >= 8 && (paysIn(b, last) || paysIn(b, last - 1)));
  const [cut, short] = current;
  for (const r of recs) for (const i of r.items) if (i.policy === cut.id && i.section === 'commission') { i.comm_pct = 20; i.premium = 200; }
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
// For Referrals & households: a few clients also have dental / vision, hospital and final-expense policies (so
// linked households have lines one member has and another doesn't), and the made-up referral marks below.
{
  const EXTRA = [
    ['FICTION, NOAH', 8, ['Humana', 'HUMANA DENTAL VISION PLUS', 60, 0]],
    ['FICTION, KATE', 25, ['Humana', 'HUMANA DENTAL VISION PLUS', 60, 0]],
    ['FICTION, KATE', 30, ['Aetna', 'AETNA HOSPITAL INDEMNITY', 180, 0]],
    ['EXAMPLE, DAVID', 20, ['Aetna', 'AETNA HOSPITAL INDEMNITY', 180, 0]],
    ['EXAMPLE, DAVID', 40, ['Aetna', 'AETNA FINAL EXPENSE WHOLE LIFE', 640, 0]],
    ['SPECIMEN, ALICE', 22, ['Humana', 'HUMANA DENTAL VISION PLUS', 60, 0]],
  ];
  let id = 9000;
  for (const [c, w0, p] of EXTRA) {
    const polId = 'D' + (id++);
    recs[w0].items.push(item('advances', polId, c, p, p[2], p[3]));
    for (let w = w0 + 5; w < recs.length; w += 4) recs[w].items.push(item('commission', polId, c, p, Math.round(p[2] / 12 * 100) / 100));
  }
  for (const r of recs) {
    const sum = s => r.items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
    r.advances_total = sum('advances'); r.residual_total = sum('commission');
    r.pay_period_net = r.advances_total + r.residual_total + r.chargebacks_total;
  }
}
// For the Pay calendar: carriers pay residual on their own rhythm. Here Humana pays once a month, on the second
// statement of the month, and Wellcare on the last one (so November's Wellcare residual, due Nov 25, isn't in
// yet); the others pay on every statement.
{
  const byMonth = {};
  recs.forEach((r, w) => (byMonth[r.date.slice(0, 7)] ||= []).push(w));
  const lastMonth = recs[recs.length - 1].date.slice(0, 7);
  const monthly = (carrier, pickW) => {
    for (const [m, ws] of Object.entries(byMonth)) {
      const to = pickW(ws, m === lastMonth), moved = [];
      for (const w of ws) { recs[w].items = recs[w].items.filter(i => (i.section === 'commission' && i.carrier === carrier && w !== to ? (moved.push(i), false) : true)); }
      if (to != null) recs[to].items.push(...moved);
    }
  };
  monthly('Humana', ws => (ws.length > 1 ? ws[1] : null));
  monthly('Wellcare', (ws, open) => (open ? null : ws[ws.length - 1]));
  for (const r of recs) {
    const sum = s => r.items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
    r.residual_total = sum('commission'); r.pay_period_net = r.advances_total + r.residual_total + r.chargebacks_total;
  }
}
const { clientId } = require('./referrals.js');
const ID = clientId;
const refer = (who, by, at) => [ID(who), by.startsWith('@') ? { s: by.slice(1), at } : { c: ID(by), at }];
const DEMO_REFERRALS = {
  by: Object.fromEntries([
    refer('MOCK, LEO', 'FICTION, NOAH', '2025-11-12'), refer('SAMPLE, HENRY', 'FICTION, NOAH', '2025-12-04'),
    refer('EXAMPLE, GRACE', 'FICTION, NOAH', '2026-02-05'), refer('SPECIMEN, MAYA', 'FICTION, NOAH', '2026-08-28'),
    refer('SPECIMEN, KATE', 'EXAMPLE, DAVID', '2025-10-01'), refer('MOCK, DAVID', 'EXAMPLE, DAVID', '2026-07-01'),
    refer('PLACEHOLDER, ALICE', '@Dr. Lee\'s office', '2025-10-30'), refer('DEMO, FRANK', '@Dr. Lee\'s office', '2025-12-10'),
    refer('PLACEHOLDER, LEO', '@Senior center seminar', '2026-01-08'), refer('FICTION, ALICE', '@Senior center seminar', '2026-03-20'),
  ]),
  thanked: { [ID('MOCK, LEO')]: '2025-11-20', [ID('SAMPLE, HENRY')]: '2025-12-12', [ID('SPECIMEN, KATE')]: '2025-10-10', [ID('PLACEHOLDER, ALICE')]: '2025-11-06' },
  asked: { [ID('PLACEHOLDER, DAVID')]: '2026-11-02' },
  hh: Object.fromEntries([['FICTION, NOAH', 'FICTION, LEO'], ['EXAMPLE, DAVID', 'EXAMPLE, MAYA'], ['FICTION, KATE', 'FICTION, JACK'], ['SPECIMEN, ALICE', 'SPECIMEN, BOB']]
    .flatMap(([a, b]) => [[ID(a), ID(a)], [ID(b), ID(a)]])),
};
// Made-up carrier disputes: two open (one the carrier promised to fix, one that has paid since it was raised), one
// due a chase, a year of closed ones, and one open at the end of 2025 that was paid in January. The Mutual of
// Omaha batch miss is left unraised so "Not raised yet" shows it.
const DEMO_DISPUTES = (() => {
  const { applyAction } = require('./disputes.js');
  // a UnitedHealthcare policy paying residual since October: raised as missed, and it has paid since
  const since = {};
  for (const r of recs) for (const i of r.items) if (i.section === 'commission' && i.carrier === 'UnitedHealthcare' && r.date > '2026-10-14') since[i.policy] = (since[i.policy] || 0) + i.payable;
  const paidPol = Object.keys(since).sort()[0];
  const steps = [
    ['2025-11-05', { action: 'add', carrier: 'Wellcare', kind: 'rate', amount: 84, ref: 'WC-30912', note: 'PDP renewals paid at the old rate' }],
    ['2025-12-12', { action: 'close', id: 'd1', outcome: 'denied', note: 'Rate change was in the 2026 schedule' }],
    ['2026-01-15', { action: 'add', carrier: 'Humana', kind: 'advance', policy: 'D1186', amount: 333, ref: 'HUM-11873', note: 'AEP enrollment paid at renewal' }],
    ['2026-02-02', { action: 'chase', id: 'd2', note: 'Sent the enrollment confirmation' }],
    ['2026-02-20', { action: 'close', id: 'd2', outcome: 'partial', got: 240, note: 'Prorated: effective Feb 1' }],
    ['2026-02-10', { action: 'add', carrier: 'Aetna', kind: 'chargeback', policy: 'D1190', amount: 310, ref: 'AET-51007', note: 'Client kept the plan; charged back in error' }],
    ['2026-03-24', { action: 'close', id: 'd3', outcome: 'paid', note: 'Reversed on the Mar 24 statement' }],
    ['2026-04-02', { action: 'add', carrier: 'UnitedHealthcare', kind: 'advance', policy: 'D1199', amount: 354, ref: 'UHC-7720' }],
    ['2026-05-06', { action: 'close', id: 'd4', outcome: 'paid', got: 354 }],
    ['2026-06-10', { action: 'add', carrier: 'Athene', kind: 'other', note: 'Annuity trail missing for May' }],
    ['2026-06-20', { action: 'close', id: 'd5', outcome: 'dropped', note: 'Paid on the June statement after all' }],
    ['2026-10-14', { action: 'add', carrier: 'UnitedHealthcare', kind: 'missed', policy: paidPol, amount: Math.round(since[paidPol] * 100) / 100, ref: 'UHC-9054', note: 'September residual missing' }],
    ['2026-10-21', { action: 'add', carrier: 'Humana', kind: 'missed', policy: 'D1193', amount: 105, ref: 'HUM-20417', note: 'Residual stopped after Sep 9; client still enrolled' }],
    ['2026-11-04', { action: 'chase', id: 'd7', note: 'Rep opened a research ticket' }],
    ['2026-11-03', { action: 'add', carrier: 'Aetna', kind: 'missed', policy: 'D1139', amount: 128, ref: 'AET-88213' }],
    ['2026-11-17', { action: 'wait', id: 'd8', until: '2026-12-18', note: 'Commissions team says it will pay on a December statement' }],
    // raised in December 2025 and paid in January 2026: 2026 income, so the 2025 Year-End report notes it
    ['2025-12-09', { action: 'add', carrier: 'Mutual of Omaha', kind: 'short', amount: 96, ref: 'MOO-4410', note: 'November renewals paid short' }],
    ['2026-01-21', { action: 'close', id: 'd9', outcome: 'paid', note: 'Back pay on the Jan 21 statement' }],
  ];
  let st = {};
  for (const [day, o] of steps) st = applyAction(st, o, day).state;
  return st;
})();
// Made-up Ready to sell list: AHIP and two carriers certified for 2027 last summer (Wellcare still to do), two state
// licenses (Texas up for renewal at the end of January) and E&O cover.
const DEMO_READY = (() => {
  const { applyAction } = require('./ready.js');
  let st = null;
  for (const o of [
    { action: 'done', kind: 'ahip', year: 2027, date: '2026-07-14' },
    { action: 'done', kind: 'cert', carrier: 'Humana', year: 2027, date: '2026-07-21' },
    { action: 'done', kind: 'cert', carrier: 'UnitedHealthcare', year: 2027, date: '2026-08-04' },
    { action: 'add', kind: 'license', state: 'TX', label: 'Health & Life', expires: '2027-01-31', hours: 24, eth: 3 },
    { action: 'course', label: 'Annuity best interest', date: '2026-04-16', hours: 4 }, { action: 'course', label: 'Medicare update', date: '2026-08-20', hours: 8 }, { action: 'course', label: 'Ethics for agents', date: '2026-11-05', hours: 2, eth: 2 },
    { action: 'add', kind: 'license', state: 'CO', label: 'Health & Life', expires: '2028-08-31' },
    { action: 'add', kind: 'license', state: 'OK', label: 'Health & Life', expires: '2028-05-31' },
    { action: 'add', kind: 'eo', label: 'Sample Mutual', expires: '2027-04-30' },
  ]) st = applyAction(st, o, '2026-11-20').state;
  return st;
})();
// Made-up Turning 65 list, set around today so every stage shows: people in their window (one who must sign up by
// the end of this month), one in the Medigap window, two to talk to now, two later, one still on an employer's cover,
// two enrolled, one whose windows closed and one not going ahead. Spouses and referrals point at demo clients.
const DEMO_T65 = (() => {
  const { applyAction } = require('./t65.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10), now = d.getUTCFullYear() * 12 + d.getUTCMonth();
  const ym = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
  const ago = k => new Date(+d - k * 864e5).toISOString().slice(0, 10);
  const born = off => ym(now + off - 65 * 12);    // Medicare starts `off` months from now
  const clients = [...new Set(recs.flatMap(r => r.items.map(i => i.client)))].sort();
  const of = last => clients.find(c => c.startsWith(last + ',')) || clients[0];
  let st = null;
  const add = (o, then) => { const r = applyAction(st, Object.assign({ action: 'add' }, o), today); st = r.state;
    for (const t of then || []) st = applyAction(st, Object.assign({ id: r.id }, t), today).state; };
  add({ name: 'Ruth Specimen', born: born(1), rel: 'spouse', who: of('SPECIMEN'), note: 'Wants to keep her doctors at the clinic' }, [{ action: 'stage', stage: 'appt', date: ago(9) }]);
  add({ name: 'Harold Mock', born: born(2), rel: 'referral', who: of('MOCK'), phone: '(303) 555-0177' });
  add({ name: 'June Fiction', born: born(-2), first: true, phone: '720.555.0178' }, [{ action: 'called', date: ago(41) }]);
  add({ name: 'Walt Example', born: born(-4), rel: 'family', who: of('EXAMPLE') }, [{ action: 'called', date: ago(12) }]);
  add({ name: 'Margo Tester', born: born(4), rel: 'family', who: of('TESTER') }, [{ action: 'called', date: ago(5) }]);
  add({ name: 'Rosa Demo', born: born(5), rel: 'referral', who: of('DEMO') });
  add({ name: 'Glenn Sample', born: born(9), rel: 'spouse', who: of('SAMPLE') });
  add({ name: 'Ned Placeholder', born: born(14) });
  add({ name: 'Vera Mock', born: born(-14), partb: ym(now + 7), note: 'Retiring; on the employer plan until then' });
  add({ name: 'Doris Sample', born: born(-1), rel: 'spouse', who: of('SAMPLE') }, [{ action: 'stage', stage: 'enrolled', plan: 'ma', date: ago(23) }]);
  add({ name: 'Ike Specimen', born: born(-3), rel: 'referral', who: of('SPECIMEN') }, [{ action: 'stage', stage: 'enrolled', plan: 'mspd', date: ago(80) }]);
  add({ name: 'Otto Fiction', born: born(-9) }, [{ action: 'called', date: ago(200) }]);
  add({ name: 'Lena Tester', born: born(3) }, [{ action: 'stage', stage: 'lost' }]);
  return st;
})();
// Made-up annual reviews for this season, set around today: most of the book reviewed (staying, a few changing plan
// or adding cover, one not this year), the reviews spread from September to now, two booked for the days ahead, a
// call back due today and one overdue, and two no answers (one due a retry). The rest is still to do.
const DEMO_REVIEWS = (() => {
  const { applyAction, seasonOf } = require('./reviews.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const since = Math.max(0, Math.floor((d - Date.parse(seasonOf(today).start + 'T00:00:00Z')) / 864e5));   // rounded up, an afternoon's oldest reviews fell on the day before the season and were lost
  const ago = k => new Date(+d - Math.min(k, since) * 864e5).toISOString().slice(0, 10);
  const ahead = k => new Date(+d + k * 864e5).toISOString().slice(0, 10);
  const people = buildSummary(recs, { convention_level: 'Gold' }).reviews.clients.map(c => c.client);
  const all = ['soa', 'anoc', 'doctors', 'drugs', 'health', 'help', 'extras', 'contact', 'referral'];
  let st = null;
  const log = (client, o, date, today2) => { st = applyAction(st, Object.assign({ action: 'log', client }, o, { date }), today2 || today).state; };
  people.forEach((c, i) => {
    if (i === 0) return log(c, { outcome: 'callback', on: today, note: 'Back from her trip on Friday' }, ago(6));
    if (i === 3) return log(c, { outcome: 'booked', on: ahead(2) }, ago(5));
    if (i === 6) return log(c, { outcome: 'noanswer' }, ago(4));
    if (i === 8) return log(c, { outcome: 'callback', on: ago(2) }, ago(9));
    if (i === 11) return log(c, { outcome: 'booked', on: ahead(8) }, ago(1));
    if (i === 14) { log(c, { outcome: 'noanswer' }, ago(1)); return; }
    if (i % 5 === 2 || i > 90) return;   // still to do
    const when = ago(1 + (i * 7) % 100);
    const o = i % 13 === 4 ? { outcome: 'changed', change: i % 2 ? 'carrier' : 'plan' } : i % 17 === 5 ? { outcome: 'added' } : i === 30 ? { outcome: 'declined' } : { outcome: 'kept' };
    if (o.outcome !== 'declined') o.checks = i % 4 ? all : all.slice(0, 7);
    log(c, o, when);
  });
  return st;
})();
// Made-up prospects, set around today so every stage shows: next steps due today and overdue, appointments and
// applications coming up, one gone quiet, two from Turning 65 (Ruth and Margo above), referrals from demo clients and a
// doctor's office, a library seminar, inbound calls; wins over the last months matched to demo clients by name (one a
// referral still to credit, one won a month ago with no policy yet), and losses with their reasons.
const DEMO_PROSPECTS = (() => {
  const { applyAction } = require('./prospects.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const ago = k => new Date(+d - k * 864e5).toISOString().slice(0, 10);
  const ahead = k => new Date(+d + k * 864e5).toISOString().slice(0, 10);
  const shift = (iso, k) => new Date(Date.parse(iso + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
  const clients = [...new Set(recs.flatMap(r => r.items.map(i => i.client)))].sort();
  const of = last => clients.find(c => c.startsWith(last + ',')) || clients[0];
  let st = null;
  // add as of the day they came in, then each step as of its own day
  const add = (o, at, then) => { const r = applyAction(st, Object.assign({ action: 'add', date: at }, o), at); st = r.state;
    for (const [t, on] of then || []) st = applyAction(st, Object.assign({ id: r.id }, t), on || today).state; };
  // open
  add({ name: 'Carl Sample', src: 'referral', via: of('SAMPLE'), line: 'ma', next: today, step: 'Call back' }, ago(6), [[{ action: 'called', date: ago(2) }, ago(2)]]);
  add({ name: 'Dina Mock', src: 'referral', via: 'Dr. Lee’s office', line: 'ms', next: ago(3), step: 'Send the Supplement quotes' }, ago(12), [[{ action: 'stage', stage: 'appt', date: ago(8) }, ago(8)]]);
  add({ name: 'Ruth Specimen', src: 't65', t65: 'p1', via: of('SPECIMEN'), line: 'ma', next: ahead(2), step: 'Appointment at her home', note: 'Wants to keep her doctors at the clinic' }, ago(20), [[{ action: 'stage', stage: 'appt', date: ago(9) }, ago(9)]]);
  add({ name: 'Margo Tester', src: 't65', t65: 'p5', via: of('TESTER'), next: ahead(9), step: 'Call when her Medicare card comes' }, ago(15), [[{ action: 'called', date: ago(5) }, ago(5)]]);
  add({ name: 'Frank Fiction', src: 'event', via: 'Library seminar', line: 'ma', next: ahead(1), step: 'Check the application was accepted' }, ago(25), [[{ action: 'stage', stage: 'appt', date: ago(18) }, ago(18)], [{ action: 'stage', stage: 'app', date: ago(4) }, ago(4)]]);
  add({ name: 'Gail Example', src: 'event', via: 'Library seminar', next: ahead(4), step: 'Call back' }, ago(25), [[{ action: 'called', date: ago(11) }, ago(11)]]);
  add({ name: 'Hank Demo', src: 'inbound', line: 'pdp', next: today, step: 'Run his drugs through the plan finder' }, ago(1));
  add({ name: 'Ivy Placeholder', src: 'online', line: 'dvh', next: ahead(3), step: 'Email the dental plans' }, ago(3));
  add({ name: 'Jim Specimen', src: 'mail' }, ago(31), [[{ action: 'called', date: ago(24) }, ago(24)]]);
  add({ name: 'Kay Mock', src: 'inbound', line: 'ms' }, ago(2));
  // won: on the statements by name (their first policy came after), one a referral not yet on Referrals
  const won = (name, client, src, via, line, k) => { const since = (recs.flatMap(r => r.items.filter(i => i.client === client).map(() => r.date)).sort()[0]) || ago(60);
    const lead = 8 + (k * 7) % 31;   // days from coming in to the win
    add({ name, src, via, line }, shift(since, -k - lead), [[{ action: 'stage', stage: 'appt', date: shift(since, -k - Math.round(lead / 2)) }, shift(since, -k - Math.round(lead / 2))], [{ action: 'stage', stage: 'won', date: shift(since, -k) }, shift(since, -k)]]); };
  won('Paul Example', 'EXAMPLE, PAUL', 'referral', of('MOCK'), 'ma', 12);
  won('Kate Tester', 'TESTER, KATE', 'event', 'Library seminar', 'ms', 18);
  won('Henry Mock', 'MOCK, HENRY', 'inbound', '', 'ma', 9);
  won('Olive Mock', 'MOCK, OLIVE', 'referral', 'Dr. Lee’s office', 'pdp', 15);
  won('Paul Demo', 'DEMO, PAUL', 'event', 'Library seminar', 'ma', 21);
  won('Maya Specimen', 'SPECIMEN, MAYA', 'online', '', 'ma', 10);
  won('Zoe Sample', 'SAMPLE, ZOE', 'referral', of('SAMPLE'), 'ms', 25);
  won('David Mock', 'MOCK, DAVID', 'mail', '', 'ms', 16);
  add({ name: 'Leo Fiction', src: 'event', via: 'Library seminar', line: 'ma' }, ago(60), [[{ action: 'stage', stage: 'won', date: ago(40) }, ago(40)]]);
  // lost, with the reason
  add({ name: 'Mia Example', src: 'event', via: 'Library seminar' }, ago(70), [[{ action: 'stage', stage: 'lost', reason: 'price', date: ago(55) }, ago(55)]]);
  add({ name: 'Ned Tester', src: 'mail' }, ago(95), [[{ action: 'stage', stage: 'lost', reason: 'noreach', date: ago(60) }, ago(60)]]);
  add({ name: 'Opal Demo', src: 'online' }, ago(130), [[{ action: 'stage', stage: 'lost', reason: 'stayed', date: ago(110) }, ago(110)]]);
  add({ name: 'Pete Sample', src: 'inbound' }, ago(40), [[{ action: 'stage', stage: 'lost', reason: 'agent', date: ago(33) }, ago(33)]]);
  add({ name: 'Rita Mock', src: 'event', via: 'Library seminar' }, ago(160), [[{ action: 'stage', stage: 'lost', reason: 'timing', date: ago(150) }, ago(150)]]);
  return st;
})();
// A made-up save log on the demo book's lapses, set around today: a save call due today, one booked for next week, a
// client who didn't answer, one saved and one gone to another agent. The rest are still to work: the calls are about the
// lines an agent may call about, the Medicare plans left are for a letter (or wait for April 1).
const DEMO_LAPSES = (() => {
  const { applyAction, PLAN_LINES } = require('./lapses.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const ago = k => new Date(+d - k * 864e5).toISOString().slice(0, 10);
  const ahead = k => new Date(+d + k * 864e5).toISOString().slice(0, 10);
  const L = buildSummary(recs, { convention_level: 'Gold' }).lapses.lapses;
  let st = null;
  const log = (x, o) => { if (x) st = applyAction(st, Object.assign({ action: 'log', id: x.id }, o), today).state; };
  const plan = x => PLAN_LINES.includes(x.family), own = L.filter(x => !plan(x)), left = L.filter(plan);
  log(own[1], { outcome: 'call', on: today, date: ago(3), note: 'Her daughter said to call after lunch' });
  log(own[2], { outcome: 'call', on: ahead(6), date: ago(1) });
  log(own[3], { outcome: 'noanswer', date: ago(1) });
  log(own[4], { outcome: 'saved', date: ago(9), note: 'Missed a draft; paid it by phone' });
  log(left[1], { outcome: 'gone', reason: 'agent', date: ago(20) });
  return st;
})();
// Made-up birthdays and touches for Keep in touch, set around today: a birthday today, two more this week and one
// missed three days ago, one sent by card; most of the book's other clients with a birthday spread over the year; a
// client anniversary already thanked; check-in calls with a few clients; the anniversary message in the agent's words.
const DEMO_TOUCH = (() => {
  const { applyAction } = require('./touch.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10), Y = Number(today.slice(0, 4));
  const ago = k => new Date(+d - k * 864e5).toISOString().slice(0, 10);
  const md = iso => iso.slice(5);
  const T = buildSummary(recs, { convention_level: 'Gold' }).touch;
  const people = T.clients;
  let st = null;
  const act = o => { st = applyAction(st, o, today).state; };
  const list = [];
  // made-up numbers only: 555-0100 to 555-0199 is set aside for fiction; most clients have one, every fourth doesn't
  // a few moved away, to states where a Med Supp can be changed around a birthday
  const area = i => (i > 4 && i % 7 === 0 ? ['804', '208', '503', '505'][i / 7 % 4] : i % 2 ? '720' : '303');
  const tel = i => (i % 4 === 1 ? {} : { p: `${area(i)}555${String(100 + (i % 100)).padStart(4, '0')}` });
  const add = (c, i, b) => list.push(Object.assign({ id: c.id }, b ? { b } : {}, tel(i)));
  people.forEach((c, i) => {
    if (i === 0) return add(c, i, md(today));
    if (i === 1) return add(c, i, md(ago(-2)));
    if (i === 2) return add(c, i, md(ago(-5)));
    if (i === 3) return add(c, i, md(ago(3)));
    if (i === 4) return add(c, i, md(ago(4)));
    if (i % 5 === 3) { if (i % 4 !== 1) add(c, i, null); return; }   // no birthday on file yet (a number, mostly)
    add(c, i, `${String((i * 7) % 12 + 1).padStart(2, '0')}-${String((i * 11) % 28 + 1).padStart(2, '0')}`);
  });
  if (list.length) act({ action: 'birthdays', list });
  // made-up mailing addresses: most near home, a few in the other states with a license, three where there is none
  const TOWNS = ['Denver, CO 80202', 'Aurora, CO 80012', 'Boulder, CO 80301', 'Denver, CO 80210', 'Austin, TX 78701', 'Lakewood, CO 80226', 'Phoenix, AZ 85004', 'Boulder, CO 80301', 'Pueblo, CO 81003', 'Tulsa, OK 74103', 'Denver, CO 80202', 'Dallas, TX 75201', 'Aurora, CO 80012', 'Mesa, AZ 85201', 'Fort Collins, CO 80521', 'Wichita, KS 67202', 'Denver, CO 80202', 'Dallas, TX 75201', 'Lakewood, CO 80226', 'Boulder, CO 80302'];
  people.filter((c, i) => i > 4 && i % 7 && i % 3 === 0).slice(0, TOWNS.length).forEach((c, i) => act({ action: 'details', id: c.id, a: `${100 + i * 7} Example St, ${TOWNS[i]}` }));
  const dave = people.find(c => c.client === 'DEMO, DAVID');   // goes by another name, and his daughter takes the calls about bills
  if (dave) act({ action: 'details', id: dave.id, g: 'Dave', q: '3035550198', w: 'daughter Ann' });
  if (people[4]) act({ action: 'log', id: people[4].id, kind: 'birthday', via: 'card', y: Number(ago(4).slice(0, 4)), date: ago(6) });
  const ann = T.upcoming.find(o => o.kind === 'anniv' && o.in <= 0);
  if (ann) act({ action: 'log', id: ann.cid, kind: 'anniv', via: 'card', y: ann.y, date: today });
  people.filter(c => c.quiet).slice(0, 4).forEach((c, i) => act({ action: 'log', id: c.id, kind: 'checkin', via: i % 2 ? 'text' : 'call', date: ago(10 + i * 9) }));
  act({ action: 'template', kind: 'anniv', text: "{first}, {years} ago this month you trusted me with your coverage. Thank you! If anything has changed, or a friend needs help with Medicare, I'm a call away." });
  return st;
})();
// Made-up applications for the Applications page, on the demo book's own clients and dates: AEP sales matched to the
// advance that paid them (one under the carrier's own name with "Health Plans" on the end, one paid at about half the
// usual: short), two not paid when due (one for a new client not on the statements), Medicare Advantage written for
// Jan 1 still waiting, one under a carrier name the statements don't use (offered to link), and one withdrawn.
const DEMO_APPS = (() => {
  const { applyAction, clientId } = require('./apps.js');
  const on = '2026-11-30';
  let st = null;
  const add = (o, then) => { const r = applyAction(st, Object.assign({ action: 'add' }, o), on); st = r.state; if (then) st = applyAction(st, Object.assign({ id: r.id }, then), on).state; };
  const c = name => clientId(name);
  add({ c: c('DEMO, IRIS'), car: 'UnitedHealthcare', f: 'ma', w: '2026-11-09' });
  add({ c: c('EXAMPLE, PAUL'), car: 'UnitedHealthcare', f: 'ma', w: '2026-11-16', x: 354 });
  add({ c: c('DEMO, KATE'), car: 'Humana', f: 'ma', w: '2026-11-17' });
  add({ c: c('SPECIMEN, PAUL'), car: 'WellCare Health Plans', f: 'pdp', w: '2026-11-10' });
  add({ c: c('MOCK, CAROL'), car: 'CVS Health', f: 'ms', w: '2026-11-10', note: 'Plan G, household discount' });
  add({ c: c('TESTER, JACK'), car: 'Humana', f: 'ms', w: '2026-09-08' });
  add({ nm: 'Ruth Sample', car: 'Aetna', f: 'ms', w: '2026-09-14', x: 260, note: 'Referred by her sister' });
  add({ c: c('SAMPLE, BOB'), car: 'Humana', f: 'ma', w: '2026-11-02' });
  add({ c: c('FICTION, NOAH'), car: 'Wellcare', f: 'pdp', w: '2026-11-24' });
  add({ nm: 'Walter Newman', car: 'UnitedHealthcare', f: 'ma', w: '2026-11-25' });
  add({ c: c('MOCK, LEO'), car: 'UnitedHealthcare', f: 'ma', w: '2026-10-20' }, { action: 'out', why: 'withdrawn' });
  return st;
})();
// Two made-up income plans: a steadier year, and a bigger AEP with more Medicare Advantage and the agent's own
// (made-up) Medicare Advantage pay for next year.
const DEMO_PLAN = (() => {
  const { applyAction } = require('./plan.js');
  let st = applyAction(null, { action: 'save', scenario: { name: 'Steady year', n: { ma: 4, pdp: 3, ms: 5, ann: 2 }, aep: 1, months: 12 } }).state;
  st = applyAction(st, { action: 'save', scenario: { name: 'Big AEP', n: { ma: 5, pdp: 3, ms: 6, dv: 2, ann: 2 }, aep: 3, months: 24, pay: { ma: { first: 650 } }, goal: 200000 } }).state;
  return st;
})();
// Made-up to-dos, set around today: one late, two today (one with a time), a few in the days ahead, one that repeats
// every three months, one done yesterday, and what to know before calling two clients.
const DEMO_TODOS = (() => {
  const { applyAction, clientId } = require('./todos.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const on = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  let st = null;
  const add = o => { const r = applyAction(st, Object.assign({ action: 'add' }, o), today); st = r.state; return r.id; };
  add({ text: 'Send {c} the dental brochure', cid: clientId('MOCK, CAROL'), date: on(-2) });
  add({ text: 'Call {c} about the Plan G rate increase', cid: clientId('SAMPLE, BOB'), date: today, time: '14:00' });
  add({ text: 'Order more business cards', date: today });
  add({ text: 'Drop off the enrollment packet for {c}', cid: clientId('DEMO, IRIS'), date: on(1), time: '10:30' });
  add({ text: 'Check in with {c}', cid: clientId('EXAMPLE, PAUL'), date: on(4), repeat: '3m' });
  // appointments: a client who said yes, and a prospect still to confirm
  const met = add({ text: 'Review Part D with {c}', cid: clientId('DEMO, KATE'), date: on(1), time: '15:00', how: 'office' });
  st = applyAction(st, { action: 'sure', id: met }, today).state;
  add({ text: 'Appointment with {c}', pid: 'q3', date: on(2), time: '10:00', how: 'home', where: '12 Sample St' });
  add({ text: 'Renew errors and omissions insurance', date: on(12), repeat: '1y' });
  const mailed = add({ text: 'Mail {c} a thank-you card', cid: clientId('DEMO, KATE'), date: on(-1) });
  st = applyAction(st, { action: 'done', id: mailed }, on(-1)).state;
  st = applyAction(st, { action: 'note', cid: clientId('SAMPLE, BOB'), text: 'Prefers mornings. Put his daughter Ann on speaker for plan questions.' }, today).state;
  st = applyAction(st, { action: 'note', cid: clientId('DEMO, IRIS'), text: 'Text first, then call. Her neighbor is a referral.' }, today).state;
  return st;
})();
// Made-up scopes, set around today: most good, one running out, one ran out, one for Part D only, one replaced by a newer
// one, one for next year's plans, and one for a person who isn't a client yet.
const DEMO_SOA = (() => {
  const { applyAction, clientId } = require('./soa.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const ago = n => new Date(Date.parse(today + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  let st = null;
  const add = (who, n, p, o) => { st = applyAction(st, Object.assign({ action: 'add', d: ago(n), p, h: 'esign' }, who.includes(',') ? { c: clientId(who) } : { nm: who }, o), today).state; };
  add('SAMPLE, BOB', 400, ['ma', 'pdp'], { h: 'paper', w: 'Folder B' });
  add('SAMPLE, BOB', 40, ['ma', 'pdp']);
  add('MOCK, CAROL', 330, ['ma', 'pdp', 'dv']);
  add('EXAMPLE, PAUL', 380, ['ma'], { h: 'call', w: 'Call recordings' });
  add('PLACEHOLDER, GRACE', 12, ['pdp']);
  add('DEMO, IRIS', 60, ['ma', 'pdp', 'ms'], { y: Number(ago(60).slice(0, 4)) + 1 });
  add('DEMO, KATE', 95, ['ma', 'pdp']);
  add('Gail Example', 9, ['ma', 'pdp', 'dv'], { h: 'paper' });
  return st;
})();
// Made-up check-in calls with new clients, set around today: reached and all good, one who needs help, a voicemail, no
// answer, one skipped, a number for someone not on the statements yet, and a start day set by hand.
const DEMO_NEWCLIENTS = (() => {
  const { applyAction, clientId, nameId } = require('./newclients.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const ago = n => new Date(Date.parse(today + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  let st = null;
  const act = (who, o, n) => { st = applyAction(st, Object.assign({ id: who.includes(',') ? clientId(who) : nameId(who) }, o), ago(n || 0)).state; };
  act('DEMO, IRIS', { action: 'log', s: 'card', o: 'ok', n: 'Card came on Friday' }, 3);
  act('EXAMPLE, PAUL', { action: 'log', s: 'card', o: 'vm' }, 1);
  act('DEMO, KATE', { action: 'log', s: 'card', o: 'help', n: 'Her heart doctor isn’t sure they take the plan', on: today }, 2);
  act('SAMPLE, BOB', { action: 'log', s: 'card', o: 'na' }, 4);
  act('TESTER, JACK', { action: 'log', s: 'first', o: 'ok' }, 40);
  act('Walter Newman', { action: 'phone', p: '303-555-0191' });
  act('EXAMPLE, DAVID', { action: 'log', s: 'card', o: 'skip' }, 1);
  return st;
})();
// Made-up call lists, worked a little: reached, a voicemail, a call back today, one texted, one not interested; and labels.
const DEMO_LISTS = (() => {
  const { applyAction } = require('./lists.js'), { clientId } = require('./touch.js');
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const ago = n => new Date(Date.parse(today + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  let st = null; const act = (o, n) => { const r = applyAction(st, o, ago(n || 0)); st = r.state; return r.id; };
  const label = (who, ...g) => act({ action: 'labels', c: clientId(who), g });
  label('DEMO, CAROL', 'VIP'); label('DEMO, KATE', 'VIP', 'Prefers texts'); label('DEMO, BOB', 'Spanish speaker'); label('EXAMPLE, DAVID', 'Do not call');
  const a = act({ action: 'save', n: 'Dental calls, winter', r: { has: ['ma', 'pdp', 'ms'], not: ['dv'] }, m: 'Hi {first}, I was looking over your coverage and wanted to ask you about dental and vision. When is a good time for a quick call?' }, 6);
  const log = (who, o, n, x) => act(Object.assign({ action: 'log', id: a, c: clientId(who), o }, x), n);
  log('DEMO, CAROL', 'ok', 5, { n: 'Wants a quote for two' }); log('DEMO, BOB', 'cb', 4, { on: today, n: 'After lunch' }); log('DEMO, KATE', 'tx', 1);
  log('SAMPLE, BOB', 'vm', 1); log('TESTER, JACK', 'no', 2);
  act({ action: 'save', n: 'VIP thank-you calls', r: { lab: ['VIP'] }, m: 'Hi {first}, thank you for trusting me with your coverage. If I can ever help you or someone you know, just call.' });
  // the same ids every time the demo is built, so its pictures and tests don't change
  st.l.forEach((l, i) => { l.id = 'ldemo00' + (i + 1); });
  return st;
})();
const STATE = { referrals: DEMO_REFERRALS, disputes: DEMO_DISPUTES, ready: DEMO_READY, t65: DEMO_T65, reviews: DEMO_REVIEWS, plan: DEMO_PLAN, prospects: DEMO_PROSPECTS, lapses: DEMO_LAPSES, touch: DEMO_TOUCH, apps: DEMO_APPS, todos: DEMO_TODOS, soa: DEMO_SOA, newclients: DEMO_NEWCLIENTS, lists: DEMO_LISTS };
// Shorter contracts than their names say, as if the agent had typed it in: one whose charges are over, two that end soon.
const DEMO_ANNUITIES = { D1002: { y: 2 }, D1048: { y: 2 }, D1061: { y: 2 } };
const summary = () => buildSummary(recs, { convention_level: 'Gold', annuities: DEMO_ANNUITIES, profile: STATE });
// The statements as if the newest had come out within the last seven days (today is YYYY-MM-DD).
function movedTo(today) {
  const day = d => Date.parse(d + 'T00:00:00Z'), by = Math.floor((day(today) - day(recs[recs.length - 1].date)) / 6048e5) * 7;
  return recs.map(r => { const date = new Date(day(r.date) + by * 864e5).toISOString().slice(0, 10); return Object.assign({}, r, { date, file: date + '.pdf', year: +date.slice(0, 4) }); });
}
// Roost keeps the state under config.profile and HiStak in the account's settings themselves: given both ways, like the
// parity test does. The Getting started list is about the agent's own setup, so it stays out of the sample.
const sampleConfig = () => Object.assign({ convention_level: 'Gold', onboarding: { hidden: true }, annuities: DEMO_ANNUITIES }, STATE, { profile: Object.assign({ onboarding: { hidden: true } }, STATE) });
function sample(today) {
  const d = new Date(), day = today || [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  return Object.assign(buildSummary(movedTo(day), sampleConfig()), { sample: true });
}
module.exports = { recs, summary, movedTo, sampleConfig, sample, DEMO_REFERRALS, DEMO_DISPUTES, DEMO_READY, DEMO_T65, DEMO_REVIEWS, DEMO_PLAN, DEMO_PROSPECTS, DEMO_LAPSES, DEMO_TOUCH, DEMO_APPS, DEMO_TODOS, DEMO_SOA, DEMO_NEWCLIENTS, DEMO_LISTS, DEMO_ANNUITIES };
