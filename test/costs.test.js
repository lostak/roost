'use strict';
// Drives and costs (costs.js and its page block, the same files in Roost and HiStak): what a typed line is read as; miles at
// the IRS rate of their day, against sums worked out by hand; what of the year's costs counts on taxes; every change and
// its Undo; the two lists for a tax preparer; and, with Playwright, the app itself on a phone and a desktop: logged by hand,
// then found on Expenses, Taxes and Year-End. Synthetic data only. Run: node test/costs.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const C = require('../costs.js'), T = require('../todos.js');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const has = f => fs.existsSync(path.join(ROOT, f));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const bad = (fn, re, m) => { assert.throws(fn, re, m); n++; };
const TODAY = '2026-12-26';   // a Saturday
const NAMES = ['SAMPLE, ALICE M', 'EXAMPLE, BO', 'SMITH, ALICE', 'DEMO, CARL'], id = T.clientId, clients = NAMES.map(name => ({ id: id(name), name }));
const [ALICE, BO, ALICE2, CARL] = NAMES.map(id);

// ---- the IRS rate of the day (irs.gov/tax-professionals/standard-mileage-rates, read Dec 26 2026; 2027: Notice 2027-2) ----
for (const [d, cents] of [['2020-06-01', 57.5], ['2021-12-31', 56], ['2022-06-30', 58.5], ['2022-07-01', 62.5], ['2023-05-05', 65.5], ['2024-12-31', 67], ['2025-01-01', 70], ['2026-06-30', 72.5], ['2026-07-01', 76], ['2026-12-31', 76], ['2027-01-01', 76.5], ['2027-12-31', 76.5]])
  eq(C.rateFor(d), { cents, sure: true }, `${d}: ${cents} cents`);
eq([C.rateFor('2028-01-01'), C.rateFor('2019-12-31').sure], [{ cents: 76.5, sure: false }, false], 'a year with no rate yet: the last one, and it says it isn\'t sure');
for (const [d, m, want] of [['2026-07-01', 68, 51.68], ['2026-06-30', 68, 49.30], ['2026-06-30', 0.1, 0.07], ['2026-06-30', 30.2, 21.9], ['2026-06-30', 1.8, 1.31], ['2026-05-04', 20, 14.5], ['2022-01-05', 33.3, 19.48], ['2026-12-01', 23.4, 17.78], ['2025-03-03', 1234.5, 864.15], ['2027-01-04', 68, 52.02], ['2027-01-04', 0.1, 0.08], ['2027-02-01', 33.3, 25.47]])
  eq(C.worth({ d, m }), want, `${m} miles on ${d} are worth ${want}`);

