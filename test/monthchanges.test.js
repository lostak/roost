'use strict';
// "What changed" month over month and the Month summary for the books: the same cases as HiStak's
// test/monthchanges.test.js (aggregate.js buildMonthChanges / buildMonthLedger; the page's chgHeadline / monthCsvRows),
// run against Roost (the page code lives in index.html; its wiring is checked in test/ui-wiring.test.js).
// Zero dependencies, synthetic records only (no PII). Run: node test/monthchanges.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildSummary, buildMonthChanges, buildMonthLedger } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const deq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const item = (section, policy, client, product, carrier, payable, premium) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable, agents: [{ name: 'JANE AGENT', level: 100 }] });
const mk = (date, items, opts = {}) => {
  const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4),
    pending: !!opts.pending, paid: opts.pending ? false : true, no_pay_reason: opts.pending ? 'below_minimum' : null,
    pay_period_net: opts.pending ? res : (adv + res + cb), advances_total: adv, residual_total: res, chargebacks_total: cb,
    pending_total: opts.pending ? res : 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items };
};

// ---- aggregate.js: what changed (the same cases as HiStak) ----
{
  const C = (pol, cli, amt) => item('commission', pol, cli, 'AETNA MEDICARE SUPP PLAN G', 'Aetna', amt);
  const A = (pol, cli, amt, carrier) => item('advances', pol, cli, 'HUMANA MEDADVANTAGE', carrier || 'Humana', amt);
  const recs = [
    mk('2026-03-04', [C('R1', 'ONE, ANN', 20), C('R2', 'TWO, BEA', 15), C('R4', 'FOUR, DEE', 10), A('N1', 'NEW, ONE', 300)]),
    mk('2026-03-11', []), mk('2026-03-18', []), mk('2026-03-25', []),
    mk('2026-04-01', [C('R1', 'ONE, ANN', 25), C('R3', 'THREE, CAL', 12), A('N2', 'NEW, TWO', 200, 'Aetna'), A('N3', 'NEW, THREE', 100)]),
    mk('2026-04-08', [item('chargebacks', 'N1', 'NEW, ONE', 'HUMANA MEDADVANTAGE', 'Humana', -150)]),
    mk('2026-04-15', []), mk('2026-04-22', []), mk('2026-04-29', []),
    mk('2026-05-06', [C('R1', 'ONE, ANN', 25), C('R3', 'THREE, CAL', 12), C('R4', 'FOUR, DEE', 10)]),
    mk('2026-05-13', [A('N4', 'NEW, FOUR', 50)]),
  ];
  const ch = buildMonthChanges(recs);
  eq(ch.months.length, 2, 'changes: one entry per month after the first');
  eq(ch.default_key, '2026-04', 'changes: default is the latest complete month, not one still filling in');
  const apr = ch.months.find(m => m.key === '2026-04');
  eq(apr.net, 300 + 37 - 150, 'changes: month net');
  eq(apr.delta, (300 + 37 - 150) - (300 + 45), 'changes: net delta');
  ok(Math.abs(apr.parts.reduce((a, p) => a + p.delta, 0) - apr.delta) < 0.01, 'changes: the bridge parts add up to the net change');
  eq(apr.apps + '/' + apr.prev_apps, '2/1', 'changes: new applications, this month and the month before');
  deq(apr.apps_by_family, [{ family: 'Medicare Advantage', count: 2 }], 'changes: new applications by line of business');
  const R = apr.residual;
  ok(R.started_count === 1 && R.started[0].policy === 'R3' && R.started[0].first_ever, 'changes: a first-ever residual is named');
  eq(R.stopped.find(s => s.policy === 'R2').status, 'missing', 'changes: a policy that never paid again is "missing"');
  const r4 = R.stopped.find(s => s.policy === 'R4');
  ok(r4.status === 'resumed' && r4.resumed_label === 'May 2026', 'changes: a policy that paid again later is timing, not a loss');
  eq(R.missing_count, 1, 'changes: only the truly quiet policy needs a follow-up');
  ok(Math.abs(R.started_total + R.stopped_total + R.changed_total + R.unattributed - apr.parts.find(p => p.key === 'residual').delta) < 0.01,
    'changes: started - stopped + changed explains the whole residual move');
  eq(apr.chargebacks[0].client, 'NEW, ONE', 'changes: a clawback names the client');
  eq(apr.new_business.find(x => x.carrier === 'Aetna').delta, 200, 'changes: new business by carrier');
  const may = ch.months.find(m => m.key === '2026-05');
  ok(may.partial && may.prev_statements === 2 && may.prev_statements_all === 5 && may.prev_net === 187, 'changes: a month still filling in is compared like-for-like');
  ok(may.residual.stopped.every(s => s.status !== 'missing'), 'changes: nothing is called missing in a month that is not over');
  // A whole carrier quiet in the newest month: its payment is late. Not in an older month, not for a few of many, not in a month still running.
  {
    const names = [1, 2, 3, 4, 5, 6].map(k => [`Z${k}`, `CLIENT${k}, ZED`]), pay = (l, carrier, amt) => l.map(k => item('commission', ...names[k], 'AETNA MEDICARE SUPP PLAN G', carrier, amt));
    const three = nov => buildMonthChanges([mk('2026-10-15', [...pay([0, 1, 2, 3], 'Slow Co', 10), ...pay([4, 5], 'Good Co', 7)]), mk('2026-11-15', nov), mk('2026-12-15', [item('commission', 'Q9', 'NINE, NED', 'AETNA MEDICARE SUPP PLAN G', 'Good Co', 1)])]).months;
    const last = nov => { const m = buildMonthChanges([mk('2026-10-15', [...pay([0, 1, 2, 3], 'Slow Co', 10), ...pay([4, 5], 'Good Co', 7)]), mk('2026-11-15', nov)]).months; return m[m.length - 1].residual; };
    const L = last(pay([4], 'Good Co', 7)); deq(L.late_carriers, [{ carrier: 'Slow Co', count: 4, paid_before: 4, total: 40 }], 'changes: all four of its policies, $10 each'); eq([L.missing_count, L.stopped_count].join(), '1,5', 'changes: the one at the other carrier did stop');
    deq([...new Set(L.stopped.map(x => x.carrier + ' ' + x.status))].sort(), ['Good Co missing', 'Slow Co carrier_late'], 'changes: and each says which');
    deq(last([...pay([3], 'Slow Co', 10), ...pay([4, 5], 'Good Co', 7)]).late_carriers, [{ carrier: 'Slow Co', count: 3, paid_before: 4, total: 30 }], 'changes: three of four');
    const two = last([...pay([2, 3], 'Slow Co', 10), ...pay([4, 5], 'Good Co', 7)]); eq(two.late_carriers.length + ' ' + two.missing_count, '0 2', 'changes: two are two clients');
    const old = three(pay([4, 5], 'Good Co', 7))[0].residual; eq(old.late_carriers.length + ' ' + old.missing_count, '0 4', 'changes: a month later and still nothing: they stopped');
  }
  const S = buildSummary(recs, {});
  ok(S.changes.months.length === 2 && S.changes.default_key === '2026-04', 'changes: part of the summary');
  eq(buildMonthChanges([]).months.length, 0, 'changes: empty book');
  eq(buildMonthChanges(recs.slice(0, 4)).months.length, 0, 'changes: a single month has nothing to compare');
  const monthly = buildMonthChanges([mk('2026-01-15', [C('R1', 'ONE, ANN', 20)]), mk('2026-02-15', [C('R1', 'ONE, ANN', 20)]), mk('2026-03-15', [C('R1', 'ONE, ANN', 22)])]);
  ok(!monthly.months[monthly.months.length - 1].partial && monthly.default_key === '2026-03', 'changes: monthly statements: a month is complete once its statement is in');
}

