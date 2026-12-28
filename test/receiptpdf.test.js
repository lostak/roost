'use strict';
// A receipt that came by mail as a PDF fills in its cost (coPdf in the page block DRIVES AND COSTS, pdf.js in
// vendor/pdf-5.7.284): its words as they stand in the file, a scan inside a PDF read like a photo, its first two pages as
// the picture the cost keeps. And a receipt that lands where statements go is offered as a cost. The real page, the real
// reader, PDFs a browser printed; nothing leaves the device. The same file in Roost and HiStak.
// Run: node test/receiptpdf.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const path = require('path');
const { cases } = require('./fixtures/receipt-cases.json');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
// The page is one file of many blocks: a name used twice silently replaces the first (coFrom did, Dec 26 2026).
for (const f of ['index.html', 'app.js']) { const at = path.join(__dirname, '..', f), names = require('fs').existsSync(at) ? [...require('fs').readFileSync(at, 'utf8').matchAll(/^(?:async )?function\*? ([\w$]+)/gm)].map(m => m[1]) : [];
  eq(names.filter((x, i) => names.indexOf(x) !== i), [], `${f}: no function is written twice`); }
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log('receiptpdf: skipped, no browser'); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start();
  const browser = await chromium.launch(), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  try {
    const desk = await browser.newPage();
    // a line's columns stand apart, as on a real invoice
    const print = async (pages, o) => { await desk.setContent(pages.map((l, i) => `<div style="font:15px ${i % 2 ? 'serif' : 'sans-serif'};${i ? 'break-before:page' : ''}">${l.map(x => `<div style="display:flex;justify-content:space-between;line-height:1.7">${x.split(/\s{2,}/).map(c => `<span>${esc(c)}</span>`).join('')}</div>`).join('')}</div>`).join('')); return desk.pdf({ format: 'Letter', margin: { top: '60px', left: '60px', right: '60px', bottom: '60px' }, ...o }); };
    const scan = async lines => { await desk.setViewportSize({ width: 900, height: 1100 }); await desk.setContent(`<body style="margin:0;background:#fff;color:#222"><div style="padding:60px;font:30px monospace;white-space:pre;line-height:1.45">${lines.map(esc).join('\n')}</div>`);
      const pic = (await desk.screenshot({ type: 'jpeg', quality: 80 })).toString('base64'); await desk.setContent(`<img style="width:100%" src="data:image/jpeg;base64,${pic}">`); await desk.waitForFunction(() => document.images[0].complete); return desk.pdf({ format: 'Letter' }); };
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = [], out = [], asked = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      p.on('request', r => { asked.push(r.url()); if (!r.url().startsWith(new URL(HOME).origin) && !/^(?:blob|data):/.test(r.url()) || /\/api\/receipt/.test(r.url())) out.push(r.url()); });
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const [today, d, us, long] = await p.evaluate(() => { startTour = () => {}; gotoView('expenses'); const t = Date.parse(isoToday() + 'T00:00:00Z') - 3 * 864e5, x = new Date(t), i = x.toISOString().slice(0, 10), [y, m, a] = i.split('-'); return [isoToday(), i, `${m}/${a}/${y}`, x.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })]; });
      const open = () => p.click('#coBox [data-co="new"]'), shut = () => p.evaluate(() => coClose()), pdf = (buffer, name) => ({ name: name || 'Receipt-2345-6789.pdf', mimeType: 'application/pdf', buffer });
      const done = () => p.waitForFunction(() => CO && CO.photo && !CO.photo.making && !CO.photo.reading);
      const says = () => p.evaluate(() => [document.getElementById('coIn').value, document.getElementById('coNum').value, document.getElementById('coDate').value, document.getElementById('coKind').value, document.querySelector('#coShot span').textContent]);
      const bill = ['Receipt', 'Invoice number  7F3A11C2-0007', `Date paid  ${long}`, 'Payment method  Visa - 4242', 'Dialer Demo Inc.  Bill to', '100 Test Street  Pat Sample', 'Denver, Colorado 80202  pat@example.com', `$89.00 paid on ${long}`, 'Description  Qty  Unit price  Amount', 'Power Dialer  1  $89.00  $89.00', 'Subtotal  $89.00', 'Total  $89.00', 'Amount paid  $89.00'];

      // the phone's file picker, asked for PDFs only (Android offers its camera otherwise)
      await open(); eq(await p.getAttribute('#coPdf', 'accept'), 'application/pdf,.pdf', `${at}: the second button asks for a PDF, in both ways: with one of them Chrome on a phone offers the camera first`);
      const [ask] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-co="pdf"]')]); await ask.setFiles(pdf(await print([bill]))); await done();
      const got = await says(); eq(got.slice(0, 3).concat(got[4]), ['Dialer Demo', '89', d, 'Read from the PDF. Is it right?'].map((x, i) => i === 1 ? got[1] : x), `${at}: place, day`); eq(Number(got[1]), 89, `${at}: and the total`);
      ok(!asked.some(u => /ocr-7/.test(u)), `${at}: its words are in the file, so nothing had to be made out from a picture`); eq(out, [], `${at}: nothing went anywhere to read it`);
      ok(await p.evaluate(() => { const c = document.querySelector('#coBg .td-card'); return c.scrollWidth <= c.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; }), `${at}: it fits`);
      if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `receiptpdf-${w}.png`) });
      // the picture kept is the page itself: letter paper, print on white
      const pic = await p.evaluate(async () => { const e = new Image(); e.src = CO.photo.url; await e.decode(); const i = await createImageBitmap(e), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const a = x.getImageData(0, 0, i.width, i.height).data; let dark = 0; for (let k = 0; k < a.length; k += 4) if (a[k] < 100) dark++; return [i.width / i.height, dark, a[0]]; });
      ok(pic[0] > 1 && pic[0] < 2.2 && pic[1] > 2000 && pic[2] > 250, `${at}: the picture is the page, without its empty rest (${pic})`);
      await p.click('#coForm .td-save'); await p.waitForFunction(() => !document.getElementById('coBg')); eq(await p.evaluate(() => { const x = coData().items[0]; return [x.t, x.a, x.d, x.r, !!x.f]; }), ['Dialer Demo', 89, d, 1, true], `${at}: logged, with its receipt`);
      if (process.env.SHOT) { await p.evaluate(() => coOpen({ id: coData().items[0].id })); await p.click('[data-co="look"]'); await p.waitForTimeout(400); await p.screenshot({ path: path.join(process.env.SHOT, `receiptpdf-look-${w}.png`) }); await p.evaluate(() => { coLookOff(); coClose(); }); }

      // two pages are one picture; of a long bill the first two are kept, and it says so
      await open(); await p.setInputFiles('#coPdf', pdf(await print([bill, ['Terms', 'Thank you']]))); await done(); const two = await p.evaluate(async () => { const e = new Image(); e.src = CO.photo.url; await e.decode(); const i = await createImageBitmap(e); return i.width / i.height; }); ok(two < pic[0] * 0.9 && two > 0.5, `${at}: both pages (${two})`); await shut();
      await open(); await p.setInputFiles('#coPdf', pdf(await print([['Example Wireless', 'Your bill at a glance'], ['Plan', 'Line 1'], ['x'], ['y']]))); await done(); eq((await says())[4], 'The first 2 of its 4 pages are with it', `${at}: a long one`); await shut();

      // a scan in a PDF has no words: read like a photo. One that isn't whole is said plainly.
      if (touch) { await open(); await p.setInputFiles('#coPdf', pdf(await scan(['BLUE SPRUCE CAFE', '1200 Test Ave, Denver CO', '', `${us}  12:41 PM`, '', '2 Turkey Sandwich    21.90', '1 Iced Tea            3.25', '', 'Subtotal             25.15', 'Tax                   2.22', 'Total               $27.37']))); await done(); const s = await says(); eq([s[0], Number(s[1]), s[2], s[4]], ['Lunch at Blue Spruce Cafe', 27.37, d, 'Read from the PDF. Is it right?'], `${at}: a scan is read like a photo`); await shut(); }
      await open(); await p.setInputFiles('#coPdf', pdf(Buffer.from('%PDF-1.4\nnot really'))); await p.waitForSelector('#coErr:not([hidden])'); eq([await p.innerText('#coErr'), await p.evaluate(() => CO.photo)], ['That PDF can’t be opened. Take a photo of it instead.', null], `${at}: a broken one`); await shut();

      // dropped where statements go: not one, and one tap makes it a cost
      await p.evaluate(() => openUpload()); await p.setInputFiles('#fileInput', pdf(await print([bill]))); await p.waitForSelector('#uploadResults .ur.err .btn'); eq(await p.innerText('#uploadResults .btn'), 'It’s a receipt: log its cost', `${at}: offered as a cost`);
      ok(await p.evaluate(() => { const m = document.querySelector('#uploadModal .modal'), b = document.querySelector('#uploadResults .btn').getBoundingClientRect(); return m.scrollWidth <= m.clientWidth && b.height >= 43.9; }), `${at}: it fits`);
      if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `receiptpdf-upload-${w}.png`) });
      await p.click('#uploadResults .btn'); await done(); eq((await says()).slice(0, 1).concat((await says())[2]), ['Dialer Demo', d], `${at}: and read`); ok(await p.evaluate(() => !document.querySelector('#uploadModal.open') && document.getElementById('view-expenses').classList.contains('active')), `${at}: in the box for a cost`); await shut();
      eq(out.filter(u => !/\/api\/receipt/.test(u)), [], `${at}: nothing left for another site`);

      // a photo that won't open the first time (only in the phone's cloud, or just saved) opens the second; one that never does says so
      const slow = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 60; c.height = 90; c.getContext('2d').fillRect(0, 0, 60, 90); const b = await new Promise(k => c.toBlob(k)), from = no => { const f = new File([b], 'a.png', { type: b.type }), read = f.arrayBuffer.bind(f); let n = 0; f.arrayBuffer = () => ++n <= no ? Promise.reject(new DOMException('gone', 'NotReadableError')) : read(); return f; };
        const good = await coShotMake(from(1)), bad = await coShotMake(from(9)).catch(e => e.message); return [good.c.width, good.c.height, good.jpeg.length > 100, bad]; });
      eq(slow, [60, 90, true, 'That one couldn’t be opened. Pick it again.'], `${at}: a photo that opens late`);

      // text a PDF maps to signs in its own way (every letter with an empty one before it)
      if (!touch) { const { makePdf } = require('./fixtures/statements.js'), two = await p.evaluate(async b => (await coPdf(new File([Uint8Array.from(atob(b), x => x.charCodeAt(0))], 'a.pdf'))).rows, makePdf([[{ t: 'Total', x: 60, y: 500, size: 12 }, { t: '$89.00', x: 420, y: 500, size: 12 }]]).toString('base64')); eq(two, ['Total  $89.00'], 'empty signs between the letters go'); }
      // every mailed receipt in the list, through the file and back: the same as from its lines
      if (!touch) for (const c of cases.slice(cases.findIndex(x => x.name === 'a PDF receipt of a card service'))) {
        const r = await p.evaluate(async ([b, day]) => { const f = await coPdf(new File([Uint8Array.from(atob(b), x => x.charCodeAt(0))], 'a.pdf')); return ReceiptRead.read(f.rows, day); }, [(await print([c.lines])).toString('base64'), '2026-12-26']);
        for (const k in c.want) eq(r[k], c.want[k], `${c.name}, as a PDF: ${k}`); }
      await p.evaluate(async () => { for (const x of [...coData().items]) await fetch('/api/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id: x.id }) }); });
      ok(today && !errors.length, `${at}: no errors on the page: ${errors}`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`receiptpdf: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
