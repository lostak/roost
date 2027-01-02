'use strict';
// A year's goal in one tap, from your own book, and the new policies a goal takes once the residual has paid (the GOAL HELP block).
// First by hand; then the real app, on a computer and a phone: the three goals against the Income planner, one press against what is
// saved, and the applications on the Goals page against the statements. The same file in Roost and HiStak. Run: node test/goalhelp.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), Plan = require('../plan.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).map(t => (t.match(/\/\/ =+ GOAL HELP =+[\s\S]*?\/\/ =+ GOAL HELP end =+/) || [])[0]).find(Boolean);
ok(src, 'the block is on the page');
const at = DATA => new Function('DATA', src.slice(0, src.indexOf('const goalOne=')) + ';return { goalPicks, goalToWrite };')(DATA);

// --- what is left to write: half a year gone, $20,000 a year of residual, $500 an application
const c = { year: 2026, goal: 80000, ytdNet: 30000, ytdNew: 20000, ytdRes: 10000, ytdEnr: 40, di: { frac: 0.5, over: false } };
eq(at({ projections: { current_year: 2026, residual_annual: 20000 } }).goalToWrite(c), { avg: 500, left: 50000, resLeft: 10000, resYear: 20000, write: 40000, apps: 80 }, '50,000 to go, 10,000 of it residual: 40,000 at 500 is 80, not 100');
eq(at({ projections: { current_year: 2027, residual_annual: 99999 } }).goalToWrite(c).resLeft, 10000, 'another year on the page: its own residual, as it came');
eq(at({}).goalToWrite({ ...c, goal: 39000 }).apps, 0, 'residual covers it: none to write'); eq(at({}).goalToWrite({ ...c, ytdEnr: 0 }).apps, null, 'none written yet: no figure');
eq(at({}).goalToWrite({ ...c, ended: true }).apps, 100, 'a year that is over gets no more residual'); eq(at({}).goalToWrite({ ...c, di: { frac: 0.9, over: true } }).resLeft, 0, 'nor one past December');

// --- a year with no statement yet: the planner's figure at your pace, what the book brings by itself, and the policies a goal takes
{ const Pl = { paceScenario: B => ({ n: { ma: B.fams[0].pace } }), project: (B, S, o) => { const m = Array.from({ length: 12 }, () => ({ year: 2027, written: S.n.ma || 0 })); return { months: m, goal: { projected: o.goal.ytd + 12000 + 12 * 100 * (S.n.ma || 0) * 10 } }; } };
  const D = { statement_count: 9, goals: { years: [2026, 2027] }, projections: { current_year: 2026, net_annual: 9e9, residual_annual: 9e9 }, plan: { start: '2027-01', fams: [{ k: 'ma', pace: 4 }] }, series: [{ year: 2026, date: '2026-12-30', net: 20000 }] };
  const E = D => new Function('DATA', 'window', "const fmt0=v=>'$'+Math.round(v).toLocaleString('en-US');const goalOne=n=>Math.round(n*10)/10+' new policies';" + src.slice(0, src.indexOf('const goalOne=')) + ';return { goalFresh, goalToWrite, goalFreshTiles, goalFreshSaid };')(D, { IncomePlan: Pl }), F = E(D).goalFresh(2027);
  eq(F, { year: 2027, now: 4, ytd: 0, pace: 60000, mine: 48000, more: 48000, months: 12, apps: 48 }, '12,000 from the book and 48,000 from four a month'); eq([E(D).goalFresh(2026), E(D).goalFresh(2028), E({ ...D, series: D.series.concat({ year: 2027, date: '2027-01-06', net: 1 }) }).goalFresh(2027), E(null).goalFresh(2027)], [null, null, null, null], 'not a year with statements, nor one further off, nor once the first is in');
  const C = { year: 2027, goal: 72000, ytdNet: 0, ytdNew: 0, ytdRes: 0, ytdEnr: 0, di: { frac: 1 / 365, over: false } };
  eq(E(D).goalToWrite(C), { avg: 1000, left: 72000, resLeft: 12000, resYear: 12000, write: 60000, apps: 60 }, '60 new policies at 1,000 each, not last year\'s residual'); eq(E(D).goalToWrite({ ...C, goal: 9000 }).apps, 0, 'the book covers it');
  eq(E(D).goalFreshTiles(2027, 72000, F).map(k => [k.l, k.v]), [['At your pace', '$60,000'], ['From your policies', '$12,000'], ['From new ones', '$48,000']], 'the tiles'); ok(/short by \$12,000; no 2027/.test(E(D).goalFreshTiles(2027, 72000, F)[0].s) && /over by \$5,000/.test(E(D).goalFreshTiles(2027, 55000, F)[0].s), 'against the goal');
  const S = E(D).goalFreshSaid(2027, 72000, F), T = E(D).goalFreshSaid(2027, 42000, F); ok(/short of the goal. It takes <b>5 new policies<\/b> a month in place of 4\./.test(S.todo[0][1]), 'five a month in place of four: ' + S.todo[0][1]); ok(T.todo[0][0] === 'Goal in reach' && /<b>2.5 new policies<\/b> a month would reach it/.test(T.todo[0][1]), 'and 2.5 would do for a smaller one: ' + T.todo[0][1]); ok(/17% of the goal/.test(S.work[0][1]), 'the book is 17% of it'); }

