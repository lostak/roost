'use strict';
// A photo or PDF of a 1099-NEC fills in its amount in "Check against your 1099s" (receiptread.js: nec, payerIn; the page
// block "a 1099, read"). First what the words mean, on both layouts of the form (to 2025: box 1; from 2026: box 1a); then
// the real page with the real reader on made-up forms: a photo, a PDF, a scan of several forms in one PDF, amounts typed into
// a PDF's boxes, two companies of one carrier, a payer nobody knows, the wrong form. The same file in Roost and HiStak.
// Run: node test/nec1099.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const path = require('path');
const R = require('../receiptread.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const nec = l => { const F = R.nec(l); return [F.form, F.amount, F.year, F.payer]; };

// ---- the words ----
eq(nec(['PAYER’S name, street address, city or town, state or province, country, ZIP  OMB No. 1545-0116', 'or foreign postal code, and telephone no.  Form 1099-NEC', 'HUMANA INSURANCE COMPANY  (Rev. January 2024)  Nonemployee', '500 W MAIN ST  For calendar year  Compensation', 'LOUISVILLE KY 40202  2025',
  'PAYER’S TIN  RECIPIENT’S TIN  1 Nonemployee compensation  Copy B', '39-0000000  XXX-XX-1234  $ 12,345.67  For Recipient', 'RECIPIENT’S name  2 Payer made direct sales totaling $5,000 or more of', 'PAT SAMPLE  consumer products to recipient for resale', '4 Federal income tax withheld', '$ 0.00',
  '5 State tax withheld  6 State/Payer’s state no.  7 State income', '$  CO/123  $ 12,345.67']), ['NEC', 12345.67, 2025, 'HUMANA INSURANCE COMPANY'], 'the form to 2025');
eq(nec(['Form 1099-NEC (Rev. December 2026)  Nonemployee Compensation', 'PAYER’S name  1a Nonemployee compensation', 'Devoted Health Inc.  $ 8,020.10', 'Street address  Room or suite no.  1b Cash tips  1c TTOC', '221 Test St  $', 'For calendar year 2026', 'PAYER’S TIN  RECIPIENT’S TIN', '1d Overtime compensation  $', '3 Excess golden parachute payments', '$', '4 Federal income tax withheld', '$ 100.00', 'RECIPIENT’S name', 'Pat Sample']), ['NEC', 8020.1, 2026, 'Devoted Health Inc'], 'the form from 2026');
eq(nec(['1099-NEC', 'For calendar year', '20 26', 'l Nonemp1oyee compensation', '$ 5,400', '2 Payer made direct sales totaling $5,000 or more']).slice(0, 3), ['NEC', 5400, 2026], 'whole dollars, and a 1 read as an l');
eq(nec(['Form 1099-NEC 2025', 'PAYER’S name', 'Aetna Life Insurance Company', '$ 1,000.00', '$ 9,876.54', '9,876.54']).slice(1), [9876.54, 2025, 'Aetna Life Insurance Company'], 'without its label: the largest, as nothing on the form is more than box 1');
eq(nec(['PAYER’S name', 'Demo LLC', '1 Nonemployee compensation', '$', '2 Payer made direct sales totaling $5,000 or more', '4 Federal income tax withheld', '$']).slice(0, 2), ['NEC', null], 'an empty form: no amount, and $5,000 isn’t one');
eq(nec(['Form 1099-MISC', 'Miscellaneous Information', '3 Other income', '$ 900.00']).slice(0, 2), ['MISC', null], 'the other form');
eq(nec(['BLUE SPRUCE CAFE', 'Total  $32.54']), [null, null, null, ''], 'a receipt is no form'); eq(nec(null), [null, null, null, ''], 'nothing');
// whose it is
// a speck and a wide gap cut the payer's name in two (a real scan read on Windows, Dec 28 2026: one company counted as two)
const payer = l => R.nec(['Form 1099-NEC 2025', 'PAYER’S name, street address  OMB No. 1545-0116', l, '1 Nonemployee compensation  $ 5,111.22']).payer;
eq(['AETNA =  LIFE INSURANCE COMPANY', 'AETNA  LIFE  INSURANCE CO.', 'AETNA LIFE INSURANCE COMPANY |  VOID', 'AETNA LIFE INSURANCE COMPANY  Nonemployee', 'AETNA =', 'DEVOTED  500 MAIN ST CO', 'F & G  LIFE INSURANCE COMPANY  2025'].map(payer),
  ['AETNA LIFE INSURANCE COMPANY', 'AETNA LIFE INSURANCE CO', 'AETNA LIFE INSURANCE COMPANY', 'AETNA LIFE INSURANCE COMPANY', 'AETNA', 'DEVOTED', 'F & G LIFE INSURANCE COMPANY'], 'the payer’s name is put back together, and nothing beside it is taken in');
const FULL = 'AETNA LIFE INSURANCE COMPANY', KY = 'Humana Insurance Company of Kentucky';
eq([R.samePayer([FULL], 'AETNA ='), R.samePayer(['Aetna'], FULL), R.samePayer([FULL], 'Aetna Lite lnsurance Company'), R.samePayer([FULL], 'Aetna Life Insuran')], [FULL, 'Aetna', FULL, FULL], 'the same company, cut short or a letter off');
eq([R.samePayer(['Humana Insurance Company'], KY), R.samePayer([KY], 'Humana Insurance Company'), R.samePayer(['Humana Inc'], 'Humana Insurance Company'), R.samePayer([FULL], 'Aetna Health Inc.'), R.samePayer([FULL, 'Aetna Health Inc'], 'Aetna'), R.samePayer([FULL], ''), R.samePayer([], 'Aetna')], [null, null, null, null, null, null, null], 'two companies of one carrier stay two');
const NAMES = ['Humana', 'Devoted', 'UnitedHealthcare', 'Aetna', 'Accendo (Aetna)', 'Mutual of Omaha', 'United of Omaha', 'Cigna', 'GTL', 'WellCare', 'Anthem', 'AIG'], who = (t, l) => R.payerIn(t, l || NAMES);
eq(['HUMANA INSURANCE COMPANY', 'United HealthCare Services, Inc.', 'UnitedHealthcare Insurance Co', 'Aetna Life Insurance Company', 'ACCENDO INSURANCE COMPANY', 'United of Omaha Life Insurance Company', 'MUTUAL OF OMAHA INSURANCE COMPANY', 'Guarantee Trust Life Insurance Co', 'WellCare Health Plans Inc', 'HealthSpring of Tennessee', 'Devoted Health, Inc.'].map(t => who(t)),
  ['Humana', 'UnitedHealthcare', 'UnitedHealthcare', 'Aetna', 'Accendo (Aetna)', 'United of Omaha', 'Mutual of Omaha', 'GTL', 'WellCare', 'Cigna', 'Devoted'], 'the companies behind the carriers');
eq([who('United of Omaha Life', ['Mutual of Omaha', 'Humana']), who('Accendo Insurance', ['Aetna']), who('Summit Marketing LLC'), who('Maigret Partners'), who('')], ['Mutual of Omaha', 'Aetna', null, null, null], 'only what the statements have, and never a guess');

// ---- the page, with the real reader ----
const css = 'position:absolute;border:1px solid #333;box-sizing:border-box;padding:3px 5px;font:11px/1.15 Arial,sans-serif', cell = (x, y, w, h, label, val, o) => `<div style="${css};left:${x}px;top:${y}px;width:${w}px;height:${h}px">${label}${val ? `<div style="font:16px 'Courier New',monospace;margin-top:4px;white-space:pre-line">${val}</div>` : ''}${o || ''}</div>`;
// the two layouts, drawn after the IRS's own (f1099nec.pdf); every name and number is made up
const FORM = { old: (p, amt, y) => cell(0, 0, 380, 120, 'PAYER’S name, street address, city or town, state or province, country, ZIP or foreign postal code, and telephone no.', `${p}\n100 TEST STREET\nDENVER CO 80202`) + cell(380, 0, 130, 120, 'OMB No. 1545-0116<br><br>Form <b>1099-NEC</b><br>(Rev. January 2024)<br><br>For calendar year', y) + `<div style="position:absolute;left:530px;top:20px;font:bold 22px Arial">Nonemployee<br>Compensation</div>`
    + cell(0, 120, 190, 50, 'PAYER’S TIN', '00-0000000') + cell(190, 120, 190, 50, 'RECIPIENT’S TIN', 'XXX-XX-0000') + cell(380, 120, 260, 50, '<b>1</b> Nonemployee compensation', `$   ${amt}`) + cell(640, 120, 110, 260, '<b>Copy B<br>For Recipient</b><br>This is important tax information and is being furnished to the IRS.')
    + cell(0, 170, 380, 60, 'RECIPIENT’S name', 'PAT SAMPLE') + cell(380, 170, 260, 60, '<b>2</b> Payer made direct sales totaling $5,000 or more of consumer products to recipient for resale') + cell(0, 230, 380, 75, 'Street address (including apt. no.)', '200 SAMPLE AVE') + cell(380, 230, 260, 75, '<b>4</b> Federal income tax withheld', '$') + cell(0, 305, 380, 75, 'City or town, state or province, country, and ZIP or foreign postal code', 'DENVER CO 80203') + cell(380, 305, 130, 75, '<b>5</b> State tax withheld', '$') + cell(510, 305, 130, 75, '<b>7</b> State income', `$ ${amt}`),
  new: (p, amt, y) => `<div style="position:absolute;left:0;top:0;font:12px Arial"><b>Form 1099-NEC</b> (Rev. December 2026) &nbsp; Nonemployee Compensation</div>` + cell(0, 24, 380, 50, 'PAYER’S name', p) + cell(0, 74, 380, 46, 'Street address', '100 TEST STREET') + cell(0, 120, 380, 46, 'City or town', 'DENVER') + cell(0, 166, 190, 46, 'PAYER’S TIN', '00-0000000') + cell(190, 166, 190, 46, 'RECIPIENT’S TIN', 'XXX-XX-0000') + cell(0, 212, 380, 50, 'RECIPIENT’S name', 'PAT SAMPLE')
    + cell(380, 24, 230, 50, '<b>1a</b> Nonemployee compensation', `$ ${amt}`) + cell(610, 24, 140, 50, 'OMB No. 1545-0116<br>For calendar year', y) + cell(380, 74, 230, 46, '<b>1b</b> Cash tips', '$') + cell(610, 74, 140, 46, '<b>1c</b> TTOC') + cell(380, 120, 370, 46, '<b>1d</b> Overtime compensation', '$') + cell(380, 166, 370, 46, '<b>2</b> Payer made direct sales totaling $5,000 or more of consumer products to recipient for resale') + cell(380, 212, 185, 50, '<b>4</b> Federal income tax withheld', '$') + cell(565, 212, 185, 50, '<b>7</b> State income', `$ ${amt}`) };
const sheet = f => `<div style="position:relative;width:752px;height:400px;margin:24px">${f}</div>`;
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`nec1099: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start();
  const browser = await chromium.launch();
  try {
    const desk = await browser.newPage({ viewport: { width: 1500, height: 1300 } });
    const snap = async (f, turn) => { await desk.setViewportSize(Math.abs(turn) === 90 ? { width: 1000, height: 1500 } : { width: 1500, height: 1000 });
      await desk.setContent(`<body style="margin:0;background:#4a4038;overflow:hidden"><div style="position:absolute;left:50%;top:50%;width:800px;height:440px;background:#fdfdfb;transform:translate(-50%,-50%) rotate(${turn}deg) scale(1.7)">${sheet(f)}</div>`); return desk.screenshot({ type: 'jpeg', quality: 80 }); };
    const print = async l => { await desk.setContent(l.map((f, i) => `<div style="${i ? 'break-before:page' : ''}">${sheet(f)}</div>`).join('')); return desk.pdf({ format: 'Letter' }); };
    const scan = async l => { const pics = []; for (const f of l) pics.push((await snap(f, 0)).toString('base64')); await desk.setContent(pics.map((b, i) => `<img style="width:100%;${i ? 'break-before:page' : ''}" src="data:image/jpeg;base64,${b}">`).join('')); await desk.waitForFunction(() => [...document.images].every(i => i.complete)); return desk.pdf({ format: 'Letter', landscape: true }); };
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = [], out = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(90000);
      p.on('request', r => { if (!r.url().startsWith(new URL(HOME).origin) && !/^(?:blob|data):/.test(r.url())) out.push(r.url()); else if (r.method() === 'POST' && (r.postData() || '').length > 2000) out.push('POST ' + r.url()); });
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const [year, years, keys] = await p.evaluate(() => { startTour = () => {}; openYearEnd(); return [necShown(), yeYears().map(y => y.year), necRows().map(r => r.dataset.key)]; });
      const LEGAL = { Humana: 'HUMANA INSURANCE COMPANY', Aetna: 'AETNA LIFE INSURANCE COMPANY', UnitedHealthcare: 'UNITED HEALTHCARE SERVICES INC', Devoted: 'DEVOTED HEALTH INC', Cigna: 'CIGNA HEALTH AND LIFE INS CO', Anthem: 'ANTHEM BLUE CROSS', WellCare: 'WELLCARE HEALTH PLANS INC' };
      const [a, b] = keys.filter(k => LEGAL[k]); ok(a && b, `two carriers to try (${keys})`);
      const val = k => p.evaluate(k => necRows().find(r => r.dataset.key === k).querySelector('input').value, k), says = () => p.innerText('#necSays'), done = () => p.waitForFunction(() => _nec && !_nec.busy), kept = y => p.evaluate(y => load1099()[y] || {}, y);
      const give = async (id, files) => { await p.setInputFiles(id, files.map((buffer, i) => id === '#necPdf' ? { name: `f${i}.pdf`, mimeType: 'application/pdf', buffer } : { name: `IMG_${i}.jpg`, mimeType: 'image/jpeg', buffer })); await p.waitForFunction(() => _nec && _nec.busy); await done(); };
      const fits = async m => ok(await p.evaluate(() => { const c = document.getElementById('ye1099Card'); return c.scrollWidth <= c.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('#necBox button,#necBox select')].every(b => b.getBoundingClientRect().height >= 39.9); }), `${at}: it fits, ${m}`);
      await fits('before'); ok(/isn’t kept/.test(await says()), `${at}: says what happens to the picture`);

      // a photo, a little crooked
      const [ask] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-co="necshot"]')]); ok(ask.isMultiple(), `${at}: several at once`);
      await ask.setFiles({ name: 'IMG.jpg', mimeType: 'image/jpeg', buffer: await snap(FORM.old(LEGAL[a], '12,345.67', year), 1.5) }); await p.waitForFunction(() => _nec && _nec.busy); await done();
      if (process.env.SHOT) await p.locator('#ye1099Card').screenshot({ path: path.join(process.env.SHOT, `nec-photo-${w}.png`) });
      eq([await val(a), (await kept(year))[a]], ['12345.67', 12345.67], `${at}: a photo of a form: on its carrier’s line, and saved (${await says()})`); ok((await says()).includes('$12,345.67'), `${at}: and said`); await fits('after');
      // the same one again changes nothing; a corrected one takes its place; Undo brings back what was there
      await give('#necPdf', [await print([FORM.old(LEGAL[a], '12,345.67', year), FORM.old(LEGAL[a], '12,345.67', year)])]); eq(await val(a), '12345.67', `${at}: its copy counts once (${await p.evaluate(() => JSON.stringify(_necSeen))})`);
      await give('#necPdf', [await print([FORM.old(LEGAL[a], '12,000.00', year)])]); eq(await val(a), '12000.00', `${at}: a corrected one takes its place`);
      await p.click('[data-co="necundo"]'); eq([await val(a), (await kept(year))[a]], ['12345.67', 12345.67], `${at}: Undo`);
      // the 2026 form as a PDF, and a second company of the same carrier: together
      await give('#necPdf', [await print([FORM.new(LEGAL[b], '8,020.10', year)])]); eq(await val(b), '8020.10', `${at}: the new form, as a PDF (${await says()})`);
      await give('#necPdf', [await print([FORM.new(`${LEGAL[b].split(' ').slice(0, b === 'UnitedHealthcare' ? 2 : 1).join(' ')} OF COLORADO LLC`, '100.05', year)])]); eq(await val(b), '8120.15', `${at}: two companies of one carrier (${await says()})`); ok(/2 forms together/.test(await says()), `${at}: said so`);
      // a payer nobody knows is asked for; the one line for an agency's 1099
      await give('#necPdf', [await print([FORM.old('SUMMIT DEMO MARKETING LLC', '4,000.00', year)])]); ok(/SUMMIT DEMO MARKETING LLC\. Whose is it\?/.test(await says()), `${at}: asked (${await says()})`); await fits('asking');
      if (process.env.SHOT) await p.locator('#ye1099Card').screenshot({ path: path.join(process.env.SHOT, `nec-ask-${w}.png`) });
      await p.selectOption('#necSays select', { label: 'All in one 1099 (agency or FMO)' }); eq([await val('__all__'), await p.locator('#necSays select').count()], ['4000.00', 0], `${at}: put on the line picked`);
      await p.click('[data-co="necundo"]'); eq([await val('__all__'), (await kept(year)).__all__], ['', undefined], `${at}: and undone`);
      await give('#necPdf', [await print([FORM.old('SUMMIT DEMO MARKETING LLC', '4,000.00', year)])]); await p.selectOption('#necSays select', 'none'); ok(/isn’t on your \d+ statements/.test(await says()), `${at}: none of these`);

      // a form for another year goes to that year; one from before the first statement is said
      const other = years.find(y => y !== year);
      if (other) { await give('#necPdf', [await print([FORM.old(LEGAL[a], '777.00', other)])]); eq([await p.evaluate(() => necShown()), (await kept(other))[a] || (await p.evaluate(() => _nec.ask.length + _nec.in.size))], [other, (await kept(other))[a] ? 777 : 1], `${at}: another year’s`); await p.evaluate(y => necYear(y), year); eq((await kept(year))[a], 12345.67, `${at}: this year’s stays`); }
      await give('#necPdf', [await print([FORM.old(LEGAL[a], '777.00', 2016)])]); ok(/is for 2016, and there are no statements from 2016/.test(await says()), `${at}: a year without statements`);

      // three things at once, one of them no form
      if (touch) {
        await give('#necShot', [await snap(FORM.new(LEGAL[b], '9,500.25', year), -2), await snap('<p style="font:20px Arial">Dear Pat, thank you for your business this year.</p>', 0)]);
        ok(/Number 2 doesn’t look like a 1099-NEC/.test(await says()), `${at}: what isn’t one is said (${await says()})`); ok((await says()).includes('$9,'), `${at}: the other is in`);
        await p.evaluate(() => necUndo()); 
        await give('#necShot', [await snap(FORM.old(LEGAL[a], '3,210.99', year), 90)]); eq(await val(a), '3210.99', `${at}: held sideways (${await says()})`);
        // the same company with only the start of its name read, and another amount: in place of the first, not added to it
        const cutName = LEGAL[a].split(' ')[0]; await give('#necPdf', [await print([FORM.old(cutName, '3,333.33', year)])]); eq([await val(a), /in place of \$3,210\.99/.test(await says()), /forms together/.test(await says())], ['3333.33', true, false], `${at}: a name cut short is the same company (${await says()})`);
        // every form of the year scanned into one PDF
        await give('#necPdf', [await scan([FORM.old(LEGAL[a], '5,111.22', year), FORM.new(LEGAL[b], '6,222.33', year)])]); eq([await val(a), (await kept(year))[b] > 6222], ['5111.22', true], `${at}: a scan of two (${await says()})`);
        // amounts typed into a PDF's own boxes are on the page but not among its words
        await desk.setContent(sheet(FORM.old(LEGAL[a], '', year).replace(/\$ {3}/, '<input style="border:0;font:16px monospace;width:150px" value="$ 7,333.44">'))); await give('#necPdf', [await desk.pdf({ format: 'Letter' })]); eq(await val(a), '7333.44', `${at}: a filled-in box (${await says()})`);
        await give('#necPdf', [Buffer.from('%PDF-1.4\nnot really')]); ok(/can’t be opened/.test(await says()), `${at}: a broken one`);
        await give('#necPdf', [await print(['<p>Form 1099-MISC</p><p>Miscellaneous Information</p><p>3 Other income $900.00</p>'])]); ok(/1099-MISC/.test(await says()), `${at}: the other form`);
      }
      // it came another way: dropped where statements go, or photographed as a receipt; one tap brings it here
      await p.evaluate(() => { necUndo(); openUpload(); }); await p.setInputFiles('#fileInput', { name: '1099-2.pdf', mimeType: 'application/pdf', buffer: await print([FORM.new(LEGAL[b], '6,543.21', year)]) }); await p.waitForFunction(() => /1099/.test((document.querySelector('#uploadResults .btn') || {}).textContent || ''));
      eq(await p.innerText('#uploadResults .btn'), 'It’s a 1099: check it against your pay', `${at}: known for what it is`); await p.click('#uploadResults .btn'); await p.waitForFunction(() => _nec); await done(); ok((await says()).includes('$6,543.21') || Number(await val(b)) >= 6543.21, `${at}: and read (${await says()})`);
      if (touch) { await p.evaluate(() => { necUndo(); gotoView('expenses'); coOpen({}); }); await p.setInputFiles('#coFile', { name: 'IMG.jpg', mimeType: 'image/jpeg', buffer: await snap(FORM.old(LEGAL[a], '2,468.10', year), 1) }); await p.waitForFunction(() => CO && CO.photo && CO.photo.nec);
        eq([await p.innerText('#coShot span'), await p.inputValue('#coNum')], ['That’s a 1099, not a cost.', ''], `${at}: a photo of a form is no cost`); await p.click('[data-co="tonec"]'); await p.waitForFunction(() => _nec); await done(); ok((await says()).includes('$2,468.10'), `${at}: one tap, and it is on its line (${await says()})`); }
      eq(out.filter(u => !/\/api\/upload/.test(u)), [], `${at}: nothing went anywhere`);
      await p.evaluate(() => { for (const r of necRows()) { const i = r.querySelector('input'); if (i.value) { i.value = ''; i.dispatchEvent(new Event('change', { bubbles: true })); } } }); await p.waitForTimeout(900);
      eq(errors, [], `${at}: no errors on the page`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`nec1099: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
