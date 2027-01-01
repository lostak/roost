'use strict';
// Lines a carrier stopped paying on (nopay.js and its page block, the same in Roost and HiStak). The sample book with one carrier's
// Part D residual gone from January on, held against the very same book where it goes on: unsaid it is asked about, and said
// nobody is lost, chased or expected to pay, while the money is what the statements say. Applications that pay nothing, Ask, the
// month's pay, the scorecard, and the pages on a phone and a computer. Synthetic names. Run: node test/nopay.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const P = require('../nopay.js'), Apps = require('../apps.js'), { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), Ask = require('../askbook.js');
const PDP = 'Part D (PDP)', MA = 'Medicare Advantage', DAY = '2027-04-20';

// ---- what is kept ----
const c0 = {}; eq(P.change(c0, { carrier: ' Well<care> ', f: 'pdp', do: 'end', from: '2027-01' }), { no_pay: 1 }); eq(c0.no_pay, [{ c: 'Well care', f: 'pdp', from: '2027-01' }]);
P.change(c0, { carrier: 'WELLCARE', f: 'pdp', do: 'end', from: '2027-03' }); eq(c0.no_pay, [{ c: 'WELLCARE', f: 'pdp', from: '2027-03' }], 'one entry for a carrier and line, however it is written');
const E0 = P.endsFor(c0); eq([E0('Wellcare', PDP), E0('Wellcare', MA), E0('Humana', PDP)], ['2027-03-01', null, null]);
P.change(c0, { carrier: 'Humana', f: 'ma', do: 'no' }); eq(P.endsFor(c0)('Humana', MA), null, 'owed is not ended'); eq(P.list(c0).length, 2); P.change(c0, { carrier: 'Humana', f: 'ma', do: 'ask' }); P.change(c0, { carrier: 'wellcare', f: 'pdp', do: 'ask' }); eq(c0, {}, 'nothing is left behind');
for (const [o, w] of [[{}, /Which carrier/], [{ carrier: 'A', f: 'x', do: 'end' }, /Which line/], [{ carrier: 'A', f: 'constructor', do: 'end' }, /Which line/], [{ carrier: 'A', f: 'ma', do: 'end', from: '2027-13' }, /From which month/], [{ carrier: 'A', f: 'ma', do: 'x' }, /unknown/]]) { assert.throws(() => P.change({}, o), w); n++; }
eq(P.list({ no_pay: [null, { c: 'A' }, { c: 'A', f: 'ma', from: 'x' }, { c: '', f: 'ma', from: '2027-01' }, { c: 'A', f: 'ma', from: '2027-01' }] }), [{ c: 'A', f: 'ma', from: '2027-01' }], 'a broken entry is left out');
// which policies stay: paid until about then; one that stopped long before had left; one that would have begun later never will
const u = (last, due, wait) => P.unpaid('2027-01-01', last, due, wait || 62); eq([u('2026-12-20'), u('2026-11-05'), u('2026-09-01'), u(null, '2027-01-01'), u(null, '2028-01-01'), u(null, '2026-06-01'), u('2027-02-10'), u('2027-05-01')], [true, true, false, true, true, false, true, false]);
eq(P.unpaid(null, '2026-12-20', null, 62), false); eq(u('2026-10-15', null, 130), true, 'a policy that pays by the quarter was still on time');

// ---- who is asked about ----
const pol = (i, o) => ({ policy: 'P' + i, client: 'C' + i, carrier: 'Aetna', family: PDP, status: 'No', lastResidual: '2026-12-10', ...o }), asks = (l, cfg, d) => P.ask(l, cfg || {}, d || '2027-04-01').map(x => [x.carrier, x.f, x.n, x.last, x.from, x.clients]);
const four = [0, 1, 2, 3].map(i => pol(i)); eq(asks(four), [['Aetna', 'pdp', 4, '2026-12-10', '2027-01', 4]]); eq(asks(four.slice(0, 2)), [], 'two are two clients'); eq(asks([...four, pol(9, { status: 'Yes', lastResidual: '2027-03-10' })]), [], 'one that is paid: the line pays');
eq(asks(four, null, '2027-01-20'), [], 'a late payment is not the end'); eq(asks(four.map((p, i) => ({ ...p, lastResidual: `2026-0${i + 2}-10` }))), [], 'they left one by one'); eq(asks(four, { no_pay: [{ c: 'aetna', f: 'pdp', no: true }] }), [], 'answered is answered'); eq(asks(four.map(p => ({ ...p, family: 'Annuity' }))), [], 'an annuity pays once');

