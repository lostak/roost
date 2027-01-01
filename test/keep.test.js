'use strict';
// Who is most likely to leave (keep.js): made-up books whose clients leave at known rates. The chance it gives comes true, what
// makes people leave is found when it is there and not when it isn't, the check a year back is what really happened, and nothing
// after a day is used to judge that day. Then the whole book, the call list, Ask, and the pages. Synthetic. Run: node test/keep.test.js
const assert = require('assert'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, near = (a, b, by, m) => ok(Math.abs(a - b) <= by, `${m}: ${a} against ${b}`);
const K = require('../keep.js'), P = require('../premiums.js'), Lists = require('../lists.js'), Ask = require('../askbook.js'), S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js');
const DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10), NOW = '2027-04-20', T = Date.parse(NOW + 'T00:00:00Z');

// ---- books with known rates: each month every policy in force may end, at its own rate ----
const rng = s => () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
function book(seed, N, F) {
  const R = rng(seed), all = [], rises = {}, left = {}; let id = 0;
  for (let c = 0; c < N; c++) {
    const L = [], many = R() < .6 ? 1 : R() < .6 ? 2 : 3; for (let i = 0; i < many; i++) L.push({ client: 'C' + c, policy: 'P' + id++, carrier: ['Alpha', 'Beta', 'Gamma'][Math.floor(R() * 3)], family: ['Medicare Advantage', 'Med Supp', 'Dental / Vision'][Math.floor(R() * 3)], s: T - R() * 5 * 365 * DAY, e: 0, up: [], year: 200 + Math.floor(R() * 200) });
    for (let t = Math.min(...L.map(x => x.s)); t < T + 400 * DAY; t += 30.4 * DAY) { const on = L.filter(x => x.s <= t && !x.e); for (const x of on) { if (x.family === 'Med Supp' && R() < .025) x.up.push(t); const r = F.base * (t - x.s < 365 * DAY ? F.first : 1) * (on.length === 1 ? F.one : 1) * (x.carrier === 'Gamma' ? F.gamma : 1) * (x.up.some(u => t - u < 183 * DAY) ? F.up : 1); if (R() < r / 12) x.e = t + R() * 30 * DAY; } }
    all.push(...L);
  }
  for (const x of all) { if (x.up.some(u => u < T)) rises[x.policy] = x.up.filter(u => u < T).map(iso); if (x.e >= T && x.e < T + 365 * DAY) left[x.client] = 1; }
  return { all, left, rises, pols: all.map(x => ({ client: x.client, policy: x.policy, carrier: x.carrier, family: x.family, on: iso(x.s), year: x.year, ...(x.e && x.e < T ? { off: iso(x.e), left: true } : {}) })) };
}
const SIGNAL = { base: .1, first: 1.8, one: 1.7, gamma: 1.8, up: 2.5 }, FLAT = { base: .13, first: 1, one: 1, gamma: 1, up: 1 }, share = (l, left) => l.filter(x => left[x.client]).length / l.length;
const look = (b, lag = 75) => { const X = K.spans(b.pols, b.rises), M = K.learn(X, T - lag * DAY), L = K.at(M, X, T), k = Math.round(L.length / 5); return { X, M, L, top: L.slice(0, k), rest: L.slice(k) }; };
for (const seed of [11, 12, 13]) {
  const b = book(seed, 1500, SIGNAL), { M, L, top, rest } = look(b), said = L.reduce((s, x) => s + x.chance, 0) / L.length; near(said, share(L, b.left), .04, 'as many leave within the year as it says');
  ok(share(top, b.left) > 1.5 * share(rest, b.left), `the fifth it puts first leaves far more often: ${share(top, b.left)} against ${share(rest, b.left)}`); near(top.reduce((s, x) => s + x.chance, 0) / top.length, share(top, b.left), .09, 'and about as often as it says');
  near(M.one / M.more, 1.7, .45, 'one policy only'); near(M.carrier.Gamma / M.carrier.Alpha, 1.8, .5, 'the carrier clients leave'); ok(M.up > 1.5 && M.up < 3.6, 'after a price increase: ' + M.up); ok(M.cell['Med Supp|0'] > 1.3 * M.cell['Med Supp|2'], 'the first year');
  const f = look(book(seed + 50, 1500, FLAT)).M; near(f.one / f.more, 1, .2, 'nothing to find: one policy'); near(f.carrier.Gamma / f.carrier.Alpha, 1, .25, 'nothing to find: the carrier'); near(f.up, 1, .35, 'nothing to find: a price'); near(f.base, .13, .02, 'the plain rate');
}
// a small book says little either way: the rates stay close to one another
{ const M = look(book(5, 60, FLAT)).M; for (const c of Object.values(M.carrier)) ok(c > .5 && c < 1.7, 'few endings, a mild word: ' + c); }

