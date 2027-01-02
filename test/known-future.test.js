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
// the January after its first year (sold before October 15: that fall's own plan year, so the very next January).
function book(k) {
  let s = k.seed * 977; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, W = {}, made = []; let id = 0;
  const put = (d, it) => { const t = Date.parse(d + 'T00:00:00Z'), w = new Date(t + (3 - new Date(t).getUTCDay() + 7) % 7 * DAY).toISOString().slice(0, 10); (W[w] ||= []).push(it); return w; };
  for (let m = k.from || 0; m < 96; m++) {
    const cal = m % 12, up = Math.pow(1 + (k.grow || 0), m / 12);
    const sell = (x, product, carrier, first, monthly, start) => { const c = Math.floor(x) + (rnd() < x % 1 ? 1 : 0);
      for (let i = 0; i < c; i++) {
        const policy = 'P' + (++id), client = `SAMPLE${id}, ANN`, d = 1 + Math.floor(i * 27 / c), of = (section, payable) => ({ section, policy, client, product, carrier, payable, premium: 0, comm_pct: 0, agents: [] });
        const P = { sold: put(iso(m, d), of('advances', first)), monthly, pays: [] }; made.push(P);
        const from = typeof start === 'function' ? start(P.sold) : start, life = Math.floor(Math.log(1 - rnd()) / Math.log(Math.pow(k.keep, 1 / 12)));
        for (let j = from; j < Math.min(96, m + Math.max(1, life)); j++) P.pays.push(put(iso(j, d), of('commission', monthly))); P.life = Math.max(1, life);
        if (k.cb && P.life < 12 && m + P.life + 1 < 96) { const back = -Math.round(first * (12 - P.life) / 12 * 100) / 100; P.back = { on: put(iso(m + P.life + 1, d), of('chargebacks', back)), amount: -back }; }   // whoever left within the year: the unearned part goes back a month on
      } };
    if (k.ms) sell(k.ms * up, 'DEMO MEDICARE SUPP PLAN G', 'Aetna', 400, 22, m + 2);
    if (k.ma) sell(k.ma * up * (cal >= 9 ? 4 : 0.6), 'DEMO MEDADVANTAGE PPO', 'Humana', 600, 28, sold => 12 * (+sold.slice(0, 4) - 2023 + (sold.slice(5) >= '10-15' ? 2 : 1)));
  }
  const out = Object.keys(W).sort().map(date => { const items = W[date], sum = x => items.filter(i => i.section === x).reduce((t, i) => t + i.payable, 0), adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
    return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null, pay_period_net: adv + res + cb, advances_total: adv, residual_total: res, chargebacks_total: cb, pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items }; });
  out.made = made; return out;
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
    // the policies in the book on that day: what they pay next month and over the next 12 (Cash Flow, Book Value, the Pay calendar, Ask), and how many lasted 13 months
    if (day !== '2027-12-08') { const cf = S.value.cashflow, ym = x => `${x.year}-${String(x.month).padStart(2, '0')}`, had = all.made.filter(p => p.sold <= day), real = L => { const k = new Set(L.map(ym)); return had.reduce((s, p) => s + p.pays.filter(d => k.has(d.slice(0, 7))).length * p.monthly, 0); };
      const next = cf[0].amount / real(cf.slice(0, 1)) - 1, year1 = S.value.cashflow_total / real(cf) - 1; note('next month\'s residual', next); note('residual, the next 12 months', year1); ok(Math.abs(next) < 0.15 && Math.abs(year1) < 0.15, `${at}: ${(next * 100).toFixed(1)}% and ${(year1 * 100).toFixed(1)}%`);
      const N = S.paycal.totals.next_month; ok(N.key === ym(cf[0]) && Math.abs(N.expected - cf[0].amount) < 1, `${at}: the Pay calendar expects ${N.expected}, Cash Flow has ${cf[0].amount}`);
      const old = had.filter(p => Date.parse(day) - Date.parse(p.sold) >= 13 * 30.44 * DAY); if (old.length > 40) { const x = S.forecast.persistency.m13 - old.filter(p => p.life >= 13).length / old.length; note('13-month persistency', x); ok(Math.abs(x) < 0.08, `${at}: 13-month persistency ${(x * 100).toFixed(1)} points off`); } }
    // the years after it, as Projections draws them with nothing touched
    if (from !== 37) { const d = P.defaults, rows = projectFwd(P, { retention: d.retention, growth: d.growth, conversion: d.conversion, renewal: d.renewal_ratio, chargeback: d.chargeback_rate }, 2);
      for (const r of rows) { const x = r.total / paid(r.year) - 1; note(`Projections, ${r.year - P.current_year} ahead`, x); ok(Math.abs(x) < 0.25, `${at}: ${r.year} within 25%, not ${(x * 100).toFixed(1)}%`); } }
  }
}
for (const [k, v] of Object.entries(off)) { const a = avg(v), most = k.startsWith('the year') ? 0.05 : k.startsWith('13') ? 0.03 : /residual/.test(k) ? 0.06 : 0.08; console.log(`  ${k}: ${(a * 100).toFixed(1)}% off on average`); ok(a <= most, `${k}: within ${most * 100}% on average, not ${(a * 100).toFixed(1)}%`); }
// Book Value: what the members you have now renew for next year, and how many policies a month it takes to a book that pays so much
{ const R = { need: 0, sold: 0, pace: 0, real: 0, ma: 0, maReal: 0 };
  for (const K of [KINDS.steady, KINDS.mixed]) for (const from of [0, 24]) for (let i = 1; i <= 3; i++) { const all = book({ ...K, from, seed: i * 7919 + 13 });
    for (const [day, end, months] of [['2026-12-31', '2027-12-31', 12], ['2027-02-28', '2028-08-31', 18]]) { const S = buildSummary(JSON.parse(JSON.stringify(all.filter(r => r.date <= day))), { today: day }), real = all.filter(r => r.date.startsWith(end.slice(0, 7))).reduce((s, r) => s + r.residual_total, 0) * 12, G = Plan.reach(S.plan, real, months);
      ok(G.by === end.slice(0, 7) && G.none < G.pace && Math.abs(G.pace / real - 1) < 0.2, `${end}: ${G.pace} a year at the same pace, ${real} came`); R.need += G.need; R.sold += all.made.filter(p => p.sold > day && p.sold <= end).length / months; R.pace += G.pace; R.real += real;
      ok(Plan.reach(S.plan, G.pace, months).need > G.n * 0.99 && Plan.reach(S.plan, G.pace, months).need < G.n * 1.01 && Plan.reach(S.plan, G.none, months).need === 0 && Plan.reach(S.plan, G.pace * 1.5, months).when === null, 'at your pace it takes your pace; with nothing to gain, nothing');
      if (K.ma) { const y = String(+day.slice(0, 4) + 1); R.ma += S.value.ma_renewal.next_year_income; R.maReal += all.made.filter(p => p.sold <= day && p.monthly === 28).reduce((s, p) => s + p.pays.filter(d => d.startsWith(y)).length * 28, 0); ok(S.value.ma_renewal.next_year_income <= S.value.ma_renewal.next_year_income_full, 'some leave'); } } }
  const x = R.need / R.sold - 1, y = R.pace / R.real - 1, z = R.ma / R.maReal - 1; console.log(`  Book Value: policies it takes ${(x * 100).toFixed(1)}% off, the book at your pace ${(y * 100).toFixed(1)}%, next year's Medicare Advantage renewals ${(z * 100).toFixed(1)}%`); ok(Math.abs(x) < 0.1 && Math.abs(y) < 0.05 && Math.abs(z) < 0.08, `${x} ${y} ${z}`); }
