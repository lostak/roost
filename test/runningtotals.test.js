'use strict';
// Cumulative, in words (the RUNNING TOTALS block, the same in Roost and HiStak): each figure worked out again from the statements,
// the day it went ahead found by going through every day, years that began late or aren't over, and the page on a phone and a
// computer. Synthetic names. Run: node test/runningtotals.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ROOT = path.join(__dirname, '..'), HISTAK = fs.existsSync(path.join(ROOT, 'app.js')), src = fs.readFileSync(path.join(ROOT, HISTAK ? 'app.js' : 'index.html'), 'utf8');
const block = /\/\/ =+ RUNNING TOTALS =+\n[\s\S]*?\/\/ =+ RUNNING TOTALS end =+/.exec(src)[0], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const { cumFacts, cumDay } = new Function('fmtDate', block + '\nreturn {cumFacts,cumDay};')(d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`);
eq([cumDay(2026, 1), cumDay(2026, 60), cumDay(2028, 60), cumDay(2026, 365)], ['Jan 1', 'Mar 1', 'Feb 29', 'Dec 31']);
const line = l => l.map(([doy, net]) => ({ doy, net, residual: net / 2, advances: 0 }));
eq([cumFacts({}, 'net'), cumFacts(null, 'net'), cumFacts({ 2026: [] }, 'net')], [null, null, null]);
{ // ahead, behind for a while, ahead again: the last change counts
  const by = { 2025: line([[10, 100], [100, 500], [200, 600], [300, 1200], [364, 2000]]), 2026: line([[8, 150], [100, 450], [150, 700], [200, 900]]) }, F = cumFacts(by, 'net');
  eq([F.y, F.doy, F.v, F.was, F.diff, F.pct, F.since, F.all, F.full, F.rest], [2026, 200, 900, 600, 300, 0.5, 150, false, 2000, 900 + 2000 - 600]); eq(F.rows, [{ y: 2026, at: 900, full: null, from: 0 }, { y: 2025, at: 600, full: 2000, from: 0 }]); eq(cumFacts(by, 'residual').diff, 150);
  eq(cumFacts(by, 'advances').since, null, 'level is neither'); eq(cumFacts({ ...by, 2026: line([[8, 50], [200, 900]]) }, 'net').all, true); eq(cumFacts({ ...by, 2026: line([[8, 50], [200, 100]]) }, 'net').since, 200, 'behind from then on'); }
eq(cumFacts({ 2025: line([[200, 10]]), 2026: line([[5, 3]]) }, 'net').prev, undefined, 'a first year that began in July says nothing of January'); eq(cumFacts({ 2024: line([[5, 1]]), 2026: line([[5, 3]]) }, 'net').prev, undefined, 'the year before, not the one before that');
{ const F = cumFacts({ 2025: line([[30, 10], [360, 50]]), 2026: line([[5, 3]]) }, 'net'); eq([F.was, F.pct, F.diff, F.rest, F.since], [0, null, 3, 53, 5], 'nothing yet by that day last year'); } eq(cumFacts({ 2025: line([[5, 10], [360, 50]]), 2026: line([[5, 3], [361, 60]]) }, 'net').rest, null, 'over is over');

// the sample book, every figure again from its statements
const S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js');
for (const day of ['2027-01-02', '2027-02-24', '2027-08-18']) {
  const recs = S.movedTo(day).filter(r => !r.pending), D = buildSummary(recs, S.sampleConfig()), doy = d => Math.round((Date.parse(d) - Date.parse(d.slice(0, 4) + '-01-01')) / 864e5) + 1;
  const sum = (y, d, k) => Math.round(recs.filter(r => r.date.startsWith(y) && doy(r.date) <= d).reduce((s, r) => s + r[k] * 100, 0)) / 100;
  for (const [m, k] of [['net', 'pay_period_net'], ['residual', 'residual_total'], ['advances', 'advances_total']]) {
    const F = cumFacts(D.cumulative_by_year, m), last = recs.map(r => r.date).sort().pop(), y = last.slice(0, 4), prev = String(y - 1); eq([F.y, F.doy], [+y, doy(last)]); for (const r of F.rows) { eq(r.at, sum(String(r.y), F.doy, k), `${m} ${r.y} by then`); if (r.full != null) eq(r.full, sum(String(r.y), 366, k)); }
    if (F.prev) { eq([F.was, F.full], [sum(prev, F.doy, k), sum(prev, 366, k)]); ok(Math.abs(F.diff - (F.v - F.was)) < 1e-9); const sg = d => Math.sign(Math.round((sum(y, d, k) - sum(prev, d, k)) * 100)), days = recs.filter(r => r.date.startsWith(y)).map(r => doy(r.date)).sort((a, b) => a - b); let i = days.length; while (i > 0 && sg(days[i - 1]) === sg(F.doy)) i--; eq(F.since, sg(F.doy) ? days[i] : null, `${day} ${m} since`); }
  }
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`runningtotals: ${n} checks passed (no browser here)`); return; }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [], DAY = '2027-08-18', D = buildSummary(S.movedTo(DAY).filter(r => !r.pending), S.sampleConfig()), usd0 = v => '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(D) }));
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('cumulative')); const txt = s => p.locator(s).innerText().then(t => t.replace(/\s+/g, ' '));
    for (const m of ['net', 'residual']) { if (m !== 'net') await p.click(`#cumMetric [data-m="${m}"]`); const F = cumFacts(D.cumulative_by_year, m), t = await txt('#cumKpis'); ok(t.includes(usd0(F.v)) && t.includes(`Against ${F.prev}`) && t.includes(usd0(F.diff)) && t.includes(`At ${F.prev}’s pace`) && t.includes(usd0(F.rest)), w + t); ok(t.includes(cumDay(F.y, F.since)), w + 'since'); }
    eq(await p.locator('#cumYears tbody tr').count(), Object.keys(D.cumulative_by_year).length); ok(/not over yet/.test(await txt('#cumYears'))); const hs = await p.locator('#cumYears tbody tr').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().height))); ok(Math.max(...hs) - Math.min(...hs) <= 1, w + 'rows of one height: ' + hs); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), w + 'no sideways scroll');
    eq((await p.evaluate(() => charts.cum.options.plugins.tooltip.callbacks.title([{ dataset: { label: '2027' }, parsed: { x: 45 } }]))).replace(/\s/, " "), 'Feb 14', 'a day, not its number'); await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`runningtotals: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
