'use strict';
// Quarterly estimated tax (Taxes view, Cash Flow's tax column, Home's reminder and the calendar file): the same
// cases as HiStak's test/taxquarters.test.js (IRS due dates with the weekend/holiday roll, paid marks, which payment
// is next, the payment due in a month, the months already banked, the .ics file), run against Roost, which does it
// in the page (index.html: estDueDate, estPlan, estSchedule, estNextDue, taxDueCard, estUpcoming, estIcs). HiStak's
// per-account HTTP part (/api/tax-paid, the account export) is its backend; Roost saves the marks to this browser
// and the tax profile (wiring in test/ui-wiring.test.js). The tax engine is stubbed to a flat 25% (20% federal,
// 5% state) so every amount below is worked by hand. Synthetic data only (no PII), offline.
// Run: node test/taxquarters.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { irsDueDate } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const grab = (re, what) => { const m = html.match(re); if (!m) throw new Error('index.html: ' + what + ' not found'); return m[0]; };
const fnSrc = name => grab(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'), name);
const one = name => grab(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'), name);
const SRC = [grab(/const YE_TOL=\d+;/, 'YE_TOL'), one('yeAmt'), grab(/const EST_COVERS=\[[^\]]*\];/, 'EST_COVERS'),
  "const APP_TAG='roost';", one('keptName'), one('keptText'), one('kept'),
  fnSrc('loadEstPaid'), fnSrc('estShare'), fnSrc('estPlan'), 'function taxSaved(){ return {}; }', fnSrc('estRest'), one('estPlanFor'), fnSrc('estNextDue'),
  grab(/const EST_PAY_MONTH=\{[^}]*\};/, 'EST_PAY_MONTH'), grab(/const EST_FROM=\[[^\]]*\];/, 'EST_FROM'), fnSrc('estMonthsBanked'),
  grab(/const EST_DUE_MD=\[[^\]]*\];/, 'EST_DUE_MD'), fnSrc('estDueDate'), fnSrc('estYearTax'), fnSrc('estSchedule'),
  grab(/const EST_SOON_DAYS=\d+;/, 'EST_SOON_DAYS'), grab(/const estDays=.*;/, 'estDays'), grab(/const estDaysText=.*;/, 'estDaysText'),
  fnSrc('taxDueCard'), fnSrc('estIcs'), fnSrc('estUpcoming'),
  // stubs: the tax engine (flat 20% federal + 5% state of the year's income), settings, expenses, the years on file
  'function estTaxOn(inp,income,expenses){ const t=Math.max(0,income-(expenses||0)); return {fed:t/5,state:t/20}; }',
  'function taxInputs(){ return {}; } function estExpenses(){ return 0; } function yeYears(){ return YS; } function isoToday(){ return "2026-12-12"; }',
].join('\n');
// Cash Flow's "payment due this month" (inside renderCashflow), run as the page has it.
const PAY_IN = grab(/const payIn=m=>\{.*\};/, 'payIn');
const fmt0 = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
// The page with these years on file, these payments marked paid (the tax profile) and this browser's copy.
const page = (YS, saved, local) => {
  const store = local === undefined ? {} : { 'roost.kept.EstPaid': typeof local === 'string' ? local : JSON.stringify(local) };
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const DATA = { tax: { config: { est_paid: saved || {} } } };
  const P = new Function('DATA', 'localStorage', 'YS', 'fmt0', 'fmtDate', SRC + '\nreturn { yeAmt, loadEstPaid, estPlan, estPlanFor, estNextDue, '
    + 'EST_PAY_MONTH, estMonthsBanked, estDueDate, estYearTax, estSchedule, estDays, estDaysText, taxDueCard, estIcs, estUpcoming };')(DATA, localStorage, YS, fmt0, d => d);
  P.payIn = sched => new Function('EST_PAY_MONTH', 'sched', PAY_IN + ' return payIn;')(P.EST_PAY_MONTH, sched);
  return P;
};

