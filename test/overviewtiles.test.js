'use strict';
// Overview: its four figures against the statements' own sums, worked out by hand first; the figures stand above everything
// else, a late carrier is said once, and the health score opens a line at a time. The same file in Roost and HiStak.
// Run: node test/overviewtiles.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const read = f => fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n') : '';
const block = /\/\/ =+ OVERVIEW TILES =+[\s\S]*?\/\/ =+ OVERVIEW TILES end =+/.exec(read('app.js') || read('index.html')); ok(block, 'the block is on the page');
const tiles = over => new Function('fmtDate', 'fmt0', 'yearIsIn', block[0] + '\nreturn ovTiles;')(d => d, v => '$' + Math.round(v), () => over);
const st = (date, advances, residual, chargebacks) => ({ date, year: +date.slice(0, 4), advances, residual, chargebacks, net: advances + residual + chargebacks });
const yr = (year, S, bonus = 0) => S.filter(s => s.year === year).reduce((t, s) => { for (const k of ['advances', 'residual', 'chargebacks', 'net']) t[k] += s[k]; t.last_statement = s.date; return t; }, { year, advances: 0, residual: 0, chargebacks: 0, net: 0, bonus });

// ---- two whole years ----
const S = [st('2025-01-10', 100, 50, -10), st('2025-07-04', 200, 50, -30), st('2025-12-26', 100, 100, 0), st('2026-01-09', 300, 60, -5), st('2026-06-05', 100, 60, -25), st('2026-12-30', 100, 120, 0)];
let T = tiles(true)([yr(2025, S), yr(2026, S)], S, '2027-01-01');
eq(T.map(t => [t.k, t.v, t.was, t.pct]), [['net', 710, 560, 27], ['advances', 500, 400, 25], ['residual', 240, 200, 20], ['chargebacks', -30, -40, -25]], 'the year, against all of the one before');
eq(T.map(t => t.l), ['2026 net paid', '2026 new business', '2026 residual', '2026 chargebacks'], 'a year that is over by its number');
eq(Math.round(T[1].v + T[2].v + T[3].v), T[0].v, 'the three parts add up to the net'); ok(T.every(t => !t.then && t.year === 2025));
// ---- part of a year: last year only up to the same week ----
const P = S.slice(0, 5); T = tiles(false)([yr(2025, P), yr(2026, P)], P, '2026-06-10');
eq(T.map(t => [t.v, t.was, t.pct]), [[490, 140, 250], [400, 100, 300], [120, 50, 140], [-30, -10, 200]], 'up to June 5 against January 10: July 4 and December 26 came later'); eq([T[0].l, T[0].then], ['YTD net paid', true]);
const G = [st('2025-01-03', 0, 0, 0), st('2025-06-08', 80, 0, 0), st('2025-06-09', 1, 0, 0), st('2026-06-05', 40, 0, 0)]; eq(tiles(false)([yr(2025, G), yr(2026, G)], G, '2026-06-10')[1].was, 80, 'the same week counts (three days), the next one not');
// ---- nothing to hold it against ----
T = tiles(true)([yr(2025, S.slice(1)), yr(2026, S)], S.slice(1), '2027-01-01'); ok(T.every(t => t.pct === null), 'a last year whose start is on no statement here compares with nothing');
T = tiles(false)([yr(2026, P)], P, '2026-06-10'); ok(T.every(t => t.pct === null), 'a first year has no arrow');
const N = [st('2025-01-10', 0, 10, -50), st('2026-01-09', 10, 10, 0)]; T = tiles(true)([yr(2025, N), yr(2026, N, 75)], N, '2027-01-01'); eq(T.map(t => t.pct), [null, null, 0, -100], 'no percentage of a loss or of nothing'); ok(T[3].s.includes('$75 in bonuses'), 'a bonus is named, it is not in the net');
eq(tiles(false)([], [], '2026-06-10').map(t => t.v), [0, 0, 0, 0], 'no statements yet');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`overviewtiles: ${n} checks passed (no browser)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const data = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), browser = await chromium.launch(), usd = v => (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 860 }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => { throw e; }); await p.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    await p.evaluate(() => { gotoView('overview'); }); await p.waitForTimeout(400);
    const y = data.years[data.years.length - 1], own = k => data.series.filter(s => s.year === y.year).reduce((t, s) => t + (s[k] || 0), 0);
    const x = await p.evaluate(() => { const top = s => { const e = document.querySelector(s); return e && e.offsetHeight ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }; return { v: [...document.querySelectorAll('#kpis .val')].map(e => e.textContent), at: ['#kpis', '#digestCard', '#changesCard', '#overviewChart', '#healthCard'].map(top), digest: document.getElementById('digest').innerText, rows: [...document.querySelectorAll('#chgLists .chg-panel')].map(e => [...e.querySelectorAll('.chg-row')].filter(r => r.offsetHeight).length), score: [...document.querySelectorAll('#healthComps > .hc-item')].map(e => [e.offsetHeight, e.open]) }; });
    eq(x.v, ['net', 'advances', 'residual', 'chargebacks'].map(k => usd(own(k))), `${width}px: the figures are the statements' own sums`);
    ok(x.at.every((t, i) => t != null && (!i || t > x.at[i - 1])), `${width}px: figures, this week, what changed, the graph, the health score: ${x.at}`); ok(x.at[0] < (width < 600 ? 300 : 260), `${width}px: the figures are the first thing (${x.at[0]})`);
    const late = ((data.paycal || {}).carriers || []).filter(c => c.status === 'late').map(c => c.carrier); for (const c of late) eq(x.digest.split(c).length - 1, 1, `${c} is said to be late once`);
    ok(Math.max(...x.rows) <= (width < 600 ? 3 : 5), `${width}px: each list of what changed starts short (${x.rows})`);
    ok(x.score.length >= 5 && x.score.every(s => !s[1] && s[0] === x.score[0][0] && s[0] >= 36 && s[0] <= 48), `${width}px: the score a line for each part (${JSON.stringify(x.score)})`);
    await p.locator('#healthComps .hc-row').first().click(); const open = await p.evaluate(() => { const e = document.querySelector('#healthComps > .hc-item'), o = document.querySelectorAll('#healthComps > .hc-item')[1]; return [e.querySelector('.hc-detail').innerText, o.offsetHeight]; });
    ok(/How it is scored/.test(open[0]) && open[1] === x.score[1][0], `a tap says how it is worked out, the others stay as they are (${open})`);
    const pers = data.health.components.find(c => c.key === 'persistency').detail, R = data.retention.totals; ok(pers.includes(`across the whole book ${Math.round(R.persistency * 100)}% still pay`) && pers.startsWith(`${Math.round(data.forecast.persistency.m13 * 100)}% of policies lasted 13 months`), 'two measures of staying, each by its name: ' + pers);
    await p.locator('#digest a', { hasText: 'See who to call' }).click(); ok(await p.evaluate(() => document.querySelector('.view.active').id === 'view-followups' && document.querySelectorAll('#fuList .fu-item').length > 0 && !document.querySelector('#fuList .fu-item:not(.fu-k-ma_window)')), 'See who to call opens those calls');
    await ctx.close();
  }
  await browser.close(); console.log(`overviewtiles: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
