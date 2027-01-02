'use strict';
// January. First, "Close out 2026" on Home: every step worked out by hand here from small made-up figures, the 1099s it waits
// for held against the agenda's own rule, and in the real app each step goes where it says, ticks itself off, and stays off
// the list on every device when it isn't wanted. Then what the other pages say in the first two weeks of a year, before and
// after its first statement: figures that come from a few days of the year, or from a year that's over, held against the
// statements. The same file in Roost and HiStak. Run: node test/january.test.js   (SHOT=<folder> keeps pictures)
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a === undefined ? a : JSON.parse(JSON.stringify(a)), b, m); n++; };
const src = ['app.js', 'index.html'].map(f => path.join(__dirname, '..', f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))
  .map(t => (t.match(/\/\/ =+ CLOSE OUT THE YEAR =+\n[\s\S]*?\/\/ =+ CLOSE OUT THE YEAR end =+/) || [])[0]).find(Boolean);
const W = vm.createContext({ document: { addEventListener() {} }, fmt0: x => (x < 0 ? '-' : '') + '$' + Math.round(Math.abs(x)).toLocaleString('en-US') });
vm.runInContext(src + '\nthis.build=clBuild;this.due=clDue;', W);
const { taxForms } = require('../agenda.js'), todos = require('../todos.js'), { buildSummary, irsDueDate } = require('../aggregate.js'), { bigBook } = require('./fixtures/big-book.js');

