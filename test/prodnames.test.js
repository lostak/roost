'use strict';
// Products as people write them: never in a statement's capitals, never the carrier's name twice, on any page, on a phone and
// on a computer; and the names beside a graph are never cut. The same file in Roost and HiStak. Run: node test/prodnames.test.js
const assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..'), M = f => require(path.join(ROOT, f)), S = M('samplebook.js'), { buildSummary } = M('aggregate.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('prodnames: no browser here'); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), errs = [];
  const D = JSON.stringify(buildSummary(S.movedTo('2027-01-01'), S.sampleConfig()));
  const one = async width => {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z'));
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: D })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    if (width === 1280) eq(await p.evaluate(() => [['MUTUAL OF OMAHA MED SUPP PLAN N', 'Mutual of Omaha'], ['MUTUAL OF OMAHA', 'Mutual'], ['HUMANA', 'Humana'], ['HUMANA PPO', 'Humana'], ['AETNA  HMO-POS D-SNP', 'Aetna'], ['MedAdvantage PPO', 'Humana'], ['AARP MEDICARE ADVANTAGE HMO', 'UnitedHealthcare'], ['FINAL EXPENSE WL', ''], ['', 'Aetna'], [null, null], ['<65 MEDICAL', 'Aetna'], ['MED ADV HUMANA GOLD PLUS H1036 (HMO)', 'Humana'], ['MED ADV HUMANACHOICE H5216', 'Humana'], ['MED ADV AARP MEDICARE ADVANTAGE CHOICE (PPO)', 'UnitedHealthcare'], ['MED SUPP PLAN G', 'Aetna'], ['MED ADV', 'Humana'], ['PRODUCT NOT SAID', 'Aetna']].map(x => prodWords(...x))),
      ['Med Supp Plan N', 'Mutual Of Omaha', 'Humana', 'Humana PPO', 'HMO-POS D-SNP', 'MedAdvantage PPO', 'AARP Medicare Advantage HMO', 'Final Expense WL', '', '', '<65 Medical', 'Gold Plus H1036 (HMO)', 'Humanachoice H5216', 'AARP Medicare Advantage Choice (PPO)', 'Med Supp Plan G', 'Med Adv', 'Plan not named'], 'how a name is written');
    const r = await p.evaluate(async () => {
      const P = [...new Set(DATA.policies.map(x => x.product).concat(DATA.clients.list.flatMap(c => c.detail.map(d => d.product))))].filter(x => x && /[A-Z]{5}/.test(x)), raw = new Set(), cut = new Set(), seen = { names: 0, two: 0 };
      for (const v of [...document.querySelectorAll('section.view')].map(x => x.id.slice(5)).filter(x => x !== 'client').concat('client')) {
        if (v === 'client') openClient('DEMO, DAVID'); else gotoView(v); await new Promise(z => setTimeout(z, 130)); const V = document.querySelector('.view.active'), t = document.createTreeWalker(V, 4); let e;
        while (e = t.nextNode()) for (const q of P) if (e.nodeValue.includes(q)) raw.add(`${v}: ${e.nodeValue.trim().slice(0, 50)}`);
        for (const k in charts) { const c = charts[k]; if (!c || !c.canvas || !V.contains(c.canvas) || !c.canvas.offsetParent || c.options.indexAxis !== 'y') continue; const s = c.scales.y, f = s.options.ticks.font || {}; if (!s.ticks.length) continue; c.ctx.save(); c.ctx.font = `${f.weight || 'normal'} ${f.size || Chart.defaults.font.size}px ${f.family || Chart.defaults.font.family}`;
          for (const q of s.ticks) { const L = [].concat(q.label == null ? '' : q.label); seen.names++; if (L.length > 1) seen.two++; const m = Math.max(...L.map(x => c.ctx.measureText(x).width)); if (m + (s.options.ticks.padding || 0) > s.width) cut.add(`${v}/${k}: ${q.label}`); } c.ctx.restore(); }
      }
      return { P: P.length, raw: [...raw], cut: [...cut], seen }; });
    ok(r.P > 3 && r.seen.names > 8, w + 'something to look at: ' + JSON.stringify(r.seen)); eq(r.raw, [], w + 'no product in capitals'); eq(r.cut, [], w + 'no name beside a graph is cut'); if (phone) ok(r.seen.two > 0, w + 'long names take two lines'); await ctx.close(); };
  await Promise.all([1280, 390, 360].map(one)); eq(errs, [], 'no errors'); await b.close(); console.log(`prodnames: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
