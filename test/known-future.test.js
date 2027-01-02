'use strict';
// Forecast, Goals, the Income planner and Projections against the truth: made-up books that go on for three more years. Each is
// cut off on a day, the app says what the year and the next ones will pay, and the rest of the book tells what they paid.
// The same file in Roost and HiStak (test/parity.test.js). Synthetic records only (no PII). Run: node test/known-future.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const { buildSummary } = require('../aggregate.js');
const Plan = require('../plan.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const page = fs.readFileSync(path.join(__dirname, '..', fs.existsSync(path.join(__dirname, '..', 'app.js')) ? 'app.js' : 'index.html'), 'utf8');
const grab = (from, to) => { const i = page.indexOf(from), j = page.indexOf(to, i); assert.ok(i > 0 && j > i, from); return page.slice(i, j); };
const { projectFwd, paceAhead } = new Function(grab('function projectFwd(', 'function renderProjections(') + grab('function paceAhead(', 'function goalPicks(') + 'return { projectFwd, paceAhead };')();

const DAY = 864e5, iso = (m, d) => new Date(Date.UTC(2023, m, d)).toISOString().slice(0, 10);
// Weekly statements from month `from` (0 is January 2023) to December 2030. ms, ma: policies a month; keep: how many stay a year;
// grow: how many more are sold each year. Medicare Advantage is sold seven times as much in the fall and paid at once; it renews from
// the January after its first year.
function book(k) {
  let s = k.seed * 977; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, W = {}; let id = 0;
  const put = (d, it) => { const t = Date.parse(d + 'T00:00:00Z'), w = new Date(t + (3 - new Date(t).getUTCDay() + 7) % 7 * DAY).toISOString().slice(0, 10); (W[w] ||= []).push(it); };
  for (let m = k.from || 0; m < 96; m++) {
    const cal = m % 12, up = Math.pow(1 + (k.grow || 0), m / 12);
    const sell = (x, product, carrier, first, monthly, start) => { const c = Math.floor(x) + (rnd() < x % 1 ? 1 : 0);
      for (let i = 0; i < c; i++) {
        const policy = 'P' + (++id), client = `SAMPLE${id}, ANN`, d = 1 + Math.floor(i * 27 / c), of = (section, payable) => ({ section, policy, client, product, carrier, payable, premium: 0, comm_pct: 0, agents: [] });
        put(iso(m, d), of('advances', first));
        const life = Math.floor(Math.log(1 - rnd()) / Math.log(Math.pow(k.keep, 1 / 12)));
        for (let j = start; j < Math.min(96, m + Math.max(1, life)); j++) put(iso(j, d), of('commission', monthly));
      } };
    if (k.ms) sell(k.ms * up, 'DEMO MEDICARE SUPP PLAN G', 'Aetna', 400, 22, m + 2);
    if (k.ma) sell(k.ma * up * (cal >= 9 ? 4 : 0.6), 'DEMO MEDADVANTAGE PPO', 'Humana', 600, 28, m + 12 - cal + (cal >= 9 ? 12 : 0));
  }
  return Object.keys(W).sort().map(date => { const items = W[date], sum = x => items.filter(i => i.section === x).reduce((t, i) => t + i.payable, 0), adv = sum('advances'), res = sum('commission');
    return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null, pay_period_net: adv + res, advances_total: adv, residual_total: res, chargebacks_total: 0, pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items }; });
}
const KINDS = { steady: { ms: 6, keep: 0.9 }, mixed: { ms: 3, ma: 4, keep: 0.88 }, growing: { ms: 3, ma: 4, keep: 0.88, grow: 0.08 } };
const AGES = { 'four years old': 0, 'two years old': 24, 'ten months old': 37 };
const off = {}, note = (k, v) => (off[k] ||= []).push(v), avg = a => a.reduce((s, v) => s + Math.abs(v), 0) / a.length;
for (const [kind, K] of Object.entries(KINDS)) for (const [age, from] of Object.entries(AGES)) for (const seed of [1, 2]) {
  const all = book({ ...K, from, seed }), paid = y => all.filter(r => r.year === y).reduce((s, r) => s + r.pay_period_net, 0);
  for (const day of ['2026-12-31', '2027-01-15', '2027-03-10', '2027-06-30', '2027-09-15', '2027-12-08']) {
    if (day < '2027-01-15' && from === 37) continue;                    // ten months old by then, and not before
    const S = buildSummary(JSON.parse(JSON.stringify(all.filter(r => r.date <= day))), { today: day }), P = S.projections, at = `${kind}, ${age}, ${day}`;
    // the year: before its first statement as the planner has it, then as Forecast, Goals and Taxes have it; the same planner figure either way
    const year = day < '2027' ? paceAhead(S, Plan).pace : P.net_annual, e = year / paid(2027) - 1;
    note(`the year, ${day.slice(0, 7)}`, e); ok(Math.abs(e) < 0.12, `${at}: 2027 within 12%, not ${(e * 100).toFixed(1)}%`);
    if (day > '2027' && day < '2027-12') { const A = paceAhead(S, Plan); ok(Math.abs(A.pace - P.net_annual) < 1, `${at}: Forecast says ${P.net_annual}, the planner ${A.pace}`); }
    // the years after it, as Projections draws them with nothing touched
    if (from !== 37) { const d = P.defaults, rows = projectFwd(P, { retention: d.retention, growth: d.growth, conversion: d.conversion, renewal: d.renewal_ratio, chargeback: d.chargeback_rate }, 2);
      for (const r of rows) { const x = r.total / paid(r.year) - 1; note(`Projections, ${r.year - P.current_year} ahead`, x); ok(Math.abs(x) < 0.25, `${at}: ${r.year} within 25%, not ${(x * 100).toFixed(1)}%`); } }
  }
}
for (const [k, v] of Object.entries(off)) { const a = avg(v), most = k.startsWith('the year') ? 0.05 : 0.08; console.log(`  ${k}: ${(a * 100).toFixed(1)}% off on average`); ok(a <= most, `${k}: within ${most * 100}% on average, not ${(a * 100).toFixed(1)}%`); }
// how many clients there were on a day gone by (Ask): a book cut off on that day tells it
{
  const Ask = require('../askbook.js'), on = (all, d) => { const r = all.filter(x => x.date <= d), J = buildSummary(r, { today: d }); J.plan = Plan.buildPlan(r, null, { today: d }); return J; }, NOW = '2026-06-30'; let worst = 0;
  for (const [kind, K] of Object.entries(KINDS)) { const all = book({ ...K, from: 0, seed: 1 }), J = on(all, NOW);
    for (const [q, d] of [['at the end of 2025', '2025-12-31'], ['in june 2025', '2025-06-30'], ['in march 2026', '2026-03-31']]) { const a = Ask.ask('how many clients did i have ' + q, J, { today: NOW }).value, b = Ask.ask('how many clients do i have', on(all, d), { today: d }).value; worst = Math.max(worst, Math.abs(a / b - 1)); ok(b > 50 && Math.abs(a / b - 1) < 0.05, `${kind}, ${q}: ${a} clients, and it was ${b}`); }
    const net = Ask.ask('net new clients this year', J, { today: NOW }); ok(net.value > 0 && +/to ([\d,]+) in a year/.exec(net.line)[1].replace(',', '') === Ask.ask('how many clients do i have', J, { today: NOW }).value, `${kind}: today's count is the one every page has`); }
  console.log(`clients on a day gone by: at most ${(worst * 100).toFixed(1)}% off`);
}
console.log(`known-future: ${n} checks passed`);
