'use strict';
// A phone's lists and long notes, on the real pages with the demo book. Each row: what it is and its figure on one line, the
// words over the whole width, the buttons at the foot, choices on lines of their own. A long note: its first lines and More,
// whole again on a tap, on paper and on a computer, and still folded after the page wrote it anew. A long list starts with ten.
// The same file in Roost and HiStak. Run: node test/phonerows.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('phonerows: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), browser = await chromium.launch();
  const open = async width => {
    const ctx = await browser.newContext({ viewport: { width, height: 840 }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    return p;
  };
  const go = async (p, v) => { await p.evaluate(v => { gotoView(v); }, v); await p.waitForTimeout(350); };
  const LISTS = [['retention', 'rv'], ['reviews', 'rv'], ['t65', 't6'], ['prospects', 'pq'], ['apps', 'ap'], ['touch', 'tc']];

  for (const width of [360, 412]) {
    const p = await open(width);
    for (const [view, k] of LISTS) {
      await go(p, view);
      const rows = await p.evaluate(k => [...document.querySelectorAll(`.view.active .${k}-row`)].filter(e => e.offsetHeight).slice(0, 12).map(row => {
        const R = row.getBoundingClientRect(), c = getComputedStyle(row), at = s => { const e = row.querySelector(':scope > ' + s); return e && e.offsetHeight ? e.getBoundingClientRect() : null; };
        const pill = at('.rd-pill'), key = at(`.${k}-key`), main = at(`.${k}-main`), acts = at(`.${k}-acts`), foot = R.bottom - parseFloat(c.paddingBottom);
        const A = row.querySelector(`:scope > .${k}-acts`), sel = A ? [...A.querySelectorAll(':scope > select')].filter(e => e.offsetHeight).map(e => e.getBoundingClientRect()) : [], btn = A ? [...A.querySelectorAll(':scope > .btn')].filter(e => e.offsetHeight).map(e => e.getBoundingClientRect()) : [];
        return { said: row.textContent.trim().slice(0, 40), wide: main.width / row.clientWidth, line: !pill || !key || (key.top < pill.bottom && key.left >= pill.right), above: (!key || key.bottom <= main.top + 1) && (!pill || pill.bottom <= main.top + 1),
          foot: !acts || Math.abs(acts.bottom - foot) <= 1.5, choices: sel.every(s => btn.every(b => b.bottom <= s.top + 1 || b.top >= s.bottom - 1)), inside: [pill, key, main, acts, ...sel, ...btn].every(r => !r || (r.left >= R.left - 1 && r.right <= R.right + 1)) };
      }), k);
      ok(rows.length >= 2, `${width}px ${view}: rows to look at`);
      for (const r of rows) eq([r.wide > 0.98, r.line, r.above, r.foot, r.choices, r.inside], [true, true, true, true, true, true], `${width}px ${view}, "${r.said}": words over the whole width, the figure beside the label above them, the buttons at the foot, choices on their own line, nothing outside`);
    }
    // ---- a row is one line of buttons; its "⋯" opens the rest of it and leaves the others where they are ----
    for (const [view, list, most] of [['reviews', '#rvList > li', 215], ['t65', '#t6List > li', 290], ['prospects', '#pqList > li', 225], ['touch', '#tcList > li', 180], ['followups', '#fuList > .fu-item', 200], ['disputes', '#dpList > .dp-item', 380]]) {
      await go(p, view); const look = i => p.evaluate(([s, i]) => { const L = [...document.querySelectorAll(s)], r = L[i], a = r.querySelector('[class$="-acts"]'), on = [...a.querySelectorAll('.btn,select')].filter(e => e.offsetHeight), m = a.querySelector('.row-more');
        return { heights: L.map(e => e.offsetHeight), lines: new Set(on.map(e => Math.round((e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 20))).size, on: on.length, all: [...a.querySelectorAll('.btn,select')].length, more: m && [m.textContent, m.getAttribute('aria-expanded'), m.getAttribute('aria-label'), m.offsetWidth >= 44, m.offsetHeight >= 32], cut: [...r.querySelectorAll('p,span,div')].some(e => getComputedStyle(e).webkitLineClamp !== 'none'), text: r.textContent }; }, [list, i]);
      const rows = (await look(0)).heights.length, at = []; for (let i = 0; i < rows; i++) { const x = await look(i); eq(x.lines, 1, `${width}px ${view} ${i}: one line of buttons`); if (x.more) at.push(i); ok(x.all === x.on || x.more, `${view} ${i}: what doesn't fit is behind the dots`); }
      const shut = await look(at[0]); ok(shut.heights[0] <= most, `${width}px ${view}: a row is at most ${most}px (${shut.heights[0]})`); eq([shut.more[0], shut.more[1], /^More: \S/.test(shut.more[2]), shut.more[3], shut.more[4]], ['⋯', 'false', true, true, true], `${view}: a button that names the row`);
      await p.locator(list).nth(at[0]).locator('.row-more').click(); const wide = await look(at[0]); eq([wide.on, wide.cut, wide.more[1], wide.text], [wide.all, false, 'true', shut.text], `${view}: open, every button and the whole text`); eq(wide.heights.filter((h, i) => i !== at[0]), shut.heights.filter((h, i) => i !== at[0]), `${view}: the other rows stay as they are`);
      await p.locator(list).nth(at[0]).locator('.row-more').click(); eq((await look(at[0])).heights, shut.heights, `${view}: and closed again`);
      await p.emulateMedia({ media: 'print' }); const paper = await p.evaluate(s => [...document.querySelectorAll(s)].every(r => ![...r.querySelectorAll('p,span,div')].some(e => e.offsetHeight && getComputedStyle(e).webkitLineClamp !== 'none')) && ![...document.querySelectorAll('.row-more')].some(e => e.offsetHeight), list); ok(paper, `${view}: on paper the whole text, no dots`); await p.emulateMedia({ media: null });
    }
    // ---- long notes ----
    await go(p, 't65');
    const foot = () => p.evaluate(() => { const e = document.querySelector('.view.active .mon-foot'), b = e.querySelector('.note-more'), c = getComputedStyle(e); return { h: e.clientHeight, line: parseFloat(c.lineHeight), more: b && b.textContent, open: b && b.getAttribute('aria-expanded'), whole: e.textContent.length }; });
    const shut = await foot(); ok(shut.h <= shut.line * 1.3 && shut.more === 'More' && shut.open === 'false' && shut.whole > 500, `${width}px: "How it works" is one line, its text still there`);
    await p.evaluate(() => document.querySelector('.view.active .mon-foot .note-more').click()); const wide = await foot();
    ok(wide.h > shut.line * 8 && wide.more === 'Less' && wide.open === 'true', 'More opens all of it');
    await go(p, 'agenda'); await go(p, 't65'); eq((await foot()).more, 'Less', 'and it stays open while you look around');
    await p.evaluate(() => document.querySelector('.view.active .mon-foot .note-more').click()); eq((await foot()).h, shut.h, 'Less folds it again');
    const left = await p.evaluate(async () => { const out = []; for (const s of document.querySelectorAll('section.view')) { gotoView(s.id.slice(5)); await new Promise(r => setTimeout(r, 120));
      for (const e of document.querySelectorAll('.view.active p.hint')) if (e.offsetHeight && !e.querySelector('button:not(.note-more),input,select,.chip') && e.clientHeight / parseFloat(getComputedStyle(e).lineHeight) >= 5.5) out.push(s.id + ': ' + e.textContent.slice(0, 40)); } return out; });
    eq(left, [], `${width}px: no note on any page fills more than five lines`);
    // written anew by the page: folded again, with its button
    await go(p, 'value'); const anew = await p.evaluate(async () => { const e = document.querySelector('#valNote'); if (!e.classList.contains('note-cut')) return 'was not folded'; e.innerHTML = 'Another <b>long</b> note. '.repeat(30); await new Promise(r => setTimeout(r, 60)); const long = [e.classList.contains('note-cut'), !!e.querySelector('.note-more')];
      e.textContent = 'Short now.'; await new Promise(r => setTimeout(r, 60)); return JSON.stringify([long, e.classList.contains('note-cut'), !!e.querySelector('.note-more'), e.textContent]); });
    eq(anew, JSON.stringify([[true, true], false, false, 'Short now.']), 'a note the page writes anew is folded if it is long and whole if it is short');
    // paper has all of it
    await go(p, 't65'); await p.emulateMedia({ media: 'print' }); const paper = await p.evaluate(() => { const e = document.querySelector('.view.active .mon-foot'), b = e.querySelector('.note-more'); return [e.scrollHeight <= e.clientHeight + 1, !b || !b.offsetHeight]; }); eq(paper, [true, true], 'on paper the whole note, no button'); await p.emulateMedia({ media: null });
    // the month of a row without percentages stands level with its figures
    await go(p, 'retention'); const level = await p.evaluate(() => { const mid = e => { const r = document.createRange(); r.selectNodeContents(e); const q = [...r.getClientRects()].filter(x => x.width > 2); return (q[0].top + q[q.length - 1].bottom) / 2; }; return [...document.querySelectorAll('#lpCohort tbody tr')].map(t => Math.abs(mid(t.cells[0]) - mid(t.cells[1]))); });
    ok(level.length >= 12 && Math.max(...level) <= 2, `${width}px: each month level with its figures (${Math.max(...level)}px off)`);
    // ---- long lists: ten to start with, tables under a page of other things six, the rest on a tap and on paper ----
    for (const [view, list, more] of [['reviews', '#rvList > li', '#rvMoreBar button'], ['touch', '#tcList > li', '#tcMoreBar button'], ['newclients', '#ncList > li', '#ncMoreBtn'], ['followups', '#fuList > .fu-item', '#fuMoreBar button']]) {
      await go(p, view); const count = () => p.evaluate(s => document.querySelectorAll(s).length, list); eq(await count(), 10, `${width}px ${view}: ten to start with`);
      await p.evaluate(s => document.querySelector(s).click(), more); await p.waitForTimeout(150); ok(await count() > 20, `${view}: the rest on a tap`);
    }
    await go(p, 'retention'); const tables = () => p.evaluate(() => [...document.querySelectorAll('.view.active table.mcards')].map(t => { const r = [...t.tBodies[0].rows].filter(x => !x.matches('.tot,.emptyrow')), b = t.nextElementSibling; return { all: r.length, shown: r.filter(x => x.offsetHeight).length, said: b && b.matches('.few-more') ? b.textContent : '' }; }));
    const T = await tables(); ok(T.filter(t => t.all > 9).length >= 2, 'long tables to look at');
    for (const t of T) eq([t.shown, t.said], t.all > 9 ? [6, `Show all ${t.all}`] : [t.all, ''], `${width}px retention: a table of ${t.all}`);
    await p.emulateMedia({ media: 'print' }); ok((await tables()).every(t => t.shown === t.all), 'on paper all of them'); await p.emulateMedia({ media: null });
    await p.evaluate(() => document.querySelector('#retLapseTable + .few-more').click()); const L = await p.evaluate(() => [[...document.querySelectorAll('#retLapseTable tbody tr')].every(r => r.offsetHeight), !!document.querySelector('#retLapseTable + .few-more')]); eq(L, [true, false], 'a tap shows the whole table');
    await p.context().close();
  }
  const d = await open(1280); await go(d, 't65');
  await go(d, 'retention'); eq(await d.evaluate(() => [...document.querySelectorAll('.view.active table.few')].filter(t => !/^(ann|retRisk|retLapse)Table$/.test(t.id)).length), 0, 'a computer shows the tables whole, but for three long lists'); await go(d, 't65');
  eq(await d.evaluate(() => document.querySelectorAll('.row-more,.act-x').length), 0, 'a computer has every button in its row');
  eq(await d.evaluate(() => [document.querySelectorAll('.note-more').length, document.querySelector('.view.active .mon-foot').clientHeight > 40]), [0, true], 'a computer shows the notes whole');
  await browser.close(); console.log(`phonerows: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
