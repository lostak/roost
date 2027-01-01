'use strict';
// Pay calendar (paycal.js, in the summary as DATA.paycal). The same test in Roost and HiStak.
// Synthetic carriers and policies only. Run: node test/paycal.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildPayCalendar, rhythmOf, windowsOf, addMonths, KINDS, STATUS } = require('../paycal.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// Weekly statements every Wednesday from Oct 1, 2025 to `end`. Each carrier is a rule: (statement's place in its
// month, statements in the month so far, date) -> what it paid on that statement (0 = nothing).
const DAY = 864e5;
function book(end, rules) {
  const recs = [];
  for (let t = Date.parse('2025-10-01T00:00:00Z'); t <= Date.parse(end + 'T00:00:00Z'); t += 7 * DAY) {
    const date = new Date(t).toISOString().slice(0, 10), m = date.slice(0, 7);
    const nth = recs.filter(r => r.date.slice(0, 7) === m).length + 1;
    const items = [];
    for (const [carrier, rule] of Object.entries(rules)) {
      const amt = rule(nth, date);
      if (amt) items.push({ section: 'commission', carrier, policy: carrier.slice(0, 3).toUpperCase() + '-' + (amt > 0 ? 1 : 2), client: 'SAMPLE, ' + carrier.toUpperCase(), product: 'TEST PLAN', payable: amt });
    }
    items.push({ section: 'advances', carrier: 'Every Co', policy: 'ADV-' + date, client: 'SAMPLE, NEW', product: 'TEST PLAN', payable: 300 });
    recs.push({ date, year: +date.slice(0, 4), pending: false, items });
  }
  return recs;
}
const AS_OF = '2026-11-18';   // the third Wednesday of November 2026: Nov 4, 11 and 18 are in
const rules = {
  'Every Co': () => 50,
  'Second Co': nth => (nth === 2 ? 200 : 0),                                     // the 2nd statement of the month (8th-14th)
  'Last Co': (nth, d) => (nth >= 4 && (Number(d.slice(8)) + 7 > 28) ? 80 : 0),   // the last statement of the month
  'First Co': (nth, d) => (nth === 1 && d.slice(0, 7) !== '2026-11' ? 120 : 0),   // the 1st, but November's didn't come
  'Twice Co': nth => (nth === 1 || nth === 3 ? 60 : 0),
  'Quarter Co': (nth, d) => (['2025-10', '2026-01', '2026-04', '2026-07', '2026-10'].includes(d.slice(0, 7)) && nth === 3 ? 900 : 0),
  'Late Co': (nth, d) => (d <= '2026-10-28' ? 40 : 0),                          // every statement, nothing in November
  'Gone Co': (nth, d) => (nth === 2 && d < '2026-06' ? 70 : 0),                  // stopped after May
  'Skip Co': (nth, d) => (nth === 2 && d.slice(0, 7) !== '2026-07' ? 90 : 0),    // July never came
  'Slip Co': (nth, d) => (d.slice(0, 7) === '2026-08' ? 0 : (nth === 2 || (nth === 1 && d.slice(0, 7) === '2026-09')) ? 110 : 0),   // August came in September
  'Low Co': (nth, d) => (nth === 2 ? (d.slice(0, 7) === '2026-09' ? 30 : 100) : 0),
  'New Co': (nth, d) => (d >= '2026-11-11' ? 25 : 0),
};
const recs = book(AS_OF, rules);
// things that must not count: a pending statement, one after asOf, a MISC line, an undated record
recs.push({ date: '2026-11-18', pending: true, items: [{ section: 'commission', carrier: 'Every Co', policy: 'P', product: 'TEST', payable: 9999 }] });
recs.push({ date: '2026-11-25', pending: false, items: [{ section: 'commission', carrier: 'First Co', policy: 'P', product: 'TEST', payable: 9999 }] });
recs[recs.length - 3].items.push({ section: 'commission', carrier: 'Every Co', policy: 'M', product: 'MISC', payable: 5000 });
recs.push({ date: null, items: [] });

const P = buildPayCalendar(recs, AS_OF, { missing: ['2026-03-11'], statements: ['2026-11-11'] });
const C = name => P.carriers.find(c => c.carrier === name);
const cells = name => Object.fromEntries(C(name).cells.map(c => [c.key, c.status]));

