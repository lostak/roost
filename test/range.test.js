'use strict';
// The days the graphs over time cover (the TIME RANGE block), the same in Roost and HiStak. First the block's own functions on
// made-up statements with the answers worked out by hand; then the real app: each pick against the statements' own sums, the
// bar only on pages whose graphs follow it, and the other pages' graphs the same whatever it says.
// The same file in Roost and HiStak. Run: node test/range.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const read = f => fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n') : '';
const html = read('index.html'), js = read('app.js') || html, css = read('app.css') || html;
const block = (/\/\/ =+ TIME RANGE =+[\s\S]*?\/\/ =+ TIME RANGE end =+/.exec(js) || [])[0]; ok(block, 'the block is on the page');
const fnSrc = name => { const i = js.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists');
  let d = 0; for (let j = js.indexOf('{', i); j < js.length; j++) { if (js[j] === '{') d++; else if (js[j] === '}' && --d === 0) return js.slice(i, j + 1); } };

// A page with just the bar in it. kept = what the browser keeps for this tab.
const page = kept => {
  const els = {}, el = id => els[id] ||= { id, value: '', min: '', max: '', hidden: false, textContent: '', innerHTML: '', style: {}, contains: () => false, addEventListener() {} }; let renders = 0;
  const M = new Function('$', 'document', 'sessionStorage', 'redrawViews', 'GRAPH_VIEWS', ["const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; let DATA=null;", block,
    js.match(/function fmtDate\(iso\)\{[^\n]*\n[^\n]*\}/)[0], fnSrc('isoWeek'), fnSrc('bucketInfo'), fnSrc('markQuarterStarts'), fnSrc('fullBucketRange'), fnSrc('bucketSeries'),
    'return { load: s => { DATA = { series: s }; initRange(); }, onRangeChange, pickRange, rangePicks, inRange, bucketSeries, range: () => [RANGE_PICK, RANGE_START, RANGE_END] };'].join('\n'))(
    el, { getElementById: id => id === 'rangeOpen' ? null : el('#' + id), activeElement: null }, { getItem: k => kept[k] || null, setItem: (k, v) => { kept[k] = v; } }, () => renders++, []);
  return { M, els, renders: () => renders, dates: (a, b) => { el('#rangeFrom').value = a; el('#rangeTo').value = b; M.onRangeChange(); }, picks: () => [...el('#rangePicks').innerHTML.matchAll(/data-range="(\w+)" class="(on)?" aria-pressed="(\w+)">([^<]+)/g)].map(m => m[4] + (m[2] && m[3] === 'true' ? '*' : '')).join(' ') };
};
const row = (date, net) => ({ date, advances: net, residual: 0, net, chargebacks: 0, bonus: 0 });
const series = [row('2024-03-08', 100), row('2024-11-15', 200), row('2025-02-07', 300), row('2025-08-01', 400), row('2026-01-09', 500)];
const kept = {}, P = page(kept), { M, els } = P; M.load(series);
eq(M.range(), ['all', '2024-03-08', '2026-01-09'], 'the whole book to start with');
eq(P.picks(), 'All* 12 months 2026 2025 2024 Dates', 'the picks, the one in use marked');
ok(els['#rangeBar'].style.display === 'flex' && els['#rangeDates'].hidden, 'the bar shows; the two dates only when asked for');
eq(els['#rangeLabel'].textContent.replace(/\u00a0/g, ' '), 'Mar 8, 2024 – Jan 9, 2026', 'the days it covers');
eq(M.bucketSeries('year').map(b => b.net).join(), '300,700,500', 'every year');
// ---------- the picks ----------
const ids = (a, b) => M.rangePicks(a, b).map(p => [p.id, p.from, p.to]);
eq(ids('2024-03-08', '2026-01-09'), [['all', '2024-03-08', '2026-01-09'], ['12m', '2025-02-01', '2026-01-09'], ['y2026', '2026-01-01', '2026-01-09'], ['y2025', '2025-01-01', '2025-12-31'], ['y2024', '2024-03-08', '2024-12-31']], 'never past the book\'s own ends');
eq(ids('2019-05-01', '2026-12-30').map(x => x[0]).join(), 'all,12m,y2026,y2025,y2024', 'the newest three years by name'); eq(ids('2019-05-01', '2026-12-30')[1], ['12m', '2026-01-01', '2026-12-30'], 'December: its own year');
eq(ids('2026-02-03', '2026-12-30').map(x => x[0]).join(), 'all', 'a book of one year needs no other'); eq(ids('2025-11-03', '2026-02-27').map(x => x[0]).join(), 'all,y2026,y2025', 'twelve months of four are all of it');
eq([ids(null, null), ids('2026-02-03', '2026-02-03').length], [[], 1], 'no statements, no picks');
M.pickRange('y2025'); eq([P.renders(), ...M.range()], [1, 'y2025', '2025-01-01', '2025-12-31'], 'a year'); eq(P.picks(), 'All 12 months 2026 2025* 2024 Dates', 'marked');
eq(M.bucketSeries('year').map(b => [b.label, b.net]), [['2025', 700]], 'only that year');
eq(M.bucketSeries('quarter').map(b => [b.label, b.net]), [["Q1 '25", 300], ["Q2 '25", 0], ["Q3 '25", 400], ["Q4 '25", 0]], 'the axis spans all of it, empty quarters too');
ok(M.inRange('2025-12-31') && M.inRange('2025-01-01') && !M.inRange('2024-12-31') && !M.inRange('2026-01-01'), 'both ends count');
eq(M.bucketSeries('quarter', [row('2025-08-01', 9)]).map(b => b.label), ["Q3 '25"], 'rows of its own keep their span');
eq(M.bucketSeries('year', [row('2024-05-01', 9), row('2026-01-02', 4)], true).map(b => b.net), [9, 0, 4], 'a goal\'s year is never cut');
M.pickRange('nothing'); eq(M.range()[0], 'y2025', 'an unknown pick changes nothing');
// ---------- dates of one's own ----------
M.pickRange('dates'); eq([els['#rangeDates'].hidden, els['#rangeFrom'].value, els['#rangeTo'].value, P.renders()], [false, '2025-01-01', '2025-12-31', 1], 'the two dates start from what was shown');
P.dates('2025-12-31', '2025-06-01'); eq([...M.range(), els['#rangeFrom'].value], ['dates', '2025-06-01', '2025-12-31', '2025-06-01'], 'typed the wrong way round: turned');
// ---------- a newer statement ----------
const more = [...series, row('2026-03-06', 700)]; M.load(more); eq(M.range(), ['dates', '2025-06-01', '2025-12-31'], 'dates of one\'s own stay');
M.pickRange('12m'); eq(M.range(), ['12m', '2025-04-01', '2026-03-06'], 'twelve months'); M.load([...more, row('2026-05-08', 1)]); eq(M.range(), ['12m', '2025-06-01', '2026-05-08'], 'move along');
M.pickRange('all'); M.load([...more, row('2026-06-05', 1)]); eq(M.range(), ['all', '2024-03-08', '2026-06-05'], 'all grows');
M.pickRange('y2024'); M.load(more.slice(2)); eq(M.range(), ['all', '2025-02-07', '2026-03-06'], 'a book without that year: all of it');
// ---------- the page opened again in the same tab ----------
M.load(more); M.pickRange('y2025'); { const Q = page(kept); Q.M.load(more); eq(Q.M.range(), ['y2025', '2025-01-01', '2025-12-31'], 'kept over a refresh'); }
P.dates('2024-05-01', '2025-05-31'); { const Q = page(kept); Q.M.load(more); eq(Q.M.range(), ['dates', '2024-05-01', '2025-05-31'], 'dates too'); const R = page(kept); R.M.load([row('2027-01-08', 1), row('2027-02-05', 2)]); eq(R.M.range(), ['all', '2027-01-08', '2027-02-05'], 'not when the book has none of those days'); }
{ const Q = page({ graphRange: '{oops' }); Q.M.load(more); eq(Q.M.range()[0], 'all', 'nonsense kept: all of it'); Q.M.load([]); eq([Q.els['#rangeBar'].style.display, ...Q.M.range()], ['none', 'all', null, null], 'no statements, no bar'); }
// ---------- on the page ----------
eq((html.match(/id="rangeBar"/g) || []).length, 1, 'one bar'); ok(html.indexOf('id="rangeBar"') < html.indexOf('<div id="content"'), 'above the pages');
ok(/@media print\{[\s\S]{0,200}\.appbar,#nav,#navBackdrop,#aurora,#rangeBar,/.test(css), 'not on paper');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`range: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const browser = await chromium.launch(); try {
    for (const [w, h] of [[1366, 900], [360, 740]]) {
      const phone = w < 641, at = `${w} px, `, ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' });
      await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
      const ready = () => p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.goto(A.HOME); await ready();
      const views = await p.evaluate(() => [...document.querySelectorAll('.view')].map(v => v.id.slice(5)).filter(v => v !== 'client'));
      const snap = v => p.evaluate(v => ({ bar: !!$('#rangeBar').getClientRects().length, graphs: [...document.querySelectorAll(`#view-${v} canvas`)].filter(c => Chart.getChart(c)).map(c => { const g = Chart.getChart(c); return [c.id, JSON.stringify([g.data.labels, g.data.datasets.map(d => d.data)])]; }) }), v);
      // the demo book moves with the calendar: its own years
      const years = await p.evaluate(() => [...new Set(DATA.series.map(r => r.date.slice(0, 4)))].sort().reverse().slice(0, 3)), Y = years[1]; ok(years.length > 1, at + 'the demo book has more than one year');
      const shown = [];
      if (!phone) for (const v of views) {
        await p.evaluate(v => { pickRange('all'); gotoView(v); }, v); await p.waitForTimeout(150); const a = await snap(v);
        await p.evaluate(id => pickRange(id), 'y' + Y); await p.waitForTimeout(150); const b = await snap(v), moved = a.graphs.filter((g, i) => g[1] !== b.graphs[i][1]).map(g => g[0]);
        eq(a.bar, moved.length > 0, `${v}: the bar is there when, and only when, a graph follows it (${moved.join() || 'none does'})`); if (a.bar) shown.push(v);
      }
      if (!phone) ok(shown.length >= 8, 'the pages with the bar: ' + shown);
      // ---------- each pick against the statements' own sums ----------
      await p.evaluate(() => gotoView('residuals')); await p.waitForTimeout(100);
      const picks = await p.evaluate(() => [...document.querySelectorAll('#rangePicks button')].map(b => b.dataset.range)); eq(picks, ['all', '12m', ...years.map(y => 'y' + y), 'dates'], at + 'the demo book\'s picks');
      // a phone says it in one line, and opens the switches on a tap
      const line = () => p.evaluate(() => { const b = document.getElementById('rangeOpen'), t = document.getElementById('rangeBar'); return { shown: !!b.getClientRects().length, t: b.innerText.trim(), tall: Math.round(t.getBoundingClientRect().height), picks: !!document.getElementById('rangePicks').getClientRects().length, grain: !!document.getElementById('rangeGrain').getClientRects().length, open: b.getAttribute('aria-expanded') }; });
      const l0 = await line(), step = await p.evaluate(() => GRAIN); eq([l0.shown, l0.picks, l0.grain], phone ? [true, false, false] : [false, true, true], at + 'one line on a phone, the switches on a computer');
      if (phone) { eq([l0.t, l0.tall, l0.open], [`Graphs: all time, by ${step}`, 40, 'false'], at + 'what the graphs show, in words');
        await p.evaluate(y => pickRange('y' + y), Y); eq((await line()).t, `Graphs: ${Y}, by ${step}`, at + 'a year by its name'); await p.evaluate(() => pickRange('12m')); eq((await line()).t, `Graphs: last 12 months, by ${step}`, at + 'and the last 12 months'); await p.evaluate(() => pickRange('all'));
        await p.tap('#rangeOpen'); const l1 = await line(); eq([l1.picks, l1.grain, l1.open], [true, true, 'true'], at + 'a tap opens both'); }
      for (const id of picks.slice(0, -1)) {
        const b = p.locator(`#rangePicks [data-range="${id}"]`); await (phone ? b.tap() : b.click()); await p.waitForTimeout(80);
        const got = await p.evaluate(id => { const s = DATA.series, max = s.map(r => r.date).sort().pop(), from = id === '12m' ? new Date(Date.UTC(+max.slice(0, 4), +max.slice(5, 7) - 12, 1)).toISOString().slice(0, 10) : '', want = s.filter(r => id === 'all' || (id === '12m' ? r.date >= from : r.date.startsWith(id.slice(1)))).reduce((t, r) => t + r.residual, 0);
          return { want: Math.round(want * 100) / 100, drawn: Math.round(charts.resid.data.datasets[0].data.reduce((t, x) => t + x, 0) * 100) / 100, on: document.querySelector('#rangePicks .on').dataset.range }; }, id);
        ok(got.want > 0 || id === 'y' + years[years.length - 1], at + id + ' has something to show'); eq([got.drawn, got.on], [got.want, id], at + id + ': the bars add up to those statements');
      }
      const box = await p.evaluate(() => { const q = [...document.querySelectorAll('#rangePicks button')].map(b => b.getBoundingClientRect()); return { rows: new Set(q.map(r => Math.round(r.top))).size, left: Math.min(...q.map(r => r.left)), right: Math.max(...q.map(r => r.right)), h: Math.min(...q.map(r => r.height)), cut: [...document.querySelectorAll('#rangePicks button')].some(b => b.scrollWidth > b.clientWidth + 1), bar: $('#rangeBar').offsetHeight, over: document.documentElement.scrollWidth - innerWidth }; });
      ok(box.rows === 1 && box.left >= 0 && box.right <= w && !box.cut && box.over <= 0 && box.bar < (phone ? 140 : 52) && (!phone || box.h >= 34), at + 'the picks are one line: ' + JSON.stringify(box));
      // ---------- week, month, quarter, year: one switch for every page ----------
      await p.evaluate(() => pickRange('all'));
      for (const g of ['month', 'year', 'quarter']) { const b = p.locator(`#rangeGrain [data-g="${g}"]`); await (phone ? b.tap() : b.click()); await p.waitForTimeout(120);
        const got = await p.evaluate(g => { const sums = {}; for (const r of DATA.series) { const k = g === 'year' ? r.date.slice(0, 4) : g === 'month' ? r.date.slice(0, 7) : r.date.slice(0, 4) + 'q' + Math.ceil(+r.date.slice(5, 7) / 3); sums[k] = (sums[k] || 0) + r.residual; }
          return { want: Object.keys(sums).sort().map(k => Math.round(sums[k] * 100)).filter(Boolean), drawn: charts.resid.data.datasets[0].data.map(x => Math.round(x * 100)).filter(Boolean), on: [...document.querySelectorAll('#rangeGrain [aria-pressed="true"]')].map(b => b.dataset.g) }; }, g);
        eq(got.drawn, got.want, `${at}by ${g}: each bar is that ${g}'s residual`); eq(got.on, [g], at + g + ' is marked'); }
      const gr = await p.evaluate(() => { const q = [...document.querySelectorAll('#rangeGrain button')].map(b => b.getBoundingClientRect()); return { rows: new Set(q.map(r => Math.round(r.top))).size, l: Math.min(...q.map(r => r.left)), r: Math.max(...q.map(r => r.right)), h: Math.min(...q.map(r => r.height)) }; });
      ok(gr.rows === 1 && gr.l >= 0 && gr.r <= w && (!phone || gr.h >= 34), at + 'one line too: ' + JSON.stringify(gr));
      // ---------- one scale on a graph, and a legend only where there are names to tell apart ----------
      const odd = await p.evaluate(async () => { const out = []; let seen = 0;
        for (const v of [...document.querySelectorAll('section.view')].map(x => x.id.slice(5)).filter(v => v !== 'client')) { gotoView(v); await new Promise(r => setTimeout(r, 30));
          for (const c of document.querySelectorAll(`#view-${v} canvas`)) { const ch = Chart.getChart(c); if (!ch || !ch.scales || !ch.width) continue; seen++; const value = Object.values(ch.scales).filter(s => s.axis === (ch.options.indexAxis === 'y' ? 'x' : 'y'));
            if (value.length > 1) out.push(`${c.id}: two scales`); if (ch.options.indexAxis === 'y' && ch.data.datasets.some(d => outlierOf(ch, d.data))) out.push(`${c.id}: a big carrier marked as a mistake`); if (/^(bar|line)$/.test(ch.config.type) && ch.data.datasets.length < 2 && ch.legend && ch.legend.options.display) out.push(`${c.id}: a legend for one name`); } }
        const two = document.querySelectorAll('.grainSeg').length; return { out, seen, two }; });
      eq(odd.out, [], at + 'every graph has one scale'); ok(odd.seen >= 12, at + odd.seen + ' graphs looked at'); eq(odd.two, 2, at + 'the switch stands once over the graphs, and once on Goals, which has no time range');
      await p.evaluate(() => { gotoView('compare'); }); ok(!(await p.locator('#rangeGrain').isVisible()), at + 'Comparison has a breakdown of its own'); await p.evaluate(() => gotoView('residuals')); await p.waitForTimeout(60);
      eq(await p.evaluate(() => outlierOf({ options: { scales: { x: { stacked: true }, y: { stacked: true } } } }, [10, 11, 12, 10, 11, 900])), null, 'nor one piece of a stacked bar');
      eq(await p.evaluate(() => [[...outlierOf(charts.resid, [10, 11, 12, 10, 11, 900])], outlierOf({ options: { indexAxis: 'y' } }, [10, 11, 12, 10, 11, 900])]), [[5], null], at + 'a spike along time is marked, a big name among names is not');
      // ---------- the keys, and a refresh ----------
      await p.evaluate(id => document.querySelector(`#rangePicks [data-range="${id}"]`).focus(), 'y' + Y); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
      eq(await p.evaluate(() => [RANGE_PICK, document.activeElement.dataset.range]), ['y' + Y, 'y' + Y], at + 'with the keys, and the place is kept');
      await p.reload(); await ready(); eq(await p.evaluate(() => [RANGE_PICK, RANGE_START, RANGE_END]), ['y' + Y, Y + '-01-01', Y + '-12-31'], at + 'a refresh keeps it');
      await p.evaluate(() => gotoView('residuals')); if (phone && !(await line()).picks) await p.tap('#rangeOpen'); const d = p.locator('#rangePicks [data-range="dates"]'); await (phone ? d.tap() : d.click()); await p.fill('#rangeFrom', Y + '-04-01'); await p.fill('#rangeTo', Y + '-06-30'); await p.locator('#rangeTo').blur(); await p.waitForTimeout(80);
      eq(await p.evaluate(Y => [RANGE_PICK, RANGE_START, RANGE_END, Math.round(charts.resid.data.datasets[0].data.reduce((t, x) => t + x, 0) * 100) === Math.round(DATA.series.filter(r => r.date >= Y + '-04-01' && r.date <= Y + '-06-30').reduce((t, r) => t + r.residual, 0) * 100)], Y), ['dates', Y + '-04-01', Y + '-06-30', true], at + 'dates of one\'s own');
      ok(await p.evaluate(() => { const q = [...document.querySelectorAll('#rangeDates input')].map(x => x.getBoundingClientRect()); return q.every(r => r.left >= 0 && r.right <= innerWidth && r.height >= 28) && Math.abs(q[0].top - q[1].top) < 2; }), at + 'the two dates side by side');
      eq(errors, [], at + 'no error on the page'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`range: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
