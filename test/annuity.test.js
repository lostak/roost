'use strict';
// When an annuity's withdrawal charges end (annuity.js and its page block, the same in Roost and HiStak): the years in a product's
// name, the day worked out by hand, what the agent types in, who is on the list and who isn't, the anniversaries, Agenda, call
// lists and Ask, then the card on a phone and a computer. Synthetic names. Run: node test/annuity.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, bad = (f, w) => { assert.throws(f, w); n++; };
const A = require('../annuity.js'), Lists = require('../lists.js'), { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), Ask = require('../askbook.js');
const DAY = '2027-04-20';

// ---- the years in a name ----
for (const [name, y] of [['ATHENE PERF ELITE 10', 10], ['ATHENE PERF ELITE 15', 15], ['ATHENE PERF ELITE 7', 7], ['TETON 14', 14], ['MYGA 5YR', 5], ['MYGA 3 YEAR', 3], ['ELITE 10 7% BONUS', 10], ['Asia Plus 10', 10],
  ['AMERICAN EQUITY ASCENT', null], ['NWL FIXED ANNUITY', null], ['ACCUMAX 7-10', null], ['PLAN 7.5', null], ['SERIES 2026', null], ['ELITE 25', null], ['ONE 1', null], ['', null], [null, null]]) eq(A.yearsIn(name), y, String(name));
eq([A.plusYears('2024-02-29', 1), A.plusYears('2024-02-29', 4), A.plusYears('2024-11-20', 10)], ['2025-02-28', '2028-02-29', '2034-11-20']);

// ---- what is kept ----
const c = {}; eq(A.change(c, { policy: ' P1 ', years: '7', start: '2022-05-01' }), { kept: true }); eq(c.annuities, { P1: { y: 7, d: '2022-05-01' } });
A.change(c, { policy: 'P1', years: '' }); eq(c.annuities, { P1: { d: '2022-05-01' } }, 'back to the name'); A.change(c, { policy: 'P1', gone: true, on: DAY }); eq(c.annuities.P1.g, DAY); A.change(c, { policy: 'P1', gone: false }); A.change(c, { policy: 'P1', years: 0 }); eq(c.annuities, { P1: { y: 0, d: '2022-05-01' } }, 'none is an answer too');
eq(A.change(c, { policy: 'P1', years: null, start: '' }), { kept: false }); eq(c, {}, 'nothing is left behind');
for (const [o, w] of [[{}, /Which annuity/], [{ policy: '__proto__', years: 3 }, /Which annuity/], [{ policy: '<b>', years: 3 }, /Which annuity/], [{ policy: 'P', years: 21 }, /0 to 20/], [{ policy: 'P', years: ' ' }, /0 to 20/], [{ policy: 'P', years: 2.5 }, /0 to 20/], [{ policy: 'P', years: 'x' }, /0 to 20/], [{ policy: 'P', start: '2026-02-30' }, /isn’t a date/], [{ policy: 'P', gone: true }, /isn’t a date/], [{ policy: 'P', gone: 'yes', on: DAY }, /isn’t a date/]]) bad(() => A.change({}, o), w);
eq(A.saved({ annuities: { a: { y: 99 }, b: null, c: { d: 'x', y: 3 }, d: [] } }), { c: { y: 3 } }, 'a broken entry is left out'); eq(A.saved({}), {}); eq(A.saved(null), {});

