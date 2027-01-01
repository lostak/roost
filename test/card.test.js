'use strict';
// My card (card.js): the contact as a phone reads it, the QR code (each hash below is a code that two readers that know
// nothing of this file, OpenCV and jsQR, read back word for word; the biggest one by jsQR alone), the card in the to-dos' state, the name in the texts, then
// the real page and server at phone and desktop size. The same file in Roost and HiStak.
// Run: node test/card.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const C = require('../card.js'), T = require('../todos.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const bad = (f, re, m) => { assert.throws(f, re, m); n++; };

// ---- the contact ----
eq(C.vcard({ name: 'Pat Example Jr', org: 'Example Insurance, LLC', phone: '3035550142', email: 'pat@example.com', web: 'example.com' }).split('\r\n'),
  ['BEGIN:VCARD', 'VERSION:3.0', 'N:Example Jr;Pat;;;', 'FN:Pat Example Jr', 'ORG:Example Insurance\\, LLC', 'TEL;TYPE=CELL:+13035550142', 'EMAIL:pat@example.com', 'URL:https://example.com', 'END:VCARD'], 'a contact');
eq(C.vcard({ name: 'Ann Lee Sample', phone: '3035550143', web: 'http://example.com/a' }).split('\r\n').slice(2, -1), ['N:Sample;Ann Lee;;;', 'FN:Ann Lee Sample', 'TEL;TYPE=CELL:+13035550143', 'URL:http://example.com/a'], 'two first names, nothing left out empty');
eq(C.vcard({ name: 'Cher;Demo\nTEL:1' }).split('\r\n').length, 5, 'a name can add no line of its own');

// ---- the code ----
{
  const sha = m => crypto.createHash('sha256').update(m.map(r => r.map(b => (b ? '1' : '0')).join('')).join('\n')).digest('hex').slice(0, 16);
  const long = 'abcdefghij 0123456789 '.repeat(40);
  for (const [t, size, mark] of [['A', 21, 'bc9009ae87ca68f1'], ['Zoë & Bö; ünïcode', 25, 'd1e7ab4834a360a2'], [long.slice(0, 63), 37, '1a3bb39bd74960fd'], [long.slice(0, 150), 49, 'add816dbe51ac444'], [long.slice(0, 213), 57, '270f201dccb06ae6'], [long.slice(0, 400), 77, '5ee5d60adbb01482'], [long.slice(0, 666), 97, '3d91b96342df8a15']]) {
    const m = C.qr(t); eq([m.length, sha(m)], [size, mark], `${t.length} letters`);
    // what a reader looks for first: three corners, dark and light in turn between them
    const corner = (x, y) => [0, 1, 2, 3, 4, 5, 6].every(i => [0, 1, 2, 3, 4, 5, 6].every(j => m[y + j][x + i] === (Math.max(Math.abs(i - 3), Math.abs(j - 3)) !== 2)));
    ok(corner(0, 0) && corner(size - 7, 0) && corner(0, size - 7) && m[6].slice(8, size - 8).every((b, i) => b === (i % 2 === 0)), `${t.length} letters: the marks`);
  }
  bad(() => C.qr(long.slice(0, 667)), /too long/, 'too long is said');
  const s = C.svg('A', 'x"<b>'), m = C.qr('A'), back = m.map(r => r.map(() => false));
  for (const [, x, y, w] of s.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) for (let i = 0; i < +w; i++) back[y - 4][x - 4 + i] = true;
  eq(back, m, 'the picture is the code, square for square'); ok(/viewBox="0 0 29 29"/.test(s) && /aria-label="xb"/.test(s) && s.includes('fill="#fff"'), 'with its quiet edge, dark on white');
}

