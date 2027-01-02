'use strict';
// Ask your book (askbook.js and its page block, the same in Roost and HiStak): a question in plain words gets the right
// number, and a question it can't answer gets none.
//   1. a small made-up book, every answer worked out by hand
//   2. the demo book: every month, quarter, carrier and product line asked in words, against sums taken straight from
//      the statements' lines (not from the summary the page reads)
//   3. a word it doesn't know, put anywhere in a good question, makes it say so instead of answering another question
//   4. the page: Search and the box on Insights show it, escaped, and leave ordinary searches alone
// Synthetic data only. Run: node test/askbook.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const A = require('../askbook.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- 1. by hand -----------------------------------------------------------------------------------------------------
// Two carriers, three clients, statements on Wednesdays from Nov 5 2025; today is Friday Mar 20 2026.
const MA = 'Medicare Advantage', MS = 'Med Supp', AN = 'Annuity';
//        date          carrier  family new  resid  cb   client
const LINES = [
  ['2025-11-05', 'Acme Health', MA, 300, 0, 0, 'MARCH, JUNE'], ['2025-12-03', 'Acme Health', MA, 0, 25, 0, 'MARCH, JUNE'],
  ['2025-12-03', 'Bluebird', MS, 200, 0, 0, "O'NEIL, PAT"], ['2026-01-07', 'Bluebird', MS, 0, 20, 0, "O'NEIL, PAT"],
  ['2026-01-07', 'Acme Health', MA, 0, 25.5, 0, 'MARCH, JUNE'], ['2026-01-14', 'Bluebird', AN, 1000, 0, 0, 'MARCH, JUNE'],
  ['2026-02-04', 'Acme Health', MA, 0, 25.5, 0, 'MARCH, JUNE'], ['2026-02-04', 'Bluebird', MS, 0, 20, 0, "O'NEIL, PAT"],
  ['2026-02-11', 'Acme Health', MA, 400, 0, 0, 'LEE, ANN'], ['2026-03-04', 'Acme Health', MA, 0, 25.5, -400, 'LEE, ANN'],
  ['2026-03-11', 'Bluebird', MS, 0, 20, 0, "O'NEIL, PAT"],
];
const uniq = l => [...new Set(l)], add = (l, f) => Math.round(l.reduce((s, x) => s + f(x), 0) * 100) / 100;
function splitOf(lines) {
  const dates = uniq(lines.map(l => l[0])), carriers = uniq(lines.map(l => l[1])), families = uniq(lines.map(l => l[2]));
  return { dates, carriers, families, rows: lines.map(l => [dates.indexOf(l[0]), carriers.indexOf(l[1]), families.indexOf(l[2]), l[3], l[4], l[5]]) };
}
const pol = (carrier, family, status, first_written, advances, residual, chargebacks) => ({ policy: 'P', carrier, family, product: family, status, first_written, advances, residual, chargebacks, net: advances + residual + chargebacks });
const BOOK = {
  series: uniq(LINES.map(l => l[0])).map(date => { const l = LINES.filter(x => x[0] === date), a = add(l, x => x[3]), r = add(l, x => x[4]), c = add(l, x => x[5]); return { date, advances: a, residual: r, chargebacks: c, bonus: date === '2026-01-14' ? 50 : 0, net: a + r + c + (date === '2026-01-14' ? 50 : 0) }; }),
  book_split: splitOf(LINES),
  chargebacks: { items: [{ date: '2026-03-04', carrier: 'Acme Health', family: MA, client: 'LEE, ANN', amount: -400 }], count_rate: 25, policies_charged_back: 1, policies_written: 4, by_carrier: [{ carrier: 'Acme Health', count_rate: 50, cb_policies: 1, written: 2 }] },
  clients: { list: [
    { client: 'MARCH, JUNE', policies: 2, advances: 1300, residual: 101.5, chargebacks: 0, net: 1401.5, last_paid: { date: '2026-03-04', amount: 25.5 }, detail: [pol('Acme Health', MA, 'Yes', '2025-11-05', 300, 101.5, 0), pol('Bluebird', AN, 'No Residual', '2026-01-14', 1000, 0, 0)],
      history: [{ k: 'written', d: '2025-11-05', a: 300 }, { k: 'residual', d: '2025-12-03', e: '2026-03-04', a: 101.5 }, { k: 'written', d: '2026-01-14', a: 1000 }] },
    { client: "O'NEIL, PAT", policies: 1, advances: 200, residual: 60, chargebacks: 0, net: 260, last_paid: { date: '2026-03-11', amount: 20 }, detail: [pol('Bluebird', MS, 'Yes', '2025-12-03', 200, 60, 0)], history: [] },
    { client: 'LEE, ANN', policies: 1, advances: 400, residual: 0, chargebacks: -400, net: 0, last_paid: { date: '2026-03-04', amount: -400 }, detail: [pol('Acme Health', MA, 'No', '2026-02-11', 400, 0, -400)], history: [] },
    { client: 'LEE, BO', policies: 0, advances: 0, residual: 0, chargebacks: 0, net: 0, detail: [], history: [] },
  ] },
  policies: [{ client: 'MARCH, JUNE', 2025: 25, 2026: 76.5, total: 101.5 }],
  paycal: { current: '2026-03', next_statements: ['2026-03-18', '2026-03-25'], carriers: [
    { carrier: 'Acme Health', when: 'Once a month, usually the 1st–7th', usual: 25.5, status: 'paid', last_paid: { date: '2026-03-04', amount: 25.5 }, next: { from: '2026-04-01', to: '2026-04-07' }, next_month: 25.5 },
    { carrier: 'Bluebird', when: 'Every week', usual: 20, status: 'late', last_paid: { date: '2026-03-11', amount: 20 }, next: { from: '2026-03-18', to: '2026-03-18' }, next_month: 20 }] },
  projections: { current_year: 2026, residual_annual: 546, net_annual: 5000, net_ytd: 1212 }, forecast: { projection_band: { low: 4000, high: 6000, year: 2026 } },
  value: { residual_annual: 546, monthly_residual: 45.5, book_value: { low: 1000, mid: 1500, high: 2000 } },
  retention: { totals: { persistency: 0.67, active: 2, lapsed: 1 } }, cbwatch: { totals: { at_risk: 500, expected: 60, policies: 2, safe_30: 100 } },
  lapses: { lapses: [{ client: 'LEE, ANN', carrier: 'Acme Health', family: MA, ended: '2026-03-04', status: 'open' }, { client: "O'NEIL, PAT", carrier: 'Bluebird', family: MS, ended: '2026-03-01', status: 'saved' }], by_year: [{ year: 2024, policies: 3, residual_year: 90, clawed: 200 }] },
  followups: { counts: { open: 2 }, items: [{ client: 'LEE, ANN', status: 'open', due: '2026-03-25' }, { client: "O'NEIL, PAT", status: 'open', due: '2026-03-21' }, { client: 'LEE, BO', status: 'done', due: '2026-03-01' }] },
  t65: { people: [{ name: 'Sam Test', turns65: '2026-04' }, { name: 'Kim Test', turns65: '2026-12' }, { name: 'Old Test', turns65: '2026-01' }, { name: 'In Test', turns65: '2026-04', enrolled: '2026-03' }] },
  touch: { clients: [{ client: "O'NEIL, PAT", name: "Pat O'Neil", b: '03-25', phone_fmt: '(303) 555-0101' }, { client: 'MARCH, JUNE', name: 'June March', b: '01-10', phone_fmt: '(303) 555-0102' }] },
};
const T = '2026-03-20', Q = q => A.ask(q, BOOK, { today: T });
const is = (q, head, value, more) => { const r = Q(q); ok(r && r.kind !== 'unsure', `answered: ${q} (${r && r.words})`); eq(r.head, head, q); if (value !== undefined) eq(r.value, value, q + ' (value)'); for (const k in more || {}) eq(r[k], more[k], `${q} (${k})`); return r; };
const row = (r, l) => (r.rows.find(x => x.l === l) || {}).v;

// ---- the agent's own work: costs, miles, prospects, appointments (added up by hand; today is Friday, March 20, 2026) ----
{
  const Costs = require('../costs.js'), Todos = require('../todos.js'), it = (d, a, g, t, o) => Object.assign({ d, a, g, t }, o), dr = (d, m, t) => ({ d, m, t });
  const items = [it('2026-01-10', 340.5, 'marketing', 'Postcards'), it('2026-03-02', 200, 'leads', 'Facebook leads'), it('2026-03-05', 38.5, 'meals', 'Lunch'), it('2026-03-06', 45, 'gas', 'Gas'), it('2025-12-10', 100, 'leads', 'Facebook leads'), it('2026-02-01', 60, 'phone', 'Phone bill'),
    dr('2026-03-03', 10.5, 'the bank'), dr('2026-02-03', 20, 'Alice'), dr('2025-11-03', 7, 'Bo')];
  const costs = Costs.buildCosts({ items: Object.fromEntries(items.map((x, i) => ['k' + (i + 1), x])) }, [], { today: T });
  const pr = (name, src, stage, added, o) => Object.assign({ id: 'q' + name, name, src, stage, stage_label: { new: 'New', contacted: 'Contacted', won: 'Won', lost: 'Lost' }[stage], open: stage === 'new' || stage === 'contacted', added }, o);
  const people = [pr('Ann New', 'online', 'new', '2026-03-10', { to_call: true }), pr('Bo Talk', 'mail', 'contacted', '2026-02-10'), pr('Cy Won', 'online', 'won', '2026-01-05', { closed: '2026-03-04', client: 'LEE, ANN', made: 900 }), pr('Di Won', 'mail', 'won', '2025-12-20', { closed: '2026-01-20', client: 'LEE, BO', made: 1200.25 }), pr('Ed Lost', 'mail', 'lost', '2026-01-08', { closed: '2026-02-02' })];
  let st = null; const add = (text, cid, date, time, how, o) => { st = Todos.applyAction(st, Object.assign({ action: 'add', text, date, time, how }, cid ? { cid } : {}, o), T).state; };
  add('Appointment with {c}', Todos.clientId('LEE, ANN'), '2026-03-20', '09:00', 'home'); add('Appointment with {c}', Todos.clientId("O'NEIL, PAT"), '2026-03-24', '14:00', 'place', { where: 'Blue Spruce Cafe' }); add('Appointment with {c}', Todos.clientId('LEE, ANN'), '2026-04-15', '10:30', 'phone'); add('Buy stamps', null, '2026-03-21');
  const D = Object.assign({}, BOOK, { costs, expenses: { config: { 2026: { crm: 120 }, 2025: { leads: 50 } } }, prospects: { people }, todos: Todos.buildTodos(st, BOOK.clients.list.map(c => c.client), { today: T }) });
  const W = (q, now) => A.ask(q, D, { today: T, now: now || '08:00' }), own = (q, head, value, more, now) => { const r = W(q, now); ok(r && r.kind !== 'unsure', `answered: ${q} (${r && r.words})`); eq([r.head, r.value], [head, value], q); for (const k in more || {}) eq(r[k], more[k], `${q} (${k})`); return r; };
  // 340.50 + 200 + 38.50 + 60, and the 120 typed for the year; gas is in the mileage rate
  let r = own('How much did I spend this year?', '$759.00', 759, { view: 'expenses', line: 'Costs this year so far', note: '$120.00 of it typed as a total for the year.', asks: true }); eq([row(r, 'Marketing'), row(r, 'Leads'), row(r, 'CRM / software')], ['$340.50', '$200.00', '$120.00'], 'by kind');
  own('what did I spend this month', '$238.50', 238.5, { line: 'Costs in March 2026', note: 'Without the totals typed for all of 2026.' }); own('expenses in february', '$60.00', 60); own('how much did i spend on leads', '$200.00', 200); own('how much did i spend on leads last year', '$150.00', 150, { note: '$50.00 of it typed as a total for the year.' });
  own('how much on gas this year', '$45.00', 45, { note: 'Already in the IRS rate per mile, so it isn’t added to your costs.' }); own('marketing costs this year', '$340.50', 340.5); own('spent on meals and marketing this year', '$379.00', 379); own('how much did i spend on my phone', '$60.00', 60);
  own('how many miles did I drive this year', '30.5 miles', 30.5, { line: 'Driven for work this year so far' }); own('mileage in 2025', '7 miles', 7); r = own('how many miles this month', '10.5 miles', 10.5); eq([row(r, 'Drives'), row(r, 'Off your taxable income')], ['1', '$7.61'], '10.5 miles at 72.5 cents');
  // half of the lunch, the drives (30.5 at 72.5 cents: 7.61 + 14.50), everything else whole
  r = own('how much can I deduct this year', '$761.86', 761.86); eq(row(r, 'Meals'), '$19.25', 'half of a meal'); own('what can i write off', '$761.86', 761.86);
  // two sales; 340.50 + 200 + 100 were for a source (postcards, Facebook)
  own('what does a sale cost me', '$320.25', 320.25, { view: 'prospects' }); own('How much did a sale cost in 2026?', '$540.50', 540.5);
  r = own('Which source paid the most?', 'Mailer', 1200.25); eq([row(r, 'Mailer'), row(r, 'Website or online')], ['$1,200.25 for $340.50', '$900.00 for $300.00'], 'each source'); own('what is my best lead source this year', 'Website or online', 900); own('where do my best clients come from', 'Mailer', 1200.25);
  r = own('how many prospects do i have', '2 open prospects', 2, { line: '5 prospects in all' }); eq([row(r, 'New'), row(r, 'Contacted')], ['1', '1'], 'by stage'); own('how many leads came in this month', '1 prospect', 1); own('leads in january', '2 prospects', 2); own('which prospects should i call', '1 prospect', 1, { line: 'To call now' });
  own('how many prospects did i win this year', '2 prospects', 2); own('prospects lost in february', '1 prospect', 1); own('what is my prospect win rate', '67%', 67); own('lead close rate last year', 'Not known yet', null);
  // appointments: today's is over once its time has come
  r = own('When is my next appointment?', 'Today, 9:00 AM', '2026-03-20', { line: 'Appointment with Ann Lee' }); eq([row(r, 'Where'), row(r, 'Confirmed')], ['At their home', 'Not asked yet'], 'where, and if they said yes');
  r = own('when is my next appointment', 'Tue, Mar 24, 2:00 PM', '2026-03-24', {}, '09:30'); eq(row(r, 'Where'), 'At Blue Spruce Cafe', 'the place'); own('how many appointments do i have next week', '1 appointment', 1, { line: 'Next week' }); own('appointments today', '1 appointment', 1); own('who are my appointments with', '3 appointments', 3); own('do i have any meetings in april', '1 appointment', 1);
  own('when is my appointment with pat oneil', 'Tue, Mar 24, 2:00 PM', '2026-03-24'); own('when is my appointment with june march', 'None', null); own('how many apointments this month', '2 appointments', 2);
  // what it can't answer it doesn't
  for (const q of ['how much did acme cost me', 'miles to alice', 'how much did i spend on zebras', 'how much did i spend next month', 'last appointment', 'compare my costs to last year', 'how many miles and how much did i spend', 'which prospects have dental', 'how much do my prospects pay', 'my average cost', 'deductible in march']) { const x = W(q); ok(x === null || x.kind === 'unsure', `not guessed: ${q} (${x && x.head})`); }
  // a client called Miles, or Lead, is still a client
  const M = Object.assign({}, D, { clients: { list: D.clients.list.concat({ client: 'STONE, MILES', policies: 1, advances: 50, residual: 5, chargebacks: 0, net: 55, detail: [pol('Bluebird', MS, 'Yes', '2026-01-03', 50, 5, 0)], history: [] }) } }), m = A.ask('how much did miles pay', M, { today: T }); eq([m.client, m.value], ['STONE, MILES', 55], 'a client called Miles');
  eq(A.examples(D).slice(0, 3), ['How much did I make this year?', 'When is my next appointment?', 'How much did I spend this year?'], 'and offered to try'); for (const q of A.examples(D)) { const x = W(q); ok(x && x.kind !== 'unsure', 'a question to try has an answer: ' + q); }
  for (const q of ['how much did i spend this year', 'how many miles did i drive', 'how much can i write off']) { const x = A.ask(q, Object.assign({}, D, { costs: { items: [], years: {} }, expenses: {} }), { today: T }); eq([x.head, x.value], ['Nothing kept yet', null], 'no costs kept: ' + q); }
  eq(A.examples(BOOK).length, 8, 'a book with none of that is asked what it was before');
}

// money: 1,000 + 400 new, 25.50*3 + 20*3 residual, -400 back, 50 bonus = 1,186.50 this year
let r = is('How much did I make this year?', '$1,186.50', 1186.5, { view: 'overview', asks: true });
eq([row(r, 'New business'), row(r, 'Residuals'), row(r, 'Chargebacks'), row(r, 'Bonuses and other'), r.note], ['$1,400.00', '$136.50', '-$400.00', '$50.00', '6 statements, Jan 7 to Mar 11, 2026.'], 'what it is made of, and what it was read from');
is('what did I earn in total', '$1,711.50', 1711.5);                 // plus 300 + 25 + 200 in 2025
is('how much did I make last year', '$525.00', 525);
is('income in december', '$225.00', 225, { line: 'Take-home pay in December 2025' });   // the last December, not the next one
is('how much did acme pay me in 2026', '$76.50', 76.5, { line: 'Paid by Acme Health this year so far' });
is('acme residuals february', '$25.50', 25.5);
is('Bluebird med supp residuals this year', '$60.00', 60);
is('how much annuity new business this quarter', '$1,000.00', 1000);
is('how much did i sell in january', '$1,000.00', 1000);
is('residuals since february', '$91.00', 91);                        // 25.50 + 20 + 25.50 + 20
is('residuals before december', '$0.00', 0);
is('how much did i make between january and february', '$1,541.00', 1541);
is('how much did I make on 1/14', '$1,050.00', 1050);
is('how much did i make in the last 30 days', '-$354.50', -354.5);    // Feb 19 on: 25.50 - 400 + 20
is('how much was my last check', '$20.00', 20);
is('chargebacks this year', '-$400.00', -400);
is('how much did I lose to chargebacks from acme', '-$400.00', -400);
is('how much bonus did i get this year', '$50.00', 50);
is('how much is medicare paying me', '$136.50', 136.5); // no annuity: 400 + 136.50 - 400
is('how much did i make in may', 'No statements then', null, { line: 'Your statements start Nov 5, 2025' });
is('how much did i make last week', '$20.00', 20);
is('how much did i make this week', 'Nothing yet', null, { kind: 'none', line: 'No statement yet this week' });
is('how much did i make in 2023', 'No statements then', null);
is('How much did I make in 2025?', '$525.00', 525, { note: '2 statements, Nov 5 to Dec 3, 2025. Your statements start Nov 5, 2025.' });
is('how much more did i make in january than december', 'Up 387%', 870.5); // 1,095.50 against 225
// "march" the month against June March the person
is('how much did i make in march', '-$354.50', -354.5);
is('how much did June March pay me', '$1,401.50', 1401.5, { client: 'MARCH, JUNE' });
is('how much did june march pay me this year', '$1,076.50', 1076.5);   // the annuity and three residuals
is('how much did oneil pay me', '$260.00', 260, { client: "O'NEIL, PAT" });
is("what is Pat O'Neil's phone number?", '(303) 555-0101');
is("when is pat o'neil's birthday", 'March 25');
is("when did o'neil last pay", 'Mar 11, 2026');
is('when did i write june march', 'Nov 5, 2025', '2025-11-05');
is('what plans does june march have', '1 active policy', 1); eq(Q('what plans does june march have').rows.map(x => x.v), ['since Nov 2025', 'paid once, Jan 2026'], 'each policy and since when');
is('how much did lee pay me', '2 clients', undefined, { kind: 'which' });
// counts
is('how many policies did i write this year', '2 policies', 2);
is('how many annuities have i sold', '1 policy', 1);
is('who did i write in december', '1 policy', 1); eq(Q('who did i write in december').rows[0].client, "O'NEIL, PAT", 'and who');
is('how many active policies do i have', '2 policies', 2);
is('how many clients do i have', '2 clients', 2);
is('how many clients have bluebird', '1 client', 1);
// Call lists count everyone in force, policies that pay once too. Where that isn't the same number, the answer says both.
{
  const rows = d => A.ask('how many clients do i have', d, { today: T }).rows.map(x => x.l + ': ' + x.v), three = { clients: [{}, {}, {}] };
  eq(rows({ ...BOOK, touch: three })[0], 'In force on your call lists, with the ones that pay once: 3', 'both numbers when they differ');
  eq(rows({ ...BOOK, touch: { clients: [{}, {}] } }).length, 1, 'once when they are the same');
  eq(rows(BOOK).length, 1, 'and without the lists, as before');
}
is('who has an annuity', '1 client', 1);                               // pays once: counted though it has no residual
is('who does not have a med supp', '1 client', 1); eq(Q('who does not have a med supp').rows[0].client, 'MARCH, JUNE', 'the one without');
is('how many new clients did i get this year', '1 new client', 1);
is('who left this year', '1 client', 1);                               // the saved one didn't leave
is('how many policies lapsed in 2024', '3 policies', 3);
is('who got charged back', '1 chargeback', 1);
is('what percent of policies get charged back', '25%', 25);
is('how many statements this year', '6 statements', 6);
// carriers and dates
is('when does acme pay', 'Apr 1 to Apr 7', '2026-04-01');
is('when does bluebird pay next', 'Late');
is('did acme pay in february', 'Yes', 25.5 + 400);
is('did bluebird pay in november', 'No', 0);
is('who is late', '1 carrier', 1);
is('when is my next statement', 'Mar 25', '2026-03-25');                // the 18th has gone by
is('which carrier pays me the most', 'Bluebird', 1260);                 // 200 + 1,000 + 60; Acme 700 + 101.50 - 400
is('acme vs bluebird this year', 'Bluebird', 1060);
is('income by carrier this year', '$1,136.50', 1136.5);
// ranks and averages
is('what was my best month', 'January 2026', 1095.5);
is('what was my worst month', 'December 2025', 225);                    // November (the first) and March (not over) are not whole
is('how much do i make a month on average', '$770.50', 770.5);          // January 1,095.50 and February 445.50
is('biggest chargeback', '-$400.00', -400);
is('who are my top clients', 'June March', 1401.5);
// this against last: the same weeks a year apart, or nothing to compare
is('am i up or down from last year', 'Nothing to compare', null);
// one page's answers
is('what is my book worth', 'About $1,500', 1500);
is('what am i on track to make this year', 'About $5,000', 5000);
is('how much will i make next month', 'About $46', 45.5);
is('what is my retention', '67%');
is('how much could still be charged back', '$500.00', 500);
is('who should i call', '2 follow-ups', 2); eq(Q('who should i call').rows.map(x => x.client), ["O'NEIL, PAT", 'LEE, ANN'], 'the soonest first');
is('who turns 65 next month', '1 person', 1);
is('who is turning 65 in december', '1 person', 1);
is('whose birthday is next week', '1 birthday', 1);
is('birthdays in january', '1 birthday', 1); eq(Q('birthdays in january').line, 'In January 2027', 'a birthday month is the next one');
// Med Supp windows (touch.js): who may change plans around a birthday with no health questions
{ const win = [{ client: "O'NEIL, PAT", name: "Pat O'Neil", open: true, opens: '2026-03-01', closes: '2026-04-29' }, { client: 'MARCH, JUNE', name: 'June March', open: false, opens: '2026-04-10', closes: '2026-06-08' }];
  const W = (q, windows) => A.ask(q, { ...BOOK, touch: { ...BOOK.touch, windows } }, { today: T });
  for (const q of ['who can switch their med supp', 'whose birthday window is open', 'birthday rule', 'med supp windows', 'which clients could switch their medicare supplement', 'guaranteed issue clients']) { const r = W(q, win); eq([r.kind, r.value, r.head, r.view], ['window', 2, '2 clients', 'touch'], q); }
  const r = W('birthday rule', win); eq([r.line, r.rows.map(x => `${x.l}: ${x.v}`)], ['1 can change their Med Supp now, 1 within 60 days', ["Pat O'Neil: until Apr 29", 'June March: from Apr 10']], 'who, and until or from when');
  eq([W('birthday rule', win.slice(0, 1)).line, W('birthday rule', win.slice(1)).line, W('birthday rule', []).head], ['Can change their Med Supp now', 'Can change their Med Supp within 60 days', '0 clients'], 'one of a kind, and nobody');
  for (const q of ['who can change their medicare advantage', 'which clients are in the chargeback window', 'can i change my goal']) ok((W(q, win) || {}).kind !== 'window', `not about that: ${q}`); }
// typed as people type
is('How mcuh did I maek this yaer', '$1,186.50', 1186.5);
is('RESIDAULS FROM ACME, FEBURARY', '$25.50', 25.5);
is('what’s my income ytd?', '$1,186.50', 1186.5);

// not answered: never a number for a question that wasn't asked
for (const q of ['how much did zebra pay me', 'how much tax do i owe', 'how many clients do i have in florida', 'what changed this month', 'how much did june march pay me in february', 'why is the sky blue', 'acme', 'march',
  'how many active policies did i have last year', 'who called me', 'how much will i make in annuities next month', 'who left in december 2024', 'how much bonus from acme', 'residuals and chargebacks this year'])
  eq((Q(q) || { kind: 'unsure' }).kind, 'unsure', 'not answered: ' + q);
eq(Q('how much did zebra pay me').words, ['zebra'], 'and it says which word it was');
for (const q of ['', ' ', '?', '...', null, undefined, '<b>', '((((', 'a'.repeat(5000)]) { const x = A.ask(q, BOOK, { today: T }); ok(x === null || x.kind === 'unsure', 'nothing to answer'); }
eq([A.ask('how much did i make', null), A.ask('how much did i make', {}), A.ask('how much did i make', { series: [] })], [null, null, null], 'no book yet');

