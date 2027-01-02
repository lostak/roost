'use strict';
// Every page at a tablet's width (and a small laptop's): a name stays beside its switch, no words stop at an edge in the middle
// of a letter, and what gives way for room says so. The same file in Roost and HiStak. Run: node test/tablet.test.js
const assert = require('assert'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('tablet: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start(); const S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = '2027-01-01';
  const body = JSON.stringify(buildSummary(S.movedTo(DAY), S.sampleConfig())), D = JSON.parse(body), b = await chromium.launch(), errs = [];
  for (const width of [820, 1024, 1280]) {
    const w = width + 'px: ', ctx = await b.newContext({ viewport: { width, height: 900 }, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z'));
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const frame = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))));
    const views = await p.evaluate(() => [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)).filter(v => v !== 'client')), bad = []; let pairs = 0;
    for (const v of views) {
      await p.evaluate(v => gotoView(v), v); await frame();
      const r = await p.evaluate(() => {
        const out = [], box = e => e.getBoundingClientRect(), on = e => e.getClientRects().length > 0 && getComputedStyle(e).clipPath === 'none'; let pairs = 0;
        // a name ("by", "Timescale:") is never the last thing of a row with its switch on the next
        for (const l of document.querySelectorAll('.view.active .lbl-inline, #rangeBar .rb-lbl')) {
          if (!on(l)) continue; let x = l.nextElementSibling || l.parentElement.nextElementSibling; while (x && !on(x)) x = x.nextElementSibling; if (!x) continue; pairs++;
          const before = [...l.closest('.controls,.ctl-row,.rangebar,.cmp-row,.dledit-row,.conv-lv,div').querySelectorAll('*')].some(e => e !== l && !e.contains(l) && on(e) && box(e).right <= box(l).left + 1 && box(e).bottom > box(l).top && box(e).top < box(l).bottom);
          if (before && box(x).top >= box(l).bottom - 2) out.push('alone at the end of a row: ' + l.textContent.trim());
        }
        // words that run under an edge with no "…" to say so
        for (const e of document.querySelectorAll('.view.active :is(small,span,b,a,p)')) {
          if (!on(e) || e.children.length > 3 || !e.textContent.trim()) continue; const q = e.parentElement, s = getComputedStyle(q), es = getComputedStyle(e);
          if (s.overflowX === 'hidden' && es.display !== 'inline' && es.position !== 'absolute' && q.clientWidth > 20 && box(e).width > 20 && box(e).left < box(q).right - 4 && box(e).right > box(q).right + 3 && !(s.textOverflow === 'ellipsis' && es.display.startsWith('inline'))) out.push(`under the edge: ${e.textContent.trim().slice(0, 40)}`);
        }
        // figures of a table are whole
        for (const d of document.querySelectorAll('.view.active table.fit td')) if (on(d) && /^[\s$\d.,%+\-−–—]*$/.test(d.innerText) && d.scrollWidth > d.clientWidth + 1) out.push('a figure is cut: ' + d.innerText);
        return { out: [...new Set(out)], pairs };
      }); pairs += r.pairs; bad.push(...r.out.map(x => `${v}: ${x}`));
    }
    eq(bad, [], w + 'every page'); ok(views.length > 45 && pairs > 15, `${w}${views.length} pages, ${pairs} names beside a switch`);

    // Clients: whole lines of business, and the count of the rest is right
    await p.evaluate(() => gotoView('clients')); await frame();
    const cl = await p.evaluate(() => [...document.querySelectorAll('#cliTable tbody tr:has(.cl-lines)')].map((tr, i) => { const td = tr.querySelector('.cl-lines'), c = [...td.querySelectorAll('.chip')].filter(x => x.getClientRects().length), more = c.filter(x => /^\+\d+$/.test(x.textContent));
      return { who: filteredClients()[i].client, shown: c.length - more.length, more: more.map(x => +x.textContent.slice(1)), whole: c.every(x => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= td.getBoundingClientRect().right + 1) }; }));
    const fams = Object.fromEntries(D.clients.list.map(c => [c.client, c.families.length])); ok(cl.length > 50);
    eq(cl.filter(c => !c.whole || c.more.length > 1 || c.shown + (c.more[0] || 0) !== fams[c.who]), [], w + 'shown and counted, as many as the client has'); if (width === 820) ok(cl.some(c => c.more.length), 'some have more than a tablet shows');

    // Residual policies: on a tablet the older years give way to the names; the newest year and the total stay
    await p.evaluate(() => gotoView('policies')); await frame();
    const po = await p.evaluate(() => { const t = document.getElementById('polTable'), on = x => x.getClientRects().length > 0, name = x => x.textContent.replace(/[^\w ]/g, '').trim(); return { head: [...t.tHead.rows[0].cells].filter(on).map(name), all: [...t.tHead.rows[0].cells].map(name), n: [...t.tBodies[0].rows].map(r => [...r.cells].filter(on).length) }; });
    const years = po.all.filter(x => /^20\d\d$/.test(x)), seen = po.head.filter(x => /^20\d\d$/.test(x)); ok(years.length > 1); eq(seen, width === 820 ? years.slice(-1) : width === 1280 ? years : seen, w + 'years shown'); ok(seen.includes(years[years.length - 1]) && po.head.includes('Total') && po.head.includes('Product'), w + po.head); ok(po.n.every(x => x === po.head.length), w + 'a cell under every heading');

    // Pay calendar: this month, the next and the usual one are in sight without moving the table, beside the carrier's name
    await p.evaluate(() => gotoView('paycal')); await frame();
    const pc = await p.evaluate(() => { const s = document.querySelector('.pc-scroll'), q = s.getBoundingClientRect(), inn = e => { const r = e.getBoundingClientRect(); return r.left >= q.left - 1 && r.right <= q.right + 1; }, row = document.querySelectorAll('.pc-row')[1]; const at = () => [inn(document.querySelector('.pc-head .pc-cur')), inn(row.querySelector('.pc-usual')), inn(row.querySelector('.pc-name'))];
      const first = at(); s.scrollLeft = -9999; const c = row.children[1].getBoundingClientRect(), nm = row.querySelector('.pc-name').getBoundingClientRect(); return { first, name: at()[2], oldest: c.left >= nm.right - 1 && c.right <= q.right, left: row.children[1].getBoundingClientRect().left < row.children[2].getBoundingClientRect().left }; });
    eq(pc, { first: [true, true, true], name: true, oldest: true, left: true }, w + 'the newest months first, the oldest within reach');

    // the payments: the sentence under each has the card's width; a dispute's amount stands at the left, its buttons at the right
    await p.evaluate(() => gotoView('yearend')); await frame();
    if (width < 1181) { const es = await p.evaluate(() => [...document.querySelectorAll('.view.active .est-row')].map(r => [r.querySelector('.est-res').getBoundingClientRect().width / r.getBoundingClientRect().width > .9, r.getBoundingClientRect().height < 130])); eq(es, [[true, true], [true, true], [true, true], [true, true]], w + 'a payment in two lines'); }
    await p.evaluate(() => gotoView('disputes')); await frame();
    if (width === 820) { const ds = await p.evaluate(() => [...document.querySelectorAll('.view.active .dp-item')].map(i => { const q = i.getBoundingClientRect(), m = i.querySelector('.dp-main').getBoundingClientRect(), a = i.querySelector('.dp-amt').getBoundingClientRect(), c = i.querySelector('.dp-acts').getBoundingClientRect(); return [Math.abs(a.left - m.left) < 2, Math.abs(c.right - m.right) < 2, a.bottom > c.top]; })); ok(ds.length); eq(ds.filter(x => x.includes(false)), [], 'on one line'); }
    // the most CMS allows: what a carrier pays and the most it may, both whole
    await p.evaluate(() => gotoView('rates')); await frame(); eq(await p.evaluate(() => [document.querySelectorAll('.cms-v').length > 2, [...document.querySelectorAll('.cms-v')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)]), [true, []], w + 'of how much');
    await ctx.close();
  }
  // the bars of a page just opened grow up from their line, in their place: they used to fly in from the corner
  { const ctx = await b.newContext({ viewport: { width: 820, height: 1000 }, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    for (const v of ['carriers', 'residuals']) {
      const f = await p.evaluate(async v => { gotoView(v); const out = [], t0 = performance.now(); while (performance.now() - t0 < 1500) { await new Promise(r => requestAnimationFrame(r));
        for (const k of document.querySelectorAll('.view.active canvas')) { const c = Chart.getChart(k), m = c && c.getDatasetMeta(0).data, l = m && m[m.length - 1]; if (l && c.config.type === 'bar' && (c.options.indexAxis || 'x') === 'x' && c.width) out.push([k.id, Math.round(l.x), Math.round(l.width), Math.round(l.y), Math.round(l.base)]); } } return out; }, v);
      const ids = [...new Set(f.map(x => x[0]))]; ok(ids.length, v + ': bars'); for (const id of ids) { const l = f.filter(x => x[0] === id), end = l[l.length - 1]; ok(l.every(x => Math.abs(x[1] - end[1]) < 2 && Math.abs(x[2] - end[2]) < 2), `${id}: in its place from the first frame`); ok(l.every(x => x[3] >= end[3] - 1 && x[3] <= end[4] + 1), `${id}: from its line up`); } }
    await ctx.close(); }
  // a phone: a long title on the Agenda takes two lines, in rows that keep one height
  { const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z')); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    for (const v of ['agenda', 'welcome']) { await p.evaluate(v => gotoView(v), v); await p.waitForTimeout(150); const q = await p.evaluate(() => [...document.querySelectorAll('.view.active .ag-row')].filter(r => r.getClientRects().length).map(r => { const k = r.getBoundingClientRect(), t = r.querySelector('.ag-txt').getBoundingClientRect(), b = r.querySelector('.ag-txt b'); return { h: Math.round(k.height), in: t.top >= k.top - 1 && t.bottom <= k.bottom + 1, lines: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)), cut: b.scrollHeight > b.clientHeight + 2 && b.textContent }; }));
      ok(q.length > 2, v + ': rows'); ok(new Set(q.map(x => x.h)).size <= 2 && q.every(x => x.in), `${v}: one height, the words inside it ${JSON.stringify([...new Set(q.map(x => x.h))])}`); eq(q.filter(x => x.cut), [], v + ': whole titles'); if (v === 'agenda') ok(q.some(x => x.lines === 2), 'some on two lines'); }
    await ctx.close(); }
  eq(errs, []); await b.close(); console.log(`tablet: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
