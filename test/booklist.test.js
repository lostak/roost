'use strict';
// A carrier's own list of clients against the statements (the BOOK AGAINST A CARRIER'S LIST block, the same in Roost and
// HiStak): which line is which client, by number and by name; who was never paid for, whose pay stopped, who is ending or has
// ended, who isn't on it; what a partial list may not be used to say; then the card itself with a CSV and a spreadsheet, on a
// phone and a computer, and that nothing of the file is sent or kept. Every case worked out by hand, synthetic data only.
// Run: node test/booklist.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const S = require('../sheetread.js');
const ROOT = path.join(__dirname, '..'), src = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).map(t => (/\/\/ =+ BOOK AGAINST A CARRIER'S LIST =+[\s\S]*?\nlet BKL=null;/.exec(t) || [])[0]).find(Boolean);
const B = vm.runInNewContext(src + '\n({who:bklWho,same:bklSame,id:bklId,rows:bklRows,build:bklBuild})', { Date, Map, Set, Object, String, Number, Math });
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
const TODAY = '2026-12-30', MA = 'Medicare Advantage', PD = 'Part D (PDP)';

// ---- who is who ----
for (const [a, b, want] of [['SAMPLE, JANE Q', 'SAMPLE, JANE', true], ['SAMPLE JR, JOHN', 'SAMPLE, JOHN', true], ['O\'NEIL, PAT', 'ONEIL, PAT', true], ['DEMO-SMITH, ANA', 'DEMO SMITH, ANA', true], ['MUÑOZ, JOSÉ', 'MUNOZ, JOSE', true], ['DEMO, CHRIS', 'DEMO, CHRISTINE', true],
  ['DEMO, JO', 'DEMO, JOAN', false], ['DEMO, ANN', 'SAMPLE, ANN', false], ['DEMO, BOB', 'DEMO, KATE', false], ['DEMO', 'DEMO', false]]) eq(B.same(B.who(a), B.who(b)), want, `${a} and ${b}`);
eq([B.id('00-12 34-a'), B.id(null), B.id(5001)], ['1234A', '', '5001'], 'numbers as they are compared');

// ---- the file ----
const read = (rows, o) => { const g = S.guess(rows, { name: (o && o.name) || 'list.csv' }); return B.rows(rows, g, { read: S, today: TODAY, carrier: g.carrier, ...o }); };
const HEAD = ['First Name', 'Last Name', 'Member ID', 'Plan Name', 'Effective Date', 'Term Date', 'Status', 'DOB', 'Agent Status'];
{
  const r = read([['Humana Active Members'], [], HEAD, ['Jane', 'Sample', 'H1', 'Humana Gold Plus H1036 (HMO)', '01/01/2025', '12/31/9999', 'Active', '03/04/1955', 'Terminated'], ['Bo', 'Demo', 'H2', 'Humana Gold Plus H1036 (HMO)', '01/01/2025', '11/30/2026', 'Active', '', ''],
    ['Cy', 'Demo', 'H3', 'Humana Walmart PDP', '01/01/2025', '', 'Terminated', '', ''], ['Di', 'Demo', 'H4', 'Humana Gold Plus H1036 (HMO)', '01/01/2027', '', 'Active', '', ''], ['Ed', 'Demo', 'H5', 'HumanaChoice H5216 (PPO)', '01/01/2025', '01/31/2027', 'Active - future termination', '', ''], ['Flo', 'Demo', 'H6', '', '', '', 'Pending', '', ''], ['', '', '', '', '', '', '', '', '']]);
  eq(r.map(x => [x.name, x.policy, x.line, x.carrier, x.eff, x.end, x.st]), [['SAMPLE, JANE', 'H1', MA, 'Humana', '2025-01-01', null, 'on'], ['DEMO, BO', 'H2', MA, 'Humana', '2025-01-01', '2026-11-30', 'off'], ['DEMO, CY', 'H3', PD, 'Humana', '2025-01-01', null, 'off'],
    ['DEMO, DI', 'H4', MA, 'Humana', '2027-01-01', null, 'soon'], ['DEMO, ED', 'H5', MA, 'Humana', '2025-01-01', '2027-01-31', 'on'], ['DEMO, FLO', 'H6', '', 'Humana', null, null, 'soon']], 'the line above the names, a far-off end date, an end date that passed, a status, a start to come; the agent’s own status is not the client’s');
  ok(!JSON.stringify(r).includes('1955'), 'no date of birth is taken');
  const two = read([['Member Name', 'Policy Number', 'Carrier', 'Plan'], ['Sample, Jane Q', '77', 'UHC', 'AARP Medicare Advantage'], ['TOTAL', '', '', '1'], ['Kay Demo', '78', 'Aetna', 'Aetna Medicare Premier (PPO)']]); eq(two.map(x => [x.name, x.carrier, x.st]), [['SAMPLE, JANE Q', 'UnitedHealthcare', 'on'], ['DEMO, KAY', 'Aetna', 'on']], 'several companies in one list; no status: on it means active');
}
// ---- against the statements ----
const P = (client, policy, status, first, last, family, carrier) => ({ client, policy, status, first, last, family: family || MA, carrier: carrier || 'Humana' });
const L = (name, policy, o) => ({ name, policy, product: '', line: MA, carrier: 'Humana', eff: '2025-01-01', end: null, st: 'on', ...o });
const go = (l, p, y) => { const r = B.build(l, p, { today: TODAY, year: y }); return r; }, names = l => l.map(x => x.client || x.name), pick = r => ({ unpaid: names(r.unpaid), stopped: names(r.stopped), leaving: names(r.leaving), ended: names(r.ended), absent: names(r.absent), fine: r.fine, fresh: r.fresh });
const NONE = { unpaid: [], stopped: [], leaving: [], ended: [], absent: [], fine: 0, fresh: 0 };
const MINE = [P('SAMPLE, ANN', 'A1', 'Yes', '2025-01-10', '2026-12-09'), P('SAMPLE, BEA', 'A2', 'Yes', '2025-01-10', '2026-12-09'), P('SAMPLE, CAL', 'A3', 'Yes', '2025-01-10', '2026-12-09'), P('SAMPLE, DOT', 'A4', 'No', '2024-01-10', '2026-03-11')];
const LIST = [L('SAMPLE, ANN', 'A1'), L('SAMPLE, BEA', 'M-900'), L('SAMPLE, CAL', 'A3'), L('SAMPLE, DOT', 'A4')];
{
  const r = go([...LIST, L('NEW, NORA', 'X1'), L('LATE, LEE', 'X2', { eff: '2026-12-01' }), L('SOON, SAM', 'X3', { st: 'soon', eff: '2027-02-01' }), L('GONE, GUS', 'X4', { st: 'off', end: '2026-06-30' })], MINE, { ['Humana|' + MA]: 347 });
  eq(pick(r), { ...NONE, unpaid: ['NEW, NORA'], stopped: ['SAMPLE, DOT'], fine: 3, fresh: 2 }, 'by number, by name when the number is another; a month old is too new; one that left before you were paid isn’t asked about');
  eq([r.stopped[0].last, r.stopped[0].policy, r.year], ['2026-03-11', 'A4', 694], 'when it stopped, under your own number, and $347 a year for each of the two');
}
eq(pick(go([...LIST.slice(0, 3), L('SAMPLE, DOT', 'Z', { line: PD })], MINE)), { ...NONE, unpaid: ['SAMPLE, DOT'], fine: 3 }, 'another kind of plan of somebody you have: never paid for');
eq(pick(go([L('SAMPLE, ANN', 'A1', { end: '2027-01-31' }), L('SAMPLE, BEA', 'A2', { st: 'off', end: '2026-11-30' }), ...LIST.slice(2)], MINE)), { ...NONE, stopped: ['SAMPLE, DOT'], leaving: ['SAMPLE, ANN'], ended: ['SAMPLE, BEA'], fine: 1 }, 'an end date to come, and one that passed');
eq(pick(go([L('SAMPLE, BEA', 'A2', { st: 'off', end: '2026-11-30' }), L('SAMPLE, BEA', 'A9'), ...LIST.slice(2, 3), L('SAMPLE, ANN', 'A1')], MINE)), { ...NONE, fine: 3 }, 'an old plan that ended and the new one: still there');
eq(pick(go([L('SAMPLE, ANN', 'A1'), L('SAMPLE, BEA', 'A2'), L('SAMPLE, CAL', 'A3')], [...MINE.slice(0, 3), P('SAMPLE, EVE', 'A5', 'Yes', '2025-01-10', '2026-12-09'), P('SAMPLE, FAY', 'A6', 'Yes', '2025-01-10', '2026-12-09', 'Med Supp'), P('SAMPLE, GIL', 'B1', 'Yes', '2025-01-10', '2026-12-09', MA, 'Aetna')])), { ...NONE, absent: ['SAMPLE, EVE'], fine: 3 }, 'paid and not on it; another line or another company isn’t this list’s business');
{ const r = go([L('SAMPLE, ANN', 'A1'), L('NEW, NORA', 'X1')], MINE); eq([pick(r), r.part], [{ ...NONE, unpaid: ['NEW, NORA'], fine: 1 }, { carrier: 'Humana', on: 1, of: 3 }], 'a list with only some of them says nothing about the others'); }
eq(pick(go([L('SAMPLE, ANN', 'A1')], [P('SAMPLE, ANN', 'A1', 'No Residual', '2026-02-11', '2026-02-11')])), { ...NONE, fine: 1 }, 'paid once for the first year: nothing due yet'); eq(pick(go([L('SAMPLE, ANN', 'A1')], [P('SAMPLE, ANN', 'A1', 'No Residual', '2025-02-12', '2025-02-12')])), { ...NONE, stopped: ['SAMPLE, ANN'] }, '... and never for a second year: stopped');
eq(pick(go([L('TWIN, JO', 'T1'), L('TWIN, JOE', 'T2')], [P('TWIN, JOE', 'Q', 'Yes', '2025-01-10', '2026-12-09')])), { ...NONE, unpaid: ['TWIN, JO'], fine: 1 }, 'a short name isn’t taken for a longer one'); eq(pick(go([], MINE)), NONE, 'nothing in it');
ok(B.build([L('NEW, NORA', 'X1'), L('NEW, NORA', 'X1')], MINE, { today: TODAY }).unpaid.length === 1, 'the same person twice is one');

// ---- the card ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`booklist: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'), { buildSummary } = require('../aggregate.js'); await H.start(); const b = await chromium.launch(), errs = [], book = require('./sheetread.test.js').book;
  const D = buildSummary(H.BOOK, {}), count = {}; for (const c of D.clients.list) for (const d of c.detail) if (d.status === 'Yes' && d.family === MA) (count[d.carrier] = count[d.carrier] || []).push({ client: c.client, ...d }); const [car, mine] = Object.entries(count).sort((a, z) => z[1].length - a[1].length)[0]; ok(mine.length >= 4, 'the made-up book has some at ' + car);
  const nm = c => c.split(', '), rows = [[car + ' Book of Business'], ['First Name', 'Last Name', 'Member ID', 'Plan Name', 'Effective Date', 'Status', 'Phone'], ...mine.slice(0, -1).map((m, i) => [nm(m.client)[1], nm(m.client)[0], 'M' + (7000 + i), 'Plan H1036 (HMO)', '2021-01-01', 'Active', i ? '' : '303-555-0144']), ['Nora', 'Newfield', 'M8001', 'Plan H1036 (HMO)', '2022-02-01', 'Active', '']];
  const csv = Buffer.from(rows.map(r => r.join(',')).join('\r\n')), xl = Buffer.from(book({ Members: rows }));
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] }); await ctx.addCookies(H.cookieFor());
    const p = await ctx.newPage(), sent = []; p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (r.method() !== 'GET') sent.push(r.url()); }); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2022-09-02T18:00:00Z'));
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('check')); const txt = s => p.locator(s).first().innerText().then(s => s.replace(/\u00a0/g, ' ')); ok(/read on this device/.test(await txt('#bklCard')), w + 'says where it is read');
    await p.setInputFiles('#bklFile', phone ? { name: 'members.csv', mimeType: 'text/csv', buffer: csv } : { name: 'members.xlsx', mimeType: 'application/octet-stream', buffer: xl }); await p.waitForFunction(() => BKL && BKL.res, null, { timeout: 15000 });
    const R = await p.evaluate(() => { const r = BKL.res; return [r.unpaid.map(x => x.name), r.fine + r.stopped.length, r.absent.map(x => x.client), !!BKL.fill]; }); eq(R, [['NEWFIELD, NORA'], mine.length - 1, [mine[mine.length - 1].client], true], w + 'found, by name alone');
    ok((await txt('#bklCard')).includes('Newfield, Nora') && !/data-[a-z]+="[^"]*NEWFIELD/i.test(await p.locator('#bklCard').innerHTML()), w + 'shown, with no name in the markup');
    await p.click('#bklCard [data-bkl="copy"]'); ok(/^These clients are active on my list with you, and I have not been paid for them\.[\s\S]*- Newfield, Nora, policy M8001, effective Feb\s1, 2022/.test(await p.evaluate(() => navigator.clipboard.readText())), w + 'copied for an email');
    eq(await p.evaluate(() => bklCsvRows(BKL.res)[0].slice(0, 6)), ['Never paid', 'Newfield, Nora', 'M8001', car, MA, '2022-02-01'], w + 'the CSV');
    eq(await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('#bklCard .btn')].every(e => e.offsetHeight >= 40)]), [true, true], w + 'fits, with room for a finger');
    await p.click('#bklCard [data-bkl="ask"][data-k="unpaid"]'); await p.waitForSelector('#view-disputes.active #dpFormCard:not([hidden])'); eq(await p.evaluate(() => [document.getElementById('dpCarrier').value, document.getElementById('dpKind').value]), [car, 'advance'], w + 'asking opens the dispute, filled in');
    await p.evaluate(() => gotoView('check')); await p.click('#bklCard [data-bkl="fill"]'); await p.waitForSelector('#view-touch.active #tcPreview:not([hidden])'); ok(/\(303\) 555-0144/.test(await txt('#tcPvList')), w + 'its phone number can be kept');
    await p.evaluate(() => gotoView('check')); eq(await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('bookChecks')))), [car], w + 'only the day is kept'); ok(!sent.some(u => !/\/api\/(?:activity|seen|ping)/.test(u)), w + 'nothing is sent: ' + sent.join(' ')); ok(!(await p.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes('NEWFIELD'), w + 'no name is kept');
    await p.click('#bklCard [data-bkl="close"]'); ok(/Checked before/.test(await txt('#bklCard')), w + 'closed');
    // a file that isn't one; a list with no company; the same list dropped on Upload
    await p.setInputFiles('#bklFile', { name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('Color,Size\nred,4\nblue,5\n') }); await p.waitForFunction(() => /names/.test(document.getElementById('bklSay').textContent)); n++;
    await p.setInputFiles('#bklFile', { name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.slice(1).map(r => r.join(',')).join('\n')) }); await p.waitForSelector('#bklCar'); await p.selectOption('#bklCar', car); await p.waitForFunction(() => BKL.res.unpaid.length === 1 && !BKL.ask); n++; await p.click('#bklCard [data-bkl="close"]');
    await p.evaluate(() => openUpload()); await p.setInputFiles('#fileInput', { name: 'members.csv', mimeType: 'text/csv', buffer: csv }); await p.waitForSelector('#slBk'); await p.click('#slBk'); await p.waitForFunction(() => BKL && BKL.res.unpaid.length === 1 && document.querySelector('#view-check.active') && !document.querySelector('#uploadModal.open')); n++;
    await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`booklist: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
