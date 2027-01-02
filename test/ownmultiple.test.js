'use strict';
// Book Value's multiples (the block YOUR OWN MULTIPLE, the same in Roost and HiStak): the ranges are the ones that were published, a multiple of one's own counts
// instead everywhere the book's worth is shown, the page's sum is the server's, and taking it back gives the ranges again. Synthetic names.
// Run: node test/ownmultiple.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, near = (a, b, t, m) => ok(Math.abs(a - b) <= t, `${m || ''} ${a} / ${b}`);
const ROOT = path.join(__dirname, '..'), { ownMultiple } = require('../plan.js'), SB = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), AskBook = require('../askbook.js');
const DAY = (process.env.BOOK_TEST_DAY || '2027-01-02').slice(0, 10), build = tax => { const c = SB.sampleConfig(); c.profile = Object.assign({}, c.profile, { tax: Object.assign({}, (c.profile || {}).tax, tax) }); return buildSummary(SB.movedTo(DAY).filter(r => !r.pending), Object.assign(c, { today: DAY })); };
const $0 = v => '$' + Math.round(v).toLocaleString('en-US');
const A = build({}), B = build({ bookx: 2.35 }), V = A.value, W = B.value.book_value, U = V.book_value, yr = V.residual_annual;

// the usual ranges: what was published for each line, and the total is the sum of the lines
const SAID = { 'Medicare Advantage': [1.75, 2.1, 2.5], 'Med Supp': [1, 1.5, 2], 'Part D (PDP)': [.5, .75, 1] };
ok(U.by_type.length >= 4, 'the sample has several lines');
for (const t of U.by_type) { const m = SAID[t.type] || [1.5, 2, 2.5]; eq([t.mult_low, t.mult_mid, t.mult_high], m, t.type); ['low', 'mid', 'high'].forEach((k, i) => near(t[k], t.residual_annual * m[i], .011, t.type + ' ' + k)); }
for (const k of ['low', 'mid', 'high']) { near(U[k], U.by_type.reduce((s, t) => s + t[k], 0), .02, 'the lines add up, ' + k); near(U['mult_' + k] * yr, U[k], yr * .0051, 'the blend, ' + k); }
ok(!('own' in U) && !('usual' in U), 'nobody typed one');

// one's own: one figure, the same for every line, with the usual ranges kept beside it
eq([W.own, W.mult_low, W.mult_mid, W.mult_high, W.blended_mult], Array(5).fill(2.35)); eq([W.low, W.high], [W.mid, W.mid]); near(W.mid, yr * 2.35, .011, 'a year of renewals times it');
near(W.by_type.reduce((s, t) => s + t.mid, 0), W.mid, .1, 'the lines still add up'); eq(W.by_type.map(t => t.type), U.by_type.map(t => t.type)); eq(W.usual, U); eq(B.value.residual_annual, yr, 'what it pays is not touched');
eq(ownMultiple(U, yr, 2.35), W, 'on the page as from the server'); eq(ownMultiple(W, yr, 3).usual, U, 'another one on top: the usual ones are still the usual ones'); for (const none of [0, null, undefined, '', -2, 'x', NaN]) eq(ownMultiple(W, yr, none), U, `${none}: back to the usual`);
eq(ownMultiple(U, 0, 2), U, 'no renewals, nothing to multiply'); eq(ownMultiple(undefined, 100, 2), undefined); eq(build({ bookx: 0 }).value.book_value, U);

