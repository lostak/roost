'use strict';
// Photos of receipts (receipts.js, costs.js and the page's block; the same files in Roost and HiStak): what is taken as a
// photo and what isn't; the same one kept once; how long one stays that no cost has any more; the names in the ZIP; and,
// with Playwright, the app itself on a phone and a desktop: a photo with a cost, looked at, taken off, Undo, a dead spot,
// and the year's ZIP opened again byte for byte. Pictures drawn here, synthetic data only. Run: node test/receipts.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const ROOT = path.join(__dirname, '..');
const C = require('../costs.js'), R = require('../receipts.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const TODAY = '2026-12-26', DAY = 864e5, jpg = s => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(s.repeat(200))]);

// ---- the box ----
{
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rcpt-')), 'receipts'), io = { read: f => fs.readFileSync(f), write: (f, b) => fs.writeFileSync(f, b) }, box = R.box(dir, io);
  const code = fn => { try { fn(); return 0; } catch (e) { return e.code; } };
  eq([box.list(), box.load('0'.repeat(16)), box.tidy([], Date.now())], [[], null, 0], 'an empty box, before there is a folder');
  const a = box.save(jpg('a')), b = box.save(jpg('b'));
  ok(R.ID_RE.test(a) && a !== b && a === R.idOf(jpg('a')), 'an id made from what is in it'); eq(box.save(jpg('a')), a, 'the same photo twice'); eq(box.list().length, 2, 'is kept once');
  ok(box.load(a).equals(jpg('a')), 'the same bytes come back'); eq([box.load('../' + a), box.load('__proto__'), box.load('')], [null, null, null], 'an id is never a path');
  eq([code(() => box.save(Buffer.from('%PDF-1.4'.repeat(50)))), code(() => box.save(Buffer.concat([jpg('x'), Buffer.alloc(R.MAX_BYTES)]))), code(() => box.save(jpg('c'), 100)), code(() => R.fromBody({ jpeg: 'no!' })), code(() => R.fromBody({})), code(() => R.fromBody(null))], [400, 413, 413, 400, 400, 400], 'what is refused');
  ok(R.fromBody({ jpeg: jpg('d').toString('base64') }).equals(jpg('d')), 'as the page sends it');
  // no cost has b any more: it stays 30 days from when one last did, so Undo finds it
  const now = Date.now(); eq(box.tidy([a, b], now), 0, 'both in the log');
  eq(box.tidy([a, b], now + 20 * DAY), 0, 'still in the log'); eq(box.tidy([a], now + 49 * DAY), 0, 'b was taken off: 29 days on it is still there'); eq(box.tidy([a], now + 51 * DAY), 1, 'after 30 it goes');
  eq(box.list().map(x => x.id), [a], 'and a, which a cost has, stays');
  fs.rmSync(path.dirname(dir), { recursive: true });
}
// ---- the log ----
{
  const F = 'a1'.repeat(8), G = 'b2'.repeat(8), one = C.applyAction(null, { action: 'cost', amount: 120, kind: 'marketing', text: 'Facebook ads', photo: F }, TODAY);
  eq(one.state.items.k1, { d: TODAY, a: 120, g: 'marketing', t: 'Facebook ads', r: 1, f: F }, 'a photo is a receipt'); eq(C.photos(one.state), [F], 'which photos the log has');
  eq(C.applyAction(one.state, { action: 'edit', id: 'k1', amount: 90 }, TODAY).state.items.k1.f, F, 'changing the amount leaves it');
  eq(C.applyAction(one.state, { action: 'edit', id: 'k1', photo: '', receipt: false }, TODAY).state.items.k1, { d: TODAY, a: 120, g: 'marketing', t: 'Facebook ads' }, 'taken off');
  assert.throws(() => C.applyAction(null, { action: 'cost', amount: 1, kind: 'other', photo: '../../etc/passwd' }, TODAY), /can’t be kept/); n++;
  eq(C.sanitizeState({ items: { k1: { d: TODAY, m: 3, t: 'Bank', f: F }, k2: { d: TODAY, a: 3, g: 'other', t: 'x', f: 'nope' } } }).items, { k1: { d: TODAY, m: 3, t: 'Bank' }, k2: { d: TODAY, a: 3, g: 'other', t: 'x' } }, 'a drive has none, and nonsense is dropped');
  const items = [{ id: 'k4', d: '2026-05-01', a: 8, g: 'meals', t: 'Coffee', f: G }, { id: 'k3', d: '2026-05-01', a: 8, g: 'meals', t: 'Coffee', f: F }, { id: 'k2', d: '2026-03-02', a: 1250.5, g: 'travel', t: 'Hotel: A/B "deluxe"', c: 'c'.repeat(12), f: F }, { id: 'k1', d: '2025-03-02', a: 5, g: 'other', t: 'Old', f: F }, { id: 'k5', d: '2026-06-01', a: 5, g: 'other', t: 'None' }];
  eq(C.receiptFiles(items, 2026, c => (c ? 'Alice Sample' : '')), [{ id: F, name: '2026-03-02 Hotel- A-B -deluxe-, Alice Sample $1250.50.jpg' }, { id: F, name: '2026-05-01 Coffee $8.00.jpg' }, { id: G, name: '2026-05-01 Coffee $8.00 (2).jpg' }], 'the names in the ZIP: the oldest first, none twice, nothing a folder can\'t hold');
  eq(C.costRows(items.slice(0, 1).concat(items[4]), 2026, () => '').slice(1, 3).map(r => r[6]), ['Photo', 'No'], 'and the list says where there is one');
}

/** Read a ZIP of stored files: what's in the list at its end, checked against each file's own header and checksum. */
function unzip(z) {
  const out = [], end = z.length - 22; assert.strictEqual(z.readUInt32LE(end), 0x06054b50); let at = z.readUInt32LE(end + 16);
  const T = Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xEDB88320 ^ (i >>> 1) : i >>> 1; return i >>> 0; }), crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  for (let i = z.readUInt16LE(end + 10); i > 0; i--) {
    assert.strictEqual(z.readUInt32LE(at), 0x02014b50); const len = z.readUInt32LE(at + 24), nl = z.readUInt16LE(at + 28), name = z.toString('utf8', at + 46, at + 46 + nl), h = z.readUInt32LE(at + 42);
    assert.strictEqual(z.readUInt32LE(h), 0x04034b50); const data = z.subarray(h + 30 + nl, h + 30 + nl + len); assert.strictEqual(z.toString('utf8', h + 30, h + 30 + nl), name); assert.strictEqual(crc(data), z.readUInt32LE(at + 16), name + ': checksum');
    out.push({ name, data }); at += 46 + nl;
  }
  assert.strictEqual(at, end); return out;
}
/** A PNG of one color, w by h. */
function png(w, h, rgb) {
  const crc = b => { let c = 0xFFFFFFFF; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } return (c ^ 0xFFFFFFFF) >>> 0; };
  const part = (t, d) => { const x = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(x.length + 8); o.writeUInt32BE(d.length, 0); x.copy(o, 4); o.writeUInt32BE(crc(x), x.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(w).fill(Buffer.from(rgb)))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), part('IEND', Buffer.alloc(0))]);
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`receipts: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start();
  const browser = await chromium.launch(), tall = png(900, 5400, [200, 30, 30]), wide = png(640, 480, [30, 30, 200]);
  try {
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const Y = await p.evaluate(() => { startTour = () => {}; gotoView('expenses'); return Number(isoToday().slice(0, 4)); }); await p.selectOption('#expYear', String(Y));
      const text = q => p.evaluate(s => [...document.querySelectorAll(s)].map(e => e.innerText.replace(/\s+/g, ' ').trim()), q), closed = () => p.waitForFunction(() => !document.getElementById('coBg'));
      const undo = () => p.evaluate(() => { [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Undo' && b.offsetParent !== null).pop().click(); });
      const rows = () => text('.co-list .co-row'), item = t => p.evaluate(x => coData().items.find(i => i.t.startsWith(x)), t), save = async () => { await p.click('#coForm .td-save'); await closed(); };
      const pick = (buffer, name) => p.setInputFiles('#coFile', { name: name || 'IMG_2041.png', mimeType: 'image/png', buffer }), shown = () => p.waitForSelector('#coShot .co-thumb img');
      const fits = () => p.evaluate(() => { const c = document.querySelector('#coBg .td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && c.scrollWidth <= c.clientWidth && [...c.querySelectorAll('#coShot button')].every(b => b.getBoundingClientRect().height >= 43.9); });

      // the photo first, the words after: a long till receipt stays readable
      await p.click('#coBox [data-co="new"]'); const [ask] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-co="shot"]')]); ok(ask, `${at}: the button asks for a picture`);
      await pick(tall); await shown(); ok(await fits(), `${at}: it fits`);
      eq(await p.evaluate(() => { const i = document.querySelector('.co-thumb img'); return [i.naturalWidth, i.naturalHeight]; }), [533, 3200], `${at}: made smaller, still readable`);
      ok(await p.isHidden('#coRecL'), `${at}: a photo is the receipt, so it isn't asked`);
      await p.fill('#coIn', 'Hotel in Pueblo 189'); await save();
      const it = await item('Hotel'); ok(it.r === 1 && R.ID_RE.test(it.f), `${at}: with the cost`); ok((await rows())[0].includes('Travel · receipt kept'), `${at}: the list says so (${(await rows())[0]})`);
      const got = await p.evaluate(async id => { const r = await fetch('/api/receipt?id=' + id), b = new Uint8Array(await r.arrayBuffer()); return [r.headers.get('content-type'), b.length, [...b.slice(0, 3)], new TextDecoder('latin1').decode(b).includes('Exif')]; }, it.f);
      eq([got[0], got[1] < 5e5, got[2], got[3]], ['image/jpeg', true, [255, 216, 255], false], `${at}: a small JPEG without where and when it was taken`);
      eq(await p.evaluate(async () => [(await fetch('/api/receipt?id=' + '0'.repeat(16))).status, (await fetch('/api/receipt?id=../config')).status, (await fetch('/api/receipt', { method: 'POST', steady: false, headers: { 'Content-Type': 'application/json' }, body: '{"jpeg":"QUJD"}' })).status]), [404, 404, 400], `${at}: nothing else is handed out or taken`);

      // opened again: there, large with one tap; Esc closes the picture, then the box
      await p.click('.co-row >> nth=0'); await shown(); await p.click('.co-thumb'); ok(await p.evaluate(() => { const r = document.querySelector('#coPic button').getBoundingClientRect(); return r.bottom <= innerHeight && r.height >= 43.9; }), `${at}: Close is on the screen`);
      await p.keyboard.press('Escape'); eq(await p.evaluate(() => [!!document.getElementById('coPic'), !!document.getElementById('coBg')]), [false, true], `${at}: Esc closes the picture first`);
      await p.click('[data-co="unshot"]'); ok(await p.isVisible('#coRecL') && await p.isVisible('[data-co="shot"]'), `${at}: taken off`); await p.uncheck('#coRec'); await save();
      eq((await item('Hotel')).f, undefined, `${at}: saved without it`); ok((await text('.co-need'))[0].startsWith('1 cost still needs a receipt.'), `${at}: and it is asked for`);
      await undo(); await p.waitForFunction(() => !document.querySelector('.co-need')); eq((await item('Hotel')).f, it.f, `${at}: Undo brings it back`);
      await p.click('.co-row >> nth=0'); await shown(); await p.keyboard.press('Escape'); await closed();

      // a file that isn't a picture; a dead spot: the photo goes first, then its cost, once each
      await p.click('#coBox [data-co="new"]'); await pick(Buffer.from('not a picture at all')); await p.waitForFunction(() => /can’t be read/.test(document.getElementById('coErr').textContent)); n++;
      await p.fill('#coIn', '34 miles to the bank'); ok(await p.isHidden('#coShot'), `${at}: a drive has no receipt`); await p.fill('#coIn', '34 miles to the bank and $6 parking'); await pick(wide); await shown();
      let seen = [], down = true; await p.route(/\/api\/(receipt|costs)$/, r => { seen.push(r.request().url().split('/').pop()); return down ? r.abort() : r.continue(); });
      await p.click('#coForm .td-save'); await p.waitForSelector('#steadyBar'); ok(!!(await p.$('#coBg')), `${at}: no signal: the box waits`); down = false; await p.evaluate(() => dispatchEvent(new Event('online'))); await closed(); await p.unroute(/\/api\/(receipt|costs)$/);
      ok(/^receipt,(receipt,)*costs,costs$/.test(seen.join()), `${at}: the photo, the drive, the parking (${seen})`); ok((await item('Parking')).f && !(await item('The bank')).f, `${at}: with the parking, not the drive`);

      // a big picture on a slow phone: the box says it's coming, and Log it waits for it
      await p.evaluate(() => { const real = window.__cib = window.createImageBitmap; window.createImageBitmap = (...a) => new Promise(r => { window.__go = r; }).then(() => real(...a)); });
      await p.click('#coBox [data-co="new"]'); await p.fill('#coIn', 'Stamps $9'); await pick(wide); eq(await text('#coShot span'), ['Getting the receipt…'], `${at}: it says the photo is coming`);
      await p.click('#coForm .td-save'); await p.waitForTimeout(150); eq([!!(await p.$('#coBg')), await item('Stamps')], [true, undefined], `${at}: Log it waits`); await p.evaluate(() => { window.__go(); window.createImageBitmap = window.__cib; }); await closed();
      ok((await item('Stamps')).f, `${at}: then it goes with its photo`); await undo(); await p.waitForFunction(() => !coData().items.some(x => x.t === 'Stamps'));

      // the book here ends years ago: opened again, the page is on the year with something logged in it, as in January
      eq(await p.evaluate(() => { EXP_YEAR = null; renderExpenses(); return [EXP_YEAR, DATA.expenses.current_year < EXP_YEAR]; }), [Y, true], `${at}: opens on the year with the log`);

      // what still needs one, and the ZIP for the tax preparer
      await p.click('#coBox [data-co="new"]'); await p.fill('#coIn', 'Facebook ads $120'); await save(); await p.click('.co-need [data-co="need"]'); eq((await rows()).map(t => t.split(' Today')[0]), ['Facebook ads'], `${at}: only what still needs one`); await p.click('.co-need [data-co="need"]'); eq((await rows()).length, 4, `${at}: all again`);
      const [file] = await Promise.all([p.waitForEvent('download'), p.click('[data-co="zip"]')]), z = unzip(fs.readFileSync(await file.path())), d = await p.evaluate(() => isoToday());
      ok(file.suggestedFilename().endsWith(`-receipts-${Y}.zip`), `${at}: the ZIP's name`); eq(z.map(f => f.name), [`${d} Hotel in Pueblo $189.00.jpg`, `${d} Parking $6.00.jpg`], `${at}: what's in it`); eq(R.idOf(z[0].data), it.f, `${at}: the same photo, byte for byte`);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${at}: nothing sticks out`);
      if (process.env.SHOT) { await p.click('.co-row >> nth=3'); await shown().catch(() => {}); await p.screenshot({ path: path.join(process.env.SHOT, `receipt-${w}.png`) }); await p.keyboard.press('Escape'); await p.evaluate(() => document.getElementById('coBox').scrollIntoView()); await p.screenshot({ path: path.join(process.env.SHOT, `receipts-${w}.png`) }); }
      await p.evaluate(async () => { for (const x of [...coData().items]) await fetch('/api/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id: x.id }) }); });
      eq(errors, [], `${at}: no errors on the page`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`receipts: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
