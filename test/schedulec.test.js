// The year's costs by the lines of Schedule C, and the ZIP for whoever does the taxes: every cent on one line, the same
// total as Expenses and Taxes, and what's in the ZIP. The same file in Roost and HiStak. Run: node test/schedulec.test.js
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const C = require('../costs.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const D = '2026-08-03', cost = (g, a, t, d) => ({ id: 'k', d: d || D, a, g, t }), of = (items, typed, odo) => { const y = C.yearOf(items, 2026, odo); return C.scheduleC(items, 2026, typed || {}, y); };

const items = [cost('leads', 400, 'Leads'), cost('marketing', 50.5, 'Flyers'), cost('eo', 540, 'E&O'), cost('eo', 90, 'Nebraska license'), cost('eo', 175, 'AHIP'), cost('eo', 30, 'E&O certificate'), cost('crm', 89, 'Dialer'), cost('staff', 2100, 'VA'), cost('meals', 77.01, 'Lunch'), cost('parking', 6, 'Parking'),
  cost('travel', 210, 'Hotel'), cost('phone', 65, 'Phone'), cost('office', 12, 'Stamps'), cost('office', 400, 'Office rent'), cost('gas', 42, 'Gas'), cost('other', 5, 'Thing'), cost('crm', 1000, 'Last year', '2025-05-05'), { id: 'k', d: D, m: 100, t: 'The bank' }, { id: 'k', d: '2026-02-01', m: 10, t: 'The bank' }];
const S = of(items, { leads: 1000, crm: 11 }, 500);
eq(S.lines.map(l => [l.line, l.amount]), [['8', 1450.5], ['9', 89.25], ['11', 2100], ['15', 570], ['18', 12], ['20b', 400], ['23', 265], ['24a', 210], ['24b', 38.51], ['25', 65], ['27b', 105]], 'each on its line, in the order of the form');
eq(S.lines[0].from, [['Leads', 1400], ['Marketing', 50.5]], 'what is in it'); eq(S.lines[1].from, [['110 miles at the IRS rate', 83.25], ['Parking & tolls', 6]], 'the drives at the rate of their day, and parking beside them'); eq(S.lines[8].from, [['half of $77.01', 38.51]], 'half of the meals');
eq([S.staff, S.miles, S.no_receipt > 0], [2100, { work: 110, other: 390, drives: 2, first: '2026-02-01', last: '2026-08-03' }, true], 'the car, and what was paid to people');
eq(of([], {}), { lines: [], total: 0, home: 0, staff: 0, miles: { work: 0, other: null, drives: 0, first: '', last: '' }, no_receipt: 0 }, 'an empty year');
for (const [g, t, l] of [['eo', 'Errors and omissions', '15'], ['eo', 'CE class', '23'], ['eo', 'NIPR', '23'], ['eo', 'E&O / licensing', '15'], ['office', 'Rental', '18'], ['office', 'Coworking', '20b'], ['nope', '', '27b']]) eq(C.lineOf(g, t), l, `${t || g}: line ${l}`);
// the room at home: $5 a square foot, 300 at most, for the months it was used; it lowers the tax and isn't money spent
{ let st = null; const act = o => { st = C.applyAction(st, Object.assign({ action: 'home', year: 2026 }, o), D).state; return st.h; }, year = () => C.buildCosts(st, [], { today: D }).years[2026];
  for (const [feet, months, keep, worth] of [['150', '', { a: 150 }, 750], ['300', '12', { a: 300 }, 1500], ['420', '', { a: 420 }, 1500], ['120', '7', { a: 120, m: 7 }, 350], ['100', '1', { a: 100, m: 1 }, 41.67]]) { eq(act({ feet, months }), { 2026: keep }, `${feet} for ${months || 12}: as it is kept`); eq([year().home.worth, C.together({ leads: 100 }, year())], [worth, { rows: [{ k: 'leads', label: 'Leads', typed: 100, logged: 0, amount: 100, deductible: 100 }], total: 100, deductible: Math.round((100 + worth) * 100) / 100, home: worth }], `${feet} for ${months || 12}: off the taxable profit, and no money spent`); const s = C.scheduleC([], 2026, { leads: 100 }, year()); eq([s.total, s.home], [100, worth], 'line 28 and line 30'); }
  for (const o of [{ feet: '0' }, { feet: 'big' }, { feet: '9000' }, { feet: '100', months: '13' }, { feet: '100', months: '0' }, { feet: '100', year: 1999 }]) assert.throws(() => act(o), JSON.stringify(o)), n++;
  ok(!C.isEmptyState(st), 'a year with only the room in it is kept'); eq(C.sanitizeState(JSON.parse(JSON.stringify(st))), st, 'and read back the same'); eq(C.sanitizeState({ h: { 2026: { a: -1 }, 2025: { a: 1e9 }, x: { a: 5 }, 2024: 7 } }).h, undefined, 'nonsense is left out'); eq(act({ feet: '' }), undefined, 'cleared'); ok(C.isEmptyState(st), 'and nothing is left of it'); }
{ // any year: every cent on a line, and the total is the one the other pages use
  let seed = 11; const rnd = m => (seed = (seed * 16807) % 2147483647) % m, words = ['E&O', 'License', 'Office rent', 'Stamps', 'Lunch', 'x'];
  for (let k = 0; k < 400; k++) {
    const l = Array.from({ length: rnd(30) }, () => (rnd(5) ? cost(C.KINDS[rnd(C.KINDS.length)].k, 0.01 * (1 + rnd(99999)), words[rnd(6)]) : { id: 'k', d: rnd(2) ? D : '2026-03-03', m: (1 + rnd(900)) / 10, t: 'x' })), typed = {}; for (const x of C.KINDS) if (!rnd(4)) typed[x.k] = rnd(500000) / 100;
    for (const x of l) if (x.a) x.a = Math.round(x.a * 100) / 100;
    const y = C.yearOf(l, 2026), s = C.scheduleC(l, 2026, typed, y); eq([s.total, Math.round(s.lines.reduce((a, x) => a + x.amount, 0) * 100)], [C.together(typed, y).deductible, Math.round(s.total * 100)], `year ${k}`);
  }
}

// the files in a ZIP, by its own directory
function unzip(b) { const out = {}; let at = b.readUInt32LE(b.length - 6); for (let k = b.readUInt16LE(b.length - 12); k > 0; k--) { const size = b.readUInt32LE(at + 24), nl = b.readUInt16LE(at + 28), head = b.readUInt32LE(at + 42), name = b.toString('utf8', at + 46, at + 46 + nl), from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), data = b.subarray(from, from + size); assert.strictEqual(zlib.crc32 ? zlib.crc32(data) : b.readUInt32LE(at + 16), b.readUInt32LE(at + 16)); out[name] = data; at += 46 + nl + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32); } return out; }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`schedulec: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tax-')), browser = await chromium.launch();
  try {
    for (const [w, h, touch] of [[360, 760, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const Y = await p.evaluate(() => { startTour = () => {}; gotoView('yearend'); return _coYe.year; }), text = q => p.evaluate(s => [...document.querySelectorAll(s)].map(e => e.innerText.replace(/\s+/g, ' ').trim()), q), m2 = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      ok((await text('#coSch'))[0].includes(`No costs in ${Y} yet`), `${at}: nothing logged yet`);
      const add = b => p.evaluate(o => coPost(o), b);
      await add({ action: 'cost', date: `${Y}-03-04`, amount: 2100, kind: 'staff', text: 'VA <b>' }); await add({ action: 'cost', date: `${Y}-03-05`, amount: 100, kind: 'meals', text: 'Lunch' }); await add({ action: 'cost', date: `${Y}-03-05`, amount: 59.98, kind: 'crm', text: 'Zoom' }); await add({ action: 'drive', date: `${Y}-03-06`, miles: 10, where: 'The bank' });
      await p.evaluate(() => { const c = _coYe.by_carrier[0].carrier; const all = load1099(); (all[_coYe.year] = all[_coYe.year] || {})[c] = 1000; save1099(all); renderYearEnd(); });
      // the room at home, typed on Expenses
      ok((await text('#coSch .co-todo li')).some(t => /room at home/.test(t)), `${at}: asks about a room at home`); const before = await p.evaluate(y => { EXP_YEAR = y; gotoView('expenses'); coDraw(); return yeExpenses(y).total; }, Y);
      await p.fill('#coHome', '120'); await p.press('#coHome', 'Tab'); await p.waitForSelector('#coHomeM'); await p.fill('#coHomeM', '6'); await p.press('#coHomeM', 'Tab'); await p.waitForFunction(() => /\$300\.00 off your/.test(document.querySelector('.co-home').textContent)); eq(await p.evaluate(y => yeExpenses(y).total, Y), Math.round((before + 300) * 100) / 100, `${at}: off the profit on the year's report`);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.co-home input')].every(e => e.getBoundingClientRect().height >= 43.9)), `${at}: the fields fit`); if (process.env.SHOT) { await p.evaluate(() => document.querySelector('.co-home').scrollIntoView({ block: 'center' })); await p.screenshot({ path: path.join(process.env.SHOT, `home-${w}.png`) }); }
      await p.evaluate(() => gotoView('yearend'));
      const s = await p.evaluate(() => { const S = coSchData(_coYe); return { gross: S.gross, total: S.total, home: S.home, net: S.net, x: yeExpenses(_coYe.year).total }; }), rows = await text('#coSch tr');
      eq([Math.round((s.total + s.home) * 100), s.home, Math.round(s.net * 100)], [Math.round(s.x * 100), 300, Math.round((s.gross - s.total - 300) * 100)], `${at}: the report's own figures`); eq(rows.map(r => r.split(' · ')[0]), ['Line 1', 'Line 9', 'Line 11', 'Line 24b', 'Line 27b', 'Line 28', 'Line 30', 'Line 31', 'Line 44'], `${at}: the lines`); ok(rows[2] === 'Line 11 · Contract labor Staff / VA $2,100.00' && rows[7].endsWith(m2(s.net)) && rows[6] === 'Line 30 · Home office 120 square feet, 6 months, at $5 each $300.00', `${at}: ${rows[2]} / ${rows[6]} / ${rows[7]}`);
      eq([(await text('#coSch .co-todo li')).some(t => /2 costs have no receipt/.test(t)), (await text('#coSch .co-todo li')).some(t => t.includes(Y < 2026 ? 'you paid $600 or more' : 'you paid $2,000 or more')), (await text('#coSch .co-todo li')).some(t => /all the miles on your car/.test(t))], [true, true, true], `${at}: what's still to do (${(await text('#coSch .co-todo'))[0]})`);
      eq(await p.evaluate(() => [coOwe1099(2025, 599), coOwe1099(2026, 1999.99), /January 31, 2028/.test(coOwe1099(2027, 5000)), /February 1, 2027/.test(coOwe1099(2026, 2000)), /\$600.*February 2, 2026/.test(coOwe1099(2025, 600))]), ['', '', true, true, true], `${at}: the limit and the day of a 1099-NEC`);
      if (process.env.SHOT) { await p.evaluate(() => document.getElementById('coSch').scrollIntoView()); await p.screenshot({ path: path.join(process.env.SHOT, `sch-${w}.png`) }); }
      ok(await p.evaluate(() => { const c = document.getElementById('coSch'), r = c.getBoundingClientRect(); return document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...c.querySelectorAll('table,td,button,p')].every(e => { const q = e.getBoundingClientRect(); return q.right <= r.right - parseFloat(getComputedStyle(c).paddingRight) + 1 && e.scrollWidth <= e.clientWidth + 1; }) && c.querySelector('.co-pack').getBoundingClientRect().height >= 43.9; }), `${at}: it fits`);
      // the ZIP
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#coSch [data-co="pack"]')]), f = path.join(dir, 'x.zip'); await d.saveAs(f); const z = unzip(fs.readFileSync(f)); eq([d.suggestedFilename(), Object.keys(z)], [`tax-${Y}.zip`, [`1 Summary ${Y}.html`, `2 Income ${Y}.csv`, `3 Costs ${Y}.csv`, `4 Mileage log ${Y}.csv`]], `${at}: what's in it`);
      const html = z[`1 Summary ${Y}.html`].toString(), q = await ctx.newPage(); await q.goto('about:blank'); await q.setContent(html); const said = (await q.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
      ok(said.includes(`Tax summary ${Y}`) && said.includes(m2(s.net)) && said.includes('Line 11 · Contract labor') && said.includes('Income by carrier') && said.includes('Line 30 · Business use of home') && said.includes('Line 44a · Business miles') && said.includes('Estimated tax you marked paid 1st payment') && said.includes(`the 1099 says $1,000.00`) && !/undefined|NaN|null|\[object|\d{4}-\d\d-\d\d|(?:Q\d|Earned) \d+\.\d/.test(said), `${at}: the summary (${(said.match(/.{40}(undefined|NaN|null|\[object|\d{4}-\d\d-\d\d|(?:Q\d|Earned) \d+\.\d).{20}/) || [said.slice(0, 200)])[0]})`); eq(await q.evaluate(() => document.querySelectorAll('script,b').length), 0, `${at}: and only words in it`); if (process.env.SHOT) await q.screenshot({ path: path.join(process.env.SHOT, `sum-${w}.png`), fullPage: true }); await q.close();
      ok(z[`3 Costs ${Y}.csv`].toString().includes('VA') && z[`4 Mileage log ${Y}.csv`].toString().includes('The bank') && z[`2 Income ${Y}.csv`].toString().includes('Year total'), `${at}: the lists`);
      await p.evaluate(async () => { for (const x of [...coData().items]) await coPost({ action: 'delete', id: x.id }); await coPost({ action: 'home', year: _coYe.year, feet: '' }); }); eq(errors, [], `${at}: no errors on the page`); await ctx.close();
    }
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(`schedulec: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