// ---- 1b. questions about one page (figures by hand; today is Friday, March 20, 2026) ----
{
  const tax = y => (y && y !== 2026 ? null : { year: 2026, total: 1200.4, aside: 24, paid: 150, next: { due: '2026-04-15', amount: 300, catchup: 80, covers: 'Jan–Mar 2026' } });
  const round2 = v => Math.round(v * 100) / 100, net26 = round2(BOOK.series.filter(s => s.date >= '2026').reduce((s, x) => s + x.net, 0)), money = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const D = Object.assign({}, BOOK, {
    series: BOOK.series.map(s => ({ ...s, enrollments: s.advances > 0 ? 1 : 0 })),
    goals: { config: { 2026: { net: 6000 }, 2025: { net: 100 } }, current_year: 2026 },
    expenses: { config: { 2026: { crm: 120 } } }, costs: { items: [], years: {} },
    convention: { window: { start: '2026-02-01', end: '2027-01-31' }, personal_points: 90000, combined_points: 200000, points: 90000, level: 1, levels: [{ level: 1, personal: 275000, downline: null }, { level: 2, personal: null, downline: 1000000 }], apps: 10, apps_needed: 25, days_left: 300 },
    seasons: { list: [{ kind: 'OEP', year: 2026, label: 'OEP 2026', start: '2026-01-01', end: '2026-03-31', apps: 2, commission: 1400, clients: 2, through: '2026-03-11', by_family: [{ family: MA, apps: 1, commission: 400 }, { family: AN, apps: 1, commission: 1000 }] }, { kind: 'AEP', year: 2025, label: 'AEP 2025', start: '2025-10-15', end: '2025-12-07', apps: 9, commission: 500, clients: 7, by_family: [] }] },
    changes: { default_key: '2026-02', months: [{ key: '2026-02', label: 'Feb 2026', prev_key: '2026-01', prev_label: 'Jan 2026', partial: false, net: 420, prev_net: 1000, delta: -580, parts: [{ key: 'advances', label: 'New business', delta: -600 }, { key: 'residual', label: 'Residual', delta: 20 }, { key: 'bonus', label: 'Bonuses', delta: 0 }] }] },
    agenda: { items: [{ date: '2026-03-18', task: true, title: 'Late thing' }, { date: '2026-03-20', task: true, title: 'Now thing' }, { date: '2026-03-22', task: true, title: 'Sunday thing' }, { date: '2026-03-20', task: false, title: 'Just a date' }, { date: '2026-04-02', task: true, title: 'April thing' }] },
    carrier_check: { total: { gap: 70, count: 3 }, carriers: [{ carrier: 'Acme Health', gap: 50, count: 2 }, { carrier: 'Bluebird', gap: 20, count: 1 }] },
    disputes: { totals: { count: 3, open: 2, open_amount: 45.5, waiting: 1, chase: 1, recovered: 12 } },
    reviews: { totals: { clients: 10, reviewed: 4, open: 6, per_week: 3, target: { label: 'before OEP closes' } }, clients: [{ client: 'LEE, ANN', status: 'todo', residual_year: 90 }, { client: 'LEE, BO', status: 'reviewed', residual_year: 5 }] },
    downline: { totals: { net: 900 }, agents: [{ name: 'Ty Test', total: 600, 2026: 100, 2025: 500 }, { name: 'Uma Test', total: 300, 2026: 250, 2025: 50 }] },
    ready: { plan_year: 2027, ready_by: '2026-10-01', status_label: { late: 'Past due', done: 'Done' }, ahip: { status: 'done', done: '2026-06-24' }, carriers: [{ carrier: 'Acme Health', status: 'done', done: '2026-07-01' }, { carrier: 'Bluebird', status: 'late' }], dated: [{ kind: 'license', name: 'Colorado license', expires: '2026-09-30' }, { kind: 'eo', name: 'E&O insurance', expires: '2026-05-01' }], totals: { carriers: 2, certified: 1, skipped: 0 } },
    review: { gaps: [{ after: '2025-12-10', before: '2026-01-14', days: 35 }] },
    scorecard: { carriers: [{ carrier: 'Acme Health', avg_advance: 350, residual_year: 300, active: 1, lost: 1, marks: { stay: { value: '50%', text: '1 of 2 policies still paying.' } } }] },
    lapses: { ...BOOK.lapses, totals: { persist_12: 88, persist_12_n: 25, persist_3: 97 } }, value: { ...BOOK.value, avg_residual_per_policy: 273, inforce_policies: 2 },
  });
  const ask = q => A.ask(q, D, { today: T, now: '12:00', tax, headline: m => ({ facts: ['no new apps'] }) });
  const an = (q, kind, head, value) => { const r = ask(q) || {}; eq([r.kind, r.head], [kind, head], q); if (value !== undefined) eq(r.value, value, q + ' (value)'); return r; };
  const togo = round2(6000 - net26);
  for (const q of ['how far am i from my goal', 'how close am i to my goal', 'how much more do i need to reach my goal', 'how much do i need to hit my goal']) an(q, 'goal', money(togo) + ' to go', togo);
  an('what is my goal', 'goal', '$6,000.00', 6000); an('am i on track for my goal', 'goal', 'Not at this pace', -1000); an('did i hit my goal in 2025', 'goal', 'Goal met');
  {   // January: last year's goal until this year has one; then this year's, also before its first statement
    const J = (q, g, day) => A.ask(q, { ...D, goals: { config: { 2026: { net: 6000 }, ...g }, current_year: 2026 } }, { today: day || '2027-01-20', now: '12:00', tax }), h = (...a) => { const x = J(...a) || {}; return [x.kind, x.head, x.value]; };
    eq(h('what is my goal'), ['goal', '$6,000.00', 6000], 'the goal, not how much of it'); eq(row(J('what is my goal'), 'Short by'), money(togo)); eq(h('how close am i to my goal'), ['goal', `${Math.round(net26 / 60)}% of it`, togo]);
    const g27 = { 2027: { net: 52000 } }; eq(h('what is my goal', g27), ['goal', '$52,000.00', 52000]); eq(J('what is my goal', g27).line, 'Your goal for 2027, in take-home pay'); eq(h('what was my goal last year', g27).slice(1), ['$6,000.00', 6000]);
    eq(h('am i on track for my goal', g27), ['goal', 'Too early to say', null]); eq(h('how much do i need to make a week to hit my goal', g27), ['goal', '$1,000.00 a week', 1000], 'a week of it, as Goals says'); eq(h('how far am i from my goal', g27), ['goal', '$52,000.00 to go', 52000]);
    eq(h('am i on track for my goal', g27, '2026-12-31')[1], 'Not at this pace', 'not before the year begins');
  }
  an('what is my goal for 2024', 'goal', 'No goal set'); eq(row(an('what is my goal this year', 'goal', '$6,000.00'), 'Heading for'), 'About $5,000', 'the same figure Goals heads for');
  an('how much tax do i owe', 'tax', 'About $1,200'); an('how much should i set aside for taxes', 'tax', '24%', 24); an('when is my next tax payment due', 'tax', 'Apr 15, 2026', '2026-04-15'); an('how much did i pay in taxes this year', 'tax', '$150.00', 150);
  an('how much have i saved for taxes', 'tax', 'Nothing noted yet', 0); { const r = A.ask('how much have i set aside for taxes', D, { today: T, tax: y => { const z = tax(y); return z && { ...z, saved: 900 }; } }); eq([r.head, r.value], ['$900.00', 900], 'what was noted on Taxes, not the percent to set aside'); } an('what is my tax bill', 'tax', 'About $1,200');
  ok(/\$80\.00 in it from earlier ones/.test(ask('when is my next tax payment').note), 'and what is left over from earlier payments');
  eq((ask('how much tax did i owe in 2024') || {}).kind, 'unsure', 'only the year Taxes shows');
  an('how many points do i have', 'trip', '90,000 points', 90000); an('do i qualify for the convention trip', 'trip', '185,000 points to go', 185000); an('how close am i to the trip', 'trip', '185,000 points to go');
  { const V = { ...D, convention: { ...D.convention, level: 2 } }; eq(A.ask('do i qualify for the trip', V, { today: T }).value, 800000, 'a level that goes by the downline counts both'); }
  an('when does aep start', 'seasondates', 'Oct 15, 2026', '2026-10-15'); an('how many days until aep', 'seasondates', '209 days', 209); an('when does medicare enrollment open', 'seasondates', 'Oct 15, 2026'); an('when does oep end', 'seasondates', 'Open now', '2026-03-31'); an('when is aep 2025', 'seasondates', 'Oct 15 to Dec 7, 2025');
  eq(A.ask('when is aep', D, { today: '2026-12-28' }).head, 'Oct 15, 2027', 'the next one once this one is over'); eq(A.ask('when does oep start', D, { today: '2026-12-28' }).line, 'Medicare Advantage open enrollment (OEP) opens in 4 days', 'and OEP');
  an('how many policies did i write last aep', 'season', '9 policies', 9); an('how much did i make this oep', 'season', '$1,400.00', 1400); an('how many clients did i sign up in oep', 'season', '2 clients'); an('how much did i make in aep 2024', 'season', 'Nothing yet');
  for (const q of ['what changed last month', 'why am i down', 'why was february lower than january', 'why did my pay drop']) { const r = an(q, 'why', 'Down $580.00', -580); eq(r.rows.map(x => x.v), ['-$600.00', '+$20.00'], 'what moved it'); ok(/no new apps/.test(r.line), 'in the words Home uses'); }
  eq((ask('why was february lower than december') || {}).kind, 'unsure', 'only a month against the one before it');
  eq(an('what is due today', 'todo', '2 things', 2).rows.map(x => x.l), ['Now thing', 'Late thing'], 'today first, then what is left'); an('what do i have to do this week', 'todo', '3 things', 3); an('what do i need to do tomorrow', 'todo', 'Nothing', 0); an('what is due next month', 'todo', '1 thing', 1);
  an('how much am i owed', 'owed', '$70.00', 70); an('how much am i owed by bluebird', 'owed', '$20.00', 20); an('do i have any open disputes', 'disputes', '2 open disputes', 2);
  an('how many reviews are left', 'reviews', '6 clients', 6); an('how many reviews have i done', 'reviews', '4 reviews', 4); eq(an('who needs a review', 'reviews', '6 clients').rows.map(x => x.client), ['LEE, ANN'], 'only who is left');
  an('how much profit did i make', 'profit', money(round2(net26 - 120)), round2(net26 - 120)); an('what is my net after expenses', 'profit', money(round2(net26 - 120)));
  an('how much did my downline make me', 'downline', '$350.00', 350); an('how much override did i earn last year', 'downline', '$550.00', 550); an('who is the best agent in my downline', 'downline', 'Uma Test', 250); an('how many people are in my downline', 'downline', '2 agents', 2);
  an('do i need to do ahip', 'ready', 'Done, Jun 24, 2026'); an('am i certified with bluebird', 'ready', 'Not marked done'); an('am i certified with acme', 'ready', 'Yes'); an('when does my license expire', 'ready', 'Sep 30, 2026', '2026-09-30'); an('when does my e&o expire', 'ready', 'May 1, 2026');
  an('am i missing any statements', 'gaps', '1 gap', 1); an('who has only one policy', 'single', '2 clients', 2); an('who has just one policy', 'single', '2 clients');
  an('how long do clients stay', 'retain', '88%', 88); an('what is my retention with acme', 'retain', '50%'); an('how much is my average policy worth', 'avgpolicy', '$273.00', 273); an('how much does acme pay per policy', 'perpolicy', '$350.00', 350);
  an('how many people pay me residual', 'clients', '2 clients', 2); an('how many carriers do i have', 'carriers', '2 carriers', 2);
  { const s26 = D.series.filter(s => s.date >= '2026'), a = s26.reduce((s, x) => s + x.advances, 0), r = s26.reduce((s, x) => s + x.residual, 0), k = s26.reduce((s, x) => s + x.enrollments, 0);
    an('what percent of my income is residual', 'part', Math.round(100 * r / (a + r)) + '%'); an('how much of my income is residual', 'part', Math.round(100 * r / (a + r)) + '%'); an('average commission per app', 'perapp', money(round2(a / k)), round2(a / k)); }
  eq(A.examples(D).slice(2, 5), ['Am I on track for my goal?', 'What changed last month?', 'What is due today?'], 'offered to try, once there is something to say'); for (const q of A.examples(D)) ok(ask(q).kind !== 'unsure', 'an example works: ' + q);
  // the same things asked in other words
  { const r = an('compare this march and last month', 'versus', ask('march vs february').head); ok(r.rows.length === 3, 'month against month'); }
  an('did i make more this march than last march', 'none', 'Nothing to compare');   // a year apart, and the statements start in November
  { const w = q => ask(q); eq([w('what sells best').kind, w('what do i sell the most of').view], ['top', 'products'], 'what sells best is a product'); }
  an('who are my newest clients', 'newest', 'Ann Lee'); an('when was my last sale', 'newest', 'Feb 11, 2026', '2026-02-11'); an('who was my last chargeback', 'newest', 'Ann Lee', '2026-03-04');
  an('who has medicare advantage but no annuity', 'without', '0 clients', 0); an('who has med supp but no dental', 'without', '1 client', 1); eq(ask('who has med supp but no dental').rows[0].client, "O'NEIL, PAT", 'who that is');
  an('which clients have only medicare advantage', 'onlythis', '1 client', 1); an('who has more than one policy', 'multi', '0 clients', 0); an('how much of my book is med supp', 'share', '50%', 50);
  an('what is my monthly residual', 'monthly', '$45.50', 45.5); an('what is my average residual per client', 'avgclient', '$273.00', 273); an('what was my first statement', 'first', 'Nov 5, 2025', '2025-11-05'); an('when did i start', 'first', 'Nov 5, 2025');
  an('why did not bluebird pay me', 'whynot', 'It is late'); an("why didn't acme pay me", 'whynot', 'It is not late'); an('who needs a call this week', 'call', '1 follow-up', 1);
  an('how much will i make in may', 'expect', 'About $46'); an('what will i end the year at', 'project', 'About $5,000', 5000); an('how much did i bring home in february', 'money', money(BOOK.series.filter(s => s.date.startsWith('2026-02')).reduce((s, x) => s + x.net, 0)));
  an('does june march have dental', 'has', 'No', 0); an('does june march have medicare advantage', 'has', 'Yes', 1);
  { const F = A.ask('what should i focus on', { ...D, insights: { focus: [{ title: 'Keep clients', body: 'Because.' }, { title: 'Write more', body: 'Also.' }] } }, { today: T }); eq([F.kind, F.head, F.line, F.rows.length], ['focus', 'Keep clients', 'Because.', 1], 'what Insights puts first'); }
  // sold before the first statement, still paying: with the rest where policies are counted, by carrier and line too
  { const before = { ...D, policies: D.policies.concat({ client: 'OLD, OLA', carrier: 'Bluebird', type: MS, total: 40, before: true }) }, B = q => A.ask(q, before, { today: T }).value; eq([ask('how many active policies do i have').value, B('how many active policies do i have'), B('how many active policies with bluebird'), B('how many active policies with acme'), B('how many policies did i write this year')], [2, 3, 2, 1, ask('how many policies did i write this year').value], 'in force, but not written here'); }
  // a client called that is still found, and a cost is still a cost
  { const named = { ...D, clients: { list: BOOK.clients.list.concat({ client: 'GOAL, TAX', policies: 1, advances: 5, residual: 0, chargebacks: 0, net: 5, detail: [], history: [] }) } }; eq(A.ask('how much has tax goal paid me', named, { today: T }).client, 'GOAL, TAX', 'a name first'); }
  eq(ask('tell me about june march').client, 'MARCH, JUNE', 'about one client');
}

// periods, on their own
const P = (q, last) => A.periods(q, T, last).map(p => [p.from, p.to]);
for (const [q, want] of [['this month', ['2026-03-01', '2026-03-31']], ['last month', ['2026-02-01', '2026-02-28']], ['february', ['2026-02-01', '2026-02-28']], ['april', ['2025-04-01', '2025-04-30']], ['last march', ['2025-03-01', '2025-03-31']],
  ['june last year', ['2025-06-01', '2025-06-30']], ['june 2024', ['2024-06-01', '2024-06-30']], ['q4', ['2025-10-01', '2025-12-31']], ['q1', ['2026-01-01', '2026-03-31']], ['last quarter', ['2025-10-01', '2025-12-31']], ['first quarter of 2025', ['2025-01-01', '2025-03-31']],
  ['last 7 days', ['2026-03-14', '2026-03-20']], ['last two weeks', ['2026-03-07', '2026-03-20']], ['last 3 months', ['2025-12-21', '2026-03-20']], ['past year', ['2025-03-21', '2026-03-20']], ['since june', ['2025-06-01', '2026-03-20']], ['after june 5 2025', ['2025-06-06', '2026-03-20']],
  ['november to january', ['2025-11-01', '2026-01-31']], ['from march 3 to march 9', ['2026-03-03', '2026-03-09']], ['between march and may 2025', ['2025-03-01', '2025-05-31']], ['10/1/2025 to 12/31/2025', ['2025-10-01', '2025-12-31']], ['this week', ['2026-03-16', '2026-03-22']], ['last week', ['2026-03-09', '2026-03-15']],
  ['feb 29 2024', ['2024-02-29', '2024-02-29']], ['yesterday', ['2026-03-19', '2026-03-19']], ['second half of 2025', ['2025-07-01', '2025-12-31']], ['year to date', ['2026-01-01', '2026-12-31']]])
  eq(P(q), [want], 'when: ' + q);
eq(P('feb 30 2025').length === 1 && P('feb 30 2025')[0][0] !== '2025-02-30', true, 'there is no February 30');
eq(P('june or july 2025').length, 2, 'two months are two');

// ---- 2. the demo book, against its raw lines ------------------------------------------------------------------------
const demoPath = ['docs/demo-data.js', 'test/fixtures/demo-book.js'].map(p => path.join(ROOT, p)).find(p => fs.existsSync(p));
const demo = require(demoPath), { buildSummary, productFamily } = require('../aggregate.js');
const S = buildSummary(demo.recs, { convention_level: 'Gold', profile: { lapses: demo.DEMO_LAPSES, touch: demo.DEMO_TOUCH, t65: demo.DEMO_T65 } });
const LAST = demo.recs.map(x => x.date).sort().pop(), day = new Date(Date.parse(LAST) + 9 * 864e5).toISOString().slice(0, 10), D = q => A.ask(q, S, { today: day });
const famOf = {}; for (const c of S.clients.list) for (const d of c.detail) famOf[d.product] = d.family;
const raw = []; for (const x of demo.recs) for (const i of x.items) { const k = { advances: 'adv', commission: 'residual', chargebacks: 'cb' }[i.section]; if (k) raw.push({ d: x.date, c: i.carrier, f: famOf[i.product], k, v: i.payable }); }
ok(raw.length > 500 && raw.every(x => x.f), 'the demo book\'s lines');
const take = (a, b, f) => add(raw.filter(x => x.d >= a && x.d <= b && f(x)), x => x.v);
const months = uniq(raw.map(x => x.d.slice(0, 7))).sort(), carriers = uniq(raw.map(x => x.c)), NAME = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const val = (q, want) => { const x = D(q); ok(x && x.kind === 'money', `answered: ${q}`); assert.ok(Math.abs(x.value - want) < 0.005, `${q}: ${x.value}, the statements say ${want}`); n++; };
const said = { residual: 'residuals', adv: 'new business', cb: 'chargebacks' };
for (const m of months) {
  const a = m + '-01', b = m + '-31', when = `${NAME[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
  val(`how much did i make in ${when}`, add(demo.recs.filter(x => x.date.startsWith(m)), x => x.pay_period_net));
  for (const k in said) val(`${said[k]} in ${when}`, take(a, b, x => x.k === k));
  for (const c of carriers) { val(`how much did ${c} pay me in ${when}`, take(a, b, x => x.c === c)); val(`${c} residuals ${when}`, take(a, b, x => x.c === c && x.k === 'residual')); }
}
const FAM = { 'medicare advantage': MA, 'med supp': MS, 'part d': 'Part D (PDP)', annuity: AN, dental: 'Dental / Vision', hospital: 'Hospital / Supplemental', 'final expense': 'Life / Final Expense' };
for (const y of uniq(months.map(m => m.slice(0, 4)))) for (const [w, f] of Object.entries(FAM)) {
  val(`${w} residuals in ${y}`, take(y, y + '-99', x => x.f === f && x.k === 'residual'));
  for (const c of carriers) val(`how much did ${c} pay me for ${w} in ${y}`, take(y, y + '-99', x => x.f === f && x.c === c));
}
// it agrees with the pages it opens
const Y = LAST.slice(0, 4);
eq(D('chargebacks this year').value, S.chargebacks.by_year[Y], 'the Chargebacks page');
eq(D('how much did i make this year').value, S.years.find(y => String(y.year) === Y).net, 'the year\'s total');
eq(D('how many active policies do i have').value, S.retention.totals.active, 'Retention\'s active policies');
eq(D('how many policies have i written all time').value, S.retention.totals.policies, 'every policy written');
eq(S.chargebacks.items.length, S.chargebacks.count, 'every chargeback is listed');
eq(D('who left this year').kind, 'lapsed', 'who left');
{ // the same weeks a year apart, by hand: both ends 364 days back
  const back = d => new Date(Date.parse(d) - 364 * 864e5).toISOString().slice(0, 10), net = (a, b) => add(demo.recs.filter(x => x.date >= a && x.date <= b), x => x.pay_period_net);
  const x = D('am i up or down from last year'); eq([x.a, x.b], [net(Y + '-01-01', LAST), net(back(Y + '-01-01'), back(LAST))], 'this year against the same weeks of last year');
}

// ---- 2b. averages, shares, rates, who may change plans, who hasn't heard from you ------------------------------------
{ const yr = x => x.d.startsWith(Y), r2 = v => Math.round(v * 100) / 100, on = (d, t) => A.ask(d, S, { today: t }), act = c => (c.detail || []).filter(d => d.status === 'Yes'), num = v => Number(String(v).replace(/[^\d.]/g, ''));
  // an average sale and an average client, not a month's total or the best client
  const maNew = S.clients.list.flatMap(c => c.detail).filter(d => d.family === MA && String(d.first_written).startsWith(Y)).length, maPay = add(raw.filter(x => yr(x) && x.f === MA && x.k === 'adv'), x => x.v);
  let x = D("what's my average commission per ma sale"); eq([x.kind, x.value], ['perapp', r2(maPay / maNew)], 'an average Medicare Advantage sale'); ok(x.value > 50 && x.value < 900, 'the size of one sale: ' + x.value);
  for (const q of ['how much do i make per client', 'what is a client worth', 'what is an average client worth']) { x = D(q); eq([x.kind, x.value], ['avgclient', D('residual per client on average').value], q); }
  // shares of what was earned, before chargebacks
  const all = add(raw.filter(z => yr(z) && z.k !== 'cb'), z => z.v), pct = f => Math.round(100 * add(raw.filter(z => yr(z) && z.k !== 'cb' && f(z)), z => z.v) / all);
  for (const c of carriers) eq(D(`how much of my income is from ${c}`).value, pct(z => z.c === c), 'the share from ' + c);
  eq(D('how much of my income is new business').value + D('how much of my income is residual').value, 100, 'new business and residuals make the whole'); eq(D('how much of my income is annuities').value, pct(z => z.f === AN), 'the share of a product');
  x = D('am i too dependent on one carrier'); const top = S.scorecard.carriers.slice().sort((a, b) => b.share - a.share)[0]; ok(x.kind === 'depend' && x.line.includes(top.carrier) && x.value === Math.round(top.share), 'the biggest carrier: ' + x.line);
  // rates from one year to the next, and pay under the usual one
  const R = S.rates; eq(D('did anyone cut my rate').value, R.changes.filter(z => z.to < z.from).length, 'cuts'); eq(D('which carriers raised commissions').value, R.changes.filter(z => z.to > z.from).length, 'raises');
  for (const c of carriers) { eq(D(`did ${c} cut my rates`).value, R.changes.filter(z => z.carrier === c && z.to < z.from).length, c + ': cuts'); const u = R.under.filter(z => z.carrier === c); eq(D(`is ${c} underpaying me`).value, r2(add(u, z => z.expected - z.paid)), c + ': under the usual rate'); }
  for (const c of carriers) { const l = R.lines.filter(z => z.carrier === c), parts = add(l, z => !!z.new + !!z.renewal); if (!parts) continue; x = D(`what's my commission rate at ${c}`); eq([x.kind, x.value], ['rates', parts], c + ': every rate it pays'); const z = l.find(y => y.new || y.renewal), v = (z.new || z.renewal).rate; ok(Math.abs(num(x.head) - v) < 0.06, `${c}: ${x.head}, by the statements ${v}`); }
  // who may change plans: Medicare Advantage clients, once, January to March
  const ma = S.clients.list.filter(c => act(c).some(d => d.family === MA)).length;
  for (const [t, says] of [['2026-12-28', 'from Jan 1 to Mar 31, 2027'], ['2027-01-01', 'until Mar 31, 2027'], ['2027-03-31', 'until Mar 31, 2027'], ['2027-04-01', 'from Jan 1 to Mar 31, 2028']]) { x = on('who can change plans right now', t); ok(x.kind === 'planchange' && x.value === ma && x.line.endsWith(says), `${t}: ${x.line}`); }
  ok(on('which clients can switch plans in january', '2026-12-28').value === ma && on('who can change plans in october', '2026-06-01').value === 'all', 'January those in Medicare Advantage, October everybody'); eq(on('who can switch their med supp', day).kind, 'window', 'a Med Supp has its own rule');
  eq(on('when does the medicare advantage open enrollment end', '2026-12-28').value, '2027-03-31', 'the Medicare Advantage one ends in March'); eq(on('when does open enrollment end', '2026-12-28').value, '2027-12-07', 'the yearly one in December');
  // a season by product
  const A1 = S.seasons.list.find(z => z.kind === 'AEP' && z.apps > 0); eq(on('how did aep go', A1.end).value, A1.apps, 'how AEP went'); for (const f of A1.by_family) if (/Advantage|Med Supp|Annuity/.test(f.family)) eq(on(`how many ${f.family.toLowerCase()} sales during aep`, A1.end).value, f.apps, `${f.family} in AEP`);
  // who hasn't heard from you, by the days in the question
  const T0 = S.touch.today, quiet = days => S.touch.clients.filter(c => Date.parse(T0) - Date.parse(c.last_touch || c.since) >= days * 864e5).length;
  eq(on("who hasn't heard from me in 90 days", T0).value, quiet(90), '90 days'); eq(on("which clients haven't i called in 3 weeks", T0).value, quiet(21), 'three weeks'); eq(on("who hasn't heard from me", T0).value, quiet(S.touch.quiet_days), 'a year, as on Keep in touch'); ok(quiet(21) > quiet(90) && quiet(90) >= quiet(365), 'the longer, the fewer');
  // more than two policies; the next three months; a question that has "medicare" in it twice
  const many = k => S.clients.list.filter(c => act(c).length >= k).length; eq([D('who has more than 2 policies').value, D('who has more than one policy').value, D('clients with 3 or more policies').value, D('who has at least two policies').value], [many(3), many(2), many(3), many(2)], 'how many policies each');
  const turn = (t, to) => S.t65.people.filter(z => z.turns65 && !z.enrolled && z.turns65 >= t.slice(0, 7) && z.turns65 <= to).length, m3 = new Date(Date.UTC(+T0.slice(0, 4), +T0.slice(5, 7) + 2, 1)).toISOString().slice(0, 7); eq(on('who turns 65 in the next 3 months', T0).value, turn(T0, m3), 'turning 65 in three months'); eq(on('who is new to medicare this month', T0).value, turn(T0, T0.slice(0, 7)), 'new to Medicare this month');
  // which carrier keeps its clients, which month was busiest
  const stay = S.scorecard.carriers.map(c => [c.carrier, parseFloat(c.marks.stay.value)]).filter(z => z[1] >= 0), hi = Math.max(...stay.map(z => z[1])), lo = Math.min(...stay.map(z => z[1])); ok(stay.some(z => z[0] === D('which carrier keeps clients the longest').value && z[1] === hi) && stay.some(z => z[0] === D('which carrier cancels the most').value && z[1] === lo), 'who keeps the most and the fewest');
  const wrote = {}; for (const d of S.clients.list.flatMap(c => c.detail)) if (d.first_written) wrote[d.first_written.slice(0, 7)] = (wrote[d.first_written.slice(0, 7)] || 0) + 1; ok(D('what is my busiest month').line.endsWith(': ' + Math.max(...Object.values(wrote))), 'the busiest month by policies written');
  // the next tax payment, asked by its month
  const tax = () => ({ year: 2026, total: 21000, aside: 22, paid: 0, next: { due: '2027-01-15', amount: 9000, covers: 'Sep–Dec 2026' } }), tq = q => A.ask(q, S, { today: '2026-12-28', tax }); eq([tq('how much do i owe the irs in january').value, tq('when are quarterly taxes due').value], [9000, '2027-01-15'], 'the January payment'); eq(tq('how much do i owe the irs in march').kind, 'unsure', 'nothing said about a month without one');
  // the average sale; what is disputed and won back; referrals; the oldest client; residuals lost; what turns safe
  const apps = add(S.series.filter(z => z.date.startsWith(Y)), z => z.enrollments), adv = add(raw.filter(z => yr(z) && z.k === 'adv'), z => z.v); eq(D("what's my average sale").value, r2(adv / apps), 'an average sale, not an average month of them');
  eq([D('how much is in dispute').value, D('how much did i win in disputes').value], [S.disputes.totals.open_amount, S.disputes.totals.recovered].map(z => (S.disputes.totals.open ? z : D('how much is in dispute').value)), 'disputes');
  eq(D('how many reviews did i do').kind === 'unsure', false, 'reviews still answer'); eq(D('how many clients were referred to me').value, S.referrals.totals.referred, 'referred clients');
  const firsts = S.clients.list.flatMap(c => act(c).map(d => d.first_written)).filter(Boolean).sort(); eq(D('who has been with me the longest').value, firsts[0], 'the longest with you');
  const ly = S.lapses.by_year.find(z => z.year === +Y); if (ly) eq(D('how much residual did i lose this year').value, ly.residual_year, 'residuals lost');
  eq([D('how much is safe from chargebacks').value, D('how much might charge back').value, D('who might charge back').value], [S.cbwatch.totals.safe_30, S.cbwatch.totals.at_risk, new Set(S.cbwatch.items.filter(x => x.at_risk > 0).map(x => x.client)).size], 'safe is not at risk'); eq(D('how much would i make if i sold my book').kind, 'worth', 'the book, sold');
  const res = add(raw.filter(z => yr(z) && z.k === 'residual'), z => z.v); x = D('do i make more from residual or new business'); eq([x.head, x.value], [adv > res ? 'New business' : 'Residuals', r2(Math.abs(adv - res))], 'which is more');
  // applications, by hand: two not paid (one late, one in its time), one paid short, one paid, one withdrawn, one from before AEP
  const app = (name, carrier, line, written, status, paid, due, days_late) => ({ name, client: null, carrier, line, written, status, paid, due, days_late: days_late || 0 });
  const W = { ...S, apps: { items: [app('Ann A', 'Aetna', MS, '2026-10-20', 'late', 0, '2026-12-05', 23), app('Bo B', 'Humana', MA, '2026-11-30', 'waiting', 0, '2027-02-15'), app('Cy C', 'Humana', MA, '2026-11-02', 'short', 100, '2027-02-15'), app('Di D', 'Aetna', MS, '2026-12-07', 'paid', 200, '2027-01-20'), app('Ed E', 'Aetna', MS, '2026-11-01', 'out', 0, '2027-01-01'), app('Fy F', 'Humana', MA, '2026-08-03', 'late', 0, '2026-10-01', 88)] } };
  const wq = q => A.ask(q, W, { today: '2026-12-28' }); x = wq('what sales am i still waiting on'); eq([x.value, x.line, x.rows.map(z => z.v)], [3, 'Not paid yet: 2 late, 1 still in their usual time', ['88 days late', '23 days late', 'due by Feb 15']], 'every application not paid, the latest first');
  eq([wq('which aep sales have not been paid yet').value, wq('how many aep apps have been paid').head, wq("which humana apps haven't been paid").value, wq('which august sales have not been paid').value], [2, '2 of 4 paid', 2, 1], 'by season, carrier and month'); eq(A.ask('what sales am i still waiting on', { ...S, apps: { items: [] } }, { today: '2026-12-28' }).head, 'None kept', 'none kept yet: said so');
  // the 1099s, against what Year-End has: one entered and right, one off, two not entered
  const row = (label, statements, status, diff) => ({ key: label, label, statements, status, diff: diff == null ? null : diff }), forms = y => (y && y !== 2026 && y !== 2025 ? null : { year: y || 2026, rows: [row('Aetna', 1000.5, 'ok', 0), row('Humana', 2000, 'off', -150), row('Athene', 300, 'none'), row('Wellcare', 40.25, 'none')] });
  const fq = q => A.ask(q, S, { today: '2027-01-05', forms }); eq([fq('what were my 1099 totals').value, fq('how much should my athene 1099 say').value, fq('1099 totals 2025').line.includes('2025')], [3340.75, 300, true], 'what they should add up to');
  x = fq('which 1099s am i still missing'); eq([x.value, x.rows.map(z => z.l)], [2, ['Athene', 'Wellcare']], 'the ones not entered'); eq(fq('did i get all my 1099s').value, 2, 'in other words'); x = fq('do my 1099s match'); eq([x.head, x.rows], ['1 1099 to look at', [{ l: 'Humana', v: '-$150.00' }]], 'the one that is off');
  eq([fq('when do i get my 1099s').value, fq('when do i get my 2025 1099s').value], ['2027-02-01', '2026-02-02'], 'January 31, or the Monday after'); eq(fq('1099 totals 2019').kind, 'unsure', 'a year without statements'); eq(A.ask('what were my 1099 totals', S, { today: day }).kind, 'unsure', 'and without Year-End');
  eq(D('did my residuals drop').value, D('are my residuals up or down').value, 'did it drop: the same as up or down');
}