// ---- what a line is read as ----
const log = [{ id: 'k9', d: '2026-12-01', m: 34, t: '{c}', p: 'Enrollment', c: BO }, { id: 'k8', d: '2026-11-20', a: 20, g: 'marketing', t: 'Balloons' }, { id: 'k7', d: '2026-10-01', m: 50, t: '{c}', c: BO }];
const read = (t, o) => C.parse(t, Object.assign({ today: TODAY, clients, log }, o));
const drive = (t, want, o) => { const r = read(t, o); eq([r.drive, r.miles, r.where, r.why, r.date, r.cid], [true, ...want], `"${t}"`); return r; };
const cost = (t, want, o) => { const r = read(t, o); eq([r.drive, r.amount, r.kind, r.text, r.date, r.cid], [false, ...want], `"${t}"`); return r; };
ok(drive('34 miles to Alice Sample and back', [68, '{c}', 'Client visit', TODAY, ALICE]).back, 'there and back is both ways');
ok(!drive('68 miles round trip to Carl Demo for his SOA', [68, '{c}', 'His SOA', TODAY, CARL]).back, 'a round trip is what was typed, not twice that');
drive('drove 30 miles each way to enroll Carl Demo', [60, '{c}', 'Enrollment', TODAY, CARL]);
drive('41,200 to 41,234 to the bank', [34, 'The bank', '', TODAY, null]);
drive('odometer 41200.5 - 41234.2 to the bank', [33.7, 'The bank', '', TODAY, null]);
drive('12 mi to post office monday', [12, 'Post office', '', '2026-12-21', null]);
drive('23.4 miles to the health fair, booth setup', [23.4, 'The health fair', 'Booth setup', TODAY, null]);
drive('miles to the Denver office 45', [45, 'The Denver office', '', TODAY, null]);
drive('34 miles to see Alice Sample about dental', [34, '{c}', 'Dental', TODAY, ALICE]);
drive('12 miles', [12, '', '', TODAY, null]);
drive('20 miles and back', [40, '{c}', 'Client visit', TODAY, CARL], { cid: CARL });
ok(drive('drove to bo yesterday', [34, '{c}', 'Enrollment', '2026-12-25', BO]).known, 'a drive made before: the miles and the reason of the last one');
drive('drove to the airport', [null, 'The airport', '', TODAY, null]);
{ const r = read('drive 20 miles to Alice'); eq([r.cid, r.choices.map(c => c.name)], [null, ['Alice M Sample', 'Alice Smith']], 'two it could be: it asks'); drive('drive 20 miles to Alice', [20, '{c}', 'Client visit', TODAY, ALICE2], { pick: ALICE2 }); }
eq(drive('drove 34 miles to Alice Sample and $6 parking', [34, '{c}', 'Client visit', TODAY, ALICE]).both, { amount: 6, kind: 'parking', text: 'Parking' }, 'the parking is a cost of its own');
cost('lunch with Bo 38.50', [38.5, 'meals', 'Lunch with {c}', TODAY, BO]);
cost('coffee with Alice Sample 4.75 dec 20', [4.75, 'meals', 'Coffee with {c}', '2026-12-20', ALICE]);
cost('$1,250.00 E&O renewal 12/3', [1250, 'eo', 'E&O renewal', '2026-12-03', null]);
cost('400 benepath leads last friday', [400, 'leads', 'Benepath leads', '2026-12-25', null]);
cost('leads 400', [400, 'leads', 'Leads', TODAY, null]); cost('parking $6', [6, 'parking', 'Parking', TODAY, null]); cost('gas 42', [42, 'gas', 'Gas', TODAY, null]);
cost('hotel 189 for conference', [189, 'travel', 'Hotel for conference', TODAY, null]); cost('phone bill', [null, 'phone', 'Phone bill', TODAY, null]);
cost('Facebook ads $120 yesterday', [120, 'marketing', 'Facebook ads', '2026-12-25', null]);
ok(cost('balloons 15', [15, 'marketing', 'Balloons', TODAY, null]).sure, 'the kind it was the last time');
ok(!cost('costco 2 trays 31.20', [31.2, 'other', 'Costco 2 trays', TODAY, null]).sure, 'not known: Other');
// it happened: never a day ahead
for (const [w, d] of [['today', TODAY], ['yesterday', '2026-12-25'], ['the day before yesterday', '2026-12-24'], ['3 days ago', '2026-12-23'], ['saturday', TODAY], ['last saturday', '2026-12-19'], ['sunday', '2026-12-20'], ['friday', '2026-12-25'],
  ['jan 5', '2026-01-05'], ['12/31', '2025-12-31'], ['12/31/24', '2024-12-31'], ['feb 29', '2024-02-29'], ['december 26', TODAY], ['2026-08-09', '2026-08-09'], ['a week ago', '2026-12-19']]) eq(read('stamps 9.99 ' + w).date, d, w);
for (const t of ['', '   ', '$', '-5 miles', '<b>{c}</b>', '0 miles to x', '99999 miles to x', '$0 lunch', '1e9', 'x'.repeat(900)]) { const r = read(t); ok(!(r.miles <= 0) || r.miles === null, 'odd text: ' + t.slice(0, 12)); ok(r.amount === null || r.amount > 0, '...'); ok(!/[<>]/.test(r.where + r.text + r.why), '... no tags'); }

