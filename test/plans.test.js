'use strict';
// Everybody on a plan, as a call list (lists.js and its page block, the same in Roost and HiStak): who is on it counted again from
// the book, the newest of a kind only, the dates a plan that stopped on December 31 leaves open in each part of the year, the rule
// saved and read back, and the page on a phone and a computer. Run: node test/plans.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const L = require('../lists.js'), { buildAgenda } = require('../agenda.js'), { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js');

// ---- the words ----
eq(L.planKey('Humana', 'HUMANA MEDADVANTAGE PPO'), 'Humana: HUMANA MEDADVANTAGE PPO'); eq([L.planKey('', 'X'), L.planKey('X', '')], ['', '']);
for (const [k, t] of [['Humana: HUMANA MEDADVANTAGE PPO', 'Humana MedAdvantage PPO'], ['UnitedHealthcare: AARP MEDICARE ADVANTAGE', 'UnitedHealthcare AARP Medicare Advantage'], ['Mutual of Omaha: MUTUAL MED SUPP PLAN N', 'Mutual of Omaha Med Supp Plan N'],
  ['Wellcare: Wellcare Value Script', 'Wellcare Value Script'], ['Aetna: AETNA', 'Aetna Aetna']]) eq(L.planName(k), t);

// ---- the dates ----
const sea = d => { const x = L.planSeason(d); return x && [x.before, x.year, x.ends, x.until, x.medigap]; };
eq(sea('2026-09-30'), null); for (const d of ['2026-10-01', '2026-12-07']) eq(sea(d), [true, 2027, '2026-12-31', '2027-02-28', '2027-03-04'], d);
for (const d of ['2026-12-08', '2026-12-31', '2027-01-01', '2027-02-28']) eq(sea(d), [false, 2027, '2026-12-31', '2027-02-28', '2027-03-04'], d); eq(sea('2027-03-01'), null);
eq(sea('2028-02-29'), [false, 2028, '2027-12-31', '2028-02-29', '2028-03-03'], 'a leap year: the last day of February, and 63 days'); eq(sea('2028-03-01'), null);
for (const [d, on] of [['2027-02-20', '2027-02-28'], ['2028-02-20', '2028-02-29']]) { const i = buildAgenda(null, { today: d }).items.find(x => /plan stopped/.test(x.title)); eq(i && i.date, on, 'on the Agenda, on the last day of February'); }

// ---- who is on it ----
const pol = (client, family, carrier, product, d, o) => ({ client, family, carrier, product, policy: client + product + d, status: 'Yes', firstAdvance: d, advances: 1, residual: 1, lastResidual: '2026-12-20', ...o }), MA = 'Medicare Advantage';
const P = [pol('A, ANN', MA, 'Humana', 'HUMANA GOLD PPO', '2024-10-20'), pol('B, BO', MA, 'Humana', 'HUMANA GOLD PPO', '2023-10-20'), pol('B, BO', MA, 'Aetna', 'AETNA VALUE HMO', '2026-11-02'), pol('C, CY', MA, 'Humana', 'HUMANA GOLD PPO', '2022-10-20', { status: 'No' }),
  pol('D, DEE', MA, 'Humana', 'HUMANA GOLD PPO', null, { before: true, firstResidual: '2026-11-01' }), pol('D, DEE', 'Dental / Vision', 'Humana', 'HUMANA DENTAL', '2026-11-20'), pol('D, DEE', 'Dental / Vision', 'Aetna', 'AETNA DENTAL', '2025-11-20')];
