'use strict';
// A commission statement on paper, or a PDF from a company Roost and HiStak don't know by heart (sheetread.js laid, receiptread.js
// twice and unrule, the page block "company lists"). First the parts on their own; then the real page with the real readers:
// PDFs in many layouts, photos at a tilt in a shadow, one held sideways, a scan inside a PDF, two pages in two photos. What is
// read is compared with what was printed, line by line, and a line put right by hand counts. The same file in Roost and HiStak.
// Run: node test/paperstatement.test.js        (SHOT=<folder> keeps pictures, SEEDS=1,2,3 other layouts)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../sheetread.js'), R = require('../receiptread.js');
const { gen } = require('./fixtures/papers.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- words on a page, by hand ----
const line = (y, cells, h) => cells.map(([x, t]) => ({ t, x0: x, x1: x + t.length * 6, y0: y, y1: y + (h || 10) }));
const page = (rows, more) => ({ words: rows.flat(), slope: 0, ...more });
const read = (pages, set, o) => { const sh = S.laid(pages, o).sheets[0].rows, g = S.guess(sh, { name: 'x.pdf' }); return { g, sh, r: S.build(sh, { head: g.head, map: g.map, paid: g.paid || '2027-01-15', carrier: g.carrier || 'Humana', kind: 'auto', order: g.order, ...set }) }; };
const items = r => r.statements.flatMap(s => s.items).map(i => [i.client, i.policy, i.payable]);
const HEAD = [[20, 'Member Name'], [160, 'Policy Number'], [300, 'Plan'], [460, 'Commission']];
{
  const { r, g } = read([page([line(20, [[20, 'Commission Statement']]), line(40, [[20, 'Payment Date: 01/15/2027']]), line(70, HEAD), line(90, [[20, 'DEMO, JANE'], [160, 'H1234567'], [300, 'Gold Plus HMO'], [480, '25.00']]), line(110, [[20, 'TESTER, BOB'], [160, 'H7654321'], [300, 'Gold Plus HMO'], [474, '(40.50)']]), line(130, [[20, 'Total'], [474, '(15.50)']])])]);
  eq(items(r), [['DEMO, JANE', 'H1234567', 25], ['TESTER, BOB', 'H7654321', -40.5]], 'a small statement, line by line'); eq([r.total, r.own, g.paid], [-15.5, -15.5, '2027-01-15'], '... its total, its own total and the day it was paid');
}
{ // a name too long for its column goes on below, and a heading says what the payments under it are
  const { r } = read([page([line(70, HEAD), line(90, [[20, 'Renewals']]), line(110, [[20, 'PLACEHOLDER,'], [160, 'H1234567'], [300, 'Gold Plus HMO'], [480, '25.00']]), line(121, [[20, 'ALEXANDRIA']]), line(140, [[20, 'TESTER, BOB'], [160, 'H7654321'], [300, 'Gold Plus HMO'], [480, '30.00']]), line(160, [[20, 'Chargebacks']]), line(180, [[20, 'DEMO, SAM'], [160, 'H1112223'], [300, 'Gold Plus HMO'], [474, '-90.00']])])]);
  eq(items(r).sort(), [['DEMO, SAM', 'H1112223', -90], ['PLACEHOLDER, ALEXANDRIA', 'H1234567', 25], ['TESTER, BOB', 'H7654321', 30]], 'a name on two lines is one client'); eq(r.statements[0].items.map(i => i.section).sort(), ['chargebacks', 'commission', 'commission'], 'the headings say which payments were taken back');
}
// pdf.js' pieces of a page lying on its side stand up
{ const it = (str, x, y) => ({ str, transform: [0, 10, -10, 0, x, y], width: str.length * 6, height: 10 }), p = S.pageOf([it('Member', 100, 50), it('Policy', 100, 200), it('DEMO', 120, 50)], [0, 1, 1, 0, 0, 0]); ok(p.words.length === 3 && Math.abs(p.words[0].y0 - p.words[1].y0) < 1 && p.words[0].x0 < p.words[1].x0 && p.words[2].y0 > p.words[0].y0, 'a page printed sideways reads upright'); }
{ // a part's sum whose words are cut off at the edge of a photo is no payment
  const L = [[70, HEAD], [90, [[20, 'DEMO, JANE'], [160, 'H1234567'], [300, 'Gold Plus HMO'], [480, '25.00']]], [110, [[20, 'TESTER, BOB'], [160, 'H7654321'], [300, 'Gold Plus HMO'], [480, '30.00']]], [130, [[20, 'al for Aetna'], [480, '55.00']]], [150, [[20, 'DEMO, SAM'], [160, 'H1112223'], [300, 'Gold Plus HMO'], [480, '12.00']]], [170, [[20, 'igna'], [480, '12.00']]], [190, [[20, 'DEMO, KIM'], [480, '9.00']]]];
  eq(read([page(L.map(([y, c]) => line(y, c)))]).r.total, 76, 'two sums left out; a client without a policy number, whose amount is no sum, counts'); }
{ // a font that gives every space twice: two are one, not the gap between two columns
  const L = [[20, 'Member  Name'], [160, 'Policy  Number'], [300, 'Plan'], [460, 'Commission']], rows = [['SAMPLE,  OLIVE', 'W5550101', 'Value  Script  PDP', '4.58'], ['DEMO,  HENRY  Q', 'W5550102', 'Value  Script  PDP', '11.25']];
  eq(items(read([page([line(70, L), ...rows.map((r, i) => line(90 + i * 20, r.map((t, j) => [L[j][0], t])))])]).r), [['SAMPLE, OLIVE', 'W5550101', 4.58], ['DEMO, HENRY Q', 'W5550102', 11.25]], 'no word of a name is lost'); }
// a font that says every letter is as wide as the next column, and bold made by printing twice
{ const it = (str, x, y) => ({ str, transform: [9, 0, 0, 9, x, y], width: str.length * 9, height: 9 }), L = [[20, 'Member Name'], [110, 'Policy Number'], [200, 'Plan'], [320, 'Commission']], p = S.pageOf([...L.map(([x, t]) => it(t, x, 700)), ...L.map(([x, t]) => it(t, x + .4, 700)), ...[['SAMPLE, OLIVE', 'W5550101', 'Value Script PDP', '4.58'], ['DEMO, HENRY', 'W5550102', 'Value Script PDP', '11.25']].flatMap((r, i) => r.map((t, j) => it(t, L[j][0], 680 - i * 14)))], [1, 0, 0, -1, 0, 792]);
  eq(items(read([p]).r), [['SAMPLE, OLIVE', 'W5550101', 4.58], ['DEMO, HENRY', 'W5550102', 11.25]], 'each word once, in its own column'); }
assert.throws(() => S.laid([page([line(20, [[20, 'Dear agent, thank you for your business.']])])]), /No list of payments/); n++;

// ---- what a picture gets wrong, put right ----
{ // the point lost, a comma for it, a speck beside it, an O for a 0, a bar from a ruled line
  const W = [line(70, HEAD), ...[['1044'], ['7,18'], ['12.5O'], ['33.20', 'i'], ['21.00|'], ['5.10'], ['6.20'], ['8.30'], ['9.40'], ['4.50'], ['(247.20)!'], ['I(3.10)l'], ['!5.25'], ['6.35;']].map(([a, b], i) => [...line(90 + i * 20, [[20, 'DEMO, ' + 'ABCDEFGHIJKLMN'[i] + 'NN'], [160, 'H12345' + (10 + i)], [300, 'Gold Plus HMO'], [480, a]]), ...(b ? line(90 + i * 20, [[520, b]]) : [])])];
  eq(read([page(W, { photo: true })]).r.statements[0].items.map(i => i.payable).sort((a, b) => a - b), [-247.2, -3.1, 4.5, 5.1, 5.25, 6.2, 6.35, 7.18, 8.3, 9.4, 10.44, 12.5, 21, 33.2], 'fourteen amounts a reader got slightly wrong, a ruled line read as a mark beside some');
}
{ // a reader that lost the minus of one chargeback, or read one amount two ways: the statement's own total says which
  const rows = [['Client', 'Policy Number', 'Type', 'Amount Paid'], ['DEMO, JANE', 'H1234567', 'Chargeback', 139.52], ['DEMO, BOB', 'H1234568', 'Chargeback', -40], ['DEMO, SAM', 'H1234569', 'Renewal', 20.1], ['DEMO, KIM', 'H1234570', 'Renewal', 11], ['Total', '', '', -148.42]], set = { head: 0, map: { client: 0, policy: 1, kind: 2, amount: 3 }, paid: '2027-01-15', carrier: 'Humana', kind: 'auto', order: 'last' };
  const a = S.build(rows, set); eq([a.total, a.ask.back], [-148.42, 1], 'the one minus that was lost is found');
  const b = S.build([...rows.slice(0, 5), ['Total', '', '', 136.62]], { ...set, doubt: [[11, 17], [20.1, 26.1]] }); eq([b.total, b.unsure.size], [130.62, 2], 'two lines could each be the one: neither is touched, both are marked');
  const c = S.build([...rows.slice(0, 5), ['Total', '', '', 136.62]], { ...set, doubt: [[11, 17]] }); eq([c.total, c.unsure.size], [136.62, 0], 'one line could be: it is, and nothing is in doubt');
  const d = S.build(rows.slice(0, 5), { ...set, doubt: [[11, 17]] }); eq([d.total, [...d.unsure]], [130.62, [[4, 17]]], 'no total to go by: the line is marked with what else it could be');
}
{ // the book knows how its own clients and policies are written
  const rows = [['Client', 'Policy Number', 'Amount Paid'], ['DEMO, JANE', 'H12O4567', 5], ['DEM0, BOB', 'MA555123', 5], ['TESTER, SAM', 'W-7777777', 5], ['TESTER, KIM', 'W-7777779', 5]], g = S.guess(rows, {});
  const k = S.settle(rows, g, [{ policy: 'H1204567', client: 'DEMO, JANE' }, { policy: 'MA555123', client: 'DEMO, BOB' }, { policy: 'W-7777778', client: 'TESTER, SAM' }]);
  eq([k, rows.slice(1).map(r => r.slice(0, 2))], [3, [['DEMO, JANE', 'H1204567'], ['DEMO, BOB', 'MA555123'], ['TESTER, SAM', 'W-7777778'], ['TESTER, KIM', 'W-7777779']]], 'an O for a 0, a letter of a name, one wrong figure of the same client; somebody else keeps theirs');
}
{ // two readings of one picture
  const w = (t, c, x, y) => ({ t, c, x0: x, x1: x + 50, y0: y, y1: y + 12 }), T = R.twice({ words: [w('12.34', 60, 0, 0), w('DEMO', 90, 100, 0), w('B0B', 30, 200, 0)], slope: .01 }, { words: [w('12.84', 80, 1, 0), w('DEMQ', 50, 100, 0), w('BOB', 92, 200, 0), w('Total', 88, 0, 50), w('..', 90, 0, 90)], slope: 0 });
  eq([T.slope, T.words.map(x => [x.t, x.d || ''])], [.01, [['12.84', '12.34'], ['DEMO', ''], ['BOB', ''], ['Total', '']]], 'the surer one counts, a number keeps the other, what one missed the other adds');
}
eq([['Commission Statement', 'Member  Policy Number  Type  Commission', 'DEMO, JANE  H1234567  Renewal  25.00', 'Total  25.00'], ['INVOICE', 'E&O policy premium for member Pat Demo  $210.00', 'Total  $210.00'], ['Commission Statement', 'see the next page']].map(R.pays), [true, false, false], 'a commission statement is no receipt, and a bill for a policy is no commission statement');
{ // a table's lines go, its print stays
  const W = 600, H = 400, g = new Uint8ClampedArray(W * H).fill(255), box = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = 0; };
  box(20, 50, 580, 52); box(20, 50, 22, 350); box(20, 348, 580, 350); for (let x = 0; x < 560; x++) box(20 + x, 150 + (x >> 6), 21 + x, 152 + (x >> 6)); box(100, 80, 104, 110); box(100, 80, 125, 84); box(200, 200, 320, 240);
  const o = R.unrule(g, W, H), at = (x, y) => o[y * W + x]; eq([at(300, 50), at(21, 200), at(300, 349), at(400, 156)], [255, 255, 255, 255], 'straight, upright and slightly tilted lines are gone'); eq([at(101, 100), at(110, 82), at(250, 220)], [0, 0, 0], 'a letter and a dark field are not lines');
}

