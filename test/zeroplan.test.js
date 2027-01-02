'use strict';
// Plans that came without a commission (nopay.js sold/moves), the same in Roost and HiStak. No statement ever shows them, only the
// application does. The sample book where one client's Medicare Advantage plan stops at New Year, held against the very same book
// where it goes on: logged as an application that pays none, the client stays, nothing is lost, and the money is what the statements
// say. A new client on such a plan, a plan not begun yet, one that pays after all, a Supplement for an Advantage plan, the carrier's
// own list, Ask, and the pages on a phone and a computer. Synthetic names. Run: node test/zeroplan.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const P = require('../nopay.js'), Apps = require('../apps.js'), T = require('../touch.js'), { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), Ask = require('../askbook.js');
const HISTAK = fs.existsSync(path.join(__dirname, '..', 'app.js')), MA = 'Medicare Advantage', MS = 'Med Supp', PDP = 'Part D (PDP)', DAY = '2027-04-20';

// ---- which plans ----
const it = (id, o) => ({ id, status: 'none', f: 'ma', carrier: 'Aetna', effective: '2027-01-01', written: '2026-11-20', client: null, name: 'Jane Q. Sample', ...o }), got = (l, pols, d) => P.sold(l, pols || [], d || DAY).map(p => [p.client, p.policy, p.family, p.begins]);
eq(got([it('a7')]), [['SAMPLE, JANE Q', 'App 7', MA, '2027-01-01']], 'named as a statement names a client');
eq(got([it('a7', { name: 'Robert Sample Jr.' })])[0][0], 'SAMPLE JR, ROBERT'); eq(got([it('a7', { client: 'SAMPLE, JANE' })])[0][0], 'SAMPLE, JANE');
eq([got([it('a7')], [], '2026-12-31'), got([it('a7', { status: 'late' })]), got([it('a7', { status: 'out' })]), got([it('a7', { status: 'paid' })]), got([it('a7', { f: 'ann' })])], [[], [], [], [], []], 'not begun yet, owed, called off, paid, and an annuity are no such plan');
eq(got([it('a7'), it('a9', { effective: '2027-03-01', carrier: 'Humana' })]).map(x => x[1]), ['App 9'], 'the newest one is the one they have');
eq(got([it('a7'), it('a9', { f: 'ms', effective: '2027-03-01' }), it('a8', { f: 'pdp', effective: '2027-03-01' })]).map(x => x[2]).sort(), [MS, PDP], 'a Supplement and a drug plan end the Advantage plan');
eq(got([it('a7'), it('a9', { f: 'dv' })]).length, 2, 'dental goes beside it');
const pol = (o) => ({ policy: 'P1', client: 'SAMPLE, JANE', carrier: 'Humana', family: MA, status: 'Yes', firstAdvance: '2027-03-10', lastResidual: null, ...o }), J = { client: 'SAMPLE, JANE' };
eq(got([it('a7', J)], [pol()]), [], 'a plan sold since then that pays took its place'); eq(got([it('a7', J)], [pol({ family: MS })]), [], 'of either kind'); eq(got([it('a7', J)], [pol({ family: 'Dental / Vision' })]).length, 1); eq(got([it('a7', J)], [pol({ firstAdvance: '2024-01-10' })]).length, 1);
// what they had before
const mv = (o, z) => P.moves(P.sold([it('a7', { ...J, ...z })], [], DAY), [pol({ status: 'No', loss_type: 'lapse', lastResidual: '2026-12-10', ...o })]).items.map(i => [i.from.policy, i.to.policy, i.carrier_changed]);
eq(mv(), [['P1', 'App 7', true]]); eq(mv({ carrier: 'Aetna' }), [['P1', 'App 7', false]]); eq(mv({ family: MS }).length, 1, 'from a Supplement to an Advantage plan'); eq(mv({ family: PDP }).length, 1);
eq([mv({ family: 'Dental / Vision' }), mv({ lastResidual: '2026-05-10' }), mv({ client: 'OTHER, ANN' }), mv({ loss_type: null }), mv({ family: PDP }, { f: 'ms' })], [[], [], [], [], []], 'another line, another year, another client, not lost, and a drug plan beside a Supplement stay as they are');