// ---- who is on the list, and when ----
const pol = (k, o) => ({ policy: k, client: 'C' + k, carrier: 'Athene', family: 'Annuity', product: 'ATHENE PERF ELITE 10', status: 'No Residual', firstAdvance: '2020-06-15', ...o }), make = (l, cfg, paid) => A.build(l, cfg || {}, { today: DAY, paid });
const B = make([pol('1'), pol('2', { firstAdvance: '2017-04-21' }), pol('3', { firstAdvance: '2017-04-20' }), pol('4', { product: 'ASCENT' }), pol('5', { firstAdvance: null }), pol('6', { family: 'Med Supp' }), pol('7', { passed: true }), pol('8', { hasChargeback: true }), pol('9', { loss_type: 'rewrite' }), pol('10', { moved: true })], { annuities: { 4: { y: 5 } } }, { 1: 1000.005, 2: 250, 6: 9 });
eq(B.items.map(x => [x.policy, x.ends, x.left, x.stage, x.by]), [['4', '2025-06-15', -674, 'over', 'you'], ['3', '2027-04-20', 0, 'over', 'name'], ['2', '2027-04-21', 1, 'soon', 'name'], ['1', '2030-06-15', 1152, 'in', 'name'], ['5', null, null, 'ask', 'name']]);
eq(B.totals, { n: 5, clients: 5, paid: 1250.01, unpriced: 3, ask: 1, soon: 1, over: 2, soon_paid: 250 }); eq(B.years, [{ y: 2027, n: 1, paid: 250 }, { y: 2030, n: 1, paid: 1000.01 }]); eq(B.by, { C4: '2025-06-15', C3: '2027-04-20', C2: '2027-04-21', C1: '2030-06-15' });
eq(make([pol('1', { firstAdvance: '2026-04-20' })]).items[0].next, '2027-04-20', 'the anniversary is today'); eq(make([pol('1', { firstAdvance: '2026-04-19' })]).items[0].next, '2028-04-19'); eq(make([pol('1', { firstAdvance: '2027-04-01' })]).items[0].next, '2028-04-01');
const typed = make([pol('1')], { annuities: { 1: { d: '2017-06-01', y: 10 } } }).items[0]; eq([typed.start, typed.typed, typed.ends, typed.stage, A.callOn(typed)], ['2017-06-01', true, '2027-06-01', 'soon', '2027-04-02']);
eq([make([pol('1')], { annuities: { 1: { y: 0 } } }).items[0].stage, A.callOn(make([pol('1')], { annuities: { 1: { y: 0 } } }).items[0])], ['over', null]);
const G = make([pol('1'), pol('2')], { annuities: { 2: { g: '2027-04-01' } } }); eq([G.items.length, G.gone.map(x => [x.policy, x.on]), G.totals.n], [1, [['2', '2027-04-01']], 1]); eq(make([]).totals.n, 0);

// ---- a whole book ----
const recs = S.movedTo(DAY).filter(r => !r.pending), cfg = o => ({ ...S.sampleConfig(), today: DAY, ...(o || {}) }), D = buildSummary(recs, cfg()), N = D.annuities;
{ // every annuity the book holds, added up by hand from the statements
  const first = {}, dep = {}; for (const r of recs) for (const it of r.items) if (/PERF ELITE/.test(it.product) && it.section === 'advances' && !(it.payable < 0)) { if (!first[it.policy] || r.date < first[it.policy]) { first[it.policy] = r.date; dep[it.policy] = it.premium; } }
  const back = new Set(recs.flatMap(r => r.items.filter(i => i.section === 'chargebacks').map(i => i.policy))), want = Object.keys(first).filter(k => !back.has(k));
  ok(want.length > 20); eq(N.items.map(x => x.policy).sort(), want.sort()); for (const x of N.items) { const y = S.DEMO_ANNUITIES[x.policy] ? S.DEMO_ANNUITIES[x.policy].y : 10; eq([x.start, x.ends], [first[x.policy], A.plusYears(first[x.policy], y)], x.policy); }
  eq(N.totals.paid, want.reduce((s, k) => s + dep[k], 0)); eq(N.years.reduce((s, y) => s + y.n, 0) + N.totals.over, N.totals.n); }
// an annuity stays on the anniversaries after two years, and leaves them when the client left it
{ const old = '2024-03-10', mk = o => buildSummary([{ date: old, file: 'a', items: [{ section: 'advances', policy: 'Z1', client: 'OLD, ANN', product: 'ATHENE PERF ELITE 10', carrier: 'Athene', premium: 80000, payable: 4000, agents: [] }] }, ...['2027-02-10', '2027-03-10', '2027-04-14'].map((d, i) => ({ date: d, file: 'b' + i, items: [{ section: 'commission', policy: 'Z2', client: 'NEW, BO', product: 'AETNA MEDICARE SUPP PLAN G', carrier: 'Aetna', premium: 100, payable: 10, agents: [] }] }))].map(r => ({ paid: true, pay_period_net: 10, year: +r.date.slice(0, 4), ...r })), { today: DAY, ...o });
  const list = o => (mk(o).retention.anniversaries.list.filter(x => x.family === 'Annuity').map(x => x.date)), at = list({ annuities: { Z1: { d: '2024-06-01' } } });
  eq(at, ['2027-06-01'], 'three years on, by the contract’s own date'); eq(list({ annuities: { Z1: { d: '2024-06-01', g: DAY } } }), []); eq(mk({}).annuities.items.map(x => [x.client, x.ends, x.paid]), [['OLD, ANN', '2034-03-10', 80000]]); }
