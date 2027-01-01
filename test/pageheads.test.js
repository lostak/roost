'use strict';
// The phone's top bar and the line each page opens with (the TOP BAR AND PAGE HEADS block), the same in Roost and HiStak.
// In the real app on the sample numbers: on a phone the bar is one row and everything else in it is under one button, each
// with its name; on a computer nothing is folded away. Every page says what it is for in one line, its whole text is there
// on request, word for word, and the page's first figure comes up on the first screen.
// The same file in Roost and HiStak. Run: node test/pageheads.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const files = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8'));
const src = files.map(t => (t.match(/\/\/ =+ TOP BAR AND PAGE HEADS =+[\s\S]*?\/\/ =+ TOP BAR AND PAGE HEADS end =+/) || [])[0]).find(Boolean);
ok(src, 'the block is on the page');
const LINES = new Function(`return ${/const PAGE_LINE=(\{[\s\S]*?\});\n/.exec(src)[1]}`)();
for (const [v, t] of Object.entries(LINES)) { ok(t.length <= 90 && /[a-z]\.$/.test(t), `${v}: one short sentence (${t.length})`); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`pageheads: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const browser = await chromium.launch(); try {
    const open = async (width, height) => {
      const phone = width < 641, ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' });
      await ctx.addCookies(A.cookieFor()); const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
      await page.goto(A.HOME); await page.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); return { page, ctx, errors };
    };
    // what each page's own text was, before the block folds it
    const html = files[files.length - 1];
    const { page: raw, ctx: rawCtx } = await open(1366, 820);
    const whole = await raw.evaluate(h => { const d = new DOMParser().parseFromString(h, 'text/html'), o = {}; d.querySelectorAll('.view > .banner:not([id]),.view > .mon-lede').forEach(e => { if (e.textContent.trim()) o[e.parentElement.id.slice(5)] = e.textContent.replace(/\s+/g, ' ').trim(); }); return o; }, html);
    ok(Object.keys(whole).length >= 38, 'the pages with an introduction (' + Object.keys(whole).length + ')');
    eq(Object.keys(LINES).filter(v => !html.includes(`id="view-${v}"`)), [], 'every line belongs to a page');

    // ---------- a computer: nothing folded away ----------
    const wide = await raw.evaluate(() => ({ more: $('#abMore').offsetWidth, menu: [...document.querySelectorAll('#abMenu .btn')].filter(b => !b.closest('.palettepop') && !b.closest('[data-hide]') && b.offsetWidth).length, names: [...document.querySelectorAll('.ab-l')].filter(x => x.offsetWidth).length, h: $('.appbar').offsetHeight }));
    ok(wide.more === 0 && wide.menu >= 5 && wide.names === 0 && wide.h < 80, 'a computer shows its buttons in the bar as before: ' + JSON.stringify(wide));
    await rawCtx.close();

    for (const [w, h] of [[320, 568], [390, 844], [640, 360]]) {
      const { page, ctx, errors } = await open(w, h), at = `${w} px: `;
      const bar = () => page.evaluate(() => { const b = $('.appbar'), kids = [...b.children].filter(e => e.offsetWidth && getComputedStyle(e).position !== 'absolute').map(e => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, t: r.top + r.height / 2, l: r.left, r: r.right, w: r.width, h: r.height, tap: e.matches('button,a') }; }); return { h: b.offsetHeight, over: document.documentElement.scrollWidth - innerWidth, kids }; });
      const b = await bar();
      ok(b.h <= 66 && b.kids.every(k => Math.abs(k.t - b.kids[0].t) < 3), at + 'the bar is one row (' + b.h + ')');
      ok(b.over <= 0 && b.kids.every((k, i) => k.l >= 0 && k.r <= w && (!i || k.l >= b.kids[i - 1].r - 0.5)), at + 'inside the screen, nothing over another: ' + JSON.stringify(b.kids));
      ok(b.kids.filter(k => k.tap).length === 4 && b.kids.filter(k => k.tap).every(k => k.w >= 40 && k.h >= 40), at + 'menu, Search, Upload and More, each easy to hit: ' + JSON.stringify(b.kids));
      // ---------- under the button ----------
      const openMenu = async () => { await page.tap('#abMore'); await page.waitForTimeout(60); }, isOpen = () => page.evaluate(() => $('#abMenu').classList.contains('open') && $('#abMenu').offsetHeight > 0 && $('#abMore').getAttribute('aria-expanded') === 'true');
      ok(!(await isOpen()) && await page.evaluate(() => $('#abMenu').offsetHeight === 0), at + 'closed to start with');
      await openMenu(); ok(await isOpen(), at + 'a tap opens it');
      const m = await page.evaluate(() => { const q = $('#abMenu').getBoundingClientRect(); return { box: [q.left, q.top, q.right, q.bottom], scrolls: $('#abMenu').scrollHeight > $('#abMenu').clientHeight ? getComputedStyle($('#abMenu')).overflowY : 'fits', rows: [...document.querySelectorAll('#abMenu .btn')].filter(b => !b.closest('.palettepop') && b.offsetWidth).map(b => ({ t: b.innerText.replace(/[^\w ]/g, '').trim(), h: b.offsetHeight, w: b.offsetWidth })) }; });
      ok(m.box[0] >= 0 && m.box[2] <= w && m.box[3] <= h && ['fits', 'auto'].includes(m.scrolls), at + 'all of it on the screen: ' + JSON.stringify(m.box));
      for (const want of A.HISTAK ? ['Refresh', 'Export to device', 'Take the tour', 'Color theme', 'Dark', 'Settings', 'Sign out'] : ['Refresh', 'Export', 'Phone sync', 'Take the tour', 'Color theme', 'Dark']) ok(m.rows.some(r => r.t === want), at + `"${want}" is in it, by name: ${m.rows.map(r => r.t)}`);
      ok(m.rows.every(r => r.t && r.h >= 48 && r.w > 200), at + 'each a full row with its name');
      await page.keyboard.press('Escape'); await page.waitForTimeout(40); ok(!(await isOpen()), at + 'Escape closes it');
      await openMenu(); await page.touchscreen.tap(12, h - 12); await page.waitForTimeout(60); ok(!(await isOpen()), at + 'so does a tap beside it');
      await openMenu(); await page.goBack().catch(() => {}); await page.waitForTimeout(150); ok(!(await isOpen()) && await page.evaluate(() => typeof DATA !== 'undefined'), at + 'and Back, which stays on the page');
      await openMenu(); const was = await page.evaluate(() => document.body.classList.contains('dark'));
      await page.tap('#themeBtn'); await page.waitForTimeout(60); ok(await isOpen() && was !== await page.evaluate(() => document.body.classList.contains('dark')), at + 'the theme changes with the list still open');
      await page.tap('#abMenu .btn:has-text("Color theme")'); await page.waitForTimeout(120);
      ok(await isOpen() && await page.evaluate(() => { const p = $('#palettePop').getBoundingClientRect(), m = $('#abMenu').getBoundingClientRect(); return p.height > 60 && p.left >= m.left && p.right <= m.right; }), at + 'the colours open inside it');
      await page.tap('#themeBtn'); await page.tap('#abMenu .btn:has-text("Take the tour")'); await page.waitForTimeout(150); ok(!(await isOpen()), at + 'an action closes it');
      await page.keyboard.press('Escape'); await page.waitForTimeout(60);

      // ---------- the pages ----------
      const late = [];
      for (const v of Object.keys(whole)) {
        await page.evaluate(x => gotoView(x), v); await page.waitForTimeout(40);
        const head = () => page.evaluate(x => { const s = document.querySelector(`#view-${x} > .pi`); if (!s) return null; const q = s.getBoundingClientRect(), f = [...document.querySelectorAll(`#view-${x} > *`)].find(e => e !== s && !e.matches('.mon-head,h2,.section') && e.offsetHeight > 8 && (s.compareDocumentPosition(e) & 4)); const btn = s.querySelector('.pi-more');
          return { said: [...s.childNodes].filter(c => c !== btn && !c.hidden).map(c => c.textContent).join('').replace(/\s+/g, ' ').trim(), bg: getComputedStyle(s).backgroundColor + getComputedStyle(s).backgroundImage, h: q.height, first: f ? f.getBoundingClientRect().top + scrollY : 0, btn: btn && btn.textContent, exp: btn && btn.getAttribute('aria-expanded') }; }, v);
        const a = await head(); ok(a, at + v + ' has its line'); ok(a.bg === 'rgba(0, 0, 0, 0)none', at + v + ': quiet text, not a block of color');
        if (!a.btn) { continue; }   // short enough, or written by the page itself each time
        ok(a.said.length <= 110 && /[.!?]$/.test(a.said), at + `${v} opens on one sentence: ${a.said}`); if (LINES[v]) eq(a.said, LINES[v], at + v + ': its own line');
        if (a.first > 420) late.push(v + ' ' + Math.round(a.first));
        await page.evaluate(x => document.querySelector(`#view-${x} > .pi .pi-more`).click(), v); const c = await head();
        eq([c.btn, c.exp], ['Less', 'true'], at + v + ' says it is open'); if (!/\d{4}/.test(whole[v])) eq(c.said, v === 'reviews' ? await page.evaluate(() => document.getElementById('rvLede').dataset.said.slice(DATA.reviews.season.lede.length)) : whole[v], at + v + ': the whole text, word for word');
        await page.evaluate(x => document.querySelector(`#view-${x} > .pi .pi-more`).click(), v); eq((await head()).said, a.said, at + v + ' folds again');
      }
      // a page's own actions: on one row from 390 px, Print and CSV as signs, and always with a name
      if (w < 641) for (const v of ['ready', 't65', 'prospects', 'touch', 'reviews', 'newclients', 'scorecard', 'referrals']) { await page.evaluate(x => gotoView(x), v); await page.waitForTimeout(40);
        const acts = await page.evaluate(x => [...document.querySelectorAll(`#view-${x} .mon-acts>.btn`)].filter(b => b.offsetWidth).map(b => { const r = b.getBoundingClientRect(); return { t: Math.round(r.top), w: r.width, r: r.right, word: b.innerText.replace(/[^\w ]/g, '').trim(), name: b.getAttribute('aria-label') || b.innerText.trim() }; }), v);
        ok(acts.length && acts.every(b => b.w >= 40 && b.r <= w && /[A-Za-z]{3}/.test(b.name)), at + v + ': its buttons fit and each has a name ' + JSON.stringify(acts));
        const short = acts.filter(b => b.name === 'CSV' || b.name === 'Print / PDF'); ok(short.length && (w !== 640 ? short.every(b => !b.word) : true), at + v + ': Print and CSV are signs on a phone');
        if (w === 390) eq(new Set(acts.map(b => b.t)).size, 1, at + v + ': on one row'); }
      // a page with only Print and CSV: both beside its name; no row of tabs leaves its last one alone; names beside a graph keep off each other; lines of business are whole words and how many more
      if (w < 641) { const tidy = await page.evaluate(async () => { const out = [], up = e => e.getBoundingClientRect(), on = e => e.getClientRects().length > 0;
          for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)).filter(v => v !== 'client')) { gotoView(v); await new Promise(r => setTimeout(r, 60)); const V = document.querySelector('.view.active');
            for (const s of [...V.querySelectorAll('.seg')].filter(on)) { const rows = {}; [...s.children].filter(on).forEach(b => { const t = Math.round(up(b).top); rows[t] = (rows[t] || 0) + 1; }); const r = Object.values(rows); if (innerWidth >= 360 && r.length > 1 && r[r.length - 1] === 1) out.push(`${v} ${s.id || s.className}: ${r}`); }
            const a = V.querySelector('.mon-head .mon-acts'), h = V.querySelector('.mon-head h2'); if (a && h && on(a) && innerWidth >= 390 && [...a.children].filter(on).length <= 2 && up(a).top > up(h).bottom) out.push(v + ': its signs on a row of their own'); }
          for (const [v, k] of [['products', 'prodNet'], ['products', 'prodMix'], ['carriers', 'newBar']]) { gotoView(v); await new Promise(r => setTimeout(r, 60)); const c = charts[k]; if (!c) continue; const y = c.scales.y, n = c.data.labels.length, step = n > 1 ? Math.abs(y.getPixelForValue(1) - y.getPixelForValue(0)) : 99, two = y.ticks.some(t => Array.isArray(t.label)); if (c.options.indexAxis === 'y' && step < (two ? 27 : 14)) out.push(`${k}: a name every ${Math.round(step)} px`); if (c.options.indexAxis === 'y' && c.scales.x.labelRotation) out.push(k + ': slanting figures'); }
          gotoView('clients'); await new Promise(r => setTimeout(r, 60)); const L = DATA.clients.list, by = Object.fromEntries(L.map(c => [encodeURIComponent(c.client), c.families]));
          for (const [i, tr] of document.querySelectorAll('#cliTable tr:has(td.cl-lines)').entries()) { const td = tr.querySelector('.cl-lines'), f = filteredClients()[i].families, chips = [...td.querySelectorAll('.chip')].filter(on), more = chips.find(c => c.classList.contains('cl-n')), shown = chips.length - (more ? 1 : 0); if (shown + (more ? Number(more.textContent.slice(1)) : 0) !== f.length || (innerWidth >= 390 && chips.some(c => up(c).right > up(td).right + 1))) out.push('clients: ' + td.textContent); }
          return out; }); eq(tidy, [], at + 'nothing alone, nothing overlapping, nothing cut'); }
      // what is under the pointer stands still: a button or card that lifts when pointed at flickers at its own edge
      if (w > 640) { await page.evaluate(() => { gotoView('expenses'); scrollTo(0, 0); }); await page.waitForTimeout(80);
        for (const q of ['#coBox [data-bk="file"]', '#expKpis .kpi', '#coBox', '.nav a:not(.active)']) { const b = await page.locator(q).first().boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height - 0.5); await page.waitForTimeout(350);
          eq(await page.evaluate(async x => { const e = document.querySelector(x), s = new Set(); for (let i = 0; i < 6; i++) { await new Promise(r => requestAnimationFrame(r)); const r = e.getBoundingClientRect(); s.add([r.x, r.y].map(v => Math.round(v * 10) / 10).join()); } return [...s]; }, q), [[b.x, b.y].map(v => Math.round(v * 10) / 10).join()], at + q + ' stands still under the pointer'); } }
      // a client is called the same on every page: "Tester, Jack", never the capitals of a statement
      // a phone's first screen: a page's controls stand in one row each, and a note changes with the day without losing its "More"
      if (w === 390) { const rows = await page.evaluate(async () => { const tops = (v, sel) => { gotoView(v); return new Set([...document.querySelectorAll('#view-' + v + ' ' + sel)].filter(e => e.getClientRects().length).map(e => Math.round((e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 8))).size; };
          return { agenda: tops('agenda', '.mon-acts>.btn'), calls: tops('followups', '.fu-chip'), tools: tops('followups', '.fu-tools>*'), touch: tops('touch', '#tcShow button'), slides: (() => { gotoView('followups'); const f = document.getElementById('fuFilters'); return f.scrollWidth > f.clientWidth; })() }; });
        eq(rows, { agenda: 1, calls: 1, tools: 1, touch: 1, slides: true }, at + 'one row of controls each');
        const rv = () => page.evaluate(() => { gotoView('reviews'); renderReviews(); const l = document.getElementById('rvLede'); return [l.innerText.replace(/\s*More$/, ''), DATA.reviews.season.lede, l.querySelectorAll('.pi-more').length, l.getBoundingClientRect().height < 70]; });
        for (let k = 0; k < 2; k++) { const [said, want, more, low] = await rv(); ok(said === want && more === 1 && low, at + `the season's line, and one More (${said})`); }
        await page.click('#rvLede .pi-more'); ok(/due a review once a season/.test(await page.locator('#rvLede').innerText()), at + 'More opens the rest'); }
      if (w === 1366 || w === 390) { const loud = await page.evaluate(async () => { const out = {}, seen = v => { const m = document.querySelector('.view.active').innerText.match(/\b[A-Z][A-Z'-]+, [A-Z][A-Z'-]+\b/g); if (m) out[v] = m.slice(0, 2); };
          for (const v of [...document.querySelectorAll('section.view')].map(x => x.id.slice(5)).filter(v => v !== 'client')) { gotoView(v); await new Promise(r => setTimeout(r, 20)); seen(v); }
          openClient(DATA.clients.list[0].client); await new Promise(r => setTimeout(r, 300)); if (!document.getElementById('cliDetailName').getClientRects().length) out.client = 'not opened'; seen('client'); return out; });
        eq(loud, {}, at + 'names as people write them');
        eq(await page.evaluate(() => ["O'BRIEN, PAT", 'MCDONALD, ANN', "D'ANGELO, VI", 'SMITH-JONES, AL', 'ACME LLC', "WOMEN'S PLAN"].map(x => titleize(x).replace(/&#39;/g, "'"))), ["O'Brien, Pat", 'McDonald, Ann', "D'Angelo, Vi", 'Smith-Jones, Al', 'Acme LLC', "Women's Plan"], at + 'with the capitals names have'); }
      if (w === 390) eq(late, [], at + 'the figures start in the upper half of the first screen');
      eq(errors, [], at + 'no error on the page'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`pageheads: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