// ---- 3. one word it doesn't know ------------------------------------------------------------------------------------
const GOOD = ['how much did i make this year', 'what was my best month', 'who got charged back this year', 'how many active policies do i have', 'when is my next statement', 'am i up or down from last year', 'what is my book worth', 'who should i call', 'which carrier pays me the most',
  'how many policies did i write last year', 'residuals by month', 'who left this year', 'who turns 65 next month', 'birthdays in january', 'how much do i make a month on average'];
for (const q of GOOD) { ok(D(q) && D(q).kind !== 'unsure', 'a good question: ' + q); const w = q.split(' '); for (const x of ['florida', 'except', 'spouse', 'zzyzx', '9999999']) for (let i = 0; i <= w.length; i++) { const t = w.slice(0, i).concat(x, w.slice(i)).join(' '), a = D(t); assert.ok(!a || a.kind === 'unsure', `answered "${t}" as if "${x}" wasn't there`); n++; } }
for (const q of A.examples(S)) ok(D(q).kind !== 'unsure' && D(q).asks, 'an example it offers works: ' + q);
{ const at = t => A.examples({ ...S, touch: { ...S.touch, today: t, totals: { quiet: 3 } } }); for (const [t, q] of [['2026-12-14', "Who hasn't heard from me in 6 months?"], ['2026-12-15', 'Who can change plans right now?'], ['2027-03-31', 'Who can change plans right now?'], ['2027-04-01', "Who hasn't heard from me in 6 months?"]]) ok(at(t).includes(q), `${t}: ${q}`); }
ok(A.examples({}).length >= 4, 'examples without a book too');