// Two tax years of periods (aggregate.js est_periods). 2026: $120,000 earned evenly enough that every period
// annualizes to $120,000, so the year's tax is $30,000 and the targets are $7,500 / $15,000 / $22,500 / $30,000.
// 2027: two weeks of January, $5,000 (annualized: $120,000 again); the rest not started.
const per = (y, k, income, cum, o) => Object.assign({ n: k, label: ['1st', '2nd', '3rd', '4th'][k - 1] + ' payment', months: [3, 5, 8, 12][k - 1],
  months_so_far: [3, 5, 8, 12][k - 1], status: 'closed', from: `${y}-${['01', '04', '06', '09'][k - 1]}-01`, income, income_to_date: cum }, o || {});
const Y26 = { year: 2026, est_periods: [per(2026, 1, 30000, 30000, { due: '2026-04-15' }), per(2026, 2, 20000, 50000, { due: '2026-06-15' }),
  per(2026, 3, 30000, 80000, { due: '2026-09-15' }), per(2026, 4, 40000, 120000, { due: '2027-01-15' })] };
const ahead = { status: 'ahead', months_so_far: 0 };
const Y27 = { year: 2027, est_periods: [per(2027, 1, 5000, 5000, { status: 'open', months_so_far: 0.5, due: '2027-04-15' }),
  per(2027, 2, 0, 5000, Object.assign({ due: '2027-06-15' }, ahead)), per(2027, 3, 0, 5000, Object.assign({ due: '2027-09-15' }, ahead)),
  per(2027, 4, 0, 5000, Object.assign({ due: '2028-01-18' }, ahead))] };

// ---- due dates: the 15th, rolled past weekends, Emancipation Day (April) and MLK Day (January) ----
{
  const C = page([]);
  const dates = y => [1, 2, 3, 4].map(q => C.estDueDate(y, q));
  eq(dates(2026), ['2026-04-15', '2026-06-15', '2026-09-15', '2027-01-15'], '2026: all on the 15th; Q4 falls in the next January');
  eq(dates(2025), ['2025-04-15', '2025-06-16', '2025-09-15', '2026-01-15'], '2025: Jun 15 is a Sunday -> Monday the 16th');
  eq(C.estDueDate(2022, 1), '2022-04-18', '2022: Apr 15 Fri is Emancipation Day observed (16th is a Saturday) -> Mon 18th');
  eq(C.estDueDate(2023, 1), '2023-04-18', '2023: Apr 15 Sat -> Mon 17th is Emancipation Day observed -> Tue 18th');
  eq(C.estDueDate(2022, 4), '2023-01-17', 'Q4 2022: Jan 15 Sunday, Jan 16 MLK Day -> Tue 17th');
  eq(C.estDueDate(2023, 4), '2024-01-16', 'Q4 2023: Jan 15 is MLK Day -> Tue 16th');
  eq(C.estDueDate(2028, 4), '2029-01-16', 'Q4 2028: Jan 15 is MLK Day -> Tue 16th');
  eq(C.estDueDate(2024, 2), '2024-06-17', '2024: Jun 15 Saturday -> Monday 17th');
  eq(C.estDueDate(2027, 4), '2028-01-18', 'Q4 2027: Jan 15 Saturday, Jan 17 MLK Day -> Tue 18th');
  for (let y = 2020; y <= 2040; y++) for (const d of dates(y)) {
    const w = new Date(d + 'T00:00:00Z').getUTCDay();
    ok(w !== 0 && w !== 6, `${d} is a weekday`);
  }
  let same = true;
  for (let y = 2020; y <= 2040; y++) for (let q = 1; q <= 4; q++) if (C.estDueDate(y, q) !== irsDueDate(`${q === 4 ? y + 1 : y}-${['04-15', '06-15', '09-15', '01-15'][q - 1]}`)) same = false;
  ok(same, 'the page\'s due dates are aggregate.js irsDueDate\'s (the Year-End periods), 2020-2040');
}

