'use strict';
// The colors of the charts (the ONE COLOR EACH block, the same in Roost and HiStak): every two neighbors stay apart for a reader who
// sees all colors and for one who doesn't see red or green, on the white card and on the dark one; a carrier or a line of business keeps
// its color on every chart of its page and when others are picked away; and a bar is as tall as the money. Synthetic names.
// Run: node test/huenames.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ROOT = path.join(__dirname, '..'), HISTAK = fs.existsSync(path.join(ROOT, 'app.js')), src = fs.readFileSync(path.join(ROOT, HISTAK ? 'app.js' : 'index.html'), 'utf8');
const block = /\/\/ =+ ONE COLOR EACH =+\n[\s\S]*?\/\/ =+ ONE COLOR EACH end =+/.exec(src)[0], TONES = JSON.parse(/const DARK_TONES=(\{[^}]*\})/.exec(src)[1].replace(/'/g, '"'));
const { PALETTE, HUE_REST, hues, hueStack } = new Function('chartTone', block + '\nreturn {PALETTE,HUE_REST,hues,hueStack};')(c => c);

// how far two colors are apart (OKLab, times 100), as everybody sees them and as they look without red (protan) or green (deutan); Machado 2009
const SEE = { all: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]], deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]] };
const lin = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lab = (h, kind) => { const c = lin(h), [r, g, b] = SEE[kind].map(m => Math.min(1, Math.max(0, m[0] * c[0] + m[1] * c[1] + m[2] * c[2])));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const apart = (a, b, kind) => { const x = lab(a, kind), y = lab(b, kind); return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const lum = h => { const [r, g, b] = lin(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
ok(Math.abs(apart('#ffffff', '#000000', 'all') - 100) < 0.5 && apart('#7a5195', '#4b607c', 'deutan') < 5, 'the ruler itself: black and white, and the two old colors a colorblind reader could not tell apart');
eq(PALETTE.length, 8); ok(PALETTE.every(c => TONES[c]), 'each has its dark one');
for (const [mode, L, card] of [['light', PALETTE, '#ffffff'], ['dark', PALETTE.map(c => TONES[c]), '#1e2827']]) {
  for (const c of L) ok(contrast(c, card) >= 3, `${mode}: ${c} stands out from the card: ${contrast(c, card).toFixed(2)}`);
  for (let i = 1; i < L.length; i++) { ok(apart(L[i - 1], L[i], 'all') >= 15, `${mode}: ${L[i - 1]} and ${L[i]}: ${apart(L[i - 1], L[i], 'all').toFixed(1)}`); for (const k of ['protan', 'deutan']) ok(apart(L[i - 1], L[i], k) >= 8, `${mode}, ${k}: ${L[i - 1]} and ${L[i]}`); }
  for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) ok(apart(L[i], L[j], 'all') >= 15 && Math.min(apart(L[i], L[j], 'protan'), apart(L[i], L[j], 'deutan')) >= 8, `${mode}: years laid over each other, ${L[j]} and ${L[i]}`);
  for (const c of L) ok(apart(c, mode === 'dark' ? '#e2675c' : '#b3261e', 'all') >= 8, `${mode}: ${c} isn't the red of a chargeback`);
}

// who gets which
const ten = 'abcdefghij'.split(''), all = hues(ten, new Set());
eq(ten.map(all.of), [...PALETTE, HUE_REST, HUE_REST]); eq(all.of('nobody'), HUE_REST); eq([all.named('h'), all.named('i')], [true, false]);
eq(['c', 'a'].map(hues(ten, new Set(['a', 'c'])).of), [PALETTE[2], PALETTE[0]], 'what stays keeps its color'); eq(hues(ten, new Set(['b', 'j'])).of('j'), PALETTE[0], 'the tenth takes one that is free'); eq(hues(ten, new Set(['a', 'i', 'j'])).of('j'), PALETTE[2]);
{ const val = { a: [1, 2], b: [3, 0], i: [5, 5], j: [0, 7] }, S = hueStack(all, ['i', 'b', 'j', 'a'], c => val[c], 'more carriers');
  eq(S.map(d => [d.label, d.data, d.backgroundColor]), [['a', [1, 2], PALETTE[0]], ['b', [3, 0], PALETTE[1]], ['2 more carriers', [5, 12], HUE_REST]]); eq(hueStack(all, ['i', 'a'], c => val[c], 'more').map(d => d.label), ['a', 'i'], 'one alone goes by its name'); eq(hueStack(all, [], c => [], 'x'), []); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`huenames: ${n} checks passed (no browser here)`); return; }
  const S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = '2027-08-18', recs = S.movedTo(DAY).filter(r => !r.pending), D = buildSummary(recs, S.sampleConfig());
  // three small carriers more than there are colors
  const big = D.carrier_series, days = [...new Set(big.map(r => r.date))].slice(-6); ['Birch Mutual', 'Cedar Life', 'Dogwood Health'].forEach((c, k) => days.forEach(date => big.push({ date, carrier: c, nb: 10 + k, res: 2 })));
  for (const [k, c] of ['Birch Mutual', 'Cedar Life', 'Dogwood Health'].entries()) { const y = days[0].slice(0, 4); D.new_by_carrier.push({ carrier: c, [y]: 60 + 6 * k, total: 60 + 6 * k }); D.residual_by_carrier.push({ carrier: c, [y]: 12, total: 12 }); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(D) }));
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const read = ids => p.evaluate(ids => ids.map(id => { const c = charts[id].data, m = {}; if (c.datasets.length > 1 || !Array.isArray(c.datasets[0].backgroundColor)) c.datasets.forEach(d => { m[d.label] = d.backgroundColor; }); else c.labels.forEach((l, i) => { m[l] = c.datasets[0].backgroundColor[i]; }); return m; }), ids);
    const same = (maps, what) => { const seen = {}; for (const m of maps) for (const [k, c] of Object.entries(m)) { if (/^\d+ more/.test(k)) continue; (seen[k] ||= new Set()).add(c); } for (const [k, s] of Object.entries(seen)) eq(s.size, 1, `${w}${what}: ${k} has one color: ${[...s]}`); return Object.fromEntries(Object.entries(seen).map(([k, s]) => [k, [...s][0]])); };
    const C = ['incomeCarrier', 'newbizCarrier', 'carrier']; await p.evaluate(() => gotoView('carriers')); const M = same(await read(C), 'carriers'); ok(new Set(Object.values(M)).size >= 6);
    const bars = await p.evaluate(() => { const c = charts.incomeCarrier.data; return c.labels.map((_, i) => c.datasets.reduce((s, d) => s + d.data[i], 0)).reduce((a, b) => a + b, 0); });
    ok(Math.abs(bars - big.reduce((s, r) => s + r.nb + r.res, 0)) < 0.01, `${w}the bars together are all the money, the small carriers' too`); ok((await read(['incomeCarrier']))[0]['Birch Mutual'] || Object.keys((await read(['incomeCarrier']))[0]).some(k => /^\d+ more carriers$/.test(k)));
    await p.evaluate(() => { carrierFilter.add('Humana'); carrierFilter.add('Aetna'); renderCarriers(); }); const picked = same(await read(C), 'two picked'); eq(Object.keys(picked).sort(), ['Aetna', 'Humana']); for (const k in picked) eq(picked[k], M[k], `${w}${k} keeps its color when others are left out`);
    await p.evaluate(() => { carrierFilter.clear(); GRAIN = 'year'; renderCarriers(); }); const yr = same(await read(C), 'by year'); for (const k in M) if (yr[k]) eq(yr[k], M[k], `${w}${k} by year`);
    await p.evaluate(() => { GRAIN = 'quarter'; gotoView('products'); }); const P = same(await read(['prodNet', 'prodTime']), 'lines'); ok(Object.keys(P).length >= 5);
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`huenames: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