// ---- a whole book ----
const recs = S.movedTo(DAY).filter(r => !r.pending), cfg = no => ({ ...S.sampleConfig(), today: DAY, ...(no ? { no_pay: [{ c: 'Wellcare', f: 'pdp', from: '2027-01' }] } : {}) }), all = s => s.clients.list.flatMap(c => c.detail), sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
const A = buildSummary(recs, cfg(), { today: DAY }), mine = new Set(all(A).filter(d => d.carrier === 'Wellcare' && d.family === PDP).map(d => d.policy));
const cut = recs.map(r => { const gone = r.date >= '2027-01-01' ? r.items.filter(i => i.section === 'commission' && mine.has(i.policy)) : [], v = sum(gone, i => i.payable); return gone.length ? { ...r, items: r.items.filter(i => !gone.includes(i)), residual_total: r.residual_total - v, pay_period_net: r.pay_period_net - v } : r; });
const B = buildSummary(cut, cfg(), { today: DAY }), C = buildSummary(cut, cfg(true), { today: DAY }), on = C.no_pay.on[0], act = s => sum(s.clients.list, c => c.active), lost = s => sum(s.clients.list, c => c.lapsed);
ok(A.no_pay.ask.length === 0 && mine.size > 20, 'a line that pays is not asked about'); eq(B.no_pay.ask.map(x => [x.carrier, x.f, x.from]), [['Wellcare', 'pdp', '2027-01']]); ok(act(B) < act(A) - 20, 'unsaid, they look lost');
eq([act(C), lost(C), C.clients.list.length, C.touch.clients.length], [act(A), lost(A), A.clients.list.length, A.touch.clients.length], 'said: everybody is still a client');
eq([C.followups.counts.open, C.followups.counts.by_kind], [A.followups.counts.open, A.followups.counts.by_kind], 'the same calls to make'); eq(C.no_pay.ask, []); eq(on.n, all(C).filter(d => d.unpaid).length); ok(on.n > 20 && on.clients <= on.n);
ok(all(C).filter(d => d.unpaid).every(d => d.carrier === 'Wellcare' && d.family === PDP && d.status === 'No Residual')); eq(C.retention.totals.persistency, A.retention.totals.persistency, 'persistency holds'); eq(C.retention.totals.true_lapses, A.retention.totals.true_lapses); eq(C.retention.totals.unpaid, on.n);
const ck = s => { const k = Object.values(s).find(x => x && x.by_kind && x.total && x.carriers); return [k.total.count, k.total.gap]; }; eq(ck(C), ck(A), 'nothing to check at the carrier'); ok(ck(B)[0] > ck(A)[0], 'unsaid there is');
eq([C.years, C.monthly, C.runrate.annual], [B.years, B.monthly, B.runrate.annual], 'the money is what the statements say, asked or answered');
const pc = s => s.paycal.carriers.find(c => c.carrier === 'Wellcare'); eq([pc(C).status, pc(C).next_month, pc(C).ended], ['stopped', 0, true]); ok(!C.paycal.carriers.some(c => c.carrier === 'Wellcare' && c.status === 'late'));
// in January already, two statements in: not late, not missing
{ const d = '2027-02-02', j = cut.filter(r => r.date <= d), s = buildSummary(j, { ...cfg(true), today: d }, { today: d }); eq(pc(s).status, 'stopped'); const m = s.changes.months.find(x => x.key === '2027-01').residual.stopped.filter(x => mine.has(x.policy) && x.status !== 'charged_back'); ok(m.length && m.every(x => x.status === 'no_pay'), 'the month says why'); ok(!s.changes.months.some(x => x.residual.late_carriers.some(y => y.carrier === 'Wellcare'))); }
const sc = C.scorecard.carriers.find(c => c.carrier === 'Wellcare'); eq([sc.grade, sc.verdict, sc.reason.key], [null, 'watch', 'pays']); ok(/Ended commissions: \d+ policies pay you nothing/.test(sc.notes[0].text)); ok(!((C.scorecard.home || {}).carriers || []).some(c => c.carrier === 'Wellcare'), 'not on Home: you said it');
const fam = s => s.plan.fams.find(f => f.k === 'pdp'); eq(fam(C).pipeline, [], 'none of them starts to renew'); ok(Math.abs(fam(C).keep - fam(A).keep) < .08, `clients of that line still stay: ${fam(C).keep}, ${fam(A).keep}`); ok(fam(B).keep < fam(A).keep - .2);
ok(Math.abs(C.projections.observed.retention_dollar - A.projections.observed.retention_dollar) < .05, 'one line that ended says nothing of the others');
{ const s = buildSummary(cut, { ...cfg(), no_pay: [{ c: 'Wellcare', f: 'pdp', no: true }] }, { today: DAY }); eq([s.no_pay.ask, s.no_pay.on, act(s)], [[], [], act(B)], 'owed: it is chased like any other'); }

