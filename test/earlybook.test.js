'use strict';
// A brand-new book (under three months, or under five statements) says what it knows and no more: no grade, no "the year is
// complete", no advice from one month; and one monthly statement counts as a month, not as a whole quarter's residual.
// The same file in Roost and HiStak. Run: node test/earlybook.test.js
const assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..'), S = require(path.join(ROOT, 'samplebook.js')), { buildSummary } = require(path.join(ROOT, 'aggregate.js')), AI = require(path.join(ROOT, 'ai.js'));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const all = S.movedTo('2027-01-01'), newest = k => all.slice(-k), sum = L => buildSummary(L, {}), cents = x => Math.round(x * 100);

// ---- the residual a year ----
const one = sum(newest(1)), paid = one.series[0].residual; ok(paid > 100, 'the newest statement pays residual');
eq(cents(one.projections.residual_annual), cents(paid * 12), 'one statement is one month of residual, twelve a year');
const truth = sum(all).projections.residual_annual; for (const k of [2, 3, 4, 8]) { const v = sum(newest(k)).projections.residual_annual; ok(v > truth * .6 && v < truth * 1.5, `${k} weekly statements already come near the year's ${truth}: ${v}`); }
const twins = newest(2).map((r, i) => ({ ...r, date: i ? '2026-12-30' : '2026-12-29' })), T2 = sum(twins); eq(cents(T2.projections.residual_annual), cents(T2.series.reduce((t, x) => t + x.residual, 0) / 14 * 365), 'two a day apart are two weeks of pay, not two days');
const long = all.filter(r => r.date > '2026-07-01'); eq(sum(long).projections.residual_annual, sum(all).projections.residual_annual, 'six months or three years of history: the same last 90 days');
// ---- no grade before three months ----
for (const k of [1, 2, 4]) { const s = sum(newest(k)); eq([s.maturity.tier, s.health.score, s.health.grade, s.health.components.filter(c => c.score != null).length], ['new', null, null, 0], `${k} statements: no grade`);
  const i = s.insights; eq([i.working.length, i.watch.length, i.focus.length], [0, 0, 0], 'and no advice'); ok(/Book health score: n\/a/.test(AI.bookFacts(s)), 'nor for the assistant'); }
const at = (...d) => d.map((x, i) => ({ ...newest(1)[0], id: 's' + i, date: x })), tier = L => sum(L).maturity;
eq([tier(at('2026-11-30', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-30')).tier, tier(at('2026-10-30', '2026-11-06', '2026-12-11', '2026-12-18')).tier], ['new', 'new'], 'five statements in two months, or four in three');
const t3 = tier(at('2026-10-30', '2026-11-06', '2026-11-20', '2026-12-18', '2026-12-30')); eq([t3.tier, t3.statements], ['building', 5], 'three months and five statements are enough');
const whole = sum(all); ok(whole.health.score >= 0 && /^[A-F]/.test(whole.health.grade) && whole.insights.working.length > 1, 'a long book is graded as before');

// ---- the pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`earlybook: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch();
  for (const width of [1280, 390]) {
    const ctx = await b.newContext({ viewport: { width, height: 900 }, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); let now = one; await p.clock.setFixedTime(new Date('2027-01-05T18:00:00Z')); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now) }));
    const open = async s => { now = s; await p.goto(H.HOME); await p.reload(); await p.waitForFunction(k => typeof DATA !== 'undefined' && DATA && DATA.statement_count === k, s.statement_count); }, go = v => p.evaluate(async x => { gotoView(x); for (let k = 0; k < 3; k++) await new Promise(r => requestAnimationFrame(() => setTimeout(r))); }, v), text = sel => p.locator(sel).textContent().then(s => s.replace(/\s+/g, ' ')), shown = sel => p.locator(sel).isVisible();
    await open(one); await go('overview'); ok(/comes with three months of statements: 1 so far/.test(await text('#healthLede')), 'when the score comes'); eq([await shown('#healthGauge'), await text('#healthComps'), await shown('#lifetimeChart')], [false, '', false], 'no dial, and no line of one dot');
    eq(await p.locator('#yearTable td[data-label=Chargebacks].neg').count(), 0, '$0 of chargebacks isn’t red');
    await go('forecast'); const f = await text('#view-forecast'); ok(/Your statements start on Dec.30, 2026, so this isn't all of 2026/.test(f) && /from Dec.30, 2026 on/.test(f) && /Too early to tell/.test(f), 'what the one statement paid, and from when'); ok(!/is complete|statement is in|it's all in|holding well|looks healthy/.test(f), 'nothing called complete or healthy');
    eq(await p.locator('#fcKpis .kpi', { hasText: 'Overall persistency' }).locator('.val').innerText(), '—', 'no 100% from a month');
    await go('projections'); eq([await shown('#insHead'), await shown('#insGrid'), await shown('#projMaturityNote')], [false, false, true]); await go('value'); ok(/goes by 1 statement\./.test(await text('#valMaturityNote')), 'the value is a first look');
    await open(whole); await go('overview'); eq([await shown('#healthGauge'), await shown('#lifetimeChart'), await p.locator('#healthCard.early').count()], [true, true, 0], 'a long book has both'); ok(await p.locator('#yearTable td[data-label=Chargebacks].neg').count() > 0, 'real chargebacks are red');
    await go('forecast'); ok(!/Your statements start on|Too early to tell/.test(await text('#view-forecast')), 'a whole year needs no such note'); await go('projections'); eq(await shown('#insHead'), true); await go('value'); eq(await shown('#valMaturityNote'), false); eq(errs, [], 'no script errors'); await ctx.close();
  }
  await b.close(); console.log(`earlybook: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