// ---- 3b. the way people text: short words mean what the whole question means ------------------------------------------
const means = [];
{
  const pairs = [['humana $ this yr', 'how much did humana pay me this year'], ['how much did i make last mo', 'how much did i make last month'], ['whats my residual rn', 'what is my residual right now'], ['who r my top clients', 'who are my top clients'],
    ['total cb this yr', 'total chargebacks this year'], ['any chargebacks lately', 'chargebacks in the last 3 months'], ['worst mo this yr', 'worst month this year'], ['avg comm per app', 'average commission per application'], ['yoy growth', 'growth versus last year'],
    ['clients w/o dental', 'clients without dental'], ['bdays this wk', 'birthdays this week'], ['wats due today', 'what is due today'], ['next payday', 'when is my next payday'], ['next check', 'when is my next check'],
    ['how much from annuities', 'how much did i make from annuities'], ['aetna this yr', 'how much did aetna pay me this year'], ['who should i call first', 'who should i call'], ['if i sold today', 'what is my book worth'], ['unearned advances', 'how much could be charged back'],
    ['what could i lose', 'how much could be charged back'], ['who hasnt been called', 'who have i not called'], ['biggest commission ever', 'biggest check ever'], ['how is my yr looking', 'how is my year going']];
  const bare = r => r && { kind: r.kind, head: r.head, value: r.value, line: r.line, rows: r.rows, view: r.view };
  for (const [a, b] of pairs) { ok(D(b) && D(b).kind !== 'unsure', 'answered: ' + b); eq(bare(D(a)), bare(D(b)), `"${a}" is "${b}"`); }
  // a client whose name is a short word stays a client
  const B2 = JSON.parse(JSON.stringify(BOOK)); B2.clients.list[2].client = 'LEE, MO'; eq(A.ask('when did i write mo lee', B2, { today: T }).client, 'LEE, MO', 'Mo is a name here');
  // the first sale, by hand; the lapse rate is what the retention rate leaves
  is('when was my first sale', 'Nov 5, 2025', '2025-11-05', { view: 'policies' }); is('who was my first client', 'Nov 5, 2025'); is('first bluebird sale', 'Dec 3, 2025', '2025-12-03'); eq(row(Q('first sale ever'), 'Client'), 'June March', 'and whose it was');
  is('what is my lapse rate', '33%', 0.33); is('what is my retention rate', '67%', 0.67);
  // quarters and weeks: added up here from the statements, not read back
  const net = (from, to) => add(BOOK.series.filter(x => x.date >= from && x.date <= to), x => x.net), q4 = net('2025-10-01', '2025-12-31'), q1 = net('2026-01-01', '2026-03-31');
  const bq = Q('best quarter'); eq([bq.head, bq.value], q1 > q4 ? ['Q1 2026', q1] : ['Q4 2025', q4], 'the best quarter'); eq(bq.rows.map(x => x.l).sort(), ['Q1 2026', 'Q4 2025'], 'of the two there are');
  const vq = Q('how was this quarter'); eq([vq.a, vq.kind], [q1, 'versus'], 'this quarter'); ok(/Q1 2026 against Q4 2025/.test(vq.line), vq.line);
  const vw = Q('how was last week'); eq([vw.a, vw.b], [net('2026-03-09', '2026-03-15'), net('2026-03-02', '2026-03-08')], 'last week against the one before');
  eq(Q('last month').value, Q('how much did i make last month').value, 'only a date, said like that, is the pay');
  // what a word means, and his own figure when he asks for his
  for (const [q, head] of [['what is a chargeback', 'Chargeback'], ['whats a cb', 'Chargeback'], ['what are residuals', 'Residual'], ['what does persistency mean', 'Persistency'], ['what does aep stand for', 'AEP'], ['what is aep', 'AEP'], ["what's E&O", 'E&O'], ['what is an soa', 'Scope of Appointment'], ['what is a med supp', 'Med Supp'], ['define override', 'Downline and override'], ['what is the birthday rule', 'Guaranteed issue'], ['what is a 1099', '1099-NEC']]) { const r = D(q); eq([r.kind, r.head], ['word', head], q); ok(r.line.length > 30 && r.line.length < 190 && r.asks, 'in a sentence or two: ' + q); means.push(r.view); }
  for (const q of ['what are my residuals', 'what is my persistency', 'when is aep', 'what is my book worth', 'what is due today']) ok(D(q).kind !== 'word', 'his own figure: ' + q);
  // said other ways, on the made-up book: each against the figure it comes from
  eq(D('which carrier has the highest chargeback rate').value, Math.max(...S.chargebacks.by_carrier.filter(x => x.written >= 5).map(x => x.count_rate)), 'the highest rate'); eq(D('which carrier has the lowest chargeback rate').value, Math.min(...S.chargebacks.by_carrier.filter(x => x.written >= 5).map(x => x.count_rate)), 'and the lowest');
  { const act = S.clients.list.filter(c => c.detail.some(d => d.status === 'Yes')), ms = act.filter(c => c.detail.some(d => d.status === 'Yes' && d.family === 'Med Supp')), r = D('what percent of my clients have med supp'); if (!(S.value.earlier || []).length) eq([r.value, row(r, 'With Med Supp')], [Math.round(100 * ms.length / act.length), String(ms.length)], 'the share of clients with Med Supp'); ok(r.kind === 'share', 'a share'); }
  ok(/^Highest month/.test(D('what month had the most chargebacks').line) && /^Highest month/.test(D('worst month for chargebacks').line), 'a month with many chargebacks is not a best one');
  eq(D('how much have i made in my life').line, 'Take-home pay of all time', 'my life is not Life insurance'); eq(D('which month did i write the most policies').view, D('best month for policies written').view, 'the month with the most policies');
  eq([Q('how much did i make in the first half of the year').kind, Q('how much did i make in the first half of the year').value], ['money', net('2026-01-01', '2026-06-30')], 'one half, not compared with the year');
  // what it takes a week to reach the goal: what is left over the weeks left
  { const B3 = { ...BOOK, goals: { current_year: 2026, config: { 2026: { net: 10000 } } } }, g = A.ask('how much do i need to make a week to hit my goal', B3, { today: T }), left = 10000 - net('2026-01-01', '2026-12-31'), weeks = (Date.UTC(2027, 0, 1) - Date.UTC(2026, 2, 21)) / 6048e5; eq(g.value, Math.round(left / weeks * 100) / 100, 'left over the weeks left'); ok(/ a week$/.test(g.head), g.head); }
  for (const [a, b] of [['who needs dental', 'clients without dental'], ['who can i sell dental to', 'clients without dental'], ['who should i cross sell', 'clients with only one policy'], ['how fast does humana pay', 'when does humana pay'], ['pending applications', 'which applications have not been paid'], ['did i miss a statement', 'are any statements missing'], ['what expires soon', 'when does my license expire']]) eq(bare(D(a)), bare(D(b)), `"${a}" is "${b}"`);
  { const c = D('how many carriers do i work with'), names = [...new Set(S.book_split.rows.filter(z => S.book_split.dates[z[0]].startsWith(String(S.projections.current_year))).map(z => S.book_split.carriers[z[1]]))]; eq([c.value, c.view], [names.length, 'carriers'], 'the companies on the year\'s statements'); }
  { const least = D('what do i sell the least'), k = {}; for (const c of S.clients.list) for (const d of c.detail) if (d.first_written) k[d.family] = (k[d.family] || 0) + 1; eq(least.value, Math.min(...Object.values(k)), 'the line sold least, not the slowest month'); }
  { const r = D('what day do i sell the most'); ok(r.kind === 'sellday' && /applications?/.test(r.line), 'by the applications logged: statements do not say the day a policy was sold'); } ok(/first policy you wrote for/.test(D('when did ' + S.clients.list[0].client.split(', ').reverse().join(' ').toLowerCase() + ' start').line), 'when a client started');
  // without one carrier or line: all of it less that one, by hand
  { const part = (car, fam) => add(LINES.filter(l => l[0].startsWith('2026') && (!car || l[1] === car) && (!fam || l[2] === fam)), l => l[3] + l[4] + l[5]), all26 = net('2026-01-01', '2026-12-31'); for (const [q, x] of [['how much did i make except acme', part('Acme Health')], ['everything except annuities', part(null, AN)], ['income not counting annuities this year', part(null, AN)]]) { const r = Q(q); eq([r.kind, r.value], ['money', Math.round((all26 - x) * 100) / 100], q); ok(/, without /.test(r.line), r.line); } }
  for (const [a, b] of [['aetna and humana combined this year', 'aetna and humana this year'], ['how many clients have both med supp and part d', 'how many clients have med supp and part d'], ['did my income go up in november', 'was my income up or down in november'], ['best day ever', 'best check ever'], ['how old is my book', 'when was my first statement'], ['why did i make less in june', 'why was june so bad']]) eq(bare(D(a)), bare(D(b)), `"${a}" is "${b}"`);
  { const od = A.ask('overdue follow ups', BOOK, { today: '2026-03-23' }); eq([od.value, od.rows[0].l], [1, "Pat O'Neil"], 'only the ones past their day'); eq(D('who did i call today').kind, 'unsure', 'calls made are not the calls to make'); }
  // the first days of January, before the year's first statement: nothing yet is said as that, what is coming as an estimate, and a finished quarter is whole
  const J = require('../samplebook.js').sample('2027-01-04'), AJ = q => A.ask(q, J, { today: '2027-01-04' }); eq(J.series[J.series.length - 1].date, '2026-12-30', 'the made-up book stops in December');
  for (const q of ['how much did i make this year', 'who left this year', 'how many policies did i write this year', 'chargebacks this year']) eq([q, /so this is 2026/.test(AJ(q).note), AJ(q).value], [q, true, AJ(q.replace('this year', 'in 2026')).value], 'no statement of 2027 yet: last year, said as that');
  { const y = AJ('how much will i make this year'); eq([y.value, y.view], [J.projections.residual_annual, 'plan'], 'what 2027 looks like'); ok(/^Residuals in 2027 at today's pace/.test(y.line), y.line); }
  { const v = AJ('how was last quarter'), sum3 = (a, b) => add(J.series.filter(x => x.date >= a && x.date <= b), x => x.net); ok(/in Q4 2026 against Q3 2026$/.test(v.line), v.line); eq([v.a, v.b], [sum3('2026-10-01', '2026-12-31'), sum3('2026-07-01', '2026-09-30')], 'two whole quarters'); }
  // money into a retirement plan
  const pu = y => ({ year: y || 2026, due: '2027-04-15', put: 0, ways: [{ k: 'solo', n: 'Solo 401(k)', most: 50000, save: 11000, d: 's' }, { k: 'sep', n: 'SEP-IRA', most: 25000, save: 5600, d: 'i' }] }), nq = q => { const r = A.ask(q, BOOK, { today: T, put: pu }); return r && [r.kind, r.head, r.note, r.view]; };
  for (const q of ['how much can i put into a sep ira', 'SEP-IRA limit', 'How much can I put in my SEP IRA for 2026?']) eq(nq(q), ['nest', 'Up to $25,000.00', 'i', 'taxes'], q); for (const q of ['solo 401(k)', 'how much can i contribute to a 401k', 'what would a retirement plan save me in tax']) eq(nq(q), ['nest', 'Up to $50,000.00', 's', 'taxes'], q);
  eq(nq('when is the deadline for a sep ira'), ['nest', 'Apr 15, 2027', 'i', 'taxes'], 'until when'); ok((nq('how much did i put in my sep ira') || ['unsure'])[0] === 'unsure' && (nq('how much did i make in sep') || [])[0] !== 'nest', 'what went in isn’t known, and September is a month');
  // true-ups
  const tr = (client, status, more) => ({ client, status, more, carrier: 'Aetna' }), tu = { items: [tr('SAMPLE, ANN', 'late', 362.5), tr('DEMO, BO', 'wait', 173.5), tr('MOCK, CY', 'ask', 347), tr('FAKE, DI', 'in', 0)], totals: {} };
  const tq = (q, d) => { const r = A.ask(q, { ...BOOK, trueups: d || tu }, { today: T }); return r && [r.head, r.line, (r.rows || []).map(x => x.l + ' ' + x.v).join(', '), r.view]; };
  for (const q of ['true-ups', 'who owes me a true-up', 'how many true ups are due']) eq(tq(q), ['2 true-ups', 'Still to come: $536.00, 1 of them late', 'Ann Sample $362.50, Bo Demo $173.50, Not known yet 1', 'rates'], q);
  eq(tq('true ups', { items: [tr('FAKE, DI', 'in', 0)], totals: {} }), ['None', 'Due now', '', 'rates'], 'none'); eq([A.ask('what is a true-up', BOOK, { today: T }).head, A.ask('what is a true-up', BOOK, { today: T }).view], ['True-up', 'rates'], 'the word');
  // Scope of Appointment
  const so = { items: [{ name: 'Pat O\'Neil', client: "O'NEIL, PAT", status: 'soon', through: '2026-03-30', old: false }, { name: 'June March', client: 'MARCH, JUNE', status: 'ok', through: '2026-12-30', old: false }], needs: [{ name: 'Ann New', client: null, date: '2026-03-25' }], totals: { on_file: 2, people: 2, good: 2, soon: 1, out: 0, need: 1 } };
  const sc = q => { const r = A.ask(q, { ...BOOK, soa: so }, { today: T }); return r && [r.head, r.rows.length ? r.rows[0].l : '', r.view]; };
  eq(sc('who needs a scope'), ['1 person', 'Ann New', 'soa'], 'who needs one'); eq(sc('soa due'), ['1 person', 'Ann New', 'soa'], 'in short'); eq(sc('how many scopes do i have'), ['2 people', 'On file', 'soa'], 'how many are good'); eq(sc('which scopes expire soon'), ['1 person', 'Pat O\'Neil', 'soa'], 'and which run out');
}

// the sample's calls, notes and to-dos are set around today, so its book on another day is made with the clock on that day
function asOn(day, make) { const C = require('./fixtures/clock-shift.js'); C.setOffset(0); C.setOffset(Date.parse(day + 'T12:00:00Z') - Date.now()); try { return make(); } finally { C.setOffset(0); } }
// ---- 3c. one client, a town, another agent, and a year that has just begun ---------------------------------------------
{
  const day1 = '2027-01-01', bare = r => r && { kind: r.kind, head: r.head, value: r.value, line: r.line, rows: r.rows, view: r.view }, J = asOn(day1, () => require('../samplebook.js').sample(day1)), names = c => c.split(', ').reverse().join(' ').toLowerCase(), who = J.clients.list.find(c => c.policies > 2 && (J.lists.people.find(x => x.client === c.client) || {}).y > 0).client, name = names(who), nice = A.ask(`${name} birthday`, J, { today: day1 }).line;
  const t = J.touch.clients.find(x => x.client === who), notes = [{ c: who, t: 'Save call booked', x: 'After lunch', d: '2026-12-30', talk: true }, { c: who, t: 'Annual review: no answer', x: '', d: '2026-12-31' }, { c: who, t: 'To-do', x: 'Call them', d: '2027-01-05', ahead: true }, { c: 'SOMEBODY, ELSE', t: 'Call', x: 'Not theirs', d: '2026-12-31', talk: true }];
  const AJ = (q, o) => A.ask(q, J, { today: day1, notes, ...(o || {}) }), head = (q, o) => { const r = AJ(q, o); return [r.kind, r.head]; };
  // when I last talked to them, however it is asked: the newest of what is logged; a call nobody answered is no talk
  for (const q of [`when did i last talk to ${name}`, `when did i last call ${name}`, `last time i spoke with ${name}`, `have i talked to ${name}`, `${name} last contact`, `when was my last call with ${name}?`]) eq(head(q), ['talk', 'Dec 30, 2026'], q);
  { const r = AJ(`when did i last talk to ${name}`); ok(/, 2 days ago$/.test(r.line) && r.rows.some(x => x.l === 'Save call booked: After lunch') && !r.rows.some(x => /no answer|Not theirs|Call them/.test(x.l)) && r.client === who, 'how long ago, and what was said'); }
  eq(head(`when did i last talk to ${name}`, { notes: [] }), ['talk', t.last_touch ? new Date(t.last_touch + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'Nothing logged'], 'without the page\'s notes: the day Keep in touch has');
  for (const q of [`notes on ${name}`, `what did ${name} say`, `what did i write down about ${name}`]) eq([AJ(q).kind, AJ(q).value, AJ(q).rows.map(x => x.l)], ['notes', 1, ['Save call booked: After lunch']], q);
  // what they bring in a year and a month as it stands: the call lists' own figure
  { const y = J.lists.people.find(x => x.client === who).y; for (const q of [`what does ${name} pay me a year`, `how much is ${name} worth a year`, `${name} residuals a year`]) eq([AJ(q).kind, AJ(q).value], ['clientyear', y], q); eq(AJ(`how much does ${name} pay me a month`).value, Math.round(y / 12 * 100) / 100, 'a month'); }
  // the details kept, in few words
  eq([head(`${name} email`), head(`where does ${name} live`), head(`${name}'s address`)], [['email', t.email || 'No email saved'], ['address', t.addr || 'No address saved'], ['address', t.addr || 'No address saved']]); ok([`${name} phone`, `${name}'s birthday`, `${name} email`].every(q => AJ(q).asks), 'a name and a detail is a question');
  // a town or a ZIP code, by the addresses saved
  const B = JSON.parse(JSON.stringify(J)), at = ['12 Main St, Boulder, CO 80301', '3 Oak St, Denver, CO 80202', '4 Elm St, Apt 2, Colorado Springs, CO 80903', '9 Pine Ct, Boulder, CO 80304-1234']; B.touch.clients.forEach((c, i) => { c.addr = i < 8 ? at[i % 4] : null; }); const live = t => B.touch.clients.filter(c => c.addr && c.addr.includes(t)).map(c => c.client), AB = q => A.ask(q, B, { today: day1 });
  for (const [q, t] of [['who lives in boulder', 'Boulder'], ['how many clients live in denver', 'Denver'], ['clients in 80301', '80301'], ['which clients live in colorado springs', 'Colorado Springs'], ['clients near boulder', 'Boulder'], ['how many people do i have in denver', 'Denver']]) { const r = AB(q); eq([r.kind, r.value, r.rows.map(x => x.client)], ['town', live(t).length, live(t)], q); ok(r.asks && /Of 8 clients/.test(r.note), 'and of how many'); }
  for (const q of ['how many clients do i have in colorado', 'who lives in colorado', 'clients from colorado']) { const r = AB(q); eq([r.kind, r.value, r.line], ['town', 8, 'Live in Colorado'], q); }
  eq([AB('who lives in texas').head, AB('who lives in texas').value], ['Nobody', 0], 'a state nobody lives in');
  eq([AB('who lives in aurora').head, AB('who lives in aurora').line], ['Nobody', 'No saved address is in Aurora'], 'a town nobody lives in'); eq(AB('how much did people in denver pay me last month').kind, 'unsure', 'nor is a question that asks more');
  // gone to another agent: only those marked so
  { const gone = J.lapses.lapses.filter(x => x.status === 'gone' && (x.history || []).some(e => e.r === 'agent')); ok(gone.length > 0, 'the demo book has one'); for (const q of ['who moved to another agent', 'clients who left for another agent', 'who went with another broker', 'how many clients did i lose to another agent']) eq([AJ(q).kind, AJ(q).value, AJ(q).rows.map(x => x.client)], ['rival', new Set(gone.map(x => x.client)).size, [...new Set(gone.map(x => x.client))]], q); }
  // who can still be enrolled: the same answer as who can change plans
  for (const q of ['who can i still sign up before march 31', 'who can i still enroll', 'which clients can i still switch']) eq(bare(AJ(q)), bare(AJ('who can change plans right now')), q);
  { const r = AJ('what is my average commission per policy'), y = J.series.filter(s => s.date.startsWith('2026')); eq([r.kind, r.value], ['perapp', Math.round(add(y, s => s.advances) / add(y, s => s.enrollments || 0) * 100) / 100], 'what an average one pays up front'); }
  { const call = J.prospects.people.filter(x => x.to_call).length; for (const q of ['which prospects are waiting on me', 'prospects waiting for a call']) eq([AJ(q).kind, AJ(q).value], ['leadcall', call], q); }
  // January 1: this year has no statement, so the year that is over is said, and said to be that
  for (const q of ['how much did i make this year', 'how many clients did i lose this year', 'how many policies did i write this year', 'chargebacks this year', 'how much did humana pay me this year', `what did ${name} pay me this year`]) { const a = AJ(q), b = AJ(q.replace('this year', 'in 2026')); eq([a.kind, a.head, a.value, a.line, a.rows], [b.kind, b.head, b.value, b.line, b.rows], `${q}: 2026's answer`); ok(/^No statement is in for 2027 yet, so this is 2026\.$/.test(a.note) && / 2026/.test(a.line), 'and it says so'); }
  for (const q of ['how much did i make this month', 'how much did i make this week', 'how much did i make in 2027 compared to 2026']) ok(!/so this is 2026/.test((AJ(q) || {}).note || ''), `${q}: no other month is put in its place`);
  eq(A.ask('how much did i make this year', J, { today: '2028-02-01' }).head, 'Nothing yet', 'two years on, nothing is'); { const r = AJ('am i on track for my goal'); if (r.head === 'No goal set') ok(/Set one for 2027/.test(r.line) && r.rows[0].l === 'Take-home pay in 2026', 'a goal is set for the year that began'); }
  eq(AJ('who referred the most people').rows.concat({ l: AJ('who referred the most people').head }).filter(x => /'S\b/.test(x.l)), [], "Dr. Lee's, not Dr. Lee'S"); ok(nice, 'their name as it is written');
}

// ---- 3d. both, what if, after tax, the most CMS allows, did they leave ------------------------------------------------
{
  const day1 = '2027-01-01', J = require('../samplebook.js').sample(day1), tax = y => (y && y !== 2026 ? null : { year: 2026, total: 39260, rate: 28, aside: 30, paid: 0, saved: 0, next: null }), AJ = q => A.ask(q, J, { today: day1, tax }), M3 = ['Medicare Advantage', 'Med Supp', 'Part D (PDP)'];
  const pols = J.clients.list.flatMap(c => c.detail.map(d => ({ ...d, client: c.client }))), has = (fams, car) => new Set(pols.filter(d => fams.includes(d.family) && (!car || d.carrier === car) && d.status === 'Yes').map(d => d.client)), meet = (a, b) => [...a].filter(x => b.has(x)).sort(), DV = ['Dental / Vision'], ALL = [...new Set(pols.map(d => d.family))];
  for (const [q, want] of [['how many clients have med supp and dental', meet(has(['Med Supp']), has(DV))], ['how many of my clients have both medicare and dental', meet(has(M3), has(DV))], ['who has part d and med supp', meet(has(['Part D (PDP)']), has(['Med Supp']))], ['clients with aetna and humana', meet(has(ALL, 'Aetna'), has(ALL, 'Humana'))], ['clients with humana medicare advantage and dental', meet(has(['Medicare Advantage'], 'Humana'), has(DV, 'Humana'))]]) {
    const r = AJ(q); eq([r.kind, r.value, r.rows.map(x => x.client)], ['clients', want.length, want.slice(0, 8)], q); ok(/^With both: /.test(r.line), 'and says both'); }
  ok(meet(has(['Part D (PDP)']), has(['Med Supp'])).length > 0 && meet(has(ALL, 'Aetna'), has(ALL, 'Humana')).length > 0, 'the demo book has some');
  { const r = AJ('clients with med supp or dental'), u = new Set([...has(['Med Supp']), ...has(DV)]); eq(r.value, u.size, 'or: either'); ok(/ or /.test(r.line) && !/ and Dental/.test(r.line), r.line); } eq(AJ('how many med supp and dental policies do i have').value, pols.filter(d => d.status === 'Yes' && ['Med Supp', ...DV].includes(d.family)).length, 'policies of both lines are added up');
  { const one = (q) => AJ(q).value, r = one('how much did i make from medicare and dental in 2026'); eq(r, Math.round((one('how much did i make from medicare in 2026') + one('how much did i make from dental in 2026')) * 100) / 100, 'Medicare beside another line is not left out of a sum'); }
  // everybody with one carrier gone
  for (const [q, c] of [['what happens if everyone with humana leaves', 'Humana'], ['how much would i lose if i lost aetna', 'Aetna'], ['what if humana drops me', 'Humana']]) { const r = AJ(q), sc = J.scorecard.carriers.find(x => x.carrier === c), back = J.cbwatch.items.filter(x => x.carrier === c).reduce((s, x) => s + Math.round(x.at_risk * 100), 0) / 100; eq([r.kind, r.value], ['whatif', sc.residual_year], q); eq(Number(r.rows.find(x => x.l === 'Could be charged back').v.replace(/[$,]/g, '')), back, 'what could be taken back'); eq(r.rows.find(x => x.l === 'Clients').v, String(has(ALL, c).size), 'how many clients'); }
  eq(AJ('how much would i lose if aetna cut commissions').kind, 'unsure', 'a cut is not a loss of everybody');
  // after costs and tax
  { const net = add(J.series.filter(s => s.date.startsWith('2026')), s => s.net); for (const q of ["what's my take home after taxes", 'how much did i make after taxes in 2026', 'how much do i have left after tax']) eq([AJ(q).kind, AJ(q).value], ['aftertax', Math.round((net - 39260) * 100) / 100], q); eq(A.ask('what is my take home after taxes', J, { today: day1 }).kind, 'unsure', 'no tax known, no answer'); eq([AJ("what's my effective tax rate").value, AJ("what's my effective tax rate").kind], [28, 'tax']); }
  // the most CMS lets a carrier pay, by year; what my carrier pays me is another question
  { const K = J.rates.cms, N = K.next, C0 = K.caps; eq([AJ(`what is the commission on a new mapd in ${N.year}`).value, AJ(`what is the commission on a new medicare advantage plan in ${C0.year}`).value, AJ('what is the renewal commission on part d').value, AJ('what is the most a carrier can pay for medicare advantage').value], [N.ma[0], C0.ma[0], N.pdp[1], N.ma[0]], 'CMS amounts'); eq(AJ('what is the commission on a new mapd in 2019').kind, 'unsure', 'a year it has no amounts for'); }
  { const r = AJ('how much does aetna pay for a new med supp'); eq([r.kind, r.view], ['rates', 'rates'], 'what my statements say'); ok(/new/.test(r.line), r.line); }
  // one client: did they leave
  { const L = J.lapses.lapses.filter(x => x.status !== 'saved'), nm = c => c.split(', ').reverse().join(' ').toLowerCase(); let yes = 0, part = 0, no = 0; for (const c of J.clients.list) { const q = `did ${nm(c.client)} leave`, r = AJ(q), ended = L.filter(x => x.client === c.client).length, on = c.detail.filter(d => d.status === 'Yes').length; eq([r.kind, r.value, r.head], ['left', ended, !ended ? 'No' : on ? 'Not altogether' : 'Yes'], q); ended ? on ? part++ : yes++ : no++; } ok(part + yes > 3 && no > 50, `${yes} left, ${part} in part, ${no} did not`);
    const w = J.clients.list[3]; eq(bare2(AJ(`when did ${nm(w.client)} become a client`)), bare2(AJ(`when did ${nm(w.client)} start`)), 'since when'); }
  for (const [a, b] of [['did i beat last year', 'am i up or down from last year'], ['what percentage of clients left', 'what is my lapse rate'], ['what percent of my clients stay with me', 'what is my retention rate']]) eq(bare2(AJ(a)), bare2(AJ(b)), a);
  function bare2(r) { return r && { kind: r.kind, head: r.head, value: r.value, line: r.line, rows: r.rows }; }
}

// ---- 3e. who I saw, what I did, a weekday, one thing and not the other ------------------------------------------------
{
  const day1 = '2027-01-01', J = require('../samplebook.js').sample(day1), two = J.clients.list.slice(0, 2).map(c => c.client);   // January 1, 2027 is a Friday
  const notes = [{ c: two[0], n: 'One', t: 'Call', x: 'hi', d: '2026-12-31', talk: true }, { c: two[1], n: 'Two', t: 'Annual review: no answer', x: '', d: '2026-12-31' }, { c: two[1], n: 'Two', t: 'Check-in: text', x: '', d: '2026-12-23', talk: true }, { c: two[0], n: 'One', t: 'Call', x: '', d: '2026-12-22', talk: true }, { c: null, n: '', t: 'Done', x: 'Order cards', d: '2026-12-31' }, { c: two[0], n: 'One', t: 'To-do', x: '', d: '2027-01-01', ahead: true }], AJ = (q, o) => A.ask(q, J, { today: day1, notes, ...o });
  for (const [q, who] of [['who did i talk to yesterday', [two[0]]], ['who did i see last week', [two[1], two[0]]], ['which clients did i call in december', [two[0], two[1]]], ['how many people did i reach last week', [two[1], two[0]]], ['who did i call today', []]]) { const r = AJ(q); eq([r.kind, r.value, r.rows.map(x => x.client)], ['seen', who.length, who], q); }
  eq(AJ('who did i talk to yesterday', { notes: null }).kind, 'unsure', 'without the log it is not guessed'); eq(AJ('who have i not talked to in six months').kind, 'quiet', 'who I have not is the other question');
  { const r = AJ('what did i do yesterday'); eq([r.kind, r.value], ['did', 3]); eq(AJ('what did i do today').head, 'Nothing logged', 'a to-do still open is not done'); }
  // weekdays: the last one of what is over, the next one of what is to come
  const on = d => J.series.filter(s => s.date === d).reduce((t, s) => t + s.net, 0); eq([AJ('how much was my check last wednesday').value, AJ('how much did i make on wednesday').value], [on('2026-12-30'), on('2026-12-30')], 'the last Wednesday'); ok(/on Wednesday, Dec 30$/.test(AJ('how much did i make on wednesday').line)); ok(/Monday, Dec 28$/.test(AJ('how much did i make on monday').line), 'Monday before today');
  for (const q of ['what is due monday', 'what do i have on monday', 'what do i have to do on monday']) ok(/on Monday, Jan 4/.test(AJ(q).line), `${q}: ${AJ(q).line}`); { const r = AJ('appointments on saturday'); eq([r.value, r.line], [J.todos.items.filter(t => t.appt && t.date === '2027-01-02').length, 'On Saturday, Jan 2']); } ok(/Friday, Jan 1/.test(AJ('what is due friday').line), 'today is a Friday');
  // one thing and not the other: who has it is with that carrier, what is missing is missing altogether
  const act = (c, fn) => c.detail.some(d => d.status === 'Yes' && fn(d)), no = (c, fam) => !c.detail.some(d => d.status !== 'No' && d.family === fam);
  for (const [q, f] of [['which clients have humana and no part d', c => act(c, d => d.carrier === 'Humana') && no(c, 'Part D (PDP)')], ['clients with aetna med supp but no dental', c => act(c, d => d.carrier === 'Aetna' && d.family === 'Med Supp') && no(c, 'Dental / Vision')], ['clients with no aetna med supp', c => act(c, () => true) && !c.detail.some(d => d.status !== 'No' && d.carrier === 'Aetna' && d.family === 'Med Supp')], ['clients without life insurance', c => act(c, () => true) && no(c, 'Life / Final Expense')]]) { const r = AJ(q), want = J.clients.list.filter(f).length; eq([r.kind, r.value], ['without', want], q); ok(r.asks && want > 5, 'and it is taken as a question'); }
  for (const [a, b] of [['did humana pay me right', 'did humana short me'], ['who cost me the most in chargebacks', 'who had the biggest chargebacks'], ['how big is my book', 'how many clients do i have'], ['how are my residuals trending', 'are my residuals up or down']]) { const x = AJ(a), y = AJ(b); ok(x.kind !== 'unsure', a); eq([x.kind, x.head, x.line], [y.kind, y.head, y.line], a); }
  eq([AJ('did humana pay me right').kind, AJ('how many statements are there').value], ['under', new Set(J.series.map(s => s.date)).size], 'pay that is short, and every statement'); eq(AJ('how many statements came in in 2026').line, 'Received in 2026');
}

// ---- 4. the page ----------------------------------------------------------------------------------------------------
const read = f => { const p = path.join(ROOT, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : ''; };
const js = [read('app.js'), read('index.html')].find(t => t.includes('// ================= ASK YOUR BOOK =================')), html = read('index.html');
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, 'missing ' + a); return s.slice(i, j + b.length); };
const block = cut(js, '// ================= ASK YOUR BOOK =================', '// ================= ASK YOUR BOOK end ================='), fn = name => cut(js, `function ${name}(`, '\n}');
ok(/<script src="\/?askbook\.js"><\/script>/.test(html) && /id="askTry"/.test(html), 'the page loads it and has the questions to try');
const views = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]));
const link = v => ({ getAttribute: () => v, querySelector: () => ({ textContent: v }) });
const cmds = [...html.matchAll(/<a data-view="([^"]+)"[^>]*>[\s\S]*?class="lbl">([^<]*)</g)].map(m => ({ type: 'view', view: m[1], label: m[2], ic: '' })).concat([...js.matchAll(/type:'action',label:'([^']+)'/g)].map(m => ({ type: 'action', label: m[1], ic: '' })));
ok(cmds.length > 50, 'the pages and actions Search lists');
const page = (data, today) => new Function('DATA', 'window', 'AskBook', 'document', 'isoToday', 'esc', 'cmdkCommands', 'recentClients', `${block}\nconst raAsk=()=>null,lbSum=null,psNow=()=>null,estNextDue=()=>null,chgHeadline=()=>null,taxSaved=()=>({}),taxDefaults=()=>({income:0,expenses:0}),taxInputs=()=>({}),calcTax=()=>({total:0,netProfit:0}),taxScorp=()=>null,yeYears=()=>[],titleize=esc,fmt=String,srchDate=x=>x,cliState=()=>({k:'',t:''}),ywItems=()=>[],ywAll=()=>[],cmdkOpenClient=()=>{},gotoView=()=>{},$=()=>null,tcData=()=>DATA.touch||{};let _srchIdx=null,_srchFor=null;
${(js.match(/^function polKey\([^\n]*\n/m) || [''])[0]}${/^function cliKey\(/m.test(js) ? fn('cliKey') + '\n' : ''}${['srchWords', 'srchBest', 'srchLabel', 'telDigits', 'tcPhoneFmt'].map(f => js.match(new RegExp(`function ${f}\\([^\\n]*\\n`))[0]).join('')}${['srchDist', 'srchWord', 'srchIndex', 'clientSearch', 'telMatches', 'telItems', 'cmdkResults', 'cmdkRowHtml'].map(fn).join('\n')}\n${js.match(/function cmdkClientItem\([^\n]*\n/)[0]}
return { cmdkResults, cmdkRowHtml, askWhere, askMiss };`)(data, { AskBook: A }, A, { querySelector: s => { const v = (/data-view="([^"]+)"/.exec(s) || [])[1]; return views.has(v) ? link(v) : null; } }, () => today, x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), () => cmds, () => []);
const U = page(S, day);
let rows = U.cmdkResults('who got charged back this year');
eq([rows[0].sec, rows[1].type, rows[2].type], ['Answer', 'ask', 'askrow'], 'the answer first, then its clients');
ok(/ask-head">\d+ chargeback/.test(U.cmdkRowHtml(rows[1], 0)) && /Open chargebacks/.test(U.cmdkRowHtml(rows[1], 0)) && /id="cmdk-opt-0"/.test(U.cmdkRowHtml(rows[1], 0)), 'drawn, with the page it opens');
rows = U.cmdkResults(''); eq(rows.filter(x => x.type === 'askq').length, 3, 'three to try before anything is typed'); ok(/How much did I make/.test(U.cmdkRowHtml(rows.find(x => x.type === 'askq'), 1)), 'in words');
// an ordinary search is left as it was: every page, action, carrier and client by name
for (const x of cmds) { const a = U.cmdkResults(x.label), i = a.findIndex(y => !y.sec); if (/^(who|what|when|how|which|am|is|are)\b|\?/i.test(x.label)) continue; assert.ok(a[i].type !== 'ask', `"${x.label}" opens its page, not an answer`); n++; }
for (const q of carriers.concat(S.clients.list.map(c => c.client), S.clients.list.map(c => c.client.split(', ').reverse().join(' ')), S.clients.list.slice(0, 20).map(c => c.detail[0].policy), ['residuals', 'chargebacks', 'policies', 'best', 'aetna med supp'])) { assert.ok(!U.cmdkResults(q).some(x => x.type === 'ask'), `"${q}" is a search, not a question`); n++; }
// every page an answer opens is in the menu
for (const v of uniq([...read('askbook.js').matchAll(/view: (?:[^,}]*\? )?'([a-z0-9]+)'(?: : '([a-z0-9]+)')?/g)].flatMap(m => [m[1], m[2]]).filter(Boolean))) ok(views.has(v), 'a page in the menu: ' + v);
for (const v of uniq(means)) ok(views.has(v), 'a word opens a page in the menu: ' + v);
// names from a statement are text, never markup
{ const bad = JSON.parse(JSON.stringify(BOOK)); bad.chargebacks.items[0].client = '<IMG SRC=X>, "EVE"'; bad.clients.list[2].client = '<IMG SRC=X>, "EVE"';
  const V = page(bad, T), out = V.cmdkResults('who got charged back this year').filter(x => !x.sec).map((x, i) => V.cmdkRowHtml(x, i)).join(''); ok(/&lt;img/i.test(out) && !/<img/i.test(out), 'escaped'); ok(!/<img/i.test(V.cmdkRowHtml(V.cmdkResults('who got charged back')[1], 0)), 'in the answer too'); }
eq(U.askMiss({ words: ['zebra'] }), 'I don\'t know what "zebra" means here. Try one of these:', 'says the word it missed');
ok(/const known=askNow\(q\); if\(known&&known\.kind!=='unsure'\)\{ askReply\([^\n]*return; \}/.test(js) && js.indexOf('const known=askNow(q)') < js.indexOf("fetch('/api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'ask'"), 'Insights answers from the page before anything is sent');

// what a carrier will pay: its month under way, and its January with the plans that start to renew (Pay calendar's own figures)
{ const { movedTo } = require('../samplebook.js'), { buildSummary } = require('../aggregate.js');
  for (const [day, mon, when] of [['2026-12-24', 'january', 'next'], ['2027-01-02', 'january', 'next'], ['2026-12-24', 'december', 'now']]) { const m = movedTo(day), S = buildSummary(m.recs || m, { today: day }); let began = 0;
    for (const c of S.paycal.carriers.filter(x => x.next_month > 0 || x.this_month.amount > 0)) { const say = `what will ${c.carrier.toLowerCase()} pay me in ${mon}`, r = A.ask(say, S, { today: day }); ok(r && r.kind === 'expect', `answered on ${day}: ${say} (${r && r.kind})`);
      const want = when === 'now' ? c.this_month.amount + c.to_come : c.next_month; ok(Math.abs(r.value - want) < .01, `${say}: ${want}, got ${r.value}`);
      ok(Math.abs(r.rows.reduce((t, x) => t + Number(x.v.replace(/[$,]/g, '')), 0) - (r.rows.length ? want : 0)) < .02, 'its parts add up'); if (when === 'next' && c.starting) { began++; ok(r.rows.some(x => x.l === 'Plans that start to renew'), 'and says what begins'); } }
    if (when === 'next') { ok(began > 1, 'some begin'); const all = A.ask('how much will i make in january', S, { today: day }), jan = S.value.cashflow.find(x => x.month === 1); eq(all.value, jan.amount, 'the whole book\'s January: the year ahead\'s own'); ok(all.rows.some(x => x.l === 'Plans that start to pay'), 'with what begins'); } } }

// the kind of plan, read off the plans' names: counted again here from the clients' own policies, in force only
{ const { movedTo } = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), day = '2027-01-20', m = movedTo(day), S = buildSummary(m.recs || m, { today: day }), pol = S.clients.list.flatMap(c => c.detail.map(d => ({ ...d, client: c.client }))).filter(d => d.status === 'Yes' || d.unpaid), who = f => new Set(pol.filter(f).map(d => d.client)).size, q = s => A.ask(s, S, { today: day }) || {};
  const G = d => d.product.endsWith('SUPP PLAN G'), N = d => d.product.endsWith('SUPP PLAN N'), P = d => d.product.endsWith('PPO'); ok(who(G) > 5 && who(N) > 5 && who(P) > 5);
  for (const [s, v] of [['how many plan g clients do i have', who(G)], ['who has plan g', who(G)], ['plan n clients', who(N)], ['how many supp n clients', who(N)], ['how many people have a ppo', who(P)], ['who has a humana ppo', who(d => P(d) && d.carrier === 'Humana')], ['how many plan n policies', pol.filter(N).length], ['how many mutual plan n policies', pol.filter(d => N(d) && d.carrier === 'Mutual of Omaha').length], ['who has aetna plan n', who(d => N(d) && d.carrier === 'Aetna')], ['who has an hmo', 0], ['high deductible plan g clients', 0]]) { const r = q(s); eq([r.kind, r.value], ['planned', v], s); ok(r.rows.length === Math.min(8, new Set(r.rows.map(x => x.client)).size), s); }
  eq(q('who has a ppo').line, 'In force with a PPO'); eq(q('who has a humana ppo').line, 'In force with Humana PPO'); for (const s of ['plan a trip', 'how much did plan g clients pay me', 'plan g', 'plan k limit', 'how many plans did i write']) ok(q(s).kind !== 'planned', s + ' is another question'); }

// short questions with one plain answer, each counted again here
{ const { movedTo, sampleConfig } = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), day = '2027-01-20', m = movedTo(day), S = buildSummary(m.recs || m, { ...sampleConfig(), today: day }), q = s => A.ask(s, S, { today: day }) || {};
  const H = S.referrals.households; for (const s of ['how many couples do i have', 'my households', 'how many households do i have']) { const r = q(s); eq([r.kind, r.value, r.rows[0].client], ['homes', H.length, H[0].members[0].client], s); } ok(/ and /.test(q('my households').rows[0].l));
  const an = S.retention.anniversaries.list, between = (a, b) => an.filter(x => x.date >= a && x.date <= b).length; ok(an.length > 5);
  for (const [s, a, b] of [['whose anniversary is coming up', day, '2027-02-19'], ['upcoming anniversaries', day, '2027-02-19'], ['any anniversaries this week', day, '2027-01-23'], ['anniversaries next week', '2027-01-24', '2027-01-30'], ['who has an anniversary this month', day, '2027-01-31'], ['policy anniversaries next month', '2027-02-01', '2027-02-28'], ['anniversaries in the next 60 days', day, '2027-03-21']]) eq([q(s).kind, q(s).value], ['annivs', between(a, b)], s);
  const kind = k => S.paycal.carriers.filter(c => c.kind === k && c.status !== 'stopped').length; eq(['who pays me every week', 'which carriers pay monthly', 'who pays me quarterly'].map(s => [q(s).kind, q(s).value]), [['paysevery', kind('every')], ['paysevery', kind('monthly')], ['paysevery', kind('quarterly')]]);
  const pol = S.clients.list.flatMap(c => c.detail.filter(d => d.status === 'Yes' || d.unpaid).map(() => c.client)), want = Math.round(100 * pol.length / new Set(pol).size) / 100; for (const s of ['how many policies per client', 'average policies per client', 'how many policies does each client have']) eq([q(s).kind, q(s).value], ['perclient', want], s);
  eq([q('who started this month').kind, q('what percent of my business is humana').kind, q('am i free tomorrow').kind], ['newclients', 'share', 'appts']);
  // a share of the income, never the carrier's rate; the year it was asked of is kept
  const inc = (y, c) => { const l = S.statements ? [] : (m.recs || m).filter(x => x.date.startsWith(y) && x.date <= day).flatMap(x => x.items).filter(i => i.payable > 0 && i.section !== 'chargebacks'), sum = a => a.reduce((v, i) => v + i.payable, 0); return Math.round(100 * sum(l.filter(i => i.carrier === c)) / sum(l)); };
  for (const s of ['what percent of my income last year was from humana', 'what share of my income in 2026 came from humana', 'what percentage of my pay last year was humana']) eq([q(s).kind, q(s).value], ['part', inc('2026', 'Humana')], s); eq([q('what percent of my income is aetna').kind, q('what percent of my income is aetna').value], ['part', inc('2027', 'Aetna')]);
  // who is missing something, from the call lists' own people
  const on = S.lists.people.filter(x => x.on), by = Object.fromEntries(S.touch.clients.map(c => [c.client, c])), no = [['who is missing a phone number', x => !x.p], ["which clients don't have a phone number", x => !x.p], ['clients without an address', x => !x.a], ['who has no email', x => !(by[x.client] || {}).email], ['how many clients have no birthday saved', x => !x.b], ['list my spanish speaking clients', x => x.es], ['who have i never called', x => !x.u]];
  for (const [s, f] of no) { const r = q(s), l = on.filter(f); eq([r.kind, r.value], ['people', l.length], s); ok(r.rows.every(x => l.some(y => y.client === x.client)), s); }
  eq([q('what is the 2027 mileage rate').value, q('irs mileage rate').value, q('mileage rate last year').value, q('mileage rate 2026').rows.length, q('mileage rate 2031').kind], [76.5, 76.5, 76, 2, 'unsure']); eq(q('what changed since last month').kind, 'why'); eq(q('who should i review before aep').kind, 'reviews'); eq(q('how much true up am i owed').kind, 'trueup'); eq([q('how much is pending').kind, q('how much is pending').value], ['pend', S.pending.latest_total]);
  eq(q('who does not have dental').kind, 'without', 'a plan they lack is another list');
  // two months or quarters against each other: a year said at the end is the year of both
  const net = (f, t2) => Math.round((m.recs || m).filter(x => x.date >= f && x.date <= t2).reduce((v, x) => v + x.pay_period_net, 0) * 100) / 100, line = s => q(s).line;
  for (const [s, want] of [['q1 vs q2 last year', 'in Q2 2026 against Q1 2026'], ['compare january and february last year', 'in February 2026 against January 2026'], ['january vs february 2026', 'in February 2026 against January 2026'], ['q3 vs q1 last year', 'in Q3 2026 against Q1 2026'], ['december vs january', 'in January 2027 against December 2026'], ['q4 2025 vs q1 2026', 'in Q1 2026 against Q4 2025'], ['january vs january last year', 'in January 2027 against January 2026']]) ok(line(s).startsWith('Take-home pay: ' + want), s + ': ' + line(s));
  { const a2 = net('2026-01-01', '2026-03-31'), b2 = net('2026-04-01', '2026-06-30'); eq(q('q1 vs q2 last year').head, `${b2 >= a2 ? 'Up' : 'Down'} ${Math.round(Math.abs(b2 - a2) / a2 * 100)}%`); }
  eq([q('what do i make on a med supp').kind, q('what should i write this month').kind], ['perapp', 'unsure']);
  // one season against the one before
  { const L = S.seasons.list.filter(x => x.kind === 'AEP' && x.start <= LAST && x.end >= S.seasons.first_date); eq(['how did aep compare to last year', 'compare aep this year to last year', `aep ${L[0].year} vs ${L[1].year}`].map(s => [q(s).kind, q(s).value]), [0, 1, 2].map(() => ['seasonvs', L[0].apps - L[1].apps])); }
  eq([q('what would someone pay for my book').kind, q('how many prospects turned into clients').kind, q('what is the average commission for a med supp').kind], ['worth', q('what is my close rate').kind, 'perapp']);
  // what it takes and what comes by itself, worked out from the statements here
  { const R = S.series, last = R[R.length - 1].date, yr = R.filter(x => x.date.startsWith(day.slice(0, 4))), got = yr.reduce((v, x) => v + x.net, 0), days = Math.round((Date.parse(day.slice(0, 4) + '-12-31') - Date.parse(yr.length ? last : day.slice(0, 4) + '-01-01')) / 864e5), come = S.projections.residual_annual * days / 365;
    const from = new Date(Date.parse(last) - 365 * 864e5).toISOString().slice(0, 10), y1 = R.filter(x => x.date > from), each = y1.reduce((v, x) => v + x.advances, 0) / y1.reduce((v, x) => v + (x.enrollments || 0), 0), need = Math.ceil((300000 - got - come) / each);
    for (const s of ['how many policies do i need to make 300k', 'how many sales to make $300,000 this year', 'how many apps would i need to write to earn 300000']) eq([q(s).kind, q(s).value], ['toreach', need], s);
    const a = q('how many policies do i need to write a month to make 300k'); eq(a.value, Math.max(1, Math.ceil(need / (days / 30.44) - 0.05))); ok(a.line.includes('to make $300,000 in 2027'), a.line);
    eq(q('how many policies do i need to make $1,000').head, 'None'); eq(q('how many aetna policies do i need to make 300k').kind, 'unsure', 'one carrier alone is not worked out');
    eq(q('when will i hit 900k').head, 'Not in 2027'); const end = S.projections.net_annual, goal = Math.round((got + end) / 2 / 1000) * 1000, w = q(`when will i make ${goal}`), share = (goal - got) / (end - got); ok(Math.abs((Date.parse(w.value) - Date.parse('2027-12-31')) / 864e5 + days * (1 - share)) < 2, `${goal}: ${w.value}`);
    for (const s of ['if i stop selling how much do i make', 'what would i make if i stopped writing business', 'how much would i make a year if i quit']) eq([q(s).kind, q(s).value], ['stop', S.projections.residual_annual], s); }
  { const since = new Map(); for (const c of S.clients.list) for (const x of c.detail) if (x.first_written && !(since.get(c.client) <= x.first_written)) since.set(c.client, x.first_written); const before = k => `${2027 - k}${day.slice(4)}`, on = S.clients.list.filter(c => c.active > 0), n2 = k => on.filter(c => since.get(c.client) <= before(k)).length;
    for (const k of [1, 2]) { eq(q(`who has been with me over ${k} year${k > 1 ? 's' : ''}`).value, n2(k)); ok(n2(k) > 0); } eq(q('clients with me less than 1 year').value, on.filter(c => since.get(c.client) > before(1)).length); eq(q('who has been with me over 20 years').head, 'Nobody'); }
  { const d = S.series.map(x => x.date), g = d.slice(1).map((x, i) => (Date.parse(x) - Date.parse(d[i])) / 864e5); eq(q('what is my longest gap without pay').value, Math.max(...g)); eq(q('how many clients did i gain last month').value, q('how many new clients did i get last month').value); }
  eq(['clients over 80', 'how old are my clients', 'average age of my clients'].map(s => q(s).kind), ['ages', 'ages', 'ages']); ok(q('who is turning 65').kind !== 'ages');
  { const D = JSON.parse(JSON.stringify(S)); D.touch.clients.forEach((c, i) => { c.addr = i % 3 ? `${i} Test St, Bend, OR 97701` : i % 2 ? `${i} Test St, Boise, ID 83702` : ''; }); const homes = D.touch.clients.map(c => c.addr), at = w => homes.filter(x => x.includes(w)).length, qa = s => A.ask(s, D, { today: day });
    eq([qa('which city has the most clients'), qa('what states are my clients in'), qa('where do my clients live')].map(a => [a.head, a.value]), [['Bend, OR', at('Bend')], [D.ready.states.OR || 'OR', at('OR')], ['Bend, OR', at('Bend')]]); eq(q('which zip code has the most clients').head, S.touch.clients.some(c => c.addr) ? q('which zip code has the most clients').head : 'No addresses yet'); }
  for (const s of ['how much do my households pay me', 'anniversary gift ideas', 'who pays me the most', 'how many policies did i write per month']) ok(!['homes', 'annivs', 'paysevery', 'perclient'].includes(q(s).kind), s + ' is another question'); }
// ---- workdays and holidays, the biggest sale, what a plan is worth, who pays fastest, next week, one client's windows ----
{
  const day = '2027-01-04', J = require('../samplebook.js').sample(day), at = (q, d, o) => A.ask(q, J, { today: d || day, ...o });
  // the holidays as the federal calendar lists them, those that fall on a weekend on the day offices close
  const LIST = ['2027-01-18', '2027-02-15', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-10-11', '2027-11-11', '2027-11-25', '2027-12-24', '2027-12-31', '2028-01-17', '2028-02-21', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-10-09', '2028-11-10', '2028-11-23', '2028-12-25'];
  let d = day; for (const h of LIST) { const r = at('when is the next holiday', d); eq(r.value, h, `the next holiday from ${d}`); eq(at('is today a holiday', h).head, 'Yes', h); d = new Date(Date.parse(h) + 864e5).toISOString().slice(0, 10); }
  const work = (a, b) => { let k = 0; for (let x = Date.parse(a); x <= Date.parse(b); x += 864e5) { const u = new Date(x); if (u.getUTCDay() % 6 && !LIST.includes(u.toISOString().slice(0, 10))) k++; } return k; };
  for (const [q, a, b] of [['how many work days are left this month', day, '2027-01-31'], ['work days left this year', day, '2027-12-31'], ['how many business days are left in the quarter', day, '2027-03-31'], ['how many working days until aep', day, '2027-10-14'], ['work days left this week', day, '2027-01-09'], ['how many workdays next month', '2027-02-01', '2027-02-28']]) { const r = at(q); eq([r.kind, r.value], ['workdays', work(a, b)], q); }
  eq([at('when is thanksgiving').value, at('when is july 4th').kind, at('when is christmas 2028').value, at('when is memorial day', '2027-06-02').value], ['2027-11-25', 'holiday', '2028-12-25', '2028-05-29'], 'one that is over is next year\u2019s'); eq([at('is tomorrow a holiday').head, at('is monday a holiday', '2027-01-15').head], ['No', 'Yes']);

  const pols = J.clients.list.flatMap(c => c.detail.map(x => ({ ...x, client: c.client }))), FAM = [['annuity', 'Annuity'], ['med supp', 'Med Supp'], ['medicare advantage', 'Medicare Advantage']];
  eq(at('biggest sale').value, Math.max(...pols.map(x => x.advances))); eq(at('biggest sale last year').value, Math.max(...pols.filter(x => x.first_written.startsWith('2026')).map(x => x.advances)), 'a year'); eq(at('biggest sale this year').head, 'None', 'nothing is written yet this year');
  for (const [w, f] of FAM) { eq(at(`biggest ${w} sale`).value, Math.max(...pols.filter(x => x.family === f).map(x => x.advances)), w);
    const on = pols.filter(x => x.family === f && x.status === 'Yes'), T = J.value.book_value.by_type.find(x => x.type === f), yr = T && on.length ? T.residual_annual / on.length : 0, s = pols.filter(x => x.family === f && x.advances > 0 && x.first_written > '2024-12-30'), up = s.reduce((a, x) => a + x.advances, 0) / s.length, k = J.value.base_retention, r = at(`how much is a ${w} client worth`);
    ok(Math.abs(r.value - (up + yr * (k + k * k + k ** 3 + k ** 4))) < 0.01, `${w}: up front, and four years of residuals as clients leave`); }
  ok(at('what is my book worth').kind === 'worth', 'the book is still the book');

  const paid = J.apps.items.filter(x => x.paid_on && x.carrier === 'Humana').map(x => (Date.parse(x.paid_on) - Date.parse(x.written)) / 864e5).sort((a, b) => a - b), mid = paid.length % 2 ? paid[paid.length >> 1] : Math.round((paid[paid.length / 2 - 1] + paid[paid.length / 2]) / 2);
  ok(paid.length > 0); eq(at('how long does humana take to pay').value, mid, 'from the day written'); eq(at('which carrier pays the fastest').kind, 'payfast'); eq(at('how long does aetna take to pay').kind, 'when', 'nothing of theirs was logged: the days they pay');
  { const r = at('how much will i get next week'), c = J.paycal.carriers.filter(x => x.status !== 'stopped' && x.usual > 0 && (x.kind === 'every' || x.next && x.next.from <= '2027-01-16' && x.next.to >= '2027-01-10')); eq(r.rows.map(x => x.l).sort(), c.map(x => x.carrier).sort(), 'who pays in the week of January 10'); ok(r.value > 0 && r.value < c.reduce((s, x) => s + x.usual, 0), 'a weekly carrier\u2019s week, not its month'); }
  { const avg = J.projections.seasonality_net, r = at('which month is usually the slowest'); eq(r.value, avg.indexOf(Math.min(...avg)) + 1); eq(at('what month is usually my best').value, avg.indexOf(Math.max(...avg)) + 1); eq(at('what was my worst month').kind, 'top', 'one month that was is another question'); }

  // one client: by what they have, and the day
  const has = (c, f) => c.detail.some(x => x.family === f && x.status === 'Yes'), plain = c => require('../todos.js').plainName(c.client), win = new Set(J.touch.windows.filter(w => w.open).map(w => w.client)), once = J.clients.list.filter((c, i, l) => l.filter(x => plain(x) === plain(c)).length === 1);
  let seen = [0, 0]; for (const c of once.filter(x => has(x, 'Medicare Advantage') || has(x, 'Part D (PDP)') || has(x, 'Med Supp'))) {
    const q = `can ${plain(c)} change plans`, oep = at(q); if (oep.kind !== 'canchange') continue; const may = has(c, 'Medicare Advantage') || win.has(c.client); eq(oep.value, may, `January: ${q}`); seen[+may]++;
    const jun = A.ask(q, { ...J, touch: { ...J.touch, windows: [] } }, { today: '2027-06-10' }), nov = at(q, '2027-11-01'); eq(jun.value, false, 'June, with no window of a state'); if (!win.has(c.client)) eq(nov.value, has(c, 'Medicare Advantage') || has(c, 'Part D (PDP)'), 'AEP'); }
  ok(seen[0] > 5 && seen[1] > 20, `both kinds were there (${seen})`);

  // a year with no statement yet: the whole year as Projections shows it, not the residuals alone
  const ahead = () => ({ year: 2027, net: 150000, residual: 50000, newbiz: 110000 });
  { const r = at('how much will i make in 2027', day, { ahead: () => ({ ...ahead(), grown: 163000 }) }); eq([r.value, r.view], [150000, 'forecast'], 'the pace, as Forecast'); ok(r.note.includes('$163,000') && r.line.includes('at the pace you write now'), r.note); }
  for (const q of ['how much will i make this year', 'how much will i make in 2027']) { const r = at(q, day, { ahead }); eq([r.kind, r.value, r.view], ['yearahead', 150000, 'projections'], q); } eq(at('how much residual will i make this year', day, { ahead }).value, J.projections.residual_annual, 'residuals asked for are residuals'); eq(at('how much will i make this year', day).kind, 'expect', 'without the page, the residuals');
  { const r = at('when will i make 75k', day, { ahead }); ok(r.value >= '2027-06-28' && r.value <= '2027-07-04', `half of the year\u2019s pay is there in the middle of it (${r.value})`); eq(at('when will i make 200k', day, { ahead }).head, 'Not in 2027'); }
  { const r = at('what is my biggest risk'), top = J.scorecard.carriers.slice().sort((a, b) => b.residual_year - a.residual_year)[0]; eq([r.head, r.value], [top.carrier, top.residual_year]); }
  eq(['am i missing any payments', 'who missed a payment'].map(q => at(q).kind), ['late', 'late']); eq(at('cost per client').kind, 'sale'); eq(at('how many clients are under 65').kind, 'ages'); eq(at('which clients have been with me 2 years').value, at('which clients have been with me at least 2 years').value);
}

// ---- some clients fewer, some policies more, a place nobody lives in, and other ways to say it ----
{
  const day = '2027-01-04', S = require('../samplebook.js'), J = S.sample(day), at = (q, D) => A.ask(q, D || J, { today: day }), P = J.lists.people.filter(x => x.on && x.y > 0), each = P.reduce((a, x) => a + x.y, 0) / P.length, near = (a, b, w) => ok(Math.abs(a - b) < 0.02, `${w}: ${a} and ${b}`);
  near(at('what if I lose 10 clients').value, each * 10, 'ten average clients'); near(at('what if 3 clients leave').value, each * 3, 'three'); near(at('what if i lose 5000 clients').value, each * P.length, 'never more than there are'); eq(at('what if i lose humana').kind, 'whatif', 'a carrier is another question');
  const sold = J.clients.list.flatMap(c => c.detail).filter(x => x.advances > 0 && x.first_written > '2025-12-30'), up = l => l.reduce((a, x) => a + x.advances, 0) / l.length, ms = sold.filter(x => x.family === 'Med Supp');
  near(at('what if I write 5 more a month').value, up(sold) * 60, 'sixty more'); near(at('what if I sell 2 more med supps a week').value, up(ms) * 104, 'of one kind'); near(at('how much would i make if i sold 1 more annuity a month').value, up(sold.filter(x => x.family === 'Annuity')) * 12, 'an annuity a month'); ok(at('what if i write 5 more a month').rows.length === 2);
  const c = J.touch.clients.find(x => x.phone); eq([at(`text ${c.name}`).value, at(`call ${c.name}`).value], [c.phone_fmt, c.phone_fmt]); eq([at("what's next").kind, at('what now').kind], ['todo', 'todo']); eq(at('what is the soa rule').head, 'Scope of Appointment'); eq(at('what is the 48 hour rule').head, 'Scope of Appointment');
  eq(at('who lives in texas').head, 'No addresses yet'); const K = JSON.parse(JSON.stringify(J)); K.touch.clients[0].addr = '12 Main St, Denver, CO 80202'; K.touch.clients[1].addr = '14 Main St, Boulder, CO 80301';
  eq([at('who lives in texas', K).value, at('who lives in texas', K).line, at('who lives in tucson', K).line, at('clients in texas', K).head], [0, 'No saved address is in Texas', 'No saved address is in Tucson', 'Nobody']); eq([at('who lives in colorado', K).value, at('who lives in denver', K).value, at('how many clients in boulder', K).value], [2, 1, 1]);
  const tax = y => (y ? null : { year: 2026, total: 1000, rate: 30, aside: 31, paid: 0, saved: 0, next: { due: '2027-01-15', amount: 400, catchup: 0, covers: 'Sep to Dec 2026' } }), T = q => A.ask(q, J, { today: day, tax }); eq(T('what is my quarterly payment').kind, 'tax'); ok(/400/.test(T('what is my quarterly payment').head + T('what is my quarterly payment').line)); eq(T('how much do i set aside from each check').value, 31);
  for (const q of ['how many workdays left this month', 'which carrier pays fastest', 'who has the most policies', 'how much does a med supp pay', 'what is the part b deductible', 'how many policies do i need to make 200000', 'what if i lose 10 clients', 'next review', 'who has plan g', 'aep compared to last year', 'biggest risk']) { const r = at(q); ok(r.kind !== 'unsure' && r.asks === true, `Search shows the answer too: ${q} (${r.kind})`); }
  // why one left, what the ended ones cost, who owes the most, whom to thank, two years of new clients
  const LP = J.lapses.lapses, x0 = LP.find(x => x.reason === 'first_year'), call = x0.client.split(', ').reverse().join(' ').toLowerCase(), newest = LP.filter(x => x.client === x0.client).sort((a, b) => (a.ended < b.ended ? 1 : -1))[0];
  eq([at(`why did ${call} leave`).head, at(`why did ${call} leave`).client], [newest.reason_label, x0.client]); eq(at(`why did ${c.name} leave`).kind, 'unsure', 'somebody who is still here');
  eq(at('how much did i lose to cancellations').value, J.lapses.totals.residual_year, 'as Retention adds it up'); eq([at('how much did i lose to cancellations in 2019').value, at('how much did i lose to cancellations in 2019').head], [0, 'Nothing']);
  const big = J.carrier_check.carriers.slice().sort((a, b) => b.gap - a.gap)[0]; eq([at('which carrier owes me the most').head, at('which carrier owes me the most').value], [big.carrier, big.gap]); eq(at('who do i need to thank').value, J.referrals.totals.to_thank);
  const V = at('compare new clients 2026 and 2025'); eq([V.value, V.line], [at('new clients in 2026').value - at('new clients in 2025').value, `${at('new clients in 2026').value} new clients in 2026, ${at('new clients in 2025').value} in 2025`]); ok(V.value < 0 && /fewer/.test(V.head)); eq(at('how many new clients last year vs this year').value, V.value);
  const O = A.ask('how much am i owed', J, { today: day, owed: () => [{ title: 'A', worth: 800.5 }, { title: 'B', worth: 100 }] }); eq([O.value, O.rows.length, O.view], [900.5, 2, 'grow']); eq(A.ask('how much does humana owe me', J, { today: day, owed: () => [{ title: 'A', worth: 800.5 }, { title: 'B', worth: 100 }] }).value !== 900.5, true, 'one carrier is that carrier');
  eq([at('who should i call about dental').kind, at('which policies are about to lapse').kind, at('when will i get paid again').kind, at('am i free friday at 2').kind, at('am i free tomorrow at 2:30 pm').kind], ['without', 'mayleave', 'when', 'appts', 'appts']);
  ok(!/48/.test(at('clients in january').kind || '') && at('clients in january').kind !== 'town', 'a month is no place');
}
// ---- who and what comes out on top, what one policy pays, who moved, what was sent ----
{
  const day = '2027-01-04', J = require('../samplebook.js').sample(day), at = (q, D) => A.ask(q, D || J, { today: day }), pols = J.clients.list.flatMap(c => c.detail.map(x => ({ ...x, client: c.client }))), on = pols.filter(x => x.status === 'Yes' || x.unpaid);
  const tally = (l, k, v) => { const m = {}; for (const x of l) (m[k(x)] ||= new Set()).add(v(x)); return Object.entries(m).map(([a, b]) => [a, b.size]).sort((a, b) => b[1] - a[1]); };
  eq(at('who has the most policies').value, tally(on, x => x.client, x => x.policy)[0][1]); for (const [q, k] of [['which carrier do i have the most clients with', x => x.carrier], ['most popular product', x => x.family], ['what plans do my clients have', x => x.product]]) { const r = at(q), w = tally(on, k, x => x.client); eq([r.kind, r.value], ['popular', w[0][1]], q); ok(w.filter(x => x[1] === w[0][1]).some(x => x[0] === r.key), q); }
  { const l = J.retention.by_family.filter(x => x.persistency != null && x.active + x.lapsed >= 5).sort((a, b) => b.persistency - a.persistency), r = at('which product has the best retention'), w = at('which product has the worst retention'); ok(l.length > 2); eq([r.key, r.value, w.key, w.value], [l[0].key, l[0].persistency, l[l.length - 1].key, l[l.length - 1].persistency], 'as Retention has them'); }
  for (const [w, f] of [['med supp', 'Med Supp'], ['medicare advantage', 'Medicare Advantage'], ['part d', 'Part D (PDP)']]) { const s = pols.filter(x => x.family === f && x.advances > 0 && x.first_written > '2025-12-30'), T = J.value.book_value.by_type.find(x => x.type === f).residual_annual / pols.filter(x => x.family === f && x.status === 'Yes').length;
    ok(Math.abs(at(`how much does a ${w} policy pay`).value - s.reduce((a, x) => a + x.advances, 0) / s.length) < 0.006, `${w}, up front`); ok(Math.abs(at(`what does a ${w} renewal pay`).value - T) < 0.006, `${w}, a renewal year`); }
  eq(at('how much does med supp pay').kind, 'money', 'all of it, when not one of them is asked for');
  const moved = (y, c) => new Set(J.switches.items.filter(x => (!y || x.year === y) && (!c || x.from.carrier !== x.to.carrier)).map(x => x.client)).size; eq([at('who switched plans').value, at('how many clients changed plans last year').value, at('who changed carriers in 2025').value], [moved(), moved(2026), moved(2025, true)]);
  { const top = J.lists.people.slice().sort((a, b) => b.y - a.y)[0]; eq([at('how much would i lose if my top client left').value, at('how much would i lose if my top client left').client], [top.y, top.client]); }
  { const P = J.prospects.people, late = P.filter(x => x.open && x.next && x.next < J.prospects.today); eq(at('which prospects are overdue').value, late.length); eq(at('who is my newest prospect').value, P.map(x => x.added).sort().pop()); eq(at('when is my next review').value, J.reviews.clients.filter(x => x.status === 'booked' || x.status === 'callback').map(x => x.on).sort()[0]); }
  const logs = (v, a, b) => J.touch.clients.flatMap(c => c.history).filter(h => h.v === v && h.d >= a && h.d <= b).length; 
  { const last = J.touch.clients.flatMap(c => c.history).filter(h => h.v === 'text').map(h => h.d).sort().pop(), y = last.slice(0, 4), mo = new Date(last + 'T12:00:00Z').toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }); eq([at(`how many texts did i send in ${mo} ${y}`).value, at(`how many cards did i send in ${y}`).value], [logs('text', last.slice(0, 7) + '-01', last.slice(0, 7) + '-31'), logs('card', y + '-01-01', y + '-12-31')]); ok(logs('text', last.slice(0, 7) + '-01', last.slice(0, 7) + '-31') > 0); }   // the made-up log is set around today
  eq(at('how many sales did i make in december').value, at('how many policies did i write in december').value); eq(at('most a carrier may pay for medicare advantage').value, J.rates.cms.caps.year === 2027 ? J.rates.cms.caps.ma[0] : J.rates.cms.next.ma[0], '"may" is not the month here'); eq(at('what is the cms max').kind, 'cms'); eq(at('how much of my income comes from humana').value, at('how much of my income is from humana').value);
}

// ---- unpaid weeks, whom they reached, an hour's pay, time off, what to sell, what to write off, this check against the last ----
{
  const day = '2027-01-04', S = require('../samplebook.js'), Co = require('../costs.js'), J = S.sample(day), at = (q, D, t) => A.ask(q, D || J, { today: t || day }), copy = () => JSON.parse(JSON.stringify(J)), r2 = n => Math.round(n * 100) / 100, near = (a, b, w) => ok(Math.abs(a - b) < 0.011, `${w}: ${a} and ${b}`);
  const dates = [...new Set(J.series.map(x => x.date))].sort(), newest = dates[dates.length - 1], back = k => dates[dates.length - 1 - k], wk = d => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); }, days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5), net = d => J.series.filter(x => x.date === d).reduce((a, x) => a + x.net, 0);

  // a week is unpaid when no statement is dated in it: three taken out of the book are the three it names
  eq([at('which weeks was i not paid').value, at('which weeks did i not get a check').head], [0, 'None']);
  { const D = copy(), gone = [back(2), back(3), back(10)], lost = new Set(gone.map(wk)); D.series = D.series.filter(x => !lost.has(wk(x.date))); const r = at('which weeks was I not paid', D); eq([r.value, r.rows.length], [lost.size, lost.size], 'the weeks left out'); ok(r.rows[0].l.includes(String(+wk(back(2)).slice(8))), 'the newest first');
    const left = [...new Set(D.series.map(x => x.date))].sort(), gap = Math.max(...left.slice(1).map((d, i) => days(left[i], d))); eq(at('what is the longest i have gone without a check', D).value, gap, 'the longest gap'); ok(at('how many weeks was i not paid in 2025', D).value >= 0); }

  // the last one they called or wrote to, by the marks on Keep in touch and the prospects' last call
  { const H = J.touch.clients.flatMap(c => c.history.map(h => ({ ...h, c: c.client }))), newest1 = vs => H.filter(h => vs.includes(h.v)).map(h => h.d).sort().pop(), calls = [newest1(['call']), ...J.prospects.people.map(x => x.called || '')].sort().pop();
    eq(at('who did i text last').value, newest1(['text']), 'the newest text'); eq(at('who was the last person i texted').value, newest1(['text'])); eq(at('who did i last call').value, calls, 'a client or a prospect'); eq(at('who did i talk to last').value, [calls, newest1(['visit']) || ''].sort().pop());
    eq(A.ask('who did i last call', J, { today: '2039-01-04', notes: [{ d: '2039-01-03', c: H[0].c, talk: true, t: 'Called, talked' }] }).value, '2039-01-03', 'and Call mode'); const D = copy(); D.touch.clients.forEach(c => { c.history = []; }); eq(at('who did i text last', D).head, 'Nobody yet'); }

  // clients with more than one: bought in a time, and now
  { const pol = J.clients.list.flatMap(c => (c.detail || []).map(d => ({ ...d, c: c.client }))), many = y => { const g = {}; for (const x of pol) if (x.advances > 0 && x.first_written && x.first_written.startsWith(y)) g[x.c] = (g[x.c] || 0) + 1; return Object.values(g).filter(n => n > 1).length; }; eq(at('who bought more than one policy in 2026').value, many('2026')); eq(at('how many clients bought two or more policies').value, many(''));
    const r = at('what percent of my clients have two or more policies'), one = at('clients with only one policy').value, n = +/of (\d+)/.exec(r.line)[1], two = +/^(\d+)/.exec(r.line)[1]; eq([two + one, r.value], [n, Math.round(100 * two / n)], 'the rest have one'); eq(r.rows.reduce((a, x) => a + parseInt(x.v, 10), 0), n); eq(at('what percentage of my clients have only one policy').value, Math.round(100 * one / n)); }

  // an hour: the year's pay over its weeks
  { const y = J.series.filter(x => x.date.startsWith('2026')).reduce((a, x) => a + x.net, 0), w = 365 / 7, r = at('how much do i make per hour'); near(r.value, y / w / 40, '40 hours'); near(at('how much do i make per hour at 20 hours a week').value, y / w / 20, '20 hours'); eq(r.head, '$' + r.value.toFixed(2)); }
  // a month off: the residuals of the months to come, and nothing new
  { const cf = J.value.cashflow.filter(x => x.year * 100 + x.month >= 202701); near(at('can i afford to take a month off').value, cf[0].amount, 'one month'); near(at('can i afford a month off').value, cf[0].amount, 'said shorter'); near(at('can i take 3 months off').value, cf.slice(0, 3).reduce((a, x) => a + x.amount, 0), 'three'); near(at('what happens if i stop selling for a year').value, cf.slice(0, 12).reduce((a, x) => a + x.amount, 0), 'a year'); ok(at('can i take a week off').value < cf[0].amount / 4, 'a week'); eq(at('can i take alice off').kind, 'unsure'); }

  // the day they write most on, of eight applications or more
  { const l = J.apps.items.filter(x => x.status !== 'out'), g = {}; for (const x of l) { const k = new Date(x.written + 'T12:00:00Z').getUTCDay(); g[k] = (g[k] || 0) + 1; } const r = at('what day of the week do i sell the most'); if (l.length >= 8) { eq(r.value, Math.max(...Object.values(g))); eq(r.rows.reduce((a, x) => a + +x.v, 0), l.length); } const D = copy(); D.apps.items = D.apps.items.slice(0, 4); eq(at('best day of the week to sell', D).head, 'Not known yet'); }
  // what to sell: each kind's five years, as asked for it by name
  { const r = at('what product should i sell more of'), W = { 'Medicare Advantage': 'medicare advantage', 'Med Supp': 'med supp', 'Part D': 'part d', 'Dental and Vision': 'dental', Hospital: 'hospital', Life: 'life', Annuity: 'annuity' }, one = r.rows.map(x => at(`how much is a ${W[x.l]} policy worth`).value); eq(one, one.slice().sort((a, b) => b - a), 'the best first'); eq([r.value, r.head], [one[0], r.rows[0].l]); ok(r.rows.length >= 4); }
  // a carrier with nothing new for a year
  { const D = copy(), cut = newest.replace(/^\d{4}/, y => y - 1); for (const c of D.clients.list) c.detail = c.detail.filter(d => d.carrier !== 'Wellcare' || d.first_written < cut); const r = at('which carriers have i stopped selling', D), left = D.clients.list.some(c => c.detail.some(d => d.carrier === 'Wellcare' && d.advances > 0)); eq([at('which carriers have i stopped selling').value, r.value], [0, left ? 1 : 0]); if (left) eq(r.rows[0].l, 'Wellcare'); }

  // this check against the one before: the parts add up to the difference
  { const r = at('why is my check smaller this week'), d = r2(net(newest) - net(back(1))); eq(r.value, d); near(r.rows.slice(0, -2).reduce((a, x) => a + Number(x.v.replace(/[$,+]/g, '')), 0), d, 'the parts'); eq(at('why is my pay down').kind, 'why', 'a month is another question'); }

  // costs: what can be written off, the biggest, and whether leads paid off
  { eq([at('what can i deduct').value, at('how do i lower my taxes').kind, at('what was my biggest expense').head, at('are my leads worth it').head], [0, 'writeoffs', 'Nothing kept yet', 'Not known yet']); ok(at('what can i deduct').rows.some(x => x.v === '76.5\u00a2 a mile') && at('what can i deduct').rows.some(x => x.l === 'Business meals' && x.v === 'half'), 'the IRS rate of 2027, and half of a meal');
    let st = { items: { k1: { d: '2026-05-04', a: 400, g: 'leads', t: 'Facebook leads', l: 'online' }, k2: { d: '2026-06-04', a: 90, g: 'meals', t: 'Lunch' }, k3: { d: '2026-07-04', a: 120, g: 'crm', t: 'Dialer' } }, n: 4 }; const D = { ...J, costs: Co.buildCosts(st, [], { today: day }), expenses: { config: {} } };
    const w = at('what can i write off', D), b = at('what did i spend the most on', D); eq(w.value, 400 + 45 + 120, 'half of the lunch'); eq([b.value, b.head], [400, 'Leads']); eq(at('biggest expense in 2026', D).value, 400);
    const paid = J.prospects.people.filter(x => x.stage === 'won' && x.client).reduce((a, x) => a + (Number(x.made) || 0), 0); near(at('are my leads worth it', D).value, paid - 400, 'what came back less what was spent'); }

  // CE hours out of the license's note, and words an agent hears
  { const L = x => Object.assign(JSON.parse(JSON.stringify(J)), { ready: { dated: [x], courses: [{ id: 'r9', label: 'Medicare update', done: '2026-08-20', hours: 8, eth: 0, counts: ['r1'] }] } }), X = { id: 'r1', kind: 'license', name: 'Texas license', expires: '2027-06-30', days: 90, note: '', ce: { hours: 24, eth: 3, done: 8, eth_done: 0, left: 16, eth_left: 3, met: false } }, q = (x, t) => A.ask(t || 'how many ce hours do i need', L(x), { today: J.today });
    eq([q(X).value, q(X).head, q(X).line, q(X).rows.length], [16, '16 hours to go', 'Texas license: 8 of 24 by Jun 30, 2027, 3 of the rest in ethics', 1]); eq(q({ ...X, ce: { ...X.ce, done: 26, left: 0, eth_left: 0, met: true } }).head, 'All done'); const N = { ...X, ce: null, note: '24 CE hours, 3 of them ethics' }; eq([q(N).head, q(N, 'when are my ce credits due').value], ['24 hours', '2027-06-30'], 'out of the note'); eq(q({ ...N, note: '' }).head, 'Not noted yet'); }
  eq(at('what is my npn').head, 'Not kept here');
  for (const [q, h] of [['what is an annuity', 'Annuity'], ['what is irmaa', 'IRMAA'], ['what is an npn', 'NPN'], ['what is final expense', 'Final expense'], ['what is an fmo', 'FMO'], ['what is extra help', 'Extra Help'], ['what is a dsnp', 'D-SNP'], ['what is the donut hole', 'Donut hole'], ['what is a hospital indemnity plan', 'Hospital indemnity']]) { const r = at(q); eq([r.kind, r.head], ['word', h], q); }
  eq(at('how many annuities do i have').value, at('how many annuity policies do i have').value); eq(at('what carriers am i appointed with').kind, 'carriers'); eq(at('which client charged back').kind, 'cbcount'); eq(at('how much do i need to sell each week').kind, 'goal');

  // "compared to ..." : the one named is the older one
  const mo = m => r2(J.series.filter(x => x.date.startsWith(m)).reduce((a, x) => a + x.net, 0));
  for (const [q, a, b] of [['how did i do compared to last january', '2026-12', '2026-01'], ['am i up from september', '2026-12', '2026-09'], ['am i up compared to january', '2026-12', '2026-01'], ['compare december to january', '2026-12', '2026-01'], ['how did i do compared to last month', '2026-12', '2026-11'], ['how does december compare to last december', '2026-12', '2025-12']]) { const r = at(q); eq([r.kind, r.a, r.b], ['versus', mo(a), mo(b)], q); }
  { const D = copy(); D.series = D.series.filter(x => x.date < '2026-12-20'); const r = at('how did i do compared to last month', D, '2026-12-19'), n = D.series.filter(x => x.date.startsWith('2026-12')), m = [...new Set(D.series.filter(x => x.date.startsWith('2026-11')).map(x => x.date))].slice(0, new Set(n.map(x => x.date)).size); eq([r.a, r.b], [r2(n.reduce((a, x) => a + x.net, 0)), r2(D.series.filter(x => m.includes(x.date)).reduce((a, x) => a + x.net, 0))], 'a month under way: as many statements of the one before'); }
  { const r = at('compare this year to last year'); eq(r.a, r2(J.series.filter(x => x.date.startsWith('2026')).reduce((a, x) => a + x.net, 0)), 'the year that is over'); ok(/No statement is in for 2027 yet/.test(r.note)); }
}

