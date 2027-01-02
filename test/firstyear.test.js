'use strict';
// When a Medicare Advantage or Part D plan starts to pay residual (firstyear.js), and how long all of its first commission can
// be taken back: a plan sold in the fall starts on January 1, so its first year is the next one. One book, sold into through a
// whole year, is read on four days; the days are worked out again here from the calendar. Then a book whose fall sales pay
// sooner, which is believed over the rule. Made-up people only. The same file in Roost and HiStak. Run: node test/firstyear.test.js
const assert = require('assert');
const { firstYear, planYear } = require('../firstyear.js'), { rapidEnd } = require('../cbwatch.js'), { buildSummary, productFamily } = require('../aggregate.js'), { buildClientSummaries } = require('../clients.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10), ms = d => Date.parse(d + 'T00:00:00Z');
const MA = 'HUMANA MEDADVANTAGE PPO', PDP = 'WELLCARE PDP VALUE', SUPP = 'AETNA MEDICARE SUPP PLAN G', CAR = { [MA]: 'Humana', [PDP]: 'Wellcare', [SUPP]: 'Aetna' };
const item = (section, policy, product, payable) => ({ section, policy, client: 'TEST, ' + policy, product, carrier: CAR[product], premium: 0, comm_pct: 0, payable, agents: [] });
const mk = (date, items) => { const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0), adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null, pay_period_net: adv + res + cb, advances_total: adv, residual_total: res, chargebacks_total: cb, pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items }; };

// --- the rule by hand
{ const F = firstYear([], productFamily), d = (p, on) => F.due('Any', p, on);
  eq([d(MA, '2026-04-08'), d(MA, '2026-10-14'), d(MA, '2026-10-15'), d(MA, '2026-12-30'), d(MA, '2027-01-06'), d(PDP, '2026-11-04'), d(SUPP, '2026-11-04'), d(MA, null)],
    ['2027-01-01', '2027-01-01', '2028-01-01', '2028-01-01', '2028-01-01', '2028-01-01', null, null], 'the January after the first year; a fall sale\'s first year is the next one; other lines have none');
  eq([planYear('2026-10-14'), planYear('2026-10-15')], [2026, 2027], 'October 15 is the edge');
  eq([rapidEnd('Medicare Advantage', '2026-05-06'), rapidEnd('Medicare Advantage', '2026-11-11'), rapidEnd('Part D (PDP)', '2026-11-11'), rapidEnd('Med Supp', '2026-11-11')], ['2026-08-04', '2027-04-01', '2027-04-01', null], 'all of it can go back for three months from the plan\'s start'); }