// ---- every change, and Undo ----
let st = null; const act = (o, day) => { const r = C.applyAction(st, o, day || TODAY); st = r.state; return r.id; };
eq(act({ action: 'drive', miles: 68, where: '{c}', why: 'Enrollment', cid: ALICE }), 'k1', 'the first entry');
eq(act({ action: 'cost', amount: 38.5, kind: 'meals', text: 'Lunch with {c}', cid: BO, date: '2026-12-25' }), 'k2', 'the second');
act({ action: 'cost', amount: 120, kind: 'marketing', text: 'Facebook ads', date: '2026-05-01', receipt: true });
act({ action: 'cost', amount: 42, kind: 'gas', text: 'Gas' });
act({ action: 'drive', miles: 20, where: 'The health fair', date: '2026-05-04' });
act({ action: 'cost', amount: 189, kind: 'travel', text: 'Hotel', date: '2025-11-02' });
eq(st, { items: { k1: { d: TODAY, m: 68, t: '{c}', c: ALICE, p: 'Enrollment' }, k2: { d: '2026-12-25', a: 38.5, g: 'meals', t: 'Lunch with {c}', c: BO }, k3: { d: '2026-05-01', a: 120, g: 'marketing', t: 'Facebook ads', r: 1 },
  k4: { d: TODAY, a: 42, g: 'gas', t: 'Gas' }, k5: { d: '2026-05-04', m: 20, t: 'The health fair' }, k6: { d: '2025-11-02', a: 189, g: 'travel', t: 'Hotel' } }, n: 7 }, 'as it is kept: a client only as a coded id');
{ const before = JSON.parse(JSON.stringify(st)), was = st.items.k2;
  act({ action: 'edit', id: 'k2', amount: 40.004, receipt: true, cid: '' }); eq(st.items.k2, { d: '2026-12-25', a: 40, g: 'meals', t: 'Lunch with {c}', r: 1 }, 'only what was sent changes');
  act({ action: 'restore', id: 'k2', item: was }); eq(st, before, 'Undo');
  act({ action: 'edit', id: 'k1', miles: 70.04, why: '' }); eq(st.items.k1, { d: TODAY, m: 70, t: '{c}', c: ALICE }, 'miles to a tenth'); act({ action: 'restore', id: 'k1', item: before.items.k1 });
  act({ action: 'delete', id: 'k5' }); ok(!st.items.k5, 'deleted'); act({ action: 'restore', id: 'k5', item: before.items.k5 }); eq(C.sanitizeState(st), before, 'and back');
  const id7 = act({ action: 'cost', amount: 5, kind: 'office' }); eq(st.items[id7].t, 'Office & postage', 'no words: its kind'); act({ action: 'restore', id: id7, item: null }); eq([Object.keys(st.items).length, st.n], [6, 8], 'Undo of a new one; its number isn\'t used again'); }
act({ action: 'odometer', year: 2026, miles: '12,000'.replace(',', '') }); eq(st.o, { 2026: 12000 }, 'the car\'s miles that year');
for (const [o, re] of [[{ action: 'drive', miles: 0, where: 'x' }, /how many miles/], [{ action: 'drive', miles: 2001, where: 'x' }, /at most 2000/], [{ action: 'drive', miles: 5, where: ' ' }, /where you went/], [{ action: 'cost', amount: 0, kind: 'meals' }, /how much/],
  [{ action: 'cost', amount: 5, kind: 'yacht' }, /what kind/], [{ action: 'cost', amount: 5, kind: 'meals', date: '2026-12-28' }, /hasn’t come yet/], [{ action: 'cost', amount: 5, kind: 'meals', date: '2026-02-30' }, /pick the day/], [{ action: 'cost', amount: 5, kind: 'meals', cid: 'Bo' }, /pick the client/],
  [{ action: 'edit', id: 'k99', miles: 3 }, /gone/], [{ action: 'delete', id: '__proto__' }, /no such/], [{ action: 'odometer', year: 1999, miles: 5 }, /pick the year/], [{ action: 'odometer', year: 2026, miles: 'x' }, /number/], [{ action: 'nope', id: 'k1' }, /unknown/], [{}, /no such/]]) bad(() => C.applyAction(st, o, TODAY), re, JSON.stringify(o));
eq(C.sanitizeState({ items: { k1: { d: 'x', m: 3, t: 'a' }, k2: { d: TODAY, m: -1, t: 'a' }, k3: { d: TODAY, a: 'NaN', g: 'meals' }, zz: { d: TODAY, a: 1 }, k4: { d: TODAY, a: 1, g: 'constructor', t: '<i>hi</i>', c: 'Bo', extra: 1 } }, n: 'x', o: { 99: 1, 2026: -4 } }),
  { items: { k4: { d: TODAY, a: 1, g: 'other', t: 'i hi /i' } }, n: 5 }, 'what is broken in the file is left out');
