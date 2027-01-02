'use strict';
// The turn of the year: the first statement of January must not make a healthy book look like it fell apart, and
// anything counted in days or weeks left runs on today's date, not the newest statement's. The same file in Roost and
// HiStak (test/parity.test.js). Synthetic records only (no PII). Run: node test/year-turn.test.js
const assert = require('assert');
const { buildSummary } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const near = (a, b, tol, m) => { assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} is not within ${tol} of ${b}`); n++; };

const MA = 'HUMANA MEDADVANTAGE PPO', SUPP = 'AETNA MEDICARE SUPP PLAN G', ANN = 'ATHENE PERF ELITE 10';
const CAR = { [MA]: 'Humana', [SUPP]: 'Aetna', [ANN]: 'Athene' };
const item = (section, policy, client, product, payable) =>
  ({ section, policy, client, product, carrier: CAR[product], premium: 0, comm_pct: 0, payable, agents: [{ name: 'JANE AGENT', level: 100 }] });
const mk = (date, items) => {
  const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null,
    pay_period_net: adv + res + cb, advances_total: adv, residual_total: res, chargebacks_total: cb, pending_total: 0,
    ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items };
};
const DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10), ms = d => Date.parse(d + 'T00:00:00Z');

// A steady book, weekly from January 2024 to December 2026: every week one Med Supp (pays $240, then $20 a month from two
// months on) and one Medicare Advantage (pays $300, then $25 a month from the January after, on the month's second
// statement: Humana isn't on the first one). One annuity a month ($2,000 once, never a renewal). Nobody leaves.
const pols = [], recs = [];
let id = 0;
for (let t = ms('2024-01-03'); t <= ms('2026-12-30'); t += 7 * DAY) {
  const d = iso(t), items = [], dom = +d.slice(8), wk = Math.ceil(dom / 7);
  const sell = (product, pay) => { const p = { id: 'P' + (++id), client: `TEST, CLIENT${id}`, product, wrote: d }; pols.push(p); items.push(item('advances', p.id, p.client, product, pay)); };
  sell(SUPP, 240); sell(MA, 300); if (wk === 1) sell(ANN, 2000);
  for (const p of pols) {
    if (p.product === SUPP && t - ms(p.wrote) >= 56 * DAY && wk === 1) items.push(item('commission', p.id, p.client, SUPP, 20));
    if (p.product === MA && +d.slice(0, 4) > +p.wrote.slice(0, 4) && wk === 2) items.push(item('commission', p.id, p.client, MA, 25));
  }
  recs.push(mk(d, items));
}
const at = (through, today) => buildSummary(JSON.parse(JSON.stringify(recs.filter(r => r.date <= through))), { today: today || through });
const before = at('2025-12-31'), first = at('2026-01-07'), second = at('2026-01-14'), march = at('2026-03-11');

// ---- last year's Medicare Advantage isn't lapsed because January's first payment hasn't come yet ----
const lapsed = s => s.retention.totals.lapsed;
eq([lapsed(before), lapsed(first), lapsed(second)], [0, 0, 0], 'nobody left, so nobody is lapsed on either side of New Year');
eq(first.retention.totals.persistency, 1, 'persistency holds on the first statement of January');
eq(first.lapses.lapses.length, 0, '... and no lapse to work');
// one that never starts paying does show, once its two months are up
{ const quiet = pols.find(p => p.product === MA && p.wrote > '2025-06-01').id;
  const cut = (through) => buildSummary(JSON.parse(JSON.stringify(recs.filter(r => r.date <= through)))
    .map(r => ({ ...r, items: r.items.filter(i => !(i.policy === quiet && i.section === 'commission')) })), { today: through });
  const st = s => s.clients.list.flatMap(c => c.policies || []).find(p => p.policy === quiet) || {};
  eq(cut('2026-01-07').retention.totals.lapsed, 0, 'a policy that has not started is given until March');
  eq(cut('2026-03-11').retention.totals.lapsed, 1, '... and counts as lapsed after that'); void st; }

// ---- the projections carry over New Year ----
const P = s => s.projections;
near(P(first).newbiz_annual / P(before).newbiz_annual, 1, 0.12, 'new business on Jan 7 is close to Dec 31\'s');
// the year on Forecast is what the year turns out to pay (more than the last one: every January a year of plans starts to renew), on any day of it
{ const year = recs.filter(r => r.year === 2026).reduce((s, r) => s + r.pay_period_net, 0), last = P(before).net_annual; ok(year > 1.2 * last, `2026 pays ${year}, 2025 paid ${last}`);
  for (const d of ['2026-01-07', '2026-01-14', '2026-02-18', '2026-03-11', '2026-05-20', '2026-08-26', '2026-10-14', '2026-11-25', '2026-12-16']) near(P(at(d)).net_annual / year, 1, 0.05, `the year as seen on ${d}`); }
for (const k of ['retention', 'growth', 'conversion', 'renewal_ratio']) near(P(first).defaults[k], P(before).defaults[k], 0.05, `the ${k} assumption doesn't jump on Jan 7`);
near(P(before).observed.growth, 0, 0.05, 'steady selling is no growth (a monthly annuity can fall either side of the edge)');
eq(P(before).growth_yoy.weeks, 52, '... measured over the last 52 weeks and the 52 before');
eq(P(before).growth_yoy.to, recs.filter(r => r.date <= '2025-12-31' && ms('2025-12-31') - ms(r.date) < 364 * DAY).reduce((s, r) => s + r.advances_total, 0), '... with exactly their new business');
eq([P(before).observed.retention_count, P(first).observed.retention_count], [1, 1], 'everyone paying a year ago still pays');
near(P(before).observed.retention_dollar, 1, 0.01, '... the same amount');
ok(P(march).observed.retention_dollar <= 1.01, 'kept dollars never read as growth when nobody pays more');
// a year's pace counts the days gone, not whole months: on Jul 2 half the year is in
{ const jul = at('2025-07-02'); near(jul.projections.elapsed_new, 0.53, 0.03, 'half a steady year (and seven of its twelve annuities) is in by Jul 2');
  near(jul.projections.newbiz_annual, 52 * 540 + 24000, 4000, '... so the year projects to what it came to (July\'s annuity is in on the 2nd already, and a pace knows no day)'); }