// --- a book: one Medicare Advantage plan a week through 2024, 2025 and 2026, a Part D plan every second week, paid by the rule
const pols = [], recs = []; let id = 0; const quiet = new Set();
for (let t = ms('2024-01-03'), w = 0; t <= ms('2027-04-14'); t += 7 * DAY, w++) {
  const d = iso(t), items = [], sell = (product, pay) => { const p = { id: 'P' + (++id), product, d, from: `${(d.slice(5) >= '10-15' ? 2 : 1) + +d.slice(0, 4)}-01-01` }; pols.push(p); items.push(item('advances', p.id, product, pay)); };
  sell(MA, 600); if (w % 2) sell(PDP, 100); if (w % 4 === 0) sell(SUPP, 240);
  if (Math.ceil(+d.slice(8) / 7) === 2) for (const p of pols) { if (p.product === SUPP ? t - ms(p.d) > 40 * DAY : d >= p.from) items.push(item('commission', p.id, p.product, p.product === MA ? 25 : p.product === PDP ? 4 : 20)); }
  recs.push(mk(d, items));
}
const at = (through, today, cut) => buildSummary(JSON.parse(JSON.stringify(recs.filter(r => r.date <= through).map(r => cut ? { ...r, items: r.items.filter(i => !cut(i)) } : r))), { today: today || through });
const CMS = pols.filter(p => p.product !== SUPP), flat = (l, f) => l.filter(f).length;
for (const day of ['2026-12-30', '2027-01-06', '2027-03-10', '2027-04-14']) {
  const S = at(day), sold = CMS.filter(p => p.d <= day), year = +day.slice(0, 4), nextJan = `${year + 1}-01-01`, V = S.value;
  const paid = p => recs.some(r => r.date <= day && r.date >= p.from && Math.ceil(+r.date.slice(8) / 7) === 2);
  eq(S.retention.totals.lapsed, 0, `${day}: nobody left, so nobody is lost`);
  eq(S.carrier_check.by_kind.not_started.count, 0, `${day}: and no carrier owes a first renewal`);
  eq([V.new_ma_due, V.new_ma_this_year, V.new_ma_later], [flat(sold, p => p.from < nextJan && !paid(p)), flat(sold, p => p.from === nextJan), flat(sold, p => p.from > nextJan)], `${day}: who starts to renew now, next January and the one after`);
  const pay = p => (p.product === MA ? 25 : 4), wait = sold.filter(p => !paid(p));
  const supp = pols.filter(p => p.product === SUPP && p.d <= day && !recs.some(r => r.date <= day && r.items.some(i => i.policy === p.id && i.section === 'commission'))).length * 20, cmsOf = m => wait.filter(p => p.from <= `${m.year}-${String(m.month).padStart(2, '0')}-28`).reduce((s, p) => s + pay(p), 0);
  V.cashflow.forEach((m, i) => ok(i ? Math.abs(m.stepup - cmsOf(m) - supp) < 1 : m.stepup > cmsOf(m) - 1 && m.stepup < cmsOf(m) + supp + 1, `${day}: ${m.label} starts ${m.stepup}: theirs in their own January, the new Medigap plans', and nobody else's (nobody ever left this book)`));
  const risk = sold.filter(p => { const e = Math.max(ms(p.d), p.d.slice(5) >= '10-15' ? ms(`${+p.d.slice(0, 4) + 1}-01-01`) : 0) + 90 * DAY; p.until = iso(e); return p.until >= day; });
  eq([S.retention.totals.at_risk_count, S.retention.totals.at_risk_dollars], [risk.length, risk.reduce((s, p) => s + (p.product === MA ? 600 : 100), 0)], `${day}: whose whole commission can still go back`);
  eq(S.followups.items.filter(i => i.kind === 'ma_window').map(i => [i.policy, i.due, i.days_left]).sort(), risk.map(p => [p.id, p.until, Math.round((ms(p.until) - ms(day)) / DAY)]).sort(), `${day}: the same ones on Follow-ups, by the same day`);
  // the planner: what was sold and doesn't pay yet starts in its own January
  const B = S.plan, line = k => B.fams.find(f => f.k === k), start = ym => `${ym}-01`;
  for (const [k, prod] of [['ma', MA], ['pdp', PDP]]) { const want = {}; for (const p of wait) if (p.product === prod) { const ym = start(p.from.slice(0, 7)) < start(B.start) ? B.start : p.from.slice(0, 7); want[ym] = (want[ym] || 0) + 1; }
    eq(Object.fromEntries(line(k).pipeline.map(x => [x.at, x.n])), want, `${day}: the Income planner has them start then (${k})`); ok(line(k).jan, '... and what is still to be sold by the same rule'); }
}
// Ask the client's page: when it starts
{ const S = at('2026-12-30'), p = pols.filter(x => x.product === MA && x.d >= '2026-11-01')[0], h = JSON.stringify(S.clients.list ? S.client_history || S.clients : S); ok(h.includes('"2028-01"') , 'a client sold in November reads "residual starts in January 2028"'); void p; }
// one that should have started and didn't: lost after the two months, and on the carrier's list
{ const p = pols.find(x => x.product === MA && x.d >= '2025-11-01'), S = at('2027-03-10', null, i => i.policy === p.id && i.section === 'commission'), one = S.carrier_check.carriers.flatMap(c => c.items).find(i => i.policy === p.id);
  eq([S.retention.totals.lapsed, one && one.kind, one && one.due], [1, 'not_started', '2027-01-01'], 'a fall 2025 plan with no renewal by March 2027 is lost, and asked about'); ok(/first year is 2026, so Medicare Advantage residual starts in January 2027/.test(one.why), one.why);
  const T = at('2026-06-10', null, i => i.policy === p.id && i.section === 'commission'); eq([T.retention.totals.lapsed, T.carrier_check.total.count], [0, 0], '... and nobody asks in its first year'); }
// Part D in its first year is a client in force, not a question mark
{ const C = buildClientSummaries(recs.filter(r => r.date <= '2026-12-30')), p = pols.find(x => x.product === PDP && x.d >= '2026-03-01'); eq(C['TEST, ' + p.id][p.id].residual_status, 'Yes', 'a Part D plan sold in spring is in force before its first renewal'); }

// --- a book whose fall sales pay from the next January on: the statements are right
{ const soon = recs.filter(r => r.date <= '2027-03-10').map(r => ({ ...r, items: r.items.filter(i => i.section !== 'commission') }));
  for (const r of soon) if (Math.ceil(+r.date.slice(8) / 7) === 2) for (const p of CMS) if (+r.date.slice(0, 4) > +p.d.slice(0, 4) && p.d <= r.date) r.items.push(item('commission', p.id, p.product, p.product === MA ? 25 : 4));
  const F = firstYear(soon, productFamily); eq([F.due('Humana', MA, '2026-11-11'), F.due('Somebody New', MA, '2026-11-11'), F.early('Humana', 'Medicare Advantage')], ['2027-01-01', '2027-01-01', true], 'their fall sales renew the very next January, at a new carrier too');
  const S = buildSummary(soon.filter(r => r.date <= '2026-12-30'), { today: '2026-12-30' }); eq([S.value.new_ma_later, S.value.new_ma_this_year], [0, CMS.filter(p => p.d >= '2026-01-01' && p.d <= '2026-12-30').length], '... so all of 2026 steps up in January 2027');
  const two = recs.slice(0, 60).map(r => ({ ...r, items: r.items.filter(i => i.section !== 'commission') })); eq(firstYear(two, productFamily).early('Humana', 'Medicare Advantage'), false, 'with nothing paid either way, the rule holds'); }

console.log(`firstyear: ${n} checks passed`);
