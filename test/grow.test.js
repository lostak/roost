'use strict';
// Grow in dollars (the GROW IN DOLLARS block): what is worth doing next, biggest first, the same in Roost and HiStak.
// First a made-up book with every figure worked out by hand; then the real app on the sample numbers: each line against the
// page it comes from, the count on a new call list against the count that was promised, on a computer and a phone.
// The same file in Roost and HiStak. Run: node test/grow.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).map(t => (t.match(/\/\/ =+ GROW IN DOLLARS =+[\s\S]*?\/\/ =+ GROW IN DOLLARS end =+/) || [])[0]).find(Boolean);
ok(src, 'the block is on the page');
const { gpPlays } = new Function(src.slice(0, src.indexOf('const gpMatch=')) + ';return { gpPlays };')();
const fits = { dv: 40, hosp: 0, life: 30, pdp: 1 }, match = r => fits[r.not[0]];
const fam = (key, policies, active, advances) => ({ key, policies, active, advances }), type = (type, residual_annual) => ({ type, residual_annual });
const book = {
  carrier_check: { total: { expected: 300, paid: 50, gap: 250, count: 3 } },
  rates: { under: [{ kind: 'new', gap: 100 }, { kind: 'new', gap: 20.4 }, { kind: 'renewal', gap: 999 }] },
  apps: { totals: { late: 1, late_amt: 485, short: 1, short_amt: 100 } },
  lapses: { lapses: [{ status: 'open', residual_year: 300, recent: true }, { status: 'call', residual_year: 100, recent: true }, { status: 'saved', residual_year: 900, recent: true }, { status: 'open', residual_year: 700, recent: false }], totals: { saved: 3, gone: 1 } },
  newclients: { totals: { call: 10, risk: 5000, expected: 200 } }, cbwatch: { totals: { rate: 4 } },
  reviews: { totals: { open: 20, residual_open: 6000 } }, value: { base_retention: 0.9, book_value: { by_type: [type('Dental / Vision', 200), type('Life / Final Expense', 0), type('Part D (PDP)', 800)] } },
  referrals: { typical: { 'Dental / Vision': 60, 'Life / Final Expense': 500, 'Medicare plan': 300 } }, products: { by_family: [fam('Dental / Vision', 5, 4, 300), fam('Life / Final Expense', 1, 0, 500), fam('Part D (PDP)', 10, 8, 500)] },
  prospects: { totals: { open: 4, won: 3, lost: 1 } }, t65: { totals: { window: 3, soon: 2, later: 9 } },
};
const P = (b, yes) => Object.fromEntries(gpPlays(b, yes, match).map(p => [p.id, p])), at = P(book, 10), worth = o => Object.fromEntries(Object.entries(o).map(([k, p]) => [k, p.worth == null ? null : Math.round(p.worth * 100) / 100]));
eq(worth(at), { life: 1500, reviews: 600, apps: 485, check: 250, dv: 240, newclients: 200, t65: 150, rates: 120.4, prospects: 120, lapses: 40, pdp: 5 },
  'each one: life 30/10 x 500; reviews 6000 x 10%; late 485; check 250; dental 40/10 x 60; new clients 5000 x 4%; turning 65 5/10 x 300; rates 100 + 20.40; prospects 4/10 x 300; lost 400/10; Part D 1/10 x 50');