// ---- paid marks: what you type, saved and this browser's, and how the plan reads them ----
{
  const C = page([]);
  eq([C.yeAmt('2654.40'), C.yeAmt('$2,700'), C.yeAmt(' 1,234.567 '), C.yeAmt('0')], [2654.4, 2700, 1234.57, 0], 'a typed amount: $ and commas dropped, to the cent');
  eq([C.yeAmt(''), C.yeAmt('  '), C.yeAmt(null), C.yeAmt('lots')], [null, null, null, null], 'blank or not a number clears the mark');
  eq(page([], { 2026: { 1: 100 } }, { 2026: { 2: 200 }, 2025: { 4: 50 } }).loadEstPaid(), { 2026: { 1: 100, 2: 200 }, 2025: { 4: 50 } },
    'marks saved in the tax profile and this browser\'s together');
  eq(page([], { 2026: { 1: 100 } }, { 2026: { 1: 150 } }).loadEstPaid(), { 2026: { 1: 150 } }, 'this browser\'s newer mark wins for the same payment');
  eq(page([], { 2026: { 1: 100 } }, '{not json').loadEstPaid(), { 2026: { 1: 100 } }, 'a broken browser copy falls back to the saved marks');

  const P = page([Y26], { 2026: { 1: 7500 } });
  const A = P.estPlanFor(Y26, '2026-12-12');
  eq(A.rows.map(r => [r.target, r.suggested, r.catchup, r.left, r.st]),
    [[7500, 7500, 0, 0, 'paid'], [15000, 7500, 0, 7500, 'missed'], [22500, 15000, 7500, 15000, 'missed'], [30000, 22500, 15000, 22500, 'due']],
    'Dec 12, Q1 paid: Q2/Q3 passed unpaid (each rolls into the next), Q4 still ahead with $15,000 of catch-up');
  eq(A.rows[0].paid, 7500, 'the paid amount is carried');
  eq([A.rows[3].fed, A.rows[3].state], [18000, 4500], 'Q4 split 80/20 federal/state');
  eq([A.next.n, A.paid, A.owed, A.missed, A.marked], [4, 7500, 30000, 2, 1], 'next is Q4; $7,500 of $30,000 paid; two missed; one marked');
  eq(P.estDays(A.rows[3].due, '2026-12-12'), 34, 'Q4 2026 is 34 days out on Dec 12');
  eq(P.estDays('2027-01-15', '2027-01-15'), 0, 'due today is 0 days');

  const row1 = paid => page([Y26], { 2026: { 1: paid } }).estPlanFor(Y26, '2026-03-01').rows;
  eq(row1('7500').slice(0, 1).map(r => [r.paid, r.st]), [[7500, 'paid']], 'a mark saved as text counts');
  eq(row1('').slice(0, 1).map(r => [r.paid, r.st]), [[null, 'due']], 'a blank mark is no mark');
  eq(row1(7480)[0].st, 'paid', 'within $25 of the suggestion counts as paid');
  const short = row1(7470);
  eq([short[0].st, short[0].left, short[1].suggested, short[1].catchup], ['short', 30, 7530, 30], '$30 short: $30 left, and Q2 picks up the $30');
  eq(row1(10000)[1].suggested, 5000, 'paying $2,500 extra on Q1 takes it off Q2');
}

// ---- the schedule and the next payment ----
{
  const P = page([Y26], { 2026: { 1: 7500 } });
  eq(P.estYearTax(P.estPlanFor(Y26, '2026-12-12')), 30000, 'the year\'s tax at the pace so far');
  const S = P.estSchedule(2026, 2027, '2026-12-12');
  eq(S.map(r => `${r.year}:${r.n}:${r.st}:${r.amount}`), ['2026:1:paid:0', '2026:2:missed:7500', '2026:3:missed:15000', '2026:4:due:22500',
    '2027:1:later:7500', '2027:2:later:7500', '2027:3:later:7500', '2027:4:later:7500'], 'the plan for 2026, then a quarter of $30,000 a payment for 2027');
  eq(S.slice(4).map(r => r.due), ['2027-04-15', '2027-06-15', '2027-09-15', '2028-01-18'], 'later years: the exact due dates');
  eq([S[3].catchup, S[3].plan, S[4].plan], [15000, true, false], 'catch-up carried; later years marked as at your pace');

  const nd = (YS, paid, t) => { const N = page(YS, paid).estNextDue(t); return N && [N.year, N.next.n, N.next.due]; };
  eq(nd([Y26], {}, '2026-12-20'), [2026, 4, '2027-01-15'], 'next in December is this year\'s Q4');
  eq(nd([Y26, Y27], {}, '2027-01-05'), [2026, 4, '2027-01-15'], 'early January: next is LAST year\'s Q4, even once the new year has data');
  eq(nd([Y26, Y27], { 2026: { 1: 7500, 2: 7500, 3: 7500, 4: 7500 } }, '2027-01-05'), [2027, 1, '2027-04-15'], '... and once that is paid, this year\'s Q1');
  eq(nd([Y26, Y27], {}, '2027-01-20'), [2027, 1, '2027-04-15'], 'after Jan 15 the next is April');
  eq(nd([Y26], { 2026: { 1: 7500, 2: 7500, 3: 7500, 4: 7500 } }, '2026-12-20'), null, 'everything paid: nothing next');
}