// ---- an annuity's one-time commission doesn't become residual ----
{ const yr = recs.filter(r => r.date <= '2025-12-31' && ms('2025-12-31') - ms(r.date) < 364 * DAY).flatMap(r => r.items).filter(i => i.section === 'advances');
  const sum = p => yr.filter(i => i.product === p).reduce((s, i) => s + i.payable, 0);
  const want = (sum(SUPP) * (20 * 12 / 240) + sum(MA) * (25 * 12 / 300)) / (sum(SUPP) + sum(MA) + sum(ANN));
  near(P(before).observed.renewal_ratio, want, 0.011, 'a year of renewals per dollar of new business counts the annuities as none'); }

// ---- new Medicare Advantage members' first January ----
const V = s => s.value;
const wrote25 = pols.filter(p => p.product === MA && p.wrote.startsWith('2025')).length;
eq([V(before).new_ma_this_year, V(before).new_ma_due], [wrote25, 0], 'Dec 31: this year\'s members start in January');
eq([V(first).new_ma_this_year, V(first).new_ma_due], [1, wrote25], 'Jan 7: last year\'s are due now, one is new this year');
eq([V(second).new_ma_this_year, V(second).new_ma_due], [2, 0], 'Jan 14: they are paying, so they are in the run-rate and not counted twice');
near(V(before).ma_step_up_monthly / wrote25, 25, 1, 'each adds what a member pays a month, $25');
{ const cf = V(before).cashflow, waiting = pols.filter(p => p.product === SUPP && p.wrote <= '2025-12-31' && p.wrote > '2025-11-15').length * 20;   // the Medigap plans sold last begin in the weeks after
  ok(cf[0].stepup >= wrote25 * 25 * 0.97 && cf[11].stepup - cf[0].stepup <= waiting, `the step-up starts with January: ${cf[0].stepup}, then the newest Medigap plans: ${cf[11].stepup}`); }
{ const up = V(first).cashflow[0].stepup, newest = pols.filter(p => p.product === SUPP && p.wrote <= '2026-01-07' && p.wrote > '2025-11-15').length * 20; ok(up >= wrote25 * 25 - wrote25 && up <= wrote25 * 25 + newest + 1, `Jan 7: next month has last year's members in it, and the newest Medigap plans: ${up}`); }
near(V(before).ma_renewal.per_member_annual, 300, 12, 'a member renews at $300 a year, however long the book\'s history');