// ---- the list, by hand ----
const Y26 = { year: 2026, last: '2026-12-30', totals: { net: 90500.4 }, by_carrier: [{ carrier: 'Big', net: 60000, chargebacks: -500 }, { carrier: 'Edge', net: 1700, chargebacks: -300 }, { carrier: 'Small', net: 1999.99, chargebacks: 0 }, { carrier: 'Other', net: 9000, chargebacks: 0 }] };
const Q4 = o => Object.assign({ n: 4, st: 'due', due: '2027-01-15', left: 4200, paid: null }, o);
const at = (today, F, Y) => W.build(Y || Y26, today, Object.assign({ in: false, next: [], over: [], typed: {}, off: 0, pay: Q4(), costs: 0, staff: 0, goal: 0, aim: 0, aside: [] }, F));
const step = (L, k) => { const s = L.steps.find(x => x.k === k); return s && [s.done, s.d, s.go, s.when]; };
{
  const L = at('2027-01-05', { over: ['2026-12-30'], next: ['2026-12-30', '2027-01-06'] }, Object.assign({}, Y26, { last: '2026-12-23' }));
  eq([L.year, L.done, L.total, L.steps.map(s => s.k)], [2026, 0, 5, ['stmts', 'tax', 'goal', 'forms', 'costs']], 'in the order it is due; nobody was paid, so no 1099s to send');
  eq(step(L, 'stmts'), [false, 'The newest is Dec 23. Dec 30’s should be out by now.', 'Add', '']);
  eq(step(L, 'tax'), [false, '$4,200 to pay.', 'Pay', '2027-01-15']); eq(step(L, 'goal'), [false, '2026 has paid $90,500 so far.', 'Set it', '']);
  eq(step(L, 'forms'), [false, '2 carriers owe you one.', 'Check', '2027-02-01'], '$60,500 and $2,000 before chargebacks; not $1,999.99, and not "Other"; January 31 is a Sunday');
  eq(step(L, 'costs'), [false, 'None logged. They lower your tax.', 'Log', '']);
}
{
  const s = (F, k, day) => step(at(day || '2027-01-20', F), k);
  eq(s({ over: ['2026-12-23', '2026-12-30', '2027-01-06'] }, 'stmts')[1], 'The newest is Dec 30. 2 more should be out by now.', 'January’s own isn’t one of them');
  eq(s({ next: ['2026-12-31'] }, 'stmts', '2027-01-01')[1], 'The newest is Dec 30. The next is due Dec 31.'); eq(s({ in: true }, 'stmts').slice(0, 2), [true, 'All in, through Dec 30.']);
  eq(s({}, 'tax'), [false, '$4,200 isn’t marked paid.', 'Check', '2027-01-15'], 'after the day'); eq(s({}, 'tax', '2027-01-15')[1], '$4,200 to pay.', 'on the day it can still be paid');
  eq(s({ pay: Q4({ st: 'paid', paid: 4200 }) }, 'tax'), [true, '$4,200 marked paid.', 'Check', ''], 'and no date once it’s done'); eq(s({ pay: Q4({ st: 'zero', left: 0 }) }, 'tax').slice(0, 2), [true, 'Nothing to pay.']); eq(s({ pay: null }, 'tax'), undefined);
  eq(s({ in: true, goal: 100000 }, 'goal')[1], '2026 paid $90,500; its goal was $100,000.'); eq(s({ goal: 100000, aim: 110000 }, 'goal').slice(0, 2), [true, '$110,000.']);
  eq(s({ typed: { Big: 60000, Small: 5 } }, 'forms')[1], '1 of 2 checked.', 'one it wasn’t waiting for doesn’t count'); eq(s({ typed: { Big: 1, Edge: 0 }, off: 1 }, 'forms').slice(0, 2), [true, 'All in; one doesn’t match your statements.'], 'a typed 0 is an answer');
  eq(s({ typed: { __all__: 90000 }, off: 2 }, 'forms').slice(0, 2), [true, 'All in; 2 don’t match your statements.'], 'one for everything'); eq(s({ typed: { Big: 1, Edge: 1 } }, 'forms')[1], 'They match your statements.'); eq(s({ typed: { Big: '', Edge: null } }, 'forms')[1], '2 carriers owe you one.');
  eq([s({ staff: 1999.99 }, 'nec'), s({ staff: 2000 }, 'nec')], [null, [false, 'For anyone you paid $2,000 or more.', 'Sent', '2027-02-01']]); eq(s({ costs: 812.5 }, 'costs').slice(0, 2), [true, '$813 to take off your profit.']);
  const L = at('2027-02-28', { in: true, aside: ['costs', 'goal', 'stmts'] }); eq([L.done, L.total, L.open.map(x => x.k), L.steps.filter(x => x.aside).map(x => x.k)], [3, 5, ['tax', 'forms'], ['goal', 'costs']], 'what’s done isn’t also set aside');
  { const put = { put: 0, due: '2027-04-15', ways: [{ n: 'SEP-IRA', most: 25835, save: 5600 }] }, s = o => at('2027-01-05', { put: { ...put, ...o } }).steps.find(x => x.k === 'put'), a = s({}), b = s({ put: 9000 }); eq([a.done, a.d, a.when, b.done, b.d], [false, 'Up to $25,835 into a SEP-IRA takes $5,600 off the tax.', '2027-04-15', true, '$9,000 in your estimate.'], 'money for later, while it can still go in'); }
  eq([at('2027-03-01', {}), at('2026-12-31', {}), at('2028-01-05', {}), W.build(null, '2027-01-05', {})], [null, null, null, null], 'January and February, for the year that just ended');
  eq([2024, 2025, 2026, 2027, 2032].map(W.due), [2024, 2025, 2026, 2027, 2032].map(y => irsDueDate(`${y + 1}-01-31`)), 'the same day the IRS says');
}
// the carriers it waits for: the agenda's rule, on made-up years
for (let i = 0; i < 400; i++) {
  const r = k => { const x = Math.sin(i * 97 + k * 31) * 1e4; return x - Math.floor(x); }, year = 2025 + (i % 3), from = year < 2026 ? 600 : 2000;
  const by = Array.from({ length: 1 + Math.floor(r(1) * 6) }, (_, k) => ({ carrier: k === 4 ? 'Other' : 'C' + k, net: Math.round((r(k + 2) * 2 * from - from / 4) * 100) / 100, chargebacks: r(k + 9) < .4 ? -Math.round(r(k + 12) * from) : 0 }));
  const typed = {}; by.forEach((c, k) => { if (r(k + 20) < .4) typed[c.carrier] = r(k + 30) < .2 ? '' : 100; }); if (r(40) < .1) typed.__all__ = 5;
  const day = `${year + 1}-01-20`, F = taxForms(day, { years: [{ year, by_carrier: by }] }, { [year]: typed }, 0, irsDueDate), f = at(day, { typed, pay: null }, { year, last: `${year}-12-30`, totals: { net: 1 }, by_carrier: by }).steps.find(s => s.k === 'forms');
  if (!F) { eq(f, undefined, JSON.stringify(by)); continue; }
  eq([f.done, f.when], [F.missing.length === 0, F.missing.length ? F.due : ''], JSON.stringify([by, typed]));
}
// ---- set aside, kept with the to-dos ----
{
  const t = '2027-01-10'; let st = {}; const go = (o, day) => { st = todos.applyAction(st, Object.assign({ action: 'closeout' }, o), day || t).state; };
  go({ n: 2026, kind: 'goal' }); go({ n: 2026, kind: 'costs', on: true }); go({ n: 2026, kind: 'goal', on: true }); eq(st.y, { 2026: ['costs', 'goal'] }, 'once each'); ok(!todos.isEmptyState(st)); eq(todos.buildTodos(st, [], { today: t }).closeout, { 2026: ['costs', 'goal'] });
  go({ n: 2026, kind: 'goal', on: false }); eq(st.y, { 2026: ['costs'] }); go({ n: 2027, kind: 'tax' }, '2028-01-03'); go({ n: 2028, kind: 'tax' }, '2029-01-03'); eq(st.y, { 2027: ['tax'], 2028: ['tax'] }, 'two years are kept');
  go({ n: 2027, kind: 'tax', on: false }, '2029-01-03'); go({ n: 2028, kind: 'tax', on: false }, '2029-01-03'); ok(todos.isEmptyState(st) && !('y' in st), 'nothing left behind');
  for (const bad of [{ n: 2026, kind: 'x' }, { n: '2026', kind: 'tax' }, { n: 2028, kind: 'tax' }, { n: 1999, kind: 'tax' }, { kind: 'tax' }]) { assert.throws(() => go(bad), undefined, JSON.stringify(bad)); n++; }
  eq(todos.sanitizeState({ y: { 2026: ['tax', 'tax', 'boo'], 12: ['tax'], 2025: 'tax', 2024: [] } }, t).y, { 2026: ['tax'] }, 'only what it knows');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`january: ${n} checks passed, no browser`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const browser = await chromium.launch(), real = JSON.parse((await A.request('GET', '/api/data')).body);
  const LONG = bigBook({ clients: 60, weeks: 110 }), newest = LONG.reduce((d, r) => (r.date > d ? r.date : d), '');
  const open = async (today, last, w, goals) => {   // the app on `today`, its newest statement on `last`
    const by = Date.parse(last + 'T00:00:00Z') - Date.parse(newest + 'T00:00:00Z'), to = d => new Date(Date.parse(d + 'T00:00:00Z') + by).toISOString().slice(0, 10);
    const book = LONG.map(r => ({ ...r, date: to(r.date), year: Number(to(r.date).slice(0, 4)), file: to(r.date) + '.pdf' })), data = Object.assign({}, real, buildSummary(book, { convention_level: 'Gold', today }));
    data.goals = Object.assign({}, data.goals, { config: goals || {} });
    const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 800 : 900 }, timezoneId: 'America/Denver', serviceWorkers: 'block', isMobile: w < 600, hasTouch: w < 600 }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && /Content Security/.test(m.text())) errs.push(m.text()); });
    await p.clock.setFixedTime(new Date(today + 'T17:00:00Z')); await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    // the figures are the moved book's; the to-dos, where what's set aside is kept, are the app's own
    await p.route('**/api/data*', async r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.assign({}, data, { todos: JSON.parse((await A.request('GET', '/api/data')).body).todos })) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const text = async (v, sel) => p.evaluate(([v, sel]) => { gotoView(v); return (sel ? document.querySelector(sel) : document.querySelector('.view.active')).innerText.replace(/\s+/g, ' ').trim(); }, [v, sel]);
    return { p, ctx, errs, data, text, end: async () => { eq(errs, [], `${today} at ${w}`); await ctx.close(); } };
  };
  try {
    // ---- the list in the app ----
    for (const w of [360, 1360]) {
      const X = await open('2027-01-05', '2026-12-23', w, { 2026: { net: 50000 } }), p = X.p, rows = () => p.evaluate(() => [...document.querySelectorAll('#welCl .cl-row .cl-go')].map(b => b.dataset.k)), home = () => p.evaluate(() => gotoView('welcome'));
      eq([await p.locator('#welClLab').textContent(), await rows()], ['Close out 2026', ['stmts', 'tax', 'goal', 'forms', 'put', 'costs']], `${w}: Home has it`);
      const box = await p.evaluate(() => { const r = [...document.querySelectorAll('#welCl .cl-row')].map(e => Math.round(e.getBoundingClientRect().height)); return { rows: new Set(r).size, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...document.querySelectorAll('#welCl b,#welCl small,#welCl .cl-do')].filter(e => e.scrollWidth > e.clientWidth + 1).length, small: [...document.querySelectorAll('#welCl button')].filter(b => b.getBoundingClientRect().height < 32 || b.getBoundingClientRect().width < 44).length }; });
      eq(box, { rows: 1, wide: 0, cut: 0, small: 0 }, `${w}: rows of one height, nothing cut, room for a finger`); if (process.env.SHOT) await p.locator('#welCl').screenshot({ path: path.join(process.env.SHOT, `closeout-${w}.png`) });
      const pay = await p.evaluate(() => { const Y = yeYears().find(y => y.year === 2026), r = estPlanFor(Y).rows[3]; return [fmt0(r.left), r.due]; });
      ok((await p.locator('#welCl').innerText()).includes(`${pay[0]} to pay.`) && pay[1] === '2027-01-15', 'the payment as Year-End figures it'); ok(!/estimated tax/i.test(await p.locator('#welMoney').innerText()), 'and Home says it once');
      ok((await p.locator('#welCl').innerText()).includes(`${taxForms('2027-01-05', X.data.tax_years, {}, 0, irsDueDate).owed} carriers owe you one`), 'as many 1099s as the agenda waits for');
      // where each step goes
      const go = k => p.locator(`#welCl [data-cl="go"][data-k="${k}"]`).click(), where = () => p.evaluate(() => document.querySelector('.view.active').id);
      await go('stmts'); ok(await p.locator('#uploadModal').isVisible(), 'the box to add statements'); await p.evaluate(() => closeUpload()); await p.waitForTimeout(400);
      await go('forms'); await p.waitForTimeout(400); eq([await where(), await p.evaluate(() => _yeYear), await p.evaluate(() => { const r = document.getElementById('ye1099Card').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })], ['view-yearend', 2026, true], 'the 1099s, on the screen'); await home();
      await go('put'); await p.waitForTimeout(400); eq([await where(), await p.evaluate(() => { const r = document.getElementById('raCard').getBoundingClientRect(); return [RA.year, r.top < innerHeight && r.bottom > 0]; })], ['view-taxes', [2026, true]], 'what can still be put away for last year'); await home();
      await go('costs'); eq([await where(), await p.locator('#expYear').inputValue()], ['view-expenses', '2026'], 'last year’s costs'); await home();
      // a goal set there ticks its step off
      await go('goal'); eq([await where(), await p.locator('#goalYear').inputValue()], ['view-goals', '2027']); await p.locator('#goalInput').fill('64000'); await p.evaluate(() => saveGoal()); await home();
      ok(!(await rows()).includes('goal') && /Goal for 2027/.test(await p.locator('#welCl .cl-foot').innerText()), 'done'); eq(await p.locator('#welCl .cl-top b').textContent(), '1 of 6 done');
      eq(await p.evaluate(() => { GOAL_YEAR = null; renderGoals(); const a = askNow('what is my goal'); return [document.getElementById('goalYear').value, a.value]; }), ['2027', 64000], 'and from then on it is the goal: Goals opens on it and Ask says it');
      // the payment marked paid
      await go('tax'); await p.waitForTimeout(300); eq(await where(), 'view-yearend'); await p.locator('#yeEstCard .est-row[data-n="4"] .est-mark').click(); await home(); ok(!(await rows()).includes('tax'), 'the payment too');
      // not needed: gone, back with Undo, gone again on every device, and back when asked
      const kept = async () => (JSON.parse((await A.request('GET', '/api/data')).body).todos || {}).closeout;
      const skip = () => Promise.all([p.waitForResponse(r => /\/api\/todos/.test(r.url())), p.locator('#welCl [data-cl="skip"][data-k="costs"]').click()]);
      await skip(); await p.waitForFunction(() => !document.querySelector('#welCl .cl-row [data-k="costs"]')); eq(await kept(), { 2026: ['costs'] }); await p.getByRole('button', { name: 'Undo' }).last().click(); await p.waitForFunction(() => document.querySelector('#welCl .cl-row [data-k="costs"]')); eq(await kept(), {});
      await skip(); await p.waitForFunction(() => document.querySelector('#welCl [data-cl="back"]')); await p.reload(); await p.waitForFunction(() => document.querySelector('#welCl [data-cl="back"]')); ok(!(await rows()).includes('costs'), 'still off the list');
      await p.locator('#welCl [data-cl="back"]').click(); await p.waitForFunction(() => document.querySelector('#welCl .cl-row [data-k="costs"]')); eq(await kept(), {});
      await p.clock.setFixedTime(new Date('2027-03-01T18:00:00Z')); eq(await p.evaluate(() => { clHome(); return [document.getElementById('welCl').hidden, document.getElementById('welClLab').hidden]; }), [true, true], 'gone in March'); await X.end();
    }

    // ---- January 5, last year's final statement still to come ----
    {
      const X0 = await open('2027-01-05', '2026-12-16', 390), P = X0.data.projections, net = X0.data.years.find(y => y.year === 2026).net; await X0.end();
      eq(P.current_year, 2026); ok(P.net_annual > net + 20, `${P.net_annual} where it's heading, ${net} paid`);
      const between = Math.round((P.net_annual + net) / 2), past = Math.round(P.net_annual - between), X = await open('2027-01-05', '2026-12-16', 390, { 2026: { net: between } }), usd = x => '$' + Math.round(x).toLocaleString('en-US');
      const g = await X.text('goals', '#goalKpis'); ok(g.toUpperCase().includes(`PROJECTED YEAR-END ${usd(P.net_annual)} OVER BY`), g); const over = Number((/over by \$([\d,]+) once 2026 is all in/i.exec(g) || [])[1].replace(/,/g, '')); ok(Math.abs(over - past) <= 1, `${over} is ${P.net_annual} less ${between}`);
      ok(!/pace/i.test(g) && /still to go/i.test(g), 'no pace to keep in a year that is over'); const todo = await X.text('goals', '#goalToDo'); ok(/last statements still to come/.test(todo) && !/a week|\/week/.test(todo), todo);
      ok((await X.text('goals', '#goalAppsAnalysis')).includes(`about ${usd(P.net_annual)}`)); eq(await X.text('forecast', '#fcBandHead'), '2026\'s income range'); await X.end();
      // in the middle of a year too: short of the goal by what the year is heading for, not by what's paid so far
      const J = await open('2026-08-12', '2026-08-12', 390, { 2026: { net: 5000000 } }), said = await J.text('goals', '#goalKpis'), short = Number(/short by \$([\d,]+) at current pace/i.exec(said)[1].replace(/,/g, '')); ok(Math.abs(short - (5000000 - J.data.projections.net_annual)) <= 1, said); await J.end();
    }
    {   // New Year's Eve: no week is left after today, and what is missing is still said (it was $0 a week, and no answer in Ask)
      const E = await open('2026-12-31', '2026-12-30', 390, { 2026: { net: 5000000 } }), g = await E.text('goals', '#goalKpis'), wk = Number((/to finish on goal \$([\d,]+)\/wk/i.exec(g) || [0, '0'])[1].replace(/,/g, ''));
      const paid = E.data.series.filter(x => x.year === 2026).reduce((t, x) => t + x.net, 0); ok(paid > 0 && Math.abs(wk - (5000000 - paid)) <= 1, `all that is missing, this week: ${g}`);
      eq(await E.p.evaluate(() => { const a = askNow('how much do i need to make a week to hit my goal'); return a && [a.kind, Math.round(a.value)]; }), ['goal', wk], 'Ask says the same'); ok(!/<b>0\.0\/week|roughly 0\.0/.test(await E.text('goals', '#goalAppsAnalysis')), 'and the applications a week'); await E.end();
    }
    // ---- January 2, every statement of last year in ----
    {
      const X = await open('2027-01-02', '2026-12-30', 390, { 2026: { net: 30000 } });
      { const cf = await X.text('cashflow', '#cfKpis2'), tx = await X.text('taxes', '#taxKpis'), one = (s, re) => (re.exec(s) || [])[1]; const a = one(cf, /est\. annual tax (\$[\d,]+)/i), b = one(tx, /estimated total tax (\$[\d,]+)/i); ok(a && a === b, `January 2, last year's statements: ${a} on Cash Flow, ${b} on Taxes: ${tx}`); }
      eq([await X.text('forecast', '#fcBandHead'), await X.text('goals', '#goalDriverTabHead'), await X.text('goals', '#goalDriverHead')], ['Where 2027 is heading', 'Drivers, all of 2026', 'What made up your 2026 net']);
      { const paid = X.data.series.filter(x => x.year === 2026).reduce((t, x) => t + x.net, 0), usd0 = v => '$' + Math.round(v).toLocaleString('en-US'), plan = (await X.text('plan', '#plKpis, #view-plan .kpis')), ahead = (await X.text('forecast', '#fcBand')).match(/\$[\d,]+/)[0];
        ok((await X.text('forecast', '#fcBandHint')).startsWith(`Every 2026 statement is in: it paid ${usd0(paid)}. This is 2027`), 'last year is said, and the year ahead is shown'); ok(plan.includes(ahead), `the year ahead (${ahead}) is the Income planner's: ${plan}`); ok((await X.text('forecast', '#fcKpis')).includes(ahead), 'and the same above'); }
       ok(/2026 net paid/i.test(await X.text('overview', '#kpis')), 'a year that is over isn’t "year to date"');
      ok((await X.text('yearend', '#yeKpis')).includes('taken back in 2026')); ok(!/so far/.test(await X.text('yearend', '#yeEstCard .ye-chk-sum')), 'nor is its tax'); ok(/^AEP opened Oct 15, 2026/.test(await X.text('ready', '#rdYearWhen')));
      for (const v of ['cat-production', 'cat-money', 'cat-taxes', 'downline']) { const t = await X.text(v); ok(v === 'downline' && !/2026 override/i.test(t) || /in 2026/.test(t) && !/\$[\d,]+ this year/.test(t), `${v}: last year's figures aren't called this year's: ${t.slice(0, 300)}`); }
      ok(/You've been paid \$[\d,]+ in 2026\./.test(await X.text('welcome')), 'nor on Home'); ok(!/written this year, who start/.test(await X.text('value', '#aepNote')));
      // a carrier whose whole month is missing is named, not counted as clients who stopped
      const late = await X.p.evaluate(() => { const m = DATA.changes.months.find(x => x.key === DATA.changes.default_key); m.delta = 50; m.residual.missing_count = 0; m.residual.late_carriers = [{ carrier: 'Slow <Co>', count: 40, paid_before: 41, total: 812.4 }]; renderDigest(); renderChanges(); return [document.getElementById('digest').innerText, document.querySelector('#view-overview').textContent]; });
      ok(!late[0].includes('stopped paying'), late[0]); ok(late[1].includes('Slow <Co> paid on 41 policies in') && late[1].includes('40 of them haven’t paid since ($812)'), 'and what to do about it');
      const pc = X.data.paycal; eq(pc.current_done, true); ok(pc.carriers.every(c => c.status !== 'due' || c.kind === 'quarterly' || c.kind === 'yearly' || c.due_by > pc.as_of && c.due_by >= '2027-01-01'), 'what didn’t come in December can’t come on a December statement any more'); await X.end();
    }
    // ---- January 15, two statements into the year ----
    {
      const X = await open('2027-01-15', '2027-01-13', 1360), S = X.data.series, sum = (y, to) => S.filter(s => s.year === y && s.date <= to).reduce((t, s) => t + (s.advances || 0), 0), was = sum(2026, '2026-01-16'), now = sum(2027, '2027-01-13');
      ok(was > 0 && now >= 0, 'something to hold it against'); const pct = Math.abs((now - was) / was * 100).toFixed(0), k = await X.text('overview', '#kpis'); ok(new RegExp(`2027 new business .*${now >= was ? '▲' : '▼'} ${pct}% vs 2026 (by then|YTD)`, 'i').test(k), `${now} against ${was} by January 16, not all of 2026: ${k}`);
      const tax = await X.text('taxes', '#taxKpis .val'), cf = await X.text('cashflow', '#cfKpis2'), usd = t => Number(t.replace(/[^\d]/g, '')); ok(usd(tax) > 0); const annual = usd(/est\. annual tax (\$[\d,]+)/i.exec(cf)[1]); ok(Math.abs(annual - usd(tax)) <= 1, `one figure for the year's tax: ${annual} on Cash Flow, ${tax} on Taxes`);
      const left = await X.p.evaluate(() => { const P = estNextDue(); return [fmt0(P.next.left), P.year, P.next.due]; }); eq(left.slice(1), [2026, '2027-01-15']); const note = await X.text('cashflow', '#cfTable2 .cf-early'); ok(note.startsWith(`${left[0]} for 2026, due Jan 15, 2027, isn’t marked paid.`), note); ok(!/^Jan '27/.test(await X.text('cashflow', '#cfTable2 tbody')), 'the table itself starts in February');
      // "since your last visit": the first statements of a new year add to what you've been paid, whatever the year before came to
      const all = X.data.years.reduce((t, y) => t + y.net, 0), visit = was => X.p.evaluate(was => { localStorage.setItem(APP_TAG + '.lastVisit', JSON.stringify(was)); renderVisitBanner(); return document.getElementById('visitBanner').innerText; }, was);
      ok((await visit({ count: X.data.statement_count - 2, net: all - 1234.4, all: 1, cb: 0 })).includes('2 new statements since your last visit · net +$1,234'), 'two statements, $1,234'); ok(!/net/.test(await visit({ count: X.data.statement_count - 2, net: 99999, cb: 0 })), 'a visit from before this counted one year only: not compared');
      await X.end(); const D = await open('2026-12-12', '2026-12-09', 390); eq(await D.p.evaluate(() => { gotoView('cashflow'); return document.querySelectorAll('.cf-early').length; }), 0, 'in December January’s payment is in the table'); await D.end();
    }
  } finally { await browser.close(); }
  console.log(`january: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
