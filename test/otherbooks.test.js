'use strict';
// Books unlike the sample: an agent who sells only annuities (nothing pays a renewal, so there is no persistency to speak of, no
// renewals ahead and no AHIP to take), and one who stopped adding statements months ago (every page would say nothing is missing).
// The same in Roost and HiStak. Run: node test/otherbooks.test.js
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), Ask = require('../askbook.js'), DAY = '2027-01-02', r2 = v => Math.round(v * 100) / 100;
// the sample book's statements with only these lines on them, totals counted again
const only = f => S.movedTo(DAY).filter(r => !r.pending).map(r => { const items = r.items.filter(f), s = k => r2(items.filter(x => x.section === k).reduce((a, x) => a + x.payable, 0)); return { ...r, items, advances_total: s('advances'), residual_total: s('commission'), chargebacks_total: s('chargebacks'), pay_period_net: r2(items.reduce((a, x) => a + x.payable, 0)) }; }).filter(r => r.items.length);
const book = recs => buildSummary(recs, { today: DAY }, { today: DAY }), all = book(S.movedTo(DAY).filter(r => !r.pending));
const ann = book(only(x => x.carrier === 'Athene')), old = book(S.movedTo(DAY).filter(r => !r.pending && r.date < '2026-08-01')), ask = (q, D) => Ask.ask(q, D, { today: DAY });
// ---- only annuities ----
{
  const T = ann.retention.totals; ok(T.policies > 20 && T.active === 0 && T.lapsed > 0 && T.once === T.lapsed, JSON.stringify(T));
  eq([T.persistency, T.persistency_raw, ann.forecast.persistency.m13, ann.forecast.persistency.overall], [null, null, null, null], 'the ones kept pay nothing either: no figure, not 0%');
  ok(ann.forecast.persistency.curve.every(x => x.persistency == null)); eq(ann.value.base_retention, null); eq([ann.projections.defaults.renewal_ratio, ann.projections.observed.renewal_ratio], [0, 0], 'no renewals ahead');
  eq([ann.ready.ahip.status, ann.ready.totals.to_do, ann.ready.totals.ready], ['none', 0, true], 'no AHIP for somebody without Medicare plans'); ok(!ann.ready.home || !JSON.stringify(ann.ready.home).includes('AHIP')); eq(ask('is my ahip done', ann).head, 'Not needed');
}
{ // somebody new, and one who sells Medicare plans or took AHIP before, still has it to do
  const R = require('../ready.js'), b = (pols, st) => R.buildReady(st || null, pols, { today: DAY }).ahip.status, ma = { family: 'Medicare Advantage', carrier: 'Humana', status: 'Yes', firstAdvance: '2026-11-01' }, an = { family: 'Annuity', carrier: 'Athene', status: 'No Residual', firstAdvance: '2026-11-01' };
  eq([b([]), b([an]), b([an, ma]), b([an], R.applyAction(null, { action: 'done', kind: 'ahip', year: 2026, date: '2025-07-01' }, '2025-07-02').state)], ['late', 'none', 'late', 'late']);
}
// ---- in the whole book, an annuity charged back is a loss but no measure of who keeps paying ----
{
  const pols = all.clients.list.flatMap(c => c.detail).filter(d => !d.before), T = all.retention.totals; ok(T.once >= 1, 'the sample has one'); const paying = T.active + (T.unpaid || 0);
  eq(T.persistency, r2(paying / (paying + T.lapsed - T.once))); const F = all.retention.by_family.find(x => x.key === 'Annuity'); eq(F.persistency, null); eq(F.once, F.lapsed); eq(all.retention.by_family.reduce((a, x) => a + x.lapsed, 0), T.lapsed, 'every loss is still counted'); ok(pols.length);
  for (const k of ['Medicare Advantage', 'Med Supp']) { const x = all.retention.by_family.find(y => y.key === k); eq(x.persistency, r2((x.active + x.unpaid) / (x.active + x.unpaid + x.lapsed)), k); }
}
// ---- statements that stopped ----
{
  const B = Ask.behind(old, DAY); eq([B.since, B.days, B.n], ['2026-07-29', 157, 22], 'weekly since July 29: 22 should be out'); ok(B.next > DAY && (Date.parse(B.next) - Date.parse(B.since)) % (7 * 864e5) === 0);
  eq(Ask.behind(all, DAY), null, 'up to date'); eq(Ask.behind(old, '2026-08-12'), null, 'two weeks is nothing yet'); eq(Ask.behind(old, '2026-08-19').n, 2); eq(Ask.behind({ paycal: { as_of: '2026-11-25', cadence: null } }, DAY), null); eq(Ask.behind({ paycal: { as_of: '2026-11-01' } }, DAY), { since: '2026-11-01', days: 62, n: 0, next: null }); eq(Ask.behind({}, DAY), null);
  for (const q of ['am I missing any statements?', 'is my data up to date?', 'do I need to upload more statements']) { eq([ask(q, old).kind, ask(q, old).head], ['gaps', 'About 22 statements'], q); eq(ask(q, all).head, 'None missing', q); }
  eq(ask('when is my next statement', old).value, B.next);
}
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`otherbooks: ${n} checks passed (no browser)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = []; let body = '';
  for (const w of [1280, 390]) {
    const ctx = await br.newContext({ viewport: { width: w, height: 850 }, isMobile: w < 600, hasTouch: w < 600, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body }));
    const open = async D => { body = JSON.stringify(D); await p.goto(H.HOME); await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); }, say = (v, s) => p.evaluate(([v, s]) => { gotoView(v); return document.querySelector(s).innerText.replace(/\s+/g, ' '); }, [v, s]);
    await open(ann); ok(/— annuities pay once/.test(await say('retention', '#retKpis')), 'Retention'); ok(!/\b0%/.test(await say('forecast', '#view-forecast .kpis')), 'Forecast'); const rd = await say('ready', '#rdKpis'); ok(/Ready nothing to certify/i.test(rd) && /Not needed/.test(rd) && !/were due/.test(rd), rd);
    ok(/What you sold pays once/.test(await say('policies', '#view-policies')), 'Policies'); ok(await p.evaluate(() => { const c = document.querySelector('#bgCard'); return !c || c.hidden; }), 'no graph of nothing'); eq(await p.evaluate(() => { gotoView('projections'); return document.querySelector('#projRenew').value; }), '0');
    eq(await p.evaluate(() => !!document.querySelector('[data-sb]')), false, 'nothing behind');
    await open(old); ok(/Nothing since Jul 29, 2026, your newest statement\. About 22 more should be out by now/.test(await say('overview', '#digest')), 'Home says so first'); const rv = await say('review', '#view-review'); ok(/About 22 more/.test(rv) && /157 days old/.test(rv) && /No gaps before that/.test(rv), rv.slice(0, 400)); ok(/POSSIBLE MISSING 22 SINCE JUL 29, 2026/.test((await say('review', '#reviewKpis')).toUpperCase())); ok(/^As of your newest statement, Jul 29, 2026\. 22 statements should be out/.test(await say('paycal', '#pcNote')));
    await p.evaluate(() => { gotoView('review'); window.__up = 0; openUpload = () => { window.__up++; }; }); await p.click('#reviewGaps [data-sb]'); eq(await p.evaluate(() => window.__up), 1, 'and takes them'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`otherbooks: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