const live = ['A, ANN', 'B, BO', 'D, DEE'], ids = { 'A, ANN': 'a'.repeat(12), 'B, BO': 'b'.repeat(12), 'C, CY': 'c'.repeat(12), 'D, DEE': 'd'.repeat(12) };
const D = L.buildLists({}, P, { today: '2027-01-05', clientId: c => ids[c], plainName: x => x, firstName: x => x, touch: { clients: live.map(c => ({ id: ids[c], client: c, name: c, first: c, lines: [...new Set(P.filter(p => p.client === c).map(p => p.family))], carriers: ['Humana'], policies: 1, residual_year: 0, since: null, last_touch: null })) } });
const G = 'Humana: HUMANA GOLD PPO', who = r => D.people.filter(p => L.fits(p, L.sanitizeRules(r), '2027-01-05')).map(p => p.client);
eq(who({ pl: [G] }), ['A, ANN', 'D, DEE'], 'on it today: not who is already on a newer plan, and somebody from before the statements too');
eq(who({ pl: [G], st: 'off' }), ['C, CY'], 'who left was on it last'); eq(who({ pl: [G], st: 'all' }), ['A, ANN', 'C, CY', 'D, DEE']); eq(who({ pl: ['Aetna: AETNA VALUE HMO', G] }), ['A, ANN', 'B, BO', 'D, DEE'], 'any of these');
eq(D.people.find(p => p.client === 'D, DEE').k, ['Aetna: AETNA DENTAL', 'Humana: HUMANA DENTAL', G], 'two dental plans are two plans'); eq(D.plans, [{ k: G, n: 2, l: 'ma' }, { k: 'Aetna: AETNA DENTAL', n: 1, l: 'dv' }, { k: 'Aetna: AETNA VALUE HMO', n: 1, l: 'ma' }, { k: 'Humana: HUMANA DENTAL', n: 1, l: 'dv' }], 'the most clients first');
eq(L.describe({ pl: [G] }), 'On Humana Gold PPO'); eq(L.describe({ pl: [G], st: 'off' }), 'Clients who left: were on Humana Gold PPO'); eq(L.sanitizeRules({ pl: [G, G, 'no colon', 7, '<b>: x'] }).pl, ['Humana: HUMANA GOLD PPO', 'b : x'].sort(), 'only plans, tidied');
const saved = L.applyAction(null, { action: 'save', n: 'Gold stopped', r: { pl: [G] }, ...L.PLAN_MSG }, '2027-01-05'); eq(L.sanitizeState(JSON.parse(JSON.stringify(saved.state))), saved.state, 'kept as it is'); eq(saved.state.l[0].r, { pl: [G] });
for (const t of [L.PLAN_MSG.m, L.PLAN_MSG.z, L.LETTERS.stop.t, L.LETTERS.stop.z]) ok(t.includes('{first}') && !/premium|benefit|enroll|\bfree\b|Humana|\$|prima|beneficio|gratis/i.test(t), 'the words name no plan, price or benefit'); ok(L.PLAN_MSG.m.length <= L.MSG_MAX && L.PLAN_MSG.z.length <= L.MSG_MAX);
{ const si = path.join(__dirname, '..', 'settings-input.js'); if (fs.existsSync(si) && /applyLists/.test(fs.readFileSync(si, 'utf8'))) { const { applyLists } = require(si); if (applyLists) { eq(applyLists(null, { action: 'save', n: 'x', r: { pl: [G] } }, '2027-01-05').state.l[0].r.pl, [G], 'the server takes the rule'); assert.throws(() => applyLists(null, { action: 'save', n: 'x', r: { pl: G } }, '2027-01-05')); n++; } } }

