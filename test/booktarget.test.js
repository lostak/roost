'use strict';
// Book Value: "Reach a target book value by a date" and the sandbox above it, in the real page. What it says is the planner's own
// figure (plan.js reach, held against books whose future is known in known-future.test.js). The same test in Roost and HiStak.
// Run: node test/booktarget.test.js   (SHOT=<folder> keeps pictures)
const assert = require('assert'), path = require('path');
const Plan = require('../plan.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// --- the sums, without a page: no book, too far, nothing sold
eq([Plan.runRates(null, 12), Plan.reach({}, 1000, 12), Plan.lineYear(null, 'ma', 2027)], [null, null, null], 'no book: nothing said');
{ const S = require('../samplebook.js').sample('2027-01-04'), B = S.plan; eq([Plan.runRates(B, 0), Plan.runRates(B, 121)], [null, null], 'this month or past ten years: not worked out');
  const R = Plan.runRates(B, 24); eq(R.rows.length, 24); ok(R.rows.every((r, i) => !i || r.pace > R.rows[i - 1].pace * 0.97), 'the pace line climbs'); ok(R.rows.every(r => r.pace >= r.none), 'writing never makes the book smaller');
  const G = Plan.reach(B, 90000, 24), back = Plan.project(B, (s => ({ ...s, n: Object.fromEntries(Object.entries(s.n).map(([k, v]) => [k, v * G.need / G.n])) }))(Plan.paceScenario(B)), { before: false, months: 24 });
  ok(Math.abs(back.run_rate_end * 12 - 90000) < 900, `writing ${G.need} a month does get there: ${back.run_rate_end * 12}`);
}
{ const S = require('../samplebook.js').sample(new Date().toISOString().slice(0, 10)), B = S.plan;   // the plan starts today, so its years follow the clock
  const last = S.series.map(x => x.date).sort().pop(), Y = Plan.lineYear(B, 'ma', +last.slice(0, 4) + 1), M = S.value.ma_renewal; ok(Y.paid > 0 && Y.paid <= Y.full, 'some leave'); ok(Math.abs(M.next_year_income - Y.paid) < 0.01, `${JSON.stringify(M)} ${Y.paid}`); ok(Math.abs(M.next_year_income_full - Y.full) < 0.01, 'next year of the members you have'); }

let chromium = null; try { ({ chromium } = require('playwright')); } catch (e) { /* no browser here */ }
(async () => {
  if (!chromium) { console.log(`booktarget: ${n} checks passed (no browser: the page was not tried)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const b = await chromium.launch();
  for (const [w, h] of [[1280, 860], [820, 1180], [390, 844], [320, 640]]) {
    const ph = w < 600, c = await b.newContext({ viewport: { width: w, height: h }, isMobile: ph, hasTouch: ph, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await c.addCookies(A.cookieFor()); const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u = u + (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); });
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('value')); await p.waitForFunction(() => document.querySelector('#view-value.active #goalOut p'));
    const ask = (v, d) => p.evaluate(([v, d]) => { const g = document.querySelector('#goalVal'), m = document.querySelector('#goalDate'); g.value = v; m.value = d; g.dispatchEvent(new Event('input')); const o = document.querySelector('#goalOut'), B = DATA.plan, V = DATA.value, mult = V.book_value.mid / Math.round(V.residual_annual), a = B.start.split('-').map(Number), z = d ? d.split('-').map(Number) : a;
      return { t: o.innerText.replace(/\s+/g, ' '), big: (o.querySelector('.big') || {}).innerText, R: IncomePlan.reach(B, v / mult, (z[0] - a[0]) * 12 + z[1] - a[1] + 1), mult, bars: [...o.querySelectorAll('.tb-row')].map(r => [r.className, +r.querySelector('.tb-f').getAttribute('width'), r.querySelector('.tb-v').innerText]), wide: o.scrollWidth - o.clientWidth,
        out: [...o.querySelectorAll('.tb-l,.tb-v,.tb-d,.big')].filter(e => { const r = e.getBoundingClientRect(), k = o.getBoundingClientRect(); return r.right > k.right + 1 || r.left < k.left - 1; }).length, usd: [fmt0(v)] }; }, [v, d]);
    const start = await p.evaluate(() => DATA.plan.start), y = +start.slice(0, 4), far = await ask(300000, `${y + 1}-12`);
    ok(far.R.need > 0 && Math.abs(parseFloat(far.big) - far.R.need) <= (far.R.need >= 9.95 ? 0.5 : 0.05), `${w}: ${far.big} is ${far.R.need}`); ok(far.t.includes(`To reach ${far.usd} by Dec ${y + 1}`) && /you usually write/.test(far.t), far.t);
    eq(far.bars.map(x => x[0]), ['tb-row none', 'tb-row own', 'tb-row goal']); const usd = s => Number(s.replace(/[^\d]/g, '')); ok([far.R.none, far.R.pace].every((v, i) => Math.abs(usd(far.bars[i][2]) - v * far.mult) < 1.01), 'the two other ends, in book value'); eq(usd(far.bars[2][2]), 300000);
    ok(far.bars.every(x => x[1] > 0 && x[1] <= 100) && Math.abs(far.bars[0][1] / far.bars[2][1] - usd(far.bars[0][2]) / 300000) < 0.01, 'the bars are in proportion'); ok(!/undefined|NaN|Infinity/.test(far.t) && far.wide <= 0 && !far.out, `${w}: nothing odd, nothing past the edge: ${far.wide} ${far.out}`);
    const low = await ask(Math.round(far.R.none * far.mult * 0.9), `${y + 1}-12`), past = await ask(300000, `${y - 1}-06`), ten = await ask(9000000, `${y + 14}-01`), none = await ask(300000, '');
    ok(/already there|Nothing more to write/.test(low.t), low.t); ok(/in the future/.test(past.t) && /ten years/.test(ten.t) && /Enter a target/.test(none.t), 'a date gone by, one too far, none');
    // the sandbox: a year of writing is what the plan leaves of it after the losses
    const sand = await p.evaluate(() => { const e = document.querySelector('#wiPace'); e.value = 10; e.dispatchEvent(new Event('input')); const Y = IncomePlan.runRates(DATA.plan, 12), r = Y.rows[11]; return { t: document.querySelector('#wiOut').innerText, want: 10 * (r.pace - r.none) / Y.n }; });
    ok(Math.abs(usd(/incl\. ~(\$[\d,]+)/.exec(sand.t)[1]) - sand.want) < 1, sand.t); if (process.env.SHOT) { await ask(300000, `${y + 1}-12`); await (await p.$('#goalOut')).screenshot({ path: path.join(process.env.SHOT, `target-${w}.png`) }); }
    eq(errs, [], 'no error on the page'); await c.close();
  }
  await b.close(); console.log(`booktarget: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