// ---- a year further on, how many clients on a day, what one more brings, how long a sale takes, why prospects say no ----
{
  const S = require('../samplebook.js'), J = S.sample('2027-01-04'), day = '2027-01-04', L = Array.from({ length: 15 }, (_, i) => ({ year: 2027 + i, net: 150000 + i * 10000, residual: 50000 + i * 9000 })), ahead = k => (k ? L.slice(0, k) : L[0]), at = (q, o) => A.ask(q, J, { today: day, ahead, ...o }), pol = J.clients.list.flatMap(c => c.detail.map(d => ({ ...d, c: c.client })));
  for (const [q, v] of [['what will i make in 2030', 180000], ['how much will i make in 5 years', 200000], ['how much will i make in three years', 180000], ['what will my residuals be in 2030', 77000], ['how much will my income be in 2029', 170000]]) { const r = at(q); eq([r.kind, r.value, r.view], ['farahead', v, 'projections'], q); } eq(at('what will i make in 2030', { ahead: null }).kind, 'unsure', 'only Projections knows'); eq(at('what will i make in 2027').kind, 'yearahead');
  const first = {}; for (const p of pol) if (p.first_written && (!first[p.c] || p.first_written < first[p.c])) first[p.c] = p.first_written; const days = Object.values(first).sort();
  eq(at('when did i hit 100 clients').value, days[99]); eq(at('when did i get my 1st client').value, days[0]); eq(at('when did i get my 50th client').value, days[49]); eq(at('when did i reach 5000 clients').head, 'Not yet'); ok(at('when will i have 200 clients').value > day); eq(at('how many clients did i have last year').value, at('how many clients do i have').value, 'the end of the last year is now');
  const won = J.prospects.people.filter(x => x.stage === 'won' && x.days_to_close != null).map(x => x.days_to_close), took = at('how long does it take to close a sale').value; ok(Math.abs(took - won.reduce((a, x) => a + x, 0) / won.length) < 0.051, 'the average'); eq(took, J.prospects.totals.avg_days, 'as the tile on Prospects');
  { const lost = J.prospects.people.filter(x => x.stage === 'lost'), g = {}; for (const x of lost) g[x.reason_label] = (g[x.reason_label] || 0) + 1; const r = at('why do i lose prospects'); eq([r.value, r.rows.reduce((a, x) => a + +x.v, 0)], [Math.max(...Object.values(g)), lost.length]); }
  { const r = at('how much will a new client make me'), sold = pol.filter(x => x.advances > 0 && x.first_written > '2024-12-30'), up = sold.reduce((a, x) => a + x.advances, 0) / new Set(sold.map(x => x.c)).size, yr = J.projections.residual_annual / at('how many clients do i have').value, k = J.value.base_retention; ok(Math.abs(r.value - (up + yr * (k + k * k + k ** 3 + k ** 4))) < 0.02, `five years of a client: ${r.value}`); }
  eq(at('what is my churn').value, at('what is my lapse rate').value); eq(at('can i take friday off').value, at('what do i have to do friday').value); eq(at('anything important today').kind, 'todo'); eq(at('who has not had a review this year').value, at('who needs a review').value);
}