// --- the three goals, on a planner that pays 100 a policy a month and 1,000 a month by itself
const fake = { paceScenario: B => ({ n: { ma: B.fams[0].pace } }), project: (B, S, o) => { const m = Array.from({ length: 12 }, (_, i) => ({ year: i < 11 ? 2027 : 2028, written: S.n.ma || 0 })); return { months: m, goal: { projected: o.goal.ytd + 11000 + 11 * 1000 * (S.n.ma || 0) } }; } };
const book = { statement_count: 9, goals: { years: [2026, 2027] }, plan: { start: '2027-02', fams: [{ k: 'ma', pace: 4 }] }, series: [{ year: 2026, date: '2026-01-07', net: 20000 }, { year: 2026, date: '2026-06-01', net: 30000 }, { year: 2027, date: '2027-01-08', net: 2000 }] };
const g = at(book).goalPicks(book, {}, fake);
eq([g.year, g.now, g.ytd, g.pace, g.last], [2027, 4, 2000, 57000, 50000], 'the planner\'s year, with what January already paid');
eq(g.picks.map(p => [p.net, Math.round(p.month * 100) / 100, p.vs]), [[57000, 4, 14], [63000, 4.55, 26], [72000, 5.36, 44]], 'pace, a tenth and a quarter more: 6,000 more is 6,000 / 44,000 of the four a month');
// November: with little of the year left a tenth more in dollars takes many times the sales, so the steps are in sales: 4 a month bring 4,000 in the month left
{ const late = { ...fake, project: (B, S, o) => ({ months: Array.from({ length: 12 }, (_, i) => ({ year: i < 1 ? 2027 : 2028, written: S.n.ma || 0 })), goal: { projected: o.goal.ytd + 55000 + 1000 * (S.n.ma || 0) } }) }, l = at(book).goalPicks(book, {}, late); eq(l.picks.map(p => [p.title, p.net, p.month]), [['Keep your pace', 61000, 4], ['Half again as many', 63000, 6], ['Twice as many', 65000, 8]], 'half again as many and twice as many');
  ok(l.picks.every(p => p.month <= 3 * l.now), 'nobody is asked for a hundred a month'); }