// ---- aggregate.js: month ledger (the same cases as HiStak) ----
{
  const it = (sec, pol, carrier, amt) => item(sec, pol, 'SAMPLE, SAM', 'AETNA MEDICARE SUPP PLAN G', carrier, amt);
  const fee = mk('2025-12-26', [it('advances', 'A1', 'Aetna', 300), it('commission', 'H1', 'Humana', 40)]);
  fee.pay_period_net = 330;   // a $10 fee the sections don't carry
  const recs = [
    mk('2025-12-19', [it('advances', 'A0', 'Aetna', 100)]), fee,
    mk('2026-01-02', [it('advances', 'A2', 'Aetna', 200), it('commission', 'H1', 'Humana', 40)]),
    mk('2026-01-09', [it('commission', 'H1', 'Humana', 40), it('chargebacks', 'A2', 'Aetna', -200)]),
    mk('2026-01-13', [it('commission', 'H1', 'Humana', 5)], { pending: true }),
    mk('2026-01-16', [it('advances', 'A3', 'Aetna', 50), it('commission', 'H1', 'Humana', 40)]),
  ];
  const L = buildMonthLedger(recs.filter(r => !r.pending), recs.filter(r => r.pending));
  eq(L.months.map(m => m.key).join(), '2025-12,2026-01', 'ledger: one entry per month, oldest first');
  const [dec, jan] = L.months;
  eq(dec.label, 'December 2025', 'ledger: month label');
  ok(dec.totals.net === 430 && dec.totals.other === -10, 'ledger: a fee the sections don\'t carry shows as Fees & other');
  eq(dec.by_carrier.reduce((s, c) => s + c.net, 0) + dec.totals.other, dec.totals.net, 'ledger: carriers plus fees add up to the month');
  ok(jan.statements.length === 4 && jan.statement_count === 3, 'ledger: the no-pay statement is listed, not counted');
  const pend = jan.statements.find(r => r.date === '2026-01-13');
  ok(!pend.counted && !pend.paid && pend.no_pay_reason === 'below_minimum', 'ledger: a no-pay statement says why');
  eq(jan.totals.net, 240 + (40 - 200) + 90, 'ledger: totals leave the no-pay statement out');
  const neg = jan.statements.find(r => r.date === '2026-01-09');
  ok(!neg.paid && neg.counted && neg.net === -160, 'ledger: a negative week counts but paid no check');
  ok(jan.paid.checks === 2 && jan.paid.amount === 330, 'ledger: checks actually paid');
  ok(jan.ytd.net === jan.totals.net && jan.ytd.from_key === '2026-01', 'ledger: year to date starts over in January');
  ok(!dec.partial && jan.partial && jan.next_due === '2026-01-23', 'ledger: the latest month is partial when the next statement is due inside it');
  eq(buildMonthLedger([], []).months.length, 0, 'ledger: an empty book');
  const S = buildSummary(recs, {});
  ok(S.ledger.months.length === 2 && S.ledger.months[1].statements.length === 4, 'ledger: in the summary, with no-pay statements');
  const other = buildSummary(recs.map(r => Object.assign({}, r, { holder: 'Jane Agent LLC' })).concat(recs), { holder: 'Jane Agent LLC' });
  eq(other.ledger.months[1].statement_count, 3, 'ledger: follows the book picked (one holder of two)');
}