// ---- Home's reminder: within 30 days of the next unpaid payment ----
{
  const P = page([Y26], { 2026: { 1: 7500 } });
  eq(P.taxDueCard('2026-12-12'), null, '34 days out: no reminder yet');
  eq(P.taxDueCard('2026-12-15'), null, '31 days out: still none');
  eq(P.taxDueCard('2026-12-16'), { t: 'Estimated tax: $22,500 due in 30 days', view: 'taxes', ic: '&#57613;',
    d: 'The 4th payment for 2026, by 2027-01-15. Pay with Form 1040-ES (and your state), then mark it paid on Taxes.' }, '30 days out: how much, when, and where to mark it');
  eq(P.taxDueCard('2027-01-14').t, 'Estimated tax: $22,500 due tomorrow', 'the day before');
  eq(P.taxDueCard('2027-01-15').t, 'Estimated tax: $22,500 due today', 'the day it is due');
  eq(P.taxDueCard('2027-01-16'), null, 'the day after: gone (Taxes shows it as missed)');
  eq(page([Y26], { 2026: { 1: 7500, 4: 22000 } }).taxDueCard('2026-12-16').t, 'Estimated tax: $500 due in 30 days', 'paid short: what is left');
  eq(page([Y26], { 2026: { 1: 7500, 4: 22500 } }).taxDueCard('2026-12-16'), null, 'paid: no reminder');
  eq([0, 1, 2, 30].map(P.estDaysText), ['due today', 'due tomorrow', 'due in 2 days', 'due in 30 days'], 'how soon, in words');
}

// ---- Cash Flow: the payment due in a given calendar month ----
{
  const P = page([Y26], { 2026: { 1: 7500 } });
  const inMonth = (y, m, from, to) => { const r = P.payIn(P.estSchedule(from, to, '2026-12-12'))({ year: y, month: m }); return r && { year: r.year, q: r.n, due: r.due, paid: r.paid }; };
  eq(inMonth(2027, 1, 2026, 2027), { year: 2026, q: 4, due: '2027-01-15', paid: null }, 'January holds last year\'s Q4 with its exact date');
  eq(inMonth(2025, 6, 2025, 2025), { year: 2025, q: 2, due: '2025-06-16', paid: null }, 'June 2025: Q2, rolled to Monday the 16th');
  eq(inMonth(2023, 4, 2023, 2023).due, '2023-04-18', 'April 2023: Q1 rolled past the weekend and Emancipation Day');
  eq(inMonth(2024, 1, 2023, 2024).due, '2024-01-16', 'January 2024: Q4 2023 rolled past MLK Day');
  eq(inMonth(2026, 4, 2026, 2026).paid, 7500, 'a paid mark is carried');
  eq(page([Y26], { 2026: { 1: 7500, 3: 1800 } }).payIn(page([Y26], { 2026: { 1: 7500, 3: 1800 } }).estSchedule(2026, 2026, '2026-12-12'))({ year: 2026, month: 9 }).paid,
    1800, '... a part payment too');
  for (const m of [2, 3, 5, 7, 8, 10, 11, 12]) eq(inMonth(2026, m, 2025, 2026), null, `month ${m} has no payment due`);
  for (let y = 2020; y <= 2040; y++) {
    const pay = P.payIn(P.estSchedule(y - 1, y, '2026-12-12'));
    for (const m of [1, 4, 6, 9]) eq(+pay({ year: y, month: m }).due.slice(5, 7), m, `${y}-${m}: the rolled date stays in its month`);
  }
}

