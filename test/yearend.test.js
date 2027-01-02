'use strict';
// Year-End report + 1099 check and estimated tax from what was earned: the same checks as HiStak's
// test/yearend.test.js (aggregate.js buildTaxYears / irsDueDate; index.html yeCheck / estPlan), on Roost's tax profile.
// Zero dependencies, synthetic records only (no PII). Run: node test/yearend.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildSummary, buildTaxYears, irsDueDate } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const deq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const round = x => Math.round(x * 100) / 100;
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

// ---- aggregate.js: the year by quarter and by carrier, the 1099 edges, the IRS periods ----
{
  const MA = 'HUMANA MEDADVANTAGE', MS = 'AETNA MED SUPP PLAN G';
  const fee = (r, amt) => { r.pay_period_net += amt; return r; };   // a fee the sections don't carry
  const ty = [
    mk('2024-12-27', [item('advances', 'Y0', 'OLD, OLA', MA, 'Humana', 100)]),
    mk('2025-01-08', [item('advances', 'Y1', 'ONE, ANN', MA, 'Humana', 300)]),
    mk('2025-02-12', [item('commission', 'Y1', 'ONE, ANN', MA, 'Humana', 25), item('advances', 'Y2', 'TWO, TOM', MS, 'Aetna', 200)]),
    mk('2025-05-14', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18), item('chargebacks', 'Y1', 'ONE, ANN', MA, 'Humana', -150)]),
    mk('2025-06-11', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18)], { pending: true }),
    fee(mk('2025-08-13', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18)]), -12),
    mk('2025-12-24', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18), item('advances', 'Y3', 'THREE, TIA', MA, 'Humana', 320)]),
    mk('2026-01-07', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 20), item('commission', 'Y3', 'THREE, TIA', MA, 'Humana', 26)]),
    mk('2026-02-11', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 20)]),
  ];
  // a trip award booked and reversed the same week (net $0 cash, imputed value $500)
  const tripWeek = mk('2025-08-20', [item('commission', 'TRIP 1099', '1099 TRIP AWARD', 'MISC', 'Bonus / Adjustment', 500),
    item('chargebacks', 'TRIP 1099', '1099 TRIP AWARD', 'MISC', 'Bonus / Adjustment', -500)]);
  const S = buildSummary(ty.concat([tripWeek]), {});
  const T = S.tax_years;
  eq(T.years.map(y => y.year).join(), '2024,2025,2026', 'year-end: one entry per year, oldest first');
  const Y = T.years.find(y => y.year === 2025);
  eq(Y.statements, 6, 'year-end: statements counted (the no-pay one left out, the trip week counted)');
  eq(Y.first + ' ' + Y.last, '2025-01-08 2025-12-24', 'year-end: first and last statement');
  ok(Y.complete, 'year-end: a year with a later year after it is complete');
  eq(Y.totals.advances, 820, 'year-end: new business');
  eq(Y.totals.residual, 25 + 18 + 18 + 18, 'year-end: residual (no-pay week left out)');
  eq(Y.totals.chargebacks, -150, 'year-end: chargebacks (the trip reversal is not one)');
  eq(Y.totals.other, -12, 'year-end: a fee the sections don\'t carry');
  eq(Y.totals.net, 820 + 79 - 150 - 12, 'year-end: net');
  eq(Y.totals.net, S.years.find(y => y.year === 2025).net, 'year-end: the same net as the rest of HiStak');
  eq(Y.quarters.map(q => q.statements).join(), '2,1,2,1', 'year-end: statements per quarter');
  eq(Y.quarters[1].net, 18 - 150, 'year-end: Q2 net, with the chargeback');
  eq(Y.quarters[3].months, 'Oct–Dec', 'year-end: quarter months');
  eq(round(Y.quarters.reduce((s, q) => s + q.net, 0)), Y.totals.net, 'year-end: quarters add up to the year');
  const hum = Y.by_carrier.find(c => c.carrier === 'Humana'), aet = Y.by_carrier.find(c => c.carrier === 'Aetna');
  ok(hum && aet && Y.by_carrier[0] === hum, 'year-end: carriers, biggest first');
  eq(hum.net, 300 + 25 - 150 + 320, 'year-end: a carrier\'s net is after its chargebacks');
  eq(hum.quarters.join(), '325,-150,0,320', 'year-end: a carrier\'s quarters');
  ok(!Y.by_carrier.some(c => c.carrier === 'Bonus / Adjustment'), 'year-end: trip legs aren\'t a carrier\'s pay');
  ok(Y.unassigned && Y.unassigned.net === -12 && Y.unassigned.quarters[2] === -12, 'year-end: the fee is not on a carrier');
  eq(round(Y.by_carrier.reduce((s, c) => s + c.net, 0) + Y.unassigned.net), Y.totals.net, 'year-end: carriers plus the rest add up to the year');
  eq(Y.trip_imputed, 500, 'year-end: imputed trip value (on a 1099, not in cash)');
  ok(Y.edges.last && Y.edges.last.date === '2025-12-24' && Y.edges.last.by_carrier.Humana === 320 && Y.edges.last.by_carrier.Aetna === 18, 'year-end: the statement at the end of the year, by carrier');
  ok(Y.edges.next_first && Y.edges.next_first.date === '2026-01-07' && Y.edges.next_first.net === 46, 'year-end: next year\'s first statement');
  const Y26 = T.years.find(y => y.year === 2026);
  ok(!Y26.complete && Y26.next_due && Y26.edges.next_first === null, 'year-end: the latest year is not over yet');
  eq(T.default_year, 2025, 'year-end: in filing season (Jan to Apr), opens on the year that just ended');
  eq(buildTaxYears(ty.filter(r => !r.pending).concat([mk('2026-06-10', [])])).default_year, 2026, 'year-end: after April, opens on the current year');
  ok(buildTaxYears([mk('2025-12-03', []), mk('2025-12-17', []), mk('2025-12-31', [])]).years[0].complete, 'year-end: the next statement due in January closes the year');
  ok(!buildTaxYears([mk('2025-12-03', []), mk('2025-12-10', [])]).years[0].complete, 'year-end: another December statement due: not over');
  const none = buildTaxYears([]);
  ok(none.years.length === 0 && none.default_year === null, 'year-end: no statements, no years');
  const solo = buildSummary(ty, { holder: 'Nobody Else' });
  eq(solo.tax_years.years.length, 3, 'year-end: follows the book picked (an unknown book is the whole book)');

  // Estimated tax: the IRS periods (Jan–Mar, Apr–May, Jun–Aug, Sep–Dec), not calendar quarters.
  const E = Y.est_periods;
  eq(E.map(p => p.from + '/' + p.to).join(), '2025-01-01/2025-03-31,2025-04-01/2025-05-31,2025-06-01/2025-08-31,2025-09-01/2025-12-31', 'estimated tax: the IRS periods');
  eq(E.map(p => p.months).join(), '3,5,8,12', 'estimated tax: months into the year at the end of each (to annualize)');
  eq(E.map(p => p.due).join(), '2025-04-15,2025-06-16,2025-09-15,2026-01-15', 'estimated tax: due dates (June 15, 2025 was a Sunday)');
  eq(E.map(p => p.income).join(), '525,-132,506,338', 'estimated tax: income = net pay + trip awards');
  eq(E.map(p => p.income_to_date).join(), '525,393,899,1237', 'estimated tax: income to the end of each period');
  ok(E.every(p => p.status === 'closed' && p.months_so_far === p.months), 'estimated tax: a finished year is closed');
  eq(Y26.est_periods.map(p => p.status).join(), 'open,ahead,ahead,ahead', 'estimated tax: this year: the first period under way, the rest ahead');
  eq(Y26.est_periods[0].months_so_far, round(42 / 365 * 12), 'estimated tax: an open period annualizes over the months so far');
  const jun = buildTaxYears([mk('2026-05-20', []), mk('2026-05-27', [item('advances', 'J1', 'JUN, JO', MA, 'Humana', 40)])]).years[0].est_periods;
  eq(jun.map(p => p.status).join(), 'closed,closed,ahead,ahead', 'estimated tax: the next statement (June 3) is in the next period: May\'s is closed');
  // IRS due dates: the same answers as taxquarters.js (the calendar file, Cash Flow), which this replaces nowhere.
  eq(irsDueDate('2024-01-15'), '2024-01-16', 'due date: Martin Luther King Jr. Day');
  eq(irsDueDate('2023-04-15'), '2023-04-18', 'due date: a Saturday, then Emancipation Day observed Monday');
  eq(irsDueDate('2022-04-15'), '2022-04-18', 'due date: Emancipation Day observed on Friday the 15th');
  eq(irsDueDate('2028-01-15'), '2028-01-18', 'due date: a Saturday, then MLK Day');
  // every due date in 2020-2040 is a weekday, on or after the 15th, and at most 4 days later
  let good = 0;
  for (let y = 2020; y <= 2040; y++) for (const md of ['04-15', '06-15', '09-15', '01-15']) {
    const d = irsDueDate(`${y}-${md}`), w = new Date(d + 'T00:00:00Z').getUTCDay(), late = (Date.parse(d) - Date.parse(`${y}-${md}`)) / 864e5;
    if (w !== 0 && w !== 6 && late >= 0 && late <= 4) good++;
  }
  eq(good, 84, 'due date: every payment 2020-2040 lands on a weekday, never early, at most 4 days late');
}