// ---- kept, and in the texts ----
{
  const D = '2026-06-22'; let s = null; const act = o => { s = T.applyAction(s, o, D).state; return s; }, me = o => act(Object.assign({ action: 'me' }, o));
  bad(() => me({ org: 'X' }), /your name/); bad(() => me({ name: 'Pat Example', phone: '555-0142' }), /10 digits/); bad(() => me({ name: 'Pat Example', phone: 'call me' }), /10 digits/); bad(() => me({ name: 'Pat Example', email: 'pat@' }), /email/);
  bad(() => me({ name: 'Pat Example', phone: '3035550142', web: 'javascript:alert(1)' }), /website/); bad(() => me({ name: 'Pat Example' }), /phone number or your email/); bad(() => me({ name: { a: 1 } }), /text/);
  act({ action: 'add', text: 'Appointment with Carl', date: '2026-06-24', time: '14:00', pid: 'q1', how: 'home' });
  const view = () => T.buildTodos(s, [], { today: D, people: { q1: { name: 'Carl Sample', phone: '3035550150' } } });
  eq([view().me, view().items[0].appt.text], [null, 'Hi Carl, this is to confirm our appointment on Wednesday, Jun 24 at 2:00 PM at your home. Does that still work for you?'], 'no card: as before');
  me({ name: ' Pat  Example ', org: 'Example Insurance', phone: '+1 (303) 555-0142', email: 'pat@example.com', web: 'example.com' });
  eq(s.me, { n: 'Pat Example', o: 'Example Insurance', p: '3035550142', e: 'pat@example.com', w: 'example.com' }, 'kept, tidied'); eq(view().me, { name: 'Pat Example', org: 'Example Insurance', phone: '3035550142', email: 'pat@example.com', web: 'example.com', addr: '' }, 'and shown');
  const W = view().words, A = view().items[0].appt;
  eq([A.text, A.missed], ['Hi Carl, it’s Pat Example. This is to confirm our appointment on Wednesday, Jun 24 at 2:00 PM at your home. Does that still work for you?', 'Hi Carl, it’s Pat Example. Sorry we missed each other on Wednesday, Jun 24 at 2:00 PM. When would be a better time for you?'], 'the texts say who they are from');
  eq(T.apptText('offer', { first: 'Carl', times: ['2026-06-23T10:00'], me: 'Pat Example' }, W.offer, D), 'Hi Carl, it’s Pat Example. Would one of these times work for you: tomorrow at 10:00 AM? If not, tell me what does.', 'so does the one that offers times');
  act({ action: 'words', kind: 'confirm', text: W.confirm }); eq(s.t, undefined, 'the usual words saved are still the usual ones');
  act({ action: 'words', kind: 'confirm', text: '{first}: {me} here. See you {when}!' }); eq(view().items[0].appt.text, 'Carl: Pat Example here. See you on Wednesday, Jun 24 at 2:00 PM!', 'your own words with your name');
  me({}); eq([s.me, view().me], [undefined, null], 'taken off'); eq(T.isEmptyState(T.applyAction(null, { action: 'me', name: 'Pat Example', phone: '3035550142' }, D).state), false, 'a card alone is something to keep');
  eq(T.sanitizeState({ me: { n: '<b>x</b>', p: '12', e: 'x', w: 'ftp:x', z: 1 } }, D).me, { n: 'b x /b' }, 'nothing else gets in');
}

