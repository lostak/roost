'use strict';
// A year's first weeks, and its middle: what the pages say about a year that has only begun has to agree with itself. Until Jan 1 2027
// two statements of January stood for a year: the April tax payment asked for three times too much, Goals said "on track" and "your
// pace is enough" under a forecast $28,000 short, and a book that was empty a year ago grew "+2195%/yr". First by hand; then the real
// app with its clock moved, on a book cut off at that day, every page. The same file in Roost and HiStak. Run: node test/firstweeks.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), page = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).find(t => t.includes('function estPlan('));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, near = (a, b, by, m) => ok(Math.abs(a - b) <= by, `${m} (${a}, ${b})`);
const fn = name => { const m = page.match(new RegExp('\\nfunction ' + name + '\\([\\s\\S]*?\\n\\}(?=\\n)')); assert.ok(m, name); return m[0]; };

// --- how much of the rest of the year falls in a payment's months
const { estShare, estPlan, goalAvgApp } = new Function('DATA', `const YE_TOL=25, EST_COVERS=['Jan–Mar','Apr–May','Jun–Aug','Sep–Dec'], estTaxOn=(i,inc)=>({fed:inc*.2,state:inc*.05});${fn('estShare')}${fn('estPlan')}${fn('goalAvgApp')};return {estShare,estPlan,goalAvgApp};`)({ series: [{ date: '2025-06-01', enrollments: 30, advances: 15000 }, { date: '2024-12-31', enrollments: 99, advances: 1 }, { date: '2026-01-14', enrollments: 2, advances: 9000 }] });
near(estShare('2026-01-31', '2026-03-31'), 2 / 11, 1e-9, 'even months: February and March are two of the eleven left'); near(estShare('2026-01-31', '2026-03-31', [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 4 / 13, 1e-9, 'a February worth three: four of thirteen');
near(estShare('2026-01-16', '2026-03-31'), (15 / 31 + 2) / (15 / 31 + 11), 1e-9, 'the rest of January by its days'); eq([estShare('2026-10-07', '2026-12-31'), estShare('2026-12-31', '2026-12-31'), estShare('2026-05-31', '2026-05-31')], [1, 1, 0], 'to December: all of it; nothing left: no matter; a period just over: none of it');
const Y = { year: 2026, last: '2026-01-14', est_periods: [{ n: 1, months: 3, months_so_far: 0.46, status: 'open', income_to_date: 10000, due: '2026-04-15', to: '2026-03-31' }, { n: 2, months: 5, months_so_far: 0, status: 'ahead', income_to_date: 10000, due: '2026-06-15', to: '2026-05-31' }] };
const share = estShare('2026-01-14', '2026-03-31'), a = estPlan(Y, {}, {}, 0, '2026-01-20', { net: 110000 }).rows[0], was = estPlan(Y, {}, {}, 0, '2026-01-20').rows[0];
near(a.expected, 10000 + 110000 * share, 1, 'the first payment: what came, and the rest of its months\' share'); near(a.suggested, a.expected * 4 * 0.25 / 4, 1, 'a quarter of a year at that rate, at 25%'); ok(was.suggested > a.suggested * 1.9, `not two weeks stretched over a year (${was.suggested}, now ${a.suggested})`);
near(estPlan({ ...Y, est_periods: [{ ...Y.est_periods[0], status: 'closed', months_so_far: 3, income_to_date: 30000 }] }, {}, {}, 0, '2026-04-02', { net: 90000 }).rows[0].suggested, 30000 * 4 * 0.25 / 4, 1, 'a finished period: its own income, nothing added');
eq(goalAvgApp({ ytdEnr: 2, ytdNew: 9000, asOf: '2026-01-14', di: { elapsed: 14 } }), 24000 / 32, 'a new policy in January: the last twelve months\' average'); eq(goalAvgApp({ ytdEnr: 40, ytdNew: 20000, asOf: '2026-01-14', di: { elapsed: 120 } }), 500, 'from April on: the year\'s own');

// --- a book that only began a year ago
const { buildSummary } = require('../aggregate.js'), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
const recs = demo.recs.filter(r => !r.pending).sort((x, y) => (x.date < y.date ? -1 : 1)), first = recs[0].date, Real = Date, DAY = 864e5, plus = d => new Real(Real.parse(first) + d * DAY).toISOString().slice(0, 10);
const cut = d => recs.filter(r => r.date <= d), title = d => buildSummary(cut(d), {}).insights.working.map(w => w.title).find(t => /^Recurring book/.test(t));
const titles = [470, 560, 640, 800].map(d => title(plus(d))); ok(titles.every(t => t && !/\+\d{4,}%/.test(t) && !/growing \+[1-9]\d\d%/.test(t)), 'a rate is said only where it means something: ' + titles.join(' / ')); ok(/is building|times what it did a year ago/.test(titles[0]), titles[0]);

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`firstweeks: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const now = JSON.parse((await A.request('GET', '/api/data')).body), browser = await chromium.launch(), ys = [...new Set(recs.map(r => +r.date.slice(0, 4)))], Y1 = ys[ys.length - 1];   // the newest year of the book
  try {
    for (const [md, width] of [['01-20', 390], ['04-10', 1280], ['07-01', 1280]]) {
      const today = `${Y1}-${md}`, off = Real.parse(today + 'T18:00:00Z') - Real.now(), R = cut(today).filter(r => r.date >= `${Y1 - 2}`); if (R.filter(r => r.date >= `${Y1}`).length < 2) continue;
      globalThis.Date = class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } }; let S; try { S = buildSummary(R, {}); } finally { globalThis.Date = Real; }
      const goal = Math.round(S.projections.net_annual * 1.2 / 1000) * 1000, D = Object.assign({}, now, S, { goals: { config: { [Y1]: { net: goal }, [Y1 - 1]: { net: goal } }, years: [Y1, Y1 - 1], current_year: Y1, now_year: Y1 } });
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'America/Denver' }); await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); const at = `${today}, ${width} px: `;
      await p.addInitScript(off => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); const R = Date; window.Date = class Date extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } }; }, off);
      const body = JSON.stringify(D); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const T = {}; for (const v of await p.evaluate(() => [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)).filter(v => v !== 'client'))) { await p.evaluate(x => gotoView(x), v); await p.waitForTimeout(50); T[v] = await p.evaluate(() => { const V = document.querySelector('.view.active'); V.querySelectorAll('details').forEach(d => { d.open = true; }); return V.innerText.replace(/\s+/g, ' '); }); }
      for (const [v, t] of Object.entries(T)) { const bad = t.match(/.{0,40}(\bNaN\b|\bundefined\b|\bInfinity\b|\[object|Invalid Date|[+-]\d{4,}%).{0,40}/); ok(!bad, `${at}${v}: ${bad && bad[0]}`); }
      const $ = x => '$' + Math.round(x).toLocaleString('en-US'), net = S.projections.net_annual, short = goal - net, g = T.goals;
      ok(g.includes($(net)) && g.includes(`short by ${$(short)}`) && T.forecast.includes($(net)), at + 'Goals and Forecast: one year-end'); ok(!/on track|Stay the course|pace is enough/.test(g) && /Pace needs to step up/.test(g), at + 'short of the goal: nothing on the page says the pace is enough');
      const [, need, brings] = g.match(/\$([\d,]+)\/wk over \d+ weeks? left · your pace brings \$([\d,]+)\/wk/).map(x => Number(String(x).replace(/,/g, ''))); ok(need > brings, `${at}what it takes (${need}) is more than what comes (${brings})`);
      ok(/heavy lifting/.test(g) === (S.years.find(y => y.year === Y1).residual >= S.projections.net_ytd / 2), at + 'residual does the heavy lifting only when it is half');
      const pay = await p.evaluate(y => { const Y = yeYears().find(z => z.year === y), P = estPlanFor(Y), r = P.rows.find(z => z.status === 'open') || P.rows.filter(z => z.status === 'closed').pop(), t = estTaxOn(Object.assign({}, taxInputs(), { year: y }), DATA.projections.net_annual, estExpenses(y, taxInputs())); return { n: r.n, target: r.target, year: t.fed + t.state, open: r.status === 'open', next: !!P.next && P.next.n === r.n, expected: r.expected, ytd: r.income_to_date }; }, Y1);
      ok(pay.target > pay.year * pay.n / 4 * 0.5 && pay.target < pay.year * pay.n / 4 * 1.6, `${at}payment ${pay.n}: ${$(pay.target)} of a year's ${$(pay.year)}`); if (pay.open) ok(pay.expected >= pay.ytd && pay.expected <= net + 1 && (!pay.next || T.taxes.includes($(pay.expected) + ' in all')), at + 'its months, counted to their end, and the page says so');
      await p.evaluate(g => { DATA.goals.config[DATA.goals.current_year] = { net: g }; GOAL_YEAR = DATA.goals.current_year; renderGoals(); gotoView('goals'); }, Math.round(net * 0.9)); const h = await p.evaluate(() => document.querySelector('.view.active').innerText.replace(/\s+/g, ' ')); ok(/Stay the course|Goal in reach/.test(h) && !/step up|A good start/.test(h), at + 'a goal below the forecast: the pace is enough');
      eq(errors, [], at + 'no errors'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`firstweeks: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
