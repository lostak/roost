'use strict';
// Two things asked at once ("who has a birthday next week and no dental"), shares, how many of one against another, and the words people really type
// (askbook.js bothAsk and SAID), the same in Roost and HiStak. Every list is found again from the clients themselves. Synthetic names.
// Run: node test/asktwo.test.js
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const A = require('../askbook.js'), SB = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = (process.env.BOOK_TEST_DAY || '2027-01-02').slice(0, 10);
const D = buildSummary(SB.movedTo(DAY).filter(r => !r.pending), Object.assign(SB.sampleConfig(), { today: DAY })), ask = (q, d = D) => A.ask(q, d, { today: DAY }) || { kind: 'nothing' };
const L = D.clients.list, T = Object.fromEntries(D.touch.clients.map(c => [c.client, c])), has = (c, f) => (c.detail || []).some(d => d.status === 'Yes' && f.test(d.family)), on = c => has(c, /./), who = f => L.filter(f).map(c => c.client).sort();
const MA = /^Medicare Advantage$/, MS = /^Med Supp$/, PD = /^Part D/, DV = /^Dental/, HO = /^Hospital/, LI = /^Life/, day = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
// everybody on an answer, by asking for each client in turn whether the answer's own list (the first eight) is right and the number is
const same = (q, want, kind = 'both') => { const a = ask(q); eq(a.kind, kind, `${q}: ${JSON.stringify(a)}`); eq(a.value, want.length, `${q}: ${want.length} in the book`); eq(a.head, want.length ? `${want.length} client${want.length === 1 ? '' : 's'}` : 'Nobody', q); eq(a.rows.length, Math.min(8, want.length), q); ok(a.rows.every(r => want.includes(r.client)) && new Set(a.rows.map(r => r.client)).size === a.rows.length, `${q}: ${a.rows.map(r => r.client)}`); eq(a.client || null, want.length === 1 ? want[0] : null); return a; };

// who has one thing and not the other, in several ways of saying it
const month = (k => `${+DAY.slice(0, 4) + (k > 12 ? 1 : 0)}-${String(k > 12 ? 1 : k).padStart(2, '0')}`)(+DAY.slice(5, 7) + 1), born = c => (T[c.client] || {}).b || '', nextM = c => born(c).slice(0, 2) === month.slice(5);
{ const want = who(c => nextM(c) && on(c) && !has(c, DV)); ok(want.length > 1, 'the sample has some'); for (const q of ['who has a birthday next month and no dental', 'birthdays next month without dental', 'who has a birthday next month but doesn’t have dental', 'clients without dental who have a birthday next month']) same(q, want); }
same('birthdays next month with med supp', who(c => nextM(c) && has(c, MS))); same('who has a birthday next month and a mapd', who(c => nextM(c) && has(c, MA))); same('med supp clients who have a birthday next month', who(c => nextM(c) && has(c, MS)));
{ const all = ask('who hasn’t heard from me in 6 months'), a = ask('clients without dental who haven’t heard from me in 6 months'); eq(a.kind, 'both'); ok(a.value > 0 && a.value <= all.value && a.rows.every(r => (T[r.client].last_touch || '') < day(DAY, -150)), JSON.stringify(a)); ok(a.note.includes(`${all.head}: `) && a.note.includes('no Dental and Vision policy'), a.note); }
{ const y = D.years[D.years.length - 1].year, fresh = ask(`new clients in ${y}`), a = ask(`new clients in ${y} without life`), b = ask(`new clients in ${y} with life`); eq(a.kind, 'both'); ok(a.value > 0 && a.value <= fresh.value); eq(b.kind, 'both'); ok(a.value + b.value <= fresh.value, 'the ones who left are in neither'); ok(a.note.startsWith(fresh.head + ': '), a.note); }
// three at once goes by the pairs that are lists, and nothing is made up where a half isn't one
same('medicare advantage clients with no hospital indemnity who have a birthday next month', who(c => nextM(c) && has(c, MA) && !has(c, HO)));
for (const q of ['who has a birthday next week and a red car', 'who lives on a farm and no dental', 'how much did i make and who left', 'what is my book worth and no dental', 'clients with plan g paying over 200']) ok(['unsure', 'nothing'].includes(ask(q).kind) || ask(q).kind !== 'both', `${q}: ${ask(q).kind}`);
// what already had an answer keeps it
eq(ask('clients with mapd and dental').kind, 'clients'); eq(ask('who has medicare advantage but no hospital indemnity').kind, 'without'); eq(ask('how much did i make from humana and aetna').kind === 'both', false); eq(ask('who bought two or more policies').rows.length, 8, 'a list shows eight again');

