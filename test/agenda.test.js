'use strict';
// Agenda (agenda.js, in the summary as DATA.agenda): every dated thing the other pages know, on one list by day, the
// late ones first, and as a calendar file. The same test in Roost and HiStak. Synthetic names and amounts only; every
// date and figure worked out by hand. Run: node test/agenda.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const A = require('../agenda.js');
const { buildAgenda, toIcs, estTaxRows, whenText, personName, itemId } = A;
const { irsDueDate } = require('../aggregate.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const TODAY = '2026-12-20';   // a Sunday
const titles = g => g.items.map(i => i.title);
const find = (g, t) => g.items.find(i => i.title === t);

// ---- words ----
eq([0, 1, 2, 9, -1, -5].map(d => whenText(d, true)), ['Today', 'Tomorrow', 'In 2 days', 'In 9 days', '1 day late', '5 days late'], 'when a to-do falls');
eq([-1, -3].map(d => whenText(d, false)), ['Yesterday', '3 days ago'], 'a dated day in the past is never "late"');
eq(['SAMPLE, ALICE M', 'DE LA CRUZ, MARÍA', 'Walter Newman', 'MOCK', '', "O'BRIEN, PAT"].map(personName),
  ['Alice M Sample', 'María De La Cruz', 'Walter Newman', 'Mock', '', "Pat O'Brien"], 'a statement name the way people say it');

// ---- estimated tax: the IRS calendar ----
{
  const rows = estTaxRows(TODAY, (y, q) => y === 2026 && q <= 2, irsDueDate);
  eq(rows.map(r => `${r.year}Q${r.q} ${r.due}${r.paid ? ' paid' : ''}`), [
    '2025Q1 2025-04-15', '2025Q2 2025-06-16', '2025Q3 2025-09-15', '2025Q4 2026-01-15',
    '2026Q1 2026-04-15 paid', '2026Q2 2026-06-15 paid', '2026Q3 2026-09-15', '2026Q4 2027-01-15',
    '2027Q1 2027-04-15', '2027Q2 2027-06-15', '2027Q3 2027-09-15', '2027Q4 2028-01-18'],
    'last year to next: Jun 15 2025 is a Sunday (Mon 16th); Jan 15 2028 a Saturday and Mon 17th Martin Luther King Day (Tue 18th)');
  eq(rows.map(r => r.covers).slice(4, 8), ['Jan–Mar', 'Apr–May', 'Jun–Aug', 'Sep–Dec'], 'the months each payment covers');
}

// ---- one book, every source ----
const S = {
  reviews: { clients: [
    { id: 'aaaaaaaaaaa1', client: 'MOCK, CAROL', status: 'booked', on: '2026-12-22', next: 'Review booked for Dec 22, 2026.' },
    { id: 'aaaaaaaaaaa2', client: 'SPECIMEN, KATE', status: 'callback', on: '2026-12-18', next: 'Call back was due Dec 18, 2026.' },
    { id: 'aaaaaaaaaaa3', client: 'MOCK, BOB', status: 'tried', retry_on: '2026-12-21' },
    { id: 'aaaaaaaaaaa4', client: 'OLD, CALL', status: 'callback', on: '2026-11-19' },          // 31 days late: gone
    { id: 'aaaaaaaaaaa5', client: 'DONE, DAN', status: 'reviewed', on: '2026-12-21' },         // reviewed: nothing to do
  ] },
  prospects: { people: [
    { id: 'q1', name: 'Dina Mock', open: true, next: '2026-12-20', step: 'Send the Supplement quotes', stage_label: 'Appointment', line_label: 'Medicare Supplement' },
    { id: 'q2', name: 'Won Wanda', open: false, next: '2026-12-21', step: 'x' },               // closed
    { id: 'q3', name: 'No Date', open: true, next: null, step: 'Call' },
  ] },
  touch: { upcoming: [
    { id: 't1', kind: 'birthday', name: 'Alice Demo', client: 'DEMO, ALICE', date: '2026-12-20', status: 'open' },
    { id: 't2', kind: 'anniv', name: 'Bob Example', client: 'EXAMPLE, BOB', date: '2026-12-10', years: 1, status: 'open' },
    { id: 't3', kind: 'anniv', name: 'Eva Example', client: 'EXAMPLE, EVA', date: '2026-12-24', years: 3, status: 'open' },
    { id: 't4', kind: 'birthday', name: 'Sent Sam', client: 'SAM, SENT', date: '2026-12-21', status: 'done' },
  ] },
  followups: { items: [
    { id: 'f1', kind: 'ma_window', client: 'FICTION, NOAH', carrier: 'UnitedHealthcare', amount: 354, due: '2026-12-22', status: 'open' },
    { id: 'f2', kind: 'ma_window', client: 'PAST, PAM', carrier: 'Humana', amount: 333, due: '2026-12-19', status: 'open' },   // window over: gone
    { id: 'f3', kind: 'review', review: 'confirm', client: 'SPECIMEN, PAUL', due: '2026-12-16', why: 'Changing plan.', status: 'open' },
    { id: 'f4', kind: 'review', client: 'MOCK, CAROL', due: '2026-12-22', status: 'open' },   // the review itself: listed from Annual reviews
    { id: 'f5', kind: 'save', client: 'MOCK, ALICE', due: '2026-12-21', why: 'Left mid-year.', status: 'snoozed' },
    { id: 'f6', kind: 'cross_sell', client: 'X, Y', status: 'open' },
  ] },
  t65: { people: [
    { id: 'p1', name: 'June Fiction', stage: 'contacted', phase: 'window', window: { start: '2026-06-01', end: '2026-12-31', kind: 'iep' }, medigap: { start: '2026-09-01', end: '2027-02-28' } },
    { id: 'p2', name: 'Ruth Specimen', stage: 'appt', phase: 'window', signup_by: '2026-12-31', window: { start: '2026-10-01', end: '2027-04-30', kind: 'iep' }, medigap: { start: '2027-01-01', end: '2027-06-30' } },
    { id: 'p3', name: 'Vera Mock', stage: 'new', phase: 'working', window: { start: '2027-01-01', end: '2027-03-31', kind: 'sep' }, medigap: {} },
    { id: 'p4', name: 'Ike Specimen', stage: 'enrolled', phase: 'enrolled', window: { start: '2026-06-01', end: '2026-12-31', kind: 'iep' } },
  ] },
  apps: { items: [
    { id: 'a1', name: 'Walter Newman', carrier: 'UnitedHealthcare', line: 'Medicare Advantage', status: 'waiting', due: '2027-02-15', expected: 354 },
    { id: 'a2', client: 'TESTER, JACK', carrier: 'Humana', line: 'Med Supp', status: 'late', due: '2026-10-25', expected: 204.5 },   // 56 days late: money, stays
    { id: 'a3', name: 'Ruth Sample', carrier: 'Aetna', line: 'Med Supp', status: 'late', due: '2026-09-15' },                   // 96 days: gone
    { id: 'a4', name: 'Paid Pat', carrier: 'Aetna', status: 'paid', due: '2026-12-30' },
  ] },
  disputes: { items: [
    { id: 'd1', carrier: 'Aetna', open: true, next: '2026-12-18', ref: 'AET-88213', amount: 128, kind_label: 'Residual didn’t come in', client: 'TESTER, PAUL' },
    { id: 'd2', carrier: 'Humana', open: false, next: '2026-12-21' },
  ] },
  paycal: { as_of: '2026-12-16', carriers: [
    { carrier: 'Mutual of Omaha', status: 'late', usual: 731.64, next: { from: '2026-12-02', to: '2026-12-02' }, late_for: 'nothing on the last 2 statements' },
    { carrier: 'Humana', status: 'paid', usual: 1193.05, when: 'Once a month, usually the 8th–14th', next: { from: '2027-01-08', to: '2027-01-14' } },
    { carrier: 'Wellcare', status: 'due', usual: 263.47, when: 'Once a month, usually the 24th–30th', due_by: '2026-12-30', next: { from: '2026-12-24', to: '2026-12-30' } },
    { carrier: 'Gone Co', status: 'stopped', usual: 10, next: { from: '2026-12-23', to: '2026-12-23' } },
  ] },
  ready: { plan_year: 2028, ready_by: '2027-10-01', totals: { todo: 2, due: 0, late: 0 },
    dated: [{ id: 'r4', name: 'Texas license (Health & Life)', expires: '2027-01-31', note: 'Ask about the fee', ce: { met: false, left: 10 } }, { id: 'r6', name: 'E&O insurance (Sample Mutual)', expires: '2027-04-30' }] },
  cbwatch: { items: [
    { safe_on: '2027-01-01', at_risk: 42.67 }, { safe_on: '2027-01-01', at_risk: 42.67 }, { safe_on: '2026-12-24', at_risk: 100.005 },
    { safe_on: '2026-12-19', at_risk: 50 }, { safe_on: '2027-06-01', at_risk: 70 }, { safe_on: '2027-01-01', at_risk: 0 },
  ] },
};
const TAX = estTaxRows(TODAY, () => false, irsDueDate);
const G = buildAgenda(S, { today: TODAY, tax: TAX });

eq(titles(G), [
  // late, oldest first: what's still to do, past its day
  'Not paid: Jack Tester’s Humana Med Supp',              // Oct 25, 56 days (money owed: up to 90)
  'Mutual of Omaha residual is late',                      // Dec 2, the day it should have come
  'Bob Example: a year with you',                          // Dec 10
  'Check Paul Specimen’s plan change went through',        // Dec 16
  'Call Kate Specimen back about their review',            // Dec 18: a review before a dispute (kind order)
  'Chase Aetna (AET-88213)',
  // today
  'Dina Mock: Send the Supplement quotes', 'Alice Demo’s birthday',
  // tomorrow
  'Try Bob Mock again for their review',
  // Dec 22: to-dos first, then the dated day
  'Annual review with Carol Mock', 'Noah Fiction’s Medicare Advantage passes 90 days',
  // Dec 24
  'Eva Example: 3 years with you', '$100 of advances stop being at risk',
  // Dec 30, 31
  'Wellcare residual due',
  'Ruth Specimen: sign up by today for cover from the 1st', 'June Fiction’s Initial Enrollment Period closes',
  // Jan 1: Vera's window, advances turning safe, OEP
  'Vera Mock’s Special Enrollment Period opens', '$85 of advances stop being at risk', 'OEP opens: one Medicare Advantage switch until Mar 31',
  'Humana residual expected',
  'Q4 2026 estimated tax due',
  'Texas license (Health & Life) expires',
  'UnitedHealthcare commission due for Walter Newman',   // Feb 15, three days inside the 60
], 'every source on one list: late first (oldest first), then by day, to-dos before dated days, then kind order');

// what's left out, and why
for (const t of ['Call Old Call back about their review', 'Won Wanda: x', 'Sent Sam’s birthday', 'Save call: Alice Mock', 'Pam Past’s Medicare Advantage passes 90 days',
  'Ike Specimen’s Initial Enrollment Period closes', 'Chase Humana', 'Gone Co residual expected', 'Not paid: Ruth Sample’s Aetna Med Supp', 'Q3 2026 estimated tax due',
  'E&O insurance (Sample Mutual) expires', '2 certifications to finish for 2028 plans', 'AEP opens', 'Ruth Specimen’s Initial Enrollment Period closes',
  'June Fiction’s Medigap open enrollment ends'])   // Feb 28: past the 60 days
  ok(!titles(G).includes(t), 'left out: ' + t);
ok(!titles(G).some(t => /Carol Mock/.test(t) && t !== 'Annual review with Carol Mock'), 'a review is listed once (from Annual reviews, not again from Follow-ups)');

// each entry, field by field
eq(find(G, 'Call Kate Specimen back about their review'), { id: itemId('review', 'raaaaaaaaaaa2', '2026-12-18'), date: '2026-12-18', kind: 'review', kind_label: 'Annual review',
  task: true, late: true, days: -2, when: '2 days late', title: 'Call Kate Specimen back about their review', detail: 'Call back was due Dec 18, 2026.', view: 'reviews', tone: 'bad', src: 'aaaaaaaaaaa2' },
  'a late call back: two days late, red, opens Annual reviews at the client');
eq(find(G, 'Dina Mock: Send the Supplement quotes'), { id: itemId('prospect', 'pq1', TODAY), date: TODAY, kind: 'prospect', kind_label: 'Prospect', task: true, late: false,
  days: 0, when: 'Today', title: 'Dina Mock: Send the Supplement quotes', detail: 'Appointment · Medicare Supplement', view: 'prospects', tone: 'warn', src: 'q1' }, 'a prospect step today');
const cw = find(G, '$85 of advances stop being at risk');
eq([cw.amount, cw.detail, cw.task, cw.tone, cw.view], [85.34, '2 policies pass the day a carrier could take an advance back.', false, 'ok', 'watch'],
  'advances turning safe: summed per day to the cent (42.67 + 42.67), nothing at risk and days past or beyond the list left out');
eq(find(G, '$100 of advances stop being at risk').amount, 100.01, 'half a cent rounds up');
const ap = find(G, 'Not paid: Jack Tester’s Humana Med Supp');
eq([ap.late, ap.days, ap.when, ap.amount, ap.detail, ap.view, ap.src], [true, -56, '56 days late', 204.5, 'Expected $205.', 'apps', 'a2'], 'a commission not paid: money owed stays up to 90 days');
const mo = find(G, 'Mutual of Omaha residual is late');
eq([mo.date, mo.late, mo.amount, mo.detail], ['2026-12-02', true, 731.64, 'Usually $732; nothing on the last 2 statements.'], 'a late carrier: on the day it should have paid');
const wc = find(G, 'Wellcare residual due');
eq([wc.date, wc.task, wc.days, wc.detail], ['2026-12-30', false, 10, 'Usually $263, once a month, usually the 24th–30th.'], 'a carrier due: its due-by day');
eq(find(G, 'Ruth Specimen: sign up by today for cover from the 1st').task, true, 'the sign-up-by day is a to-do');
eq(find(G, 'June Fiction’s Initial Enrollment Period closes').task, false, 'a window closing is a day to know');
eq(find(G, 'Texas license (Health & Life) expires').detail, 'Renew it. 10 CE hours to go. Ask about the fee', 'a license to renew, with the hours still missing and its note');
eq(find(G, 'Q4 2026 estimated tax due').detail, 'Form 1040-ES for Sep–Dec income, and your state’s. Mark it paid on Taxes.', 'estimated tax, with the months it covers');

// totals and Home
eq(G.totals, { count: 23, late: 6, today: 2, week: 7, tasks: 14, week_tasks: 5 }, 'totals: 23 in all, 6 late, 2 today, 7 in the next 7 days (5 of them to do), 14 to-dos');
eq(G.by_kind, { app: 2, pay: 3, touch: 3, followup: 2, review: 3, dispute: 1, prospect: 1, t65: 3, watch: 2, season: 1, tax: 1, ready: 1 }, 'by kind');
eq([G.today, G.ahead, G.to], [TODAY, 60, '2027-02-18'], 'the list runs 60 days ahead');
eq(G.days.slice(0, 3).map(d => [d.label, d.count, d.tasks]), [['Today', 2, 2], ['Tomorrow', 1, 1], ['Tue, Dec 22', 2, 1]], 'day headings: today, tomorrow, then the weekday');
eq(G.home.rows.map(r => r.title), titles(G).slice(0, 4), 'Home: the late ones first');
eq([G.home.late, G.home.week, G.home.more], [6, 5, G.home.count - 4], 'Home: 6 late, 5 to do this week');

// ---- the edges of the window ----
{
  const at = d => buildAgenda({ prospects: { people: [{ id: 'q', name: 'Edge', open: true, next: d, step: 's' }] } }, { today: TODAY }).items.filter(i => i.kind === 'prospect').map(i => i.when);
  eq([at('2027-02-18'), at('2027-02-19'), at('2026-11-20'), at('2026-11-19'), at('2026-02-30')], [['In 60 days'], [], ['30 days late'], [], []],
    'the last day ahead is in, the next is out; late for 30 days, then gone; a date that doesn’t exist is skipped');
  const long = buildAgenda({ prospects: { people: [{ id: 'q', name: 'E', open: true, next: '2027-12-01', step: 's' }] } }, { today: TODAY, days: 400 });
  eq([long.ahead, long.items.some(i => i.kind === 'prospect'), buildAgenda({}, { today: TODAY, days: 5000 }).ahead, buildAgenda({}, { today: TODAY, days: -3 }).ahead], [400, true, 400, 1],
    'how far ahead: up to 400 days, at least 1');
  eq(buildAgenda(null, { today: '2026-03-25' }).items.map(i => i.title), ['OEP closes today'], 'an empty book still has the Medicare calendar');
  { const b = win => buildAgenda({ touch: { upcoming: [{ id: 'b', kind: 'birthday', name: 'Vera Virginia', date: '2027-01-05', status: 'open', win }] } }, { today: TODAY }).items.find(i => i.kind === 'touch');
    eq([b().detail, b({ state: 'Virginia', closes: '2027-03-06' }).detail], ['Send a card or call.', 'Send a card or call. Virginia lets them change their Med Supp until Mar 6, 2027.'], 'a birthday that opens a Med Supp window says so'); }
  ok(buildAgenda({}, { today: 'nope' }).today.match(/^\d{4}-\d{2}-\d{2}$/), 'a bad today falls back to the real one');
}

// ---- estimated tax: late only when the agent marks payments here ----
{
  const unt = buildAgenda({}, { today: '2026-10-01', tax: estTaxRows('2026-10-01', () => false, irsDueDate) });
  eq(unt.items.filter(i => i.kind === 'tax').map(i => i.title), [], 'nothing marked paid ever: a payment already past isn’t called late (it may have been paid elsewhere)');
  const tr = buildAgenda({}, { today: '2026-10-01', tax: estTaxRows('2026-10-01', (y, q) => y === 2026 && q === 1, irsDueDate) });
  eq(tr.items.filter(i => i.kind === 'tax').map(i => `${i.title} ${i.when}`), ['Q3 2026 estimated tax due 16 days late'],
    'marks payments here: Q3 not marked is late (16 days, up to 90); Q2 is 108 days late, past 90: gone');
  const soon = buildAgenda({}, { today: '2027-01-02', tax: estTaxRows('2027-01-02', (y, q) => y === 2026 && q < 4, irsDueDate) });
  eq(soon.items.filter(i => i.kind === 'tax').map(i => `${i.date} ${i.when}`), ['2027-01-15 In 13 days'], 'last year’s Q4 comes up in January');
}

// ---- last year's 1099s ----
{
  const { taxForms } = A, car = (carrier, net, chargebacks) => ({ carrier, net, chargebacks: chargebacks || 0 });
  const years = { years: [{ year: 2025, by_carrier: [car('Humana', 700), car('Cigna', 599.99)] }, { year: 2026, by_carrier: [car('Humana', 9000), car('Aetna', 1500, -600), car('Cigna', 1999.99), car('GTL', 2000), car('Other', 9000)] }] };
  const f = (today, typed, staff) => taxForms(today, years, typed, staff, irsDueDate), on = (today, typed, staff) => buildAgenda({}, { today, forms: f(today, typed, staff) }).items.filter(i => i.kind === 'form').map(i => [i.date, i.when, i.title, i.view, i.task]);
  eq(f('2027-01-10'), { year: 2026, from: 2000, due: '2027-02-01', owed: 3, missing: ['Humana', 'Aetna', 'GTL'], started: false, staff: 0 }, '$2,000 for 2026, on what was paid before chargebacks; January 31, 2027 is a Sunday, so Monday');
  eq([f('2026-01-10').from, f('2026-01-10').missing, f('2026-01-10').due], [600, ['Humana'], '2026-02-02'], '$600 through 2025; January 31, 2026 is a Saturday');
  eq([f('2029-01-10'), f('2026-05-01', { 2025: { Humana: 700 } }).missing], [null, []], 'no pay that year: nothing to say; one put in isn’t missing');
  eq(on('2027-01-10'), [['2027-02-01', 'In 22 days', 'Your 2026 1099s should be here', 'yearend', true]], 'on the day they’re due');
  eq(on('2027-02-10'), [], 'none put in here: after the day the app can’t know, and says nothing');
  eq(on('2027-02-10', { 2026: { Humana: 9000 } }), [['2027-02-01', '9 days late', 'Still to come: the 2026 1099s from Aetna, GTL', 'yearend', true]], 'one put in: the others are named');
  eq(on('2027-02-10', { 2026: { Humana: 9000, Aetna: 2100, GTL: 0 } }), [], 'all of them in ($0 typed counts)');
  eq(on('2027-01-10', { 2026: { __all__: 22000 } }), [], 'one from the agency covers them all');
  eq(on('2027-01-10', { 2026: { Humana: 1, Aetna: 1, GTL: 1 } }, 2000), [['2027-02-01', 'In 22 days', 'Last day to send your own 2026 1099s', 'yearend', false]], 'the agent’s own, to people paid for help');
  eq(on('2027-02-02', { 2026: { __all__: 1 } }, 9999), [], '... gone after the day'); eq(on('2027-01-10', { 2026: { __all__: 1 } }, 1999.99), [], '... and only from the limit on');
}

// ... from the whole book: the year's statements, the amounts put in (each app keeps them in its own place) and the costs logged
{
  const { buildSummary } = require('../aggregate.js'), { bigBook } = require('./fixtures/big-book.js'), roost = !fs.existsSync(path.join(__dirname, '..', 'app.css'));
  const book = bigBook({ clients: 60, weeks: 40 }), y = Math.max(...book.map(r => +String(r.date).slice(0, 4))), costs = { items: { k1: { d: `${y}-03-02`, a: 700, g: 'staff', t: 'Pat, phone calls' } }, n: 2 };
  const at = (day, typed, c) => buildSummary(JSON.parse(JSON.stringify(book)), roost ? { today: day, profile: { tax: { form1099: typed }, costs: c } } : { today: day, form1099: typed, costs: c }).agenda.items.filter(i => i.kind === 'form').map(i => i.title);
  const first = at(`${y + 1}-01-10`), all = Object.fromEntries((buildSummary(JSON.parse(JSON.stringify(book)), { today: `${y + 1}-01-10` }).tax_years.years.find(x => x.year === y).by_carrier).map(c => [c.carrier, 1]));
  eq(first, [`Your ${y} 1099s should be here`], 'on the Agenda in January');
  eq(at(`${y + 1}-01-10`, { [y]: all }, y < 2026 ? costs : undefined), y < 2026 ? [`Last day to send your own ${y} 1099s`] : [], 'all put in: only the agent’s own are left');
  const big = 'Athene'; ok(all[big], 'the book has it'); const part = { ...all }; delete part[big]; eq(at(`${y + 1}-02-20`, { [y]: part }), [`Still to come: the ${y} 1099 from ${big}`], 'and the one still to come');
}

// ---- the ids: the same thing on the same day keeps its id ----
{
  const again = buildAgenda(JSON.parse(JSON.stringify(S)), { today: TODAY, tax: TAX });
  eq(again.items.map(i => i.id), G.items.map(i => i.id), 'built again: the same ids');
  ok(new Set(G.items.map(i => i.id)).size === G.items.length, 'every id unique');
  ok(G.items.every(i => /^[a-f0-9]{12}$/.test(i.id)), 'ids are 12 hex digits');
  ok(itemId('review', 'r1', '2026-12-22') !== itemId('review', 'r1', '2026-12-23'), 'a call moved to another day is a new event');
  const S2 = JSON.parse(JSON.stringify(S)); S2.followups.items.forEach((f, i) => { f.id = 'other' + i; });
  eq(buildAgenda(S2, { today: TODAY, tax: TAX }).items.map(i => i.id), G.items.map(i => i.id),
    'a follow-up keeps its id whatever the app hashes its own ids with (Roost and HiStak hash them differently), so a calendar file from either updates the same events');
}

// ---- the calendar file ----
{
  const STAMP = Date.UTC(2026, 11, 20, 15, 4, 5);
  const ics = toIcs(G, { app: 'Roost', stamp: STAMP });
  const lines = ics.split('\r\n');
  eq([lines[0], lines[1], lines[2], lines[5], lines[lines.length - 2], lines[lines.length - 1]],
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Roost//Agenda//EN', 'X-WR-CALNAME:Roost agenda', 'END:VCALENDAR', ''], 'a calendar, CRLF line ends');
  ok(!/[^\r]\n/.test(ics), 'every line ends in CRLF');
  const ev = ics.split('BEGIN:VEVENT').slice(1);
  eq(ev.length, G.items.filter(i => !i.late).length, 'one event per day shown; a late one has no day left to put in a calendar');
  const carol = ev.find(e => e.includes('SUMMARY:Annual review with Carol Mock'));
  ok(carol.includes(`UID:${find(G, 'Annual review with Carol Mock').id}@roost\r\n`), 'the UID is the entry id, so a newer file updates the same event');
  ok(carol.includes('DTSTAMP:20261220T150405Z\r\nDTSTART;VALUE=DATE:20261222\r\nDTEND;VALUE=DATE:20261223\r\n'), 'an all-day event: the day, ending the next day');
  ok(carol.includes('BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Annual review with Carol Mock\r\nTRIGGER:-PT15H\r\nEND:VALARM'), 'a to-do: a reminder at 9 AM the day before');
  const oep = ev.find(e => e.includes('SUMMARY:OEP opens'));
  ok(!oep.includes('VALARM'), 'a dated day: no reminder');
  ok(oep.replace(/\r\n /g, '').includes('SUMMARY:OEP opens: one Medicare Advantage switch until Mar 31\r\n'), 'the summary (unfolded)');
  ok(ev.find(e => e.includes('Chase')) === undefined, 'the late dispute isn’t in the file');
  const wc2 = ev.map(e => e.replace(/\r\n /g, '')).find(e => e.includes('SUMMARY:Wellcare residual due'));
  ok(wc2.includes('DESCRIPTION:Usually $263\\, once a month\\, usually the 24th–30th.\\nPay in Roost.\r\n') && wc2.includes('CATEGORIES:Pay\r\n'), 'commas escaped, the detail and where it lives');
  const octets = l => Buffer.byteLength(l, 'utf8');
  ok(lines.every(l => octets(l) <= 75), 'no line over 75 octets');
  const long = toIcs({ items: [{ id: 'abcdefabcdef', date: '2027-01-05', kind: 'touch', kind_label: 'Keep in touch', task: true, late: false,
    title: 'María José Ñúñez-Ölçer’s birthday; cake, flowers, “a card”'.repeat(2), detail: '' }] }, { app: 'HiStak', stamp: STAMP });
  const ll = long.split('\r\n');
  ok(ll.every(l => octets(l) <= 75), 'folded by octets with accents and curly quotes (never inside a character)');
  const unfolded = long.replace(/\r\n /g, '');
  ok(unfolded.includes('SUMMARY:' + 'María José Ñúñez-Ölçer’s birthday\\; cake\\, flowers\\, “a card”'.repeat(2) + '\r\n'), 'unfolded, the summary is whole; ; and , escaped');
  ok(unfolded.includes('UID:abcdefabcdef@histak') && unfolded.includes('Keep in touch in HiStak.'), 'the app name in the UID and the description');
  eq(toIcs(G, { app: 'Roost', stamp: STAMP, kinds: ['tax'] }).split('BEGIN:VEVENT').length - 1, 1, 'only the kinds asked for');
}

// ---- the page saves the very same file (its own copy of toIcs, in index.html / app.js) ----
{
  const ROOT = path.join(__dirname, '..');
  const src = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).find(t => t.includes('function agIcs(')); // a Windows checkout has CRLF
  ok(!!src, 'the page has agIcs');
  const body = src.slice(src.indexOf('function agIcs('));
  const fn = new Function(body.slice(0, body.indexOf('\n}\n') + 3) + '\nreturn agIcs;')();
  const STAMP = Date.UTC(2026, 11, 20, 15, 4, 5);
  for (const app of ['Roost', 'HiStak'])
    eq(fn(G.items, app, STAMP), toIcs(G, { app, stamp: STAMP }), `the page's calendar file is agenda.js's, byte for byte (${app})`);
}

console.log(`agenda: ${n} checks passed`);