// ---- what it gives ----
{
  const b = book(21, 600, SIGNAL), r = K.build(b.pols, { asOf: NOW, rises: b.rises }); ok(r.ready && r.ends > 200 && r.first.length === K.FIRST); eq(r.first.map(p => p.lose), r.first.map(p => p.lose).sort((x, y) => y - x), 'the most to lose first');
  const held = new Set(b.pols.filter(p => !p.off).map(p => p.client)); ok(r.first.every(p => held.has(p.client) && p.chance > 0 && p.chance < 1 && p.lose < p.year), 'clients in force only'); eq(r.by[r.first[0].client], 1); eq(Object.keys(r.by).length, K.FIRST);
  for (const p of r.first) { const own = b.pols.filter(x => x.client === p.client && !x.off); eq([p.n, p.year], [own.length, own.reduce((s, x) => s + x.year, 0)]); eq(p.why.some(w => w.k === 'one'), own.length === 1, 'why: one policy'); const up = (b.rises[own.find(x => x.carrier === p.carrier && x.family === p.family).policy] || []).pop(); if (own.length === 1) eq(p.why.some(w => w.k === 'price'), !!up && T - Date.parse(up) < 183 * DAY, 'why: a price within half a year'); }
  // the check: who it would have put first a year ago, counted again here from the book itself
  const c = r.check, t = T - 75 * DAY, back = t - 365.25 * DAY, then = b.pols.filter(p => Date.parse(p.on) <= back).map(p => (p.off && Date.parse(p.off) > back ? { ...p, off: undefined, left: undefined } : p)), old = Object.fromEntries(Object.entries(b.rises).map(([k, d]) => [k, d.filter(x => Date.parse(x) <= back)])), X = K.spans(then, old), L = K.at(K.learn(X, back), X, back), k = Math.round(L.length * .2), gone = new Set(b.pols.filter(p => p.off && Date.parse(p.off) > back && Date.parse(p.off) <= t && Date.parse(p.on) <= back).map(p => p.client)), count = l => l.filter(x => gone.has(x.client)).length;
  eq(c, { first: { n: k, left: count(L.slice(0, k)) }, rest: { n: L.length - k, left: count(L.slice(k)) } }, 'with only what was known a year before');
  // what happens later changes nothing in an earlier sum
  eq(JSON.stringify(K.learn(K.spans(b.pols, b.rises), back)), JSON.stringify(K.learn(K.spans(then, b.rises), back)), 'nothing from after that day');
  // moved to another plan with the agent: stayed
  const moved = b.pols.map(p => (p.left ? { ...p, left: false } : p)); eq(K.build(moved, { asOf: NOW }).ready, false); eq(K.learn(K.spans(moved), T).ends, 0);
  eq([K.build([], {}).ready, K.build([], { asOf: NOW }).ready, K.build(b.pols.slice(0, 20), { asOf: NOW }).ready], [false, false, false], 'too little to learn from');
  eq(K.spans([{ client: 'A', on: '2026-01-01', family: 'Annuity' }, { client: 'A', family: 'Med Supp' }, { on: '2026-01-01' }, null, { client: 'A', on: '2026-05-01', off: '2026-01-01', family: 'Med Supp' }]).length, 0, 'paid once, no day, no client');
}
// every price increase there was (premiums.js), not the newest only
{ const pays = Array.from({ length: 30 }, (x, i) => { const v = i < 8 ? 100 : i < 20 ? 110 : 121; return { kind: 'renewal', policy: 'P1', client: 'A', carrier: 'Aetna', family: 'Med Supp', date: iso(Date.UTC(2024, i, 10)), amt: v / 5, prem: v, pct: 20 }; }); eq(P.rises(pays, { P1: 30 }), { P1: ['2024-09-10', '2025-09-10'] }); eq(P.rises(pays.slice(0, 8), {}), {}); }