// ---- a whole book ----
const recs = S.movedTo(DAY).filter(r => !r.pending), book = (rr, a) => { const c = { ...S.sampleConfig(), today: DAY }; c.profile = { ...(c.profile || {}), apps: { n: 900, a: a || {} } }; if (HISTAK) c.apps = c.profile.apps; return buildSummary(rr, c, { today: DAY }); };
const A = book(recs), pick = A.clients.list.map(c => ({ c, d: c.detail.find(d => d.status === 'Yes' && d.family === MA && d.first_written && d.first_written < '2026-06-01') })).find(x => x.d && x.c.detail.filter(d => d.family === MA).length === 1), who = pick.c.client, old = pick.d.policy, id = T.clientId(who);
const cut = recs.map(r => (r.date >= '2027-01-01' ? { ...r, items: r.items.filter(i => i.policy !== old) } : r)), zero = { c: id, car: 'Aetna', f: 'ma', w: '2026-11-20', e: '2027-01-01', z: 1 };
const X = book(cut), Y = book(cut, { a800: zero }), me = s => s.clients.list.find(c => c.client === who), act = s => s.clients.list.reduce((t, c) => t + c.active, 0), lost = s => s.lapses.lapses.some(l => l.policy === old);
ok(lost(X) && me(X).lapsed === me(A).lapsed + 1, 'unsaid, the plan reads as lost'); eq([act(X), act(Y)], [act(A) - 1, act(A)], 'said, the client has as many as before');
eq([lost(Y), me(Y).lapsed, me(Y).replaced, Y.clients.list.length], [false, me(A).lapsed, (me(A).replaced || 0) + 1, A.clients.list.length]); eq(Y.retention.totals.persistency >= X.retention.totals.persistency, true);
eq([Y.followups.counts.by_kind.lapse || 0, Y.followups.counts.by_kind.save || 0], [A.followups.counts.by_kind.lapse || 0, A.followups.counts.by_kind.save || 0], 'no call to win them back');
const z = me(Y).detail.find(d => d.zero); eq([z.policy, z.carrier, z.family, z.net, z.status, z.unpaid, z.first_written, z.begins, z.written, z.before], ['App 800', 'Aetna', MA, 0, 'No Residual', true, null, '2027-01-01', '2026-11-20', undefined]); eq(me(Y).detail.find(d => d.policy === old).replaced, true);
eq([Y.years, Y.monthly, Y.runrate, Y.value, Y.annuities, Y.projections, Y.plan], [X.years, X.monthly, X.runrate, X.value, X.annuities, X.projections, X.plan], 'not a cent of it is in the money, nor in what is to come: the client stayed, the pay did not'); eq([Y.retention.totals.policies, Y.growth.months.map(m => m.total)], [X.retention.totals.policies, X.growth.months.map(m => m.total)], 'nor in the policies the statements show');
const from = s => { const t = s.touch.clients.find(c => c.client === who); return t && t.since; }; eq(from(Y), from(A), 'with you since the day they came');
// a new client, and one whose plan pays after all
const nu = { nm: 'Jane Newperson', car: 'Aetna', f: 'ma', w: '2026-12-01', e: '2027-01-01', z: 1 }, N = book(recs, { a801: nu }), jn = N.clients.list.find(c => c.client === 'NEWPERSON, JANE'); ok(jn && jn.active === 1 && jn.lapsed === 0 && jn.net === 0);
eq([N.clients.list.length, N.touch.clients.length, N.reviews.totals.clients], [A.clients.list.length + 1, A.touch.clients.length + 1, A.reviews.totals.clients + 1], 'on Clients, birthdays and reviews'); eq(N.touch.clients.find(c => c.client === 'NEWPERSON, JANE').since, '2027-01-01');
eq(N.clients.list.filter(c => c !== jn).map(c => [c.client, c.active, c.net]), A.clients.list.map(c => [c.client, c.active, c.net]), 'nobody else changes');
{ const s = Apps.buildApps({ n: 2, a: { a1: nu } }, [{ client: 'NEWPERSON, JANE', policy: 'ZP1', carrier: 'Aetna', family: MA, firstAdvance: '2027-02-10', advances: 300, status: 'Yes' }], { today: DAY, asOf: '2027-04-14' }); eq(s.items[0].status, 'paid'); eq(P.sold(s.items, [], DAY), [], 'it paid after all: the statements have it'); }

