// "What's new": updates put themselves in, so the app says what they brought, once, and shows where it is. Every line is looked
// for on the real pages. The same file in Roost and HiStak.   Run: node test/news.test.js
'use strict';
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('news: skipped (no browser)'); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js'); await start(); const b = await chromium.launch(), bad = [];
  try { for (const width of [1280, 390]) {
    const ctx = await b.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce', ...(width < 500 ? { hasTouch: true, isMobile: true } : {}) }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.clock.install({ time: new Date('2027-01-04T15:00:00Z') });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u = u + (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
    const load = async () => { await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('welcome')); }; await load();
    const L = await p.evaluate(() => NEWS); eq(L.map(x => x[0]), L.map(x => x[0]).sort().reverse(), 'the newest first'); ok(L.length >= 8 && new Set(L.map(x => x[1])).size === L.length);
    for (const x of L) { ok(x.length === 5 && /^\d{4}-\d{2}-\d{2}$/.test(x[0]), x[1]); ok(x[1].length <= 32 && x[2].length <= 170, `${x[1]}: short enough to be read`); ok(!/[—→]/.test(x[1] + x[2]), x[1]); }
    // Home says so, and the menu counts them; opening it takes both away, also after the app is opened again
    const said = () => p.evaluate(() => { const e = document.getElementById('welNews'); return e.hidden ? '' : e.innerText.replace(/\s+/g, ' ').trim(); }), badge = () => p.evaluate(() => { const e = document.getElementById('nwBadge'); return e.hidden ? '' : e.textContent; });
    ok((await said()).includes(`${L.length} new things`), await said()); ok((await said()).includes(L[0][1])); eq(await badge(), String(L.length));
    await p.click('#welNews'); await p.waitForSelector('#nwBg .nw-row'); eq(await p.$$eval('#nwBg .nw-row b', l => l.map(x => x.textContent)), L.map(x => x[1])); eq(await p.$$eval('#nwBg .nw-row.new', l => l.length), L.length);
    ok(await p.evaluate(() => { const c = document.querySelector('#nwBg .td-card').getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; }), 'fits the window'); eq([await said(), await badge()], ['', '']);
    eq(await p.$$eval('#nwBg .nw-day', l => l.length), new Set(L.map(x => x[0])).size, 'one heading a day'); await p.keyboard.press('Escape'); eq(await p.$('#nwBg'), null); eq(await p.evaluate(() => document.activeElement.id === 'welNews' || document.activeElement === document.body), true); await load(); eq([await said(), await badge()], ['', '']);
    // one more line in a later update is new, and only that one
    await p.evaluate(d => { NEWS.unshift([d, 'Something else', 'How to use it.', 'goals', '#goalInput']); nwHome(); }, L[0][0]); ok(/^.{0,3}One new thing: Something else/.test(await said()), await said()); await p.evaluate(() => nwOpen()); eq(await p.$$eval('#nwBg .nw-row.new b', l => l.map(x => x.textContent)), ['Something else']); await p.evaluate(() => { nwClose(); NEWS.shift(); });
    // old news is not news, also for somebody who never opened it
    eq(await p.evaluate(() => { localStorage.removeItem('newsSeen'); const t = isoToday; window.isoToday = () => '2027-06-01'; const n = nwNew().length; window.isoToday = t; return n; }), 0); eq(await p.evaluate(() => { const c = DATA.statement_count; DATA.statement_count = 0; const n = nwNew().length; DATA.statement_count = c; return n; }), 0, 'a new book has nothing to compare with');
    // Show me ends on the thing itself, in sight
    for (let i = 0; i < L.length; i++) {
      await p.evaluate(() => { document.querySelectorAll('.how-ring').forEach(x => x.classList.remove('how-ring')); gotoView('overview'); nwOpen(); }); await p.click(`#nwBg [data-nw="go"][data-i="${i}"]`); eq(await p.$('#nwBg'), null);
      const r = await (async () => { for (let k = 0; k < 40; k++) { await p.clock.runFor(100); const r = await p.evaluate(() => { const e = document.querySelector('.how-ring'); if (!e) return null; const q = e.getBoundingClientRect(); return { view: document.querySelector('.view.active').id.slice(5), seen: q.bottom > 0 && q.top < innerHeight && q.right > 0 && q.left < innerWidth }; }); if (r && r.seen) return r; } return p.evaluate(() => ({ view: document.querySelector('.view.active').id.slice(5), ring: !!document.querySelector('.how-ring') })); })();
      n++; if (!r.seen || (L[i][3] && r.view !== L[i][3])) bad.push(`${width} ${L[i][1]}: ${JSON.stringify(r)}`); }
    // from Search, from the menu, and by asking
    await p.evaluate(() => openCmdk()); await p.fill('#cmdkInput', 'whats new'); await p.evaluate(() => [...document.querySelectorAll('#cmdkList .cmdk-item')].find(x => /What’s new/.test(x.textContent)).click()); await p.clock.runFor(400); await p.waitForSelector('#nwBg'); await p.click('#nwBg [data-nw="close"]');
    await p.evaluate(() => document.querySelector('#nav [data-nw="open"]').click()); await p.waitForSelector('#nwBg'); ok(!await p.evaluate(() => document.body.classList.contains('nav-open'))); eq(errs, []); await ctx.close();
  } } finally { await b.close(); }
  eq(bad, []); console.log(`news: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