// ---- a whole book of statements ----
const recs = S.movedTo(NOW).recs || S.movedTo(NOW), D = buildSummary(recs, { ...S.sampleConfig(), today: NOW }, { today: NOW }), R = D.keep, who = new Set(D.clients.list.filter(c => c.active > 0 || (c.detail || []).some(d => d.status !== 'No')).map(c => c.client));
ok(R.ready && R.first.length > 5 && R.first.every(p => who.has(p.client)), 'the sample book has a list'); { const gone = new Set(D.lapses.lapses.map(l => l.policy)); ok(R.ends <= gone.size + 5 && R.ends >= 10, `endings are the lapses: ${R.ends} of ${gone.size}`); }
const noCall = new Set(D.lists.people.filter(p => p.g.includes(Lists.NO_CALL)).map(p => p.client)), can = R.first.filter(p => !noCall.has(p.client)); ok(can.length < R.first.length, 'somebody asked not to be called');
const fit = r => D.lists.people.filter(p => Lists.fits(p, Lists.sanitizeRules(r), NOW)).map(p => p.client).sort(); eq(fit({ lv: 'ten' }), R.first.slice(0, 10).filter(p => can.includes(p)).map(p => p.client).sort()); eq(fit({ lv: 'all' }), can.map(p => p.client).sort()); eq(Lists.sanitizeRules({ lv: 'x' }).lv, undefined); eq(Lists.describe({ lv: 'ten' }), 'Most likely to leave, the first 10'); eq(D.lists.starters.find(s => s.n === 'Most likely to leave').count, can.length);
for (const q of ['who is most likely to leave', 'which clients might leave me', 'who could cancel soon', 'clients at risk']) { const a = Ask.ask(q, D, { today: NOW }); eq([a.kind, a.rows[0].client, a.rows.length], ['mayleave', R.first[0].client, 8], q); }
ok(Ask.ask('who left', D, { today: NOW }).kind !== 'mayleave'); ok(Ask.ask('what is at risk', D, { today: NOW }).kind !== 'mayleave', 'advances at risk stay with Chargeback watch');

// ---- the pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`keep: ${n} checks passed (no browser here for the pages)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [], body = JSON.stringify({ ...D, keep: { ...R, check: { first: { n: 20, left: 8 }, rest: { n: 80, left: 12 } } } });
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.setDefaultTimeout(20000);
    p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(NOW + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body }));
    const txt = s => p.locator(s).first().innerText().then(t => t.replace(/\s+/g, ' '));
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('retention')); const t = await txt('#kpCard');
    ok(t.includes(`learned from the ${R.ends} policies`) && t.includes('it would have put 20 clients first, and 40% of them lost a policy since, against 15% of the rest.') && !/better than chance/.test(t) && !/March 31/.test(t), w + t); eq(await p.locator('#kpCard .kt-row').count(), 6); ok(t.includes(`Call them (${can.length})`) && /Do not call/.test(t), w + 'who asked not to be called is marked, and not on the call list');
    if (process.env.SHOT) { await p.locator('#kpCard').scrollIntoViewIfNeeded(); await p.locator('#kpCard').screenshot({ path: `${process.env.SHOT}-${width}.png` }); }
    await p.click('#kpCard [data-kp=all]'); eq(await p.locator('#kpCard .kt-row').count(), R.first.length); eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, w + 'no sideways scroll');
    eq(await p.evaluate(() => { const K = DATA.keep; const was = K.check; K.check = { first: { n: 20, left: 3 }, rest: { n: 80, left: 12 } }; const s = kpCheck(K); K.check = was; return /little better than chance/.test(s); }), true, 'and says so when it was no better than chance');
    await p.click('#kpCard [data-kp=list]'); await p.waitForSelector('#lsRules .ls-chip'); eq(await p.locator('#lsRules .ls-chip[data-f="lv"].on').innerText(), 'The first 25'); eq(await p.evaluate(() => lsFit().length), can.length); await ctx.close();
  }
  { const ctx = await br.newContext({ timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-02-10T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('retention')); ok(/Until March 31, ask how a Medicare Advantage plan is working/.test(await p.locator('#kpCard').innerText()), 'in the open enrollment months, service comes first'); await p.evaluate(() => { DATA.keep = { ready: false, first: [] }; kpDraw(); }); eq(await p.locator('#kpCard').isVisible(), false); await ctx.close(); }
  eq(errs, []); await br.close(); console.log(`keep: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
