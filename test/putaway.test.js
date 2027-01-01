'use strict';
// The 20% deduction of a good year, and money put into a retirement plan: what Taxes works out (TAX FIGURES) and the card
// "Put money away, pay less tax" (PUT MONEY AWAY), the same in Roost and HiStak. Every figure worked out by hand from the
// rules: section 199A(b)(3) (held to half the wages, phased in), Publication 560 (a fifth of the profit after half the
// self-employment tax; a quarter of an S-corp's salary), Rev. Proc. 2025-32 and 2026-35, Notices 2025-67 and 2026-66.
// Run: node test/putaway.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), page = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).join('\n');
const fig = page.match(/\/\/ =+ TAX FIGURES =+\n[\s\S]*?\/\/ =+ TAX FIGURES end =+/)[0], ra = page.match(/\/\/ =+ PUT MONEY AWAY =+\n[\s\S]*?(?=\/\/ A year's figures: what is on the form)/)[0];
const T = new Function('fmt0', `${fig}\n${ra}\nreturn { TAX_YEARS, calcTax, taxQbiNote, raPlan, raDay };`)(v => '$' + Math.round(v).toLocaleString('en-US'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, c2 = v => Math.round(v * 100) / 100;
const me = { year: 2026, status: 'single', entity: 'sole', income: 0, expenses: 0, other: 0, retire: 0, health: 0, wages: 0, stateRate: 0 };

// ---- the 20% deduction: whole, partly held back, held to half the wages ----
eq([2025, 2026, 2027].map(y => T.TAX_YEARS[y].qbiTop), [{ single: [197300, 247300], mfj: [394600, 494600], hoh: [197300, 247300] }, { single: [201750, 276750], mfj: [403500, 553500], hoh: [201750, 276750] }, { single: [208300, 283300], mfj: [416600, 566600], hoh: [208300, 283300] }], 'where it starts and where it is full: $50,000 and $100,000 wide in 2025, $75,000 and $150,000 from 2026');
// $300,000 in 2026, single: self-employment tax 277,050 x 2.9% + 184,500 x 12.4% = 30,912.45, half 15,456.23 (15,456.225)
//   income from the business 284,543.775, a fifth 56,908.755; taxable before it 284,543.775 - 16,100 = 268,443.775
//   66,693.775 of the 75,000 above 201,750: 88.92503% of the 56,908.755 is lost (no wages) = 50,606.13, leaves 6,302.63
{ const r = T.calcTax({ ...me, income: 300000 }); eq([c2(r.qbi), c2(r.qbiLost), r.qbiTop], [6302.63, c2(53688.755 - 6302.63), 201750], 'partly; what is lost is against a fifth of the taxable income, the smaller');
  const w = T.calcTax({ ...me, income: 300000, wages: 60000 }); eq(c2(w.qbi), c2(56908.755 - (56908.755 - 30000) * 66693.775 / 75000), 'half of $60,000 paid to employees holds on to more of it'); eq(c2(T.calcTax({ ...me, income: 300000, wages: 120000 }).qbi), 53688.76, 'enough wages: whole');
  eq(c2(T.calcTax({ ...me, income: 300000, status: 'mfj' }).qbiLost), 0, 'married filing jointly it is whole still'); ok(/shrinks toward half of the wages you pay employees\. This year it is \$6,303, not \$53,689\. You have none entered/.test(T.taxQbiNote(r, me)), T.taxQbiNote(r, me)); }
{ const r = T.calcTax({ ...me, income: 400000 }); eq([r.qbi, r.qbiLost > 60000], [400, true], 'far above: only the least there is'); eq(T.calcTax({ ...me, income: 400000, year: 2025 }).qbi, 0, '... and before 2026 nothing'); ok(r.taxable > 0); }
{ const r = T.calcTax({ ...me, income: 220000 }); eq(c2(r.qbiLost), 0, 'just under the line: whole'); ok(/yours at any income\. Above \$201,750/.test(T.taxQbiNote(r, me)), T.taxQbiNote(r, me)); }
// S-corp: $500,000, salary $120,000: company 120,000 x 7.65% = 9,180; 370,820 left, a fifth 74,164; half the salary is 60,000
{ const r = T.calcTax({ ...me, entity: 'scorp', income: 500000, salary: 120000 }); eq(c2(r.qbi), 60000, 'an S-corp’s own salary counts as wages'); ok(/your own salary included\..*higher salary can bring/.test(T.taxQbiNote(r, { ...me, entity: 'scorp' }))); }
{ let last = 0; for (let i = 0; i <= 600000; i += 2500) { const t = T.calcTax({ ...me, income: i }).total; if (!(t >= last)) assert.fail(`$${i}: less tax on more income`); last = t; } n++; }

// ---- health insurance and a plan come off the income, and off what the deduction is a fifth of ----
// $100,000: self-employment tax 92,350 x 15.3% = 14,129.55, half 7,064.775; income from the business 92,935.225
{ const r = T.calcTax({ ...me, income: 100000, retire: 10000, health: 6000, other: 50000 }); eq([c2(r.agi), c2(r.qbi)], [c2(92935.225 + 50000 - 16000), c2((92935.225 - 16000) * 0.2)], 'both, by hand'); eq(c2(r.seOrPayroll), 14129.55, 'not off the self-employment tax'); }
eq(c2(T.calcTax({ ...me, income: 5000, health: 9000, other: 40000 }).agi), 40000, 'health insurance never takes off more than the business made');
eq(T.calcTax({ year: 2026, status: 'single', entity: 'sole', income: 80000 }).total, T.calcTax({ ...me, income: 80000 }).total, 'settings saved before these were there work as before');

// ---- what goes in, and until when ----
// $139,000 in 2026: self-employment tax 128,366.50 x 15.3% = 19,640.0745, half 9,820.04; pay 129,179.96; a fifth 25,835.99
const P = (o, today) => T.raPlan({ ...me, income: 139000, ...o }, today), ways = p => p && p.ways.map(w => [w.k, w.most]);
{ const p = P({}, '2027-01-01'); eq([ways(p), p.due, p.ext, p.over], [[['solo', 50335], ['sep', 25835]], '2027-04-15', '2027-10-15', true], 'January: last year’s can still go in');
  const t = v => T.calcTax({ ...me, income: 139000, retire: v }).total; eq([c2(p.save(10000)), c2(p.ways[1].save)], [c2(t(0) - t(10000)), c2(t(0) - t(25835))], 'what it takes off is the tax with and without'); ok(/first one can still be opened for 2026, and paid into, until April 15, 2027\. If you had one already, your own part had to be chosen by December 31/.test(p.ways[0].d)); ok(/until April 15, 2027, or October 15, 2027 if you ask/.test(p.ways[1].d)); ok(/From age 50 a Solo 401\(k\) takes \$8,000 more, and from 60 to 63 \$11,250 more/.test(p.notes[0])); }
eq([ways(P({}, '2027-04-15')), ways(P({}, '2027-04-16')), ways(P({}, '2027-10-15')), P({}, '2027-10-16')], [[['solo', 50335], ['sep', 25835]], [['sep', 25835]], [['sep', 25835]], null], 'the last days');
ok(/by December 31, 2026\. The money can follow until April 15, 2027/.test(P({}, '2026-11-02').ways[0].d), 'during the year');
eq(ways(P({ income: 20000 }, '2027-01-01')), [['solo', 18587], ['sep', 3717]], 'a small year: never more than the pay itself (20,000 - 1,412.96)'); eq(ways(P({ income: 600000 }, '2027-01-01')), [['solo', 72000], ['sep', 72000]], 'the law’s own limit'); eq([P({ income: 900 }, '2027-01-01'), ways(P({ income: 4000 }, '2027-01-01'))], [null, [['solo', 3717]]], 'hardly any profit: no card'); eq(P({ income: 9000, expenses: 9000 }, '2027-01-01'), null);
eq(ways(P({ wages: 30000 }, '2027-01-01')), [['sep', 25835]], 'with employees no Solo 401(k)'); ok(/same share of their pay/.test(P({ wages: 30000 }, '2027-01-01').notes.join(' ')));
// S-corp, $60,000 salary: a quarter is 15,000; own part 24,500 by December 31; its return is due March 15
{ const s = { entity: 'scorp', salary: 60000 }; eq([ways(P(s, '2026-12-30')), ways(P(s, '2027-01-02')), P(s, '2027-01-02').due, P(s, '2027-01-02').ext], [[['solo', 39500], ['sep', 15000]], [['sep', 15000]], '2027-03-15', '2027-09-15'], 'an S-corp'); ok(/taken out of your salary by December 31/.test(P(s, '2027-01-02').notes.join(' '))); }
eq([T.raDay(2028, '04-15'), T.raDay(2028, '10-15'), T.raDay(2026, '03-15'), T.raDay(2023, '04-15'), T.raDay(2022, '04-15')], ['2028-04-18', '2028-10-16', '2026-03-16', '2023-04-18', '2022-04-18'], 'past a weekend and Emancipation Day, as the IRS had them');

// ---- the page ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`putaway: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor());
    const p = await ctx.newPage(), posts = []; p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (/\/api\/profile$/.test(r.url()) && r.method() === 'POST') posts.push(r.postDataJSON()); }); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); });
    const year = Number(H.BOOK[H.BOOK.length - 1].date.slice(0, 4)); await p.clock.setFixedTime(new Date(`${year + 1}-01-20T18:00:00Z`)); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const txt = s => p.locator(s).innerText().then(s => s.replace(/\s+/g, ' ')); await p.evaluate(() => raGo()); await p.waitForSelector('#raCard:not([hidden]) .ra-way');
    const set = (id, v) => p.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
    await set('taxIncome', 139000); await set('taxExpenses', 0.01); await set('taxState', 0);
    const most = await p.evaluate(() => RA.plan.ways.map(x => x.most)); ok(most.length === 2 && Math.abs(most[1] - 25835) < 400, w + 'the same figures on the page: ' + most); await set('raIn', 10000);
    const say = await txt('#raBig'), cut = Number(/^\$([\d,]+) less tax/.exec(say)[1].replace(/,/g, '')); eq(say, `$${cut.toLocaleString('en-US')} less tax for ${await p.evaluate(() => RA.year)}. Putting away $10,000 then costs you $${(10000 - cut).toLocaleString('en-US')}.`, w + 'the slider says what it comes to'); ok(cut > 1500 && cut < 3500, w + cut);
    const total = () => p.evaluate(() => Number(document.querySelector('#taxKpis .val').textContent.replace(/[^\d]/g, ''))), before = await total(); posts.length = 0; await p.click('#raActs [data-ra="use"]');
    ok(Math.abs(before - (await total()) - cut) <= 1, w + 'counted, the estimate falls by just that'); eq(await p.evaluate(() => document.getElementById('taxRetire').value), '10000', w + 'it is on the form'); ok(/In your estimate above/.test(await txt('#raActs')), w + 'and the card says so'); await p.waitForFunction(() => !Object.keys(kept('Tax')).length, null, { timeout: 15000 }); eq(posts.map(x => x.tax && x.tax.retire).filter(v => v != null).pop(), 10000, w + 'saved');
    eq((await p.evaluate(() => DATA.tax.config.retire)), 10000, w + 'kept'); await p.click('#raActs [data-ra="out"]'); eq(await total(), before, w + 'and out again');
    await p.click('#raCard .ra-way >> nth=0'); eq(await p.evaluate(() => [RA.v, document.querySelectorAll('#raCard .ra-way.over').length]), [most[0], 1], w + 'a plan pressed: its most, more than the other takes');
    eq(await p.evaluate(() => [document.getElementById('taxWagesWrap').offsetHeight > 0 || getComputedStyle(document.getElementById('taxWagesWrap')).display !== 'none']), [false], w + 'wages aren’t asked while they make no difference'); await set('taxIncome', 320000); eq(await p.evaluate(() => getComputedStyle(document.getElementById('taxWagesWrap')).display !== 'none'), true, w + 'and are in a good year');
    ok(/QBI deduction lost above/.test(await txt('#taxTable')) && /held back/.test(await txt('#taxTips2')), w + 'the page says what the good year costs'); await set('taxHealth', 7000); await p.waitForFunction(() => !Object.keys(kept('Tax')).length, null, { timeout: 15000 }); eq(await p.evaluate(() => DATA.tax.config.health), 7000, w + 'health insurance is saved'); await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); eq(await p.evaluate(() => { gotoView('taxes'); return [document.getElementById('taxHealth').value, taxInputs().health]; }), ['7000', 7000], w + 'and still there');
    eq(await p.evaluate(() => { const a = askNow('how much can i put into a sep ira'); return [a.kind, a.value === raAsk().ways.find(x => x.k === 'sep').most, a.view]; }), ['nest', true, 'taxes'], w + 'Ask says the same');
    eq(await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('#raCard .btn,#raCard .ra-way')].every(e => e.offsetHeight >= 44), document.getElementById('raIn').offsetHeight >= 24]), [true, true, true], w + 'fits, with room for a finger'); for (const [i, v] of [['taxIncome', 0], ['taxExpenses', 0], ['taxState', 4.4], ['taxHealth', 0], ['taxRetire', 0]]) await set(i, v); await p.waitForFunction(() => !Object.keys(kept('Tax')).length, null, { timeout: 15000 }); await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`putaway: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
