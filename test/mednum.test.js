'use strict';
// Medicare's own numbers of the year (mednum.js): what the law ties together holds, they agree with what the cost calculator uses,
// Ask gives the right one for the words clients say, and the page lists them all. Run: node test/mednum.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const M = require('../mednum.js'), Ask = require('../askbook.js'), S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), ROOT = path.join(__dirname, '..');

const years = Object.keys(M.YEARS).map(Number).sort(), keys = M.ROWS.map(r => r[1]).sort();
for (const y of years) { const N = M.YEARS[y];
  eq(Object.keys(N).sort(), keys, y + ': every number is there'); ok(Object.values(N).every(v => v > 0));
  eq([N.a_61, N.a_91, N.a_snf], [N.a_ded / 4, N.a_ded / 2, N.a_ded / 8], y + ': a quarter, a half and an eighth of the hospital deductible (42 USC 1395e)'); eq(N.g_l, N.g_k / 2, y + ': Plan L’s limit is half of K’s'); ok(N.c_in < N.c_all && N.d_ded < N.d_cap && N.a_prem30 < N.a_prem);
  const was = M.YEARS[y - 1]; if (was) for (const k of keys) ok(N[k] >= was[k] && N[k] < was[k] * 1.25, `${y}: ${k} up by a believable step`); }
// the same Part B as the calculator above it on the page
{ const src = fs.readFileSync(path.join(ROOT, fs.existsSync(path.join(ROOT, 'app.js')) ? 'app.js' : 'index.html'), 'utf8'), at = src.match(/const EP_COST=\{[\s\S]*?\}\};/)[0], C = new Function(at + 'return EP_COST')(); for (const y of Object.keys(C)) eq([M.YEARS[y].b_prem, M.YEARS[y].b_ded], [C[y].b, C[y].ded], y + ': one Part B price on the page'); }
eq([M.numbers(2027).year, M.numbers(2026).rows[0].was, M.numbers(2099).year], [2027, null, years[years.length - 1]], 'a year not in yet: the newest, and it says which'); eq(M.numbers(2027).rows.find(r => r.k === 'a_ded'), { k: 'a_ded', g: 'a', l: 'Hospital deductible, per benefit period', per: '', v: 1776, was: 1736 });

// ---- Ask ----
const DAY = '2027-01-20', recs = S.movedTo(DAY).recs || S.movedTo(DAY), D = buildSummary(recs, { ...S.sampleConfig(), today: DAY }, { today: DAY }), ask = q => { const a = Ask.ask(q, D, { today: DAY }); return a && a.kind === 'mednum' ? a.head : a && a.kind; };
for (const [q, want] of [['what is the part b deductible', '$292 a year'], ['medicare deductible', '$292 a year'], ['part a deductible', '$1,776'], ['hospital deductible in 2026', '$1,736'], ['how much is part b', '$209.40 a month'], ['part b premium last year', '$202.90 a month'], ['skilled nursing', '$222 a day'], ['what does day 61 cost', '$444 a day'], ['hospital coinsurance', '$444 a day'],
  ['drug cap', '$2,400 a year'], ['out of pocket max for drugs', '$2,400 a year'], ['part d deductible', '$700 a year'], ['max out of pocket', '$9,850 a year'], ['what is the moop', '$9,850 a year'], ['high deductible g', '$3,050 a year'], ['plan k limit', '$8,360 a year'], ['plan l', '$4,180 a year'], ['how much is part a', '$597 a month']]) eq(ask(q), want, q);
for (const q of ['how much did i make from part d', 'part d income this year', 'my part b income', 'part b deductible 2029', 'part b deductible next year', 'how many hospital policies do i have', 'who has a plan with a carrier']) ok(!/^\$/.test(ask(q) || ''), q + ' is another question');
{ const a = Ask.ask('part d deductible', D, { today: DAY }); eq([a.value, a.rows, a.note, a.view], [700, [{ l: 'The most for covered drugs', v: '$2,400 a year' }], 'It was $615 in 2026.', 'periods']); }

// the year is today's, also in the days before its first statement (as the apps call it: no day given)
eq(buildSummary(recs.filter(r => r.date < '2027-01-01'), S.sampleConfig()).mednum.year, M.numbers(new Date().getFullYear()).year); eq(buildSummary(recs.filter(r => r.date < '2027-01-01'), { ...S.sampleConfig(), today: '2027-01-02' }).mednum.year, 2027, 'January 2, with the newest statement in December');

// ---- the page ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`mednum: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, ctx = await br.newContext({ viewport: { width, height: 850 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); });
    await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(D) })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('periods'));
    eq(await p.locator('#mnT').innerText(), 'What clients ask about, 2027'); const rows = await p.locator('#mnOut dl>div').allInnerTexts(); eq(rows.length, M.ROWS.length); const t = rows.map(r => r.replace(/\s+/g, ' ')); ok(t.includes('Hospital deductible, per benefit period $1,776 $1,736 in 2026') && t.includes('Part B premium, standard $209.40 a month $202.90 in 2026'), t.join(' | '));
    eq(await p.evaluate(() => [...document.querySelectorAll('#mnOut dl>div')].filter(r => r.scrollWidth > r.clientWidth + 1).length + (document.documentElement.scrollWidth > innerWidth + 1 ? 1 : 0)), 0, width + 'px: nothing runs out of its row');
    // very large text, at several sizes: a name and its figure never touch (at 200% it depended on the computer's own fonts)
    for (const z of ['200%', '210%', '220%', '235%']) eq(await p.evaluate(async z => { document.documentElement.style.webkitTextSizeAdjust = z; await new Promise(r => setTimeout(r, 80)); const R = e => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()]; };
      return [...document.querySelectorAll('#mnOut dl>div')].filter(d => R(d.querySelector('dt')).some(a => R(d.querySelector('dd')).some(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 6))).map(d => d.innerText); }, z), [], `${width} px at ${z}`); await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`mednum: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
