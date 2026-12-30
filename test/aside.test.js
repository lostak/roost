'use strict';
// Taking a statement out by hand (aside.js, "Your statements" on the Review page): the figures are then the ones the book
// would have without it, to the cent; it can be put back; a copy that is left still counts; a renamed file stays out.
// Then the same in the open app, on the real server. The same file in Roost and HiStak. Run: node test/aside.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const aside = require('../aside.js'), { buildSummary, prepareRecords } = require('../aggregate.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f)))), recs = demo.recs;
const ask = (r, back) => ({ file: r.file, date: r.date, net: r.pay_period_net, holder: r.holder || null, back });

// ---- the figures ----
const strip = S => { const o = JSON.parse(JSON.stringify(S)); delete o.review.set_aside; delete o.generated; delete o.generated_at; return o; };
for (const i of [3, Math.floor(recs.length / 2), recs.length - 1]) {
  const cfg = { set_aside: aside.change(recs, {}, ask(recs[i])) }, S = buildSummary(recs, cfg), without = buildSummary(recs.filter((r, k) => k !== i), {});
  eq(strip(S), strip(without), `without statement ${i}: every figure is the one of a book that never had it`);
  eq(S.review.set_aside, [aside.say(recs[i])], 'and it is listed as taken out'); eq(S.review.all.length, recs.length - 1);
  eq(prepareRecords(recs, cfg).length, prepareRecords(recs.filter((r, k) => k !== i), {}).length, 'the per-client workbooks leave it out too');
  const again = aside.change(recs, cfg, ask(recs[i], true)); eq(again, [], 'put back');
  eq(strip(buildSummary(recs, { set_aside: again })), strip(buildSummary(recs, {})), 'and all is as before');
}
eq(buildSummary(recs, {}).review.all.map(s => s.date), recs.map(r => r.date).sort().reverse(), 'every statement is listed, the newest first');

// ---- which one ----
const r0 = recs[recs.length - 1], twin = { ...r0, file: 'Same again.pdf' }, two = recs.concat(twin), files = l => l.map(r => r.file);
let cfg = { set_aside: aside.change(two, {}, ask(twin)) };
eq(files(aside.split(two, cfg).out), ['Same again.pdf'], 'the same statement twice: the one that was picked goes'); eq(aside.split(two, cfg).kept.length, recs.length);
eq(aside.split(recs, cfg).out, [], 'its copy deleted from the folder since: the one that is left counts');
cfg = { set_aside: aside.change(recs, {}, ask(r0)) };
eq(files(aside.split(recs.map(r => (r === r0 ? { ...r, file: 'Renamed.pdf' } : r)), cfg).out), ['Renamed.pdf'], 'the file renamed since: still out');
eq(files(aside.split(recs.map(r => (r === r0 ? { ...r, pay_period_net: r.pay_period_net + 5 } : r)), cfg).out), [r0.file], 'read again by a newer version with another total: still out');
cfg = { set_aside: aside.change(two, { set_aside: aside.change(two, {}, ask(twin)) }, ask(r0)) }; eq(aside.split(two, cfg).out.length, 2, 'both copies can be out');
eq(aside.change(recs, {}, { file: 'nope.pdf', date: '2026-01-01', net: 1 }), null, 'no such statement'); eq(aside.change(recs, {}, {}), null); eq(aside.change(recs, {}, null), null);
eq(aside.change(recs, { set_aside: aside.change(recs, {}, ask(r0)) }, ask(r0)), null, 'one already out is not taken out twice'); eq(aside.change(recs, {}, ask(r0, true)), null, 'one that counts has nothing to put back');
for (const bad of [null, 'x', 7, {}, [null, 3, 'a', {}]]) eq(aside.split(recs, { set_aside: bad }).out, [], 'odd settings take nothing out');
ok(aside.holds({ set_aside: aside.change(recs, {}, ask(r0)) }, { ...r0, file: 'Other name.pdf' }) && !aside.holds({}, r0), 'uploaded again: known as one that was taken out');

// ---- in the open app ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`aside: ${n} checks passed, the page skipped (no browser)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const data = async () => JSON.parse((await A.request('GET', '/api/data')).body), before = await data(), browser = await chromium.launch();
  try {
    for (const [width, height] of [[360, 780], [1280, 900]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('review'));
      const count = () => p.evaluate(() => DATA.statement_count), tell = t => p.waitForFunction(t => document.querySelector('#fuToast.show') && document.querySelector('#fuToast').innerText.includes(t), t, { timeout: 60000 });
      const net = d => Math.round(d.years.reduce((t, y) => t + y.net, 0) * 100) / 100;
      eq(await p.evaluate(() => [...document.querySelectorAll('#saList .sa-year summary span:nth-of-type(1)')].reduce((t, e) => t + parseInt(e.textContent, 10), 0)), before.statement_count, `${width}: the years hold every statement`);
      const year = p.locator('#saList .sa-year').first(); if (!(await year.evaluate(d => d.open))) await year.locator('summary').click();
      const fit = await p.evaluate(() => { const card = document.querySelector('#saCard').getBoundingClientRect(), rows = [...document.querySelectorAll('.sa-year[open] .sa-row')]; return { n: rows.length, h: [...new Set(rows.map(r => Math.round(r.getBoundingClientRect().height)))], out: rows.filter(r => [...r.children].some(c => { const b = c.getBoundingClientRect(); return b.right > card.right || b.left < card.left || b.width < 20; })).length, wide: document.documentElement.scrollWidth - innerWidth }; });
      ok(fit.n > 5 && fit.h.length === 1 && !fit.out && fit.wide <= 0, `${width}: rows of one height that fit ${JSON.stringify(fit)}`);
      const pick = await p.evaluate(() => DATA.review.all[1]), was = net(before);
      await year.locator('[data-sa=out]').nth(1).click(); await tell('No figure counts it now');
      const d = await data(); eq(d.statement_count, before.statement_count - 1, `${width}: one fewer`); eq(net(d), Math.round((was - pick.net) * 100) / 100, `${width}: the pay is lower by exactly that statement`); eq(d.review.set_aside, [pick]);
      eq(await count(), before.statement_count - 1, 'the page shows it at once'); ok(await p.evaluate(() => document.querySelector('.view.active').id === 'view-review' && document.querySelector('.sa-year').open), 'still on the page, the year still open');
      await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); eq(await count(), before.statement_count - 1, 'still out after a reload');
      await p.evaluate(() => gotoView('review')); await p.locator('#saList [data-sa=back]').first().click(); await tell('counts again'); eq(await count(), before.statement_count, 'put back');
      const y2 = p.locator('#saList .sa-year').first(); if (!(await y2.evaluate(d => d.open))) await y2.locator('summary').click();
      await y2.locator('[data-sa=out]').first().click(); await tell('No figure counts it now'); await p.locator('#fuToast button').first().click(); await tell('Undone'); eq(await count(), before.statement_count, 'Undo puts it back');
      eq((await data()).review.set_aside, []); eq((await A.request('POST', '/api/set-aside', { file: 'nope.pdf', date: '2020-01-01', net: 3 })).status >= 400, true, 'one that is not on file is refused');
      eq(errors, [], 'no errors'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`aside: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error('aside FAILED:', e.message); process.exit(1); });
