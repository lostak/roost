'use strict';
// A question that leans on the one before it ("and Aetna?", "what about last year?"): askbook.js follow and the page's askNow,
// the same in Roost and HiStak. Every answer is held against the statements, not against another answer. Synthetic names.
// Run: node test/follow.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ROOT = path.join(__dirname, '..'), A = require('../askbook.js'), SB = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = '2027-08-30';
const recs = SB.movedTo(DAY).filter(r => !r.pending), D = buildSummary(recs, SB.sampleConfig()), c2 = v => Math.round(v * 100) / 100, ask = q => A.ask(q, D, { today: DAY }) || {}, on = (q, b) => A.follow(q, b, D, { today: DAY });
const SEC = { pay_period_net: () => true, residual_total: i => i.section === 'commission' }, car = [...new Set(recs.flatMap(r => r.items.map(i => i.carrier)))], sum = (from, to, k, who) => c2(recs.filter(r => r.date >= from && r.date <= to).reduce((s, r) => s + (who ? r.items.filter(i => i.carrier === who && SEC[k](i)).reduce((a, i) => a + i.payable, 0) : r[k]), 0)), Y = (y, k, who) => sum(`${y}-01-01`, `${y}-12-31`, k, who), M = (m, k, who) => sum(m + '-01', m + '-31', k, who), H = car.find(c => /^Humana/.test(c)), AE = car.find(c => /^Aetna/.test(c)), U = car.find(c => /^United/.test(c));
ok(H && AE && U);
const net = 'pay_period_net', year = 'how much did i make from humana in 2026', month = 'how much did i make last month';
for (const [q, b, v, read] of [
  ['and aetna?', year, Y(2026, net, AE), 'How much did I make from Aetna in 2026?'], ['what about 2025', year, Y(2025, net, H), 'How much did I make from Humana in 2025?'], ['how about uhc in 2025?', year, Y(2025, net, U), 'How much did I make from UHC in 2025?'],
  ['and the year before', year, Y(2025, net, H), 'How much did I make from Humana in 2025?'], ['and in march 2026', year, M('2026-03', net, H), 'How much did I make from Humana in March 2026?'], ['same for aetna', year, Y(2026, net, AE), 'How much did I make from Aetna in 2026?'],
  ['and this year?', month, Y(2027, net), 'How much did I make this year?'], ['and the month before', month, M('2027-06', net), 'How much did I make in June 2027?'], ['and in may', month, M('2027-05', net), 'How much did I make in May?'], ['what about humana', month, M('2027-07', net, H), 'How much did I make from Humana last month?'],
  ['and residuals', month, M('2027-07', 'residual_total'), 'How much residuals did I make last month?'], ['and the month before?', 'how much did i make in january 2027', M('2026-12', net), 'How much did I make in December 2026?'], ['and the month before', 'how much did i make in may', M('2027-04', net), 'How much did I make in April 2027?'],
]) { const r = on(q, b); ok(r, q); eq([r.kind, r.value], ['money', v], `${q} after ${b}`); ok(r.note.startsWith(`Read as \u201c${read}\u201d. `) || r.note === `Read as \u201c${read}\u201d.`, r.note); eq(ask(r.asked).value, v, 'asked in full it is the same'); }
// people, what they have, and answers that are a list
for (const [q, b, full] of [['and with med supp', 'how many clients do i have', 'how many clients do i have with med supp'], ['and humana', 'how many clients do i have', 'how many clients do i have with humana'], ['and annuities in december 2026', 'how many policies did i write in november 2026', 'how many annuity policies did i write in december 2026'], ['and next month', 'who has a birthday this month', 'who has a birthday next month'], ['and part d', 'who has a med supp but no dental', 'who has part d but no dental'], ['and kate fiction', 'what did noah fiction pay me', 'what did kate fiction pay me'], ['and last year', 'which carrier pays me the most', 'which carrier paid me the most last year']]) {
  const r = on(q, b), f = ask(full); ok(r && f.kind !== 'unsure', `${q}: ${full}`); eq([r.kind, r.value, r.rows.length], [f.kind, f.value, f.rows.length], `${q} after ${b}`); }
// one after another, each on the answer before it
{ let b = month; for (const [q, v] of [['and in june', M('2027-06', net)], ['and humana', M('2027-06', net, H)], ['and aetna', M('2027-06', net, AE)], ['and the month before', M('2027-05', net, AE)], ['and residuals', M('2027-05', 'residual_total', AE)]]) { const r = on(q, b); eq(r && r.value, v, q); b = r.asked; } }
// not one of these: no question before, nothing known in it, a whole question of its own, somebody's name that isn't there
for (const [q, b] of [['and aetna', ''], ['and aetna', null], ['and why', month], ['what about pre-existing conditions', month], ['and the weather', month], ['how much did i make in 2025', month], ['and', month], ['what about', month], ['', month], ['aetna', month], ['and bob nobody', month], ['and what should i do today', month]]) eq(on(q, b), null, q);
eq(A.follow('and aetna', month, null, { today: DAY }), null); ok(!/undefined|NaN/.test(JSON.stringify(on('and aetna', year))));

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`follow: ${n} checks passed (no browser here)`); return; }
  const H2 = require('./fixtures/realapp.js'); await H2.start(); const br = await chromium.launch(), errs = [], usd = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2 });
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H2.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(D) }));
    await p.goto(H2.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    // Search: typed letter by letter, the question before stays the one it leans on; another one goes on from its answer
    const type = async t => { await p.evaluate(() => { const i = document.getElementById('cmdkInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.locator('#cmdkInput').pressSequentially(t); }, says = v => p.waitForFunction(t => { const h = document.querySelector('#cmdkList .ask-head'); return h && h.textContent === t; }, usd(v), { timeout: 8000 });
    await p.evaluate(() => openCmdk()); await type('how much did i make from humana in 2026'); await says(Y(2026, net, H)); await type('and aetna in 2025'); await says(Y(2025, net, AE)); ok(/Read as “How much did I make from Aetna in 2025\?”/.test(await p.locator('#cmdkList .ask-note').innerText()), w + 'says what it was read as');
    await type('and uhc'); await says(Y(2025, net, U)); await type('what about 2026'); await says(Y(2026, net, U)); await p.keyboard.press('Escape');
    // Insights: the same, as a talk
    await p.evaluate(() => { gotoView('insights'); }); await p.locator('#aiAskInput').waitFor(); for (const [t, v] of [['how much did i make last month', M('2027-07', net)], ['and the month before?', M('2027-06', net)], ['and humana', M('2027-06', net, H)]]) { await p.fill('#aiAskInput', t); await p.press('#aiAskInput', 'Enter'); await p.waitForFunction(x => { const l = document.querySelectorAll('#aiChat .ask-head'); return l.length && l[l.length - 1].textContent === x; }, usd(v), { timeout: 8000 }); n++; }
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`follow: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
