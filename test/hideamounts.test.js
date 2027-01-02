// The eye at the top: every dollar amount on every page and graph is covered, for a client beside you or a shared screen,
// and the page itself stays as it is. Looked for on every page of the sample book, computer and phone, light and dark: an
// amount that can still be read fails here. The same file in Roost and HiStak.   Run: node test/hideamounts.test.js
'use strict';
const assert = require('assert');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('hideamounts: skipped, no browser here'); process.exit(0); }
const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  await start(); const b = await chromium.launch();
  const open = async (width, dark) => {
    const ctx = await b.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', ...(width < 500 ? { hasTouch: true, isMobile: true } : {}) }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) try { localStorage.setItem(k, '1'); } catch (e) {} const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
    await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); if (dark) await p.evaluate(() => applyTheme('dark')); return p; };
  // every amount in sight on the page that no cover lies over
  const bare = p => p.evaluate(() => { const o = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let seen = 0; while (w.nextNode()) { const t = w.currentNode, e = t.parentElement; if (/^(SCRIPT|STYLE|TEXTAREA)$/.test(e.nodeName) || !t.data.includes('$') || !e.checkVisibility()) continue;
    const c = (hmAt.get(t) || []).map(r => [r.startOffset, r.endOffset, r.startContainer === t && hmHl.has(r)]); for (const m of t.data.matchAll(/\$\s?\d[\d,.]*\d|\$\s?\d/g)) { seen++; if (!c.some(x => x[2] && m.index >= x[0] && m.index + m[0].length <= x[1])) o.push(t.data.slice(0, 80)); } } return { seen, left: [...new Set(o)].slice(0, 5) }; });
  for (const [width, dark] of [[1280, false], [390, true]]) {
    const p = await open(width, dark), at = `${width}: `, views = await p.evaluate(() => [...document.querySelectorAll('.view')].map(v => v.id.slice(5)).filter(v => v !== 'client')); ok(views.length > 45, 'every page');
    // off: nothing is covered, and the button says what it does
    const btn = () => p.evaluate(() => { const x = document.getElementById('hmBtn'); return [x.getAttribute('aria-label'), x.getAttribute('aria-pressed'), document.body.classList.contains('hm'), CSS.highlights.has('hm')]; }); eq(await btn(), ['Hide amounts', 'false', false, false]);
    await p.evaluate(() => gotoView('overview')); await p.waitForTimeout(600); const text = () => p.evaluate(() => { gotoView('overview'); return document.getElementById('view-overview').textContent; });
    for (let was = '', now = await text(); was !== now || await p.evaluate(() => _viewQ.length > 0);) { await p.waitForTimeout(400); was = now; now = await text(); }   // a busy machine is still drawing
    const before = await text(), shot = async () => { const q = await p.evaluate(() => { const r = document.querySelector('#view-overview .kpi .val').getBoundingClientRect(); return { x: r.x, y: r.y, width: Math.min(90, r.width), height: r.height }; }); return p.screenshot({ clip: q }); }, seen = await shot();
    if (width < 500) { await p.click('#abMore'); ok(await p.isVisible('#hmBtn .ab-l'), 'by its name in the menu'); } await p.click('#hmBtn'); eq(await btn(), ['Show amounts', 'true', true, true]); ok(await text() === before, at + 'the words of the page stay as they are');
    const covered = await shot(); ok(!covered.equals(seen), at + 'the picture changed');
    // one color all over: nothing of the figure shines through
    const colors = async png => p.evaluate(async s => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(4, Math.round(i.height * .35), 40, Math.round(i.height * .3)).data, k = new Set(); for (let j = 0; j < d.length; j += 4) k.add(d[j] + ',' + d[j + 1] + ',' + d[j + 2]); return k.size; }, png.toString('base64'));
    ok(await colors(seen) > 8, 'the figure was there'); eq(await colors(covered), 1, at + 'nothing shines through');
    let all = 0; for (const v of views) { await p.evaluate(v => gotoView(v), v); await p.waitForTimeout(30); const r = await bare(p); eq(r.left, [], `${at}${v}: an amount can be read`); all += r.seen; } ok(all > 1000, 'there were amounts to cover: ' + all);
    await p.evaluate(() => openClient(DATA.clients.list[0].client)); eq((await bare(p)).left, [], at + 'a client');
    // an answer in Search, and the next one
    await p.evaluate(() => openCmdk()); for (const q of ['what did i make in 2026', 'what is my book worth']) { await p.fill('#cmdkInput', q); await p.waitForTimeout(250); const r = await bare(p); eq(r.left, [], at + q); } await p.keyboard.press('Escape');
    // covers of what has gone are gone too
    eq(await p.evaluate(() => [...hmAt.keys()].filter(x => !x.isConnected).length), 0, 'nothing is kept of pages that were drawn again'); eq(await p.evaluate(() => hmHl.size === [...hmAt.values()].reduce((t, l) => t + l.length, 0)), true);
    // what is drawn on a graph, and what a mouse brings up
    eq(await p.evaluate(() => { const g = document.createElement('canvas').getContext('2d'); return [g.measureText('$1,234').width === g.measureText('$9').width, hmDots('-$1,234.50 in all, 12 of 40'), hmDots('$1,500\u20132,500 a year'), hmDots('$1.2k'), hmDots('no amount')]; }), [true, '$\u2022\u2022\u2022 in all, 12 of 40', '$\u2022\u2022\u2022 a year', '$\u2022\u2022\u2022', 'no amount']);
    eq(await p.evaluate(() => { const x = document.createElement('b'); x.title = 'paid $55.10'; document.body.append(x); x.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); const t = x.title; x.remove(); return t; }), 'paid $\u2022\u2022\u2022');
    // kept on this device: covered from the first moment the next time
    await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); eq(await btn(), ['Show amounts', 'true', true, true], 'after a new start'); eq((await bare(p)).left, [], 'from the start');
    await p.evaluate(() => hmToggle()); eq(await btn(), ['Hide amounts', 'false', false, false]); eq(await p.evaluate(() => [hmAt.size, hmDots('$5').length > 2 && document.createElement('canvas').getContext('2d').measureText('$1,234').width > document.createElement('canvas').getContext('2d').measureText('$9').width]), [0, true], 'a graph has its figures again');
    ok(await p.evaluate(() => { const t = document.getElementById('fuToast'); return /are back/.test(t.textContent); }), 'said'); await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA); eq((await btn())[2], false, 'and stays off'); eq(p.errs, []); await p.context().close();
  }
  await b.close(); console.log(`hideamounts: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