// ---- Ask ----
const q = (t, s) => Ask.ask(t, s, { today: DAY }); let r = q('which clients pay me nothing', N); eq([r.kind, r.value, r.rows[0].l], ['nopay', 1, 'Jane Newperson']); ok(/never? (?:ever )?shows|ever shows/.test(r.note), r.note); eq(q('which carriers pay nothing', N).rows, [{ l: 'Aetna ' + MA, v: '1 plan without commission' }]);
eq(q('which carriers pay nothing', A).value, 0); r = q('is jane newperson a client', N); eq([r.head, r.rows[0].v], ['Yes', 'since Jan 2027']); r = q('jane newperson policy number', N); eq([r.head, r.value], ['None yet', []]); eq(q('how many active policies', N).value, q('how many active policies', A).value + 1);

// ---- the pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`zeroplan: ${n} checks passed (no browser here for the pages)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.setDefaultTimeout(20000); let st = { n: 1, a: {} };
    p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z'));
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(book(cut, st.a)) }));
    await p.route('**/api/apps', x => { const y = Apps.applyAction(st, JSON.parse(x.request().postData()), DAY); st = y.state; x.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', ...y }) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); const txt = s => p.locator(s).first().innerText().then(t => t.replace(/\s+/g, ' ')), shot = async (v, at) => { if (!process.env.SHOT) return; if (at) await p.locator(at).evaluate(x => x.scrollIntoView({ block: 'center' })); await p.screenshot({ path: `${process.env.SHOT}-${v}-${width}.png` }); };
    // from the lapse: what happened, and the application is filled in but for the carrier
    const lid = await p.evaluate(o => DATA.lapses.lapses.find(l => l.policy === o).id, old); await p.evaluate(i => { gotoView('retention'); lpPick('all'); lpOpenForm(i); }, lid); ok(/pays no commission\?/.test(await txt('#lpZero')), w + 'asked'); await shot('lapse', '#lpFormCard');
    await p.click('#lpZero [data-act="zero"]'); eq(await p.evaluate(() => [document.body.dataset.page, $('#apX').value, $('#apLine').value, $('#apE').value, $('#apW').value]), ['apps', '0', 'ma', '2027-01-01', '2026-12-31'], w + 'filled in'); ok(/On your statements/.test(await txt('#apWhoNote')), 'the client it is'); ok(/your client has with you/.test(await txt('#apXNote')));
    await p.fill('#apCar', 'Aetna'); await shot('form', '#apFormCard'); await p.click('#apForm button[type="submit"]'); await p.waitForFunction(() => apZero(DATA) !== ''); eq(await p.evaluate(o => DATA.lapses.lapses.some(l => l.policy === o), old), false, w + 'not a loss any more, without a reload');
    // the client's page: the new plan pays nothing, the old one was replaced
    await p.evaluate(c => openClient(c), who); const t = await txt('#cliDetailTable'); ok(/App 1/.test(t) && /Pays nothing/.test(t) && /Replaced/.test(t), w + t); ok(/1 replaced/.test(await txt('#cliDetailKpis')), w + await txt('#cliDetailKpis')); await shot('client', '#cliDetailTable');
    eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, w + 'no sideways scroll');
    // a life policy that stopped has nothing of the kind, and the application taken back brings the lapse back
    await p.evaluate(() => { gotoView('apps'); apPick('all'); }); await p.click('#apList [data-act="remove"]'); await p.waitForFunction(() => apZero(DATA) === ''); eq(await p.evaluate(o => DATA.lapses.lapses.some(l => l.policy === o), old), true, w + 'taken back');
    // the carrier's own list names the plan: it is known, and nobody is asked why it was never paid
    const bk = await p.evaluate(([L, c, d]) => { const m = bklMine(d), r = { name: c, policy: '', product: 'MA PPO', line: 'Medicare Advantage', carrier: 'Aetna', eff: '2027-01-01', end: null, st: 'on' }, o = { today: L, year: {} }; const a = bklBuild([r], m, o), b = bklBuild([r], m.filter(x => !x.zero), o); return [a.unpaid.length + a.stopped.length, a.fine, b.unpaid.length + b.stopped.length]; }, [DAY, 'NEWPERSON, JANE', N]); eq(bk, [0, 1, 1], w + 'their list and yours agree');
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`zeroplan: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