eq([at(book).goalPicks(book, { 2027: { net: 1 } }, fake), at(book).goalPicks(book, { 2026: { net: 1 } }, fake).year], [null, 2027], 'a goal set: nothing to pick; last year\'s goal is not this year\'s');
eq(at(book).goalPicks({ ...book, series: book.series.slice(1) }, {}, fake).picks.map(p => p.vs), [null, null, null], 'a year on file only from June is not compared with');
for (const [o, m] of [[{ plan: { start: '2027-02', fams: [{ k: 'ma', pace: 0 }] } }, 'nothing written lately'], [{ plan: null }, 'no planner'], [{ statement_count: 0 }, 'an empty book'], [{ goals: { years: [2026] } }, 'a year that cannot be set yet']]) eq(at(book).goalPicks({ ...book, ...o }, {}, fake), null, m);

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`goalhelp: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const browser = await chromium.launch(); try {
    for (const [w, h] of [[1366, 900], [360, 740]]) {
      const phone = w < 641, px = `${w} px: `, ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block' });
      await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); });
      const ready = () => p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      await p.goto(A.HOME); await ready(); await p.evaluate(() => gotoView('goals')); await p.waitForTimeout(150);
      const money = s => Number(s.replace(/[$,]/g, '')), press = s => phone ? p.locator(s).tap() : p.locator(s).click();
      const see = await p.evaluate(() => ({ year: Number(String(DATA.plan.start).slice(0, 4)), H: innerHeight, fits: document.documentElement.scrollWidth <= innerWidth, picks: [...document.querySelectorAll('.gs-pick')].map(b => { const r = b.getBoundingClientRect(); return { net: b.querySelector('b').textContent, t: b.textContent, h: r.height, l: r.left, r: r.right, b: r.bottom }; }),
        plan: DATA.plan, series: DATA.series.map(s => ({ year: s.year, date: s.date, net: s.net })) }));
      ok(see.picks.length === 3 && see.fits && see.picks.every(b => b.l >= 0 && b.r <= w && b.h >= 44), px + 'three to pick from, inside the screen'); ok(see.picks[0].b < see.H, px + 'the first without scrolling');
      const ytd = see.series.filter(s => s.year === see.year && s.date < see.plan.start).reduce((t, s) => t + s.net, 0), S = Plan.paceScenario(see.plan), run = (k, net) => Plan.project(see.plan, { ...S, n: Object.fromEntries(Object.entries(S.n).map(([f, v]) => [f, v * k])) }, { goal: { year: see.year, net, ytd } });
      const base = run(1, 1), now = base.months.filter(m => m.year === see.year).reduce((t, m, i, l) => t + m.written / l.length, 0), nets = see.picks.map(b => money(b.net));
      ok(nets[0] <= base.goal.projected && base.goal.projected - nets[0] < 1000, px + 'the first is what the Income planner expects at your pace');
      eq(nets.slice(1), [1.1, 1.25].map(k => Math.ceil(base.goal.projected * k / 1000) * 1000), px + 'the others 10% and 25% more');
      const twice = run(2, 1).goal.projected - base.goal.projected;   // as many again bring this much (whole doubles: the planner rounds each line to a tenth of a policy)
      for (const i of [1, 2]) { const said = Number(see.picks[i].t.match(/([\d.]+) new polic/)[1]), need = now * (1 + (nets[i] - base.goal.projected) / twice); ok(Math.abs(said - need) <= 0.11, `${px}${said} a month for ${nets[i]} (${need.toFixed(2)} by the planner)`); }
      const whole = see.series.some(s => s.date < `${see.year - 1}-02-15`), paid = see.series.filter(s => s.year === see.year - 1).reduce((t, s) => t + s.net, 0); see.picks.forEach((b, i) => { const m = b.t.match(/(\d+)% (over|under)/); ok(!whole || !paid ? !m && !/the same as/.test(b.t) : m ? (m[2] === 'over' ? 1 : -1) * m[1] === Math.round((nets[i] / paid - 1) * 100) : /the same as/.test(b.t), px + 'against what last year paid: ' + b.t + ' ' + paid); });
      // one press: set, saved, the card gone, and the planner knows it
      await press('.gs-pick >> nth=1'); await p.waitForFunction(y => Object.keys(kept('Goals')).length === 0 && Number((DATA.goals.config[y] || {}).net) > 0, see.year);
      eq(await p.evaluate(() => [document.getElementById('goalStart').hidden, Number(document.getElementById('goalYear').value), Number(document.getElementById('goalInput').value)]), [true, see.year, nets[1]], px + 'the goal is set, for that year');
      await p.reload(); await ready(); eq(await p.evaluate(y => { gotoView('goals'); return [Number((DATA.goals.config[y] || {}).net), document.getElementById('goalStart').hidden]; }, see.year), [nets[1], true], px + 'and still there after a reload');
      // that year has no statement: every figure on Goals is Forecast's, in every scenario and on every scale; nothing draws a line of zeros
      const fr = await p.evaluate(y => { const keep = DATA.series; DATA.series = DATA.series.filter(s => s.year !== y); const A = paceAhead(DATA, window.IncomePlan); gotoView('goals'); GOAL_YEAR = y; const out = { A, goal: Number(DATA.goals.config[y].net), runs: [] };
        for (const mode of ['pace', 'residual', 'apps']) for (const g of ['week', 'month', 'quarter']) { goalTrajMode = mode; goalTrajGrain = g; renderGoals(); const d = charts.goalTraj.data.datasets; out.runs.push({ mode, g, labels: d.map(x => x.label), first: d[0].data[0], last: d[0].data[d[0].data.length - 1], need: (d.find(x => /^Needed/.test(x.label)) || { data: [] }).data.slice(-1)[0], hint: document.getElementById('goalTrajHint').textContent }); }
        goalTrajMode = 'pace'; goalTrajGrain = 'month'; renderGoals(); const V = document.getElementById('view-goals'), seen = e => !!e && e.offsetHeight > 0; out.empty = ['goalPaceChart', 'goalCumChart', 'goalDriverChart', 'goalDriverTable', 'goalBreakdown'].filter(i => seen(document.getElementById(i))); out.tile = [...document.querySelectorAll('#goalKpis .kpi')].map(k => k.textContent.replace(/\s+/g, ' ')).find(t => /At your pace/.test(t)) || ''; out.said = document.getElementById('goalToDo').textContent; out.line = document.getElementById('goalFreshLine').textContent; out.zero = /\$0\/week|about \$0/.test(V.innerText);
        const see = document.querySelector('[data-goal-see]'); out.see = see ? Number(see.dataset.goalSee) : 0; if (see) see.click(); out.after = [GOAL_YEAR, seen(document.getElementById('goalPaceChart')), document.getElementById('goalFreshLine').hidden]; DATA.series = keep; GOAL_YEAR = y; renderGoals(); return out; }, see.year);
      const $ = v => '$' + Math.round(v).toLocaleString('en-US'), book0 = fr.A.pace - fr.A.mine, per = fr.A.mine / fr.A.apps, takes = Math.max(0, fr.goal - book0) / per;
      for (const r of fr.runs) { const end = r.mode === 'pace' ? fr.A.pace : r.mode === 'residual' ? book0 : fr.A.apps; ok(Math.abs(r.last - end) <= 1 && r.first > 0 && r.first < r.last, `${px}${r.mode} by ${r.g}: December is ${Math.round(end)}, not ${r.last}`); ok(!r.labels.some(l => /^Actual|written/.test(l)) && (r.mode !== 'apps' || Math.abs(r.need - takes) <= 1), `${px}${r.mode} by ${r.g}: ${r.labels}, ${r.need} of ${takes}`); }
      ok(fr.runs[0].hint.includes(`comes to about ${$(fr.A.pace)}, as on Forecast: ${$(book0)} from`), px + 'and says so: ' + fr.runs[0].hint); eq(fr.empty, [], px + 'no empty graphs'); ok(fr.tile.includes($(fr.A.pace)) && !fr.zero, px + 'the tile: ' + fr.tile); ok(fr.said.includes($(Math.abs(fr.A.pace - fr.goal))), px + 'what it takes: ' + fr.said);
      const before = Math.max(...see.series.filter(s => s.year < see.year).map(s => s.year)); ok(fr.see === before && fr.line.includes(`first ${see.year} statement`), px + 'the year before is a tap away'); eq(fr.after, [before, true, true], px + 'and opens with its graphs');
      const ny = await p.evaluate(() => { const y = DATA.goals.current_year, was = DATA.goals.config[y]; DATA.goals.config[y] = { net: 90000 }; GOAL_YEAR = y; renderGoals(); const t = document.getElementById('goalBreakdown').textContent; if (was) DATA.goals.config[y] = was; else delete DATA.goals.config[y]; return t; }); ok(/Apps/.test(ny) && !/NaN|undefined/.test(ny), px + 'the pace table has figures: ' + ny);
      await p.evaluate(() => gotoView('plan')); await p.waitForTimeout(150); ok((await p.evaluate(() => document.getElementById('plGoalTitle').textContent)).includes(see.picks[1].net), px + 'the Income planner works toward it');
      // the applications a goal takes, on the newest year with statements, as if the year were half over
      const half = await p.evaluate(() => { const y = DATA.goals.current_year, rows = DATA.series.filter(s => s.year === y && s.date <= y + '-06-30'), sum = k => rows.reduce((t, r) => t + (r[k] || 0), 0), di = { frac: 0.5, over: false, weeksLeft: 26, elapsed: 182 }, goal = Math.round(sum('net') * 3), c = { year: y, goal, rows, ytdNet: sum('net'), ytdNew: sum('advances'), ytdRes: sum('residual'), ytdEnr: sum('enrollments'), di, asOf: rows[rows.length - 1].date, gap: goal - sum('net'), projected: 0, ended: false };
        renderGoalBreakdown(c); return { c: { ...c, rows: 0 }, res: DATA.projections.residual_annual, text: document.getElementById('goalAppsAnalysis').textContent, apps: goalBreakdownRows(c).map(r => r.apps) }; });
      const { c: C, res } = half, avg = C.ytdNew / C.ytdEnr, need = Math.ceil((C.goal - C.ytdNet - res / 2) / avg);
      ok(half.text.includes(`about ${need} more applications`) && half.text.includes('$' + Math.round(res / 2).toLocaleString('en-US') + ' of it by year-end'), `${px}the residual first, then ${need} applications: ${half.text}`);
      eq(half.apps, [1, 4, 12, 52].map(k => Math.ceil((C.goal - C.ytdRes - res / 2) / k / avg)), px + 'the table counts the same way');
      await p.evaluate(async y => { await fetch('/api/goals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ year: y, net: '' }) }); }, see.year);
      eq(errors, [], px + 'no error on the page'); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`goalhelp: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