// ---- the frame: months, statements
eq(P.as_of, AS_OF, 'as of the newest statement');
eq([P.current, P.current_label, P.cadence, P.weekday], ['2026-11', 'Nov 2026', 7, 'Wednesday'], 'this month, the cadence and the usual weekday');
eq(P.current_done, false, 'November is still filling in (Nov 25 is due)');
eq(P.months.length, 14, 'twelve finished months, this one and next month');
eq([P.months[0].key, P.months[12].key, P.months[13].key], ['2025-11', '2026-11', '2026-12'], 'from a year ago to next month');
eq(P.months[12].statements, ['2026-11-04', '2026-11-11', '2026-11-18'], "this month's statements on file");
eq(P.months[12].to_come, ['2026-11-25'], 'and the one still to come');
eq(P.months.find(m => m.key === '2026-03').missing, ['2026-03-11'], 'a missing statement from the Review page lands in its month');
eq(P.months[13].to_come, ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30'], "next month's statements");
eq(P.next_statements[0], '2026-11-25', 'the next statement is a week after the newest');
ok(P.months[13].future && !P.months[12].future && P.months[11].complete, 'future and finished months are marked');

// ---- rhythms
eq(['Every Co', 'Second Co', 'Last Co', 'First Co', 'Twice Co', 'Quarter Co', 'Late Co', 'New Co'].map(c => C(c).kind),
  ['every', 'monthly', 'monthly', 'monthly', 'twice', 'quarterly', 'every', 'new'], 'each carrier\'s rhythm');
eq(C('Second Co').when, 'Once a month, usually the 8th–14th', 'a monthly carrier says when in the month');
eq(C('Second Co').windows, [{ from: 8, to: 14 }], 'from the days it paid on');
eq(C('Twice Co').when, 'Twice a month, around the 1st–7th and the 15th–21st', 'twice a month, both windows');
eq(C('Every Co').when, 'Every week', 'a carrier on every weekly statement');
eq(C('New Co').when, 'Not enough history yet', 'two payments are not a rhythm');

// ---- this month
eq(C('Every Co').status, 'paid', 'every statement, in this month');
eq(C('Every Co').this_month, { amount: 150, count: 3 }, 'pending, later, MISC and undated lines are left out');
eq(C('Every Co').to_come, 50, 'and the rest of its usual month is still to come (one more statement)');
eq(C('Second Co').status, 'paid', 'the 2nd-statement carrier paid on Nov 11');
eq(C('Second Co').next, { from: '2026-12-08', to: '2026-12-14' }, 'next: the same days next month');
eq(C('Last Co').status, 'due', 'the last-statement carrier is still to come');
eq(C('Last Co').due_by, '2026-11-30', 'by the end of the month');
eq(C('Last Co').to_come, 80, 'its usual month is still to come');
eq(C('First Co').status, 'late', 'the 1st-statement carrier missed its days (and a week of grace)');
eq(C('First Co').late_for, 'usually in by Nov 14', 'says by when it usually is in');
eq(C('Twice Co').status, 'paid', 'twice a month: both payments are in');
eq(C('Late Co').status, 'late', 'every statement, nothing on the last three');
eq(C('Late Co').late_for, 'nothing on the last 3 statements', 'says how many statements went by');
eq(C('Gone Co').status, 'stopped', 'nothing for months: stopped, not late');
eq(C('New Co').status, 'paid', 'a new carrier that paid');
eq(C('Quarter Co').status, 'quiet', 'a quarterly carrier between payments');
eq(C('Quarter Co').next.from.slice(0, 7), '2027-01', 'expected again in about three months');
eq(P.carriers.map(c => c.status).filter((s, i, a) => a.indexOf(s) === i), ['late', 'due', 'paid', 'quiet', 'stopped'], 'late first, stopped last');
ok(STATUS.includes('low') && KINDS.includes('twice'), 'the statuses and rhythms are exported');

// ---- the calendar
eq(cells('Skip Co')['2026-07'], 'missed', 'a month a monthly carrier skipped is missed');
eq(cells('Slip Co')['2026-08'], 'moved', 'a month that came in the next one is marked moved');
eq(cells('Slip Co')['2026-09'], 'paid', 'and the next month paid it');
eq(cells('Low Co')['2026-09'], 'low', 'a month well under the usual is low');
eq(cells('Low Co')['2026-08'], 'paid', 'a usual month is paid');
eq(cells('Gone Co')['2026-05'], 'paid', 'the stopped carrier paid through May');
eq(cells('Gone Co')['2026-07'], 'off', 'and is off after it, not missed');
eq(cells('Gone Co')['2026-12'], 'off', 'nothing expected from it next month');
eq(cells('First Co')['2026-11'], 'late', "this month's cell is late");
eq(cells('Last Co')['2026-11'], 'due', 'or due');
eq(cells('Every Co')['2026-12'], 'expected', 'next month is expected for a regular carrier');
eq(cells('Quarter Co')['2026-07'], 'paid', 'a quarterly carrier paid in its month');
eq(cells('Quarter Co')['2026-08'], 'none', 'and its quiet months are not missed');
eq(cells('New Co')['2026-10'], 'none', 'nothing before a carrier first paid');
eq(C('Second Co').cells.find(c => c.key === '2026-10'), { key: '2026-10', amount: 200, n: 1, status: 'paid' }, 'a cell has the amount and how many payments');
eq(C('Every Co').usual, 200, "the usual month is the middle of the last six it paid (4 or 5 statements)");
eq(C('Every Co').last_paid, { date: '2026-11-18', amount: 50 }, 'the last payment');
eq(C('Second Co').policies, 1, 'policies paying in the last 120 days');

// ---- totals
const T = P.totals;
eq(T.late, { count: 2, usual: C('First Co').usual + C('Late Co').usual }, 'two carriers late, and their usual month');
eq(T.due.count, 1, 'one still due');
eq(T.stopped, 1, 'one stopped');
eq(T.paid, P.carriers.reduce((s, c) => s + c.this_month.amount, 0), 'paid this month: every carrier\'s November');
eq(T.to_come, Math.round(P.carriers.filter(c => c.status !== 'stopped').reduce((s, c) => s + c.to_come, 0) * 100) / 100, 'still to come adds up');
eq(T.expected, Math.round((T.paid + T.to_come) * 100) / 100, 'expected = in + to come');
eq(T.next_month.key, '2026-12', 'next month');
ok(T.next_month.expected > 0 && T.next_month.count >= 8, 'next month expects the regular carriers');
ok(!P.carriers.some(c => c.status === 'stopped' && c.next_month), 'nothing from a stopped carrier next month');

// ---- a finished month: low applies to carriers on every statement too
{
  const recs2 = book('2026-11-25', { 'Every Co': (nth, d) => (d.slice(0, 7) === '2026-11' ? (nth === 1 ? 50 : 0) : 50) });
  const Q = buildPayCalendar(recs2, '2026-11-25');
  eq(Q.current_done, true, 'after the last statement of the month, the month is finished');
  eq(Q.carriers[0].status, 'late', 'three statements with nothing is late, even in a finished month');
  const R = buildPayCalendar(book('2026-11-25', { 'Every Co': (nth, d) => (d.slice(0, 7) === '2026-11' && nth > 1 && nth < 4 ? 0 : 50) }), '2026-11-25');
  eq(R.carriers[0].status, 'low', 'paid on the last statement but well under the usual month: low');
  eq(R.carriers[0].to_come, 0, 'nothing more to come in a finished month');
}

// ---- edges
const E = buildPayCalendar([], AS_OF);
eq([E.as_of, E.carriers.length, E.months.length, E.totals.paid], [AS_OF, 0, 0, 0], 'no statements: empty');
eq(buildPayCalendar(recs, null).as_of, null, 'no newest statement: empty');
eq(buildPayCalendar(recs, 'garbage').carriers, [], 'a bad date: empty');
eq(buildPayCalendar(null, AS_OF).carriers, [], 'no records at all: empty');
const neg = book(AS_OF, { 'Every Co': () => 50 });
neg[neg.length - 1].items.push({ section: 'commission', carrier: 'Every Co', policy: 'X', product: 'TEST', payable: -20 });
eq(buildPayCalendar(neg, AS_OF).carriers[0].this_month.amount, 130, 'an adjustment counts against its month');
const blank = book(AS_OF, { '': () => 10 });
eq(buildPayCalendar(blank, AS_OF).carriers[0].carrier, 'Unrecognized carrier', 'a line with no carrier is grouped as unrecognized');

// ---- plans whose first year is over: paid from January on, by what their carrier and line usually pay
{
  const on = { 'Every Co': (nth, d) => 50, 'Once Co': nth => nth === 2 ? 100 : 0 };
  const start = [{ carrier: 'Every Co', from: '2027-01-01', amount: 20 }, { carrier: 'Every Co', from: '2027-01-01', amount: 20 }, { carrier: 'Once Co', from: '2027-01-01', amount: 30 }, { carrier: 'Once Co', from: '2028-01-01', amount: 99 }, { carrier: 'Brand New', from: '2027-01-01', amount: 15 }, { carrier: 'Every Co', from: 'soon', amount: 7 }];
  const plain = buildPayCalendar(book('2026-12-30', on), '2026-12-30'), X = buildPayCalendar(book('2026-12-30', on), '2026-12-30', { starting: start }), by = (p, c) => p.carriers.find(x => x.carrier === c);
  eq([plain.totals.next_month.starting, by(plain, 'Every Co').starting], [{ n: 0, amount: 0 }, null], 'none starts: as before');
  eq([X.totals.next_month.starting, by(X, 'Every Co').starting, by(X, 'Once Co').starting], [{ n: 4, amount: 85 }, { n: 2, amount: 40, key: '2027-01' }, { n: 1, amount: 30, key: '2027-01' }], 'January: who begins, by carrier; not the one of a year later');
  eq([by(X, 'Every Co').next_month - by(plain, 'Every Co').next_month, by(X, 'Once Co').next_month - by(plain, 'Once Co').next_month, Math.round((X.totals.next_month.expected - plain.totals.next_month.expected) * 100) / 100], [40, 30, 85], 'on top of the usual month, and a carrier that has paid none yet is in the total');
  eq([X.totals.to_come, by(X, 'Every Co').usual, by(X, 'Every Co').status], [plain.totals.to_come, by(plain, 'Every Co').usual, by(plain, 'Every Co').status], 'December itself is as it was');
  eq(buildPayCalendar(book('2026-11-25', on), '2026-11-25', { starting: start }).totals.next_month.starting.n, 0, 'in November next month is December: nothing yet');
  // January's first statement is in, without Once Co
  const J = buildPayCalendar(book('2027-01-06', on), '2027-01-06', { starting: start }), J0 = buildPayCalendar(book('2027-01-06', on), '2027-01-06');
  eq([by(J, 'Once Co').to_come - by(J0, 'Once Co').to_come, by(J, 'Once Co').starting], [30, { n: 1, amount: 30, key: '2027-01' }], 'still to come in January: the usual and what begins');
  eq(by(J, 'Every Co').to_come - by(J0, 'Every Co').to_come, 40, 'a carrier that pays on every statement: the ones not in yet are still to come');
}

// ---- helpers
eq([addMonths('2026-11', 1), addMonths('2026-12', 1), addMonths('2026-01', -1), addMonths('2026-11', -12)], ['2026-12', '2027-01', '2025-12', '2025-11'], 'months roll over the year');
eq(rhythmOf(['2026-01-01', '2026-02-01'], 4.3, '2026-03-01').kind, 'new', 'two dates are not a rhythm');
eq(rhythmOf(['2025-01-15', '2025-07-15', '2026-01-15', '2026-07-15'], 4.3, '2026-08-01').kind, 'yearly', 'six months apart reads as once a year or so');
eq(windowsOf(['2026-08-10', '2026-09-12', '2026-10-09', '2026-11-11'], 'monthly', '2026-11-18'), [{ from: 9, to: 12 }], "this month's payment doesn't set the window");

// ---- the module stays portable: no Node modules, no I/O (Roost's phone builds run it in the browser)
const src = fs.readFileSync(path.join(__dirname, '..', 'paycal.js'), 'utf8');
ok(!/require\(/.test(src.replace(/^\s*\/\/.*$/gm, '')), 'paycal.js requires nothing');
ok(!/\bDate\.now\(|new Date\(\)/.test(src), 'and never reads the clock: everything is as of the newest statement');

console.log(`paycal: ${n} checks passed`);
