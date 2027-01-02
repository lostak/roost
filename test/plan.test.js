'use strict';
// Income planner (plan.js, in the summary as DATA.plan; the page projects with the same file): the book's own figures
// and the months ahead for a plan. The same test in Roost and HiStak. Synthetic policies and numbers only.
// Run: node test/plan.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const P = require('../plan.js');
const { buildPlan, project, paceScenario, sanitizeScenario, sanitizeState, isEmptyState, applyAction, FAMS, KEYS, TYPICAL, MAX_SCEN } = P;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const near = (a, b, tol, m) => { assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

const FAM = p => (/ADVANTAGE/.test(p) ? 'Medicare Advantage' : /SUPP/.test(p) ? 'Med Supp' : /PDP/.test(p) ? 'Part D (PDP)' : /ANNUITY/.test(p) ? 'Annuity' : 'Other');
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const addM = (y, m, k) => { const i = y * 12 + m - 1 + k; return [Math.floor(i / 12), i % 12 + 1]; };

// ---- an empty book: every figure typical, a small plan to start from ----
{
  const B = buildPlan([], null, { family: FAM, today: '2026-12-15' });
  eq([B.has_book, B.start, B.as_of, B.fams.length], [false, '2027-01', null, FAMS.length], 'no statements: no book, the plan starts next month');
  ok(B.fams.every(f => Object.values(f.src).every(s => s === 'typical')), '... every figure is a typical one');
  eq(B.fams.find(f => f.k === 'ma').first, TYPICAL.ma.first, '... Medicare Advantage first-year pay is the typical figure');
  eq(B.scenarios, [], '... no saved plans');
  const S = paceScenario(B);
  eq([S.n, S.months], [{ ma: 2, ms: 1 }, 12], 'a new book starts from 2 Medicare Advantage and 1 Supplement a month');
  const R = project(B, S, {});
  eq(R.months.length, 12, 'twelve months');
  eq([R.months[0].ym, R.months[11].ym, R.months[0].label], ['2027-01', '2027-12', 'Jan 2027'], '... January to December');
  eq(R.parts.book, 0, '... nothing from a book');
  eq(R.months[0].first, 0, '... what is written in January pays in February');
  eq(R.months[1].first, 2 * TYPICAL.ma.first, '... February: two Medicare Advantage advances (a Supplement has no first-year pay)');
  near(R.months[1].renew, 1 * (1 - TYPICAL.ms.cb) * TYPICAL.ms.monthly, 0.01, '... and the first Supplement residual');
  ok(R.notes.length === 2 && R.notes.every(x => /typical/.test(x.text)), 'the assumptions say the figures are typical ones');
  eq(R.goal, { year: 2027, target: 0, ytd: 0, now: 0, projected: R.years[0].total }, 'no goal: none shown, only what the year adds up to');
}

// ---- a synthetic book: monthly statements from Jan 2024 to Nov 2026 ----
// Medicare Advantage: 2 a month from Mar 2024, $600 advance, $25 a month residual from 12 months on.
// One in five Medicare Advantage is charged back half its advance 3 months on (no residual after).
// Med Supp: 1 a month, commission only, $30 a month from the first month; every third one stops after 8 months,
// one of those moved to a new plan (not a loss).
// Annuity: 1 every other month, $3,000 once, no residual.
// Part D: only 2 policies (too few: typical figures).
const recs = [];
const months = [];
for (let i = 0; i < 35; i++) { const [y, m] = addM(2024, 1, i); months.push(ym(y, m)); }
const items = {}; months.forEach(x => { items[x] = []; });
const put = (mIdx, it) => { if (mIdx >= 0 && mIdx < months.length) items[months[mIdx]].push(it); };
const MA = [], MS = [];
let pid = 1;
for (let i = 2; i < months.length; i++) {
  for (let k = 0; k < 2; k++) {
    const id = 'MA' + (pid++); const cb = MA.length % 5 === 4;
    MA.push({ id, i, cb });
    put(i, { section: 'advances', policy: id, product: 'MEDICARE ADVANTAGE HMO', carrier: 'Carrier A', payable: 600 });
    if (cb) put(i + 3, { section: 'chargebacks', policy: id, product: 'MEDICARE ADVANTAGE HMO', carrier: 'Carrier A', payable: -300 });
    else for (let j = i + 12; j < months.length; j++) put(j, { section: 'commission', policy: id, product: 'MEDICARE ADVANTAGE HMO', carrier: 'Carrier A', payable: 25 });
  }
  const sid = 'MS' + (pid++); const stops = MS.length % 3 === 2;
  MS.push({ id: sid, i, stops });
  for (let j = i; j < months.length && (!stops || j < i + 8); j++) put(j, { section: 'commission', policy: sid, product: 'MED SUPP PLAN G', carrier: 'Carrier B', payable: 30 });
  if (i % 2 === 0) put(i, { section: 'advances', policy: 'AN' + (pid++), product: 'ANNUITY 10', carrier: 'Carrier C', payable: 3000 });
}
put(20, { section: 'advances', policy: 'PD1', product: 'PDP BASIC', carrier: 'Carrier D', payable: 80 });
put(21, { section: 'advances', policy: 'PD2', product: 'PDP BASIC', carrier: 'Carrier D', payable: 80 });
put(10, { section: 'commission', policy: 'MISC1', product: 'MISC', carrier: 'Carrier A', payable: 999 });      // not a policy line
for (const x of months) recs.push({ date: x + '-15', items: items[x] });
recs.push({ date: '2026-12-01', pending: true, items: [{ section: 'advances', policy: 'PEND', product: 'MEDICARE ADVANTAGE HMO', payable: 600 }] });
const ASOF = '2026-11-15';
const movedOne = MS.find(s => s.stops).id;
const B = buildPlan(recs, ASOF, { family: FAM, today: '2026-12-15', moved: new Set([movedOne]) });
const F = k => B.fams.find(f => f.k === k);
{
  eq([B.has_book, B.as_of, B.book_start, B.start], [true, ASOF, '2024-01-15', '2027-01'], 'the book: from its first statement to the newest; the plan starts next month');
  eq(F('ma').policies, MA.length, 'every Medicare Advantage policy is counted (the pending statement is not)');
  eq([F('ma').src.first, F('ma').first, F('ma').adv], ['book', 600, 1], 'Medicare Advantage: $600 first-year pay on every policy, from the book');
  eq([F('ma').src.monthly, F('ma').monthly], ['book', 25], '... $25 a month residual');
  eq([F('ma').src.lag, F('ma').lag], ['book', 12], '... starting 12 months after the advance');
  const mature = MA.filter(p => Date.parse(months[p.i] + '-15') <= Date.parse(ASOF) - 180 * 864e5);
  const cbRate = Math.round(mature.filter(p => p.cb).length / mature.length * 100) / 100;
  ok(Math.abs(cbRate - 0.2) < 0.02, 'one in five of the synthetic policies old enough is charged back');
  eq([F('ma').src.cb, F('ma').cb, F('ma').cb_frac, F('ma').cb_lag], ['book', cbRate, 0.5, 3], '... charged back half the advance, 3 months on (of the policies six months old)');
  eq([F('ma').src.keep, F('ma').keep], ['book', 1], '... and no residual has stopped: everyone still paying a year on');
  eq([F('ms').adv, F('ms').first, F('ms').monthly, F('ms').lag], [0, 0, 30, 0], 'Med Supp: no first-year pay, $30 a month from the first month');
  ok(F('ms').src.keep === 'book' && F('ms').keep < 1 && F('ms').keep > 0.3, 'Med Supp persistency comes from its stops: ' + F('ms').keep);
  const B2 = buildPlan(recs, ASOF, { family: FAM, today: '2026-12-15' });
  ok(B2.fams.find(f => f.k === 'ms').keep < F('ms').keep, '... a policy that moved to a new plan is not counted as a loss');
  eq([F('ann').first, F('ann').monthly, F('ann').src.monthly], [3000, 0, 'book'], 'Annuity: $3,000 once, and the book shows it pays no residual');
  eq([F('pdp').policies, F('pdp').src.first, F('pdp').first], [2, 'typical', TYPICAL.pdp.first], 'Part D: two policies are too few, typical figures');
  eq([F('dv').policies, F('dv').pace], [0, 0], 'a line never sold: nothing');
  // pace: the last 12 months (Dec 2025 - Nov 2026): 2 MA, 1 Med Supp a month, an annuity every other month
  eq([F('ma').recent, F('ms').recent, F('ann').recent], [24, 12, 6], 'pace: the new policies of the last 12 months');
  eq([F('ma').pace, F('ms').pace, F('ann').pace], [2, 1, 0.5], '... a month');
  eq(paceScenario(B).n, { ma: 2, ms: 1, ann: 0.5 }, 'the opening plan is that pace (Part D was sold over a year ago)');
  // the book in force: MA written up to Nov 2025 paying $25; MA written Dec 2025 on waits for residual (pipeline)
  const maPaying = MA.filter(p => !p.cb && p.i + 12 < months.length).length;
  near(F('ma').book_monthly, maPaying * 25, 0.01, 'the book: every Medicare Advantage residual in force, a month');
  eq(F('ma').in_force, maPaying, '... counted in force');
  const waiting = MA.filter(p => (!p.cb || p.i + 3 >= months.length) && p.i + 12 >= months.length);   // a chargeback not posted yet isn't known
  eq(F('ma').pipeline.reduce((s, x) => s + x.n, 0), waiting.length, 'sold, not paying residual yet: in the pipeline');
  eq(F('ma').pipeline[0].at, '2027-01', '... the first ones start in the plan\'s first month');
  const msLive = MS.filter(s => !s.stops || s.i + 7 >= months.length - 4).length;   // a stop within 100 days isn't known yet
  near(F('ms').book_monthly, msLive * 30, 0.01, 'Med Supp in force: $30 each');
  near(B.book.monthly, F('ma').book_monthly + F('ms').book_monthly, 0.01, 'the book total');
}

// ---- the projection ----
{
  const A = B; { // the same book with carriers that pay as they usually do: the month after, and fall sales in January
  const B = Object.assign({}, A, { fall_now: 0 });
  const S = { name: 'Steady', n: { ma: 3, ms: 2 }, aep: 1, months: 24 };
  const R = project(B, S, { before: false });   // the plan by itself; what is written this month has its own part below
  eq(R.months.length, 24, '24 months');
  eq([R.years.map(y => [y.year, y.months, y.full])], [[[2027, 12, true], [2028, 12, true]]], '... two whole years');
  near(R.months[1].first, 3 * 600, 0.01, 'February: the 3 Medicare Advantage written in January pay $600 each');
  eq(R.months[0].first, 0, '... nothing in January');
  // a chargeback is 20% x 50% of the advance, 3 months after it's paid
  near(R.months[4].cb, -3 * 600 * F('ma').cb * 0.5, 0.01, 'chargebacks: the book\'s share of them, half the advance, 3 months after it paid');
  eq(R.months[3].cb, 0, '... none before');
  // Med Supp residual from the month after it's written: 2 written in January -> February
  ok(R.months[1].renew > 0 && R.months[0].renew === 0, 'Med Supp residual from the month after it is written');
  // Medicare Advantage residual starts 12 months after the advance: Feb 2027 advance -> Feb 2028
  const maOnly = project(B, { name: 'x', n: { ma: 1 }, months: 24 }, { bookless: true });
  eq([maOnly.months[12].renew, maOnly.months[13].renew > 0], [0, true], 'Medicare Advantage residual starts 12 months after the first pay');
  near(maOnly.months[13].renew, 1 * (1 - F('ma').cb) * 25, 0.01, '... the ones not charged back, $25 each');
  eq(maOnly.parts.book, 0, 'bookless: no book');
  // AEP: Medicare Advantage written Oct-Dec pays in January; the AEP multiplier
  const aep = project(B, { name: 'AEP', n: { ma: 1 }, aep: 4, months: 24 }, { bookless: true });
  eq(aep.months[9].written, 4, 'October: 4x as many Medicare Advantage written');
  eq([aep.months[10].first, aep.months[11].first], [0, 0], '... none of it pays in November or December');
  near(aep.months[12].first, 12 * 600, 0.01, '... January 2028: October, November and December\'s, 4 each');
  // ... unless the statements show that the carriers pay fall sales in the fall, as this book's do; a share of them: both
  eq(A.fall_now, 1, 'this book was paid for its fall sales in October to December');
  const quick = project(A, { name: 'AEP', n: { ma: 1 }, aep: 4, months: 24 }, { bookless: true }), some = project(Object.assign({}, B, { fall_now: 0.25 }), { name: 'AEP', n: { ma: 1 }, aep: 4, months: 24 }, { bookless: true });
  eq(quick.months.slice(9, 13).map(r => r.first), [2400, 2400, 2400, 600], '... each month pays its own: 4, 4, 4 and January\'s one');
  eq(some.months.slice(9, 13).map(r => r.first), [450 + 600, 600, 600, 150 + 3 * 1800], '... a quarter at once, the rest in January');
  near(quick.parts.first, aep.parts.first + 12 * 600, 0.01, '... so the second fall is still in these 24 months');
  eq([quick, aep].map(x => x.months.map(r => r.renew > 0).indexOf(true)), [12, 13], '... and residual starts 12 months after the pay, whenever that was');
  // a Supplement written in AEP months is paid as any other month, and the multiplier is only for MA / Part D
  const msA = project(B, { name: 'S', n: { ms: 1 }, aep: 4, months: 12 }, { bookless: true });
  eq(msA.months[9].written, 1, 'the AEP multiplier is for Medicare Advantage and Part D only');
  // totals add up
  near(R.total, R.parts.book + R.parts.first + R.parts.renew + R.parts.cb, 0.05, 'the parts add up to the total');
  near(R.total, R.months.reduce((s, r) => s + r.total, 0), 0.05, 'the months add up to the total');
  near(R.months[23].cum, R.total, 0.05, 'the running total ends at the total');
  near(R.first12, R.years[0].total, 0.05, 'the first 12 months are 2027');
  ok(R.months[0].book > 0 && R.months[23].book < R.months[0].book + F('ma').pipeline.reduce((s, x) => s + x.n * 25, 0), 'the book falls with persistency');
  ok(['ma', 'ms'].every(k => R.by_family.some(f => f.k === k)) && R.by_family.every(f => f.n > 0 || f.book > 0) && !R.by_family.some(f => f.k === 'dv'), 'by line: the lines written or in force');
  eq(R.by_family[0].written, 72, '... 3 a month for 24 months');
  ok(R.notes.some(x => x.k === 'ma' && /\$600 first-year pay/.test(x.text) && /\$25 a month residual, starting 12 months/.test(x.text) && /19% charged back/.test(x.text)), 'the assumptions in words: ' + R.notes[0].text);
  ok(!R.notes.find(x => x.k === 'ma').text.includes('typical'), '... from the book, not typical');
  // your own pay for a line
  const own = project(B, { name: 'O', n: { ma: 1 }, pay: { ma: { first: 700, monthly: 30 } }, months: 24 }, { bookless: true });
  near(own.months[1].first, 700, 0.01, 'your own first-year pay for a line is used');
  near(own.months[13].renew, (1 - F('ma').cb) * 30, 0.01, '... and your own residual');
  ok(/\(your figure\)/.test(own.notes[0].text), '... and the assumptions say so');
  const noAdv = project(B, { name: 'O', n: { ma: 1 }, pay: { ma: { first: 0 } }, months: 12 }, { bookless: true });
  eq(noAdv.parts.first, 0, 'first-year pay of 0: none');
} }

// ---- the goal ----
{
  const S = { name: 'Steady', n: { ma: 3, ms: 2 }, months: 12 };
  const R = project(B, S, { goal: { year: 2027, net: 400000 } });
  eq([R.goal.year, R.goal.target, R.goal.ytd], [2027, 400000, 0], 'the goal for the plan\'s first year');
  near(R.goal.projected, R.years[0].total, 0.01, '... the plan\'s year total toward it');
  ok(R.goal.gap > 0 && R.goal.pct < 100, '... short of it');
  ok(R.goal.close.length >= 2 && R.goal.close.every(c => c.more > 0 && c.per > 0), '... and how many more a month of each line would close the gap');
  ok(R.goal.close.every((c, i, a) => !i || a[i - 1].more <= c.more), '... fewest first');
  const ma = R.goal.close.find(c => c.k === 'ma');
  const R2 = project(B, Object.assign({}, S, { n: { ma: 3 + ma.more, ms: 2 } }), { goal: { year: 2027, net: 400000 } });
  ok(R2.goal.projected >= 400000 - 1, 'adding that many Medicare Advantage a month reaches the goal');
  const low = project(B, S, { goal: { year: 2027, net: 1000 } });
  eq([low.goal.gap, low.goal.ahead > 0, low.goal.close], [0, true, []], 'past the goal: how far ahead');
  const own = project(B, Object.assign({}, S, { goal: 50000 }), { goal: { year: 2027, net: 400000 } });
  eq(own.goal.target, 50000, 'a plan\'s own target wins over the Goals page');
  const other = project(B, S, { goal: { year: 2026, net: 400000 } });
  eq(other.goal.target, 0, 'a goal for another year is not this plan\'s');
  // the plan starting mid-year counts what the statements show so far
  const B6 = buildPlan(recs, ASOF, { family: FAM, today: '2026-06-10' });
  const mid = project(B6, S, { goal: { year: 2026, net: 300000, ytd: 120000 } });
  eq([mid.start, mid.goal.ytd, mid.goal.months], ['2026-07', 120000, 6], 'mid-year: July to December, plus the year so far');
  near(mid.goal.projected, 120000 + mid.goal.now + mid.years[0].total, 0.01, '... added up, with what June still pays');
}

// ---- the rest of this month: the plan starts next month, and the year's total must not skip what is left of this one ----
{
  const fam = o => Object.assign({ k: 'ms', label: 'Medicare Supplement', short: 'Med Supp', flat: false, pace: 2, aep_paid: 0, adv: 1, first: 500, monthly: 10, lag: 1, keep: 1,
    cb: 0.1, cb_frac: 1, cb_lag: 2, book_monthly: 100, pipeline: [], src: {} }, o);
  const now = (as_of, start, f, year) => project({ as_of, start, fams: [fam(f)] }, { n: {}, months: 12 }, { goal: { year: year || Number(start.slice(0, 4)), net: 0, ytd: 40 } }).goal;
  // January 2, newest statement December 30: all of January is still to come: 100 book + 2 x 500 - 2 x 500 x 0.1 = 1,000
  const j = now('2026-12-30', '2027-02');
  eq([j.year, j.ytd, j.now], [2027, 40, 1000], 'January with no statement yet: the whole month');
  // ... and the 2 written in January: 2 x 500 in February, 100 of it taken back in April, 2 x 0.9 x 10 a month from March on
  near(j.projected, 40 + 1000 + 11 * 100 + 1000 - 100 + 10 * 18, 0.01, '... the year: so far, January, February to December of the book, and what January\'s sales pay');
  // a statement on January 6: 25 of 31 days are left: 1,000 x 25/31 = 806.45
  eq(now('2027-01-06', '2027-02').now, 806.45, 'after the first statement: the 25 days of 31 after it');
  eq(now('2027-01-31', '2027-02').now, 0, 'the month\'s last day: nothing left');
  // Medicare Advantage at 2 a month: AEP's three months pay in January, 6 less the 4 already paid, at 500: 100 + 1,000 - 100
  eq(now('2026-12-30', '2027-02', { k: 'ma', flat: true, aep_paid: 4 }).now, 1000, 'January: what AEP still has to pay');
  eq(now('2026-12-30', '2027-02', { k: 'ma', flat: true, aep_paid: 9, cb: 0 }).now, 100, '... none of it when all of it came in already');
  eq(now('2026-10-31', '2026-12', { k: 'ma', flat: true, cb: 0 }).now, 100, 'November: Medicare Advantage sold now pays in January, so only the book');
  eq(now('2026-12-09', '2027-01').now, 0, 'in December the plan is for next year: this month is not in it');
  eq(project({ start: '2027-02', fams: [] }, { n: {} }, { goal: { year: 2027 } }).goal.now, 0, 'no statements: nothing to go by');
  // written this month, at your own pace: no month of the plan has it, and the rest of this month doesn't either
  const carry = (start, f, o) => { const P = project({ as_of: '2026-10-07', start, fams: [fam(Object.assign({ cb: 0, book_monthly: 0 }, f))] }, { n: {}, months: 12 }, o || {}); return [P.before.n, P.months.map(m => m.first).reduce((a, v, i) => (v ? a.concat([[i, v]]) : a), []), P.written]; };
  eq(carry('2026-07'), [2, [[0, 1000]], 0], 'June\'s two pay in July, and are not counted as the plan\'s');
  eq([carry('2026-11', { flat: true, k: 'ma' }), carry('2026-12', { flat: true, k: 'ma' }), carry('2027-01', { flat: true, k: 'ma' }), carry('2027-01', { flat: true, k: 'ma', aep_paid: 4 })], [[2, [[2, 1000]], 0], [4, [[1, 2000]], 0], [6, [[0, 3000]], 0], [2, [[0, 1000]], 0]], 'AEP: what October, November and December wrote pays in January, less what was paid already');
  eq([carry('2026-07', {}, { before: false })[0], carry('2026-07', {}, { bookless: true })[0], carry('2026-07', { pace: 0 })[0]], [0, 0, 0], 'left out when asked, and with no pace none');
  // a book that writes the same every month, and a year known to the dollar: whatever day it is looked at, the year comes out within 2.5%
  {
    const R0 = [], put = (d, policy, client, section, payable) => R0.push({ date: d, year: +d.slice(0, 4), items: [{ section, policy, client, product: 'DEMO PLAN G', carrier: 'Demo', payable }] }), at = (m, d) => new Date(Date.UTC(2024, m, d)).toISOString().slice(0, 10);
    for (let m = 0; m < 48; m++) for (let i = 0; i < 3; i++) { const id = `S${m}-${i}`; put(at(m + 1, 9 + 7 * i), id, `SAMPLE, N${m}X${i}`, 'advances', 400); for (let k = m + 2; k < 50; k++) put(at(k, 9 + 7 * i), id, `SAMPLE, N${m}X${i}`, 'commission', 20); }
    R0.sort((a, b) => (a.date < b.date ? -1 : 1)); const fam2 = () => 'Med Supp', year = R0.filter(r => r.year === 2027).reduce((s, r) => s + r.items[0].payable, 0), off = [];
    for (const day of ['2026-12-31', '2027-01-02', '2027-01-20', '2027-02-10', '2027-04-30', '2027-07-04', '2027-10-12', '2027-11-25']) {
      const seen = R0.filter(r => r.date <= day), base = buildPlan(seen, seen[seen.length - 1].date, { family: fam2, today: day }), ytd = seen.filter(r => r.year === 2027).reduce((s, r) => s + r.items[0].payable, 0), P = project(base, Object.assign({}, paceScenario(base), { months: 12 }), { goal: { year: 2027, net: 1, ytd } });
      if (P.goal.year === 2027) off.push([day, Math.round((P.goal.projected / year - 1) * 1000) / 10]);
    }
    ok(off.length >= 7 && off.every(x => Math.abs(x[1]) <= 2.5), `the year as it turned out, $${year}: off by ${off.map(x => x.join(' ')).join('%, ')}%`);
  }
  // counted from the book itself: Medicare Advantage first paid from October 1 on (two of the three), and never another line
  const sale = (date, policy, product, section) => ({ date, year: +date.slice(0, 4), items: [{ section: section || 'advances', policy, client: 'SAMPLE, ' + policy, product, carrier: 'Demo', payable: 600 }] });
  const book = [sale('2026-01-07', 'OLD', 'DEMO MEDADVANTAGE'), sale('2026-09-30', 'SEP', 'DEMO MEDADVANTAGE'), sale('2026-10-14', 'OCT', 'DEMO MEDADVANTAGE'), sale('2026-12-30', 'DEC', 'DEMO MEDADVANTAGE'), sale('2026-12-30', 'SUPP', 'DEMO MED SUPP')];
  const inJan = buildPlan(book, '2026-12-30', { family: p => (/SUPP/.test(p) ? 'Med Supp' : 'Medicare Advantage'), today: '2027-01-02' }).fams;
  eq(inJan.filter(f => f.aep_paid).map(f => [f.k, f.aep_paid]), [['ma', 2]], 'what AEP already paid is counted from October 1, for the lines that pay in January');
}

// ---- scenarios: what's kept ----
{
  eq(sanitizeScenario({ name: '  Big <b>AEP</b>\n', n: { ma: '4', ms: 2.26, xx: 9, pdp: -3, dv: 9999 }, aep: 19, months: 36, pay: { ma: { first: '650', monthly: 'x' }, zz: { first: 1 }, ms: { first: -1 } }, goal: '250000.4', extra: 1 }),
    { name: 'Big b AEP /b', n: { ma: 4, ms: 2.26, dv: 500 }, aep: 12, months: 12, pay: { ma: { first: 650 } }, goal: 250000 }, 'a plan: known lines only, numbers clamped, text cleaned');
  eq(sanitizeScenario(null), { name: '', n: {}, aep: 1, months: 12 }, 'nothing: an empty plan');
  eq(sanitizeScenario({ id: 's3', months: 24, aep: 0, goal: 0 }).id, 's3', 'an id is kept');
  eq(sanitizeScenario({ id: '../x' }).id, undefined, '... a bad one is not');
  eq(sanitizeScenario({ months: 24, aep: 2.6 }).aep, 3, 'the AEP multiplier is a whole number');
  eq(sanitizeState({ s: [{ id: 's1', name: 'A', n: { ma: 1 } }, { id: 's1', name: 'B' }, { name: 'C' }, 'x'], other: 1 }),
    { s: [{ id: 's1', name: 'A', n: { ma: 1 }, aep: 1, months: 12 }] }, 'stored plans: one per id, junk left out');
  eq(sanitizeState({ s: [{ id: 's2', name: '', n: {} }] }).s[0].name, 'Plan', 'a stored plan with no name is called Plan');
  ok(isEmptyState(null) && isEmptyState({ s: [] }) && !isEmptyState({ s: [{}] }), 'empty state');
  const many = { s: Array.from({ length: 20 }, (_, i) => ({ id: 's' + (i + 1), name: 'P' + i, n: { ma: 1 } })) };
  eq(sanitizeState(many).s.length, MAX_SCEN, `at most ${MAX_SCEN} plans`);
}

// ---- scenarios: save, replace, delete, restore ----
{
  let r = applyAction(null, { action: 'save', scenario: { name: 'Steady', n: { ma: 3 } } });
  eq([r.id, r.state.s.length, r.state.s[0].name], ['s1', 1, 'Steady'], 'save: a new plan gets an id');
  r = applyAction(r.state, { action: 'save', scenario: { name: 'Big AEP', n: { ma: 2 }, aep: 4 } });
  eq(r.id, 's2', '... the next one the next id');
  r = applyAction(r.state, { action: 'save', scenario: { id: 's1', name: 'Steady', n: { ma: 5 }, months: 24 } });
  eq([r.id, r.state.s.length, r.state.s[0].n.ma, r.state.s[0].months], ['s1', 2, 5, 24], 'save with an id: replaces that plan');
  throws(() => applyAction(r.state, { action: 'save', scenario: { name: 'steady', n: { ma: 1 } } }), /name is saved already/, 'two plans can\'t share a name');
  throws(() => applyAction(r.state, { action: 'save', scenario: { name: '', n: { ma: 1 } } }), /name/, 'a plan needs a name');
  throws(() => applyAction(r.state, { action: 'save', scenario: { name: 'Zero', n: {} } }), /at least one/, 'a plan needs at least one policy a month');
  throws(() => applyAction(r.state, { action: 'save' }), /no plan/, 'no plan sent');
  const gone = r.state.s[1];
  r = applyAction(r.state, { action: 'delete', id: 's2' });
  eq([r.id, r.state.s.map(s => s.id)], ['s2', ['s1']], 'delete');
  throws(() => applyAction(r.state, { action: 'delete', id: 's2' }), /no such plan/, '... twice: no such plan');
  throws(() => applyAction(r.state, { action: 'delete', id: 'x' }), /no such plan/, '... a bad id');
  r = applyAction(r.state, { action: 'restore', scenario: gone });
  eq([r.id, r.state.s.map(s => s.id)], ['s2', ['s1', 's2']], 'restore (Undo) puts it back with its id');
  throws(() => applyAction(r.state, { action: 'restore', scenario: { name: 'New', n: { ma: 1 } } }), /restore/, 'restore needs an id');
  throws(() => applyAction(r.state, { action: 'nope' }), /unknown action/, 'unknown action');
  throws(() => applyAction(r.state, 'x'), /object/, 'not an object');
  let full = null;
  for (let i = 0; i < MAX_SCEN; i++) full = applyAction(full && full.state, { action: 'save', scenario: { name: 'P' + i, n: { ma: 1 } } });
  throws(() => applyAction(full.state, { action: 'save', scenario: { name: 'One more', n: { ma: 1 } } }), /delete one first/, `at most ${MAX_SCEN} saved`);
  const B3 = buildPlan(recs, ASOF, { family: FAM, today: '2026-12-15', state: r.state });
  eq(B3.scenarios.map(s => s.name), ['Steady', 'Big AEP'], 'the saved plans come back with the book');
}

// ---- the same file runs in the page ----
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'plan.js'), 'utf8');
  const ctx = { self: {} };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  ok(ctx.self.IncomePlan && typeof ctx.self.IncomePlan.project === 'function', 'in a page it is window.IncomePlan');
  ok(!/require\(/.test(src), 'no Node modules');
  eq(KEYS, FAMS.map(f => f.k), 'the lines\' keys');
  ok(KEYS.every(k => TYPICAL[k]), 'a typical figure for every line');
}

console.log(`plan: ${n} checks passed`);