ok(C.isEmptyState(C.sanitizeState(null)) && !C.isEmptyState(st), 'empty or not');

// ---- the year, by hand: 68 miles at 76¢ + 20 at 72.5¢ = 51.68 + 14.50 = 66.18; 38.50 lunch (19.25 of it counts), 120 ads; the 42 of gas isn't added ----
const B = C.buildCosts(st, NAMES, { today: TODAY }), y = B.years[2026];
eq([y.drives, y.miles, y.miles_worth, y.costs, y.spent, y.gas, y.total, y.deductible, y.no_receipt], [2, 88, 66.18, 3, 158.5, 42, 224.68, 205.43, 0], '2026');
eq([y.kinds, y.rates, y.odometer, y.share], [{ meals: 38.5, marketing: 120 }, [{ cents: 76, miles: 68 }, { cents: 72.5, miles: 20 }], 12000, 0.7], 'its kinds, rates and the share of the car');
eq([B.years[2025].spent, B.years[2025].no_receipt, B.items.map(x => x.id), B.clients], [189, 1, ['k4', 'k1', 'k2', 'k5', 'k3', 'k6'], { [ALICE]: NAMES[0], [BO]: NAMES[1] }], '2025 has the hotel, with no receipt; the latest first');
eq(C.together({ leads: 4000, marketing: 80, gas: 9, junk: 5 }, y), { rows: [{ k: 'leads', label: 'Leads', typed: 4000, logged: 0, amount: 4000, deductible: 4000 }, { k: 'marketing', label: 'Marketing', typed: 80, logged: 120, amount: 200, deductible: 200 },
  { k: 'miles', label: 'Driving', typed: 0, logged: 66.18, amount: 66.18, deductible: 66.18 }, { k: 'meals', label: 'Meals', typed: 0, logged: 38.5, amount: 38.5, deductible: 19.25 }], total: 4304.68, deductible: 4285.43, home: 0 }, 'the year\'s totals and the log together');
eq(C.together({}, null), { rows: [], total: 0, deductible: 0, home: 0 }, 'nothing');
{ const many = []; for (let i = 0; i < 365; i++) many.push({ id: 'k' + (i + 1), d: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), m: 10.1, t: 'x' });   // Jan–Jun: 181 days, Jul–Dec: 184
  const z = C.yearOf(many, 2026); eq([z.miles, z.rates, z.miles_worth], [3686.5, [{ cents: 72.5, miles: 1828.1 }, { cents: 76, miles: 1858.4 }], Math.round((181 * 7.32 + 184 * 7.68) * 100) / 100], 'a drive every day: each to the cent, and no drift'); }
eq(C.noReceipt({ d: TODAY, a: 74.99, g: 'other', t: 'x' }), false, 'under $75: no receipt needed'); eq([C.noReceipt({ d: TODAY, a: 75, g: 'other', t: 'x' }), C.noReceipt({ d: TODAY, a: 60, g: 'travel', t: 'Motel' }), C.noReceipt({ d: TODAY, a: 60, g: 'travel', t: 'Motel', r: 1 })], [true, true, false], 'from $75 on, and for lodging always');

// ---- for the tax preparer ----
const nameOf = c => (B.clients[c] ? T.plainName(B.clients[c]) : '');
eq(C.mileageRows(B.items, 2026, nameOf), [['Date', 'Where to', 'Business purpose', 'Miles', 'IRS rate per mile', 'Deduction'], ['2026-05-04', 'The health fair', '', 20, 0.725, 14.5], [TODAY, 'Alice M Sample', 'Enrollment', 68, 0.76, 51.68], ['Total', '', '', 88, '', 66.18]], 'the mileage log: day, where, why, miles');
eq(C.costRows(B.items, 2026, nameOf).slice(1), [['2026-05-01', 'Facebook ads', 'Marketing', '', 120, 120, 'Yes', ''], ['2026-12-25', 'Lunch with Bo Example', 'Meals', 'Bo Example', 38.5, 19.25, 'No', 'Meals: 50% deductible'],
  [TODAY, 'Gas', 'Gas & repairs', '', 42, 0, 'No', 'Part of the IRS rate per mile'], ['Total', '', '', '', 200.5, 139.25, '', '']], 'the costs');
