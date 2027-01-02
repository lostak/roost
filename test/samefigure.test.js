'use strict';
// The same figure reads the same on every page that shows it: the year's net pay, the residual run rate a year and a
// month, the book's value, where the year is heading. And the tools built on a figure open on it: Book value's what-if
// starts at the value at the top of the page and moves in steps small enough to use. Read off the open pages, not the code.
// The same file in Roost and HiStak. Run: node test/samefigure.test.js
process.env.TZ = 'America/Denver';   // the pages below are in Denver, and so are the figures they are held against: from 5 PM there it is tomorrow in UTC (Dec 30 2026)
const assert = require('assert'), fs = require('fs'), path = require('path');
const { buildSummary } = require('../aggregate.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- What to write more of: the carrier whose new policies build residual, never the one that pays once up front ----
const rec = (date, items) => { const s = k => Math.round(items.filter(i => i.section === k).reduce((a, i) => a + i.payable, 0) * 100) / 100, adv = s('advances'), res = s('commission'), cb = s('chargebacks');
  return { file: `Statement ${date}.pdf`, date, year: +date.slice(0, 4), quarter: Math.ceil(+date.slice(5, 7) / 3), month: +date.slice(5, 7), label: date, ytd_total: null, pay_period_net: adv + res + cb, advances_total: adv, residual_total: res,
    commission_total: res, bonus_total: 0, chargebacks_total: cb, uncategorized_total: 0, trip_total: 0, section_totals: {}, notes: [], pending: false, items }; };
const line = (section, client, carrier, product, policy, payable) => ({ section, client, carrier, product, policy, payable, writing_agents: [{ name: 'Demo Agent', pct: 100 }] });
const SUPP = 'AETNA MEDICARE SUPP PLAN G', ANN = 'ATHENE PERF ELITE 10', book = [];
for (let m = 0; m < 18; m++) {
  const date = new Date(Date.UTC(2025, m, 5)).toISOString().slice(0, 10), items = [line('advances', `DEMO, A${m}`, 'Athene', ANN, `AN${m}`, 2500), line('advances', `SAMPLE, B${m}`, 'Aetna', SUPP, `MS${m}`, 240)];
  for (let k = 0; k < m; k++) items.push(line('commission', `SAMPLE, B${k}`, 'Aetna', SUPP, `MS${k}`, 20));   // each Med Supp pays $20 a month from the month after
  book.push(rec(date, items));
}
const S = buildSummary(book, {}), scale = S.insights.focus.filter(f => /^Scale enrollments/.test(f.title));
eq(S.new_by_carrier[0].carrier, 'Athene', 'the annuities paid the most up front');
eq(scale.map(f => f.title), ['Scale enrollments with Aetna'], 'but the residual is built with Aetna');
// 12 Med Supps in the last 52 weeks x $240, each paying $20 x 12 = $240 a year: $2,880 a year (13 statements fall in the span when it starts on one)
ok(/\$(2,880|3,120) a year/.test(scale[0].body), scale[0].body);
eq(buildSummary(book.map(r => rec(r.date, r.items.filter(i => i.carrier === 'Athene'))), {}).insights.focus.filter(f => /^Scale/.test(f.title)), [], 'annuities alone: nothing said about building residual');

// ---- Off the open pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`samefigure: ${n} checks passed, the pages skipped (no browser)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data')).body), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
  const browser = await chromium.launch();
  const open = async recs => {
    const data = Object.assign({}, now, buildSummary(recs, {})), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    // the figure under a card's label on a page, as a number
    const card = (view, label) => p.evaluate(([view, label]) => { gotoView(view); const L = document.querySelector('.view.active').innerText.split('\n').map(s => s.trim()).filter(Boolean), i = L.findIndex(s => s.toLowerCase().startsWith(label.toLowerCase()));
      const hit = i < 0 ? null : L.slice(i + 1, i + 4).find(s => /^[-−]?\$[\d,.]+/.test(s)); return hit ? Number(hit.match(/[\d,.]+/)[0].replace(/,/g, '')) : `no "${label}" on ${view}`; }, [view, label]);
    return { p, data, card };
  };
  try {
    const { p, data, card } = await open(demo.recs), year = data.projections.current_year, whole = Math.round;
    const same = async (what, want, places) => { for (const [view, label] of places) eq(await card(view, label), whole(want), `${what} on ${view} ("${label}")`); };
    const net = data.years.find(y => y.year === year).net, annual = data.runrate.annual;
    ok(net > 1000 && annual > 1000, 'the made-up book has pay in it');
    // in January the newest statement is still last year's, and the card says the year instead of "YTD"
    const over = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric' }).format() > String(year);
    await p.evaluate(y => goalFor(y), year);   // Goals opens on the year we are in; the pages before it are about the newest year on file
    await same('net pay this year', net, [['overview', over ? `${year} net paid` : 'YTD net paid'], ['cat-money', 'Net paid'], ['cat-taxes', 'Net income'], ['goals', `${year} net so far`]]);
    await same('residual a year', annual, [['cat-outlook', 'Annual residual'], ['residuals', 'Residual a year'], ['value', 'Annualized residual'], ['projections', 'Residual now']]);
    await same('residual a month', annual / 12, [['cat-outlook', 'Monthly residual'], ['residuals', 'Residual a month']]);
    await same('the book’s value', data.value.book_value.mid, [['value', 'Book value (est.)'], ['value', 'Projected book value'], ['welcome', 'Your book of business']]);
    await same('where the year is heading', data.projections.net_annual, [['forecast', `Projected net for ${year}`]]);
    ok((await p.evaluate(() => { gotoView('taxes'); return document.querySelector('.view.active').innerText; })).includes('$' + whole(data.projections.net_annual).toLocaleString('en-US')), 'Taxes figures the year from the same net');

    // Ask your book says what the page it opens says
    const said = q => p.evaluate(q => { const a = askNow(q); return a && a.kind !== 'unsure' ? { kind: a.kind, value: a.value, head: a.head, line: a.line, rows: a.rows, view: a.view } : null; }, q), text = view => p.evaluate(v => { gotoView(v); return document.querySelector('.view.active').innerText.replace(/\s+/g, ' '); }, view);
    const agrees = async (q, view, label) => { const a = await said(q); ok(a && a.view === view, `answered: ${q}`); eq(whole(Math.abs(a.value)), await card(view, label), `"${q}" and ${view} ("${label}")`); return a; };
    await p.evaluate(() => { gotoView('projections'); proj.years = 1; renderProjections(); }); {   // the year ahead: Forecast's figure once the year before is over (Goals and the Income planner have the same), Projections' until then
      const q = `how much will i make in ${+year + 1}`, grown = await card('projections', `Projected net in ${+year + 1}`), F = await p.evaluate(() => fcAhead());
      if (F) { const a = await agrees(q, 'forecast', `${+year + 1} at your pace`); eq(a.value, F.pace, 'to the cent'); ok(a.rows[0].v && Math.abs(F.pace - F.mine - await p.evaluate(() => askAhead().residual)) < 0.01, 'its two parts'); ok((await p.evaluate(q => askNow(q).note, q)).includes(Math.round(grown).toLocaleString('en-US')), 'and what Projections makes of it with the growth'); eq(whole(F.pace), await p.evaluate(y => Math.round(goalFresh(y).pace), +year + 1), 'Goals has it too'); }
      else await agrees(q, 'projections', `Projected net in ${+year + 1}`); }
    await p.evaluate(y => { DATA.goals.config = { [y]: { net: 400000 } }; renderGoals(); }, year);
    const tax = await agrees('how much tax do i owe', 'taxes', 'Estimated total tax'), aside = await said('how much should i set aside for taxes');
    ok((await text('taxes')).toLowerCase().includes(`set aside ${aside.value}% of every commission check`), 'and what to set aside'); ok(tax.value > 0, 'there is tax to pay');
    await agrees('what is my goal', 'goals', `${year} goal (net)`); await agrees('how much profit did i make', 'expenses', 'True net profit'); await agrees('how much did my downline make me', 'downline', `${year} override`);
    await agrees('what is my monthly residual', 'residuals', 'Residual a month');
    ok((await text('convention')).includes((await said('how many points do i have')).value.toLocaleString('en-US')), 'convention points');
    ok((await text('residuals')).includes((await said('what percent of my income is residual')).head + ' of earnings'), 'the residual share');
    { const a = await said('how much am i owed'), one = a.rows.find(r => /missed or cut short/.test(r.l)), v = a.view === 'grow' ? Number(one.v.replace(/[$,]/g, '')) : a.value; ok(new RegExp('\\$' + whole(v).toLocaleString('en-US') + '\\b|' + v.toLocaleString('en-US')).test(await text('check')), 'what is missing or short'); }
    if (over) { const a = await said('how close am i to my goal'); ok(/% of it$/.test(a.head) && (await text('goals')).includes('$' + whole(a.value).toLocaleString('en-US')), `what the year that is over came short of: ${a.head}`); }
    else { const a = await said('how much do i need to make a week to hit my goal'), page = await text('goals'); ok(a.view === 'goals' && page.includes('$' + whole(a.value).toLocaleString('en-US') + '/w'), `a week to reach the goal: ${a.head}`); }
    // S corp or not: the card on Taxes and Ask, for both ways of being taxed, and worked out a second way from the tax itself
    for (const ent of ['sole', 'scorp']) { const r = await p.evaluate(ent => { gotoView('taxes'); const e = document.querySelector('#taxEntity'), was = e.value; e.value = ent; e.dispatchEvent(new Event('change', { bubbles: true })); const a = askNow('should i be an s corp'), I = taxInputs(), X = askTax(), T = taxSaved(), W = taxDefaults(), inc = Object.assign({}, I, { year: X.year, income: T.income != null ? +T.income : W.income, expenses: T.expenses != null ? +T.expenses : W.expenses }), mine = calcTax(Object.assign({}, inc, { entity: ent, salary: ent === 'scorp' ? (I.salary != null ? I.salary : Math.round(X.profit * 0.4)) : 0 })), oth = calcTax(Object.assign({}, inc, { entity: ent === 'scorp' ? 'sole' : 'scorp', salary: ent === 'scorp' ? 0 : Math.round(X.profit * 0.4) }));
        const o = { a, t: document.querySelector('#taxScorpNote').innerText, d: ent === 'scorp' ? oth.total - mine.total : mine.total - oth.total, ent: e.value, f: fmt0(a.value) }; e.value = was; e.dispatchEvent(new Event('change', { bubbles: true })); return o; }, ent);
      eq([r.ent, r.a.kind, r.a.view], [ent, 'scorp', 'taxes']); ok(Math.abs(r.a.value - r.d) <= 1, `${ent}: ${r.a.value}, ${r.d}`); ok(r.a.value > 1500 && r.t.includes(r.f) && r.a.head.includes(r.f.replace('$', '')), `${ent}: ${r.a.head} | ${r.t}`); }
    { const a = await p.evaluate(() => { const i = document.querySelector('#taxSaved'); gotoView('taxes'); i.value = 4321; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return askNow('how much have i saved for taxes'); }); eq(a.value, 4321, 'saved for taxes, as typed on Taxes'); }
    { const r = await p.evaluate(() => { gotoView('grow'); const k = [...document.querySelectorAll('#growKpis .kpi')].find(x => x.querySelector('.label').textContent === 'Owed to you'), a = askNow('how much am i owed'); return [a.view === 'grow' ? a.head.replace(/\..*/, '') : '', k.querySelector('.val').textContent, Math.round(a.value)]; }); ok(Math.abs(r[2] - Number(r[1].replace(/[^\d]/g, ''))) <= 1, `owed to you, as Grow has it: ${r}`); }
    { const a = await said('who needs a scope'), c = await said('how many scopes do i have'), page = await text('soa'); ok(new RegExp('Without one soon ' + a.value + '\\b', 'i').test(page) && a.view === 'soa', `scopes needed: ${a.head}`); eq(c.value, data.soa.totals.good, 'scopes that are good now'); }
    { const a = await said('how many reviews are left'); ok((await text('reviews')).includes(a.head + ' to go'), 'reviews left'); }
    { const a = await said('how many active policies do i have'); ok((await text('value')).includes(a.value.toLocaleString('en-US')), 'policies in force: ' + a.value); }
    { const a = await said('am i too dependent on one carrier'); ok((await text('scorecard')).includes(a.head), `the biggest carrier's share: ${a.head}`); }
    { const a = await said('am i being underpaid'); ok(a.value > 0 && (await text('rates')).includes('$' + whole(a.value).toLocaleString('en-US')), `under the usual rate: ${a.head}`); }
    { const a = await said("what's my commission rate at mutual of omaha"); ok((await text('rates')).includes(a.head), `a carrier's rate: ${a.head}`); }
    { const a = await said("who hasn't heard from me"); ok(a.value === data.touch.totals.quiet && (await text('touch')).includes(String(a.value)), `nothing in a year: ${a.value}`); }
    { const a = await said('what were my 1099 totals'); eq(whole(a.value), whole(data.tax_years.years.find(z => z.year === data.tax_years.default_year).by_carrier.reduce((t, c) => t + c.net, 0)), 'the 1099s add up to the carriers on Year-End'); ok((await text('yearend')).includes(a.rows[0].v), `a carrier's line there: ${a.rows[0].v}`); }
    { const a = await said('how did aep go'); ok((await text('season')).includes(a.value.toLocaleString('en-US')), `AEP: ${a.head}`); }

    // Book value's what-if
    const drag = (id, v) => p.evaluate(([id, v]) => { gotoView('value'); const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); return +e.value; }, [id, v]);
    const box = () => p.evaluate(() => document.getElementById('wiOut').innerText.replace(/\s+/g, ' ')), money = async () => Number((await box()).match(/\$([\d,]+)/)[1].replace(/,/g, ''));
    const mid = data.value.book_value.mid, base = await box(), S1 = await p.evaluate(() => ['wiResidual', 'wiRet', 'wiMult'].map(id => { const e = document.getElementById(id); return { id, v: +e.value, stops: (e.max - e.min) / e.step }; }));
    ok(/the same as today/.test(base), `untouched, it is today's value: ${base}`);
    for (const s of S1) ok(s.stops >= 40, `${s.id} moves in ${s.stops} steps`);
    eq(S1[0].v, whole(annual), 'the residual slider stands on your residual');
    const mult = await drag('wiMult', 350);
    ok(Math.abs(await money() - annual * mult / 100) <= 2 && new RegExp(`▲ \\$${whole(whole(annual) * mult / 100 - mid).toLocaleString('en-US')} vs today`).test(await box()), `a higher multiple is worth more than today: ${await box()}`);
    const more = await drag('wiResidual', whole(annual) + 3000);
    ok(more > annual + 1500 && more < annual + 4500, `a few thousand more a year can be picked: ${more}`);
    ok(Math.abs(await money() - more * mult / 100) <= 2, 'and is worth that times the multiple');
    // new statements: a slider nobody moved follows the new figure, one that was moved stays
    const after = await p.evaluate(() => { const V = DATA.value; V.base_retention = 0.77; V.residual_annual = 12000; initValueTools(V); return ['wiResidual', 'wiRet', 'wiMult'].map(id => +document.getElementById(id).value); });
    eq(after, [more, 77, mult], 'new figures move only the sliders left alone');

    // The planner says why it and Forecast differ, with both figures; and says nothing when they agree or speak of different years
    const plan = (net, year) => p.evaluate(([net, year]) => { gotoView('plan'); const m = document.getElementById('plKpis').innerText.match(/(20\d\d) in the plan\s*\$([\d,]+)/i);
      const has = Number(m[2].replace(/,/g, '')); Object.assign(DATA.projections, { current_year: Number(m[1]) + year, net_annual: has * net }); renderPlan();
      const li = [...document.querySelectorAll('.view.active li')].find(x => /Not the same as Forecast/.test(x.textContent)); return { li: li && li.textContent, plan: '$' + m[2], forecast: '$' + Math.round(has * net).toLocaleString('en-US') }; }, [net, year]);
    const far = await plan(1.6, 0); ok(far.li && far.li.includes(`to ${far.plan},`) && far.li.includes(`about ${far.forecast}:`), `far apart, both figures are said: ${JSON.stringify(far)}`);
    eq((await plan(1.02, 0)).li, undefined, 'about the same: not said'); eq((await plan(1.6, -1)).li, undefined, 'another year: not said');

    // Comparison: the change and the average are of whole periods, so a year two weeks old doesn't read as a 97% drop
    const cmpOn = (dim, series) => p.evaluate(([dim, series]) => { const was = DATA.series, from = [RANGE_START, RANGE_END]; RANGE_START = RANGE_END = null; DATA.series = series; cmp.dim = dim; cmp.metrics = ['net']; gotoView('compare'); renderComparison(); const t = document.getElementById('cmpStats').innerText.replace(/\s+/g, ' '); DATA.series = was; [RANGE_START, RANGE_END] = from; return t; }, [dim, series]);
    const weeks = (a, b, net) => { const L = []; for (let t = Date.parse(a); t <= Date.parse(b); t += 7 * 864e5) { const date = new Date(t).toISOString().slice(0, 10); L.push({ date, net: net(date), advances: 0, residual: 0, chargebacks: 0, bonus: 0 }); } return L; };
    const byYear = { 2024: 100, 2025: 200, 2026: 300, 2027: 300 }, S4 = weeks('2024-10-02', '2027-01-13', d => byYear[d.slice(0, 4)]);   // Wednesdays: 53 in 2025 (Jan 1 to Dec 31), 52 in 2026, 2 in 2027
    let c = await cmpOn('year', S4); ok(c.includes('+47% 2025 $10,600 → 2026 $15,600') && c.includes('$13,100 per full year') && /across 4 years/.test(c), c);
    c = await cmpOn('year', S4.filter(x => x.date < '2026-06-01')); ok(/— needs two full years to compare/.test(c) && c.includes('$10,600 per full year'), c);
    c = await cmpOn('month', S4.filter(x => x.date > '2026-10-31')); ok(c.includes("Nov '26 $1,200 → Dec '26 $1,500"), c);

    // Convention: points are counted, not dollars; Medicare Advantage is the gold bar the note speaks of; each graph names whose production it is;
    // the checklist says what the list below it shows; a long list comes a page at a time and nothing is lost
    const V = data.convention, cv = await p.evaluate(() => { gotoView('convention'); const rows = [...document.querySelectorAll('#convFamTable tbody tr')], y = id => document.getElementById(id).getBoundingClientRect().top;
      return { rows: rows.map(r => { const c = [...r.cells], i = r.querySelector('.conv-bar i'); return [c[1].innerText.trim(), c[2].innerText.trim(), c[3].innerText.trim(), Math.round(i.offsetWidth / i.parentNode.clientWidth * 100), getComputedStyle(i).backgroundColor]; }), order: ['convTarget', 'convSimCard', 'convPersonalChart', 'convFamTable', 'convRules', 'convPolTable'].map(y),
        steps: [...document.querySelectorAll('.conv-step')].map(s => s.innerText.replace(/\s+/g, ' ')), fold: document.getElementById('convRules').open, sum: document.getElementById('convRulesSum').textContent, said: [charts.convPersonal, charts.convDownline].map(c => c.data.datasets[0].label), check: document.querySelector('#convChecklist').innerText }; });
    const num = s => Number(s.replace(/[^\d.]/g, '')); eq(cv.rows.map(r => num(r[1])), V.by_family.map(f => Math.round(f.points)), 'the points of each family'); ok(!cv.rows.some(r => /\$/.test(r.join())), 'points, not dollars');
    ok(cv.rows.every((r, i) => num(r[2]) === Math.round(V.by_family[i].points / V.points * 100) && Math.abs(r[3] - num(r[2])) <= 3), `each bar is as long as its share: ${JSON.stringify(cv.rows)}`);
    ok(V.by_family.some(f => f.ma) && V.by_family.some(f => !f.ma) && cv.rows.every((r, i) => (r[4] === 'rgb(192, 135, 47)') === !!V.by_family[i].ma), `only Medicare Advantage is gold: ${JSON.stringify(cv.rows)}`);
    eq(cv.order, cv.order.slice().sort((a, b) => a - b), 'where you stand, what it takes, then the graphs; settings and the list last');
    // no level picked: every level that asks for your own production, with how far your points go; picked: that level's own bars
    const need = [...new Set(V.levels.filter(l => l.personal).map(l => l.personal))]; eq(cv.steps.length, need.length, 'each target once'); ok(need.every((n, i) => cv.steps[i].includes(`${n.toLocaleString('en-US')} pts`) && cv.steps[i].endsWith(Math.floor(V.personal_points / n * 100) + '%')), cv.steps.join(' | ')); ok(/^Level 1 275,000 pts/.test(cv.steps[0]) && /^Levels 2 and 2\.5 /.test(cv.steps[1]), cv.steps.slice(0, 2).join(' | '));
    eq([cv.fold, cv.sum], [false, 'Paid under your own name · same dates as the ASB dashboard'], 'settings are folded to what is in them');
    const at3 = await p.evaluate(() => { const was = DATA.convention.level; DATA.convention.level = 3; renderConvention(); const r = { steps: document.querySelectorAll('.conv-step').length, t: document.getElementById('convTarget').innerText }; DATA.convention.level = was; renderConvention(); return r; }); ok(!at3.steps && /Personal production — Level 3/.test(at3.t) && at3.t.includes('/ 360,000 pts'), at3.t);
    eq(cv.said, ['Your production', 'You and your downline'], 'whose production each graph shows');
    const repl = V.policies.filter(x => x.auto_replacement && x.excluded).length; ok(repl > 1 && cv.check.includes(`${repl} replacements are already left out`), cv.check);
    const paged = await p.evaluate(() => { const rows = () => document.querySelectorAll('#convPolTable tbody tr').length, bar = () => document.getElementById('convMoreBar').innerText, out = [];
      convLimit = 10; renderConvention(); out.push(rows(), /Showing 10 of/.test(bar())); tableAll('conv'); out.push(rows(), /more/.test(bar())); convLimit = TABLE_PAGE; renderConvention(); return out; });
    eq(paged, [10, true, V.policies.length, false], 'the list of policies a page at a time, then all of it');

    // Downline: the agent whose name is on the statements is never their own downline, even listed as the writer at 100
    const own = buildSummary(demo.recs.map(r => ({ ...r, holder: 'Demo Agent', items: r.items.map(i => (i.agents && i.agents.length ? i : { ...i, agents: [{ name: 'DEMO AGENT', level: 100 }] })) })), {}).downline;
    eq(own.agents.map(a => a.name), ['Riley Demo'], 'your downline is Riley, not you');

    // Statements that print no year-to-date total: nothing to compare, so no made-up gap the size of the year
    ok(data.audit.reconciliation.every(r => !r.printed_latest && !r.printed_ytd), 'the made-up statements print none');
    const audit = await p.evaluate(() => { gotoView('audit'); document.querySelector('#audReconTable tbody tr').click(); return { top: document.querySelector('#audKpis').innerText, row: document.querySelector('#audReconTable tbody tr').innerText, why: document.getElementById('audReconDetail').innerText }; });
    ok(!/\$/.test(audit.top.split(/off-sequence/i)[0]) && /no year-to-date printed/.test(audit.top), audit.top); ok(/not printed/.test(audit.row), audit.row); ok(/nothing to check/.test(audit.why), audit.why);
    await p.context().close();
    let run = 0; const y0 = demo.recs[demo.recs.length - 1].year, withYtd = demo.recs.map(r => (r.year === y0 ? { ...r, ytd_total: Math.round((run += r.pay_period_net) * 100) / 100 - 500 } : r)), B = await open(withYtd);
    ok(/Reconciliation gap\s*\$500/i.test(await B.p.evaluate(() => { gotoView('audit'); return document.querySelector('#audKpis').innerText; })), 'a printed total $500 short still shows as a $500 gap');
  } finally { await browser.close(); }
  console.log(`samefigure: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