// ---- Ask ----
const q = (t, s) => Ask.ask(t, s || C, { today: DAY }); let r = q('which carriers pay nothing'); eq([r.kind, r.value, r.head], ['nopay', 1, 'Wellcare ' + PDP]); eq(q('how many policies pay me nothing').value, on.n); eq(q('which clients pay me nothing').value, on.clients); eq(q('how many wellcare policies pay no commission').value, on.n); eq(q('which carriers pay nothing', A).value, 0); ok(/^Maybe Wellcare/.test(q('which carriers pay nothing', B).head));
eq(q('how many active policies').value, q('how many active policies', A).value); ok(/ended commissions \(\d+ of these pay you nothing\)/.test(q('how many active policies').note)); ok(!/ended commissions/.test(q('how many active policies', A).note));

// ---- applications that pay nothing ----
const act1 = (st, o) => Apps.applyAction(st, o, '2027-02-20').state, base = { nm: 'Sample Person', car: 'Wellcare', f: 'pdp', w: '2026-11-10' }, book = (st, ends) => Apps.buildApps(st, [], { today: '2027-04-20', asOf: '2027-04-14', ended: ends });
let st = act1({}, { action: 'add', ...base, x: 0 }); eq(st.a.a1.z, 1); ok(st.a.a1.x == null); let ap = book(st); eq([ap.items[0].status, ap.items[0].x, ap.totals.none, ap.totals.late, ap.totals.gap, ap.totals.expected, ap.home], ['none', 0, 1, 0, 0, 0, null]); eq([ap.months[0].totals.none, ap.months[0].totals.unknown], [1, 0]);
st = act1(st, { action: 'none', id: 'a1', v: false }); eq(book(st).items[0].status, 'late'); eq(book(st, P.endsFor({ no_pay: [{ c: 'Wellcare', f: 'pdp', from: '2027-01' }] })).items[0].status, 'none', 'the line that ended says it'); eq(book(st, P.endsFor({ no_pay: [{ c: 'Wellcare', f: 'pdp', from: '2027-03' }] })).items[0].status, 'late', 'it took effect before');
st = act1(st, { action: 'edit', id: 'a1', ...base, x: 55 }); eq([st.a.a1.x, st.a.a1.z], [55, undefined]); eq(book(st, P.endsFor({ no_pay: [{ c: 'Wellcare', f: 'pdp', from: '2027-01' }] })).items[0].status, 'late', 'an amount you typed is expected'); st = act1(st, { action: 'none', id: 'a1', v: true }); eq([st.a.a1.x, st.a.a1.z], [undefined, 1]);
eq(Apps.buildApps(st, [{ client: 'PERSON, SAMPLE', policy: 'Z1', carrier: 'Wellcare', family: PDP, firstAdvance: '2027-01-20', advances: 50 }], { today: '2027-04-20', asOf: '2027-04-14' }).items[0].status, 'paid', 'it paid after all'); assert.throws(() => act1({}, { action: 'add', ...base, x: -1 }), /amount up to/); n++;