// a share of the clients
const all = who(on).length, pc = k => `${Math.round(100 * k / all)}%`;
for (const [q, f] of [['what percentage of my clients have both mapd and dental', c => has(c, MA) && has(c, DV)], ['what percent of my clients have a mapd', c => has(c, MA)], ['what share of my clients have med supp', c => has(c, MS)], ['what percentage of my clients don’t have dental', c => on(c) && !has(c, DV)], ['what percent of my clients have no life', c => on(c) && !has(c, LI)]]) { const k = who(f).length, a = ask(q); eq([a.head, a.value], [pc(k), Math.round(100 * k / all)], q); ok(/^share(?:have)?$/.test(a.kind), a.kind); if (a.kind === 'sharehave') ok(a.line.startsWith(`${k} client${k === 1 ? '' : 's'} of ${all}: `), a.line); }
// one line against another, counted
const pols = f => L.reduce((s, c) => s + (c.detail || []).filter(d => d.status === 'Yes' && f.test(d.family)).length, 0);
for (const [q, x, y] of [['how many med supp vs ma', MS, MA], ['how many part d vs mapd policies', PD, MA], ['do i have more med supp or part d', MS, PD], ['compare med supp and dental policies', MS, DV]]) { const a = ask(q), [i, j] = [pols(x), pols(y)]; eq([a.kind, a.value], ['countvs', Math.abs(i - j)], `${q}: ${JSON.stringify(a)}`); ok(i === j ? a.head === 'The same' : a.head.startsWith(`${Math.abs(i - j)} more `), a.head); eq(a.rows.map(r => parseInt(r.v, 10)), [Math.max(i, j), Math.min(i, j)]); }
ok(ask('do i make more from med supp or ma').kind !== 'countvs', 'money is another question');

// the same question in the words people type: each reads as one that had an answer before
const C = [...new Set(L.flatMap(c => c.carriers))].find(c => /aetna/i.test(c)) ? 'aetna' : 'humana';
for (const [l, plain, kind] of [
  [[`what would happen if ${C} dropped me`, `what if ${C} terminates me`, `what happens if ${C} cuts my contract`], `what if i lose ${C}`, 'whatif'], [['why did my check go down', 'why was my last check so low', 'why was last week so low', 'why is my check so low'], 'why is my check smaller', 'whycheck'],
  [['what is pending', 'what’s pending', 'whats still pending'], 'pending applications', 'apps'], [['how many clients have i added this year', 'how many clients did i sign up this year'], 'how many new clients this year', 'newclients'],
  [['how much is left to earn on my advances', 'how much of my advances could still be charged back', 'how much of my advances are still unearned'], 'unearned advances', 'risk'], [['what are my numbers', 'show me my stats', 'give me my numbers for this year'], 'summary of this year', 'recap'],
  [['which carriers stopped paying commission', 'which companies pay no commissions', 'what carriers don’t pay commissions'], 'which lines pay nothing', 'nopay'], [['how many more policies than last year', 'how many more sales than last year'], 'how many more policies did i write than last year', 'versus'],
  [['how many clients did i lose to death', 'how many clients have died', 'which clients passed away'], 'who passed away', 'died'], [['who needs a review this month', 'who should get an annual review', 'who is up for review'], 'who is due for a review', 'reviews'],
  [['which policies were charged back last month', 'which clients got charged back last month'], 'who was charged back last month', 'cbcount'], [['what’s my biggest client worth', 'what is my best client worth to me'], 'who is my biggest client', 'top'], [['how many clients did i sell two or more policies to', 'how many people did i sell more than one plan to'], 'who bought two or more policies', 'boughtmany'],
  [['is now a good time to sell my book', 'when should i sell my book', 'is it time to sell my agency'], 'should i sell my book', 'worth'], [['list clients in 80202', 'my clients in zip 80202', 'who do i have in 80202'], 'who lives in 80202', 'town'],
]) { const a = ask(plain); if (kind !== 'reviews' || a.kind !== 'unsure') eq(a.kind, kind, `${plain}: ${JSON.stringify(a)}`); for (const q of l) { const b = ask(q); if (q === 'who is up for review' && b.kind === 'unsure') continue; eq(b, a, q); } }
// somebody at that ZIP code is found, and a ZIP code nobody lives in says so
{ const E = JSON.parse(JSON.stringify(D)), c = E.touch.clients[3]; for (const x of E.touch.clients) x.addr = null; c.addr = '12 Example St, Denver, CO 80202'; const a = ask('list clients in 80202', E); eq([a.kind, a.value, a.rows.map(r => r.client)], ['town', 1, [c.client]]); const b = ask('clients in 99501', E); eq([b.kind, b.value, b.head], ['town', 0, 'Nobody']); ok(b.line.includes('99501')); }
// "how can I make more money" in other words needs the page's own list
{ const plays = () => [{ title: '10 clients without life cover', worth: 640.4, why: 'The one you sold paid $640.' }], q = t => A.ask(t, D, { today: DAY, plays }); const a = q('how can i make more money'); eq(a.kind, 'plays'); for (const t of ['what’s the easiest sale i can make', 'who should i cross sell first', 'best opportunity right now']) eq(q(t), a, t); }

// what a page for the client is called, in many words
for (const q of ['print a medication list', 'get a list of their drugs', 'print a drug list for a client', 'collect prescriptions', 'print an intake form', 'ask for their doctors and prescriptions']) eq(A.ask('how do i ' + q, D, { today: DAY, has: () => true }).head, 'A page for them to fill in', q);
for (const q of ['print a coverage summary for a client', 'give a client a coverage page', 'print plan summary']) eq(A.ask('how do i ' + q, D, { today: DAY, has: () => true }).head, 'Their coverage on a page', q);
// a client and next year's plans: what Medicare lets one say (42 CFR 422.2263 and .2264)
for (const q of ['can i call a client about switching', 'can i call my clients about changing plans', 'may i tell my clients that they can switch', 'is it ok to email my clients about a new plan']) { const a = ask(q); eq([a.kind, a.head], ['rule', 'In the fall, yes'], q); ok(/October 1/.test(a.line) && /January 1 to March 31/.test(a.line) && /they have to ask/.test(a.line)); }
console.log(`asktwo: ${n} checks passed`);
