'use strict';
// Every table fits its card on a laptop, so no column (an Exclude box, what to offer next) has to be scrolled to; only words are
// ever cut to make room, never a figure, and each cut cell still holds its whole text. Words start at the left under a heading
// that does too. A phone keeps its cards. The same file in Roost and HiStak. Run: node test/fittables.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('fittables: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data')).body), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
  const data = Object.assign({}, now, require('../aggregate.js').buildSummary(demo.recs, {})), browser = await chromium.launch();
  const open = async (width, phone) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    return p;
  };
  const settle = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))));
  // every page: what runs past its card, figures that are cut, headings that stand elsewhere than their words
  const read = p => p.evaluate(async () => {
    const out = { tables: 0, fitted: 0, wide: [], cut: [], head: [], ends: [] }, frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
    for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))) {
      gotoView(v); await frame();
      for (const t of document.querySelectorAll('.view.active table')) {
        if (!t.offsetWidth || !t.tHead || !t.tBodies[0]) continue; out.tables++; const at = `${v} ${t.id || t.className}`; if (t.classList.contains('fit')) out.fitted++;
        let box = t.parentElement; while (box && !/auto|scroll/.test(getComputedStyle(box).overflowX) && !box.classList.contains('view')) box = box.parentElement;
        if (box && box.scrollWidth > box.clientWidth + 1) out.wide.push(`${at}: ${box.scrollWidth} in ${box.clientWidth}`);
        const H = [...t.tHead.rows[0].cells];
        // a last column of figures ends at one edge, its heading too (on a phone that is a table which stays one; cards have their own places)
        if (innerWidth > 640 || !t.classList.contains('mcards')) { const L = [...t.tBodies[0].rows].filter(r => r.cells.length === H.length && r.cells.length > 1).map(r => r.cells[r.cells.length - 1]);
          if (L.length && L.every(c => /^[-\u2212+]?\$?[\d,.]+%?$/.test(c.innerText.trim()))) { out.figures = (out.figures || 0) + 1; for (const c of [L[0], H[H.length - 1]]) if (!/right|end/.test(getComputedStyle(c).textAlign)) out.ends.push(`${at}: ${c.innerText.trim()}`); } }
        for (const r of [...t.tBodies[0].rows].slice(0, 30)) if (r.cells.length === H.length) [...r.cells].forEach((c, i) => {
          const said = c.innerText.trim(); if (!said) return;
          if (/^[-−+]?\$?[\d,.]+%?$/.test(said) && c.scrollWidth > c.clientWidth + 1) out.cut.push(`${at}: ${said}`);
          if (i && r === t.tBodies[0].rows[0]) { const a = getComputedStyle(H[i]).textAlign, b = getComputedStyle(c).textAlign; if (/[a-z]{3}/i.test(said) && !/\d/.test(said) && a !== b && c.children.length < 2) out.head.push(`${at}: ${H[i].innerText} ${a}, its words ${b}`); }
        });
      }
    }
    return out;
  });
  try {
    const [laptop, desk, phone] = await Promise.all([1280, 1440, 390].map(open));
    const [L, D, P] = await Promise.all([laptop, desk, phone].map(read));
    ok(L.tables > 40 && L.fitted > 5, `the laptop's tables were read, and some needed fitting (${L.tables}, ${L.fitted})`);
    for (const [name, r] of [['1280 px', L], ['1440 px', D]]) { eq(r.wide, [], `${name}: every table fits its card`); eq(r.cut, [], `${name}: no figure is cut`); eq(r.head, [], `${name}: a heading stands over its words`); }
    // a tablet, and half of a big screen: amounts in Largest clawbacks and the newest rates ran off the card here
    await Promise.all([768, 820, 960, 1024].map(async w => { const p = await open(w), r = await read(p); eq(r.wide, [], `${w} px: every table fits its card`); eq(r.cut, [], `${w} px: no figure is cut`); eq(r.head, [], `${w} px: a heading stands over its words`);
      const y = await p.evaluate(async () => { gotoView('rates'); await new Promise(r => setTimeout(r, 400)); const g = [...document.querySelectorAll('#rtTable .rt-yrs .rt-chips')];
        const bad = g.filter(c => { const k = [...c.children], e = k[k.length - 1]; return !e.offsetWidth || e.getBoundingClientRect().right > c.closest('.tablecard').getBoundingClientRect().right || k.some(x => !x.offsetWidth) && !k.every(x => c.title.includes(x.textContent.trim())); });
        const days = [...document.querySelectorAll('#convPolTable td:first-child')].filter(c => c.scrollWidth > c.clientWidth + 1).length; return { n: g.length, bad: bad.length, days }; });
      ok(y.n > 5 && !y.bad && !y.days, `${w} px: the newest year of every rate shows, and an older one left out is still said (${JSON.stringify(y)})`); await p.context().close(); }));
    for (const [name, r] of [['1280 px', L], ['a phone', P]]) { ok(r.figures > 2, `${name}: ${r.figures} tables end in figures`); eq(r.ends, [], `${name}: a last column of figures ends at one edge`); }
    eq(P.fitted, 0, 'a phone has cards, nothing to fit'); eq(P.cut, [], 'a phone: no figure is cut');

    // the phone's own text size turned up (Android's Largest was 130% and is now 200%): cards go two across, small tables get closer, and every figure still shows whole
    const large = async w => { const c = await browser.newContext({ viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.addCookies(A.cookieFor()); const p = await c.newPage();
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } }); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      return p.evaluate(async () => { const out = { plain: [], label: [], cut: [], split: [], two: 0, tall: 0, box: [], boxes: 0 }, frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));
        const views = [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)), tables = () => [...document.querySelectorAll('.view.active table')].filter(t => t.offsetWidth);
        const cut = v => { for (const t of tables()) for (const c of t.querySelectorAll('td')) if (/\d/.test(c.textContent) && c.textContent.trim().length < 18 && c.clientWidth && c.scrollWidth > c.clientWidth + 1 && !c.classList.contains('mc-title')) out.cut.push(`${v} ${t.id || t.className}: ${c.textContent.trim()}`); };
        // a sum on two lines reads as another one ("$46,99" over "8")
        const split = v => { const w = document.createTreeWalker(document.querySelector('.view.active'), 4), k = document.createRange(); let n; while ((n = w.nextNode())) { const m = /[-\u2212]?\$[\d,.]*\d/.exec(n.data); if (!m || !n.parentElement.checkVisibility() || !n.parentElement.getClientRects().length) continue;
          k.setStart(n, m.index + (/\$/.exec(m[0]).index)); k.setEnd(n, m.index + m[0].length); const q = [...k.getClientRects()]; if (q.length > 1 && q[q.length - 1].top - q[0].top > 8) out.split.push(`${v}: ${m[0]}`); } };
        for (const v of views) { gotoView(v); await frame(); split('usual size, ' + v); if (tables().some(t => t.classList.contains('c2'))) out.plain.push(v); cut('usual size, ' + v); for (const t of tables()) if (t.classList.contains('mcards') && !t.classList.contains('few')) for (const c of t.rows[1] ? t.rows[1].cells : []) { const s = getComputedStyle(c, '::before'); if (!c.clientWidth || !c.dataset.label || s.display === 'none' || s.whiteSpace !== 'nowrap' || !/^"/.test(s.content)) continue; const k = document.createElement('canvas').getContext('2d'); k.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; const w = k.measureText(JSON.parse(s.content)).width; if (w > c.clientWidth - 2.5) out.label.push(`${v}: ${c.dataset.label} ${Math.round(w)} of ${c.clientWidth}`); } }
        for (const z of ['130%', '200%']) { document.documentElement.style.webkitTextSizeAdjust = z;
        for (const v of views) { gotoView(v); await frame(); window.dispatchEvent(new Event('resize')); await frame(); out.two += tables().filter(t => t.classList.contains('c2')).length; cut(`${z} ${v}`); split(`${z} ${v}`); for (const g of document.querySelectorAll('.view.active .sw-tags')) if (g.firstElementChild && g.offsetHeight && g.offsetHeight < g.firstElementChild.offsetHeight) out.tall++; } }
        // the boxes that open over a page: a time, a date, a name or a phone number is never cut in them either
        document.documentElement.style.webkitTextSizeAdjust = '130%';
        for (const [box, go] of [['a to-do', () => tdOpen({})], ['a scope', () => soOpen({})], ['times to offer', () => mtOffer({ client: DATA.clients.list[0].client })], ['Call mode', () => cmOpen('followups')]]) { go(); await frame(); out.boxes++;
          for (const e of document.querySelectorAll('.td-card :is(h3,b,button,a,input[type=date]),.cm :is(h2,h3,b,button,a)')) { if (!e.checkVisibility() || !e.clientWidth) continue; let past = e.scrollWidth - e.clientWidth;
            if (e.type === 'date') { const c = e.cloneNode(); c.removeAttribute('id'); c.style.cssText = 'position:absolute;width:auto;visibility:hidden'; e.after(c); past = c.offsetWidth - e.offsetWidth; c.remove(); }
            if (past > 1) out.box.push(`${box}: ${(e.value || e.textContent).trim().slice(0, 40)}`); }
          document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await frame(); if (document.querySelector('.td-card,.cm-card')) out.box.push(`${box} stayed open`); }
        return out; }); };
    for (const [w, r] of await Promise.all([390, 360].map(async w => [w, await large(w)]))) { eq(r.cut, [], `${w} px: no figure is cut, at the usual text size or a large one`); eq(r.split, [], `${w} px: no sum is broken over two lines`); eq([r.boxes, r.box], [4, []], `${w} px: nothing is cut in the boxes over a page`); ok(r.two > 5, `${w} px: with large text cards go two across (${r.two})`); eq(r.tall, 0, `${w} px: no tag is cut through`); if (w === 390) { eq(r.label, [], 'every label has room to spare over its figure'); eq(r.plain, [], 'and stay three across at the usual size'); } }

    // a small phone, one with its display size set large, or half a window: no page (nor a client's, with a follow-up on it) is wider than the screen
    const sideways = async (w, z = '100%') => { const p = await open(w, z !== '100%'); return p.evaluate(async ([w, z]) => { document.documentElement.style.webkitTextSizeAdjust = z; const out = [], frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
      const look = at => { const past = [...document.querySelectorAll('.view.active *')].find(e => { const b = e.getBoundingClientRect(); if (!b.width || b.right <= w + 1) return false;
        for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) if (getComputedStyle(q).overflowX !== 'visible' && q.getBoundingClientRect().right <= w + 1) return false; return true; })
          || [...document.querySelectorAll('.view.active .kpi :is(.label,.val),.view.active #welNum')].find(e => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1 && e.getBoundingClientRect().left + e.scrollWidth > (e.closest('.kpi') || e.parentElement).getBoundingClientRect().right);   // or a word wider than its tile
        for (const e of document.querySelectorAll('.view.active :is(button,select)')) { if (!e.checkVisibility() || !e.offsetWidth) continue; const b = e.getBoundingClientRect(); let q = getComputedStyle(e).position === 'absolute' ? e.offsetParent : e.parentElement; while (!q.classList.contains('view') && getComputedStyle(q).overflowX !== 'hidden') q = q.parentElement;   // a button cut by the round box it is in
          if (!q.classList.contains('view') && b.right > q.getBoundingClientRect().right + 1) out.push(`${at}: the ${e.id || e.textContent.trim()} button is cut`); }
        for (const e of document.querySelectorAll('.view.active a')) { if (!e.checkVisibility() || !e.offsetWidth || e.closest('table')) continue; const b = e.getBoundingClientRect(), k = e.parentElement.getBoundingClientRect(); if (getComputedStyle(e.parentElement).overflowX === 'visible' && b.right > k.right + 1 && b.left >= k.left) out.push(`${at}: the link "${e.textContent.trim().slice(0, 30)}" runs out of its box`); }
        if (past) out.push(`${at}: ${past.tagName.toLowerCase()}.${past.getAttribute('class')} ends at ${Math.round(past.getBoundingClientRect().right)}`); };
      // no words over other words: every line of text as it shows (inside whatever cuts it), against the ones it shares a height with
      const over = at => { const T = [], w = document.createTreeWalker(document.querySelector('.view.active'), NodeFilter.SHOW_TEXT);
        while (w.nextNode()) { const s = w.currentNode.textContent.trim(), e = w.currentNode.parentElement; if (!s || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest('svg,script,style')) continue;
          let L = -1e9, R = 1e9, U = -1e9, D = 1e9; for (let q = e; q && !q.classList.contains('view'); q = q.parentElement) { const c = getComputedStyle(q); if (c.overflowX !== 'visible' || c.overflowY !== 'visible') { const b = q.getBoundingClientRect(); L = Math.max(L, b.left); R = Math.min(R, b.right); U = Math.max(U, b.top); D = Math.min(D, b.bottom); } }
          const pin = e.closest('.pc-row') && !e.closest('.pc-name') && e.closest('.pc-row').querySelector('.pc-name'); if (pin && getComputedStyle(pin).position === 'sticky') L = Math.max(L, pin.getBoundingClientRect().right);   // the carrier's name stays in sight over the months
          const r = document.createRange(); r.selectNodeContents(w.currentNode); for (const b of r.getClientRects()) { const x = { l: Math.max(L, b.left), r: Math.min(R, b.right), t: Math.max(U, b.top + b.height * .2), b: Math.min(D, b.bottom - b.height * .2), s, e }; if (x.r - x.l > 2 && x.b - x.t > 2) T.push(x); } }
        T.sort((a, b) => a.t - b.t); let said = 0; for (let i = 0; i < T.length && said < 3; i++) for (let j = i + 1; j < T.length && T[j].t < T[i].b; j++) { const a = T[i], b = T[j]; if (a.e !== b.e && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 3 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 3 && said++ < 3) out.push(`${at}: "${a.s.slice(0, 24)}" and "${b.s.slice(0, 24)}" lie over one another`); } };
      for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))) { gotoView(v); await frame(); window.dispatchEvent(new Event('resize')); await frame(); look(v); over(v); }
      const big = document.documentElement.classList.contains('bt'), row = document.querySelector('#view-reviews .rv-row'); gotoView('reviews'); await frame(); const side = getComputedStyle(row).gridTemplateColumns.split(' ').length;
      const due = DATA.clients.list.slice(0, 40); let acts = 0; for (const c of due) { openClient(c.client); await frame(); look('client ' + c.client); if (acts < 8) over('client ' + c.client); if (document.querySelector('.view.active .fu-acts')) acts++; }
      // and the boxes over a page: every heading and button whole, none past its box
      if (z !== '100%') for (const [box, go] of [['a to-do', () => tdOpen({})], ['a scope', () => soOpen({})], ['times to offer', () => mtOffer({ client: DATA.clients.list[0].client })], ['Call mode', () => cmOpen('followups')]]) { go(); await frame(); const card = document.querySelector('.td-card,.cm').getBoundingClientRect();
        for (const e of document.querySelectorAll('.td-card :is(h3,b,button,a),.cm :is(h2,h3,b,button,a)')) { if (!e.checkVisibility() || !e.clientWidth) continue; const over = e.scrollWidth - e.clientWidth, b = e.getBoundingClientRect(); if (over > 1 || b.right > card.right + 1) out.push(`${box}: ${e.textContent.trim().slice(0, 40)}`); }
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await frame(); }
      return { out, acts, big, side }; }, [w, z]); };
    for (const [w, r] of (await Promise.all([[660], [360], [320], [390, '130%'], [390, '200%'], [360, '200%'], [768, '200%'], [844, '130%'], [844, '200%']].map(async ([w, z]) => [`${w} px${z ? ' at ' + z : ''}`, await sideways(w, z)])))) { eq(r.out, [], `${w}: nothing past the screen`); ok(r.acts > 0, `${w}: a client with a follow-up was among them`); if (!w.startsWith('660')) eq([r.big, r.side], w.endsWith('200%') ? [true, 1] : [false, parseInt(w, 10) > 640 ? 3 : 2], `${w}: what stands side by side goes under each other only when the words are half again as big`); }

    // Convention's last column holds a control: all of it is inside the card
    await laptop.evaluate(() => gotoView('convention')); await settle(laptop);
    const box = await laptop.evaluate(() => { const c = document.querySelector('#convPolTable .convExcl').getBoundingClientRect(), k = document.querySelector('#convPolTable').closest('.tablecard').getBoundingClientRect(); return { right: c.right, card: k.right }; });
    ok(box.right <= box.card, `the Exclude box is on the card: ${JSON.stringify(box)}`);

    // a table too wide for its card: words give way, figures don't, and the text is all still there; with room again it's as it was
    const T = async (words, w) => { await laptop.evaluate(([words, w]) => { gotoView('convention'); const t = document.querySelector('#convFamTable'), k = t.closest('.tablecard'); k.style.width = w; k.style.boxSizing = 'border-box';
      t.innerHTML = '<thead><tr><th>Client</th><th>Product</th><th>Notes</th><th>Premium</th></tr></thead><tbody>' + '<tr><td>DEMO, ANA</td><td>' + words + '</td><td>short note</td><td>$123,456.78</td></tr>'.repeat(3) + '</tbody>'; }, [words, w]); await settle(laptop);
      return laptop.evaluate(() => { const t = document.querySelector('#convFamTable'), k = t.closest('.tablecard'), c = [...t.tBodies[0].rows[0].cells]; return { over: k.scrollWidth - k.clientWidth, cut: c.map(x => x.scrollWidth > x.clientWidth + 1), said: c[1].textContent, fit: t.classList.contains('fit'), left: c.map(x => getComputedStyle(x).textAlign === 'left') }; }); };
    const long = 'A PRODUCT NAME THAT GOES ON AND ON FOR THE LENGTH OF TWO', a = await T(long, '460px');
    ok(a.over <= 1 && a.fit, `it fits: ${JSON.stringify(a)}`); eq(a.cut, [false, true, false, false], 'only the long words are cut'); eq(a.said, long, 'and all of them are still in the cell'); eq(a.left, [true, true, true, a.left[3]], 'words at the left');
    const b = await T('SHORT', '460px'); ok(b.over <= 1 && !b.cut.some(Boolean), `shorter words: nothing is cut any more: ${JSON.stringify(b)}`);
    const c = await T(long, ''); eq([c.fit, c.cut.some(Boolean)], [false, false], 'a wider card: the whole text again');
  } finally { await browser.close(); }
  console.log(`fittables: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
