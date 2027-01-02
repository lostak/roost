'use strict';
// Premium placed: what clients pay a year for what was sold (aggregate.js placed), the card on New business and what Ask says
// must be one figure. By hand first, then the sample book on the real page. Same file in Roost and HiStak. Run: node test/placed.test.js
process.env.TZ = 'UTC';
const assert = require('assert'), path = require('path');
const { buildSummary } = require('../aggregate.js'), Ask = require('../askbook.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, ok = (v, m) => { assert.ok(v, m); n++; };
const MA = ['HUMANA MEDADVANTAGE PPO', 'Humana'], MS = ['AETNA MEDICARE SUPP PLAN G', 'Aetna'], HOSP = ['AFLAC HOSPITAL INDEMNITY', 'Aflac'], ANN = ['ATHENE PERF ELITE 10', 'Athene'], PDP = ['WELLCARE PDP VALUE', 'Wellcare'];
const it = (section, policy, client, [product, carrier], payable, premium, agents) => ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable, agents: agents || [] });
const mk = (date, items) => { const s = k => items.filter(i => i.section === k).reduce((a, i) => a + i.payable, 0); return { file: date + '.pdf', holder: 'Pat Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null, pay_period_net: s('advances') + s('commission'), advances_total: s('advances'), residual_total: s('commission'), chargebacks_total: 0, pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items }; };
{
  const S = buildSummary([
    mk('2025-06-04', [it('advances', 'S0', 'OLD, OLA', MS, 100, 90), it('commission', 'H0', 'EARLY, ED', HOSP, 5, 35)]),
    mk('2026-02-04', [it('advances', 'S1', 'ONE, ANN', MS, 150, 100), it('advances', 'S2', 'TWO, BEA', MS, 80, 100, [{ name: 'PEER PAULA', level: 50 }]), it('advances', 'D1', 'DOWN, DEE', MS, 20, 100, [{ name: 'DOWN DANA', level: 100 }]), it('advances', 'M1', 'MA, MAY', MA, 300, 0), it('advances', 'P1', 'PD, PAM', PDP, 50, 30)]),
    mk('2026-03-04', [it('advances', 'A1', 'ANNU, IDA', ANN, 4000, 80000), it('commission', 'A0', 'TRAIL, TED', ANN, 50, 60000), it('commission', 'H1', 'HOSP, HAL', HOSP, 12, 40), it('advances', 'S3', 'NONE, NIA', MS, 90, 0), it('commission', 'S1', 'ONE, ANN', MS, 20, 110)]),
  ], { today: '2026-03-10', profile: {} });
  eq(S.placed.rows, [
    { date: '2025-06-04', line: 'Med Supp', carrier: 'Aetna', premium: 1080, policies: 1 },                 // 90 x 12
    { date: '2026-02-04', line: 'Med Supp', carrier: 'Aetna', premium: 1800, policies: 2 },                 // 1,200 and half of 1,200
    { date: '2026-03-04', line: 'Annuity', carrier: 'Athene', premium: 80000, policies: 1 },                // the whole deposit; the old contract's trail is no sale
    { date: '2026-03-04', line: 'Hospital / Supplemental', carrier: 'Aflac', premium: 480, policies: 1 },   // paid as earned, 40 x 12; the one on the books before is not new
  ], 'by hand: what your downline wrote, Medicare Advantage and Part D are not in it');
  eq(S.placed.unknown, { 2026: 1 }, 'the one with no premium on the statement');
  const q = s => Ask.ask(s, S, { today: '2026-03-10' }) || {};
  for (const [s, v] of [['how much premium did i write this year', 82280], ['how much annuity premium did i write this year', 80000], ['how much premium did i write in february', 1800], ['how much med supp premium did i write in 2025', 1080], ['how much premium did i place with aflac this year', 480], ['annuity deposits this year', 80000], ['how much premium did i write last month', 1800]]) { const a = q(s); eq([a.kind, a.value, a.view], ['placed', v, 'newbusiness'], s); }
  eq([q('which carrier did i write the most premium with').value, q('what line did i write the most premium in').value, q('how much medicare advantage premium did i write').value], ['Athene', 'Annuity', null]);
  for (const s of ['whose premium went up', 'how much is the part b premium', 'how much did i write this year']) ok(q(s).kind !== 'placed', s);
}

let chromium = null; try { ({ chromium } = require('playwright')); } catch (e) { /* no browser here */ }
(async () => {
  if (!chromium) { console.log(`placed: ${n} checks passed (no browser: the page was not tried)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const b = await chromium.launch();
  await Promise.all([[1280, 860], [820, 1180], [390, 844], [320, 640]].map(async ([w, h]) => {
    const ph = w < 600, c = await b.newContext({ viewport: { width: w, height: h }, isMobile: ph, hasTouch: ph, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await c.addCookies(A.cookieFor()); const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u = u + (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); });
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('newbusiness')); await p.waitForSelector('#view-newbusiness.active #ppBox .pp-row');
    const r = await p.evaluate(() => { const box = document.querySelector('#ppBox'), to = DATA.series.map(x => x.date).sort().pop(), y = to.slice(0, 4), R = DATA.placed.rows, back = k => new Date(Date.parse(to) - k * 864e5).toISOString().slice(0, 10), add = (l, a, z) => l.filter(x => x.date >= a && x.date <= z).reduce((s, x) => s + x.premium, 0), lines = [...new Set(R.map(x => x.line))];
      return { rows: [...box.querySelectorAll('.pp-row')].map(e => ({ l: e.querySelector('.pp-l b').textContent, now: e.querySelector('.pp-v b').textContent, was: e.querySelector('.pp-v span').textContent, f: [...e.querySelectorAll('.f')].map(x => +x.getAttribute('width')) })), want: lines.map(k => { const L = R.filter(x => x.line === k); return { l: ppLine(k), now: add(L, back(363), to), was: add(L, back(727), back(364)) }; }).filter(x => x.now || x.was).sort((x, z) => z.now - x.now).map(x => ({ ...x, now: fmt0(x.now), was: fmt0(x.was), f: [x.now, x.was].map(v => Math.round(1000 * v / Math.max(x.now, x.was)) / 10) })),
        year: [...box.querySelector('#ppYears tbody tr').querySelectorAll('td')].slice(1).map(e => Number(e.textContent.replace(/[^\d]/g, ''))).reduce((s, v) => s + v, 0), ask: askNow('how much premium did i write in ' + y).value, wide: document.documentElement.scrollWidth - innerWidth, out: [...box.querySelectorAll('b,span,td')].filter(e => { const r = e.getBoundingClientRect(), k = box.getBoundingClientRect(); return r.width && (r.right > k.right + 1 || r.left < k.left - 1); }).length, t: box.innerText }; });
    eq(r.rows.map(x => [x.l, x.now, x.f]), r.want.map(x => [x.l, x.now, x.f]), `${w}: each line, and its bars in proportion`); r.rows.forEach((x, i) => ok(x.was.startsWith(r.want[i].was + ' before'), x.was)); ok(Math.abs(r.year - r.ask) <= r.rows.length, `the year's row is what Ask says: ${r.year}, ${r.ask}`);
    ok(r.wide <= 0 && !r.out && !/undefined|NaN|Infinity/.test(r.t), `${w}: nothing past the edge: ${r.wide} ${r.out}`);
    eq(await p.evaluate(() => { DATA.placed = { rows: [], unknown: {} }; renderPlaced(); return document.querySelector('#ppCard').getBoundingClientRect().height; }), 0, 'no premium on file: no card'); eq(errs, [], 'no error on the page'); await c.close();
  }));
  await b.close(); console.log(`placed: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
