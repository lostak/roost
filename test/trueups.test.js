'use strict';
// True-ups: the other half of a first Medicare Advantage plan's commission (trueups.js and its card on Pay rates, the same
// files in Roost and HiStak). What is due for a first plan, for somebody who had Part D, and for a carrier that pays by the
// month; when it is late; which second payments count; a carrier whose other half the agency keeps; every change and its
// Undo; then the card on a phone and a computer, saved by the app's own server. Amounts worked out by hand from CMS's 2026
// and 2027 maximums ($694 and $725), synthetic data only. Run: node test/trueups.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert');
const { buildTrueups, withoutHalves, applyAction, sanitizeState, isEmptyState, dueFor, dueDay, policyKey } = require('../trueups.js');
const { buildSummary } = require('../aggregate.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const MA = 'Medicare Advantage', PD = 'Part D (PDP)', K = policyKey;

// ---- what is due ----
eq([dueFor('n', 694, '2026-07-01', 'Aetna'), dueFor('d', 694, '2026-07-01', 'Aetna'), dueFor('o', 694, '2026-07-01', 'Aetna')], [694, 347, 173.5], 'July: all of it; 6 of 12 months; half of that');
eq([dueFor('n', 725, '2027-01-01', 'Aetna'), dueFor('d', 725, '2027-01-01', 'Aetna'), dueFor('o', 725, '2027-01-01', 'Aetna')], [725, 725, 362.5], 'January: Part D before changes nothing');
eq([dueFor('n', 694, '2026-10-01', 'Aetna'), dueFor('d', 694, '2026-10-01', 'Aetna')], [694, 173.5], 'October: 3 months');
eq([dueFor('n', 694, '2026-04-01', 'Humana'), dueFor('n', 694, '2026-03-01', 'Humana'), dueFor('n', 725, '2027-01-01', 'Humana')], [520.5, 694, 725], 'Humana: by the month from April 2026 (9 of 12), all of it before');
eq([dueDay('2027-01-01', '2026-12-16'), dueDay('2027-01-01', '2027-01-20'), dueDay('2026-07-01', '2026-07-08'), dueDay('2026-07-01', '2026-08-12')], ['2027-01-31', '2027-02-19', '2026-08-30', '2026-09-11'], 'January 31; 60 days from the start; never under 30 from the first payment');

// ---- a book ----
const book = (rows, o) => {
  o = o || {}; const by = {}, pols = {};
  for (const [policy, client, carrier, date, payable, x] of rows) {
    (by[date] = by[date] || []).push({ section: 'advances', policy, client, carrier, payable });
    const p = pols[policy] = pols[policy] || { policy, client, carrier, product: 'PLAN', family: (x && x.family) || MA, firstAdvance: date }; if (date < p.firstAdvance) p.firstAdvance = date; Object.assign(p, x);
  }
  const row = (carrier, share) => ({ carrier, family: MA, new: { by_year: [{ year: 2026, paid: 694 * share, max: 694 }] } });
  return buildTrueups(o.st, Object.keys(by).sort().map(date => ({ date, items: by[date] })), Object.values(pols), { asOf: o.asOf || '2026-12-31', starts: o.starts, cms: { region: 'us', rows: [row('Aetna', 1), row('Cigna', 1), row('Humana', 1), row('Halfco', 0.5)] } });
};
const one = (rows, o) => { const t = book(rows, o); assert.strictEqual(t.items.length, 1, JSON.stringify(t)); const i = t.items[0]; return [i.status, i.start, i.more, i.came]; };
const JAN = ['P1', 'SAMPLE, ANN', 'Aetna', '2026-12-16', 362.5], ans = (a, ...p) => ({ p: Object.fromEntries(p.map(x => [K(x), a])) });
eq(book([['P1', 'SAMPLE, ANN', 'Aetna', '2026-12-16', 725]]).items, [], 'paid in full at once: nothing to watch');
{
  const i = book([JAN]).items[0]; eq([i.status, i.start, i.about, i.months, i.paid, i.due, i.by_day], ['ask', '2027-01-01', true, 12, 362.5, { n: 362.5, d: 362.5, o: 0 }, '2027-01-31'], 'half of 2027’s $725 in December: for January');
  eq(one([JAN], { st: ans('n', 'P1') }), ['wait', '2027-01-01', 362.5, 0], 'a first plan: on its way');
  eq(one([JAN], { st: ans('n', 'P1'), asOf: '2027-01-31' })[0], 'wait', '... to the last day'); eq(one([JAN], { st: ans('n', 'P1'), asOf: '2027-02-03' })[0], 'late', '... and late once the statements run past it');
  eq(one([JAN], { st: ans('o', 'P1'), asOf: '2027-02-03' }), ['no', '2027-01-01', 0, 0], 'had one before: half is right');
  const paid = [JAN, ['P1', 'SAMPLE, ANN', 'Aetna', '2027-01-20', 362.5]]; eq(one(paid, { asOf: '2027-02-03' }), ['in', '2027-01-01', 0, 362.5], 'the other half came');
  eq(book(paid, { asOf: '2027-02-03' }).items[0].came_on, '2027-01-20'); eq(one(paid, { asOf: '2027-01-15' })[0], 'ask', 'a statement after the newest one counted isn’t read');
  eq(one([JAN, ['P1', 'SAMPLE, ANN', 'Aetna', '2027-01-20', 30]], { asOf: '2027-02-03', st: ans('n', 'P1') }), ['late', '2027-01-01', 332.5, 0], 'a small extra isn’t the other half; it counts toward it');
}
{
  const JUL = ['P2', 'DEMO, BO', 'Aetna', '2026-07-08', 173.5];
  const i = book([JUL]).items[0]; eq([i.status, i.start, i.months, i.due, i.by_day], ['ask', '2026-07-01', 6, { n: 520.5, d: 173.5, o: 0 }, '2026-08-30'], '6 of 12 months of half: $694 in all for a first plan, $347 after Part D');
  eq([one([JUL], { st: ans('n', 'P2') }), one([JUL], { st: ans('d', 'P2') })], [['late', '2026-07-01', 520.5, 0], ['late', '2026-07-01', 173.5, 0]]);
  eq(one([JUL, ['P2', 'DEMO, BO', 'Aetna', '2026-08-19', 173.5]], { st: ans('n', 'P2') }), ['late', '2026-07-01', 347, 173.5], 'paid by the month for a first plan: the other months are still due');
  eq(one([JUL, ['P2', 'DEMO, BO', 'Aetna', '2026-08-19', 173.5]], { st: ans('d', 'P2') }), ['in', '2026-07-01', 0, 173.5], '... and all in after Part D');
  eq(book([['P2', 'DEMO, BO', 'Aetna', '2026-07-08', 347]]).items[0].due, { n: 347, d: 0, o: 0 }, '$347 in July: half a first year, or all of it by the month');
  eq(one([['P2', 'DEMO, BO', 'Aetna', '2026-08-12', 173.5]])[1], '2026-07-01', 'paid in August, for July'); eq(one([['P2', 'DEMO, BO', 'Aetna', '2026-08-12', 347]], { starts: { P2: '2026-06-01' } })[1], '2026-06-01', 'the day the agent gave comes first');
  eq(one([['P3', 'DEMO, CY', 'Humana', '2026-10-07', 347]]), ['no', '2026-10-01', 0, 0], 'Humana by the month: $347 is more than any October start is due, so nobody is asked');
  eq(one([['P3', 'DEMO, CY', 'Humana', '2026-10-07', 86.75]], { st: ans('n', 'P3') }), ['late', '2026-10-01', 86.75, 0], '3 of 12 months of $694, less the $86.75 paid');
}
// ---- what the statements say by themselves ----
{
  const old = ['P0', 'SAMPLE, ANN', 'Cigna', '2025-03-05', 300]; eq(one([old, JAN]).concat(book([old, JAN]).items[0].by), ['no', '2027-01-01', 0, 0, 'book'], 'their earlier Medicare Advantage plan is on the statements');
  eq(book([['P0', 'SAMPLE, ANN', 'Cigna', '2025-03-05', 50, { family: PD }], JAN]).items.map(i => [i.a, i.by, i.status]), [['d', 'book', 'wait']], 'Part D before: due');
  eq(book([old, JAN], { st: ans('n', 'P1') }).items[0].status, 'wait', 'the agent knows better'); eq(book([['P1', 'SAMPLE, ANN', 'Aetna', '2026-12-16', 362.5, { hasChargeback: true }]]).items, [], 'taken back: nothing to wait for');
  eq(book([['P1', 'SAMPLE, ANN', 'Aetna', '2024-12-18', 313]]).items, [], 'two years ago: let go'); eq(book([['P1', 'SAMPLE, ANN', 'Aetna', '2026-12-16', 362.5, { family: 'Med Supp' }]]).items, []);
}
// ---- a carrier that has only ever paid half ----
{
  const H = ['H1', 'FICTION, DI', 'Halfco', '2026-12-16', 362.5], pd = ['P0', 'FICTION, DI', 'Cigna', '2025-03-05', 50, { family: PD }], t = book([H, JAN]);
  eq([t.carriers, t.items.length], [['Halfco'], 2], 'named, once'); eq(book([pd, H]).items.map(i => [i.status, i.a, i.hint, i.more]), [['ask', null, 'd', 362.5]], 'not called due on the statements’ word alone');
  const off = { c: ['Halfco'] }; eq([book([H, JAN], { st: off }).items.map(i => i.carrier), book([H, JAN], { st: off }).off, book([H, JAN], { st: off }).carriers], [['Aetna'], ['Halfco'], []], 'set aside');
  const came = ['H2', 'MOCK, ED', 'Halfco', '2025-12-17', 347], came2 = ['H2', 'MOCK, ED', 'Halfco', '2026-01-21', 347]; const u = book([H, came, came2], { st: off }); eq([u.off, u.carriers, u.items.length], [[], [], 2], 'it did send one: watched again');
  eq(u.totals, { ask: 1, ask_more: 362.5, wait: 0, wait_more: 0, late: 0, late_more: 0, in: 1, in_sum: 347, no: 0 }, 'the totals'); eq(u.items.map(i => i.status), ['ask', 'in'], 'what needs an answer first');
}
// ---- one missing payment, asked about once ----
{
  const tu = book([JAN]), R = { under: [{ kind: 'new', policy: 'P1', gap: 362.5 }, { kind: 'renewal', policy: 'P1', gap: 5 }, { kind: 'new', policy: 'X', gap: 40.1 }], total: { under_count: 3, under_gap: 407.6, new_checked: 10, other: 1 } };
  const r = withoutHalves(R, tu); eq([r.under.length, r.total], [2, { under_count: 2, under_gap: 45.1, new_checked: 9, other: 1 }], 'left off “paid under your rate”'); ok(withoutHalves(r, tu) === r, 'nothing to leave out: as it was');
}
// ---- changes and Undo ----
{
  const a = K('P1'), b = K('P2'), r = applyAction(null, { action: 'answer', list: [{ id: a, a: 'n' }, { id: b, a: 'o' }] }); eq(r.state, { p: { [a]: 'n', [b]: 'o' }, c: [] });
  const r2 = applyAction(r.state, { action: 'answer', list: [{ id: a, a: 'd' }] }); eq(r2.was, { action: 'answer', list: [{ id: a, a: 'n' }] }); eq(applyAction(r2.state, r2.was).state, r.state, 'Undo puts it back'); ok(isEmptyState(applyAction(r.state, r.was).state), 'Undo to nothing');
  const c = applyAction(null, { action: 'carrier', car: ' Half<co> ', off: true }); eq(c.state.c, ['Half co']); eq(applyAction(c.state, c.was).state.c, []); eq(applyAction(c.state, { action: 'carrier', car: 'Half co', off: true }).was.off, true, 'said twice: Undo leaves it');
  for (const o of [null, {}, { action: 'x' }, { action: 'answer' }, { action: 'answer', list: [] }, { action: 'answer', list: [{ id: 'P1', a: 'n' }] }, { action: 'answer', list: [{ id: a, a: 'z' }] }, { action: 'answer', list: [{ id: a, a: 'toString' }] }, { action: 'carrier', car: '', off: true }, { action: 'carrier', car: 'A' }]) { assert.throws(() => applyAction(null, o)); n++; }
  eq(sanitizeState({ p: { [a]: 'n', x: 'n', [b]: 'q', __proto__: { z: 1 } }, c: ['A', 'A', 5, ''], z: 1 }), { p: { [a]: 'n' }, c: ['A'] }, 'only what belongs'); ok(!JSON.stringify(r.state).includes('P1'), 'no policy number is kept');
}

// ---- the page, saved by the app's own server ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`trueups: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), errs = [], T0 = buildSummary(H.BOOK, {}).trueups;
  ok(T0.totals.ask >= 4 && T0.carriers.length === 1, 'the made-up book has some to ask about'); const car = T0.carriers[0];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('rates')); await p.waitForSelector('#tuCard:not([hidden])');
    const tot = () => p.evaluate(() => DATA.trueups.totals), until = k => p.waitForFunction(([k, v]) => DATA.trueups.totals[k] === v, k), txt = s => p.locator(s).first().innerText().then(s => s.replace(/\u00a0/g, ' ')), usd = v => '$' + Math.round(v).toLocaleString('en-US');
    eq(await tot(), T0.totals, w + 'the server finds the same'); ok((await txt('#tuCard .tu-sum .ask b')) === usd(T0.totals.ask_more) && (await txt('#tuCard .tu-note')).includes(`${car} has never sent you a second payment`), w + 'what it could come to');
    const first = T0.items.find(i => i.status === 'ask'), row = `#tuCard .tu-row:has([data-id="${first.id}"])`; ok((await txt(row)).includes(first.carrier) && !(await p.content()).match(new RegExp(`data-[a-z]+="[^"]*${first.client.split(',')[0]}, `)), w + 'the row, with no name in its markup');
    // their first one: late, as the statements run past its day; then Ask, with everything filled in
    await p.click(`${row} [data-a="n"]`); await until(['ask', T0.totals.ask - 1]); eq([(await tot()).late, (await tot()).late_more], [1, first.due.n], w + 'late'); ok((await p.evaluate(() => tuHome(DATA.trueups).t)).startsWith('1 true-up late: ' + usd(first.due.n)), w + 'and on Home');
    ok((await p.evaluate(() => document.activeElement.closest('#tuCard .tu-row') !== null)), w + 'ready for the next one'); ok(/more is due by/.test(await txt('#fuToast')), w + 'said');
    await p.click(`${row} [data-tu="raise"]`); await p.waitForSelector('#view-disputes.active form, #view-disputes.active #dpForm'); ok(await p.evaluate(x => [...document.querySelectorAll('#view-disputes input,#view-disputes select')].some(e => Number(e.value) === x), first.due.n), w + 'the amount is filled in');
    await p.evaluate(() => gotoView('rates')); await p.click(`${row} [data-tu="a"]`); await until(['late', 0]); eq(await tot(), T0.totals, w + 'asked again');
    // had one before, then Undo
    await p.click(`${row} [data-a="o"]`); await until(['no', 1]); await p.click('#fuToast button'); await until(['no', 0]); eq(await tot(), T0.totals, w + 'undone');
    // the agency keeps it, and watched again
    await p.click('#tuCard .tu-note [data-off="1"]'); await p.waitForFunction(() => DATA.trueups.off.length === 1); ok((await p.evaluate(c => !DATA.trueups.items.some(i => i.carrier === c), car)) && (await txt('#tuCard')).includes(`Watch ${car} again`), w + 'left out');
    await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('rates')); await p.click('#tuCard .tu-off button'); await p.waitForFunction(() => DATA.trueups.off.length === 0); eq(await tot(), T0.totals, w + 'kept, then watched again');
    eq(await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('#tuCard button:not(.pi-more),#tuCard summary')].every(e => !e.offsetWidth || e.offsetHeight >= 36)]), [true, true], w + 'fits, with room for a finger'); await ctx.close();
  }
  // what the server won't take
  for (const o of [{ action: 'answer', list: [{ id: 'x', a: 'n' }] }, { action: 'answer' }, { action: 'carrier', car: 'A' }, { action: 'carrier', car: 'x'.repeat(5000) }, { action: 'nope' }]) eq((await H.request('POST', '/api/trueups', o)).status, 400, JSON.stringify(o).slice(0, 60));
  eq(errs, []); await b.close(); console.log(`trueups: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
