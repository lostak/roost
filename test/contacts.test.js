'use strict';
// Phone numbers and birthdays filled in from your own contacts (Keep in touch; the same block and test in Roost and HiStak).
//  1. reading: vCards as Google, an iPhone and older Android phones write them, and Google's, Outlook's and a CRM's CSV.
//  2. matching: only the missing is filled in, a mobile number first, what's on file stays, anything unclear is left out.
//  3. in headless Chromium on the real server: a file, and contacts handed over by the phone; ticking off; saved; Undo.
// Made-up people and 555-01xx numbers only. Without Playwright part 3 prints "skipped". Run: node test/contacts.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { HOME, HISTAK, start, request, cookieFor } = require('./fixtures/realapp.js');
let n = 0;
const ok = (v, m) => { assert.ok(v, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const src = fs.readFileSync(path.join(__dirname, '..', HISTAK ? 'app.js' : 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const { ctRead, ctRows, ctPerson, ctBday, ctHtml } = new Function('esc', 'titleize', 'chkPlural', 'tcMD', cut('// ---- pasting a list of birthdays', '\n// ---- one client\'s birthday and phone number ----').replace(/^/, 'function tcPhoneDigits(s){' + cut('function tcPhoneDigits(s){', '\n// A row\'s way').slice(27) + '\n') + '; return { ctRead, ctRows, ctPerson, ctBday, ctHtml };')(esc, s => esc(s), (k, a, b) => k + ' ' + (k === 1 ? a : b), x => x);

// ---- 1. reading ----
eq(['1951-03-14', '19510314', '--03-14', '--0314', '1951-03-14T00:00:00Z', '3/14/1951', '0/0/00', '1951-13-40', ''].map(ctBday), ['03-14', '03-14', '03-14', '03-14', '03-14', '03-14', null, null, null], 'a birthday as contacts write it: the month and day');
const vcf = ['BEGIN:VCARD', 'VERSION:3.0', 'N:Sample;Alice;M.;;', 'FN:Alice M. Sample', 'item1.TEL;TYPE=HOME:(303) 555-0101', 'TEL;TYPE=CELL,pref:+1 (720) 555-0102', 'BDAY:1951-03-14', 'NOTE:likes tea\\, and', '  biscuits', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Nu=C3=B1ez;Jos=C3=', '=A9;;;', 'TEL;CELL:3035550103', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:4.0', 'FN:Office\\, Front', 'TEL;VALUE=uri:tel:+44-20-7946-0101', 'END:VCARD'].join('\r\n');
eq(ctRead(vcf), [{ name: 'Alice M. Sample', tels: ['7205550102', '3035550101'], b: '03-14' }, { name: 'José Nuñez', tels: ['3035550103'], b: null }, { name: 'Office, Front', tels: [], b: null }], 'vCards 2.1, 3 and 4: a mobile number first, folded and encoded lines, a number abroad left out');
eq(ctRead('First Name,Middle Name,Last Name,Birthday,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value\nAlice,,Sample, --03-14,Home,(303) 555-0101 ::: 303-555-0104,Mobile,720-555-0102\n"Bob ""B""",,Baker,,,,,\n'),
  [{ name: 'Alice Sample', tels: ['7205550102', '3035550101', '3035550104'], b: '03-14' }, { name: 'Bob ""B"" Baker'.replace(/""/g, '"'), tels: [], b: null }], 'Google\'s CSV, two numbers in one cell');
eq(ctRead('\u0022First Name\u0022,\u0022Last Name\u0022,\u0022Home Phone\u0022,\u0022Home Fax\u0022,\u0022Mobile Phone\u0022,\u0022Birthday\u0022\r\n\u0022Carla\u0022,\u0022Cruz\u0022,\u0022\u0022,\u0022303-555-0199\u0022,\u0022303-555-0105\u0022,\u00224/2/1949\u0022\r\n'), [{ name: 'Carla Cruz', tels: ['3035550105'], b: '04-02' }], 'Outlook\'s CSV, the fax left alone');
eq(ctRead('Client;DOB;Cell Phone\n"Sample, Alice";3/14/1951;303.555.0106\n'), [{ name: 'Sample, Alice', tels: ['3035550106'], b: '03-14' }], 'a CRM\'s, with semicolons');
eq(ctRead('Sample, Alice 3/14/1951 (303) 555-0101\nBob Baker 4/2'), null, 'a plain list isn\'t one: it is read as a pasted list');

// ---- 2. matching ----
const C = (id, client, b, phone) => ({ id, client, b, phone }), D = { clients: [C('a', 'SAMPLE, ALICE'), C('b', 'BAKER, BOB', null, '3035550110'), C('c', 'CRUZ, CARLA', '04-02', null), C('d', 'DIAZ, DANA'), C('e', 'EVANS, EVE', '01-01', '3035550111'), C('f', 'TWIN, TERRY'), C('g', 'TWIN, TERRY A')] };
const P = ctRows([ctPerson('Alice Sample', [{ t: '303-555-0101' }, { t: '720-555-0102', m: true }], '1951-03-14'), ctPerson('Bob Baker', [{ t: '303-555-0112' }], ''), ctPerson('Carla M Cruz', [{ t: '303-555-0113' }], '1949-05-05'),
  ctPerson('Dana Diaz', [{ t: '303-555-0114' }], ''), ctPerson('Dana Diaz', [{ t: '303-555-0115' }], ''), ctPerson('Eve Evans', [{ t: '303-555-0111' }], ''), ctPerson('Terry Twin B', [{ t: '303-555-0116' }], ''), ctPerson('Plumber', [{ t: '303-555-0117' }], ''), ctPerson('No Number', [], '')], D);
eq(P.rows.map(r => [r.cid, r.st, r.p, r.b]), [['b', 'kept', null, null], ['c', 'add', '3035550113', null], ['d', 'many', null, null], ['e', 'same', null, null], ['a', 'add', '7205550102', '03-14']], 'the missing number and birthday; what is on file stays; two people of one name are left out');
eq([P.add, P.kept, P.same, P.many, P.none, P.phones, P.bdays], [2, 1, 1, 2, 1, 2, 1], 'counted');
ok(!/Plumber|0117/.test(JSON.stringify(P) + JSON.stringify(ctHtml(P))), 'a contact who isn\'t a client is only counted');
eq(ctRows([ctPerson('Dana Diaz', [{ t: '303-555-0114' }, { t: '303-555-0115' }], ''), ctPerson('Dana Diaz', [{ t: '303-555-0115' }], '')], D).rows.map(r => r.p), ['3035550115'], 'the same person kept twice: the number both have');

// ---- 3. the page ----
(async () => {
  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (e) { console.log('contacts: browser part skipped (Playwright not installed)'); }
  if (chromium) {
    await start();
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } }); await ctx.addCookies(cookieFor());
      await ctx.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); });
      const p = await ctx.newPage(), errors = [], sent = []; p.on('pageerror', e => errors.push(e.message)); p.on('request', r => { if (r.method() === 'POST') sent.push(r.postData() || ''); });
      await p.goto(HOME + '#/touch'); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.querySelector('#view-touch.active')); await p.waitForTimeout(500);
      const who = await p.evaluate(() => tcData().clients.filter(c => !c.phone && !c.b).slice(0, 3).map(c => ({ id: c.id, client: c.client, name: c.name })));
      const told = async () => JSON.parse((await request('GET', '/api/data')).body).touch.clients.filter(c => who.some(w => w.id === c.id)).map(c => [who.findIndex(w => w.id === c.id), c.phone || '', c.b || '']).sort((a, b) => a[0] - b[0]);
      await p.click('#tcPasteBtn'); eq(await p.evaluate(() => [document.getElementById('tcCtBtn').hidden, !!document.querySelector('.tc-file').offsetHeight]), [true, true], 'a browser that can\'t open contacts offers the file only');
      const card = (w, tel, b) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${w.name}\r\nTEL;TYPE=CELL:${tel}\r\n${b ? 'BDAY:' + b + '\r\n' : ''}END:VCARD\r\n`;
      await p.setInputFiles('#tcCtFile', { name: 'contacts.vcf', mimeType: 'text/vcard', buffer: Buffer.from(card(who[0], '303-555-0121', '1950-02-03') + card(who[1], '303-555-0122') + card({ name: 'Zed Plumber' }, '303-555-0123')) });
      await p.waitForSelector('#tcPreview:not([hidden])');
      eq(await p.evaluate(() => [document.querySelectorAll('#tcPvList input:checked').length, document.getElementById('tcPvSave').textContent, /1 contact not a client/i.test(document.getElementById('tcPvSum').textContent)]), [2, 'Save 1 birthday and 2 phone numbers', true], 'the clients found, ready to save');
      ok(await p.evaluate(() => { const v = document.documentElement; return v.scrollWidth <= v.clientWidth && [...document.querySelectorAll('.ct-on')].every(e => e.getBoundingClientRect().height >= 32); }), 'it fits a phone, with room to tap');
      await p.click(`#tcPvList input[data-ct="${who[1].id}"]`); eq(await p.textContent('#tcPvSave'), 'Save 1 birthday and 1 phone number', 'one ticked off');
      sent.length = 0; await p.click('#tcPvSave'); await p.waitForSelector('#tcPasteCard[hidden]', { state: 'attached' });
      eq(await told(), [[0, '3035550121', '02-03'], [1, '', ''], [2, '', '']], 'saved for the one, not for the other');
      ok(sent.length === 1 && !/Plumber|0123|0122/.test(sent[0]), 'nothing about anyone else left the page');
      await p.click('.fu-toast .btn'); await p.waitForTimeout(700); eq((await told())[0], [0, '', ''], 'Undo takes it back');

      await p.evaluate(w => { window.__contacts = async () => [{ name: w[2].name, tels: [{ t: '303-555-0131', m: false }, { t: '303-555-0132', m: true }], b: '--06-07' }, { name: 'Zed Plumber', tels: [{ t: '303-555-0123', m: true }] }]; }, who);
      await p.click('#tcPasteBtn'); await p.click('#tcCtBtn'); await p.waitForSelector('#tcPvList input'); await p.click('#tcPvSave'); await p.waitForSelector('#tcPasteCard[hidden]', { state: 'attached' });
      eq((await told())[2], [2, '3035550132', '06-07'], 'straight from the phone\'s contacts: the mobile number and the birthday');
      await p.evaluate(() => { window.__contacts = async () => { const e = new Error('no'); e.say = 'Not allowed.'; throw e; }; }); await p.click('#tcPasteBtn'); await p.click('#tcCtBtn'); await p.waitForFunction(() => document.getElementById('tcPasteMsg').textContent === 'Not allowed.'); n++;
      await p.setInputFiles('#tcCtFile', { name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from(`${who[1].name} 5/6/1948 303-555-0141`) }); await p.waitForFunction(() => /Save 1 birthday and 1 phone number/.test(document.getElementById('tcPvSave').textContent)); n++;
      // Chrome on a phone: its own list to pick from (names and numbers, no birthdays), and the page says a file does everyone
      await p.click('#tcPreview [data-act="cancel-paste"]');
      await p.evaluate(w => { delete window.__contacts; window.asked = null; Object.defineProperty(navigator, 'contacts', { configurable: true, value: { select: async (f, o) => { window.asked = [f, o]; return [{ name: [w[1].name], tel: ['(303) 555-0151'] }]; } } }); }, who);
      await p.click('#tcPasteBtn');
      eq(await p.evaluate(() => { const a = document.getElementById('tcPasteIn').getBoundingClientRect(), b = document.querySelector('#tcPasteForm .dp-form-acts').getBoundingClientRect(); return [document.getElementById('tcCtBtn').hidden, document.getElementById('tcCtPick').hidden, b.top - a.bottom >= 8]; }), [false, false, true], 'the browser\'s own list is offered, with what it can\'t do');
      await p.click('#tcCtBtn'); await p.waitForSelector('#tcPvList input'); eq(await p.evaluate(() => window.asked), [['name', 'tel', 'email'], { multiple: true }], 'it asks for names, numbers and emails only');
      await p.click('#tcPvSave'); await p.waitForSelector('#tcPasteCard[hidden]', { state: 'attached' }); eq((await told())[1], [1, '3035550151', ''], 'the one picked is saved');
      // Who's calling: that number typed or pasted into Search, whole or its last digits, in any shape
      const find = async q => { await p.evaluate(() => openCmdk()); await p.fill('#cmdkInput', q); return p.evaluate(() => [...document.querySelectorAll('#cmdkList .cmdk-item')].map(e => e.innerText.replace(/\s+/g, ' '))); };
      const nm = who[1].client.split(',')[0].toLowerCase();
      for (const q of ['+1 (303) 555-0151', '3035550151', '303.555.0151', '555-0151', '0151']) ok((r => r[0].toLowerCase().includes(nm) && r[0].includes('Phone (303) 555-0151'))(await find(q)), `${q} finds who it is`);
      ok((r => /^\S* ?New to-do to call \(303\) 555-0199 back No client has this number/.test(r[0]))(await find('303 555 0199')), 'a number nobody has: a to-do to call back');
      eq(await p.evaluate(() => ['2026', '12/25', 'D1042', '555', '303-555-01511', 'Alice 0151'].map(telDigits)), ['2026', '', '', '', '', ''], 'dates, policy numbers and words are not phone numbers');
      eq(await p.evaluate(() => telItems('2026', DATA.clients.list)), [], 'nothing is offered for a few digits nobody\'s number has');
      await p.click('#cmdkList .cmdk-item'); await p.waitForSelector('#tdIn'); eq(await p.inputValue('#tdIn'), 'Call (303) 555-0199 back today', 'the to-do, written'); await p.click('[data-td="close"]');
      await find('555-0151'); await p.click('#cmdkList .cmdk-item'); await p.waitForFunction(n => new RegExp(n, 'i').test((document.querySelector('.view.active h1, .view.active h2, #cliDetailName') || {}).textContent || ''), nm); n++;
      eq(await p.evaluate(t => { document.getElementById('cliSearch').value = t; const r = filteredClients().map(c => c.client); document.getElementById('cliSearch').value = ''; return r; }, '(303) 555-0151'), [who[1].client], 'the Clients page finds it too');
      await p.evaluate(() => { location.hash = '#/touch'; }); await p.waitForSelector('#view-touch.active');
      // A button stretched over a phone's width keeps its words in the middle
      eq(await p.evaluate(() => [...document.querySelectorAll('.tc-acts .btn')].filter(b => b.offsetWidth > 60).slice(0, 12).filter(b => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), o = b.getBoundingClientRect(); return Math.abs((t.left + t.right) / 2 - (o.left + o.right) / 2) > 3; }).map(b => b.textContent)), [], 'button words are centred');
      eq(errors, [], 'no page errors');
    } finally { await browser.close(); }
  }
  console.log(`contacts: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
