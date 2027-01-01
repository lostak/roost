'use strict';
// Taxes and Expenses open on the answer: what to pay and by when, and what you kept. The forms stand under it, folded to one
// line that says what is in them. In the real app, on a computer and a phone: the order on the page, the line against the boxes,
// a changed box against the line and the payment, a note about old figures in sight, and no chart without costs.
// The same file in Roost and HiStak. Run: node test/answerfirst.test.js
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const money = s => Number(String(s).replace(/[$,]/g, ''));

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('answerfirst: skipped (no browser)'); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const browser = await chromium.launch(); try {
    for (const [w, h] of [[1366, 900], [360, 740]]) {
      const phone = w < 641, at = `${w} px: `, ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block' });
      await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); });
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const open = v => p.evaluate(x => gotoView(x), v).then(() => p.waitForTimeout(150));
      const order = ids => p.evaluate(l => l.map(i => Math.round(document.getElementById(i).getBoundingClientRect().top)), ids).then(t => t.every((y, i) => !i || y > t[i - 1]));
      const fits = v => p.evaluate(x => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(`#view-${x} .fold, #view-${x} .fold>summary>*`)].filter(e => e.offsetWidth).every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), v);
      const press = s => phone ? p.locator(s).tap() : p.locator(s).click();

      // --- Taxes
      await open('taxes'); ok(await order(['taxEstNext', 'taxAccrual', 'taxIn', 'taxKpis']), at + 'what to pay, then the year so far, then what it is worked out from');
      const first = await p.evaluate(() => { const b = document.getElementById('taxEstNext').getBoundingClientRect(); return { y: b.top, t: document.getElementById('taxEstNext').textContent }; });
      ok(first.y < h * 0.75 && /\S/.test(first.t), at + 'the payment is on the first screen');
      const line = () => p.evaluate(() => document.getElementById('taxInSum').textContent), box = id => p.evaluate(i => document.getElementById(i).value, id);
      ok(!(await p.locator('#taxIncome').isVisible()), at + 'the form is folded'); ok(await fits('taxes'), at + 'nothing is cut off');
      const want = async () => { const v = Object.fromEntries(await Promise.all(['taxIncome', 'taxExpenses', 'taxOther', 'taxRetire', 'taxSaved', 'taxState'].map(async i => [i, Number(await box(i)) || 0]))), d = x => '$' + Math.round(x).toLocaleString('en-US');
        return [await p.evaluate(() => document.getElementById('taxStatus').selectedOptions[0].textContent.trim()), (await box('taxEntity')) === 'scorp' ? 'S corp' : 'sole proprietor or LLC', d(v.taxIncome) + ' income', d(v.taxExpenses) + ' costs',
          ...(v.taxOther ? [d(v.taxOther) + ' other income'] : []), ...(v.taxRetire ? [d(v.taxRetire) + ' to retirement'] : []), ...(v.taxSaved ? [d(v.taxSaved) + ' saved'] : []), v.taxState + '% state tax'].join(' · '); };
      eq(await line(), await want(), at + 'the line says what is in the boxes');
      await p.locator('#taxIn>summary').focus(); await p.keyboard.press('Enter'); ok(await p.locator('#taxIncome').isVisible(), at + 'Enter opens it');
      const total = () => p.evaluate(() => document.querySelector('#taxKpis .val').textContent).then(money), before = await total(), inc = Number(await box('taxIncome'));
      await p.fill('#taxIncome', String(inc + 50000)); await p.fill('#taxOther', '20000'); await p.selectOption('#taxStatus', { index: 1 }); await p.waitForTimeout(100);
      eq(await line(), await want(), at + 'changed boxes, changed line'); ok((await line()).includes('$20,000 other income'), at + 'with what was empty before'); ok(await total() !== before, at + 'and a new total');
      // a figure typed earlier that no longer fits the statements: said above the payment, form folded or not
      await press('#taxIn>summary'); ok(!(await p.locator('#taxIncome').isVisible()), at + 'folded again');
      await p.waitForFunction(() => Object.keys(kept('Tax')).length === 0); await p.evaluate(() => taxFill()); const f = p.locator('#taxFollow [data-taxfollow="income"]');
      ok(await f.isVisible() && await p.evaluate(() => document.getElementById('taxFollow').getBoundingClientRect().top < document.getElementById('taxEstNext').getBoundingClientRect().top), at + 'the note stands over the payment');
      await press('#taxFollow [data-taxfollow="income"]'); await p.waitForTimeout(100); eq(Number(await box('taxIncome')), inc, at + 'one tap: the income of the statements'); eq(await line(), await want(), at + 'and the line follows');
      await p.evaluate(() => { for (const [i, v] of [['taxOther', ''], ['taxStatus', document.getElementById('taxStatus').options[0].value]]) { const e = document.getElementById(i); e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); } });
      await p.waitForTimeout(600); await p.waitForFunction(() => Object.keys(kept('Tax')).length === 0);

      // --- Expenses
      await open('expenses'); ok(await order(['expKpis', 'coBox', 'expTot']), at + 'what you kept, then the log, then the year\'s totals'); ok(await fits('expenses'), at + 'nothing is cut off on Expenses');
      const kpi = () => p.evaluate(() => [...document.querySelectorAll('#expKpis .val')].slice(0, 2).map(e => e.textContent)).then(a => a.map(money)), sum = () => p.evaluate(() => document.getElementById('expTotSum').textContent);
      const [net0, cost0] = await kpi(); eq(cost0, 0, at + 'no costs yet'); eq(await sum(), 'Nothing entered', at + 'and says so'); ok(!(await p.locator('#expWhere').isVisible()), at + 'no chart of one bar');
      await press('#expTot>summary'); const keys = await p.evaluate(() => EXP_CATS.slice(0, 2).map(c => c[0])); await p.fill('#exp_' + keys[0], '1200'); await p.fill('#exp_' + keys[1], '300');
      await p.evaluate(() => { const b = [...document.querySelectorAll('#expTot button')].find(x => /Save/.test(x.textContent)); b.click(); }); await p.waitForFunction(() => document.getElementById('expTotSum').textContent === '$1,500 entered');
      eq(await kpi(), [net0 - 1500, 1500], at + 'kept: 1,500 less'); ok(await p.locator('#expWhere').isVisible() && await p.evaluate(() => !!charts.exp && charts.exp.width > 100), at + 'now the chart is there, in full size');
      await p.fill('#exp_' + keys[0], ''); await p.fill('#exp_' + keys[1], ''); await p.evaluate(() => { [...document.querySelectorAll('#expTot button')].find(x => /Save/.test(x.textContent)).click(); });
      await p.waitForFunction(() => document.getElementById('expTotSum').textContent === 'Nothing entered'); ok(!(await p.locator('#expWhere').isVisible()), at + 'and gone with the last cost');
      // Book Value: the lines first, the sum behind it folded with its own line; on paper it is open, and folded again after
      await open('value'); ok(await order(['valByTypeCard', 'valBreakdown']), at + 'what each line is worth, then how it is worked out'); ok(await fits('value'), at + 'nothing is cut off');
      const bv = await p.evaluate(() => [Math.round(DATA.value.residual_annual || 0), DATA.value.book_value.mult_low, DATA.value.book_value.mult_high]);
      eq(await p.locator('#valSaid').textContent(), `$${bv[0].toLocaleString('en-US')} of residual a year, times ${bv[1]} to ${bv[2]}`, at + 'the line gives the sum');
      const isOpen = () => p.evaluate(() => document.getElementById('valBreakdown').open); ok(!(await isOpen()), at + 'folded');
      await p.evaluate(() => window.dispatchEvent(new Event('beforeprint'))); ok(await isOpen(), at + 'open on paper'); await p.evaluate(() => window.dispatchEvent(new Event('afterprint'))); ok(!(await isOpen()), at + 'and folded again');
      eq(errors, [], at + 'no error on the page'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`answerfirst: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