// ---- days left run on today's date ----
{ const late = at('2025-12-31', '2026-01-20'), F = late.followups.items.filter(i => i.kind === 'ma_window');
  ok(F.length > 0 && F.every(i => i.days_left === Math.round((ms(i.due) - ms('2026-01-20')) / DAY) && i.days_left >= 0), 'the 90-day windows count from today, and none that has passed is listed');
  eq(late.retention.totals.at_risk_count, F.length, 'Retention counts the same members');
  ok(late.retention.at_risk.every(r => r.days_ago === Math.round((ms('2026-01-20') - ms(r.written)) / DAY)), '... written as many days ago as it is today');
  const c = late.convention.window, left = d => at('2025-12-31', d).convention.days_left;
  const mid = iso(ms(c.end) - 30 * DAY);
  if (mid > '2025-12-31') eq(left(mid), 30, 'the convention window has 30 days left 30 days before it ends, whenever the last statement was');
  const next = at('2025-12-31', iso(ms(c.end) + DAY)).convention; eq([left(c.end), next.last.days_left, next.window.start], [0, 0, iso(ms(c.end) + DAY)], '... and none on its last day: the next one opens the day after'); }

// ---- the new year's goal and costs can be entered before its first statement ----
{ const G = (through, today) => { const s = at(through, today); return [s.goals.current_year, s.goals.now_year, s.goals.years, s.expenses.years]; };
  eq(G('2025-12-31', '2026-01-02'), [2025, 2026, [2024, 2025, 2026], [2024, 2025, 2026]], 'Jan 2, before the first statement: 2026 is there to pick');
  eq(G('2025-11-05', '2025-11-06'), [2025, 2025, [2024, 2025, 2026], [2024, 2025]], 'from November next year\'s goal can be set');
  eq(G('2025-10-01', '2025-10-02'), [2025, 2025, [2024, 2025], [2024, 2025]], 'before that, only the years so far'); }

// ---- a finished year reads as finished ----
{ const band = (through, today) => { const s = at(through, today), b = s.forecast.projection_band; return [b.base, b.low, b.high, s.projections.net_ytd, b.spread_pct]; };
  const mid = band('2025-06-30', '2025-07-01'), late = band('2025-11-30', '2025-12-01'), end = band('2025-12-31', '2026-01-05');
  ok(mid[1] >= mid[3] - 0.01 && mid[2] > mid[0] && mid[0] > mid[1], 'mid-year: a range around the projection, never under what is already paid');
  ok(late[2] - late[1] < mid[2] - mid[1], 'by December it is narrower: less of the year can still differ');
  near(end[1], end[0], 0.01 * Math.abs(end[0]) + 1, 'all of 2025 in: the low end is what it paid');
  near(end[2], end[0], 0.01 * Math.abs(end[0]) + 1, '... and so is the high end');
  eq(end[4], 0, '... plus or minus nothing'); }

