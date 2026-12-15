'use strict';
// Speed with a big book: buildSummary (everything the pages show) on a synthetic book of about 2,000 clients and
// five years of weekly statements (test/fixtures/big-book.js), several times the demo book.
//  - the big book really is big (clients, statements, policies), and every page's data is built from it;
//  - it builds within a generous budget (a laptop takes about 1 s; the budget is many times that, so a slow CI
//    machine doesn't fail it, but a regression that makes it several times slower does);
//  - it grows with the book, not with its square: four times the clients takes well under sixteen times as long;
//  - the memoized helpers give the same answers as before (product families, a client's residual runs).
// The same file in Roost and HiStak. Synthetic data only.
// Run: node test/perf.test.js
const assert = require('assert');
const { bigBook } = require('./fixtures/big-book.js');
const { buildSummary, buildClientHistory } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const CFG = { convention_level: 'Gold', profile: {}, today: '2026-11-20' };
const time = (recs, runs) => { let best = Infinity, out; for (let i = 0; i < runs; i++) { const t = process.hrtime.bigint(); out = buildSummary(recs, CFG); best = Math.min(best, Number(process.hrtime.bigint() - t) / 1e6); } return { ms: Math.round(best), out }; };

// The big book
const recs = bigBook();
const clients = new Set(), policies = new Set(); let items = 0;
for (const r of recs) for (const it of r.items) { items++; clients.add(it.client); policies.add(it.policy); }
const years = new Set(recs.map(r => r.year));
ok(clients.size >= 1900 && policies.size >= 2400 && recs.length >= 250 && years.size >= 5,
  `the big book has ${clients.size} clients, ${policies.size} policies and ${recs.length} statements over ${years.size} years`);
ok(JSON.stringify(bigBook()) === JSON.stringify(recs), 'the big book is the same every time (a fixed seed)');

// Built within budget
const BUDGET = 10000;
const big = time(recs, 2), S = big.out;
const size = JSON.stringify(S).length;
console.log(`perf: buildSummary on the big book (${items} statement lines) takes ${big.ms} ms; ${(size / 1e6).toFixed(1)} MB of data`);
ok(big.ms < BUDGET, `buildSummary builds the big book within ${BUDGET} ms (${big.ms} ms)`);
ok(S.statement_count === recs.length && S.clients.count >= 1900, `every client is counted (${S.clients.count})`);
ok(S.policies.length >= 2000 && S.changes && S.ledger && S.carrier_check && S.rates && S.scorecard && S.ready && S.paycal && S.cbwatch,
  'the data for every page is built from it');
ok(size < 20e6, `the data stays a sensible size for the browser (${(size / 1e6).toFixed(1)} MB)`);

// Grows with the book, not with its square
const small = time(bigBook({ clients: 500 }), 2);
const ratio = big.ms / Math.max(1, small.ms);
console.log(`perf: 500 clients ${small.ms} ms, 2,000 clients ${big.ms} ms (x${ratio.toFixed(1)})`);
ok(ratio < 12, `four times the clients takes well under sixteen times as long (x${ratio.toFixed(1)})`);

// Product families: the memoized lookup answers as the rules do, every time it's asked
{
  const want = { 'AETNA MEDICARE SUPP PLAN G': 'Med Supp', 'HUMANA MEDADVANTAGE PPO': 'Medicare Advantage', 'WELLCARE PDP VALUE': 'Part D (PDP)',
    'AETNA HOSPITAL INDEMNITY': 'Hospital / Supplemental', 'HUMANA DENTAL VISION PLUS': 'Dental / Vision', 'AETNA FINAL EXPENSE WHOLE LIFE': 'Life / Final Expense' };
  const seen = {};
  for (const p of S.policies) if (want[p.product]) (seen[p.product] ||= new Set()).add(p.type);
  ok(Object.keys(want).every(k => seen[k] && seen[k].size === 1 && seen[k].has(want[k])),
    `each product has its one family on every policy (${Object.entries(seen).map(([k, v]) => k + ': ' + [...v]).join('; ')})`);
}

// A client's residual runs: the usual amount is the run's median, and a change of more than 10% starts a new run
{
  const pay = (date, payable) => ({ date, pending: false, items: [{ section: 'commission', policy: 'P1', client: 'SAMPLE, ANN', carrier: 'Aetna', product: 'AETNA MEDICARE SUPP PLAN G', payable }] });
  const adv = { date: '2026-01-07', pending: false, items: [{ section: 'advances', policy: 'P1', client: 'SAMPLE, ANN', carrier: 'Aetna', product: 'AETNA MEDICARE SUPP PLAN G', payable: 300 }] };
  const rs = [adv, pay('2026-02-04', 20), pay('2026-03-04', 22), pay('2026-04-01', 19), pay('2026-04-29', 21), pay('2026-05-27', 30), pay('2026-06-24', 30)];
  const H = buildClientHistory(rs, [{ policy: 'P1', client: 'SAMPLE, ANN', carrier: 'Aetna', product: 'AETNA MEDICARE SUPP PLAN G', family: 'Med Supp' }]);
  const ev = H['SAMPLE, ANN'].filter(e => e.k === 'residual');
  ok(ev.length === 2 && ev[0].n === 4 && ev[0].u === 20.5 && ev[0].a === 82, `the first run: four payments, usually $20.50 (${JSON.stringify(ev[0])})`);
  ok(ev[1].n === 2 && ev[1].u === 30 && ev[1].w === 20.5, `a raise to $30 starts a new run, noting it was $20.50 (${JSON.stringify(ev[1])})`);
}

console.log(`perf: ${n} checks passed`);