// ---- the page (index.html): the one-line headline and the month CSV, run from the page's own code ----
const html = read('index.html');
const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
{
  const fmt0 = v => (v = Number(v), (v < 0 && Math.round(Math.abs(v)) >= 1 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 }));
  const H = new Function('fmt0', fnSrc('chgHeadline') + '; return chgHeadline;')(fmt0);
  const parts = (a, r, c, b) => [{ key: 'advances', cur: 0, prev: 0, delta: a }, { key: 'residual', cur: 0, prev: 0, delta: r },
    { key: 'chargebacks', cur: 0, prev: 0, delta: c }, { key: 'bonus', cur: b > 0 ? b : 0, prev: b < 0 ? -b : 0, delta: b || 0 }];
  const M = o => Object.assign({ key: '2026-10', prev_key: '2026-09', label: 'Oct 2026', prev_label: 'Sep 2026', partial: false,
    apps: 0, prev_apps: 0, apps_by_family: [], chargeback_count: 0, residual: {} }, o);
  eq(H(M({ delta: 412, parts: parts(560, 2, -150, 0), apps: 3, prev_apps: 1, apps_by_family: [{ family: 'Medicare Advantage', count: 3 }], chargeback_count: 1 })).text,
    'October pay up $412 vs September: 3 new MA apps, 1 chargeback', 'headline: up on new MA apps, with a clawback worth knowing');
  eq(H(M({ delta: -1200, parts: parts(-1000, -50, -150, 0), apps: 2, prev_apps: 6, chargeback_count: 1, residual: { missing_count: 2 } })).text,
    'October pay down $1,200 vs September: 2 new apps, down from 6, 1 chargeback, 2 residuals stopped paying', 'headline: down');
  eq(H(M({ delta: -300, parts: parts(0, -300, 0, 0), residual: { late_carriers: [{ carrier: 'Slow Co' }] } })).text, 'October pay down $300 vs September: no residual yet from Slow Co', 'headline: a carrier running late');
  eq(H(M({ delta: -300, parts: parts(0, -300, 0, 0), residual: { missing_count: 1, late_carriers: [{ carrier: 'Slow Co' }, { carrier: 'B' }] } })).facts.join(' / '), '1 residual stopped paying / no residual yet from Slow Co and 1 more', 'headline: two late, and one policy that stopped');
  eq(H(M({ delta: -2000, parts: parts(0, 0, 0, -2000), residual: { started_count: 3 } })).text,
    'October pay down $2,000 vs September: no bonus ($2,000 in September)', 'headline: a bonus that did not repeat');
  eq(H(M({ delta: 0.4, parts: parts(0, 0, 0, 0) })).text, 'October pay about the same as September', 'headline: flat');
  eq(H(M({ partial: true, delta: 250, parts: parts(250, 0, 0, 0), apps: 1, apps_by_family: [{ family: 'Life / Final Expense', count: 1 }] })).text,
    'October so far: pay up $250 vs the same point in September: 1 new life app', 'headline: a month still filling in says so');
  eq(H(null), null, 'headline: nothing to compare');

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const z = { advances: 0, residual: 0, bonus: 0, chargebacks: 0, other: 0, net: 0 };
  const m = k => ({ key: k, year: +k.slice(0, 4), label: k, partial: false, statement_count: 1, totals: z, by_carrier: [{ carrier: '=cmd', ...z }],
    statements: [{ date: k + '-03', counted: true, paid: true, holder: '', ...z }, { date: k + '-10', counted: false, paid: false, no_pay_reason: 'below_minimum', holder: '', ...z }],
    ytd: { ...z, statements: 1, from_key: k.slice(0, 4) + '-01' } });
  const DATA = { ledger: { months: [m('2026-09'), m('2026-10'), Object.assign(m('2026-11'), { partial: true })] } };
  const X = new Function('MONTHS', 'DATA', [fnSrc('monDefaultKey'), fnSrc('monMonths'), fnSrc('monYtdLabel'), fnSrc('monNoPay'), fnSrc('monthCsvRows'),
    fnSrc('csvCell'), html.match(/function toCsv\(header,rows\)\{.*\}/)[0]].join('\n') + '; return { monDefaultKey, monYtdLabel, monthCsvRows, toCsv };')(MONTHS, DATA);
  eq(X.monDefaultKey(), '2026-10', 'month summary opens on the latest finished month');
  eq(X.monYtdLabel(DATA.ledger.months[1]), 'Jan&ndash;Oct 2026', 'year-to-date label');
  const rows = X.monthCsvRows(DATA.ledger.months[1]);
  deq(rows.map(r => r[0]), ['Statement', 'Statement', 'Carrier', 'Month total', 'Year to date'], 'CSV: statements, carriers, month total, year to date');
  ok(/under the payout minimum/.test(rows[1][8]) && /not counted/.test(rows[1][8]), 'CSV: a no-pay statement says why');
  ok(rows.every(r => r.length === 9), 'CSV: every row has every column');
  ok(X.toCsv(['a'], [[rows[2][1]]]).includes("'=cmd"), 'CSV: a carrier name that looks like a formula is defused');
  ok(!/HiStak/.test(fnSrc('renderMonthSummary')) && /Compiled by Roost/.test(fnSrc('renderMonthSummary')), 'says Roost, not HiStak');
}

console.log(`monthchanges: ${n} checks passed`);