// what is still to come (round 82): each answer is the page's own figure
for (const day of ['2027-01-04', '2026-08-18']) {
  const J = require('../samplebook.js').sample(day), at = q => A.ask(q, J, { today: day }), W = J.cbwatch.totals, cf = J.value.cashflow.filter(x => `${x.year}-${String(x.month).padStart(2, '0')}-28` >= day), near = (a, b, w) => ok(Math.abs(a - b) < 0.011, `${w}: ${a} and ${b}`), mon = x => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][x.month - 1];
  for (const q of ['how much will i get charged back', 'predicted chargebacks', 'what chargebacks should i expect', 'how much do i expect to lose to chargebacks', 'will i get charged back']) { const r = at(q); eq([r.kind, r.value, r.view], ['cbahead', W.expected, 'watch'], q); }
  eq(at('how much could still be charged back').value, W.at_risk); ok(at('how much did i lose to chargebacks last year').kind === 'money');
  { const r = at('which carrier will charge me back the most'), top = J.cbwatch.by_carrier.slice().sort((a, b) => b.expected - a.expected)[0]; eq([r.value, r.head], [top.expected, top.carrier]); }
  for (const x of cf.slice(2, 11)) { const r = at(`what will my residual be in ${mon(x).toLowerCase()}`); near(r.value, x.amount, `${mon(x)} ${x.year}`); ok(r.line.includes(`${mon(x)} ${x.year}`), r.line); }
  { const nx = cf.find(x => `${x.year}-${String(x.month).padStart(2, '0')}` > day.slice(0, 7)); ok(at('what will my residuals be next month').line.includes(`${mon(nx)} ${nx.year}`)); } eq(at(`what will my residuals be in ${mon(cf[0]).toLowerCase()} ${cf[0].year + 2}`).head, 'Further than a year');
  { const ty = +day.slice(0, 4), got = J.series.filter(x => x.date.startsWith(String(ty))).reduce((a, x) => a + x.net, 0), rest = J.value.cashflow.filter(x => x.year === ty).reduce((a, x) => a + x.amount, 0), r = at('if i stop selling today what do i make this year'); ok(Math.abs(r.value - got - rest) < 0.02, `${r.value} is ${got} and ${rest}`); }
  { const r = at('how long would my residuals last if i quit'), F = J.plan.fams.filter(f => f.book_monthly > 0), v = y => F.reduce((a, f) => a + f.book_monthly * Math.pow(Math.min(0.99, f.keep), y), 0); ok(r.value === 40 || v(r.value) <= v(0) / 2 && v(r.value - 1) > v(0) / 2, `half after ${r.value} years`); eq(at('how fast will my residuals shrink').value, r.value); }
  eq(at('what percent of my clients stay more than a year').value, J.forecast.persistency.m13); eq(at('how many of my clients last a year').value, J.forecast.persistency.m13);
  { const r = at('how many policies does my average client have'), g = J.clients.list.filter(c => c.active > 0); near(r.value, Math.round(g.reduce((a, c) => a + c.active, 0) / g.length * 100) / 100); eq(at('policies per client').value, r.value); }
  ok(Math.abs(at('how many clients do i lose a month').value * 12 - at('how many clients did i lose in the last 12 months').value) <= 0.6, 'a month, of the last twelve');
  { const r = at('which product pays the most per policy'), d = J.clients.list.flatMap(c => c.detail || []).filter(x => x.family === r.head && x.advances > 0 && x.first_written > '2000'); ok(r.kind === 'lineworth' && d.length > 2, r.head); eq(at('average commission by product').rows.length, r.rows.length); ok(at('what is my book worth compared to last year').kind !== 'lineworth'); }
  for (const [q, same] of [['how many months until i hit 200k', 'when will i make 200k'], ['who has part d but nothing else', 'who only has part d'], ["what's different from last week", 'what changed since last week'], ['did i have a good year', 'how am i doing compared to last year'], ['was last year better than the year before', 'how am i doing compared to last year'], ['what is my most valuable client', 'who is my best client']]) eq([at(q).kind, at(q).value, at(q).head], [at(same).kind, at(same).value, at(same).head], q);
  eq(at('how many clients turn 80 this year').kind, 'ages');
}

// the book some time from now (round 84): Book Value's own figures
{
  const day = '2027-01-04', J = require('../samplebook.js').sample(day), IP = require('../plan.js'), L = Array.from({ length: 15 }, (_, i) => ({ year: 2027 + i, net: 150000 + i * 10000, residual: 50000 + i * 9000 })), at = (q, o) => A.ask(q, J, { today: day, plan: IP, ahead: k => (k ? L.slice(0, k) : L[0]), ...o }), mult = J.value.book_value.mid / Math.round(J.value.residual_annual), R = IP.runRates(J.plan, 120), row = ym => R.rows.find(x => x.ym === ym), near = (a, b, w) => ok(Math.abs(a - b) < 1.01, `${w}: ${a} and ${b}`);
  for (const [q, ym, k] of [['what will my book be worth in 2030', '2030-12', 'pace'], ['how much will my book be worth in december 2028', '2028-12', 'pace'], ['what will my book be worth in 2029 if i stop selling', '2029-12', 'none'], ['what will my book be worth by march 2028 without another sale', '2028-03', 'none']]) { const r = at(q); eq(r.kind, 'bookahead', q); near(r.value, row(ym)[k] * mult, q); eq(r.view, 'value'); }
  near(at('what will my book be worth in 2 years').value, R.rows[23].pace * mult, 'two years on'); near(at('what will my residuals be in 2 years if i stop selling').value, R.rows[23].none / 12, 'a month, two years on'); eq(at('what will my book be worth in 2060').head, 'Too far to say');
  { const r = at('when will my book be worth 250k'), i = R.rows.findIndex(x => x.ym === r.value); ok(i > 0 && R.rows[i].pace * mult >= 250000 && R.rows[i - 1].pace * mult < 250000, `the first month it is: ${r.value}`); for (const q of ['how long until my book is worth 250000', 'when will i have a 250k book', 'when will my agency be worth $250,000']) eq(at(q).value, r.value, q); }
  eq(at('when will my book be worth 50k').head, 'Already there'); eq(at('when will i have a million dollar book').kind, 'whenworth'); eq(at('when will my book be worth 90 million').head, 'Not within ten years');
  { const r = at('how many policies a month for a book worth 400k by december 2028'), G = IP.reach(J.plan, 400000 / mult, R.rows.findIndex(x => x.ym === '2028-12') + 1); near(r.value, G.need, 'what it takes'); ok(r.line.includes('December 2028')); eq(at('how many sales a month would it take to have a 400k book by december 2028').value, r.value); eq(at('how many policies do i need to write to have a book worth 400k').value, IP.reach(J.plan, 400000 / mult, 24).need, 'two years, when no date is given'); }
  { const r = at('what would my residual be if i wrote 5 policies a month'), Y = IP.runRates(J.plan, 12), e = Y.rows[11]; near(r.value, (e.none + 5 * (e.pace - e.none) / Y.n) / 12, 'five a month'); }
  eq(at('how much will my medicare advantage renewals be next year').value, J.value.ma_renewal.next_year_income); eq(at('what will my residuals be next year').value, at('what will my residuals be in 2028').value, 'as Projections has the year'); eq(at('what will my residuals be in 2030').value, 77000);
  eq(at('what is my book worth').kind, 'worth'); eq(at('what will my book be worth in 2030', { plan: null }).kind, 'unsure', 'without the planner it does not guess');
}

// what an agent asks in plain words (round 85): the time of year, where the money goes, whom to write with
{
  const day = '2027-01-04', J = require('../samplebook.js').sample(day), owed = () => [{ kind: 'owed', worth: 1000 }, { kind: 'owed', worth: 619.6 }], at = (q, o) => A.ask(q, J, { today: day, owed, ...o }), MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const T = MON.map((_, i) => { const l = J.series.filter(x => +x.date.slice(5, 7) === i + 1); return l.reduce((a, x) => a + (x.enrollments || 0), 0) / new Set(l.map(x => x.date.slice(0, 4))).size; });
  for (const q of ['when is my busiest time of year', 'what time of year do i sell the most', 'busiest season']) { const r = at(q); eq([r.kind, r.value, r.head], ['busytime', T.indexOf(Math.max(...T)) + 1, MON[T.indexOf(Math.max(...T))]], q); }
  eq(at('slowest time of year').value, T.indexOf(Math.min(...T)) + 1); eq(at('which months are usually slow').value, at('which month is usually the slowest').value); eq(at('busiest month').kind, 'top', 'one month that was');
  { const r = at('where am i losing money'), back = -J.series.filter(x => x.date.startsWith('2026')).reduce((a, x) => a + x.chargebacks, 0), all = [back, J.cbwatch.totals.expected, J.lapses.totals.residual_year, 1619.6].filter(x => x >= 1); ok(Math.abs(r.value - Math.max(...all)) < 0.01, `${r.value} of ${all}`); eq(r.rows.length, all.length - 1); eq(at('how much money did i lose').value, r.value); eq(at('where am i losing money', { owed: null }).rows.length, all.length - 2, 'what the page alone knows is left out without it'); }
  { const r = at('which carrier should i write more of'), L = J.scorecard.carriers.filter(x => x.score != null && x.policies >= 5), top = Math.max(...L.map(x => x.score)); eq(L.find(x => x.carrier === r.head).score, top); ok(r.view === 'scorecard'); }
  for (const [q, same] of [['who sends me the most referrals', 'who referred the most clients'], ['when is my license up for renewal', 'when does my license expire'], ['what am i doing wrong', 'how can i make more money'], ['did i forget anything', 'what should i do today'], ['what can clients do during oep', 'what is oep']]) eq([at(q).kind, at(q).head], [at(same).kind, at(same).head], q);
}

// who may change plans: everybody in the fall (Oct 15 to Dec 7), those in Medicare Advantage until March 31, otherwise only with a special reason
{
  const J = require('../samplebook.js').sample('2027-01-04'), at = (q, d) => A.ask(q, J, { today: d });
  for (const [d, v] of [['2027-01-01', 'ma'], ['2027-03-31', 'ma'], ['2027-04-01', 'sep'], ['2027-10-14', 'sep'], ['2027-10-15', 'all'], ['2027-12-07', 'all'], ['2027-12-08', 'sep']]) eq([d, at('can my clients switch plans now', d).value], [d, v]);
  ok(at('can my clients switch plans now', '2027-01-04').line.includes(`${at('who can change plans', '2027-01-04').value} clients`), 'one count'); ok(at('who can change plans', '2027-01-04').value > 20); eq(at('who can switch plans right now', '2027-01-04').kind, 'planchange'); ok(/may not market/.test(at('can clients change plans in february', '2027-06-01').line));
  eq(at('can my clients change their medicare advantage plan in november', '2027-01-04').value, 'all'); eq(at('can someone change plans in july', '2027-01-04').value, 'sep'); eq(at('can my clients switch plans', '2027-01-04').view, 'periods');
  for (const q of ['can i switch to dark mode', 'can my client alice tester switch plans']) ok((at(q, '2027-01-04') || {}).kind !== 'canswitch', q);
}

// what is late, due today, who died, a share of the clients gone: counted here by hand
{
  const day = '2027-01-04', J = require('../samplebook.js').sample(day), at = (q, d) => A.ask(q, d || J, { today: day });
  const late = J.agenda.items.filter(x => x.task && x.date && x.date < day).length, open = J.followups.items.filter(x => x.status === 'open' && x.client && x.due);
  for (const q of ['what to dos are overdue', 'overdue tasks', 'what is overdue', 'what am i behind on']) eq([at(q).kind, at(q).value], ['todolate', late], q);
  eq(at('follow ups due today').value, open.filter(x => x.due <= day).length); eq(at('calls to make today').value, open.filter(x => x.due <= day).length); eq(at('follow ups tomorrow').value, open.filter(x => x.due <= '2027-01-05').length);
  eq(at('who did i promise to call back').value, at('what are my follow ups').value); ok(at('what are my follow ups').value >= at('follow ups due today').value);
  eq(at('who passed away').value, 0); const K = JSON.parse(JSON.stringify(J)), x = K.lapses.lapses.find(l => l.status === 'gone'); x.last.r = 'died'; { const r = at('which clients have died', K); eq([r.value, r.rows[0].client], [1, x.client]); eq(at(`who died last year`, K).value, x.ended.startsWith('2026') ? 1 : 0); }
  { const n = Math.round(J.lists.people.filter(p => p.on && p.y > 0).length / 10); eq(at('what if i lose 10 percent of my clients').value, at(`what if i lose ${n} clients`).value); eq(at('what if 10% of my clients leave').value, at(`what if i lose ${n} clients`).value); }
  for (const [q, same] of [['list all my clients in alphabetical order', 'how many clients do i have'], ['how many people did i help this year', 'how many clients did i add this year'], ['when will i get paid by aetna', 'when does aetna pay'], ['what can i cross sell', 'who should i cross sell']]) eq([at(q).kind, at(q).value], [at(same).kind, at(same).value], q);
}

