'use strict';
// Pay rates (rates.js, in the summary as DATA.rates): each carrier's schedule learned from the statements, rate
// changes year over year, payments under the rate. Synthetic statements only. The same file in Roost and HiStak.
// Run: node test/rates.test.js
const assert = require('assert');
const { buildRates, rateYear, rateText } = require('../rates.js');
const { buildSummary } = require('../aggregate.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const family = p => (/SUPP/.test(p) ? 'Med Supp' : /ADVANTAGE/.test(p) ? 'Medicare Advantage' : /PDP/.test(p) ? 'Part D (PDP)' : 'Other');
const byDate = {};
const add = (date, it) => (byDate[date] ||= []).push({ client: 'SAMPLE, ' + it.policy, premium: 0, comm_pct: 0, ...it });
const adv = (date, carrier, product, policy, payable, o) => add(date, { section: 'advances', carrier, product, policy, payable, ...o });
const res = (date, carrier, product, policy, payable, o) => add(date, { section: 'commission', carrier, product, policy, payable, ...o });
const iso = t => new Date(t).toISOString().slice(0, 10);
const plus = (d, days) => iso(Date.parse(d + 'T00:00:00Z') + days * 864e5);

// Acme Med Supp: 20% of premium on new business in 2025, 18% in 2026; one new policy in Nov 2026 paid at 9%.
for (let i = 0; i < 6; i++) adv(`2025-0${i + 2}-10`, 'Acme', 'ACME MED SUPP PLAN G', 'S25' + i, 480, { premium: 2400, comm_pct: 20 });
for (let i = 0; i < 6; i++) adv(`2026-0${i + 2}-11`, 'Acme', 'ACME MED SUPP PLAN G', 'S26' + i, 432, { premium: 2400, comm_pct: 18 });
adv('2026-11-04', 'Acme', 'ACME MED SUPP PLAN G', 'SLOW', 216, { premium: 2400, comm_pct: 9 });
// Acme renewals: 10% of premium a month; a policy written in 2026 renews at 5%; another at 5% that Carrier Check
// already flags; an old one (written before the statements) at 5%, which can be a later renewal year.
for (const p of ['S250', 'S251', 'S252', 'S260', 'S261']) for (let m = 0; m < 6; m++) res(`2026-0${m + 3}-20`, 'Acme', 'ACME MED SUPP PLAN G', p, 20, { premium: 200, comm_pct: 10 });
res('2026-10-20', 'Acme', 'ACME MED SUPP PLAN G', 'S262', 10, { premium: 200, comm_pct: 5 });
res('2026-10-20', 'Acme', 'ACME MED SUPP PLAN G', 'S263', 10, { premium: 200, comm_pct: 5 });
res('2026-10-20', 'Acme', 'ACME MED SUPP PLAN G', 'OLD1', 10, { premium: 200, comm_pct: 5 });
// Beta Medicare Advantage: flat $600 a member for the 2025 plan year, $626 for 2026 (sold from Oct 15, 2025).
for (const d of ['2024-11-06', '2024-11-20', '2024-12-04', '2025-01-15']) adv(d, 'Beta', 'BETA MEDICARE ADVANTAGE HMO', 'M' + d, 600);
for (const d of ['2025-10-22', '2025-11-05', '2025-11-19', '2025-12-03', '2026-01-14']) adv(d, 'Beta', 'BETA MEDICARE ADVANTAGE HMO', 'M' + d, 626);
for (const d of ['2026-06-10', '2026-07-08', '2026-08-05']) adv(d, 'Beta', 'BETA MEDICARE ADVANTAGE HMO', 'MID' + d, 300);   // prorated
adv('2026-11-11', 'Beta', 'BETA MEDICARE ADVANTAGE HMO', 'MAEP', 313);                                             // AEP, half
// Gamma Med Supp, dollars only (no percent, no premium): a different mix each year is not a rate change.
[300, 420, 360, 510, 280, 450].forEach((v, i) => adv(`2025-0${i + 1}-20`, 'Gamma', 'GAMMA MED SUPP', 'G5' + i, v));
[330, 470, 390, 260, 500, 410].forEach((v, i) => adv(`2026-0${i + 1}-21`, 'Gamma', 'GAMMA MED SUPP', 'G6' + i, v));
adv('2026-11-04', 'Gamma', 'GAMMA MED SUPP', 'GLOW', 90);
// Left out: pending statements, statements after the newest, MISC lines, chargebacks.
adv('2026-11-11', 'Acme', 'MISC', 'BONUS1', 50);
add('2026-11-11', { section: 'chargebacks', carrier: 'Acme', product: 'ACME MED SUPP PLAN G', policy: 'S250', payable: -480 });
const recs = Object.keys(byDate).sort().map(date => ({ date, pending: false, items: byDate[date] }));
recs.push({ date: '2026-11-11', pending: true, items: [{ section: 'advances', carrier: 'Acme', product: 'ACME MED SUPP PLAN G', policy: 'PEND', payable: 10, comm_pct: 1, premium: 1000 }] });
recs.push({ date: '2027-02-01', pending: false, items: [{ section: 'advances', carrier: 'Acme', product: 'ACME MED SUPP PLAN G', policy: 'LATER', payable: 10, comm_pct: 1, premium: 1000 }] });

const asOf = '2026-11-18';
const R = buildRates(recs, asOf, { family, skip: new Set(['S263']) });
const line = (c, f) => R.lines.find(l => l.carrier === c && l.family === f);

// rate years
eq(rateYear('2025-10-15', 'Medicare Advantage', 'new'), 2026, 'MA sold from Oct 15 is next plan year');
eq(rateYear('2025-10-14', 'Medicare Advantage', 'new'), 2025, '...not before');
eq(rateYear('2025-11-01', 'Medicare Advantage', 'renewal'), 2025, 'MA renewals by calendar year');
eq(rateYear('2025-11-01', 'Med Supp', 'new'), 2025, 'Med Supp by calendar year');
eq([rateText('pct', 18), rateText('usd', 626), rateText('usd', 21.5)], ['18%', '$626', '$21.50'], 'rate text');

// the schedule
const acme = line('Acme', 'Med Supp');
eq([acme.new.basis, acme.new.shown, acme.new.rate, acme.new.year], ['pct', true, 18, 2026], 'Acme new Med Supp: 18% of premium in 2026');
eq(acme.new.by_year.map(y => [y.year, y.rate, y.n]), [[2025, 20, 6], [2026, 18, 7]], 'by year (the slow one counts toward 2026 but not the rate)');
eq([acme.renewal.basis, acme.renewal.rate, acme.renewal.every], ['pct', 10, 'a month'], 'Acme renewals: 10% a month');
eq([acme.new.change.dir, acme.new.change.from, acme.new.change.to, acme.new.change.from_year, acme.new.change.to_year], ['down', 20, 18, 2025, 2026], 'a cut from 20% to 18%');
ok(/Acme pays 18% of premium on new Med Supp for 2026, down from 20% for 2025\./.test(acme.new.change.why), 'and why: ' + acme.new.change.why);
const beta = line('Beta', 'Medicare Advantage');
eq([beta.flat, beta.new.basis, beta.new.by_year.map(y => [y.year, y.rate])], [true, 'usd', [[2025, 600], [2026, 626], [2027, 313]]], 'Beta MA by plan year (prorated mid-year members do not set it)');
eq([beta.new.rate, beta.new.year], [626, 2026], 'the rate in force is the newest plan year with three or more');
eq([beta.new.change.dir, beta.new.change.pct], ['up', 4.3], 'a 4.3% raise for the 2026 plan year');
ok(/for the 2026 plan year, up from \$600 for the 2025 plan year/.test(beta.new.change.why), 'plan years in the words');
const gamma = line('Gamma', 'Med Supp');
eq([gamma.new.basis, gamma.new.change], ['usd', null], 'dollars on a premium line: a different mix is not a rate change');
ok(!R.lines.some(l => l.family === 'Other'), 'MISC lines are not a schedule');
eq(R.years, [2025, 2026, 2027], 'years seen');
eq([R.total.lines, R.total.carriers, R.total.changes, R.total.cuts, R.total.raises], [3, 3, 2, 1, 1], 'totals');

// paid under the rate
const u = Object.fromEntries(R.under.map(x => [x.policy, x]));
eq(Object.keys(u).sort(), ['MAEP', 'S262', 'SLOW'], 'under the rate: the slow new policy, the AEP member, the early renewal');
eq([u.SLOW.kind, u.SLOW.rate_paid, u.SLOW.rate, u.SLOW.expected, u.SLOW.paid, u.SLOW.gap], ['new', 9, 18, 432, 216, 216], 'Med Supp at 9% of $2,400: should have been 18%');
ok(/Paid 9% of the \$2,400 premium \(\$216\) on Nov 4, 2026; Acme pays you 18% of premium on new Med Supp in 2026, from 7 new policies\. Ask whether it was paid as a replacement/.test(u.SLOW.why), u.SLOW.why);
eq([u.MAEP.expected, u.MAEP.gap], [626, 313], 'AEP member paid half the flat rate');
ok(/in the 2026 plan year \(the latest with enough payments\)/.test(u.MAEP.why), 'a new plan year with too few payments uses the one before: ' + u.MAEP.why);
eq([u.S262.kind, u.S262.expected, u.S262.gap], ['renewal', 20, 10], 'a policy written this year renewing at half the rate');
ok(!u.S263 && !u.OLD1, 'not what Carrier Check already flags, nor a policy written before the statements (a later renewal year)');
ok(!R.under.some(x => /^MID/.test(x.policy)), 'mid-year Medicare enrollments are prorated, not under the rate');
ok(!u.GLOW, 'dollars on a premium line: no flag (the premium could explain it)');
ok(!u.PEND && !u.LATER, 'pending statements and statements after the newest are left out');
eq([R.total.under_count, R.total.under_gap], [3, 539], 'under: count and dollars');
eq([R.total.new_checked, R.total.new_on_rate], [2, 0], 'new business checked in the window: two, both under');
eq(R.under.map(x => x.date), ['2026-11-11', '2026-11-04', '2026-10-20'], 'newest first');
const window = buildRates(recs, asOf, { family, days: 20 });
ok(window.under.every(x => x.date >= '2026-10-29'), 'the window is opts.days');

// empty books
eq(buildRates([], null).lines, [], 'no statements, no schedule');
eq(buildRates(recs, '0000-00-00').total.lines, 0, 'no dated statements');
eq(buildRates([{ date: '2026-01-07', items: [{ section: 'advances', carrier: 'Acme', product: 'X', policy: 'P1', payable: 100 }] }], '2026-01-07', { family }).lines, [],
  'one payment is not a schedule');

// in the summary
const S = buildSummary(recs.filter(r => !r.pending && r.date <= asOf).map(r => ({ ...r, file: r.date + '.pdf', holder: 'Demo Agent', paid: true })));
ok(S.rates && S.rates.as_of === '2026-11-11' && S.rates.lines.length >= 3, 'the summary has the schedule');
ok(S.rates.lines.some(l => l.carrier === 'Acme' && l.new && l.new.change && l.new.change.dir === 'down'), 'and the Acme cut');

console.log(`rates: ${n} checks passed`);