// how many clients there were on a day gone by (Ask): a book cut off on that day tells it
{
  const Ask = require('../askbook.js'), on = (all, d) => { const r = all.filter(x => x.date <= d), J = buildSummary(r, { today: d }); J.plan = Plan.buildPlan(r, null, { today: d }); return J; }, NOW = '2026-06-30'; let worst = 0;
  for (const [kind, K] of Object.entries(KINDS)) { const all = book({ ...K, from: 0, seed: 1 }), J = on(all, NOW);
    for (const [q, d] of [['at the end of 2025', '2025-12-31'], ['in june 2025', '2025-06-30'], ['in march 2026', '2026-03-31']]) { const a = Ask.ask('how many clients did i have ' + q, J, { today: NOW }).value, b = Ask.ask('how many clients do i have', on(all, d), { today: d }).value; worst = Math.max(worst, Math.abs(a / b - 1)); ok(b > 50 && Math.abs(a / b - 1) < 0.05, `${kind}, ${q}: ${a} clients, and it was ${b}`); }
    const net = Ask.ask('net new clients this year', J, { today: NOW }); ok(net.value > 0 && +/to ([\d,]+) in a year/.exec(net.line)[1].replace(',', '') === Ask.ask('how many clients do i have', J, { today: NOW }).value, `${kind}: today's count is the one every page has`); }
  console.log(`clients on a day gone by: at most ${(worst * 100).toFixed(1)}% off`);
}
// Chargebacks to come (Chargeback watch, Forecast, Ask): the advances already paid that will still go back, over many books
{ const sum = { said: 0, truth: 0, n: 0, real: 0 };
  for (const K of [KINDS.steady, KINDS.mixed]) for (let i = 1; i <= 15; i++) { const all = book({ ...K, from: 24, seed: i * 7919 + 13, cb: true });
    for (const day of ['2026-12-31', '2027-09-15']) { const S = buildSummary(JSON.parse(JSON.stringify(all.filter(r => r.date <= day))), { today: day }), T = S.cbwatch.totals, due = all.made.filter(p => p.sold <= day && p.back && p.back.on > day);
      ok(S.forecast.predicted_chargebacks.next_window === T.expected && S.forecast.predicted_chargebacks.window_advances === T.at_risk, 'Forecast and Chargeback watch: one figure'); ok(T.expected < T.at_risk, 'never all that could go');
      sum.said += T.expected; sum.truth += due.reduce((s, p) => s + p.back.amount, 0); sum.n += T.count; sum.real += due.length; } }
  const x = sum.said / sum.truth - 1, y = sum.n / sum.real - 1; console.log(`  chargebacks to come: ${(x * 100).toFixed(1)}% off in dollars, ${(y * 100).toFixed(1)}% in policies, over 60 days in 30 books`); ok(Math.abs(x) < 0.15 && Math.abs(y) < 0.2, `chargebacks: ${x} ${y}`); }
console.log(`known-future: ${n} checks passed`);