// what Medicare lets an agent do (round 87): the answer, its date, and that a question about the book stays one
{
  const J = require('../samplebook.js').sample('2027-01-04'), at = (q, d) => A.ask(q, J, { today: d || '2027-01-04' });
  for (const [q, h] of [['can i call my clients during oep', /not about switching/], ['what can i do during oep', /not about switching/], ['can i give gifts to clients', /^\$21 each, \$105 a year$/], ['how much can i spend on a gift for a client', /^\$21/], ['can i write off gifts to clients', /^\$25 a person/],
    ['can i buy lunch for a client', /^No meals/], ['do i have to record my calls', /^Yes/], ['how long do i have to keep call recordings', /^6 years, 10/], ['how long do i have to keep scope of appointments', /^10 years$/], ['how long is a scope of appointment good for', /^12 months$/],
    ['do i need a scope of appointment for med supp', /^No/], ['do i need a scope for part d', /^Yes/], ['do i need a scope for medigap and part d', /^Yes/], ['can i cold call', /^No/], ['can i knock on doors', /^No/], ['can i text my clients about aep', /^Yes/], ['can i email people who did not ask', /^Yes/], ['can i hold an educational event', /^Teach/], ['what is the tpmo disclaimer', /before the benefits/],
    ['who can i not call', /registry/], ['what is the do not call list', /registry/], ['what time can i call people', /^8 AM to 9 PM/], ['can i call on sunday', /^8 AM/], ['how late can i call', /^8 AM/], ['can i call people at night', /^8 AM/], ['can i text a lead', /in writing/], ['do i need consent to text', /in writing/], ['can i use ai to call people', /in writing/], ['can i leave a voicemail', /your own voice/], ['what is tcpa', /^\$500 to \$1,500/], ['can i buy leads', /proof/], ['can i pay for referrals', /not a fee/], ['can i sell in another state', /where they live/], ['do i need a license in every state', /where they live/], ['can i post on facebook', /^Yes/], ['what can i say on social media', /^Yes/], ['how much is insulin', /\$35/], ['can i offer a drawing', /^Yes/], ['can i do a raffle', /^Yes/], ['can i give out food', /^No meals/], ['can i buy lunch for a client', /^No meals/], ['can i serve donuts', /^No meals/]]) { const r = at(q); eq(r.kind, 'rule', q); ok(h.test(r.head), `${q}: ${r.head}`); ok(r.asks && /not legal advice/.test(r.note), q); }
  // next year's plans: from October 1 of the year before
  eq(at('when can i market 2028 plans').value, '2027-10-01'); eq(at('when can i start talking about 2028 plans', '2027-10-01').head, 'Now'); ok(at('when can i start talking about 2028 plans', '2027-09-30').head !== 'Now'); eq(at('can i talk about 2027 plans now').head, 'Now'); eq(at('when can i sell next year s plans').value, '2027-10-01');
  // the most a carrier may pay: cmsmax.js's own figures
  { const c = J.rates.cms; eq(at('what is the fmv for ma 2027').value, c.next.ma[0]); eq(at('what is the cms maximum commission for part d').value, c.next.pdp[0]); eq(at('what is the most i can be paid for medicare advantage in 2026').value, c.caps.ma[0]); ok(at('what is the fmv for ma 2027').rows[0].v === `$${c.next.ma[1]}`); }
  for (const [q, h] of [['what does as earned mean', 'As earned'], ['what is an aor', 'Agent of record'], ['what is creditable coverage', 'Creditable coverage'], ['what is rapid disenrollment', 'Rapid disenrollment'], ['what is the giveback', 'Giveback'], ['what is a 5 star plan', '5-star plan'], ['what does fyc mean', 'FYC']]) eq([at(q).kind, at(q).head], ['word', h], q);
  // the rules on calls and texts are not Medicare's, and the note says so; a voicemail you speak yourself needs no written yes
  ok(!/Medicare/.test(at('what time can i call people').note) && /Medicare/.test(at('can i give out food').note)); ok(/^A message you speak yourself/.test(at('can i leave a voicemail').line) && /^A voice made by a computer/.test(at('can i use a robot to call').line)); ok(/Florida at 8 PM/.test(at('can i call at 8pm').line));
  // the month before against this one: who stopped, and what moved the sum; every line adds up to the difference
  { const X = S.changes.months[S.changes.months.length - 1], R = X.residual, at = q => A.ask(q, S, { today: S.touch.today }), P = X.parts.find(p => p.key === 'residual'), gone = R.stopped.filter(x => x.status === 'missing'), dollars = v => Number(v.replace(/[^\d.-]/g, '')), total = l => l.reduce((s, x) => s + x, 0);
    if (!X.partial) { for (const q of ['who is missing from my last statement', 'who was paid last month but not this month', 'which residuals stopped this month', 'which clients stopped paying', 'what policies dropped off']) { const r = at(q); eq([r.kind, r.value], ['stoppedpay', R.missing_count], q); eq(r.rows.length, Math.min(8, new Set(gone.map(x => x.client)).size)); ok(r.rows.every(x => gone.some(g => g.client === x.client)), q); eq(/late, not gone/.test(r.note), R.late_carriers.length > 0); }
      for (const q of ['why did my residuals go down', 'why are my residuals lower', 'why did my residuals drop this month', 'why are my residuals so low']) { const r = at(q); eq([r.kind, r.value], ['whyresid', P.delta], q); ok(Math.abs(total(r.rows.map(x => dollars(x.v))) - P.delta) < 1, `${q}: the lines add up`); } }
    // one client's next residual: the earliest of their carriers' own days
    const c = S.clients.list.find(x => x.client === 'TESTER, ALICE'), on = new Set(c.detail.filter(d => d.status === 'Yes' && d.residual > 0).map(d => d.carrier)), due = S.paycal.carriers.filter(x => on.has(x.carrier) && x.next).map(x => x.next.from).sort();
    for (const q of ['when will i be paid for alice tester', 'when do i get paid for alice tester next', 'when is alice tester next residual', 'when does alice tester pay me next']) { const r = at(q); eq([r.kind, r.value, r.client, r.rows.length], ['nextpaid', due[0] || null, 'TESTER, ALICE', due.length], q); }
    for (const q of ['which carrier is slowest to pay', 'who always pays late', 'who keeps paying late', 'which carrier is the worst at paying on time']) { const r = at(q), t = S.scorecard.carriers.map(x => x.marks.time.score).filter(x => x != null); eq(r.kind, 'slowpay', q); eq(r.value === null, Math.min(...t) === 100); if (r.value) eq(S.scorecard.carriers.find(x => x.carrier === r.value).marks.time.score, Math.min(...t)); }
    eq(at('which carriers are late').kind, 'late'); ok((at('when does humana pay next') || {}).kind === 'when', 'a carrier, not a client'); }
  // what Medicare wants to change for 2028, what it changed for 2027, and the year whose numbers are not out yet
  { const at = (q, d) => A.ask(q, S, { today: d || '2027-01-02' }), E = S.rates.cms.ending, row = (r, l) => (r.rows.find(x => x.l === l) || {}).v;
    for (const q of ['what is changing in 2028', 'will commissions change in 2028', 'is the commission cap going away', 'what is the cms cap for 2028', 'is medicare removing the commission cap', 'can i still comment on the 2028 rule', 'will my commission change in 2028', 'are medicare commissions changing', 'is cms getting rid of the cap on commissions']) {
      const r = at(q); eq([r.kind, r.head, row(r, 'Have your say until')], ['rule', 'The cap may go away', 'Jan 19, 5 PM Eastern'], q); ok(/Nothing is decided/.test(r.line) && /A proposal/.test(r.note), 'said as a proposal'); ok(r.rows.length <= 6, 'Search shows six lines at most'); eq(row(r, 'Your renewals under the cap'), E ? `$${Math.round(E.annual).toLocaleString('en-US')} a year, ${E.members} members` : undefined, 'the same as on Rates'); }
    eq(row(at('is the commission cap going away', '2027-01-19'), 'Have your say until'), 'Jan 19, 5 PM Eastern', 'the last day'); eq(row(at('is the commission cap going away', '2027-01-20'), 'Have your say until'), undefined, 'the day after'); ok(!/regulations\.gov/.test(at('is the commission cap going away', '2027-01-20').note));
    eq(at('is the commission cap going away', '2027-07-01').head, 'Look up the final rule'); ok(!/proposal/i.test((at('is the commission cap going away', '2028-01-01') || {}).note || ''), 'over');
    for (const q of ['what changes for medicare agents this year', 'what are the new medicare rules for 2027', 'what are the new cms rules', 'any new rules for agents this year']) eq(at(q).head, 'Easier than it was', q);
    ok((at('what are the new cms rules', '2028-02-01') || {}).head !== 'Easier than it was', 'not as new a year later'); eq(at('how many new clients this year').kind === 'rule', false); eq(at('when can i market 2028 plans').value, '2027-10-01');
    { const M = S.mednum, r = at(`what is the part b premium for ${M.year + 1}`), b = M.rows.find(x => x.k === 'b_prem'); eq([r.kind, r.value, r.head], ['mednum', null, `Not out yet for ${M.year + 1}`]); ok(r.line.endsWith(`November ${M.year}`) && r.rows[0].v.includes(b.v.toFixed(2)), 'with the one in force'); eq((at(`what is the part b premium for ${M.year + 2}`) || {}).kind === 'mednum', false); } }
  // what clients ask about Medicare itself: each kind of care by several words, the year's dollars from mednum.js, never in place of the book
  { const t0 = '2027-01-02', at = (q, d, D) => A.ask(q, D || S, { today: d || t0 }) || {}, M = S.mednum, $ = k => { const v = M.rows.find(x => x.k === k).v; return `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0 })}`; }, all = r => [r.head, r.line, ...(r.rows || []).map(x => `${x.l} ${x.v}`), r.note].join(' ');
    const ASKED = { dental: ['does medicare cover dental', 'will medicare pay for dentures', 'does original medicare cover a root canal'], glasses: ['does medicare cover glasses', 'are eye exams covered by medicare'], cataract: ['does medicare cover cataract surgery'], hearing: ['does medicare cover hearing aids', 'does medicare pay for a hearing test'], rehab: ['does medicare cover rehab', 'how long does medicare pay for skilled nursing'],
      longterm: ['does medicare pay for a nursing home', 'does medicare cover assisted living', 'is long term care covered by medicare'], homehealth: ['does medicare cover home health care', 'will medicare pay for a nurse at home'], hospice: ['does medicare cover hospice'], ambulance: ['does medicare cover an ambulance', 'how much does an ambulance cost with medicare'], rides: ['does medicare pay for rides to the doctor'],
      abroad: ['does medicare work in mexico', 'does medicare cover me outside the us', 'is a cruise covered by medicare'], acupuncture: ['does medicare cover acupuncture'], chiro: ['does medicare cover a chiropractor', 'does medicare pay for massages'], gym: ['does medicare pay for silver sneakers', 'does medicare cover the gym'], vaccines: ['is the shingles shot free', 'does medicare cover flu shots'],
      physical: ['does medicare cover a physical', 'is an annual exam covered by medicare'], colonoscopy: ['does medicare cover a colonoscopy'], mammogram: ['is a mammogram free with medicare'], psa: ['does medicare cover a psa test'], diabetes: ['does medicare cover test strips', 'does medicare pay for dexcom'], equipment: ['does medicare cover a wheelchair', 'does medicare pay for cpap'],
      glp1: ['does medicare cover wegovy', 'does medicare cover ozempic for weight loss', 'does medicare pay for weight loss drugs'], therapy: ['does medicare cover physical therapy'], mental: ['does medicare cover therapy', 'does medicare pay for a psychiatrist'], diapers: ['does medicare cover diapers'], cosmetic: ['does medicare cover plastic surgery'], feet: ['does medicare pay for a podiatrist'], er: ['does medicare cover the emergency room'], hospital: ['how much does a hospital stay cost with medicare'],
      not: ['what does medicare not cover', 'what is not covered by medicare', 'what doesn\'t medicare cover'], hmoppo: ['what is the difference between hmo and ppo', 'hmo vs ppo'], gn: ['plan g vs plan n', 'what is the difference between plan g and plan n'], fg: ['what is the difference between plan f and plan g'], advorig: ['is medigap better than medicare advantage', 'what is the difference between original medicare and medicare advantage', 'should my client switch from advantage to medigap'],
      prior: ['what is prior authorization'], doctor: ['can my client keep their doctor', 'can they keep their doctors'], msp: ['what is a qmb', 'what is slmb', 'what is a medicare savings program'], extrahelp: ['who qualifies for extra help', 'what is the income limit for extra help'], late_d: ['what is the penalty for late part d', 'what if they signed up late for part d'], late_b: ['how much is the part b penalty', 'what happens if someone misses part b'], first: ['who pays first medicare or my employer insurance'], hsa: ['can i put money in an hsa on medicare'] };
    for (const [k, l] of Object.entries(ASKED)) for (const q of l) { const r = at(q); eq([r.kind, r.value], ['medicare', k], q); ok(r.head.length <= 36 && /own pages, as of January 2027/.test(r.note) && !/undefined|NaN|\$\{|—/.test(all(r)), `${q}: ${r.head}`); eq(at(q, t0, {}).value, k, `${q}: also before there is a book`); ok(!/undefined/.test(all(at(q, t0, {}))), q); }
    // this year's dollars
    ok(all(at('does medicare cover rehab')).includes($('a_snf')) && at('does medicare pay for a nursing home').line.includes($('a_snf')), 'a day of skilled nursing'); ok(at('how much does a hospital stay cost with medicare').head.includes($('a_ded')) && at('how much does a hospital stay cost with medicare').line.includes($('a_61'))); ok(at('plan g vs plan n').line.includes($('b_ded')) && at('what is a qmb').line.includes($('b_prem')));
    { const b = M.rows.find(x => x.k === 'b_prem').v, r = at('how much is the part b penalty'); eq(r.rows.map(x => x.v), [1, 2, 5].map(y => `$${(Math.round(b * y * 0.1 * 10) / 10).toFixed(2)} more a month`), 'ten percent a year'); const d = at('what is the penalty for late part d'); eq(d.rows.slice(0, 2).map(x => x.v), [12, 36].map(m => `$${(Math.round(41.33 * m / 100 * 10) / 10).toFixed(2)} a month`), 'one percent a month, to the nearest dime'); }
    for (const f of ['index.html', 'app.js'].map(f => require('path').join(__dirname, '..', f)).filter(f => require('fs').existsSync(f))) { const m = /const EP_COST=\{(\d{4}):\{[^}]*?pd:([\d.]+)/.exec(require('fs').readFileSync(f, 'utf8')); if (m) eq([+m[1], +m[2]], [2027, 41.33], 'the base of the Part D penalty, as on Can they change plans?'); }
    // the help with weight loss drugs ends with 2027, and the answer with it
    ok(/\$50/.test(at('does medicare cover wegovy', '2027-12-31').head) && at('does medicare cover wegovy', '2028-01-01').head === 'Look it up first');
    // the agent's own book comes first
    for (const [q, k] of [['who has dental coverage', 'clients'], ['which clients have medicare advantage and dental', 'clients'], ['how much did dental pay me', 'money'], ['medicare advantage vs med supp', 'top'], ['what is extra help', 'word'], ['how do i appeal a denied claim', 'happened'], ['what is the part b premium', 'mednum'], ['how many clients have medicare advantage', 'clients']]) ok(at(q).kind !== 'medicare' && (k === 'clients' ? /clients|count|who/.test(at(q).kind) || at(q).kind === k : at(q).kind === k), `${q}: ${at(q).kind}`);
    ok(at('which part d clients missed a payment').kind !== 'medicare'); }
  // the rules of life insurance, annuities and Medigap policies as contracts; what sounds alike and is about the book stays there
  // one product's own retention, a carrier gone, and when the money comes: said in everyday words
  { const at = q => A.ask(q, S, { today: S.touch.today }) || {}, same = (a, b) => eq([at(a).kind, at(a).value, at(a).head], [at(b).kind, at(b).value, at(b).head], a), fams = S.products.by_family.filter(x => x.persistency != null && x.active + x.lapsed > 0), F = k => fams.find(x => x.key === k);
    for (const [q, k] of [['what is my med supp retention', 'Med Supp'], ['med supp persistency', 'Med Supp'], ['how long do clients keep a med supp', 'Med Supp'], ['how is my medicare advantage retention', 'Medicare Advantage'], ['how long do clients keep their part d plan', 'Part D (PDP)']]) { const r = at(q), x = F(k); ok(x, k); eq([r.kind, r.value, r.rows[0].v, r.rows[1].v], ['keepsone', x.persistency, String(x.active), String(x.lapsed)], q); }
    ok(at('what is my humana med supp retention').kind !== 'keepsone'); eq(at('what is my retention').kind, 'retain'); eq(at('what is my aetna retention').kind, 'retain');
    for (const q of ['what if humana stops paying me', 'how much do i depend on humana', 'how much would i lose if humana left my state', 'what if humana leaves']) { eq(at(q).kind, 'whatif', q); same(q, 'what if i lost humana'); }
    for (const q of ['what is my 13 month persistency', '13 month persistency', 'my 13 month retention rate', 'what is my persistency after 13 months']) { eq(at(q).kind, 'm13', q); same(q, 'how many clients stay 13 months'); }
    for (const q of ['how long until i get paid on a new policy', 'when will i get paid for a new policy', 'how long does it take to get paid']) same(q, 'how long do carriers take to pay'); for (const q of ['when will i get paid', 'how long till i get paid']) same(q, 'when do i get paid next');
    for (const q of ['which plans last the longest', 'which plan do clients keep the longest', 'which type of plan stays the longest']) same(q, 'which line of business has the best retention'); for (const q of ['which products lapse the most', 'which plans lapse the fastest']) same(q, 'which product has the worst retention');
    for (const q of ['how much does a plan g pay me', 'what do i get for a med supp plan g']) { eq(at(q).kind, 'onepays', q); same(q, 'how much does a med supp pay'); }
    for (const q of ['what happens if a client stops paying', 'what happens when a client misses a payment']) eq([at(q).kind, at(q).value], ['contract', 'grace'], q); eq(at('how many med supp clients are over 75').kind, 'ages'); }
  // moves between companies, what switching came to, plans that begin, weeks in a row, policies to go, the average premium: each again from the book
  { const day = S.touch.today, at = q => A.ask(q, S, { today: day }) || {}, X = S.switches.items, car = re => S.scorecard.carriers.map(c => c.carrier).find(c => re.test(c)), H = car(/^Humana/), E = car(/^Aetna/), U = car(/^United/), who = l => new Set(l.map(x => x.client)).size, yr = +day.slice(0, 4);
    for (const [q, f] of [['who moved from humana to aetna', x => x.from.carrier === H && x.to.carrier === E], ['who switched from uhc to humana', x => x.from.carrier === U && x.to.carrier === H], ['who moved to humana', x => x.to.carrier === H && x.from.carrier !== H], ['how many clients moved to aetna', x => x.to.carrier === E && x.from.carrier !== E], ['who moved to humana last year', x => x.to.carrier === H && x.from.carrier !== H && x.year === yr - 1]]) eq([at(q).kind, at(q).value], ['movedto', who(X.filter(f))], q);
    ok(X.some(x => x.to.carrier === H && x.from.carrier !== H)); eq(at('who moved to denver').kind === 'movedto', false); eq(at('who moved to another plan').kind, 'moved'); eq([at('who left aetna').kind, at('who left aetna').value], [at('which aetna policies lapsed').kind, at('which aetna policies lapsed').value]);
    { const r = at('how much did switching cost me'), T = S.switches.totals; eq([r.kind, r.value], ['switchcost', T.upfront]); ok(Math.abs(X.reduce((s, x) => s + x.advance + x.clawed, 0) - r.value) < .01, 'advances less what was taken back'); }
    { const k = day.slice(0, 7), nx = new Date(Date.UTC(yr, +day.slice(5, 7), 1)).toISOString().slice(0, 7), plans = m => S.newclients.people.flatMap(p => p.plans).filter(x => (x.start || '').startsWith(m)).length; for (const [q, m] of [['which plans started this month', k], ['which plans start next month', nx], ['what policies start in ' + new Date(nx + '-02').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }).toLowerCase(), nx]]) eq([at(q).kind, at(q).value], ['starting', plans(m)], q); }
    { const wk = d => Math.floor((Date.parse(d) / 864e5 + 4) / 7), W = new Set(S.clients.list.flatMap(c => c.detail).filter(p => p.advances > 0).map(p => wk(p.first_written))), last = wk(S.series.map(x => x.date).sort().pop()); let now = 0; while (W.has(last - now)) now++; for (const q of ['what is my streak', 'how many weeks in a row did i write', 'how long is my streak']) eq([at(q).kind, at(q).value], ['streak', now], q); eq(wk('2026-12-27') - wk('2026-12-26'), 1, 'a week begins on Sunday'); }
    { const on = at('how many policies do i have').value, cl = at('how many clients do i have').value; eq([at('how many policies until 300').value, at('how many more policies until i have 500').value, at('how many clients until 200').value, at('how many policies until 50').head], [Math.max(0, 300 - on), 500 - on, Math.max(0, 200 - cl), 'You are there']); }
    { const from = new Date(Date.parse(S.series.map(x => x.date).sort().pop()) - 365 * 864e5).toISOString().slice(0, 10), avg = (l, d) => { const r = S.placed.rows.filter(x => x.line === l && x.date > from && x.premium > 0); return Math.round(100 * r.reduce((s, x) => s + x.premium, 0) / r.reduce((s, x) => s + x.policies, 0) / d) / 100; }; eq([at('what is the average premium of my med supp clients').value, at('average deposit').value], [avg('Med Supp', 12), avg('Annuity', 1)]); ok(at('average premium').kind === 'avgpremium' && at('average premium of my dogs').kind !== 'avgpremium'); }
    { const m = (+day.slice(5, 7) + 12 - 3 - 1) % 12, name = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][m]; for (const q of [`who have i not talked to since ${name}`, `who hasn't been called since ${name}`]) eq([at(q).kind, at(q).value], ['quiet', at('who have i not talked to in 3 months').value], q); }
    for (const [a, b] of [['when was my last humana statement', 'when did humana last pay me'], ['which month will be my best', 'which month is usually my best']]) eq([at(a).kind, at(a).head], [at(b).kind, at(b).head], a); eq(at('when was my last statement').head !== undefined && at('when was my last check').kind, 'when'); }
  { const t0 = '2027-01-02', at = (q, d, B) => A.ask(q, B || S, { today: d || S.touch.today }) || {}, all = r => JSON.stringify([r.head, r.line, r.rows, r.note]); const LIST = { freelook: ['what is the free look period', 'how long is the free look on a med supp', 'how long do they have to change their mind about a new medigap plan', 'can a client return a policy', 'can they get their money back on a new life policy'],
      preexisting: ['does medigap cover preexisting conditions', 'is there a waiting period on a new medigap policy', 'what about pre-existing conditions'], contest: ['what is the contestability period', 'how long is a policy contestable'], graded: ['what is a graded benefit', 'what does graded death benefit mean', 'what is a modified whole life policy'],
      grace: ['how long is the grace period', 'what happens if a client misses a premium', 'is there a grace period on life insurance'], rmd: ['when do rmds start', 'what is the required minimum distribution age', 'do annuities have rmds'], x1035: ['what is a 1035 exchange', 'can they move an annuity into life insurance without tax', 'can i do a 1035 from life to annuity'],
      annuitytax: ['are annuities taxed', 'how is an annuity taxed', 'is there a penalty before 59 on an annuity'], lifetax: ['is life insurance taxable', 'is the death benefit taxed'], guaranty: ['what is the guaranty association', 'what if the insurance company goes broke', 'what happens if the carrier goes out of business'],
      bestinterest: ['what is best interest', 'do i need training to sell annuities', 'what is the best interest rule for annuities'], sign: ['can a daughter sign the application for her mother', 'can someone with power of attorney enroll them', 'can his wife sign for him', 'does a guardian sign for them'] };
    for (const [k, l] of Object.entries(LIST)) for (const q of l) { const r = at(q); eq([r.kind, r.value], ['contract', k], q); ok(r.head.length <= 36 && /as of January 2027/i.test(r.note) && !/undefined|NaN|\$\{|—/.test(all(r)), `${q}: ${r.head}`); eq(at(q, t0, {}).value, k, `${q}: also before there is a book`); }
    const txt = k => all(at(LIST[k][0])); ok(/\$114,000/.test(txt('rmd')) && /73/.test(txt('rmd')) && /75/.test(txt('rmd')) && /\$250,000/.test(txt('guaranty')) && /never use it to sell/.test(txt('guaranty')) && /two full calendar months/.test(txt('grace')) && /not life insurance/.test(txt('x1035')));
    for (const q of ['which clients have an annuity', 'annuity commissions this year', 'my clients with life insurance', 'who stopped paying', 'how much tax do i owe', 'which policies lapsed', 'grace example', 'who is married to grace example', 'how much do i set aside for taxes']) ok(at(q).kind !== 'contract', q);
    for (const q of ['can i call a client who left', 'can i text former clients', 'may i call somebody who switched plans', 'should i call people who cancelled']) { const r = at(q); eq([r.kind, r.head], ['rule', 'A letter, not a call'], q); } ok(at('can i call a client now').head !== 'A letter, not a call');
    const G = S.soa.items.filter(x => x.days_left >= 0 && !x.old); for (const q of ['who has a scope', 'who signed a scope', 'scopes on file', 'which clients have a scope']) eq([at(q).kind, at(q).value, at(q).rows.length], ['scope', G.length, Math.min(8, G.length)], q); for (const q of ['who needs a scope', 'who has no scope yet', 'who doesn\'t have a scope']) eq([at(q).kind, at(q).value], ['scope', S.soa.totals.need], q);
    for (const [q, same] of [['who stopped paying their premium', 'who stopped paying'], ['new annuity sales last month', 'annuity sales last month'], ['which policies lapsed for nonpayment', 'which policies lapsed']]) eq([at(q).kind, at(q).value, at(q).head], [at(same).kind, at(same).value, at(same).head], q); }
  // what this week, a weekday or the next statement should bring: the same carriers and amounts as for next week, and only when a statement falls in it
  { const J = require('../samplebook.js').sample('2027-01-04'), at = (q, d) => A.ask(q, J, { today: d || '2027-01-04' }) || {}, st = J.paycal.next_statements, wd = d => new Date(d + 'T00:00:00Z').getUTCDay(), DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const next = at('how much will my next statement be'), on = at(`how much will i get paid on ${DAYS[wd(st[0])]}`); eq([next.kind, on.value, next.rows], ['nextweek', next.value, on.rows]); ok(next.value > 0 && Math.abs(next.rows.reduce((s, r) => s + Number(r.v.replace(/[^\d.]/g, '')), 0) - next.value) <= next.rows.length, 'the lines come to the sum');
    eq(at('how much will i get paid this week').value, next.value, 'Monday: the week holds Wednesday’s statement'); const free = DAYS[(wd(st[0]) + 2) % 7], none = at(`what will i be paid on ${free}`); eq([none.kind, none.value, none.head, none.rows.length], ['nextweek', 0, 'Nothing expected', 0]); ok(/^No statement usually comes on /.test(none.line) && /The next one: /.test(none.line));
    for (const q of ['what is my next check', 'how much is my next paycheck', 'what will i get on my next check']) eq(at(q).value, next.value, q); eq(at('what will i get paid next week').kind, 'nextweek');
    const late = at('which carriers are late'); if (late.value) { const c = late.rows[0].l; for (const q of [`why is ${c} late`, `how far behind is ${c}`, `how late is ${c}`]) eq([at(q).kind, at(q).rows[0].l], ['late', c], q); } eq(at('who haven\'t i called this month').kind, 'quiet'); ok(at('am i behind').kind !== 'late' && at('is my goal behind').kind === 'goal'); }
  // whether one client is likely to stay: the chance Retention shows, and the place in its order
  { const K = S.keep, at = q => A.ask(q, S, { today: S.touch.today }) || {}, nm = c => c.split(', ').reverse().join(' ').toLowerCase(), once = c => K.first.filter(x => x.client === c).length === 1; ok(K.ready && K.first.length > 5);
    for (const [i, q] of [[0, n => `is ${n} at risk`], [1, n => `how likely is ${n} to leave`], [2, n => `will ${n} leave`], [3, n => `is ${n} likely to leave`]]) { const x = K.first[i], r = at(q(nm(x.client))); eq([r.kind, r.value, r.head, r.client], ['willleave', x.chance, `${Math.round(x.chance * 100)}% in a year`, x.client], q('...')); eq(r.rows.map(y => y.v), [`${Math.round(K.base * 100)}%`, `number ${K.by[x.client]}`, `$${x.year.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a year`]); ok(once(x.client)); }
    const calm = S.clients.list.find(c => !K.by[c.client] && c.detail.some(d => d.status === 'Yes') && !S.clients.list.some(o => o !== c && nm(o.client).split(' ').slice(-1)[0] === nm(c.client).split(' ').slice(-1)[0] && nm(o.client).split(' ')[0] === nm(c.client).split(' ')[0])); if (calm) eq([at(`is ${nm(calm.client)} at risk`).head, at(`is ${nm(calm.client)} at risk`).value], ['Nothing stands out', 0], calm.client);
    eq(at('who is at risk').kind, 'riskwho'); eq(at('how much money is at risk').kind, 'risk'); ok(at('is medicare at risk').kind !== 'willleave'); eq(at('how old is alice tester').kind, 'ages');
    for (const [q, same] of [['what would my book sell for', 'what is my book worth'], ['how much will chargebacks cost me this year', 'what will be charged back'], ['do i have anything today', 'what is due today'], ['do i have anything to do tomorrow', 'what is due tomorrow'], ['which certifications are left', 'which carriers do i still need to certify with'], ['how much should i save for taxes this week', 'how much should i set aside for taxes']]) { const a = at(q), b = at(same); ok(/taxes$/.test(same) || b.kind && b.kind !== 'unsure', same); eq([a.kind, a.value, a.head], [b.kind, b.value, b.head], q); } }
  // who came from a place, by the prospects' sources; a place without a source of its own says under which it is
  { const J = JSON.parse(JSON.stringify(S)), at = q => A.ask(q, J, { today: J.touch.today }), Pp = J.prospects.people = Array.from({ length: 23 }, (_, i) => ({ id: 'p' + i, name: `Person ${i}`, src: ['event', 'online', 'mail', 'referral', 'inbound'][i % 5], stage: ['won', 'new', 'lost'][i % 3], added: `${+J.touch.today.slice(0, 4) - (i % 2)}-01-01` })), of = k => Pp.filter(x => x.src === k), won = k => of(k).filter(x => x.stage === 'won').map(x => x.name); ok(won('event').length > 0 && won('online').length > 0);
    for (const [q, k] of [['how many clients came from events', 'event'], ['how many clients did i get from seminars', 'event'], ['who came from mailers', 'mail'], ['how many clients did i get from facebook', 'online'], ['clients from our website', 'online']]) { const r = at(q); eq([r.kind, r.value, r.rows.map(x => x.l)], ['fromsource', won(k).length, won(k).slice(0, 6)], q); ok(r.line.includes(J.prospects.sources[k]), q); eq(/no source of its own/.test(r.note), /facebook/.test(q), q); }
    { const r = at('how many leads did i get from google ads'); eq([r.kind, r.value], ['fromsource', of('online').length]); } { const r = at('how many clients did i get from seminars this year'), y = J.touch.today.slice(0, 4); eq(r.value, of('event').filter(x => x.stage === 'won' && x.added.slice(0, 4) === y).length); }
    // Med Supp windows: who can change now, as Keep in touch has them
    for (const q of ['how many medigap clients can change plans', 'who can switch their med supp now', 'which clients are in the birthday rule', 'which clients can change their medigap plan']) { const r = at(q), w = at('who can switch their med supp'); eq(w.kind, 'window'); eq([r.kind, r.value, r.line], [w.kind, w.value, w.line], q); }
    // a week off: a usual week of the last twelve months, and what comes in without a sale
    { const r = at('can i afford a vacation'), to = J.series.map(x => x.date).sort().pop(), from = new Date(Date.parse(to + 'T00:00:00Z') - 363 * 864e5).toISOString().slice(0, 10), L = J.series.filter(x => x.date >= from), wk = Math.max(1, (Date.parse(to) - Date.parse(L.map(x => x.date).sort()[0])) / 864e5 / 7 + 1), nb = L.reduce((a, x) => a + x.advances, 0), rs = L.reduce((a, x) => a + x.residual, 0); eq(r.kind, 'weekoff'); ok(Math.abs(r.value - nb / wk) < 0.01 && nb > 0 && rs > 0, `${r.value} ${nb / wk}`); eq(r.rows[1].v, `${Math.round(100 * rs / (rs + nb))}% of a usual one`); eq(at('what would a week off cost me').value, r.value); }
    eq(at('what would happen if aetna stopped paying').kind, 'whatif'); eq(at('how much of my income comes from one carrier').kind, 'depend'); eq(at('which day is best to call').kind, 'dial'); for (const q of ['how much did i make from referrals', 'what is my income from medicare advantage', 'how much did seminars cost me', 'who can change plans now', 'how many referrals did i get']) ok(!['fromsource', 'window', 'weekoff'].includes((at(q) || {}).kind), q); }
  // labels: by "labeled", by their own name, the one that keeps people off every list, and one that nobody wears
  { const J = JSON.parse(JSON.stringify(S)), P = J.lists.people, at = q => A.ask(q, J, { today: J.touch.today }); P.forEach((p, i) => { p.g = [...(i % 17 === 3 ? ['VIP'] : []), ...(i % 29 === 5 ? ['Do not call'] : []), ...(i === 7 ? ['Spanish speaker'] : [])]; }); J.lists.labels = ['Do not call', 'Spanish speaker', 'VIP'].map(g => ({ g, n: P.filter(p => p.g.includes(g)).length }));
    const wear = g => P.filter(p => p.g.includes(g)).map(p => p.client).sort(), vip = wear('VIP'); ok(vip.length > 0 && wear('Do not call').length > 0);
    for (const q of ['who is labeled vip', 'which clients have the label VIP', 'how many vips do i have', 'list my vip clients', 'who are my vips']) { const r = at(q); eq([r.kind, r.value, r.rows.map(x => x.client).sort()], ['label', vip.length, vip], q); }
    for (const q of ['who is on my do not call list', 'how many clients are on do not call', 'list my do not call clients']) { const r = at(q); eq([r.kind, r.value, r.rows.map(x => x.client).sort()], ['label', wear('Do not call').length, wear('Do not call')], q); }
    { const r = at('what labels do i have'); eq([r.kind, r.value], ['labels', J.lists.labels.length]); for (const x of r.rows) eq(parseInt(x.v, 10), wear(x.l).length, x.l); } { const r = at('who is labeled purple'); eq([r.value, r.head], [0, 'Nobody']); }
    eq(at('clients tagged spanish').value, wear('Spanish speaker').length);
    for (const q of ['how many clients do i have', 'who are my best clients', 'how many prospects do i have', 'list my dental clients', 'who is my best client', 'how many medicare advantage clients do i have', 'who are my newest clients', 'how many policies do i have']) ok(!/^label/.test((at(q) || {}).kind), q); }
  // what changed in Medicare: Part B and the others, this year beside last year, each as the page with the numbers has it
  { const M = S.mednum, u = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0 }); for (const q of [`what changed in medicare for ${M.year}`, 'whats new in medicare this year', 'what are the medicare changes this year', 'medicare changes']) { const r = at(q), b = M.rows.find(x => x.k === 'b_prem'); eq(r.kind, 'mednew', q); ok(r.head.includes(u(b.v)) && r.line.includes(u(b.was)), q); ok(r.rows.length >= 3, q); for (const w of r.rows) { const x = M.rows.find(y => y.l === w.l); eq(w.v, `${u(x.v)}, was ${u(x.was)}`, w.l); ok(x.v !== x.was); } } ok((at(`what changed in medicare for ${M.year + 3}`) || {}).kind !== 'mednew'); }
  for (const q of ['who needs a scope', 'who has a scope that expires soon', 'which clients can change plans', 'when does oep end', 'what is the most i made in a month', 'how much did i spend on gifts', 'how many calls did i make this week', 'how do i send a text to a client', 'how many clients changed plans during oep', 'can my clients switch plans during oep', 'what is the best time to call', 'who should i call', 'how much did i spend on leads', 'what did i spend on lunch', 'when does my license expire', 'can i use ai to write my notes', 'how many referrals did i get', 'who is on my do not call list']) ok((at(q) || {}).kind !== 'rule' && (at(q) || {}).kind !== 'mostpaid', `${q}: ${(at(q) || {}).head}`);
  eq(at('can i write off my car').kind, 'mile'); eq(at('can i write off my phone').kind, 'writeoffs');
}

