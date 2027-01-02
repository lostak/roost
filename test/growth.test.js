'use strict';
// Your book, month by month (growth.js): what was in force at each month end, what joined, what left. Policies worked out by hand,
// then the sample book against itself cut off at each month end, then Search and the card on Book on a computer and a phone.
// The same file in Roost and HiStak. Synthetic records only.
const assert = require('assert');
const { build, active } = require('../growth.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, ok = (v, m) => { assert.ok(v, m); n++; };
const pol = (client, family, first_written, x) => ({ client, family, first_written, status: 'Yes', last_residual: null, ...x }), lag = { 'Med Supp': 60 };
const on = (x, d) => active(x, d, lag);

// one policy, day by day
const S1 = pol('DEMO, ANA', 'Med Supp', '2025-01-10');
eq(['2025-01-09', '2025-02-28', '2025-03-10', '2025-03-11', '2026-12-31'].map(d => on(S1, d)), [false, false, false, true, true], 'a Med Supp policy counts once its residual is due, 60 days after the sale');
const MA = pol('DEMO, ANA', 'Medicare Advantage', '2025-02-05');
eq(['2025-02-04', '2025-02-05', '2026-06-30'].map(d => on(MA, d)), [false, true, true], 'a Medicare Advantage plan counts from the sale');
const ended = { ...S1, status: 'No', last_residual: '2026-05-20' };
eq(['2026-04-30', '2026-05-19', '2026-05-20', '2026-06-30'].map(d => on(ended, d)), [true, true, false, false], 'until its last residual');
eq(['2025-07-31', '2025-08-31'].map(d => on({ ...ended, gone: '2025-08-14' }, d)), [true, false], 'or until its commission was taken back');
eq(['2025-12-31', '2026-01-31'].map(d => on({ ...MA, status: 'No' }, d)), [true, false], 'a Medicare plan that never paid a residual: until the January it was due');
eq(['2025-12-31', '2026-12-31', '2027-01-31'].map(d => on({ ...MA, status: 'No', first_written: '2025-11-05' }, d)), [true, true, false], 'sold in the fall: the January after next');
eq(['2025-01-31', '2026-05-31'].map(d => on({ ...ended, first_written: null }, d)), [true, false], 'sold before the first statement: there from the beginning');
eq(on({ ...S1, status: 'No Residual' }, '2026-06-30'), false, 'one that never paid a residual is not in force'); eq(on({ ...S1, status: 'No Residual', unpaid: true }, '2026-06-30'), true, 'unless the client has it and the carrier stopped paying');

// a small book, counted by hand
const book = [
  pol('DEMO, ANA', 'Med Supp', null), pol('DEMO, ANA', 'Part D (PDP)', '2026-02-11'),
  pol('SAMPLE, BOB', 'Med Supp', '2026-01-07', { status: 'No', last_residual: '2026-04-08' }),
  pol('TESTER, CAL', 'Medicare Advantage', '2026-01-21', { status: 'No', last_residual: '2026-03-18', moved: true }), pol('TESTER, CAL', 'Medicare Advantage', '2026-03-25')];
const B = build(book, { first: '2026-01-07', last: '2026-05-20', lag });
eq(B.months.map(r => [r.ym, r.to, r.policies, r.clients, r.joined, r.lost, r.moved]), [
  ['2026-01', '2026-01-31', 2, 2, 0, 0, 0], ['2026-02', '2026-02-28', 3, 2, 1, 0, 0], ['2026-03', '2026-03-31', 4, 3, 2, 0, 1], ['2026-04', '2026-04-30', 3, 2, 0, 1, 0], ['2026-05', '2026-05-20', 3, 2, 0, 0, 0]], 'five months by hand');
eq(B.lines, { 'Medicare Advantage': { p: [1, 1, 1, 1, 1], c: [1, 1, 1, 1, 1], j: [0, 0, 1, 0, 0], l: [0, 0, 0, 0, 0], m: [0, 0, 1, 0, 0], y: [0, 0, 0, 0, 0] }, 'Med Supp': { p: [1, 1, 2, 1, 1], c: [1, 1, 2, 1, 1], j: [0, 0, 1, 0, 0], l: [0, 0, 0, 1, 0], m: [0, 0, 0, 0, 0], y: [0, 0, 0, 0, 0] }, 'Part D (PDP)': { p: [0, 1, 1, 1, 1], c: [0, 1, 1, 1, 1], j: [0, 1, 0, 0, 0], l: [0, 0, 0, 0, 0], m: [0, 0, 0, 0, 0], y: [0, 0, 0, 0, 0] } }, 'by line of business');
eq([Object.keys(B.carriers), B.carriers.Other.p, B.carriers.Other.c], [['Other'], B.months.map(r => r.policies), B.months.map(r => r.clients)], 'by carrier, here none named'); eq(B.year, null, 'no year yet');
{ // what it pays: a policy from its first residual on, brought to what the statements of the time say, each line its part
  const P = [pol('DEMO, ANA', 'Med Supp', null, { carrier: 'A', from: '2025-11-05', year: 300 }), pol('SAMPLE, BOB', 'Medicare Advantage', '2026-01-07', { carrier: 'B', from: '2026-03-04', year: 100 })], o = { first: '2026-01-07', last: '2026-04-15', lag };
  const R = build(P, o), S = build(P, { ...o, pays: d => (d < '2026-03-01' ? 280 : 440) }); eq(R.months.map(r => r.pays), [300, 300, 400, 400], 'as they pay'); eq(S.months.map(r => r.pays), [280, 280, 440, 440], 'as the statements say');
  eq([S.lines['Med Supp'].y, S.lines['Medicare Advantage'].y, S.carriers.B.y], [[280, 280, 330, 330], [0, 0, 110, 110], [0, 0, 110, 110]], 'and each part of it'); }
eq(build([], { first: '2026-01-07', last: '2026-02-07' }).months.map(r => r.policies), [0, 0], 'an empty book'); eq(build(book, {}).months, [], 'no statements'); eq(build(null, null), { months: [], year: null, lines: {}, carriers: {} }, 'nothing at all');
eq(build(book, { first: '2000-01-01', last: '2026-05-20' }).months.length, 121, 'ten years at most');
const two = build(book, { first: '2025-01-08', last: '2026-05-20', lag }); eq(two.year, { from: '2025-05-31', policies: 3, clients: 2, was: 1, had: 1, joined: 4, lost: 1, moved: 1 }, 'the last twelve months');

const L0 = () => M[M.length - 1];
// the sample book: the sums hold, the last month is the book as the other pages show it, and a book cut off at a month end says about
// what the whole one says of that day (a little more: a policy that just stopped paying is not known to be gone for a few months)
// Next to the country: who was there a year ago, and who of them has left since
{
  const G = require('../growth.js'), last = '2026-12-30', one = (k, line, o) => ({ client: 'C' + k, carrier: 'A', family: line, status: 'Yes', first_written: '2025-03-01', ...o }), gone = o => ({ status: 'No', last_residual: '2026-06-10', ...o }), opt = { first: '2024-01-01', last };
  const book = (line, n, outs) => Array.from({ length: n }, (x, k) => one(k, line, outs[k] || {})), at = (line, n, outs, o) => G.usual(book(line, n, outs), { ...opt, ...o })[0];
  const few = at('Medicare Advantage', 9, []); assert.deepStrictEqual([few.had, few.left, few.how], [9, 0, 'few']);
  const r = at('Medicare Advantage', 100, [gone(), gone(), gone({ moved: true, into: 'B' }), gone({ moved: true, into: 'A' }), gone({ passed: true }), { first_written: '2026-02-01' }, gone({ last_residual: '2025-11-01' })]);
  assert.deepStrictEqual([r.had, r.left, r.rate, r.how], [98, 3, 3, 'better'], 'another company counts, another plan of the same one or a death does not; sold since, or gone before, is no part of it');
  const m = at('Med Supp', 100, [gone({ passed: true }), gone({ moved: true, into: 'A' })]); assert.deepStrictEqual([m.had, m.left], [100, 1], 'a death ends a supplement, as the survey counts it');
  assert.deepStrictEqual(at('Part D (PDP)', 100, [gone({ moved: true, into: 'A' })]).left, 1, 'another drug plan of the same company is a change there');
  const many = k => at('Med Supp', 100, Array.from({ length: k }, () => gone())).how; assert.deepStrictEqual([many(2), many(8), many(11), many(14), many(25)], ['better', 'same', 'same', 'same', 'worse'], 'a few more or less is chance');
  assert.deepStrictEqual(G.usual(book('Med Supp', 50, []), { first: '2026-02-01', last }), [], 'less than a year'); assert.deepStrictEqual(G.usual(book('Life / Final Expense', 50, []), opt), [], 'nobody has counted it');
  for (const u of Object.values(G.USUAL)) assert.ok(u.rate > 0 && u.rate < 100 && /^https:\/\/(?:www\.)?(?:pmc\.ncbi\.nlm\.nih\.gov|genre\.com|kff\.org)\//.test(u.url) && u.who && u.what);
  // the sample book, counted from its clients: nobody is left out or counted twice
  const S = require('../samplebook.js').sample('2027-01-04'), then = '2025-12-30'; for (const r of S.usual) { const g = S.growth.lines[r.line], k = g.p.length - 13; assert.ok(r.had <= g.p[k] && r.had >= g.p[k] - 4, `${r.line}: ${r.had} then, ${g.p[k]} on Book`); assert.ok(r.left <= g.l.slice(-12).reduce((a, b) => a + b, 0) + g.m.slice(-12).reduce((a, b) => a + b, 0), r.line); }
}
const { buildSummary } = require('../aggregate.js'), Sample = require('../samplebook.js'), TODAY = (process.env.BOOK_TEST_DAY || new Date().toISOString()).slice(0, 10), D = Sample.sample(TODAY), M = D.growth.months;
ok(M.length > 20, `${M.length} months`);
M.forEach((r, i) => { if (i) eq(M[i - 1].policies + r.joined - r.lost - r.moved, r.policies, `${r.ym}: what was there, plus what joined, less what left`); for (const k of ['lines', 'carriers']) for (const [a, b] of [['p', 'policies'], ['j', 'joined'], ['l', 'lost'], ['m', 'moved']]) eq(Object.values(D.growth[k]).reduce((t, x) => t + x[a][i], 0), r[b], `${r.ym}: ${b} by ${k} add up`); ok(r.clients <= r.policies && r.clients > 0, r.ym); });
eq(M[M.length - 1].policies, D.value.inforce_policies, 'the same number as "Active policies" on Book');
const live = D.clients.list.flatMap(c => c.detail.map(p => ({ ...p, client: c.client }))).filter(p => p.status === 'Yes' || p.unpaid); eq([M[M.length - 1].policies, M[M.length - 1].clients], [live.length, new Set(live.map(p => p.client)).size], 'the same as on Clients');
eq(D.growth.year.was + D.growth.year.joined - D.growth.year.lost - D.growth.year.moved, D.growth.year.policies, 'the year adds up');
const whole = buildSummary(Sample.recs, { convention_level: 'Gold' }).growth.months; let off = 0, all = 0;
for (const r of whole.slice(1)) { const c = buildSummary(Sample.recs.filter(x => x.date <= r.to), { convention_level: 'Gold', today: r.to }).growth.months.pop(); eq([c.pays, r.ym], [r.pays, c.ym], `${r.ym}: what it paid a year is what the app said then`); eq(c.to <= r.to, true, r.ym); ok(Math.abs(c.policies - r.policies) <= Math.max(3, r.policies * .08) && Math.abs(c.clients - r.clients) <= Math.max(3, r.clients * .06), `${r.ym}: ${c.policies} then, ${r.policies} now`); off += Math.abs(c.policies - r.policies); all += r.policies; }
ok(off / all < .03, `off by ${(off / all * 100).toFixed(1)}% in all`);

eq(L0().pays, Math.round(D.value.residual_annual), 'what it pays a year: as on Book Value'); M.forEach((r, i) => { for (const k of ['lines', 'carriers']) ok(Math.abs(Object.values(D.growth[k]).reduce((t, x) => t + x.y[i], 0) - r.pays) <= 4, `${r.ym}: the parts of ${r.pays} add up`); });
// Book Value splits by what each line pays a year now
{ const S = require('../scorecard.js').residualShares(live.map(p => ({ family: p.family, status: 'Yes', residual: 120, residualPayments: 12, firstResidual: '2026-01-14', lastResidual: '2026-12-16' })), [], 'family'); ok(S.length > 3 && Math.abs(S.reduce((t, x) => t + x.share, 0) - 1) < 1e-9 && S[0].family, 'shares by line');
  for (const t of D.value.book_value.by_type) ok(Math.abs(t.residual_annual - D.growth.lines[t.type].y[M.length - 1]) <= 1, `${t.type}: ${t.residual_annual} on Book Value and on Book`); }

// Search: the same figures
const Ask = require('../askbook.js'), ask = q => Ask.ask(q, D, { today: TODAY }), L = M[M.length - 1], A = M[M.length - 13], Y = D.growth.year, two0 = v => (v > 0 ? '+' : '') + v;
for (const q of ['how many policies did I have a year ago', 'How many policies did I have 12 months ago?', 'how big was my book a year ago']) { const a = ask(q); eq([a.kind, a.value, a.view], ['clientsat', A.policies, 'cat-book'], q); }
for (const q of ['how many clients did I have a year ago', 'how many active clients did I have a year ago']) eq(ask(q).value, A.clients, q);
const back = M.length - 13, MS = D.growth.lines['Med Supp'], [car, CA] = Object.entries(D.growth.carriers)[0];
for (const [q, v, what] of [['how many med supp policies did I have a year ago', MS.p[back], 'Med Supp policies'], ['how many med supp clients did I have a year ago', MS.c[back], 'Med Supp clients'], [`how many ${car} policies did I have a year ago`, CA.p[back], car + ' policies'], [`how many policies did I have with ${car} a year ago`, CA.p[back], car + ' policies'], [`how big was my ${car} book a year ago`, CA.p[back], car + ' policies']]) { const a = ask(q); eq([a.kind, a.value, a.head], ['clientsat', v, `${v} ${what}`], q); }
for (const [q, x, name] of [['is my med supp book growing', MS, 'Med Supp'], [`is my ${car} book growing`, CA, car], [`net ${car} policies in the last year`, CA, car]]) { const a = ask(q), v = x.p[x.p.length - 1] - x.p[back], s = k => String(x[k].slice(-12).reduce((t, y) => t + y, 0)); eq([a.kind, a.value, a.head, a.rows.slice(0, 3).map(r => r.v)], ['netclients', v, `${v > 0 ? '+' : ''}${v} ${name} ${Math.abs(v) === 1 ? 'policy' : 'policies'}`, [s('j'), s('l'), s('m')]], q); }
{ const a = ask('how many annuities did I have a year ago'), l = D.clients.list.flatMap(c => c.detail).filter(p => p.family === 'Annuity' && !(p.chargebacks < 0)); eq([a.kind, a.value, a.rows[0].v], ['anuat', l.filter(p => p.first_written <= A.to).length, String(l.length)], 'annuities pay once: by the day they were written'); } eq(ask('how many policies did I have 6 months ago').value, M[M.length - 7].policies, 'six months ago');
const y = +A.ym.slice(0, 4), dec = M.find(r => r.ym === `${y}-12`) || null, before = M.find(r => r.ym === `${y - 1}-12`);
if (dec) { eq(ask(`how many policies did I have at the end of ${y}`).value, dec.policies, 'the end of a year'); eq(ask(`how many clients did I have at the start of ${y + 1}`).value, dec.clients, 'the start of the next is the same day'); }
if (before) eq(ask(`how many policies did I have at the end of ${y - 1}`).value, before.policies, 'the year before');
for (const q of ['is my book growing', 'how fast is my book growing', 'how has my book grown', 'has my book shrunk', 'net policies in the last year']) { const a = ask(q); eq([a.kind, a.value, a.head], ['netclients', Y.policies - Y.was, `${two0(Y.policies - Y.was)} policies`], q); eq(a.rows.slice(0, 3).map(r => r.v), [Y.joined, Y.lost, Y.moved].map(String), q); }
for (const q of ['am I gaining or losing clients', 'net clients in the last year', 'am I losing more clients than I gain']) eq([ask(q).kind, ask(q).value], ['netclients', Y.clients - Y.had], q);
const best = M.slice(1).map((r, i) => r.policies - M[i].policies); eq(ask('what was my best month for growth').value, Math.max(...best), 'the best month'); eq(ask('what was my worst month for growth').value, Math.min(...best), 'and the worst');
{ const V = D.value.book_value, mult = Object.fromEntries(V.by_type.map(t => [t.type, t.mult_mid])), at = i => Math.round(Object.entries(D.growth.lines).reduce((t, [f, x]) => t + x.y[i] * (mult[f] || V.blended_mult), 0)), then = at(back);
  ok(Math.abs(at(M.length - 1) - V.mid) < 20, 'worked out the same way as on Book Value'); { const a = ask('what was my book worth a year ago'); eq([a.kind, a.value], ['worthat', then]); }
  for (const q of ['has my book value gone up', 'did my book value go up', 'how much has my book value grown']) { const a = ask(q); eq([a.kind, a.value], ['worthat', Math.round(V.mid) - then], q); }
  { const a = ask('how much did my book pay a year ago'); eq([a.kind, a.value], ['paidat', A.pays]); } eq(ask('how much is my book worth').value, V.mid, 'now is the page\u2019s own figure'); }
// so many more of one line, and the longest time without a sale
for (const [q, n1, f] of [['if I write 10 more med supps how much is that', 10, 'med supp'], ['how much would I make if I sold 5 MA plans', 5, 'medicare advantage'], ['what if I sell 3 annuities', 3, 'annuity']]) { const a = ask(q), one = ask(`what does a ${f} pay me`); eq([a.kind, a.value], ['ifsold', Math.round(one.value * n1 * 100) / 100], q); ok(one.value > 0, f); }
{ const d = [...new Set(D.clients.list.flatMap(c => c.detail.map(p => p.first_written)).filter(Boolean))].sort(), gap = Math.max(...d.slice(1).map((x, i) => Math.round((Date.parse(x) - Date.parse(d[i])) / 864e5))); for (const q of ['longest streak without a sale', 'what is my longest dry spell']) eq([ask(q).kind, ask(q).value], ['drought', gap], q); }
eq(ask('how many policies did I write last month').kind, 'written', 'what was written is still that'); eq(ask('how many policies do I have').kind, 'active', 'and what there is now');
eq(L.to, D.series[D.series.length - 1].date, 'the last one ends on the newest statement');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`growth: ${n} checks passed (pages skipped: no browser here)`); return; }
  const A2 = require('./fixtures/realapp.js'); await A2.start(); const browser = await chromium.launch();
  try {
    for (const width of [390, 1280]) {
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addCookies(A2.cookieFor()); const p = await ctx.newPage(), bad = []; p.on('pageerror', e => bad.push(e.message));
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ sheet_names: [], year_folders: [], scan_log: [], failed: [], cached_count: 0, ...D }) }));
      await p.goto(A2.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const see = await p.evaluate(() => { gotoView('cat-book'); const c = document.querySelector('#bgCard'); c.querySelector('details').open = true; const a = charts.bgIn, b = charts.bgMove, x = ch => ch.data.labels.map((l, i) => Math.round(ch.scales.x.getPixelForValue(i)));
        return { on: c.checkVisibility(), tiles: [...c.querySelectorAll('.anu-top b')].map(e => e.textContent), small: [...c.querySelectorAll('.anu-top small')].map(e => e.textContent), line: a.data.datasets[0].data, who: a.data.datasets[1].data, bars: b.data.datasets.map(d => d.data), xa: x(a), xb: x(b),
          rows: [...c.querySelectorAll('tbody tr')].map(r => [...r.cells].map(t => t.textContent)), wide: c.scrollWidth - c.clientWidth, off: [...c.querySelectorAll('td,li')].some(e => e.scrollWidth > e.clientWidth + 1), tile: document.querySelector('#hubKpis-book .val').textContent }; });
      const shown = M.slice(-36), left = Y.lost + Y.moved;
      ok(see.on, `${width}: the card is on Book`); eq(see.tiles, [String(L.policies), '+' + Y.joined, (left ? '\u2212' : '') + left], `${width}: the three figures`); ok(see.small[0].includes(`${L.clients} clients`) && (!Y.moved || see.small[2].includes(String(Y.moved))), see.small.join('; ')); eq(see.tile, see.tiles[0], `${width}: the tile above says the same`);
      eq([see.line, see.who], [shown.map(r => r.policies), shown.map(r => r.clients)], `${width}: the line`); eq(see.bars.map(l => l.map(v => v + 0)), [shown.map(r => r.joined), shown.map(r => 0 - r.lost), shown.map(r => 0 - r.moved)], `${width}: the bars`);
      ok(see.xa.every((v, i) => Math.abs(v - see.xb[i]) <= 1), `${width}: each bar stands under its point`);
      eq([see.rows.length, see.rows[0].slice(1)], [shown.length, [L.joined, L.lost + L.moved, L.policies].map(String)], `${width}: the table, newest first`); eq([see.wide <= 0, see.off], [true, false], `${width}: all of it fits`);
      for (const [pick, x] of [[`carriers:${car}`, CA], ['lines:Med Supp', MS]]) { await p.selectOption('#bgOf', pick); const one = await p.evaluate(() => ({ line: charts.bgIn.data.datasets.map(d => d.data), bars: charts.bgMove.data.datasets.map(d => d.data.map(v => Math.abs(v))), tile: document.querySelector('#bgCard .anu-top b').textContent, said: document.querySelector('#bgCard .hint').textContent, open: document.querySelector('#bgCard details').open, at: document.activeElement.id }));
        eq([one.line, one.bars, one.tile, one.open, one.at], [[x.p.slice(-36), x.c.slice(-36)], [x.j.slice(-36), x.l.slice(-36), x.m.slice(-36)], String(x.p[x.p.length - 1]), true, 'bgOf'], `${width}: ${pick}`); ok(one.said.startsWith(`Your ${pick.split(':')[1]} book`), one.said); }
      await p.click('#bgAs [data-as="$"]'); const paid = await p.evaluate(() => ({ line: charts.bgIn.data.datasets.map(d => d.data), up: charts.bgMove.data.datasets[0].data, tiles: [...document.querySelectorAll('#bgCard .anu-top b')].map(e => e.textContent), rows: [...document.querySelectorAll('#bgCard tbody tr')].map(r => r.cells[1].textContent), on: document.querySelector('#bgAs .on').textContent, off: [...document.querySelectorAll('#bgCard td,#bgCard li')].some(e => e.scrollWidth > e.clientWidth + 1) }));
      eq([paid.line, paid.up, paid.on, paid.off], [[MS.y.slice(-36)], MS.y.map((v, i) => (i ? v - MS.y[i - 1] : 0)).slice(-36), 'Residual', false], `${width}: what one line pays a year`); eq([paid.tiles[0], paid.rows[0]], [1, 1].map(() => '$' + MS.y[MS.y.length - 1].toLocaleString('en-US')), `${width}: in the tile and the table`);
      await p.selectOption('#bgOf', ''); const all = await p.evaluate(() => [...document.querySelectorAll('#bgCard .anu-top b')].map(e => e.textContent)); eq([all[0], all[2]], [D.value.residual_annual, D.value.book_value.mid].map(v => '$' + Math.round(v).toLocaleString('en-US')), `${width}: the whole as on Book Value`);
      await p.click('#bgAs [data-as="n"]');
      eq(await p.evaluate(() => [...document.querySelectorAll('#bgOf optgroup')].map(g => g.children.length)), [Object.keys(D.growth.lines).length, Object.keys(D.growth.carriers).length], `${width}: every line and carrier to pick`); await p.selectOption('#bgOf', '');
      eq(await p.evaluate(() => { toggleTheme(); return !!(charts.bgIn && charts.bgMove) && document.querySelectorAll('#bgCard canvas').length; }), 2, `${width}: in the dark too`);
      eq(await p.evaluate(() => { DATA.growth = { months: DATA.growth.months.slice(0, 2), year: null }; bgDraw(); return [document.querySelector('#bgCard').hidden, 'bgIn' in charts]; }), [true, false], `${width}: two months are no graph yet`);
      // Retention: each line that can be compared, in the country's company, its source a tap away
      const us = await p.evaluate(() => { gotoView('retention'); const c = document.getElementById('usCard'); return { on: c.checkVisibility(), rows: [...c.querySelectorAll('.us-row')].map(r => [r.querySelector('.us-h b').textContent, ...[...r.querySelectorAll('.us-l b')].map(b => b.textContent), r.querySelector('small').textContent, r.querySelector('.us-tag').className.split(' ')[1]]), w: [...c.querySelectorAll('.us-bar rect')].map(x => +x.getAttribute('width')), urls: [...c.querySelectorAll('.us-src a')].map(a => a.href), wide: c.scrollWidth - c.clientWidth, off: [...c.querySelectorAll('.us-h *,.us-l *')].some(e => e.scrollWidth > e.clientWidth + 1) }; }), L2 = D.usual.filter(r => r.how !== 'few');
      eq([us.on, us.rows, us.urls, us.wide <= 0, us.off], [L2.length > 0, L2.map(r => [r.line, r.rate + '%', Math.round(r.usual) + '%', `${r.left} of ${r.had} left you`, r.how]), L2.map(r => r.url), true, false], `${width}: next to the country`); ok(us.w.every(v => v >= 1 && v <= 100) && Math.max(...us.w) === 100, 'the longest bar is the largest share');
      eq(await p.evaluate(() => { DATA.usual = DATA.usual.map(r => ({ ...r, how: 'few' })); usDraw(); return document.getElementById('usCard').hidden; }), true, `${width}: too few to say`);
      eq(bad, [], `${width}: no error`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`growth: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
