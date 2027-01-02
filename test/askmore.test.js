'use strict';
// More of what people ask (askbook.js): pay per client and per hour, a carrier that pays less, every client with one line more, a quarter against
// the same one a year before, and the ways of saying what it knew already. The same in Roost and HiStak. Every figure is worked out again here
// from the statements themselves. Synthetic names. Run: node test/askmore.test.js
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, near = (a, b, m, t = .02) => ok(Math.abs(a - b) <= t, `${m}: ${a}, ${b}`);
const A = require('../askbook.js'), SB = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = (process.env.BOOK_TEST_DAY || '2027-01-02').slice(0, 10);
const recs = SB.movedTo(DAY).filter(r => !r.pending), D = buildSummary(recs, Object.assign(SB.sampleConfig(), { today: DAY })), ask = (q, d = D) => A.ask(q, d, { today: DAY }) || { kind: 'nothing' }, L = D.clients.list, pols = L.flatMap(c => (c.detail || []).map(d => ({ ...d, client: c.client })));
const last = recs.reduce((m, r) => (r.date > m ? r.date : m), ''), Y = +last.slice(0, 4), add = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10), sum = (l, f) => l.reduce((s, x) => s + f(x), 0), same = (q, as) => { const a = ask(q), b = ask(as); ok(!['unsure', 'nothing'].includes(b.kind), as); eq([a.kind, a.value, a.head], [b.kind, b.value, b.head], `${q}: ${JSON.stringify(a).slice(0, 200)}`); };
const net = (from, to) => sum(D.series.filter(x => x.date >= from && x.date <= to), x => x.net);

// an average client, in a year: everybody a payment came from, counted on the statements
for (const y of [Y, Y - 1]) {
  const who = new Set(recs.filter(r => r.date.startsWith(String(y))).flatMap(r => r.items.filter(i => i.section !== 'chargebacks' && i.payable > 0 && i.policy).map(i => i.policy))), cl = new Set(pols.filter(p => who.has(p.policy)).map(p => p.client));
  const a = ask(`how much did i make per client in ${y}`); eq(a.kind, 'percli', JSON.stringify(a)); near(a.value * cl.size, net(`${y}-01-01`, `${y}-12-31`), `${y}, ${cl.size} clients`, cl.size * .006 + .01); eq(a.rows[1].v, String(cl.size));
}
same('average commission per client', `how much did i make per client in ${Y}`); same('my average income per client', `how much did i make per client in ${Y}`); eq(ask('what is my average commission per app').kind, 'perapp', 'an application is not a client');
for (const q of ['what is my effective hourly rate', 'my hourly rate', 'income per hour']) same(q, 'how much do i make per hour');
// a carrier that pays less, in words as well as in percent
for (const [q, as] of [['what happens if humana cuts commissions by half', 'what if humana cut commissions by 50%'], ['what if humana drops my pay by a third', 'what if humana cut commissions by 33%'], ['what if aetna lowers its residuals by 20%', 'what if aetna cut commissions by 20%']]) same(q, as);
// one line more for everybody
for (const [w, f] of [['dental', /^Dental/], ['hospital indemnity', /^Hospital/], ['life insurance', /^Life/]]) {
  const on = p => p.status === 'Yes' || p.unpaid, all = pols.filter(p => f.test(p.family)), own = new Set(all.filter(on).map(p => p.client)), open = L.filter(c => c.detail.some(on) && !own.has(c.client)).length, sold = all.filter(p => p.advances > 0), a = ask(`how much would i make if every client bought ${w}`), h = ask(`how much would i make if half my clients had ${w}`);
  eq(a.kind, 'ifall', `${w}: ${JSON.stringify(a)}`); ok(a.line.includes(`the ${open} clients without`), a.line); if (sold.length) { near(a.value, open * sum(sold, p => p.advances) / sold.length, w); near(h.value, Math.round(open / 2) * sum(sold, p => p.advances) / sold.length, 'half'); eq(/rough guess/.test(a.note), sold.length < 5); } }
same('what if my clients bought dental', 'how much would i make if every client bought dental'); eq(ask('how much would i make if every client bought medicare advantage').kind === 'ifall', false, 'a client has one Medicare plan');
// a quarter against the same one the year before, whatever the day
{ const q = Math.ceil(+last.slice(5, 7) / 3); for (const k of [1, 2, 3, 4]) { const y = k > q ? Y - 1 : Y, a = ask(`q${k} vs q${k} last year`); same(`q${k} vs q${k} last year`, `q${k} ${y} vs q${k} ${y - 1}`); ok(a.head !== 'The same', 'not against itself'); }
  same('what did i earn in the first quarter vs last year first quarter', 'q1 vs q1 last year'); same('first quarter vs first quarter last year', 'q1 vs q1 last year'); }
// said another way
for (const [q, as] of [['how much is a med supp worth to me over 5 years', 'what is a med supp client worth'], ['what licenses expire this year', 'when does my license expire'], ['who is waiting for approval', 'which apps are still pending'], ['what if uhc leaves the market', 'what if uhc stops paying'], ['how diversified am i', 'am i too dependent on one carrier'], ['is my book diversified', 'am i too dependent on one carrier'], ['if i sell 5 more med supps a month', 'what if i write 5 more med supps a month'], ['how much would 5 more med supps a month make', 'what if i write 5 more med supps a month'], ['who are my best clients to ask for referrals', 'who should i ask for referrals'], ['which clients should i cross sell', 'who can i cross sell']]) same(q, as);
eq(JSON.stringify(ask('how long until residuals cover my bills')), JSON.stringify(ask('when can i live off residuals')), 'the page works that one out'); eq(A.ask('how much should i put away from this check', D, { today: DAY, tax: y => (y ? null : { year: Y, total: 1000, rate: 30, aside: 31, paid: 0, saved: 0, next: null }) }).value, 31, 'as the page works it out');
// what already had an answer keeps it
for (const [q, k] of [['what if i lose humana', 'whatif'], ['how much did i make in q1', 'money'], ['who has no dental', 'without'], ['how much is a client worth', 'clientlife']]) eq(ask(q).kind, k, q);
console.log(`askmore: ${n} checks passed`);