// Agenda: two months before, and the day; a call list; nothing of it in an app without annuities
{ const x = N.items.find(z => z.stage === 'soon'), on = iso => buildSummary(recs, cfg({ today: iso })).agenda.items.filter(i => i.kind === 'annuity').map(i => [i.date, i.title, i.view]);
  const who = x.client.split(', ').reverse().map(w => w[0] + w.slice(1).toLowerCase()).join(' '), call = A.callOn(x), day = new Date(Date.parse(call) - 5 * 864e5).toISOString().slice(0, 10);
  ok(on(day).some(r => r[0] === call && r[1] === `Call ${who} about their annuity` && r[2] === 'retention'), 'the call, two months before'); ok(on(x.ends).some(r => r[0] === x.ends && r[1] === `The charges on ${who}’s annuity end`));
  const P = D.lists.people, fit = an => P.filter(p => Lists.fits(p, { an }, DAY)).map(p => p.client).sort(), want = d => Object.entries(N.by).filter(([c, e]) => (Date.parse(e) - Date.parse(DAY)) / 864e5 <= d && P.some(p => p.client === c)).map(z => z[0]).sort();
  eq([fit('over'), fit('half'), fit('year')], [want(0), want(183), want(365)]); ok(fit('year').length >= 2 && fit('over').length < fit('year').length); eq(Lists.sanitizeRules({ an: 'x' }), Lists.sanitizeRules({})); eq(Lists.sanitizeRules({ an: 'half' }).an, 'half'); ok(Lists.STARTERS.some(s => s.r.an === 'year')); }
// Ask
{ const ask = q => Ask.ask(q, D, { today: DAY }) || {}, next = N.items.find(x => x.left > 0), nm = z => z.split(', ').reverse().join(' ').toLowerCase(), y = N.items.filter(x => x.ends.startsWith('2027')).length, one = N.items.filter(x => x.client === next.client);
  for (const q of ['when do my annuity charges end', 'when does the next annuity come due', 'when are my annuities out of surrender next']) eq([ask(q).kind, ask(q).value], ['anuends', next.ends], q);
  eq([ask('which annuities mature this year').value, ask('which annuities are out of surrender').value, ask('annuities ending in 2050').head], [y, N.totals.over, 'None']);
  eq([ask(`when does ${nm(next.client)}’s annuity surrender charge end`).value, ask(`when does ${nm(next.client)}’s annuity surrender charge end`).client], [one[0].ends, next.client]);
  eq([ask('how much annuity money do i have in force').kind, ask('how much annuity money do i have in force').value], ['anumoney', N.totals.paid]); eq(ask('what is a surrender charge').kind, 'word'); eq(ask('how much annuity premium did i write this year').kind, 'placed'); ok(!/^anu/.test(ask('annuity commissions this year').kind)); eq(ask('how many annuities do i have').value, N.totals.n); }