// ---- the page, with the real readers ----
const SHOT = process.env.SHOT, SEEDS = (process.env.SEEDS || '2,3,5,6,14,20,21,25').split(',').map(Number);
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`paperstatement: ${n} checks passed (the browser part skipped: no browser)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-')), browser = await chromium.launch(), mk = await browser.newPage(), cam = await (await browser.newContext({ viewport: { width: 900, height: 1164 }, deviceScaleFactor: 3.4 })).newPage(), errs = [];
  const open = async (w, scheme) => { const c = await browser.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 }, isMobile: w < 600, hasTouch: w < 600, colorScheme: scheme, deviceScaleFactor: SHOT ? 2 : 1, serviceWorkers: 'block' }); await c.addCookies(A.cookieFor()); const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); return p; };
  const give = async (p, files, input) => { await p.evaluate(() => { if (SL) slClose(0); document.getElementById('uploadResults').innerHTML = ''; openUpload(); }); await p.setInputFiles(input || '#fileInput', files); };
  const shown = p => p.waitForFunction(() => !document.getElementById('slPanel').hidden, null, { timeout: 25000 });
  const got = p => p.evaluate(() => ({ items: SL.res.statements.flatMap(s => s.items.map(i => ({ client: i.client, policy: i.policy, amount: i.payable, section: i.section, day: s.date }))), total: SL.res.total, own: SL.res.own, words: document.getElementById('slPanel').innerText, sheet: SL.rows.map(r => r.join(' | ')).join('\n') + '\nleft out: ' + JSON.stringify(SL.res.left) }));
  const key = x => [x.client, x.policy, x.amount.toFixed(2), x.section].join('|'), flat = x => [x.client.replace(/[^A-Z]/g, ''), x.amount.toFixed(2)].join('|');
  const snap = async (p, name) => { if (SHOT) await p.screenshot({ path: path.join(SHOT, name + '.png') }); };
  const desk = await open(1280, 'light'), phone = await open(390, 'dark');

  // PDFs: every line, every cent
  for (const [i, s] of SEEDS.entries()) {
    const G = gen(s), f = path.join(dir, `paper-${s}.pdf`), p = i % 2 ? phone : desk; await mk.setContent(G.html); fs.writeFileSync(f, await mk.pdf(G.pdf)); await give(p, f); await shown(p); const r = await got(p), say = `layout ${s} (${G.o.font}, ${G.o.group || 'no groups'}, ${G.o.money})`;
    eq(r.items.map(key).sort(), G.truth.map(key).sort(), say + ': every client, policy, amount and kind'); eq([r.total, [...new Set(r.items.map(x => x.day))]], [G.total, [G.pay]], say + ': the total and the day'); if (r.own != null) ok(r.words.includes('statement’s own total'), say + ': it says it adds up');
    ok(!/Read from a picture/.test(r.words), 'a PDF is not called a picture'); if (i < 2) await snap(p, 'pdf-' + i);
  }

  // photos: the paper on a table, at a tilt, in a shadow
  const photo = async (s, o) => {
    const G = gen(s), f = path.join(dir, `photo-${s}${o && o.name || ''}.jpg`); await cam.setContent(G.html + `<style>html{background:#8b7f70;}body{background:linear-gradient(115deg,#fff,#d9d4cc);min-width:740px;width:fit-content;min-height:960px;margin:20px auto!important;padding:30px;box-sizing:border-box;transform:rotate(${((s % 5) - 2) * .6}deg);color:#222}</style>`);
    if (o && o.cut) await cam.evaluate(([part, at]) => { const R = [...document.querySelectorAll('tbody tr')]; R.slice(part ? 0 : at, part ? at : R.length).forEach(r => r.remove()); if (part) { document.querySelector('thead').remove(); document.querySelector('h2').remove(); document.querySelector('.m').remove(); } }, o.cut);
    await cam.screenshot({ path: f, type: 'jpeg', quality: 82 });
    if (o && o.turn) { await cam.setContent('<canvas>'); const d = await cam.evaluate(async b => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))])), c = document.querySelector('canvas'), x = c.getContext('2d'); c.width = i.height; c.height = i.width; x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(i, 0, 0); return c.toDataURL('image/jpeg', .85).split(',')[1]; }, fs.readFileSync(f).toString('base64')); fs.writeFileSync(f, Buffer.from(d, 'base64')); }
    return { G, f };
  };
  const bag = (l, f) => l.map(f).sort(), same = (r, G, say) => { const want = bag(G.truth, x => x.amount.toFixed(2)), read = bag(r.items, x => x.amount.toFixed(2)); if (want.join() !== read.join()) console.log(say + ' was read as:\n' + r.sheet + '\nexpected ' + want.join(' ') + '\nread     ' + read.join(' ')); eq(bag(r.items, x => x.amount.toFixed(2)), bag(G.truth, x => x.amount.toFixed(2)), say + ': every amount'); const names = new Set(r.items.map(x => x.client.replace(/[^A-Z]/g, ''))), hit = G.truth.filter(x => names.has(x.client.replace(/[^A-Z]/g, ''))).length; ok(hit >= G.truth.length * .85, `${say}: the clients (${hit} of ${G.truth.length})`); };
  const snapIn = async (p, f) => { await give(p, f, '#shotInput'); await shown(p); return got(p); };
  { const { G, f } = await photo(102), r = await snapIn(phone, f); same(r, G, 'a photo on a phone'); ok(r.words.includes('statement’s own total') && !r.words.includes('Read from a picture'), '... which adds up to its own total, so nobody is asked to compare'); eq(await phone.locator('.sl-rows li').count(), G.truth.length, '... with every line shown'); await snap(phone, 'photo-phone'); }
  { const { G, f } = await photo(93), r = await snapIn(desk, f); same(r, G, 'a photo on the computer'); ok(r.words.includes('no total on it to check against') && r.words.includes('Tap a line to change it'), '... with no total on it: compare it with the paper');
    // a line put right by hand, with the keyboard
    const first = desk.locator('.sl-chg').first(), was = r.total, old = r.items.length; await first.focus(); await desk.keyboard.press('Enter'); await desk.waitForSelector('#slEdAmt'); eq(await desk.evaluate(() => document.activeElement.id), 'slEdAmt', 'Enter on a line opens it at its amount'); await snap(desk, 'photo-edit');
    const a = await desk.inputValue('#slEdAmt'); await desk.fill('#slEdAmt', 'ten'); await desk.keyboard.press('Enter'); eq(await desk.getAttribute('#slEdAmt', 'aria-invalid'), 'true', 'a word is no amount'); await desk.fill('#slEdAmt', '-1,010.25'); await desk.fill('#slEdWho', 'Placeholder, Zoe'); await desk.fill('#slEdPol', 'h99 88 771'); await desk.keyboard.press('Enter');
    const b = await got(desk), z = b.items.find(x => x.client === 'PLACEHOLDER, ZOE'); eq([z.policy, z.amount, b.total], ['H9988771', -1010.25, Math.round((was - Number(a) - 1010.25) * 100) / 100], 'who, which policy and how much are as typed, and so is the total'); ok(await desk.evaluate(() => document.activeElement.classList.contains('sl-chg')), '... and the keyboard is back on the line');
    await desk.locator('.sl-chg', { hasText: 'PLACEHOLDER, ZOE' }).click(); await desk.click('#slEdOut'); const c = await got(desk); eq([c.items.length, c.total], [old - 1, Math.round((b.total + 1010.25) * 100) / 100], 'a line left out is gone'); await desk.locator('.sl-chg').first().click(); await desk.keyboard.press('Escape'); ok(await desk.evaluate(() => !document.querySelector('.sl-edit') && !document.getElementById('slPanel').hidden), 'Escape closes the line, not the window');
    await desk.click('#slAdd'); await desk.waitForFunction(() => document.querySelector('#uploadResults .ur.ok'), null, { timeout: 20000 }); await desk.waitForFunction(() => DATA.statement_count === 41, null, { timeout: 20000 }); const st = await desk.evaluate(d => JSON.stringify(DATA).split(d).length + ' ' + JSON.stringify(Object.keys(DATA).filter(k => Array.isArray(DATA[k]) && DATA[k].some(x => x && x.date === d)).map(k => [k, DATA[k].filter(x => x.date === d)])), G.pay); ok(st.includes(String(c.total)), 'added, it is in the book with that total: ' + st.slice(0, 200)); }
  { const { G, f } = await photo(94, { turn: true }), r = await snapIn(phone, f); same(r, G, 'a photo held sideways'); }
  { const { G, f } = await photo(101, { name: '-scan' }), pdf = path.join(dir, 'scan.pdf'); await mk.setContent(`<style>body{margin:0}img{width:100%}</style><img src="data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}">`); await mk.waitForFunction(() => document.images[0].complete); fs.writeFileSync(pdf, await mk.pdf({ format: 'Letter' })); await give(desk, pdf); await shown(desk); same(await got(desk), G, 'a scan inside a PDF'); }
  { const k = Math.ceil(gen(84).truth.length / 2), one = await photo(84, { name: '-1', cut: [0, k] }), two = await photo(84, { name: '-2', cut: [1, k] }), r = await snapIn(phone, [one.f, two.f]); same(r, one.G, 'two pages in two photos'); }
  // a statement photographed where receipts go: one tap, and it is where statements go
  { const { G, f } = await photo(102, { name: '-cost' }); await phone.evaluate(() => { if (SL) slClose(0); document.getElementById('uploadResults').innerHTML = ''; closeUpload(); }); const inp = path.basename(f); await phone.evaluate(([b, name]) => coTakeFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], name, { type: 'image/jpeg' })), [fs.readFileSync(f).toString('base64'), inp]);
    await phone.waitForSelector('[data-co="topay"]', { timeout: 40000 }); ok(/commission statement, not a cost/.test(await phone.innerText('#coShot')), 'it says so'); eq(await phone.inputValue('#coNum'), '', '... and fills in no cost'); await snap(phone, 'cost-statement'); await phone.click('[data-co="topay"]'); await shown(phone); same(await got(phone), G, 'a statement taken for a receipt'); }
  { const f = path.join(dir, 'cat.jpg'); await cam.setContent('<body style="background:#486">a garden'); await cam.screenshot({ path: f, type: 'jpeg' }); await give(phone, f, '#shotInput'); await phone.waitForFunction(() => /No payments could be read/.test(document.getElementById('uploadResults').innerText), null, { timeout: 25000 }); n++; await give(phone, f); await phone.waitForSelector('#uploadResults button'); ok(/statement: read it/.test(await phone.innerText('#uploadResults')), 'a picture given with the others: is it a statement?'); }
  { await desk.evaluate(() => { if (SL) slClose(0); closeUpload(); openUpload(); }); await desk.focus('#uploadModal .modal-x'); const seen = []; for (let i = 0; i < 4; i++) { await desk.keyboard.press('Tab'); seen.push(await desk.evaluate(() => document.activeElement.id)); } ok(seen.includes('fileInput') && seen.includes('shotInput'), 'both ways to add a statement are reached with Tab: ' + seen); }
  { await phone.evaluate(() => { if (SL) slClose(0); closeUpload(); openUpload(); }); const h = await phone.evaluate(() => [...document.querySelectorAll('.dz-link')].map(l => Math.round(l.getBoundingClientRect().height))); ok(h.length === 2 && h.every(x => x >= 44), 'on a phone both are buttons big enough for a finger: ' + h); }
  // phone: nothing wider than the screen, and nothing too small for a finger
  for (const q of [phone, desk]) { const x = await q.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.getElementById('shotInput').labels.length + (document.getElementById('shotInput').getAttribute('aria-label') ? 1 : 0)]); ok(x[0] <= 0 && x[1] > 0, 'it fits, and the camera button has a name'); }
  eq(errs, [], 'no error on any page');
  console.log(`paperstatement: ${n} checks passed`);
  await browser.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