// ---- Cash Flow's starting reserve: months of set-aside already banked toward the next payment ----
{
  const P = page([]);
  eq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(P.estMonthsBanked), [4, 1, 2, 3, 1, 2, 1, 2, 3, 1, 2, 3],
    'Jan: Sep-Dec banked for Q4; Feb-Apr: Jan.. for Q1; May-Jun: Apr.. for Q2; Jul-Sep: Jun.. for Q3; Oct-Dec: Sep.. for Q4');
  for (const bad of [0, 13, 1.5, '', null, undefined, 'x', NaN]) eq(P.estMonthsBanked(bad), 0, `month ${String(bad)}: nothing banked`);
  // Bank a twelfth of the year's tax each month and pay a quarter on each due month: starting from the banked
  // months, the reserve never runs below zero, whatever month the 12-month outlook (or the next year) begins.
  for (let start = 1; start <= 12; start++) {
    let r = P.estMonthsBanked(start), low = Infinity;
    for (let i = 0; i < 24; i++) { const m = (start - 1 + i) % 12 + 1; r += 1; if (P.EST_PAY_MONTH[m]) r -= 3; low = Math.min(low, r); }
    ok(low >= 0, `outlook starting in month ${start}: the reserve never goes negative`);
    ok(P.estMonthsBanked(start) <= 4, `month ${start}: at most one payment's stretch (4 months) is banked`);
  }
}

// ---- calendar file: the next four unpaid payments, valid iCalendar, dates only ----
{
  const P = page([Y26], {});
  const up = P.estUpcoming('2026-12-12', 4);
  eq(up.map(r => r.due), ['2027-01-15', '2027-04-15', '2027-06-15', '2027-09-15'], 'Dec 12: next four are Q4 2026 then Q1-Q3 2027');
  eq(page([Y26], { 2026: { 4: 30000 } }).estUpcoming('2026-12-12', 4).map(r => r.year + 'q' + r.n), ['2027q1', '2027q2', '2027q3', '2027q4'],
    'a quarter marked paid is skipped');
  eq(P.estUpcoming('2027-01-15', 1)[0].due, '2027-01-15', 'a payment due today is still included');
  eq(P.estUpcoming('2027-01-16', 1)[0].due, '2027-04-15', 'a passed one is not');
  const ics = P.estIcs(up, Date.parse('2026-12-12T10:00:00Z'));
  const lines = ics.split('\r\n');
  eq(lines[0], 'BEGIN:VCALENDAR', 'starts a calendar');
  eq(lines[lines.length - 2], 'END:VCALENDAR', 'ends it');
  eq(lines[lines.length - 1], '', 'with a trailing CRLF');
  ok(!/[^\r]\n/.test(ics), 'every line break is CRLF');
  ok(lines.every(l => Buffer.byteLength(l) <= 75), 'no line is longer than 75 octets (folded)');
  ok(/^[\x00-\x7f]*$/.test(ics), 'plain ASCII');
  eq((ics.match(/BEGIN:VEVENT/g) || []).length, 4, 'four events');
  eq((ics.match(/BEGIN:VALARM/g) || []).length, 8, 'two reminders each');
  const unfolded = ics.replace(/\r\n /g, '');
  ok(unfolded.includes('DTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270116'), 'all-day event on the exact due date');
  ok(unfolded.includes('UID:1040es-2026-q4@roost') && unfolded.includes('SUMMARY:Q4 2026 estimated tax due (Form 1040-ES)'), 'stable UID and a clear title');
  ok(unfolded.includes('Sep-Dec 2026 income (Form 1040-ES)\\, plus'), 'commas in text are escaped');
  ok(unfolded.includes('TRIGGER:-P6DT15H') && unfolded.includes('TRIGGER:-PT15H'), 'reminders a week and a day ahead');
  eq((unfolded.match(/DTSTAMP:\S+/g) || []).filter(s => s !== 'DTSTAMP:20261212T100000Z').length, 0, 'stamped with the time it was made');
  ok(!/\$|\d+\.\d\d|22500|22,500/.test(unfolded.replace(/DTSTAMP:\S+/g, '')), 'no amounts in the file');
  eq(P.estIcs([], Date.parse('2026-12-12T10:00:00Z')).split('\r\n').filter(l => /VEVENT/.test(l)).length, 0, 'nothing due: an empty, valid calendar');
}

console.log(`taxquarters: ${n} checks passed`);