// ---- the card ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`annuity: ${n} checks passed (no browser here)`); return; }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.setDefaultTimeout(20000);
    p.on('pageerror', x => errs.push(x.message)); p.on('console', m => { if (/Content Security/.test(m.text())) errs.push(m.text()); }); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); const g = cfg(), now = () => buildSummary(recs, g); let sent = null;
    await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    await p.route('**/api/annuities', x => { sent = JSON.parse(x.request().postData()); let b; try { b = { status: 'ok', ...A.change(g, sent) }; } catch (e) { b = { status: 'error', message: e.message }; } x.fulfill({ contentType: 'application/json', body: JSON.stringify(b) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); const txt = s => p.locator(s).first().innerText().then(t => t.replace(/\s+/g, ' ')), rows = () => p.locator('#anuCard .anu-i').count(), at = k => `#anuCard .anu-i[data-anu-i="${now().annuities.items.findIndex(x => x.policy === k)}"]`;
    await p.evaluate(() => gotoView('retention')); eq(await rows(), 6, w + 'the first six'); const top = await txt('#anuCard .anu-top'); ok(top.includes(`paid into ${N.totals.n} annuities`) && top.includes(`${N.totals.over} free to move now`) && top.includes(`${N.totals.soon} end within a year`), w + top);
    ok(/Free to move since/.test(await txt('#anuCard .anu-i')), w + 'the ones that are free come first'); eq(await p.locator('#anuCard .anu-years li').count(), N.years.length); eq(await p.locator('#anuCard .anu-years b').allInnerTexts(), N.years.map(y => String(y.n)));
    const next = N.items.find(x => x.stage === 'soon'); await p.click(at(next.policy) + ' summary'); ok(/Call about two months before/.test(await txt(at(next.policy))), w + 'what to do'); eq(await p.inputValue(at(next.policy) + ' [name="y"]'), '2');
    const hs = await p.locator(at(next.policy)).locator('input,button').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().height))); ok(!phone || hs.every(h => h >= 44), w + 'big enough to tap: ' + hs); eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, w + 'no sideways scroll');
    // typed in: the years and the contract's date; only what changed is sent
    await p.fill(at(next.policy) + ' [name="y"]', '5'); await p.click(at(next.policy) + ' button[type="submit"]'); await p.waitForFunction(k => DATA.annuities.items.find(x => x.policy === k).years === 5, next.policy); eq(sent, { policy: next.policy, years: '5' }); eq(now().annuities.items.find(x => x.policy === next.policy).ends, A.plusYears(next.start, 5));
    await p.evaluate(k => anuShow(k), next.policy); ok(await p.locator(at(next.policy)).evaluate(x => x.open), w + 'opened at the one asked for'); await p.fill(at(next.policy) + ' [name="y"]', '40'); await p.click(at(next.policy) + ' button[type="submit"]'); await p.waitForFunction(() => /0 to 20/.test(document.body.innerText)); eq(now().annuities.items.find(x => x.policy === next.policy).years, 5, 'refused in plain words');
    // they left it, and back
    const all = now().annuities.totals.n; await p.click(at(next.policy) + ' [data-anu="gone"]'); await p.waitForFunction(k => DATA.annuities.totals.n === k, all - 1); eq(sent, { policy: next.policy, gone: true, on: DAY }); await p.click('#anuCard [data-anu="back"]'); await p.waitForFunction(k => DATA.annuities.totals.n === k, all); eq(now().annuities.gone, []);
    // the client's page says it once, and goes to the card
    const c1 = now().annuities.items.find(x => x.stage === 'in'); await p.evaluate(c => openClient(c), c1.client); const lines = await p.locator('#cliHistNext summary').allInnerTexts(); eq(lines.filter(t => /Annuity charges/.test(t)).length, now().annuities.items.filter(x => x.client === c1.client).length, w + lines.join('|'));
    await p.locator('#cliHistNext details', { hasText: 'Annuity charges' }).first().evaluate(x => { x.open = true; }); await p.locator('#cliHistNext [data-policy]').first().click(); await p.waitForFunction(() => !!document.querySelector('#view-retention.active #anuCard details[open], #anuCard details[open]')); ok(await p.locator('#anuCard details[open]').first().isVisible(), w + 'at that annuity');
    // a call list from it
    await p.click('#anuCard [data-anu="list"]'); await p.waitForFunction(() => [...document.querySelectorAll('input')].some(i => i.value === 'Annuity charges ending' && i.offsetParent)); n++;
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    // a book without annuities has no card
    await p.evaluate(() => { DATA.annuities = { items: [], gone: [], years: [], totals: { n: 0 } }; gotoView('retention'); anuDraw(); }); eq(await p.locator('#anuCard').isVisible(), false); await ctx.close();
  }
  const no = await H.request('POST', '/api/annuities', { policy: 'P1', years: 40 }); ok(no.status >= 400 && /0 to 20/.test(no.body), 'refused in plain words'); const yes = await H.request('POST', '/api/annuities', { policy: 'P1', years: 7 }); eq(yes.status, 200); eq((await H.request('POST', '/api/annuities', { policy: 'P1', years: '' })).status, 200);
  eq(errs, []); await br.close(); console.log(`annuity: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