const SRC = (fs => { const dir = require('path').join(__dirname, '..'); return ['app.js', 'index.html'].map(f => dir + '/' + f).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).join('\n'); })(require('fs'));
const fnSrc = name => SRC.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
// a finished year: a look back once its last statements are in, each period measured whole
{ const line = n => { const m = SRC.match(new RegExp('^const ' + n + '=.*$', 'm')); return m[0]; };
  const done = (stmt, today, year) => new Function('isoToday', 'Date', fnSrc('dayInfo') + ';' + line('goalYearDone') + '\n; return (s, y) => goalYearDone([1], dayInfo(s, y), y);')(() => today,
    Object.assign(function () { return { getFullYear: () => Number(today.slice(0, 4)) }; }, { UTC: Date.UTC, parse: Date.parse }))(stmt, year);
  eq([done('2026-12-30', '2026-12-31', 2026), done('2026-12-16', '2027-01-02', 2026), done('2026-12-30', '2027-01-02', 2026), done('2025-11-12', '2027-01-02', 2025)].join(), 'false,false,true,true',
    'finished: over, with its last statements in; an older year is finished whatever its last statement');
  const seen = {}, els = q => seen[q] = seen[q] || { innerHTML: '' };
  const INS = new Function('$', 'fmt0', 'DATA', 'weeksText', 'const goalFresh = () => null;' + fnSrc('goalAvgApp') + fnSrc('goalToWrite') + fnSrc('goalInsights') + '; return goalInsights;')(els, v => '$' + Math.round(v).toLocaleString('en-US'), { new_by_carrier: [{ carrier: 'Acme Life' }] }, w => w + ' weeks');
  const base = { year: 2026, ytdNew: 50000, ytdRes: 10000, ytdCB: -500, ytdEnr: 100, avgApp: 500, bestMon: 'Dec', bestNet: 9000, di: { weeksLeft: 0 }, needWk: 0, avgWk: 1000 };
  INS({ ...base, goal: 52000, ytdNet: 59500, ended: true, finalDelta: 7500, avgWkYear: 59500 / 52, delta: 7500, gap: -7500, projected: 59500 });
  ok(/Goal met/.test(seen['#goalWorking'].innerHTML) && /\$7,500<\/b> over your <b>\$52,000/.test(seen['#goalWorking'].innerHTML) && /Lessons for next year/.test(seen['#goalToDoTitle'].innerHTML), 'goal met: what it came to, and lessons for next year');
  ok(!/on track to finish|current pace|more applications by/.test(seen['#goalWorking'].innerHTML + seen['#goalToDo'].innerHTML), 'nothing about a pace still to keep');
  INS({ ...base, goal: 70000, ytdNet: 59500, ended: true, finalDelta: -10500, avgWkYear: 59500 / 52, delta: -10500, gap: 10500, projected: 59500 });
  ok(/Short of the goal/.test(seen['#goalWorking'].innerHTML) && /85% of/.test(seen['#goalWorking'].innerHTML) && /roughly <b>21<\/b> more applications/.test(seen['#goalToDo'].innerHTML), 'goal missed: how far, and what it would have taken ($10,500 at $500 an application)');
  INS({ ...base, goal: 52000, ytdNet: 45000, ended: false, delta: 2000, gap: 7000, projected: 54000, di: { weeksLeft: 6 } });
  ok(/on track to finish about/.test(seen['#goalWorking'].innerHTML) && /To hit the goal/.test(seen['#goalToDoTitle'].innerHTML), 'a year still running keeps its pace, and the title goes back');
  const low = new Function('fmt0', line('cfLowNote') + '; return cfLowNote;')(v => '$' + Math.round(v));
  ok(low(0, '') === '' && /short by up to <b>\$17173<\/b> \(Jun '27\)/.test(low(-17173, "Jun '27")), 'cash flow says how far the monthly set-aside falls short, and only then'); }

// Goals, Forecast and Taxes give one figure for where the year is heading
{ const src = SRC.slice(SRC.indexOf('const goalProjected='), SRC.indexOf('const goalYearDone='));
  const G = (DATA, name) => new Function('DATA', 'const goalFresh = () => null;' + src + '; return ' + name + ';')(DATA);
  const jan = at('2026-01-07'), P = jan.projections, ytd = P.net_ytd, di = { frac: 7 / 365, elapsed: 7 };
  ok(P.current_year === 2026 && P.net_annual > 0, 'the first statement of 2026 is in');
  eq(G(jan, 'goalProjected')(2026, ytd, di), P.net_annual, 'one week into January, Goals shows the Forecast page\'s figure');
  eq(G(jan, 'goalProjected')(2025, 5200, { frac: 0.5 }), 10400, 'an earlier year: its own pace');
  const weeks = []; for (let t = Date.UTC(2025, 0, 1); t <= Date.UTC(2026, 0, 7); t += 7 * 864e5) weeks.push({ date: new Date(t).toISOString().slice(0, 10), enrollments: 2 });
  eq([G({ series: weeks }, 'goalAppsPace')(2, di, '2026-01-07'), G({ series: weeks }, 'goalAppsPace')(50, { frac: 0.5, elapsed: 182 }, '2026-07-01')], [104, 100],
    'applications a year: the last twelve months\' while the year is young, then this year\'s pace'); }

console.log(`year-turn: ${n} checks passed`);
