'use strict';
// A page printed or saved as a PDF, every page, from a laptop in the dark theme and from a phone: nothing runs off the
// paper or ends in "…", the people on a list are named, charts and swatches are in the light theme's colors and the charts
// are drawn, the whole list is there, a long card may go on to the next sheet, and the screen is as it was afterwards.
// The same file in Roost and HiStak. Run: node test/paper.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const PAPER = 733;   // a letter sheet less the page's 11 mm margins, in CSS px
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('paper: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data')).body), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
  const data = Object.assign({}, now, require('../aggregate.js').buildSummary(require('./fixtures/near.js')(demo.recs), {})), browser = await chromium.launch();
  const open = async (width, dark) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(), errors = []; p.setDefaultTimeout(60000); p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await p.addInitScript(d => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); localStorage.setItem('theme', d ? 'dark' : 'light'); } catch (e) { /* no storage */ } }, dark);
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    return { p, errors, width };
  };
  // a chart gets its size when the browser draws, in one frame, and is drawn in the next: on a busy computer that is later than any fixed wait
  const frames = p => p.evaluate(async () => { for (let k = 0; k < 4; k++) await new Promise(r => requestAnimationFrame(() => setTimeout(r))); });
  const paper = async (o, on) => {   // what a browser does around its Print window
    if (on) { await o.p.evaluate(() => window.dispatchEvent(new Event('beforeprint'))); await o.p.emulateMedia({ media: 'print' }); await o.p.setViewportSize({ width: PAPER, height: 1000 }); await frames(o.p); }
    else { await o.p.emulateMedia({ media: 'screen' }); await o.p.setViewportSize({ width: o.width, height: 900 }); await o.p.evaluate(() => window.dispatchEvent(new Event('afterprint'))); await frames(o.p); }
  };
  const read = p => p.evaluate(W => {
    const V = document.querySelector('.view.active'), out = { off: [], cut: [], blank: [], tint: [], lead: [], words: 0, rows: V.querySelectorAll('tbody tr').length, dark: document.body.classList.contains('dark'), charts: 0 };
    for (const e of V.querySelectorAll('*')) {
      if (e.closest('.sr-only') || ![...e.childNodes].some(t => t.nodeType === 3 && t.textContent.trim()) || !e.checkVisibility()) continue;
      const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), said = e.textContent.trim().slice(0, 30), cs = getComputedStyle(e); if (!r.width) continue; out.words++;
      if (r.right > W + 1 || r.left < -1) out.off.push(said);
      if (cs.overflowX !== 'visible' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3) && e.clientWidth) out.cut.push(said);
      if (/print-head/.test(e.parentElement.className) && /^\s*\u00b7/.test(e.textContent)) out.lead.push(said);
    }
    for (const c of V.querySelectorAll('canvas')) {
      const ch = Chart.getChart(c); if (!ch) continue; if (!c.offsetWidth) { if (c.closest('.card').checkVisibility()) out.blank.push(c.id + ' has no width'); continue; } out.charts++;
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 40) ink++;
      if (ink < 200) out.blank.push(c.id); if (Math.abs(c.offsetWidth / c.offsetHeight - c.width / c.height) > .06 * c.width / c.height) out.blank.push(c.id + ' is squeezed');
      const said = [ch.options.color].concat(ch.data.datasets.flatMap(d => [d.backgroundColor, d.borderColor].flat())).filter(x => typeof x === 'string');
      out.tint.push(...said.filter(x => /^#/.test(x) && Object.values(DARK_TONES).includes(x) && !DARK_TONES[x]).map(x => c.id + ' ' + x), ...(Chart.defaults.color === '#555' ? [] : ['axis ' + Chart.defaults.color]));
    }
    return out;
  }, PAPER);
  try {
    for (const o of await Promise.all([open(1280, true), open(390, false)])) {
      const { p, width } = o, at = `from ${width} px`, bad = { off: [], cut: [], blank: [], tint: [], lead: [], dark: [], left: [], soon: [] }; let words = 0, charts = 0;
      const views = await p.evaluate(() => [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)));
      for (const v of views) {
        // opened and printed at once, before the browser has drawn the page: its charts are drawn all the same
        const soon = await p.evaluate(x => { gotoView(x); window.dispatchEvent(new Event('beforeprint')); const none = [...document.querySelectorAll('.view.active canvas')].filter(c => Chart.getChart(c) && c.closest('.card').checkVisibility() && !(c.width > 50 && c.offsetWidth > 50)).map(c => c.id); window.dispatchEvent(new Event('afterprint')); return none; }, v); if (soon.length) bad.soon.push(`${v}: ${soon.join(', ')}`);
        await frames(p); await paper(o, true); const r = await read(p);
        for (const k of ['off', 'cut', 'blank', 'tint', 'lead']) if (r[k].length) bad[k].push(`${v}: ${r[k].slice(0, 3).join(' | ')}`);
        if (r.dark) bad.dark.push(v); words += r.words; charts += r.charts;
        await paper(o, false); const left = await p.evaluate(() => document.querySelectorAll('.pap-wrap,.pap-grow,.pap-whole,[data-pap]').length + (document.body.classList.contains('dark') ? 1e6 : 0)); if (left !== (width === 1280 ? 1e6 : 0)) bad.left.push(v);
      }
      ok(views.length > 40 && words > 5000 && charts > 25, `${at}: every page was printed (${views.length} pages, ${words} pieces of text, ${charts} charts)`);
      eq(bad.soon, [], `${at}: a page printed the moment it opens has its charts`); eq(bad.off, [], `${at}: nothing runs off the paper`); eq(bad.cut, [], `${at}: no line is cut short`); eq(bad.blank, [], `${at}: every chart is drawn, in its own shape`);
      eq(bad.tint, [], `${at}: charts are in the light theme's colors`); eq(bad.dark, [], `${at}: paper is light`); eq(bad.lead, [], `${at}: the line under the title doesn't start with a dot`);
      eq(bad.left, [], `${at}: the screen is as it was afterwards`);
      const seen = async (v, sel) => { await p.evaluate(x => gotoView(x), v); await frames(p); await paper(o, true); const r = await p.evaluate(q => [...document.querySelectorAll('.view.active ' + q)].filter(e => e.checkVisibility()).map(e => (e.value !== undefined && e.value !== 0 ? String(e.value) : e.textContent).trim()), sel); return r; };
      const people = await seen('newclients', '.nc-main b'), due = await p.evaluate(() => ncRows().map(r => r.name)); ok(due.length > 5, `${at}: there are new clients to call`); eq(people, due, `${at}: New clients names everyone to call`); await paper(o, false);
      const lists = await seen('lists', '.ls-start b'); ok(lists.length > 3 && lists.every(Boolean), `${at}: Call lists prints the lists`); await paper(o, false);
      const plan = await seen('plan', '#plLines .numbox'), want = await p.evaluate(() => [...document.querySelectorAll('#plLines .numbox')].map(e => e.value)); eq(plan, want, `${at}: the Income planner prints the policies a month`); ok(plan.length > 4, `${at}: for every line`); await paper(o, false);
      const sw = await seen('plan', '.pl-legend .pl-sw'); const col = await p.evaluate(() => [...document.querySelectorAll('.pl-legend .pl-sw')].map(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).printColorAdjust || getComputedStyle(e).webkitPrintColorAdjust])); ok(sw.length > 2, `${at}: the plan's legend has swatches`);
      ok(new Set(col.map(c => c[0])).size === col.length && col.every(c => c[0] !== 'rgba(0, 0, 0, 0)' && c[1] === 'exact'), `${at}: each in its own color (${col.map(c => c.join(' ')).join(', ')})`);
      eq(await p.evaluate(() => [getComputedStyle(document.querySelector('#plTable').closest('.card')).breakInside, getComputedStyle(document.querySelector('#plTable tbody tr')).breakInside, getComputedStyle(document.querySelector('#plKpis .kpi, #view-plan .kpi')).breakInside]), ['auto', 'avoid', 'avoid'], `${at}: a long card goes on to the next sheet; a row and a tile don't break`); await paper(o, false);
      const rv = await seen('reviews', '#rvList > li, .rv-row'), all = await p.evaluate(() => DATA.maturity.last_date && document.querySelector('.view.active .mon-print-head').textContent); ok(rv.length > 50, `${at}: Annual reviews prints everyone (${rv.length})`); ok(/printed \w{3}\s\d/.test(all), `${at}: and says when it was printed (${all})`); await paper(o, false);
      await seen('policies', 'td'); const rows = await p.evaluate(() => [document.querySelectorAll('#polTable tbody tr').length, DATA.maturity.last_date && document.querySelector('#view-policies').dataset.paper]); ok(rows[0] > 30, `${at}: Policies prints more than a phone's first 30 (${rows[0]})`); ok(/^From your statements through .* \u00b7 printed /.test(rows[1]), `${at}: a page with no print title says how current it is`); await paper(o, false);
      eq(o.errors, [], `${at}: no errors`);
    }
    console.log(`paper: ${n} checks passed`);
  } finally { await browser.close(); }
  process.exit(0);
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