// ---- the pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`nopay: ${n} checks passed (no browser here for the pages)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [], HISTAK = fs.existsSync(path.join(__dirname, '..', 'app.js'));
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.setDefaultTimeout(20000);
    p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); const g = cfg(); let sent = null;
    const late = Apps.applyAction({}, { action: 'add', nm: 'Zed Nobody', car: 'Humana', f: 'ma', w: '2026-11-10', x: 300 }, DAY).state, put = (HISTAK ? g : (g.profile = { ...(g.profile || {}) })); put.apps = late; const now = () => buildSummary(cut, g, { today: DAY });
    await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    await p.route('**/api/no-pay', x => { sent = JSON.parse(x.request().postData()); let body; try { body = { status: 'ok', ...P.change(g, sent) }; } catch (er) { body = { status: 'error', message: er.message }; } x.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
    await p.route('**/api/apps', x => { const y = Apps.applyAction(put.apps, JSON.parse(x.request().postData()), DAY); put.apps = y.state; x.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', ...y }) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); const txt = s => p.locator(s).first().innerText().then(t => t.replace(/\s+/g, ' ')), vis = s => p.locator(s).first().isVisible(), onN = k => p.waitForFunction(v => DATA.no_pay.on.length === v, k);
    ok(await p.evaluate(() => /Wellcare Part D: all \d+ stopped/.test(zpHome(DATA.no_pay).t)), w + 'Home asks');
    await p.evaluate(() => gotoView('check')); ok(/Did this carrier stop paying\?.*Wellcare Part D.*last paid by Dec/.test(await txt('#zpAsk')), w + await txt('#zpAsk'));
    const shot = async (v, at) => { if (!process.env.SHOT) return; if (at) await p.locator(at).evaluate(x => x.scrollIntoView({ block: 'center' })); await p.screenshot({ path: `${process.env.SHOT}-${v}-${width}.png` }); }; await shot('ask'); await p.click('#zpAsk [data-zp="end"]'); await onN(1); eq(sent, { carrier: 'Wellcare', f: 'pdp', do: 'end', from: '2027-01' }); eq(await vis('#zpAsk'), false); ok(/Nothing from Jan 2027 on\. \d+ policies of yours are on it/.test(await txt('#zpCard')), w + await txt('#zpCard')); eq(await p.evaluate(() => zpHome(DATA.no_pay)), null);
    // the client's page says so, and the policy is not called lapsed
    const who = now().clients.list.find(c => c.detail.some(d => d.unpaid)).client; await p.evaluate(c => openClient(c), who); ok(/Pays nothing/.test(await txt('#cliDetailTable')), w + 'the client page');
    await p.evaluate(() => gotoView('check')); await shot('on', '#zpCard'); await p.evaluate(c => openClient(c), who); await shot('client', '#cliDetailTable');
    // it pays again, and a line added by hand
    await p.evaluate(() => gotoView('check')); await p.click('#zpCard [data-zp="off"]'); await onN(0); eq(await vis('#zpAsk'), true); await p.click('#zpAsk [data-zp="no"]'); await p.waitForFunction(() => !DATA.no_pay.ask.length); eq(await vis('#zpAsk'), false); eq(now().no_pay.on, []);
    await p.click('#zpCard [data-zp="form"]'); await p.selectOption('#zpCar', 'Humana'); await p.selectOption('#zpLine', 'dv'); await p.fill('#zpFrom', '2027-06'); eq(await p.evaluate(() => document.activeElement.id !== '' ), true);
    eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, w + 'no sideways scroll'); const hs = await p.locator('#zpForm select,#zpForm input,#zpForm button').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().height))); ok(!phone || hs.every(h => h >= 44), w + 'big enough to tap: ' + hs);
    await shot('form', '#zpCard'); await p.click('#zpForm button[type="submit"]'); await onN(1); eq(sent, { carrier: 'Humana', f: 'dv', do: 'end', from: '2027-06' }); ok(/No policy of yours has stopped on it yet/.test(await txt('#zpCard')));
    // an application that pays nothing
    await p.evaluate(() => { gotoView('apps'); apPick('chase'); }); ok(/Zed Nobody/.test(await txt('#apList'))); await p.click('#apList [data-act="none"]'); await p.waitForFunction(() => DATA.apps.totals.none === 1); await p.evaluate(() => apPick('all')); ok(/Pays none/.test(await txt('#apList')) && /Your client all the same/.test(await txt('#apList')), w + await txt('#apList'));
    await shot('apps'); await p.click('#apList [data-act="edit"]'); eq(await p.inputValue('#apX'), '0'); ok(/pays no commission/.test(await txt('#apXNote'))); await p.click('#apFormCard [data-act="cancel"]'); await p.click('#apList [data-act="unnone"]'); await p.waitForFunction(() => DATA.apps.totals.none === 0 && DATA.apps.totals.late === 1);
    await ctx.close();
  }
  const bad = await H.request('POST', '/api/no-pay', { carrier: '', do: 'end' }); ok(bad.status >= 400 && /Which carrier/.test(bad.body), 'refused in plain words');
  eq(errs, []); await br.close(); console.log(`nopay: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
