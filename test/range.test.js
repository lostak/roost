'use strict';
// The graph time-range bar (same as HiStak's #rangeBar): runs the real initRange / onRangeChange / resetRange /
// inRange / bucketSeries from index.html on a synthetic series, and checks the bar's wiring.
// Zero dependencies. Run: node test/range.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
let n = 0;
const fnSrc = name => { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists');
  let d = 0; for (let j = html.indexOf('{', i); j < html.length; j++) { if (html[j] === '{') d++; else if (html[j] === '}' && --d === 0) return html.slice(i, j + 1); } };

// A tiny DOM: the bar's inputs and label.
const els = {};
const el = id => (els[id] ||= { id, value: '', min: '', max: '', disabled: false, textContent: '', style: {} });
['#rangeFrom', '#rangeTo', '#rangeLabel', '#rangeReset', '#rangeBar'].forEach(el);
let renders = 0;
const M = new Function('$', 'render', [
  "const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];",
  "let DATA=null;",
  html.match(/let RANGE_START=null, RANGE_END=null, DATA_MIN=null, DATA_MAX=null;/)[0],
  html.match(/function inRange\(dateStr\)\{[^\n]*\}/)[0],
  html.match(/function fmtDate\(iso\)\{[^\n]*\n[^\n]*\}/)[0],
  fnSrc('initRange'), fnSrc('updateRangeLabel'), fnSrc('onRangeChange'), fnSrc('resetRange'),
  fnSrc('isoWeek'), fnSrc('bucketInfo'), fnSrc('markQuarterStarts'), fnSrc('fullBucketRange'), fnSrc('bucketSeries'),
  'return { setData: d => { DATA = d; }, initRange, onRangeChange, resetRange, inRange, bucketSeries, range: () => [RANGE_START, RANGE_END, DATA_MIN, DATA_MAX] };',
].join('\n'))(el, () => renders++);

const row = (date, net) => ({ date, advances: net, residual: 0, net, chargebacks: 0, bonus: 0 });
const series = [row('2024-03-08', 100), row('2024-11-15', 200), row('2025-02-07', 300), row('2025-08-01', 400), row('2026-01-09', 500)];
M.setData({ series });
M.initRange();
assert.deepStrictEqual(M.range(), ['2024-03-08', '2026-01-09', '2024-03-08', '2026-01-09'], 'defaults to the first through the last statement'); n++;
assert.strictEqual(els['#rangeFrom'].min, '2024-03-08'); assert.strictEqual(els['#rangeTo'].max, '2026-01-09'); n++;
assert.strictEqual(els['#rangeLabel'].textContent, 'Full history', 'the label says full history'); n++;
assert.strictEqual(els['#rangeReset'].disabled, true, 'nothing to reset yet'); n++;
assert.strictEqual(els['#rangeBar'].style.display, 'flex', 'the bar shows once there are statements'); n++;
assert.strictEqual(M.bucketSeries('year').map(b => b.net).join(','), '300,700,500', 'full range: every year'); n++;

// Pick 2025 only: every graph that buckets the series follows it.
els['#rangeFrom'].value = '2025-01-01'; els['#rangeTo'].value = '2025-12-31';
M.onRangeChange();
assert.strictEqual(renders, 1, 'changing the range redraws'); n++;
assert.strictEqual(els['#rangeLabel'].textContent, 'Jan 1, 2025 → Dec 31, 2025', 'the label names the range'); n++;
assert.strictEqual(els['#rangeReset'].disabled, false, 'Reset is offered'); n++;
assert.deepStrictEqual(M.bucketSeries('year').map(b => [b.label, b.net]), [['2025', 700]], 'year buckets inside the range only'); n++;
assert.deepStrictEqual(M.bucketSeries('quarter').map(b => [b.label, b.net]), [["Q1 '25", 300], ["Q2 '25", 0], ["Q3 '25", 400], ["Q4 '25", 0]],
  'the axis spans the whole range, empty quarters included'); n++;
assert.ok(M.inRange('2025-06-30') && !M.inRange('2024-12-31') && !M.inRange('2026-01-01'), 'inRange is inclusive of both ends'); n++;
// A goal year's own rows keep their span (not stretched to the range).
assert.deepStrictEqual(M.bucketSeries('quarter', [row('2025-08-01', 9)]).map(b => b.label), ["Q3 '25"], 'an explicit series keeps its own span'); n++;

// Dates entered backwards are swapped.
els['#rangeFrom'].value = '2025-12-31'; els['#rangeTo'].value = '2025-06-01';
M.onRangeChange();
assert.deepStrictEqual(M.range().slice(0, 2), ['2025-06-01', '2025-12-31'], 'a backwards range is swapped'); n++;
assert.strictEqual(els['#rangeFrom'].value, '2025-06-01', 'and the inputs show it'); n++;

// A refresh with a newer statement keeps a custom range...
M.setData({ series: series.concat(row('2026-02-06', 600)) });
M.initRange();
assert.deepStrictEqual(M.range().slice(0, 2), ['2025-06-01', '2025-12-31'], 'a custom range survives a refresh'); n++;
// ...and Reset goes back to everything; a full-history view then grows with new statements.
M.resetRange();
assert.deepStrictEqual(M.range().slice(0, 2), ['2024-03-08', '2026-02-06'], 'Reset returns to the full history'); n++;
M.setData({ series: series.concat(row('2026-02-06', 600), row('2026-03-06', 700)) });
M.initRange();
assert.deepStrictEqual(M.range().slice(0, 2), ['2024-03-08', '2026-03-06'], 'the full history grows with new statements'); n++;

// Wiring: the bar exists once, sits above the views, and its controls call the handlers; carriers and
// products follow the range too; the data load sets the range before drawing.
assert.strictEqual((html.match(/id="rangeBar"/g) || []).length, 1, 'one range bar'); n++;
assert.ok(html.indexOf('id="rangeBar"') < html.indexOf('<div id="content"'), 'the bar sits above the views'); n++;
assert.ok(/id="rangeFrom" onchange="onRangeChange\(\)"/.test(html) && /id="rangeTo" onchange="onRangeChange\(\)"/.test(html), 'the dates call onRangeChange'); n++;
assert.ok(/id="rangeReset" onclick="resetRange\(\)"/.test(html), 'Reset calls resetRange'); n++;
assert.ok(/carrier_series\|\|\[\]\)\.filter\(r=>keep\(r\.carrier\)&&inRange\(r\.date\)\)/.test(html), 'carrier graphs follow the range'); n++;
assert.ok(/products\.series\)\|\|\[\]\)\.filter\(r=>keep\(r\.family\)&&inRange\(r\.date\)\)/.test(html), 'product graphs follow the range'); n++;
assert.ok(/DATA=await r\.json\(\);\n    initRange\(\);\n    render\(\);/.test(html), 'loading data sets the range before drawing'); n++;
assert.ok(/if\(\$\('#rangeBar'\)\)\$\('#rangeBar'\)\.style\.display=\(empty\|\|!DATA_MIN\)\?'none':'flex';/.test(html), 'no bar on the first-run screen'); n++;
assert.ok(/@media print\{[\s\S]{0,200}\.appbar,#nav,#navBackdrop,#aurora,#rangeBar,/.test(html), 'printed reports leave the bar out'); n++;

console.log(`range: ${n} checks passed`);