// ---- index.html: the 1099 check and the payment plan (run from the page's own code) ----
const app = read('index.html').replace(/\r\n/g, '\n'), html = app, css = app;
// a whole function from the page, by matching its braces (Roost's are not all one line or end at column 0)
const fnSrc = name => { const i = app.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists');
  let d = 0; for (let j = app.indexOf('{', i); j < app.length; j++) { if (app[j] === '{') d++; else if (app[j] === '}' && --d === 0) return app.slice(i, j + 1); } };
const one = fnSrc;
const fmt0 = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
{
  // 1099 amounts: saved in the tax profile, and this browser's copy wins for the same carrier
  const DATA = { tax_years: { default_year: 2025 }, tax: { config: { form1099: { 2025: { Humana: 900, Aetna: 400 } } } } };
  const store = { 'roost.kept.F1099': JSON.stringify({ 2025: { Humana: 1000 }, 2024: { Aetna: 50 } }) };
  const M = new Function('fmt0', 'fmtDate', 'DATA', 'localStorage', ['const fmt=v=>"$"+Number(v).toFixed(2);', one('esc'), app.match(/const YE_ALL='__all__';/)[0], app.match(/const YE_TOL=\d+;/)[0],
    one('yeTol'), one('yeAmt'), one('yeDefaultYear'), "const APP_TAG='roost';", one('keptName'), one('keptText'), one('kept'), one('load1099'), fnSrc('yeWhy'), fnSrc('yeCheck'), fnSrc('yeCsvRows'), fnSrc('csvCell'), one('toCsv'),
    one('yeDisputes'), app.match(/const yeKey=.*;/)[0], fnSrc('yeRecovered'), app.match(/const yeList=.*;/)[0], fnSrc('yeDpOpenText'), fnSrc('yeDpCsvRows')].join('\n')
    + '; return { yeAmt, yeDefaultYear, load1099, yeWhy, yeCheck, yeCsvRows, csvCell, toCsv, yeRecovered, yeDpOpenText, yeDpCsvRows };')(fmt0, d => d, DATA,
    { getItem: k => (k in store ? store[k] : null) });
  eq(M.yeDefaultYear(), 2025, 'opens on the server\'s default year');
  deq(M.load1099(), { 2025: { Humana: 1000, Aetna: 400 }, 2024: { Aetna: 50 } }, '1099 amounts: the profile, with this browser\'s newer entries on top');
  eq(M.yeAmt('$12,345.678'), 12345.68, 'a typed amount: $ and commas are fine');
  eq(M.yeAmt('abc'), null, 'not a number: nothing');
  eq(M.yeWhy(1000, 1010, {}).status, 'ok', 'within $25: matches');
  eq(M.yeWhy(100000, 100030, {}).status, 'off', 'over $25 is flagged, however big the 1099');
  const gross = M.yeWhy(900, 1000, { chargebacks: -100 });
  ok(gross.status === 'explained' && /before \$100 of chargebacks/.test(gross.why), 'a 1099 that reports pay before chargebacks');
  ok(/without the 2025-12-31 statement/.test(M.yeWhy(1000, 820, { last: { date: '2025-12-31', amt: 180 } }).why), 'a December statement on next year\'s 1099');
  ok(/with the 2026-01-02 statement/.test(M.yeWhy(1000, 1075, { next: { date: '2026-01-02', amt: 75 } }).why), 'a January statement on this year\'s 1099');
  ok(/trip awards/.test(M.yeWhy(1000, 1500, { trip: 500 }).why), 'trip awards on the one-1099 line');
  ok(/missing from Roost/.test(M.yeWhy(1000, 1400, {}).why) && !/HiStak/.test(fnSrc('yeWhy')), 'more on the 1099: a statement may be missing from Roost');
  const Y = { year: 2025, totals: { net: 1500, chargebacks: -100 }, trip_imputed: 0,
    by_carrier: [{ carrier: 'Humana', net: 1000, chargebacks: -100 }, { carrier: 'Aetna', net: 500, chargebacks: 0 }],
    edges: { last: { date: '2025-12-30', net: 80, by_carrier: { Aetna: 80 } }, next_first: null },
    quarters: [1, 2, 3, 4].map(q => ({ q, label: 'Q' + q, months: 'Jan–Mar', statements: 1, advances: 0, residual: 0, bonus: 0, chargebacks: 0, other: 0, net: 375 })),
    first: '2025-01-01', last: '2025-12-30', statements: 4, complete: true, unassigned: null };
  const K = M.yeCheck(Y, { Humana: 1100, Aetna: 420, '=HYPERLINK("x")': 75 });
  deq(K.rows.map(r => r.status), ['explained', 'explained', 'off'], 'each carrier checked; a 1099 with nothing on the statements is flagged');
  ok(K.entered === 3 && K.flagged === 3 && K.off === 1 && K.carriers === 2, 'counts: entered, flagged, really off');
  ok(M.yeCheck(Y, { __all__: 1500 }).all.status === 'ok', 'one 1099 for everything that matches');
  const rows = M.yeCsvRows(Y, K, { items: [['Phone', 600]], total: 600 });
  deq([...new Set(rows.map(r => r[0]))], ['Quarter', 'Year total', 'Carrier', '1099 check', 'Expense', 'For your CPA'], 'CSV: quarters, the year, carriers, 1099s, expenses, profit');
  ok(rows.every(r => r.length === 11), 'CSV: every row has every column');
  eq(rows[rows.length - 1][7], 900, 'CSV: net profit is net less expenses');
  // Carrier disputes on the report (DATA.disputes.by_year, disputes.js): recovered by carrier, open at the year's end
  DATA.disputes = { by_year: {
    2025: { year: 2025, complete: true, recovered: 400, recovered_count: 2, carriers: [{ carrier: 'Humana', recovered: 300, count: 1, partial: 0 }, { carrier: 'Aetna', recovered: 100, count: 1, partial: 1 }],
      open: { count: 2, asked: 180, still: 1, later: 1, later_got: 96, carriers: [{ carrier: 'Aetna', count: 1, asked: 96 }, { carrier: 'Well<care>', count: 1, asked: 84 }] } },
    2026: { year: 2026, complete: false, recovered: 0, recovered_count: 0, carriers: [], open: { count: 1, asked: 128, still: 1, later: 0, later_got: 0, carriers: [{ carrier: 'Aetna', count: 1, asked: 128 }] } } } };
  deq([M.yeRecovered(2025, 'HUMANA '), M.yeRecovered(2025), M.yeRecovered(2024, 'Humana')], [300, 400, 0], 'recovered in a year: by carrier (any spelling), in all, none');
  const viaCheck = M.yeCheck(Y, { Humana: 1300 }).rows[0];
  ok(viaCheck.status === 'explained' && /\$300 recovered on carrier disputes/.test(viaCheck.why), 'a 1099 higher by a dispute paid by check: likely explained');
  const o25 = M.yeDpOpenText(DATA.disputes.by_year[2025]), o26 = M.yeDpOpenText(DATA.disputes.by_year[2026]);
  ok(/Open at the end of 2025: 2 disputes<\/b> with Aetna and Well&lt;care&gt;, \$180\.00 asked/.test(o25) && /\$96\.00 of it came in after the year ended/.test(o25) && /not on a 2025 1099/.test(o25) && /One is still open/.test(o25),
    'a past year: open at Dec 31 (carrier names escaped), what came in later (next year\'s income), what is still open');
  ok(/Still open: 1 dispute<\/b> with Aetna, \$128\.00 asked/.test(o26) && /2027 income/.test(o26), 'the year under way: still open, income when paid');
  const dr = M.yeCsvRows(Y, K, { items: [], total: 0 }).filter(r => r[0] === 'Carrier disputes');
  deq(dr.map(r => [r[1], r[7]]), [['Recovered from Humana', 300], ['Recovered from Aetna', 100], ['Open at the end of 2025', '']], 'CSV: recovered by carrier, and the open note (no amount in Net)');
  ok(dr.every(r => r.length === 11) && !/<b>|&rsquo;/.test(dr[2][10]), 'CSV: plain-text notes');
  deq(M.yeDpCsvRows({ year: 2024 }), [], 'no disputes in the year: no rows');
  // the estimated-tax rows' months with a plain hyphen, as the quarters: the same file from Roost and HiStak, readable in any spreadsheet
  const tax = M.yeCsvRows(Y, K, { items: [], total: 0 }, { rows: [{ st: 'paid', label: '1st payment', covers: 'Jan–Mar', due: '2026-04-15', income: 1234.5, suggested: 310, paid: 300 },
    { st: 'due', label: '2nd payment', covers: 'Apr–May', due: '2026-06-15', income: 800, suggested: 200, paid: null }, { st: 'ahead', label: '3rd payment', covers: 'Jun–Aug', due: '2026-09-15', income: 0, suggested: 0, paid: null }] }).filter(r => r[0] === 'Estimated tax');
  deq(tax.map(r => [r[1], r[7], r[10]]), [['1st payment (Jan-Mar, due 2026-04-15)', 1234.5, 'Earned 1234.50 · suggested 310 · paid 300.00'], ['2nd payment (Apr-May, due 2026-06-15)', 800, 'Earned 800.00 · suggested 200 · not marked paid']], 'CSV: estimated tax rows, exact');
  ok(rows.concat(tax).every(r => !/[–—]/.test(r[1])), 'CSV: no long dash in a label');
  ok(fnSrc('saveTextFile').includes("(/^text\\/(?:calendar|vcard)$/.test(mime)?'':'\\ufeff')+text"), 'CSV: starts with the mark Excel needs to read accents (a calendar file has none)');
  const csv = M.toCsv(['a', 'b'], [['=HYPERLINK("x")', -12.5], ['+1', 'a,"b"']]);
  ok(csv.includes(`"'=HYPERLINK(""x"")"`) && csv.includes(',-12.5\r\n') && csv.includes("'+1") && csv.includes('"a,""b"""'), 'CSV: formulas defused, numbers kept, quoting right');
}
{
  // The plan: the Taxes engine, annualized income, what's paid (the account keeps {q1: {amount, at}}).
  const M = new Function('fmt0', 'fmtDate', 'DATA', 'localStorage', [app.match(/\/\/ =+ TAX FIGURES =+\n[\s\S]*?\/\/ =+ TAX FIGURES end =+/)[0], app.match(/const YE_TOL=\d+;/)[0],
    app.match(/const EST_COVERS=\[[^\]]*\];/)[0], "const APP_TAG='roost';", one('keptName'), one('keptText'), one('kept'), fnSrc('taxSaved'), fnSrc('taxInputs'), fnSrc('estTaxOn'),
    fnSrc('loadEstPaid'), fnSrc('estPlan'), fnSrc('estPayHow'), fnSrc('estNextHtml')].join('\n')
    + '; return { calcTax, taxInputs, estTaxOn, loadEstPaid, estPlan, estNextHtml };')(fmt0, d => d,
    { tax: { config: { status: 'single', stateRate: 5, est_paid: { 2026: { 1: 100 }, 2025: { 4: 900 } } } } },
    { getItem: k => (k === 'roost.kept.EstPaid' ? JSON.stringify({ 2026: { 3: 250.5 } }) : null) });
  deq(M.loadEstPaid(), { 2026: { 1: 100, 3: 250.5 }, 2025: { 4: 900 } }, 'payments marked paid: the tax profile and this browser, merged');
  const inp = Object.assign({ year: 2025 }, M.taxInputs()), in26 = Object.assign({}, inp, { year: 2026 });
  ok(inp.status === 'single' && inp.entity === 'sole' && inp.stateRate === 5 && inp.expenses === null && inp.salary === null, 'the Taxes settings, with defaults');
  const t = M.estTaxOn(inp, 100000, 10000), full = M.calcTax(Object.assign({}, inp, { income: 100000, expenses: 10000 }));
  ok(Math.abs(t.fed + t.state - full.total) < 0.01 && t.state > 0, 'with no other income: all of the tax, federal and state');
  const sc = M.estTaxOn(Object.assign({}, inp, { entity: 'scorp', salary: 40000 }), 100000, 0), scR = M.calcTax(Object.assign({}, inp, { entity: 'scorp', salary: 40000, income: 100000 }));
  ok(Math.abs(sc.fed + sc.state - (scR.total - scR.seOrPayroll)) < 0.01, 'S-corp: payroll tax goes through payroll');
  const per = (k, income, cum, o) => Object.assign({ n: k, label: ['1st', '2nd', '3rd', '4th'][k - 1] + ' payment', months: [3, 5, 8, 12][k - 1], months_so_far: [3, 5, 8, 12][k - 1], status: 'closed',
    due: ['2025-04-15', '2025-06-16', '2025-09-15', '2026-01-15'][k - 1], from: '2025-01-01', income, income_to_date: cum }, o || {});
  const even = { year: 2025, est_periods: [per(1, 25000, 25000), per(2, 16667, 41667), per(3, 25000, 66667), per(4, 33333, 100000)] };
  const yt = Math.round(M.estTaxOn(inp, 100000, 0).fed + M.estTaxOn(inp, 100000, 0).state);
  const P1 = M.estPlan(even, inp, {}, 0, '2027-02-01');
  ok(P1.rows.every(r => Math.abs(r.target - yt * r.n / 4) <= 2), 'even income: a quarter, half, three quarters, all of the year\'s tax');
  ok(P1.rows.every(r => r.st === 'missed') && P1.rows[3].catchup === Math.round(P1.rows[2].target), 'nothing marked paid: missed, and it rolls forward');
  const aep = { year: 2025, est_periods: [per(1, 8000, 8000), per(2, 4000, 12000), per(3, 8000, 20000), per(4, 80000, 100000)] };
  const P3 = M.estPlan(aep, inp, {}, 0, '2025-01-01');
  ok(P3.rows[0].suggested < P1.rows[0].target / 3 && Math.abs(P3.owed - yt) <= 1, 'AEP-heavy income: small early payments, the same year\'s tax in the end');
  const P4 = M.estPlan(aep, inp, { 1: Math.max(0, P3.rows[0].suggested - 10), 2: 1 }, 0, '2025-06-01');
  ok(P4.rows[0].st === 'paid' && P4.rows[1].st === 'short' && P4.rows[1].left === P4.rows[1].suggested - 1 && P4.next.n === 2, 'within $25 is paid; paid short: the rest is due by its date');
  const cur = { year: 2026, est_periods: [per(1, 30000, 30000, { months_so_far: 1.5, status: 'open', due: '2026-04-15' }),
    per(2, 0, 30000, { status: 'ahead', months_so_far: 0 }), per(3, 0, 30000, { status: 'ahead', months_so_far: 0 }), per(4, 0, 30000, { status: 'ahead', months_so_far: 0 })] };
  const P6 = M.estPlan(cur, inp, {}, 0, '2026-02-15'), ann = M.estTaxOn(in26, 30000 * 12 / 1.5, 0);
  ok(Math.abs(P6.rows[0].target - Math.round((ann.fed + ann.state) / 4)) <= 1, 'open: annualized over the months so far');
  ok(P6.rows.slice(1).every(r => r.st === 'ahead' && r.suggested === null), 'ahead: nothing to pay yet');
  const line = M.estNextHtml(P6, { last: '2026-02-11' }, '2026-02-15');
  ok(/Pay <b>\$[\d,]+<\/b> by <b>2026-04-15<\/b>/.test(line) && /in 59 days/.test(line) && /statements through 2026-02-11/.test(line), 'the next-due line: pay $X by <date>, how soon, how firm');
  // how to pay it: the two amounts add up to the one above, with the IRS's own words and the year the money is for
  const cash = s => Number(s.replace(/[$,]/g, '')), big = cash(/Pay <b>(\$[\d,]+)</.exec(line)[1]), parts = [/<b>(\$[\d,]+) to the IRS\./, /<b>(\$[\d,]+) to your state</].map(x => cash(x.exec(line)[1]));
  ok(parts[0] > parts[1] && parts[1] > 0 && Math.abs(parts[0] + parts[1] - big) <= 1, 'federal and state add up to the payment');
  ok(/Pick <b>Estimated tax<\/b>, then <b>1040-ES<\/b>, then the year <b>2026<\/b>\.</.test(line) && line.includes('href="https://directpay.irs.gov/directpay/payment" target="_blank" rel="noopener"') && !/ open>/.test(line), 'what to pick on Direct Pay, closed until asked for');
  const last = { next: { left: 900, fed: 900, suggested: 900, due: '2027-01-15', label: '4th payment', covers: 'Sep to Dec', st: 'due' }, year: 2026, rows: [] }, jan = M.estNextHtml(last, null, '2026-12-28', true);
  ok(/the year <b>2026<\/b> \(not 2027: in January the IRS takes both\)/.test(jan) && !/to your state/.test(jan) && / open>/.test(jan), 'the January payment is for the year before; no state line without state tax; it stays open');
}