eq(C.often([{ id: 'k3', d: TODAY, m: 34, t: '{c}', c: BO }, { id: 'k2', d: '2026-12-01', m: 30, t: '{c}', c: BO }, { id: 'k1', d: '2026-12-02', m: 5, t: 'The bank' }, { id: 'k0', d: '2026-01-02', m: 5, t: 'The lake' }], TODAY).map(x => [x.m, x.t, x.times]), [[34, '{c}', 2], [5, 'The bank', 1]], 'the drives made most, with the latest miles; none from half a year ago');

// two devices, one log (Roost's phone and desktop)
if (has('settingsmerge.js')) {
  const M = require('../settingsmerge.js'), wrap = s => ({ profile: { costs: s } }), base = C.sanitizeState(st);
  const mine = C.applyAction(base, { action: 'cost', amount: 6, kind: 'parking' }, TODAY).state, theirs = C.applyAction(C.applyAction(base, { action: 'drive', miles: 9, where: 'Bank' }, TODAY).state, { action: 'delete', id: 'k4' }, TODAY).state;
  const both = C.sanitizeState(M.mergeSettings(wrap(base), wrap(mine), wrap(theirs)).profile.costs), t = C.buildCosts(both, NAMES, { today: TODAY }).years[2026];
  eq([Object.keys(both.items).length, both.items.k4, t.miles, t.kinds.parking, both.n], [7, undefined, 97, 6, 10], 'one logged on each side got the same number: both are kept, and one deleted stays deleted');
}

