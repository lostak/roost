'use strict';
// Prospects › "From a message or a list" on the real page and the real server, at phone and desktop size: a mail pasted in,
// a CSV, a photo of a card read by the real reader, who is already known, adding with one Undo, the phone number in the form
// and the search, and Call mode on them. leadread.js by itself: test/leadread.test.js. The same file in Roost and HiStak.
// Run: node test/leads.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log('leads: skipped, no browser'); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch();
  try {
    const desk = await browser.newPage({ viewport: { width: 1200, height: 700 } });
    await desk.setContent('<body style="margin:0;background:#574a40"><div style="margin:70px 150px;padding:50px 60px;width:760px;height:430px;background:#fcfbf7;font:34px Arial;transform:rotate(1.2deg)"><b style="font-size:46px">Tara Q. Placeholder</b><br><br>Owner<br>Example Bakery LLC<br><br>(303) 555-0166<br>tara@example.com</div>');
    const card = await desk.screenshot({ type: 'jpeg', quality: 82 });
    // lists of leads as PDFs, each set another way; made-up people, 555-01xx numbers
    const WHO = [['Ann Example', '(303) 555-0101', '12 Oak St, Denver, CO 80202', 'Wants a Medicare Supplement quote'], ['Bob Q. Sample', '(303) 555-0102', '9 Pine Ave, Aurora, CO 80010', 'Call after 5 pm'], ['Maria Placeholder-Test', '(303) 555-0103', '100 Long Street Name Blvd, Golden, CO 80401', 'Has questions about dental'], ['Lee Tester', '(303) 555-0104', '4 Elm Ct, Boulder, CO 80301', 'none']];
    const PDFS = { columns: `<h2>Lead order 88123</h2><p>Delivered Jan 2, 2027 - 4 leads</p><table border="1" style="border-collapse:collapse;font:12px Arial"><tr><th>Name<th>Phone<th>Address<th>Notes</tr>${WHO.map(r => '<tr>' + r.map(c => `<td style="max-width:150px;padding:4px">${c}`).join('')).join('')}</table>`,
      'a card a page': WHO.map(r => `<div style="break-after:page;font:15px Arial"><h2>Response card</h2><p>Name: ${r[0]}</p><p>Phone: ${r[1]}</p><p>Address: ${r[2]}</p><p>Comments: ${r[3]}</p></div>`).join(''),
      'cards side by side': `<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;font:13px Arial">${WHO.map(r => `<div style="border:1px solid #888;padding:10px"><b>${r[0]}</b><br>${r[2]}<br>Phone: ${r[1]}</div>`).join('')}</div>`,
      'a name and a number a line': '<h1>My leads</h1>' + WHO.map(r => `<p style="font:14px Georgia">${r[0]} ${r[1]}</p>`).join('') };
    for (const k in PDFS) { await desk.setContent(PDFS[k]); PDFS[k] = await desk.pdf(); } await desk.close();
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = [], out = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      p.on('request', r => { if (!r.url().startsWith(new URL(HOME).origin) && !/^(?:blob|data):/.test(r.url())) out.push(r.url()); else if (r.method() === 'POST') out.push(new URL(r.url()).pathname); });
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const client = await p.evaluate(() => { startTour = () => {}; gotoView('prospects'); return DATA.clients.list[0].client; });
      const rows = () => p.$$eval('.ld-row', l => l.map(r => [r.querySelector('.ld-on').checked, r.querySelector('.ld-name').value, r.querySelector('.ld-tel').value, r.querySelector('.ld-why').textContent])), msg = () => p.innerText('#ldMsg');
      const paste = async (t, k) => { await p.fill('#ldText', t); await p.waitForFunction(k => document.querySelectorAll('.ld-row').length === k, k); };
      const people = () => p.evaluate(() => pqData().people.map(x => [x.name, x.phone, x.src, x.via, x.line, x.next === isoToday()])), toast = re => p.waitForFunction(re => new RegExp(re).test((document.querySelector('#fuToast,.fu-toast,.toast') || document.body).innerText), re);
      const fits = async m => ok(await p.evaluate(() => { const c = document.getElementById('pqLeadCard'), hs = [...document.querySelectorAll('.ld-row')].map(r => Math.round(r.getBoundingClientRect().height));
        return document.documentElement.scrollWidth <= document.documentElement.clientWidth && c.scrollWidth <= c.clientWidth && new Set(hs).size < 2 && [...c.querySelectorAll('button,.ld-name,.ld-tel')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 43.9 && b.scrollWidth <= b.clientWidth); }), `${at}: ${m}: fits, rows equal, room for a finger`);
      await p.click('[data-ld="open"]'); await fits('empty'); ok(await p.isHidden('#ldEnd'), `${at}: nothing to add yet`);

      // a mail; nothing leaves the page while it's read
      out.length = 0; await paste('First Name: Mary\nLast Name: Sample\nPhone: (303) 555-0142\nDOB: 03/14/1962\nInterested In: Medicare Supplement\nSource: Facebook', 1);
      eq(await rows(), [[true, 'Mary Sample', '(303) 555-0142', 'Medicare Supplement']], `${at}: a lead company's mail`); ok(/1 person found\. Dates of birth/.test(await p.innerText('.ld-sum')), `${at}: says what's left out`); eq(out, [], `${at}: nothing was sent`);
      await p.click('#ldAdd'); await p.waitForFunction(() => pqData().people.length === 1); eq(await people(), [['Mary Sample', '3035550142', 'online', 'Facebook', 'ms', true]], `${at}: on Prospects, to call today`); ok(await p.isHidden('#pqLeadCard'), `${at}: the box is put away`);
      ok(await p.isVisible('.pq-row .tc-reach'), `${at}: with a number to call`);

      // a list with her again, a client, one marked do not call, one without a name and one with a wrong number
      await p.click('[data-ld="open"]');
      const [ask] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-ld="file"]')]);
      await ask.setFiles({ name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(`Name,Phone,DNC,Notes\r\nMary Sample,303-555-0142,No,\n"${client}",303-555-0143,No,\nNora Example,303-555-0144,Yes,\n,303-555-0145,No,\nOwen Example,303-555-0146,No,Call after lunch\nPia Example,,No,\n`) });
      await p.waitForFunction(() => document.querySelectorAll('.ld-row').length === 6); const R = await rows();
      eq(R.map(r => [r[0], r[3]]), [[false, 'Already on your prospects'], [false, 'A client of yours'], [false, 'Marked do not call'], [false, 'Put in their name'], [true, 'Call after lunch'], [true, 'No phone number']], `${at}: who is known isn't ticked`);
      eq(await p.innerText('.ld-sum'), '6 people found: 1 already on your prospects, 1 already a client, 1 not to be called.', `${at}: added up`); eq(await p.innerText('#ldAdd'), 'Add 2 prospects', `${at}: how many`); await fits('six');
      if (process.env.SHOT) await p.locator('#pqLeadCard').screenshot({ path: path.join(process.env.SHOT, `leads-${w}.png`) });
      await p.fill('.ld-row[data-i="3"] .ld-name', 'Quinn Example'); eq(await p.innerText('#ldAdd'), 'Add 3 prospects', `${at}: a name put in ticks the row`);
      await p.fill('.ld-row[data-i="5"] .ld-tel', '555-0147'); await p.click('#ldAdd'); ok(/Pia Example: a phone number is 10 digits/.test(await msg()), `${at}: a short number is said`); eq((await people()).length, 1, `${at}: and nothing was added`);
      await p.fill('.ld-row[data-i="5"] .ld-tel', '303 555 0147'); await p.click('#ldAdd'); await p.waitForFunction(() => pqData().people.length === 4);
      eq((await people()).map(x => x.slice(0, 2)).sort(), [['Mary Sample', '3035550142'], ['Owen Example', '3035550146'], ['Pia Example', '3035550147'], ['Quinn Example', '3035550145']], `${at}: three more`);
      await p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Undo' && b.offsetParent).click()); await p.waitForFunction(() => pqData().people.length === 1); ok(true, `${at}: one Undo takes all three off`);

      // a photo of a card
      if (touch) { await p.click('[data-ld="open"]'); const [cam] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-ld="photo"]')]); await cam.setFiles({ name: 'IMG.jpg', mimeType: 'image/jpeg', buffer: card }); await p.waitForFunction(() => document.querySelectorAll('.ld-row').length === 1);
        eq((await rows())[0].slice(0, 3), [true, 'Tara Q. Placeholder', '(303) 555-0166'], `${at}: a photo of a card (${await p.inputValue('#ldText')})`); }
      else { await p.evaluate(() => ldTake('Tara Q. Placeholder 303-555-0166')); await p.waitForFunction(() => document.querySelectorAll('.ld-row').length === 1); }   // shared to the app
      await p.click('#ldAdd'); await p.waitForFunction(() => pqData().people.length === 2);
      // PDFs, read on the device
      out.length = 0; for (const k in PDFS) { await p.click('[data-ld="open"]'); await p.setInputFiles('#ldFile', { name: 'leads.pdf', mimeType: 'application/pdf', buffer: PDFS[k] }); await p.waitForFunction(() => document.querySelectorAll('.ld-row').length === 4 || /can’t|no name/.test(document.getElementById('ldMsg').textContent));
        eq((await rows()).map(r => r.slice(0, 3)).sort((a, b) => (a[2] < b[2] ? -1 : 1)), WHO.map(r => [true, r[0], r[1]]), `${at}: a PDF, ${k}`); ok((await rows()).every(r => k === 'a name and a number a line' ? r[3] === '' || r[3].trim() === '' : /, CO 80\d{3}$/.test(r[3])), `${at}: with what stands beside them (${k}: ${JSON.stringify((await rows()).map(r => r[3]))} ${await p.inputValue('#ldText')})`); await p.click('[data-ld="cancel"]'); }
      eq(out.filter(u => !/^(?:blob|data)/.test(u)), [], `${at}: and nothing was sent`);
      // what it can't read is said
      await p.click('[data-ld="open"]'); await p.setInputFiles('#ldFile', { name: 'leads.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from([0x50, 0x4b, 3, 4, 0, 0]) }); await p.waitForFunction(() => /spreadsheet is damaged/.test(document.getElementById('ldMsg').textContent)); ok(true, `${at}: a damaged Excel file`);
      await p.fill('#ldText', 'See you at nine tomorrow.'); await p.waitForFunction(() => /No name or phone number/.test(document.getElementById('ldMsg').textContent)); ok(true, `${at}: nothing in it`); await p.click('[data-ld="cancel"]');

      // the number in the form, in Find and in Search
      if (p.viewportSize().width <= 640) await p.click('.pq-row .row-more'); await p.click('.pq-row [data-act="edit"]'); ok(/\(303\) 555-01\d\d/.test(await p.inputValue('#pqPhone')), `${at}: the number is in the form`); await p.click('#pqForm [data-act="cancel"]');
      await p.fill('#pqFind', '555-0166'); eq(await p.$$eval('.pq-row .pq-name', l => l.map(x => x.textContent)), ['Tara Q. Placeholder'], `${at}: found by the number`); await p.fill('#pqFind', '');
      eq(await p.evaluate(() => telItems('303 555 0142', []).map(x => x.label || x.sec)), ['Phone number', 'Mary Sample'], `${at}: who's calling`);

      // Call mode: one doesn't answer, the other asks not to be called; Back; and the next lead with that number is known
      const start = p.locator('#view-prospects .cm-start'); eq(await start.locator('.cm-n').innerText(), '2', `${at}: two calls to make`); await start.click();
      ok(await p.isVisible('.cm-card'), `${at}: Call mode`); if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `leads-call-${w}.png`) });
      ok(await p.evaluate(() => { const c = document.querySelector('.cm'); return c.scrollWidth <= c.clientWidth && [...document.querySelectorAll('.cm-out')].length === 8 && [...document.querySelectorAll('.cm-out')].every(b => b.scrollWidth <= b.clientWidth); }), `${at}: its buttons fit`);
      const who = await p.innerText('.cm-who'); await p.click('[data-out="noanswer"]'); await p.waitForFunction(w => document.querySelector('.cm-who').textContent !== w, who);
      eq(await p.evaluate(w => { const x = pqData().people.find(q => q.name === w); return [x.tries, x.in_days, x.stage]; }, who), [1, 1, 'new'], `${at}: no answer: tomorrow`);
      const two = await p.innerText('.cm-who'); await p.click('[data-out="dnc"]'); await p.waitForFunction(() => document.querySelector('.cm-end')); ok(/2 calls: .*1 not to be called/.test(await p.innerText('.cm-end')), `${at}: added up (${await p.innerText('.cm-end')})`);
      await p.click('[data-cm="back"]'); await p.waitForFunction(() => !document.querySelector('.cm-end')); eq(await p.evaluate(w => pqData().people.find(q => q.name === w).stage, two), 'new', `${at}: Back puts them back`);
      await p.click('[data-out="meet"]'); await p.waitForSelector('#cmOn'); await p.click('[data-cm="unask"]'); await p.click('[data-out="dnc"]'); await p.waitForFunction(() => document.querySelector('.cm-end')); await p.click('.cm-end [data-cm="close"]');
      const num = await p.evaluate(w => pqData().people.find(q => q.name === w).phone, two);
      await p.click('[data-ld="open"]'); await paste(`Another Name ${num}`, 1); eq((await rows())[0].slice(0, 1).concat((await rows())[0][3]), [false, 'Asked not to be called'], `${at}: the same number bought again isn't ticked`); await p.click('[data-ld="cancel"]');
      await p.evaluate(() => pqPost({ action: 'delete', ids: pqData().people.map(x => x.id) }, '')); eq((await people()).length, 0, `${at}: put away`);
      eq(errors, [], `${at}: no page errors`); eq(out.filter(u => /^http/.test(u)), [], `${at}: nothing went anywhere else`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`leads: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