// living off the residuals (round 90): one projection behind every answer about them, plan.js's own
{
  const J = require('../samplebook.js').sample('2027-01-04'), IP = require('../plan.js'), at = (q, D) => A.ask(q, D || J, { today: '2027-01-04', plan: IP }), R = IP.runRates(J.plan, 120), usd = v => Number(String(v).replace(/[^\d.]/g, ''));
  const run = at('how long do my residuals run on'), year = at('what will my residuals be in a year'), stop = at('can i quit my job'), now = J.value.residual_annual / 12;
  eq(run.kind, 'runson'); ok(Math.abs(usd(run.rows[0].v) - now) < 0.01, 'the same month today'); const inYear = R.rows[11].none / 12; for (const v of [run.rows[1].v, year.rows[0].v, stop.rows[0].v]) ok(Math.abs(usd(v) - inYear) <= 1, `in a year without another sale: ${v}, ${inYear}`);
  { const half = R.rows.findIndex(x => x.none / 12 <= now / 2); ok(half < 0 ? run.value >= 10 : Math.abs(run.value - (half + 1) / 12) <= 1, String(run.value)); }
  eq([stop.kind, stop.value], ['liveoff', Math.round(now * 100) / 100]); ok(Math.abs(usd(stop.rows[2].v) - R.rows[119].none / 12) <= 1); eq(at('when can i retire').value, stop.value); eq(at('can i live off my residuals').kind, 'liveoff');
  for (const g of [5000, 8000]) { const a = at(`when will my residuals be ${g} a month`), x = R.rows.find(r => r.pace >= g * 12); eq([a.kind, a.value], ['whenpays', x ? x.ym : null], String(g)); }
  eq(at('how long until i have 100k a year in residuals').value, (R.rows.find(r => r.pace >= 100000) || { ym: null }).ym); eq(at('when will my residuals be 1000 a month').head, 'Already there'); eq(at('when will my residuals be 900,000 a month').head, 'Not within ten years');
  eq(at('how much should i put aside for taxes this month').kind, at('how much should i set aside for taxes').kind); eq(at('how many weeks until aep').value, at('how many days until aep').value);
  for (const q of ['compare december to december', 'december against december of last year', 'how was december compared to a year ago', 'compare december to the year before']) ok(/December 2026 against December 2025/.test((at(q) || {}).line), q); ok(/January 2026 against January 2025/.test(at('compare january to january').line), 'the last January that is over');
}

// ---- shares of the biggest clients, first residuals, a working day, the seven months around 65, the time in a state (round 117) ----
{
  const SB = require('../samplebook.js'), TT = require('../theirtime.js'), CHI = new Date('2027-07-14T01:30:00Z');   // 8:30 PM in Chicago, 9:30 PM in New York, 6:30 PM in Los Angeles
  for (const day of ['2027-01-02', '2027-07-13']) {
    const J = SB.sample(day), at = q => A.ask(q, J, { today: day, whenIn: n => TT.inState(n, CHI) }) || {}, usd = v => Number(String(v).replace(/[^\d.-]/g, '')), list = J.clients.list, near = (a, b, m) => ok(Math.abs(a - b) < 0.011, `${day} ${m}: ${a} ${b}`), lastD = J.series.map(x => x.date).sort().pop();
    // whole years once the year is over, the same weeks while it runs
    { const v = at('compare 2025 and 2026'), y = k => J.series.filter(x => x.date.startsWith(k)).reduce((a, x) => a + x.net, 0); near(v.a, y('2026'), '2026'); near(v.b, y('2025'), 'the whole of 2025'); ok(!/same weeks/.test(JSON.stringify(v)), 'no weeks left out'); if (day > '2027-03') ok(/same weeks/.test(JSON.stringify(at('am i up or down from last year'))), 'a year still going: the same weeks'); }
    for (const [q, key, k] of [['what share of my income comes from my top 10 clients', 'net', 10], ['how much of my income comes from my 20 best clients', 'net', 20], ['what share of my residuals comes from my top five clients', 'residual', 5], ['how much of my income is from my biggest client', 'net', 1], ['what percent of my pay comes from my top clients', 'net', 10]]) {
      const L = list.map(c => c[key]).filter(v => v > 0).sort((a, b) => b - a), T = L.slice(0, k).reduce((a, b) => a + b, 0), E = L.reduce((a, b) => a + b, 0), a = at(q); eq([a.kind, a.value], ['topshare', Math.round(100 * T / E)], q); near(usd(a.rows[0].v), T, q); near(usd(a.rows[1].v), E, q);
      const half = +a.rows[2].v.split(' ')[0]; ok(L.slice(0, half).reduce((x, y) => x + y, 0) >= E / 2 && L.slice(0, half - 1).reduce((x, y) => x + y, 0) < E / 2, `${half} bring half`); }
    eq(at('what share of my income comes from humana').kind === 'topshare', false);
    { const M = J.changes.months, X = M[M.length - 1], firsts = (X.residual.started || []).filter(x => x.first_ever !== false), a = at('which policies started paying this month'), b = at('how many policies started paying in ' + X.label.split(' ')[0].toLowerCase()); if (X.residual.started_count <= (X.residual.started || []).length) { eq([a.kind, a.value, b.value], ['startedpay', firsts.length, firsts.length]); for (const x of firsts) { const d = list.find(c => c.client === x.client).detail.find(z => z.policy === x.policy); ok(d.residual > 0, 'it did pay'); } } }
    { const a = at('how much do i make per day'), from = new Date(Date.parse(lastD) - 363 * 864e5).toISOString().slice(0, 10), pay = J.series.filter(x => x.date >= from && x.date <= lastD).reduce((s, x) => s + x.net, 0); eq(a.kind, 'perday'); eq(a.rows[1].v, '260', '52 weeks of five days'); near(a.value, pay / 260, 'a day'); }
    { const a = at('who is in their initial enrollment period'), w = J.t65.people.filter(p => p.window && p.window.kind === 'iep' && p.window.start <= day && day <= p.window.end && !p.enrolled && p.stage !== 'lost'); eq([a.kind, a.value, at('how many people are in their iep').value], ['iep', w.length, w.length]); }
    eq(['how much is an hour of my time worth', 'what did i make per hour this year'].map(q => at(q).kind), ['perhour', 'perhour']);
    eq([at('what time is it in california').head, at('can i call texas now').value, at('can i call florida').head, at('is it too late to call new york').head, at('best time to call people in illinois').head, at('what time is it in TX').head], ['6:30 PM', true, 'Too late', 'Too late', '8 AM to 9 PM there', '7:30 PM or 8:30 PM']); eq(at('what time is it in indiana').rows, []); ok(/more than one time zone/.test(at('can i call florida').note));
    for (const [a, b] of [['which clients have both spouses with me', 'how many households do i have'], ['married couples', 'how many households do i have'], ['how much do i need to save for retirement', 'how much can i put in a solo 401k'], ['explain my last statement', 'what was on my last statement'], ['what was my biggest paycheck ever', 'what was my biggest statement'], ['what was my first commission ever', 'what was my first statement'], ['who do i owe a thank you', 'who should i thank'], ['what is my renewal rate', 'what is my retention'], ['what is my cost per acquisition', 'cost per application'], ['how much did i make in the fourth quarter vs the third', 'q4 vs q3'], ['compare the first quarter and the second quarter of 2026', 'compare q1 and q2 of 2026']]) { ok(at(b).kind, b); eq([at(a).kind, at(a).value], [at(b).kind, at(b).value], `${a} = ${b}`); }
  }
  // every state by both names, on the clock its own ZIP codes stand on
  const ZIP = { AL: '35203', AK: '99501', AZ: '85004', AR: '72201', CA: '95814', CO: '80203', CT: '06103', DE: '19901', DC: '20001', FL: '32301', GA: '30303', HI: '96813', ID: '83702', IL: '62701', IN: '46204', IA: '50309', KS: '66603', KY: '40601', LA: '70802', ME: '04330', MD: '21401', MA: '02108', MI: '48933', MN: '55102', MS: '39201', MO: '65101', MT: '59601', NE: '68502', NV: '89701', NH: '03301', NJ: '08608', NM: '87501', NY: '12207', NC: '27601', ND: '58501', OH: '43215', OK: '73102', OR: '97301', PA: '17101', PR: '00901', RI: '02903', SC: '29201', SD: '57501', TN: '37203', TX: '78701', UT: '84111', VT: '05602', VA: '23219', WA: '98501', WV: '25301', WI: '53703', WY: '82001' };
  eq(Object.keys(TT.STATES).length, 52); for (const [n, v] of Object.entries(TT.STATES)) { const z = TT.byZip(ZIP[v.slice(0, 2)]); ok(z && v.slice(3).includes(z[0]), `${n}: its capital is on ${z}, the list says ${v}`); eq(TT.inState(n.toUpperCase(), CHI).name, n); }
  for (const [st, zips] of Object.entries({ FL: ['32501'], IN: ['46402'], KY: ['42101'], TN: ['37902'], TX: ['79901'], KS: ['67735'], NE: ['69361'], ND: ['58601'], SD: ['57701'], OR: ['97914'], ID: ['83814'], MI: ['49801'] })) for (const z of zips) { const v = Object.values(TT.STATES).find(x => x.startsWith(st)), k = TT.byZip(z); ok(v.slice(3).includes(k[0]) && k !== TT.byZip(ZIP[st]), `${st} ${z} ${k}: the other half of the state`); }
  eq(['', 'or', 'in', 'me', 'ok', 'ontario', 'alice'].map(x => TT.inState(x, CHI)), [null, null, null, null, null, null, null]);
}

// ---- annuities by size, chargeback time, what goes on without a sale, households with a gap, whom to ask (round 118) ----
{
  const SB = require('../samplebook.js'), IP = require('../plan.js');
  for (const day of ['2027-01-02', '2027-07-13']) {
    const J = SB.sample(day), at = (q, o) => A.ask(q, J, { today: day, plan: IP, ...o }) || {}, usd = v => Number(String(v).replace(/[^\d.-]/g, '')), near = (a, b, m, d = 0.011) => ok(Math.abs(a - b) < d, `${day} ${m}: ${a} ${b}`), last = J.series.map(x => x.date).sort().pop();
    { const l = J.annuities.items.filter(x => x.paid > 0), a = at('which of my clients has the biggest annuity'); eq([a.kind, a.value, at('what is my largest annuity').value], ['bigannuity', Math.max(...l.map(x => x.paid)), Math.max(...l.map(x => x.paid))]); eq(a.rows.length, Math.min(8, l.length)); }
    { const from = new Date(Date.parse(last) - 365 * 864e5).toISOString().slice(0, 10), P = J.placed.rows.filter(r => r.line === 'Annuity' && r.date > from).reduce((s, r) => s + r.premium, 0), K = J.book_split, adv = K.rows.filter(r => K.families[r[2]] === 'Annuity' && K.dates[r[0]] > from).reduce((s, r) => s + r[3], 0), a = at('how much commission do i get on a 100k annuity'), b = at('how much does a $250000 annuity pay me');
      eq([a.kind, b.kind], ['annuitypays', 'annuitypays']); near(usd(a.rows[0].v), P, 'paid in'); near(a.value, 1e5 * usd(a.rows[1].v) / P, 'on 100k'); near(b.value, 2.5 * a.value, '250k', 0.02); near(usd(a.rows[1].v), adv, 'the commission itself'); }
    eq(at('what is my average annuity size').value, at('average deposit').value); eq(at("what's the best month to take vacation").value, at('which month is usually my slowest').value); eq(at('when should i take time off').kind, 'usualmonth');
    { const a = at('how long until a policy is safe from chargeback'), T = J.cbwatch.totals; eq([a.kind, a.rows.length, at('how long is the chargeback window').kind, at('how long can a carrier take back my commission').kind], ['cbwindow', 3, 'cbwindow', 'cbwindow']); ok(a.note.includes(String(T.policies)), a.note); }
    { const by = new Map(); for (const x of J.cbwatch.items) { const e = by.get(x.client) || { a: 0, r: 0, n: 0 }; e.a += x.advance; e.r += x.at_risk; e.n++; by.set(x.client, e); } let seen = 0; for (const [c, e] of [...by].slice(0, 12)) { const [l, f] = c.toLowerCase().split(', '), a = at(`how much of my advance have i earned on ${f} ${l}`); if (a.kind !== 'earnedon') continue; seen++; near(a.value, e.a - e.r, c, 0.02); eq(a.rows.length, e.n); } ok(seen >= 10, `${seen} clients asked about`); }
    { const a = at('what if i stop selling'), R = IP.runRates(J.plan, 60), cf = J.value.cashflow.slice(0, 12).reduce((s, x) => s + x.amount, 0); eq(a.kind, 'stop'); near(a.value, cf, 'twelve months of Cash Flow'); near(usd(a.rows[3].v), R.rows[59].none, 'five years on', 1); ok(R.rows[59].none < R.rows[59].pace, 'less than going on'); for (const q of ['what would my income be if i stopped selling', 'what if i never sell again', 'what is my residual if i quit selling', 'what happens if i retire', 'how much would i make a year if i quit']) eq([at(q).kind, at(q).value], ['stop', a.value], q); eq(A.ask('what if i stop selling', J, { today: day }).value, J.projections.residual_annual, 'without the planner: today\u2019s rate'); eq(at('how much do i make this year if i stop selling').kind, 'stopyear'); }
    { const G = J.referrals.households.filter(h => (h.gaps || []).length), a = at('household gaps'); eq([a.kind, a.value], ['homegaps', G.length]); const D1 = G.filter(h => h.gaps.some(g => g.line === 'Dental / Vision')).length; eq(at('how many households am i missing dental for').value, D1); eq(at('which households are missing life').value, G.filter(h => h.gaps.some(g => g.line === 'Life / Final Expense')).length); }
    { const a = at('who should i ask for referrals'), l = J.referrals.ask; eq([a.kind, a.value, a.rows.map(r => r.client)], ['askref', l[0].client, l.slice(1, 8).map(x => x.client)]); eq(at('who can i ask for a referral').value, a.value); }
    { const a = at('what multiple do books sell for'), B = J.value.book_value; eq([a.kind, a.value, a.rows.length], ['multiple', B.mult_mid, B.by_type.length]); eq(at('what is the multiple on my book').value, B.mult_mid); }
    // kept though it pays only once: an annuity client without life cover
    { const has = (c, f, all) => c.detail.some(d => d.family === f && (all ? d.status !== 'No' : d.status === 'No Residual' && !(d.chargebacks < 0))), n = J.clients.list.filter(c => has(c, 'Annuity') && !has(c, 'Life / Final Expense', true)).length; const a = at('who has an annuity but no life insurance'); ok(n > 5); eq([a.kind, a.value], ['without', n]); ok(/^Have an annuity from you, and no /.test(a.line), a.line); }
    { const gone = new Set(J.lapses.lapses.map(x => x.client)), c = J.clients.list.find(x => x.active > 1 && !gone.has(x.client)), [l, f] = c.client.toLowerCase().split(', '), a = at(`why did ${f} ${l} leave`); eq([a.kind, a.head, a.rows.length], ['whyleft', 'Still with you', Math.min(8, c.active)]); const g = J.lapses.lapses[0], [gl, gf] = g.client.toLowerCase().split(', '); ok(at(`why did ${gf} ${gl} leave`).head !== 'Still with you', g.client); }
    eq([at('does the app work offline').value, at('can i use this without internet', { has: s => s === '#logoutBtn' }).value], [true, false], 'here on the device, there from a server'); eq([at('what is the difference between net and gross').head, at('what does gross mean').head, at('what is gross').kind], ['Net and gross', 'Net and gross', at('what is gross').kind]);
    for (const q of ['who needs an rmd', 'which clients have to take their rmd this year']) eq(at(q).value, 'rmd', q); eq(at('who takes over if i die').kind, 'heirs'); eq(at('is my e&o current').value, at('when does my e&o expire').value); eq(at('what did noah fiction buy').value, at('what policies does noah fiction have').value); eq(at('do i have anything tomorrow at 2').value, at('do i have anything tomorrow').value);
    eq(at('have i uploaded december').value, J.series.filter(x => x.date.startsWith('2026-12')).length, 'statements of December'); { const r = at('what is my biggest risk'), d = at('do i depend on one carrier'); eq([r.kind, d.kind, r.head], ['risks', 'depend', d.rows[0].l]); ok(r.line.startsWith(`Pays ${d.value}% of your residuals`), `one share for one carrier: ${r.line} / ${d.value}`); } eq(at('what are my biggest problems').kind, 'focus');
  }
  const J = SB.sample('2027-01-02'), net = k => J.series.filter(x => x.date.startsWith(k)).reduce((s, x) => s + x.net, 0), a = A.ask('what was january like', J, { today: '2027-01-02' }); ok(Math.abs(a.a - net('2026-01')) < 0.011 && Math.abs(a.b - net('2025-12')) < 0.011, 'the January that was, not the one that began yesterday');
}

// ---- what goes up and what goes down, what a cut in pay would cost, appointments kept and missed (round 93) ----
{
  const J = require('../samplebook.js').sample('2027-01-04'), at = (q, D) => A.ask(q, D || J, { today: '2027-01-04' }) || {}, usd = v => Number(String(v).split(',').slice(0, -1).join(',').replace(/[^\d.-]/g, '')), cents = v => Math.round(v * 100) / 100;
  // from the statements themselves: what each carrier and line paid in 2026 and in 2025 (both are over, so each counts whole)
  const K = J.book_split, inY = (d, y) => d.startsWith(y), paid = (i, k, y) => K.rows.filter(r => K[i === 1 ? 'carriers' : 'families'][r[i]] === k && inY(K.dates[r[0]], y)).reduce((s, r) => s + r[3] + r[4] + r[5], 0);
  for (const [i, qU, qD, all] of [[1, 'which carrier is growing', 'which carrier is shrinking', K.carriers], [2, 'which product is growing the most', 'which product is down this year', K.families]]) {
    const up = at(qU), dn = at(qD); eq([up.kind, dn.kind, up.view], ['trend', 'trend', i === 1 ? 'carriers' : 'products']); const D = all.map(k => ({ k, d: cents(paid(i, k, '2026') - paid(i, k, '2025')) })).filter(x => x.d);
    const U = D.filter(x => x.d > 0).sort((a, b) => b.d - a.d), W = D.filter(x => x.d < 0).sort((a, b) => a.d - b.d); eq(up.rows.map(r => r.l), U.map(x => x.k).slice(0, 8), qU); up.rows.forEach((r, k) => ok(Math.abs(usd(r.v) - U[k].d) < 0.01, `${r.l} ${r.v}`)); eq(up.value, U[0].k);
    if (W.length) { eq(dn.rows.map(r => r.l), W.map(x => x.k).slice(0, 8), qD); eq(dn.value, W[0].k); } else { eq([dn.value, dn.head], [null, 'None']); ok(/pays you less/.test(dn.line), dn.line); }
  }
  eq(at('which carrier is going up').value, at('which of my carriers is growing the fastest').value); eq(at('am i selling more med supp or medicare advantage').value, at('did i write more med supp or medicare advantage').value);
  // a cut: of what the carrier's policies pay a year ("what if I lost Aetna") and of its last twelve months of new business
  const lost = c => at(`what if i lost ${c}`).value, nb = c => at(`how much ${c} new business did i have in the last 12 months`).value, all12 = at('how much new business did i have in the last 12 months').value;
  for (const [q, w] of [['what if aetna cut commissions by 20 percent', cents((lost('aetna') + nb('aetna')) * 0.2)], ['what happens if humana cuts its commissions by 5%', cents((lost('humana') + nb('humana')) * 0.05)], ['what if humana raised commissions by 5%', cents((lost('humana') + nb('humana')) * 0.05)], ['what if all carriers cut commissions by 5 percent', cents((K.carriers.reduce((s, c) => s + (at(`what if i lost ${c}`).value || 0), 0) + all12) * 0.05)], ['what if med supp commissions go down 10%', cents((at('how much med supp residual in the last 12 months').value + nb('med supp')) * 0.1)]]) {
    const r = at(q); eq(r.kind, 'cut', q); ok(Math.abs(r.value - w) < 0.02, `${q}: ${r.value}, ${w}`); ok((/raised/.test(q) ? /^More if .* more$/ : /^Less if .* less$/).test(r.line), r.line); }
  ok(/with 10%/.test(at('what if humana cut my pay').note) && at('what if elephants cut commissions by 5%').kind !== 'cut' && at('what if humana cut commissions by 500%').kind !== 'cut'); eq(at('what if humana went away').value, lost('humana'));
  // appointments
  const T = (kept, noshow) => Object.assign({}, J, { todos: Object.assign({}, J.todos, { appts: { kept, noshow } }) }); eq([at('how many no shows').value, at('how many no shows').head], [null, 'Not known yet']);
  for (const [q, v, h] of [['how many no shows', 3, '3 appointments'], ['how many appointments did i keep', 9, '9 appointments'], ['how many appointments did i have', 9, '9 appointments'], ['what percent of appointments show up', 9, '75%'], ['what percent of my appointments are no shows', 3, '25%'], ['how many appointments did i miss', 3, '3 appointments']]) { const r = at(q, T(9, 3)); eq([r.kind, r.value, r.head], ['shows', v, h], q); ok(/of 12 appointments/.test(r.line), r.line); }
  ok(at('how many appointments did i have last week').kind !== 'shows', 'a week is asked of the Agenda'); eq(at('what days do i get paid').kind, 'when'); eq(at('what changed since last year').kind, 'versus');
}

// ---- where the book is kept, what a carrier may pay at most, and a few other words for what it knew (round 95) ----
{
  const J = require('../samplebook.js').sample('2027-01-04'), at = (q, has) => A.ask(q, J, { today: '2027-01-04', has: has || (() => false) }) || {}, signed = s => s === '#logoutBtn';
  for (const q of ['is my data safe', 'is my book private', 'who can see my data', 'can anyone see my clients', 'do you sell my data', 'does roost send my data anywhere', 'where are my files', 'where is my data stored']) {
    eq([at(q).kind, at(q).head, at(q, signed).head], ['yourdata', 'Only on your devices', 'Only in your account'], q); ok(/Claude/.test(at(q).line) && /password/.test(at(q).note) && /sign-in/.test(at(q, signed).line) && !/Claude/.test(at(q, signed).line)); }
  for (const q of ['is my data backed up', 'do i need to back up', 'what if my computer dies', 'when did i last back up', 'what happens if my laptop is stolen']) { const r = at(q), s = at(q, signed); eq([r.kind, s.kind, r.view], ['howto', 'howto', 'review'], q); ok(/^Save a copy now and then/.test(r.line) && /^The server copies its database every day\. To have one yourself: on Review/.test(s.line), s.line); }
  ok(at('where are my clients').kind !== 'yourdata' && at('who can see a specialist').kind !== 'yourdata');
  const C = J.rates.cms.caps; for (const q of ['what is the max commission for 2027', 'what is the most a carrier can pay me', 'what does medicare pay agents for medicare advantage in 2027', 'what is the commission cap']) { const r = at(q), y = [J.rates.cms.caps, J.rates.cms.next].filter(Boolean).find(x => x.year === 2027); eq([r.kind, r.value], ['mostpaid', (/2027/.test(q) ? y : [J.rates.cms.caps, J.rates.cms.next].filter(Boolean).find(x => x.year === J.rates.cms.plan_year) || C).ma[0]], q); }
  ok(at('what is the max commission for 2027').rows.some(r => r.l === 'Part D')); for (const q of ['what was my max commission last month', 'what was my best month', 'which carrier pays the most']) eq(at(q).kind, 'top', q);
  for (const [a, b] of [['which clients are worth the most', 'who are my best clients'], ['when was my last upload', 'when did my last statement come in'], ['how much money is at risk of chargeback', 'how much could be charged back'], ['how much tax do i owe this quarter', 'when is my next tax payment'], ['what town are most of my clients in', 'which town has the most clients'], ['how far did i drive this year', 'how many miles did i drive this year']]) { const x = at(a), y = at(b); ok(x.kind, a); eq([x.kind, x.value, x.head], [y.kind, y.value, y.head], a); }
}

// ---- one client: the household, who sent them, whom they sent, what fits next (round 96) ----
{
  const J = require('../samplebook.js').sample('2027-01-04'), at = q => A.ask(q, J, { today: '2027-01-04' }) || {}, plain = require('../todos.js').plainName, R = J.referrals, twice = l => l.filter((x, i) => l.indexOf(x) !== i), all = J.clients.list.map(c => plain(c.client)), dbl = new Set(twice(all)); let k = [0, 0, 0, 0];
  for (const c of J.clients.list) { const nm = plain(c.client); if (dbl.has(nm)) continue; const id = R.clients.find(x => x.client === c.client).id, B = R.by_client[id] || {}, H = R.households.find(h => h.members.some(x => x.client === c.client));
    const sp = at(`who is ${nm}'s spouse`), by = at(`who referred ${nm}`), to = at(`who did ${nm} refer`), fit = at(`what should i sell ${nm}`); eq([sp.kind, by.kind, to.kind, fit.kind], ['home', 'sentby', 'sent', 'fits'], nm); for (const r of [sp, by, to, fit]) eq(r.client, c.client);
    eq(sp.rows.filter(r => r.client).map(r => r.client), H ? H.members.filter(x => x.client !== c.client).map(x => x.client).slice(0, 6) : []); k[0] += !!H;
    const who = R.referred.find(x => x.client === c.client); eq(by.value, who ? who.by.name : null); k[1] += !!who; eq([to.value, to.rows.map(r => r.client)], [(B.sent || []).length, (B.sent || []).map(x => x.client).slice(0, 8)]); k[2] += !!(B.sent || []).length;
    const lines = new Set(c.detail.filter(d => d.status === 'Yes' || d.unpaid).map(d => d.family)), gaps = H ? H.gaps.filter(g => g.client === c.client) : []; for (const g of gaps) ok(fit.rows.some(r => r.l === g.line && /has it/.test(r.v)), `${nm}: ${g.line}`);
    if (lines.has('Dental / Vision')) ok(!fit.rows.some(r => /^Dental/.test(r.l) && r.l !== 'Has now'), `${nm} has dental`); eq(new Set(fit.rows.map(r => r.l)).size, fit.rows.length, 'each line once'); k[3] += fit.value > 0; ok(!/undefined|NaN/.test(JSON.stringify([sp, by, to, fit]))); }
  ok(k.every(x => x > 1), `each kind was there: ${k}`);
  const one = R.referred[0], nm = plain(one.client); eq([at(`how did i get ${nm}`).value, at(`did ${plain(one.by.name)} send me anyone`).kind], [one.by.name, 'sent']);
  for (const q of ['who referred the most', 'what should i sell next', 'who are my families', 'where did my money come from', 'who referred zzz qqq', 'what does plan g need']) ok(!['home', 'sentby', 'sent', 'fits'].includes(at(q).kind), q);
}

// ---- the business itself: S corp or LLC, paying one's children, what is left of the book (round 97) ----
{
  const J = require('../samplebook.js').sample('2027-01-04'), at = (q, scorp) => A.ask(q, J, { today: '2027-01-04', tax: () => ({ year: 2026, profit: 100000, scorp }) }) || {};
  for (const q of ['should i be an s corp', 'when should i become an s corp', 'how much would an s corp save me', 'llc vs s corp', 'should i be an scorp or an llc']) { const a = at(q, { on: false, salary: 40000, save: 8175 }); eq([a.kind, a.value, a.head, a.rows[1].v], ['scorp', 8175, 'About $8,175 a year less tax', '$40,000.00'], q); }
  eq(at('should i be an s corp', { on: false, salary: 9000, save: 900 }).head, 'Not worth it yet'); eq(at('should i be an s corp', { on: false, salary: 9000, save: -50 }).head, 'Not worth it yet'); ok(/save nothing/.test(at('should i be an s corp', { on: false, salary: 9000, save: -50 }).line)); eq(at('should i be an s corp', { on: true, salary: 50000, save: 6000 }).head, 'About $6,000 a year');
  eq(['what is an llc', 'should i start an llc', 'what is an s corp', 'what is my upline'].map(q => [at(q).kind, at(q).head]), [['word', 'LLC'], ['word', 'LLC'], ['word', 'S corp'], ['word', 'Upline']]); ok(A.ask('should i be an s corp', J, { today: '2027-01-04' }).kind !== 'scorp', 'no tax figures, no claim');
  for (const q of ['can i hire my kids', 'can my son work for me', 'should i put my children on the payroll']) eq(at(q).kind, 'hirekids', q); for (const q of ['what happens to my residuals when i die', 'can i leave my book to my kids', 'are my commissions vested', 'who gets my book if i die']) { const a = at(q); eq([a.kind, a.rows[0].v], ['heirs', '$' + J.value.residual_annual.toLocaleString('en-US', { minimumFractionDigits: 2 })], q); }
  for (const q of ['how many kids do my clients have', 'who died', 'what is vesting']) ok(!['hirekids', 'heirs', 'scorp'].includes(at(q).kind), q);
}

console.log(`askbook: ${n} checks passed`);