// ---- the page ----
const files = ['app.js', 'app.css', 'index.html'].filter(has).map(rd), PAGE = files.join('\n');
const JSB = (PAGE.match(/\/\/ ================= DRIVES AND COSTS =================[\s\S]*?\/\/ ================= DRIVES AND COSTS end =================/) || [''])[0];
ok(JSB.length > 9000 && !/ on(click|input|change|submit)=/.test(JSB) && !/ style="/.test(JSB) && !/(?:confirm|alert|prompt)\(/.test(JSB), 'the page has its block: no inline handlers or styles, no pop-up boxes');
ok(/\/api\/costs/.test(rd('server.js')) && /<script src="\/?costs\.js">/.test(rd('index.html')) && /<div id="coBox">/.test(rd('index.html')) && /<div id="cliCosts"[ >]/.test(rd('index.html')), 'the server takes changes; Expenses and a client\'s page have it');
if (has('mobile/build.js')) ok(/'costs\.js'/.test(rd('mobile/build.js')) && /costs: __req\('costs\.js'\)/.test(rd('mobile/build.js')) && /'\/api\/costs'/.test(rd('mobile/mobile-runtime.js')) && /"costs\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone build and the Windows app carry it');

// ---- a drive measured on the way: made-up drives, the miles worked out from their route (DriveMeterTest.kt reads the same) ----
for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'drive-cases.json'), 'utf8')).cases) {
  const s = C.driveNew(0); for (const [t, lat, lon, acc] of c.fixes) C.driveFix(s, { t, lat, lon, acc });
  ok(Math.abs(C.driveMiles(s) - c.miles) <= c.tol + 1e-9, `${c.name}: ${C.driveMiles(s)} miles, not ${c.miles}`); eq(s.gap, !!c.gap, `${c.name}: a straight line in it`);
}
{ const s = C.driveNew(0), bad = [{ t: 1, lat: NaN, lon: 0, acc: 5 }, { t: 1, lat: 0, lon: 0 }, { t: 1, lat: 91, lon: 0, acc: 5 }]; for (const f of bad) C.driveFix(s, f); eq(s.at, null, 'a reading that isn\'t one');
  eq([C.parked(s, 20 * 60e3 - 1), C.parked(s, 20 * 60e3)], [false, true], 'parked after twenty minutes'); }
{ const r = C.parse('12.4 miles to ', { today: '2026-12-26' }); eq([r.miles, r.where], [12.4, ''], 'not said where to yet'); }
// ---- what's offered instead of typing ----
{ const A = 'a'.repeat(12), B = 'b'.repeat(12), D = 'd'.repeat(12), day = '2026-12-26';
  const log = [{ id: 'k3', d: '2026-12-01', m: 34, t: '{c}', c: A, p: 'Enrollment' }, { id: 'k2', d: '2026-11-01', m: 9, t: 'The bank' }, { id: 'k1', d: '2026-10-01', m: 9, t: 'The bank' }];
  const todos = { items: [{ cid: A, date: day }, { cid: B, date: day }, { cid: D, date: '2026-12-27' }, { cid: null, date: day }], done: [{ cid: D, date: '2026-12-20', done: day }, { cid: 'e'.repeat(12), date: day, done: '2026-12-25' }] };
  eq(C.offer(log, todos, day, 4).map(x => [x.m, x.t, x.c, x.p]), [[34, '{c}', A, 'Enrollment'], [null, '{c}', B, ''], [null, '{c}', D, ''], [9, 'The bank', null, '']], 'today\'s clients first, then the drives made most');
  eq(C.offer(log, null, day, 3).map(x => x.t), ['The bank', '{c}'], 'nothing planned: what is driven most'); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`costs: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start();
  const browser = await chromium.launch();
  try {
    for (const [w, h, touch] of [[390, 780, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const Y = await p.evaluate(() => { startTour = () => {}; gotoView('expenses'); return Number(isoToday().slice(0, 4)); });
      await p.selectOption('#expYear', String(Y));
      const text = q => p.evaluate(s => [...document.querySelectorAll(s)].map(e => e.innerText.replace(/\s+/g, ' ').trim()), q), closed = () => p.waitForFunction(() => !document.getElementById('coBg'));
      const toast = t => p.waitForFunction(x => [...document.querySelectorAll('body *')].some(e => !e.children.length && e.textContent === x && e.offsetParent !== null), t).then(() => n++);
      const undo = () => p.evaluate(() => { [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Undo' && b.offsetParent !== null).pop().click(); });
      const who = await p.evaluate(() => Todos.plainName(tdClients()[0].name)), rate = await p.evaluate(() => Costs.rateFor(isoToday()).cents);
      const write = async t => { await p.click('#coBox [data-co="new"]'); await p.fill('#coIn', t); };
      const save = async () => { await p.click('#coForm .td-save'); await closed(); };
      const m2 = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), W68 = Math.round(68 * rate) / 100;

      await write(`34 miles to ${who} and back and $6 parking`);
      eq(await text('#coRead'), [`68 miles · there and back · Today · ${who} ✕ ${m2(W68)} off your taxable income, at ${rate}¢ a mile.${await p.evaluate(() => Costs.rateFor(isoToday()).sure) ? '' : ` The IRS rate for ${Y} isn’t in ${await p.evaluate(() => tdApp())} yet; the log follows it when it is.`} And $6.00 for Parking, saved beside it.`], `${at}: read as it is typed`);
      ok(await p.evaluate(() => { const c = document.querySelector('#coBg .td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && [...c.querySelectorAll('.btn,.td-in,.td-more input,.td-more select')].filter(b => b.offsetParent).every(b => { const q = b.getBoundingClientRect(); return q.height >= 43.9 && q.right <= r.right && q.left >= r.left; }); }), `${at}: the box fits, and its buttons are big enough to tap`);
      await save(); await toast(`Logged: 68 miles, ${m2(W68)} and $6.00.`);
      await write('lunch with Zed 138.50'); await save();
      await write('gas 42'); ok(/already in the IRS rate per mile/.test((await text('#coRead'))[0]), `${at}: gas is in the rate already`); await save();
      eq(await text('.co-sum dd'), ['68 miles 1 drive', `${m2(W68)} at ${rate}¢ a mile`, '$144.50 1 needs a receipt'], `${at}: the year adds up`);
      eq(await text('.co-list .co-row'), ['Gas Today · Gas & repairs $42.00 in the mile rate', 'Lunch with Zed Today · Meals · no receipt yet $138.50', `Parking, ${who} Today · Parking & tolls $6.00`, `${who} Today · Client visit 68 miles ${m2(W68)}`], `${at}: the list`);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${at}: nothing sticks out`);
      // the pages that add it up: all of it is a cost; the taxes take half the lunch (69.25) and none of the gas
      const cost = Math.round((W68 + 144.5) * 100) / 100, off = Math.round((W68 + 75.25) * 100) / 100;
      eq(await p.evaluate(y => [coTogether(y).total, coTogether(y).deductible, yeExpenses(y).total, estExpenses(y, {})], Y), [cost, off, off, off], `${at}: Expenses, Year-End and Estimated tax`);
      eq(await p.evaluate(y => { const was = DATA.expenses.current_year; DATA.expenses.current_year = y; const t = taxDefaults().expenses; DATA.expenses.current_year = was; return t; }, Y), Math.round(off), `${at}: Taxes`);
      ok((await text('#expKpis .kpi'))[1].includes(`$${Math.round(cost).toLocaleString('en-US')}`), `${at}: the page's total`);
      // change it, undo it
      await p.click('.co-row >> nth=1'); eq([await p.inputValue('#coIn'), await p.inputValue('#coNum'), await p.inputValue('#coKind')], ['Lunch with Zed', '138.5', 'meals'], `${at}: opened to change`);
      await p.fill('#coNum', '100'); await p.check('#coRec'); await save(); eq((await text('.co-list .co-row'))[1], 'Lunch with Zed Today · Meals $100.00', `${at}: changed`);
      await undo(); await toast('Undone.'); eq((await text('.co-list .co-row'))[1], 'Lunch with Zed Today · Meals · no receipt yet $138.50', `${at}: Undo puts it back as it was`);
      // again, with one tap; what's missing is asked for
      await p.click('#coBox [data-co="new"]'); eq([await text('#coAgainBox .btn'), await p.isVisible('#coNum')], [[`68 miles to ${who}`], false], `${at}: the drive made before is offered`); await p.click('#coAgainBox .btn'); eq((await text('#coRead'))[0].slice(0, 8), '68 miles', `${at}: filled in`);
      await p.fill('#coIn', 'drove to the airport'); await p.click('#coForm .td-save'); eq(await text('#coErr'), ['How many miles was it?'], `${at}: no miles`); await p.fill('#coNum', '12.5'); await p.fill('#coWhy', 'Event'); await save();
      eq((await text('.co-list .co-row')).find(t => /airport/.test(t)), `The airport Today · Event 12.5 miles ${m2(Math.round(12.5 * rate + 1e-9) / 100)}`, `${at}: with what was asked`); await undo(); await toast('Undone.');
      eq((await text('.co-list .co-row')).length, 4, `${at}: Undo takes it out`);
      // the car's miles, the list for the tax preparer
      await p.fill('#coOdo', '1,000'); await p.press('#coOdo', 'Tab'); await toast('Saved.'); ok((await text('.co-foot label'))[0].includes('6.8% was for work'), `${at}: the share for work`);
      const csv = await p.evaluate(async () => { let got; const was = window.saveTextFile; window.saveTextFile = (f, t) => { got = [f, t]; }; await coCsv('miles'); window.saveTextFile = was; return got; });
      eq([csv[0].replace(/^\w+-/, ''), csv[1].trim().split('\r\n').length, csv[1].includes(`,${who},Client visit,68,`)], [`mileage-log-${Y}.csv`, 3, true], `${at}: the mileage log`);
      // the client's page, and Esc
      await p.evaluate(() => openClient(tdClients()[0].name)); eq(await text('#cliCosts .co-cli span'), ['Drives and costs 1 drive, 68 miles · $6.00'], `${at}: on the client's page`);
      await p.click('#cliCosts [data-co="new"]'); eq(await text('#coTitle'), [`Drive or cost for ${who}`], `${at}: for them`); await p.keyboard.press('Escape'); eq(await p.$('#coBg'), null, `${at}: Esc closes it`);
      ok(await p.evaluate(nm => ![...document.querySelectorAll('#coBox *,#cliCosts *')].some(e => [...e.attributes].some(a => a.value.includes(nm) || a.value.includes(nm.toUpperCase()))), who), `${at}: no name in the page's attributes`);
      // a drive recorded on the way (a phone): counted from where it is, waiting in the strip until it is logged
      eq(await p.evaluate(() => CO_WEB.can()), touch, `${at}: offered on a phone only`);
      if (touch) {
        const strip = () => p.evaluate(() => { const e = document.getElementById('coDrive'); return e.hidden ? '' : e.innerText.replace(/\s+/g, ' ').trim(); });
        await p.evaluate(() => gotoView('expenses')); await p.click('#coBox [data-co="new"]'); await p.click('#coRecord'); await p.waitForFunction(() => /isn’t allowed/.test(document.getElementById('coErr').textContent)); eq(await strip(), '', `${at}: not allowed, not recording`);
        await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation({ latitude: 40, longitude: -105.25, accuracy: 5 });
        await p.click('#coRecord'); await closed(); ok(/^0 miles Recording your drive · \d+:\d\d [AP]M Stop and log$/.test(await strip()), `${at}: ${await strip()}`);
        await p.click('#coBox [data-co="new"]'); eq(await p.$('#coRecord'), null, `${at}: one drive at a time`); await p.keyboard.press('Escape');
        for (let i = 1; i <= 4; i++) { await p.waitForTimeout(1300); await ctx.setGeolocation({ latitude: 40 + i * 60 / 111195, longitude: -105.25, accuracy: 5 }); }
        await p.waitForFunction(() => /^0\.1 miles/.test(document.getElementById('coDrive').innerText)); n++;
        eq(await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem(keptName('drive')))).sort()), ['from', 'gap', 'm', 'moved', 'on'], `${at}: kept without where it was`);
        // the page is closed on the way and opened again: it goes on, and says that a part may be missing
        await p.reload(); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && !document.getElementById('coDrive').hidden); ok(/^0\.1 miles Recording/.test(await strip()), `${at}: goes on after a reload`);
        eq(await p.evaluate(() => { const r = document.querySelector('#coDrive .btn').getBoundingClientRect(); return r.height >= 43.9 && r.right <= innerWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; }), true, `${at}: the strip fits`);
        await p.click('#coDrive [data-co="stop"]'); eq(await p.inputValue('#coIn'), '0.1 miles to ', `${at}: the miles are filled in`);
        ok((await text('#coBg .td-hint')).some(t => /check the miles/.test(t)), `${at}: a part may be a straight line`); ok(/^0\.1 miles Not logged yet/.test(await strip()), `${at}: stopped, not logged yet`);
        await p.keyboard.press('Escape'); ok(/Log it$/.test(await strip()), `${at}: still there after Esc`); await p.click('#coDrive [data-co="stop"]');
        eq(await text('#coAgainBox .btn'), [`To ${who}`], `${at}: where to, with one tap`); await p.click('#coAgainBox .btn'); ok((await text('#coRead'))[0].startsWith(`0.1 miles · Today · ${who}`), `${at}: ${await text('#coRead')}`);
        await save(); eq([await strip(), await p.evaluate(() => localStorage.getItem(keptName('drive')))], ['', null], `${at}: logged, so nothing of it stays`);
        eq(await p.evaluate(() => { const x = coData().items.find(i => i.m === 0.1); return [x.t, x.p, !!x.c, x.d === isoToday()]; }), ['{c}', 'Client visit', true, true], `${at}: in the log`);
        // not wanted after all, and Undo
        await p.evaluate(() => { _coBack = { on: false, miles: 7.5, from: Date.now(), parked: false, gap: false }; coDriveDraw(); }); await p.click('#coDrive [data-co="stop"]'); await p.click('#coForm [data-co="drop"]'); await closed(); eq(await strip(), '', `${at}: dropped`);
        await undo(); ok(/^7\.5 miles Not logged yet/.test(await strip()), `${at}: Undo brings it back`); await p.click('#coDrive [data-co="stop"]'); await p.click('#coForm [data-co="drop"]'); await closed();
      }
      // clean for the next size
      await p.evaluate(async () => { for (const x of [...coData().items]) await fetch('/api/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id: x.id }) }); });
      eq(errors, [], `${at}: no errors on the page`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`costs: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