eq(gpPlays(book, 10, match).map(p => p.id), ['life', 'reviews', 'apps', 'check', 'dv', 'newclients', 't65', 'rates', 'prospects', 'lapses', 'pdp'], 'the biggest first');
eq([at.dv.after, at.life.after, at.pdp.after], [4 * 50, 0, 0.1 * 100], 'a year after that: what one in force pays a year, if any does');
eq([at.dv.why, at.life.why], ['A new one usually pays you $60, then $50 a year. Counted at 1 in 10.', 'The one you sold paid $500. Counted at 1 in 10.'], 'one sale is said to be one sale');
eq([at.check.title, at.apps.title, at.rates.title, at.pdp.title], ['3 payments a carrier missed or cut short', '1 application not paid yet', '2 new policies paid under the usual rate', '1 client with a Supplement and no Part D'], 'one is one');
// the yeses change only what is counted by them
const five = worth(P(book, 5)); for (const k of ['life', 'dv', 't65', 'prospects', 'lapses', 'pdp']) eq(five[k], Math.round(worth(at)[k] * 2 * 100) / 100, k + ' at 1 in 5 is twice 1 in 10'); for (const k of ['reviews', 'apps', 'check', 'rates', 'newclients']) eq(five[k], worth(at)[k], k + ' does not depend on it');
// with five or more settled, your own share counts, whatever the choice
const own = { ...book, prospects: { totals: { open: 4, won: 4, lost: 4 } }, lapses: { ...book.lapses, totals: { saved: 2, gone: 6 } } };
eq([worth(P(own, 10)).prospects, worth(P(own, 5)).prospects, worth(P(own, 10)).lapses], [600, 600, 100], 'your own record: 4 x 50% x 300, and 400 x 25%');
ok(P(own, 10).prospects.why.includes('You win 50% of yours') && P(own, 10).lapses.why.includes('You win back 25%'), 'and says so');
// never sold: no made-up figure, last on the list and not in any sum
const never = P({ ...book, referrals: { typical: {} }, products: { by_family: [] } }, 10); eq([never.life.worth, never.dv.worth, never.prospects, never.t65], [null, null, undefined, undefined], 'no pay of your own, no dollars'); ok(/no pay of your own/.test(never.life.why), 'said');
eq(gpPlays({ ...book, referrals: { typical: {} }, products: { by_family: [] } }, 10, match).slice(-3).map(p => p.worth), [null, null, null], 'those come last');
eq(gpPlays({}, 10, () => 0), [], 'an empty book: nothing, no error');
eq(Object.keys(P({ ...book, carrier_check: { total: { gap: 0, count: 0 } }, rates: { under: [] }, apps: { totals: {} }, lapses: { lapses: [], totals: {} } }, 10)).filter(k => ['check', 'rates', 'apps', 'lapses'].includes(k)), [], 'nothing owed, no line for it');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`grow: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const browser = await chromium.launch(); try {
    for (const [w, h, sample] of [[1366, 900, 1], [360, 740, 1], [1366, 900, 0]]) {
      const phone = w < 641, at = `${w} px${sample ? '' : ', its own book'}: `, ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' });
      await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(on => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); if (!on) return; const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; }, sample);
      const ready = () => p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.goto(A.HOME); await ready(); await p.evaluate(() => gotoView('grow')); await p.waitForTimeout(150);
      const money = s => Number(s.replace(/[$,]/g, '')), read = () => p.evaluate(() => ({ kpi: [...document.querySelectorAll('#growKpis .val')].map(e => e.textContent), rows: [...document.querySelectorAll('.gp-row')].map(r => { const q = r.getBoundingClientRect(); return { id: r.querySelector('.gp-go').dataset.gp, kind: r.classList[1], t: r.querySelector('.gp-main b').textContent, v: r.querySelector('.gp-amt b').textContent, left: q.left, right: q.right, go: r.querySelector('.gp-go').offsetHeight }; }), on: document.querySelector('#growYes .on').textContent, over: document.documentElement.scrollWidth - innerWidth }));
      const a = await read(); ok(a.over <= 0 && a.rows.every(r => r.left >= 0 && r.right <= w && (!phone || r.go >= 44)), at + 'it fits'); eq(a.on, '1 in 10', at + '1 in 10 to start with');
      const sum = k => a.rows.filter(r => (!k || r.kind === k) && r.v !== '–').reduce((t, r) => t + money(r.v), 0); eq(a.kpi.map(money), [sum(), sum('owed'), sum('keep'), sum('sell')], at + 'the four figures are the sums of the lines under them');
      const vs = a.rows.map(r => r.v === '–' ? -1 : money(r.v)); eq(vs, [...vs].sort((x, y) => y - x), at + 'the biggest first');
      if (sample) {
        ok(a.rows.length >= 10 && ['owed', 'keep', 'sell'].every(k => a.rows.some(r => r.kind === k)), at + 'all three kinds: ' + a.rows.map(r => r.id));
        const home = await p.evaluate(() => gpHome(3).map(c => c.t)); eq(home, a.rows.slice(0, 3).map(r => `${r.v}: ${r.t}`), at + 'Home says the same three');
        // more yeses: remembered, and only the new sales move
        const five = p.locator('[data-gp-yes="5"]'); await (phone ? five.tap() : five.click()); await p.waitForTimeout(60); const b = await read(); eq(b.on, '1 in 5', at + 'chosen'); ok(Math.abs(money(b.kpi[3]) - money(a.kpi[3])) > 100 && b.kpi[1] === a.kpi[1], at + 'new sales count more, what is owed stays');
        await p.reload(); await ready(); await p.evaluate(() => gotoView('grow')); await p.waitForTimeout(100); eq((await read()).kpi, b.kpi, at + 'kept over a refresh');
        // a call list: the same people as promised
        for (const id of ['dv', 'hosp', 'pdp']) { await p.evaluate(() => gotoView('grow')); await p.waitForTimeout(60); const r = (await read()).rows.find(x => x.id === id); ok(r, at + id + ' is on the page');
          const g = p.locator(`[data-gp="${id}"]`); await g.scrollIntoViewIfNeeded(); await (phone ? g.tap() : g.click());
          const got = await p.waitForFunction(() => { const c = document.getElementById('lsCount'), m = c && /\d+/.exec(c.textContent); return m ? { n: +m[0], name: document.getElementById('lsNameIn').value } : (document.querySelector('#view-lists.active') && _lsId) ? { n: lsWork(lsList(_lsId)).rows.length, name: lsList(_lsId).n } : null; }, null, { timeout: 15000 }).then(x => x.jsonValue());
          ok(got.name && got.n === Number(/^\d+/.exec(r.t)[0]), at + `${id}: "${r.t}" makes a list of ${got.n} ("${got.name}")`); await p.keyboard.press('Escape'); await p.waitForTimeout(80); }
        // every other button opens the page that has the names
        for (const [id, view] of [['check', 'check'], ['prospects', 'prospects'], ['reviews', 'reviews'], ['newclients', 'newclients'], ['lapses', 'retention'], ['t65', 't65'], ['apps', 'apps'], ['rates', 'rates']]) { await p.evaluate(() => gotoView('grow')); await p.waitForTimeout(40); await p.evaluate(id => { const b = document.querySelector(`[data-gp="${id}"]`); if (b) b.click(); }, id); await p.waitForTimeout(60); eq(await p.evaluate(() => document.querySelector('.view.active').id), 'view-' + view, at + id + ' opens its page'); }
      }
      eq(errors, [], at + 'no error on the page'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`grow: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