// ---- what has to be said before Medicare plans ----
{
  const D = '2026-12-22', W1 = 'We do not offer every plan available in your area. Currently we represent 5 organizations which offer 32 products in your area. Please contact Medicare.gov or 1-800-MEDICARE to get information on all of your options.';
  eq([T.medicareWords('5', '32'), T.medicareWords('3 to 6', '20-41'), T.medicareWords(8, 60, true)], [W1, W1.replace('5 org', '3 to 6 org').replace('32', '20 to 41'), 'Currently we represent 8 organizations which offer 60 products in your area. You can always contact Medicare.gov or 1-800-MEDICARE for help with plan choices.'], 'with the numbers in');
  eq(['1', '', '0', 'x', '5-3', '5-5', '1234'].map(x => T.medicareWords(x, '32')), ['', '', '', '', '', '', ''], 'one company only has nothing to say; not a number: nothing'); eq(T.medicareWords('5', ''), '');
  let s = null; const me = o => { s = T.applyAction(s, { action: 'me', name: 'Pat Example', phone: '3035550142', ...o }, D).state; return T.buildTodos(s, [], { today: D, people: {} }).me; };
  eq(me({ cos: '5', plans: '32', every: false }).say, W1); eq(s.me, { n: 'Pat Example', p: '3035550142', x: '5', y: '32' }, 'kept with the card'); eq([me({}).cos, me({ cos: '3 - 6', plans: '40', every: true }).every, s.me.x, s.me.z], ['5', true, '3-6', 1], 'an older page that doesn’t send them leaves them as they are');
  for (const o of [{ cos: '5', plans: '' }, { cos: '', plans: '32' }, { cos: 'five', plans: '32' }]) bad(() => me(o), /how many companies/); eq(['say', 'cos', 'x'].map(k => k in me({ cos: '', plans: '' }) || k in s.me), [false, false, false], 'taken out');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`card: ${n} checks passed, no browser`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch();
  try {
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(30000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      if (touch) await p.evaluate(() => document.body.classList.add('dark'));
      await p.evaluate(() => { startTour = () => {}; gotoView('prospects'); });
      const fits = async m => ok(await p.evaluate(() => { const c = document.querySelector('#mcBg .td-card,#mtBg .td-card'); return document.documentElement.scrollWidth <= document.documentElement.clientWidth && c.scrollWidth <= c.clientWidth && [...c.querySelectorAll('button,input:not([type=checkbox]),a.btn')].filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 43.5 && b.scrollWidth <= b.clientWidth + 1); }), `${at}: ${m}: fits, room for a finger`);
      const shot = m => process.env.SHOT ? p.screenshot({ path: path.join(process.env.SHOT, `card-${w}-${m}.png`) }) : null;
      await p.click('#view-prospects [data-mc="open"]'); await fits('the form'); await shot('form');
      await p.click('#mcForm .td-save'); ok(/your name/.test(await p.innerText('#mcErr')), `${at}: asks for the name`);
      await p.fill('#mc-name', 'Pat Example'); await p.fill('#mc-phone', '555-0142'); await p.click('#mcForm .td-save'); await p.waitForFunction(() => /10 digits/.test(document.getElementById('mcErr').textContent)); ok(await p.inputValue('#mc-name') === 'Pat Example', `${at}: what was typed stays`);
      await p.fill('#mc-phone', '(303) 555-0142'); await p.fill('#mc-org', 'Example Insurance'); await p.fill('#mc-email', 'pat@example.com'); await p.click('#mcForm .td-save'); await p.waitForSelector('#mcCode svg');
      const card = { name: 'Pat Example', org: 'Example Insurance', phone: '3035550142', email: 'pat@example.com', web: '' };
      eq(await p.evaluate(() => document.querySelector('#mcCode path').getAttribute('d')), / d="([^"]+)"/.exec(C.svg(C.vcard(card)))[1], `${at}: the code holds the card`);
      ok(await p.evaluate(() => { const r = document.querySelector('#mcCode svg').getBoundingClientRect(), n = document.querySelector('#mcCode svg').viewBox.baseVal.width; return Math.abs(r.width - r.height) < 1 && r.width / n >= 4 && getComputedStyle(document.querySelector('#mcCode rect')).fill === 'rgb(255, 255, 255)'; }), `${at}: big enough for a camera, white behind it in the dark too`);
      await fits('the code'); await shot('code');
      if (!touch) { await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await p.click('[data-mc="copy"]'); await p.waitForFunction(() => /Copied/.test(document.body.innerText)); }
      eq(touch ? decodeURIComponent((await p.getAttribute('#mcBg a.btn', 'href')).replace('sms:?&body=', '')) : await p.evaluate(() => navigator.clipboard.readText()), 'Hi, it’s Pat Example, Example Insurance. My number is (303) 555-0142. pat@example.com', `${at}: as a text`);
      await p.click('[data-mc="add"]'); ok(await p.isHidden('#mcBg').catch(() => true) && await p.isVisible('#pqFormCard') && await p.inputValue('#pqSrc') === 'event', `${at}: the person just met goes on Prospects`);
      // it's in Search, and Esc puts it away
      ok(await p.evaluate(() => { mcOpen(); return !!document.getElementById('mcBg'); })); await p.keyboard.press('Escape'); eq(await p.$('#mcBg'), null, `${at}: Esc closes it`);
      // taken off: an appointment's text asks for the name, once it's there the text says it
      await p.evaluate(() => mcOpen(true)); await p.click('[data-mc="clear"]'); await p.waitForFunction(() => !document.getElementById('mcBg') && !tdData().me);
      const id = await p.evaluate(async () => { const c = DATA.clients.list[0].client, d = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10); await tdPost({ action: 'add', text: 'Appointment with {c}', cid: Todos.clientId(c), date: d, time: '14:00', how: 'office' }); const t = tdData().items[0]; mtOpen(t.id); return t.id; });
      ok(!/it’s/.test(await p.innerText('#mtBg .mt-msg')), `${at}: no name yet`); await p.click('#mtBg .me-ask'); await p.fill('#mc-name', 'Pat Example'); await p.fill('#mc-phone', '3035550142'); await p.click('#mcForm .td-save'); await p.waitForFunction(() => !document.getElementById('mcBg'));
      await p.waitForFunction(() => /it’s Pat Example\. This is to confirm/.test(document.querySelector('#mtBg .mt-msg').innerText)); ok(await p.$('#mtBg .me-ask') === null, `${at}: back in the text, which says it now`); await fits('the text'); await shot('text');
      await p.evaluate(id => mtClose() || tdPost({ action: 'delete', id }), id);
      // what to say before Medicare plans: asked for in Call mode, there once the numbers are, on the sheet for a meeting, and to copy
      await p.evaluate(async () => { await pqPost({ action: 'add', name: 'Zoe Sample', src: 'online', phone: '3035550185' }, ''); gotoView('prospects'); cmOpen('prospects'); }); await p.click('#cmOverlay .mw-say summary, .cm-card .mw-say summary'); await p.fill('#cmNote', 'Likes her doctor').catch(() => {});
      await p.click('.mw-say [data-mw]'); await p.fill('#mc-cos', '5'); await p.click('#mcForm .td-save'); await p.waitForFunction(() => /how many companies/i.test(document.getElementById('mcErr').textContent)); await fits('the numbers'); await p.fill('#mc-plans', '32'); await p.click('#mcForm .td-save'); await p.waitForFunction(() => !document.getElementById('mcBg'));
      const said = 'We do not offer every plan available in your area. Currently we represent 5 organizations which offer 32 products in your area. Please contact Medicare.gov or 1-800-MEDICARE to get information on all of your options.';
      eq(await p.evaluate(() => [document.querySelector('.cm-card .mw-say p').textContent, document.getElementById('cmNote') ? document.getElementById('cmNote').value : 'Likes her doctor']), [said, 'Likes her doctor'], `${at}: the words are on the call, and the note typed stays`); await shot('say');
      await p.evaluate(() => { cmClose(); msOpen({ pid: pqData().people[0].id }); }); const sheet = await p.evaluate(() => (document.getElementById('msBg') || { innerText: '' }).innerText); ok(sheet.includes(said), `${at}: and on the meeting sheet`); await p.evaluate(() => msClose());
      await p.evaluate(() => mcOpen()); ok((await p.innerText('#mcBg .mw-card')).includes(said), `${at}: and on My card`); await fits('the card with it'); await shot('say-card'); await p.evaluate(async () => { mcClose(); await pqPost({ action: 'delete', ids: pqData().people.map(x => x.id) }, ''); });
      await p.evaluate(() => tdPost({ action: 'me' }));
      eq(errors, [], `${at}: no errors`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`card: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error('FAILED', e.message.slice(0, 900)); process.exit(1); });