// ---- over the whole sample: the same people as the book's own newest plan of each kind ----
const recs = S.movedTo('2027-01-01'), cfg = S.sampleConfig(), B = buildSummary(recs, cfg, { today: '2027-01-05' }), BD = B.lists, one = new Set([MA, 'Part D (PDP)', 'Med Supp']);
ok(BD.plans.length >= 4); eq(BD.plans.map(x => x.n), BD.plans.map(x => x.n).sort((a, b) => b - a));
for (const x of BD.plans) { const fit = BD.people.filter(p => L.fits(p, { pl: [x.k] }, BD.today)); eq(fit.length, x.n, x.k + ': the number on the chip is the number on the list');
  for (const p of fit) { const d = B.clients.list.find(c => c.client === p.client).detail, me = d.filter(y => `${y.carrier}: ${y.product}` === x.k), fam = me[0].family; ok(me.some(y => y.status !== 'No'), 'in force'); if (one.has(fam)) ok(!d.some(y => y.family === fam && y.status === 'Yes' && (y.first_written || '') > me.map(z => z.first_written || '').sort().pop()), p.client + ': nothing newer of that kind'); } }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`plans: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-05T18:00:00Z'));
    const c2 = S.sampleConfig(), now = () => buildSummary(recs, c2, { today: '2027-01-05' });
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    await p.route('**/api/lists', x => { let body; try { const z = L.applyAction(c2.lists, JSON.parse(x.request().postData()), '2027-01-05'); c2.lists = (c2.profile = c2.profile || {}).lists = z.state; body = { status: 'ok', id: z.id, n: z.n }; } catch (e) { body = { status: 'error', message: e.message }; } x.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); const txt = s => p.locator(s).first().innerText().then(t => t.replace(/\s+/g, ' '));
    await p.evaluate(() => { _lsId = null; gotoView('lists'); renderLists(); }); const want = BD.plans.filter(x => x.l === 'ma' || x.l === 'pdp');
    ok(/^Did a plan stop for 2027\? Tap it, .* until Feb 28, 2027; it starts the month after\. Or buy a Medicare Supplement with no health questions until Mar 4, 2027\./.test(await txt('#lsPlans')), w + await txt('#lsPlans')); eq(await p.$$eval('#lsPlans [data-ls="byplan"] i', l => l.map(e => +e.textContent)), want.map(x => x.n), w + 'the Medicare plans, and how many on each');
    ok(await p.evaluate(() => { const c = [...document.querySelectorAll('#lsBox .card h3')].map(e => e.textContent); return /Did a plan stop/.test(c[c.findIndex(t => /plan stop|Start from|More to start/.test(t))]); }), w + 'before the lists to start from');
    await p.click('#lsPlans [data-ls="byplan"]'); eq(await p.inputValue('#lsNameIn'), L.planName(want[0].k) + ' stopped'); ok((await txt('#lsCount')).startsWith(`${want[0].n} client`), w + 'everyone on it'); eq(await p.inputValue('#lsMsg'), L.PLAN_MSG.m);
    ok(await p.evaluate(k => [...document.querySelectorAll('#lsRules [data-f="pl"]')].some(e => e.dataset.v === k && e.classList.contains('on')), want[0].k), w + 'its rule is on, where it can be changed');
    await p.click(`#lsRules [data-f="pl"][data-v="${want[1].k}"]`); const both = BD.people.filter(x => L.fits(x, { pl: [want[0].k, want[1].k] }, BD.today)).length; ok((await txt('#lsCount')).startsWith(`${both} client`), w + 'a second plan joins it');
    await p.click('#lsForm .td-save'); await p.waitForFunction(() => document.querySelector('.ls-one')); ok(/^If these plans ended on December 31: They can join another .* Feb 28, 2027/.test(await txt('.ls-info')), w + 'the dates on the list'); ok((await txt('.ls-rule')).startsWith('On '), w + await txt('.ls-rule'));
    await p.click('[data-lt="list"]'); ok(/isn’t being offered again/.test(await txt('#ltBg')), w + 'its letter'); await p.keyboard.press('Escape'); await p.click('.ls-info [data-ls="periods"]'); eq(await p.evaluate(() => document.querySelector('.view.active').id), 'view-periods');
    eq(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, true);
    // in June there is nothing about dates, and every plan is there; in October the card looks ahead
    for (const [d, re, k] of [['2027-06-10', /^Plans Everyone on a plan/, BD.plans.length], ['2027-10-20', /^Is a plan not coming back for 2028\? .* until December 7 and, because their plan ends, on until Feb 29, 2028\./, null]]) {
      await p.evaluate(x => { DATA.lists.today = x; _lsId = null; gotoView('lists'); renderLists(); }, d); ok(re.test(await txt('#lsPlans')), w + d + ': ' + await txt('#lsPlans')); if (k) eq(await p.locator('#lsPlans [data-ls="byplan"]').count(), Math.min(12, k)); }
    await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`plans: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