// ---- wiring: the view, the Taxes card, the profile, phones, printing ----
{
  const ye = html.slice(html.indexOf('id="view-yearend"'), html.indexOf('id="view-taxes"'));
  const tx = html.slice(html.indexOf('id="view-taxes"'), html.indexOf('<!-- CASH FLOW -->'));
  ok(/<a data-view="yearend">[^\n]*Year-End &amp; 1099/.test(html), 'Year-End & 1099 is in the menu');
  ok(/onclick="openYearEnd\(\)"/.test(tx), 'Taxes links to the Year-End report');
  ok(/<div class="card" id="yeDpCard" hidden>/.test(ye) && ['yeDpSum', 'yeDpLede', 'yeDpTable', 'yeDpOpen', 'yeDpLink'].every(id => ye.includes(`id="${id}"`)), 'Year-End has the Carrier disputes card');
  ok(/renderYe1099\(Y\);\n  renderYeDisputes\(Y\);/.test(app) && /esc\(x\.carrier\)/.test(fnSrc('renderYeDisputes')), 'the report fills the disputes card (carrier names escaped)');
  for (const id of ['yeYear', 'yePrev', 'yeNext', 'yeKpis', 'yeQtrTable', 'yeCarTable', 'yeCarMode', 'yeEstCard', 'yeEstNext', 'yeEstList', 'ye1099Card', 'ye1099List', 'yeCpaTable', 'yeFoot'])
    ok(ye.includes(`id="${id}"`), `Year-End has #${id}`);
  for (const id of ['taxEstNext', 'taxEstList', 'taxEstFoot', 'taxIcs']) ok(tx.includes(`id="${id}"`), `Taxes has #${id}`);
  ok(/onclick="printYearEnd\(\)"/.test(ye) && /onclick="exportYearEndCsv\(\)"/.test(ye), 'print and CSV buttons');
  for (const f of ['openYearEnd', 'printYearEnd', 'exportYearEndCsv']) ok(new RegExp('function ' + f + '\\(').test(app), `${f} is defined`);
  ok(/document\.addEventListener\('click',e=>\{ const b=e\.target\.closest\('\.est-mark'\);/.test(app), 'Mark paid buttons are wired');
  ok(/\['F1099','form1099'\][\s\S]{0,160}?keptPost\('\/api\/profile',\{tax:\{\[f\]:all\}\}\)/.test(app), '1099 amounts save to the tax profile');
  ok(/keep\('EstPaid',all\)/.test(app) && /DATA\.tax\.config=Object\.assign\(\{\},DATA\.tax\.config\|\|\{\},\{est_paid:all\}\)/.test(app), 'payments marked paid are kept (the calendar file and Cash Flow read the same marks)');
  ok(/\['\w+',\(\)=>renderYearEnd\(\)\],\n/.test(app), 'the report renders with the rest of the dashboard');
  ok(/<table id="yeQtrTable" class="mon-t mcards">/.test(ye) && /<table id="yeCarTable" class="mon-t mcards">/.test(ye), 'phone cards for the report tables');
  ok(/data-label="Net"/.test(fnSrc('renderYearEnd')) && /data-label="Net"/.test(fnSrc('renderYeCarriers')) && !/monSplit/.test(app), 'every figure on a card says what it is');
  ok(/@media print\{[^@]*@page[\s\S]{0,400}#rangeBar,[\s\S]{0,1200}?\{display:none!important\}/.test(css) && /@media print\{#qualityBanner\{display:none!important\}\}/.test(css), 'printing leaves out the range bar and the quality banner');
  ok(/body\.print-yearend \.ye-dp-go,/.test(css) && /body\.print-yearend \.est-mark,body\.print-yearend #yeCarMode,/.test(css), 'printing leaves out the link to Disputes and the buttons');
}

console.log(`yearend: ${n} checks passed`);