// Search: both ways
const ask = (D, q) => AskBook.ask(q, D, { today: DAY, plan: require('../plan.js') }), say = a => JSON.stringify(a);
{ const a = ask(A, 'what multiple do books sell for'), b = ask(B, 'what multiple do books sell for'); eq(a.head, `${U.mult_low} to ${U.mult_high} times`); ok(/Few prices are published/.test(a.note)); eq([b.head, b.value], ['2.35 times', 2.35]); ok(b.rows.some(r => r.l === 'Medicare Advantage' && r.v === '1.75 to 2.5 times'), say(b)); ok(b.note.includes($0(W.mid)), say(b)); }
{ const a = ask(A, 'what is my book worth'), b = ask(B, 'what is my book worth'); eq(a.value, U.mid); eq(a.rows.map(r => r.l), ['Low', 'High', 'Residuals a year']); eq(b.value, W.mid); eq(b.rows[0], { l: 'Your own multiple', v: '2.35 times' }); ok(!/"Low"|"High"/.test(say(b))); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`ownmultiple: ${n} checks passed (no browser here)`); return; }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(), sent = []; p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(A) })); await p.route('**/api/profile*', x => { sent.push(x.request().postDataJSON()); return x.fulfill({ contentType: 'application/json', body: '{"status":"ok"}' }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('value')); await p.waitForFunction(() => { const e = document.querySelector('#bkX'); return e && e.offsetParent && !_viewQ.length; });
    const txt = s => p.locator(s).first().evaluate(e => e.textContent.replace(/\s+/g, ' ').trim());
    const all = async () => ({ tile: await txt('#valKpis .kpi'), table: await txt('#valByType'), said: await txt('#valSaid'), how: await txt('#valBreakdownBody'), note: await txt('#valNote'), what: await txt('#wiOut'), mult: await txt('#wiMultV'), home: await txt('#welNum'), range: await txt('#welRange'), graph: await p.evaluate(() => bgWorth(true, DATA.growth, DATA.growth.months.length - 1)) });
    const before = await all(); ok(before.tile.includes($0(U.mid)) && before.tile.includes($0(U.low)) && before.home.includes($0(U.mid)), w + JSON.stringify(before)); ok(before.table.includes('1.75–2.5×') && /blended/.test(before.table)); eq(await p.locator('#bkOff').count(), 0); eq(sent.length, 0, 'drawing it keeps nothing');
    // where the ranges come from: every one has its page to read
    const src = await p.locator('#bkOwn .us-src a').evaluateAll(l => l.map(a => [a.href, a.target, a.rel])); eq(src.length, 4); ok(src.every(([h, t, r]) => /^https:\/\//.test(h) && t === '_blank' && /noopener/.test(r)), JSON.stringify(src)); const words = await txt('#bkOwn'); ok(words.includes('1.75 to 2.5 times') && !/NaN|undefined|null/.test(words), words);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'nothing sticks out'); if (phone) ok(await p.locator('#bkX').evaluate(x => x.getBoundingClientRect().height >= 43.5), 'big enough for a finger');
    // typed: every place follows at once, and it is kept
    await p.fill('#bkX', '2.35'); await p.press('#bkX', 'Enter'); await p.waitForFunction(() => document.querySelector('#bkOff')); const own = await all();
    for (const k of ['tile', 'table', 'note', 'home']) ok(own[k].includes($0(W.mid)), `${w}${k}: ${own[k]}`); for (const k of ['tile', 'table', 'said', 'how', 'note', 'mult', 'range']) ok(own[k].includes('2.35'), `${w}${k}: ${own[k]}`); ok(!/–2|blended|usual range/.test(own.table + own.tile + own.range), own.table); ok(own.what.includes($0(W.mid)), w + 'the sandbox opens on it: ' + own.what); near(own.graph, W.mid, 2, w + 'the last point of the graph on Book');
    ok((await txt('#bkOwn .bk-say')).includes(`${$0(U.low)} to ${$0(U.high)}`), 'the usual ranges beside it'); eq(await p.evaluate(() => DATA.value.book_value), W, w + 'the same as from the server'); if (phone) ok(await p.locator('#bkOff').evaluate(x => x.getBoundingClientRect().height >= 43.5), 'the way back too');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'still nothing sticks out'); await p.waitForFunction(() => DATA.tax && DATA.tax.config && DATA.tax.config.bookx === 2.35, null, { timeout: 5000 }); eq(sent[sent.length - 1].tax.bookx, 2.35); eq(await p.evaluate(() => askNow('what is my book worth').value), W.mid, w + 'Search too');
    // too much is held at ten, and back again
    await p.fill('#bkX', '40'); await p.press('#bkX', 'Enter'); await p.waitForFunction(() => DATA.value.book_value.own === 10); eq(await p.inputValue('#bkX'), '10'); await p.click('#bkOff'); await p.waitForFunction(() => !document.querySelector('#bkOff')); eq(await all(), before, w + 'as it was'); eq(await p.evaluate(() => document.activeElement.id), 'bkX'); await p.waitForFunction(() => DATA.tax.config.bookx === null); eq(sent[sent.length - 1].tax.bookx, null); await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`ownmultiple: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
