'use strict';
// Clients into the phone's own contacts, so that it says who is calling (card.js: person, people; the block in the page): the
// file as a contacts app reads it, only the new and changed ones the second time, and nothing about anybody's plans in it. Read
// back with a reader of its own here and with the page's own (the one for files from Google, an iPhone or Outlook). Made-up
// people only. The same file in Roost and HiStak. Run: node test/contactsout.test.js
const assert = require('assert');
const C = require('../card.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
// a card read by the book (RFC 2426): folded lines put together, then the name, its parameters and its value
function read(text) { return text.split('BEGIN:VCARD\r\n').slice(1).map(c => c.split('END:VCARD')[0].replace(/\r\n /g, '').trim().split('\r\n').map(l => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1)]; })); }
const val = (c, k) => (c.find(x => x[0] === k || x[0].startsWith(k + ';')) || [])[1], parts = v => v.split(/(?<!\\);/).map(x => x.replace(/\\(.)/g, '$1'));

const ann = { id: 'aaaaaaaaaaa1', name: 'Ann Sample', goes: 'Annie', phone: '3035550142', alt: '3035550143', whose: 'daughter, Bea', email: 'ann@example.com', addr: '12 Main St, Apt 4, Denver, CO 80202' };
{ const c = read(C.person(ann) + '\r\n')[0]; eq([val(c, 'VERSION'), parts(val(c, 'N')).slice(0, 2), val(c, 'FN'), val(c, 'NICKNAME')], ['3.0', ['Sample', 'Ann'], 'Ann Sample', 'Annie']); eq(c.filter(x => x[0].startsWith('TEL')).map(x => x[1]), ['+13035550142', '+13035550143']); eq(val(c, 'NOTE'), 'The second number: daughter\\, Bea'); eq(parts(val(c, 'ADR')), ['', '', '12 Main St, Apt 4', 'Denver', 'CO', '80202', '']); eq([val(c, 'EMAIL'), val(c, 'CATEGORIES')], ['ann@example.com', 'Clients']); }
eq(parts(val(read(C.person({ name: 'Mary Ann Van Sample Jr.', phone: '3035550144' }))[0], 'N')).slice(0, 2), ['Sample Jr.', 'Mary Ann Van']); eq(parts(val(read(C.person({ name: 'Cher', phone: '3035550144' }))[0], 'N')).slice(0, 2), ['', 'Cher']); ok(!/ADR|EMAIL|NOTE|NICK/.test(C.person({ name: 'Bo Test', phone: '3035550144' })));
// no line longer than 75 bytes, a letter of two or three bytes never cut in two, and put together again it is the same
{ const long = { name: 'José Ñandú ' + 'Ümläut'.repeat(9), phone: '3035550145', addr: `${'Calle de los Álamos 1234, '.repeat(4)}Denver, CO 80202` }, t = C.person(long); ok(t.split('\r\n').every(l => Buffer.byteLength(l) <= 75) && t.split('\r\n').some(l => l[0] === ' ')); eq(val(read(t)[0], 'FN'), long.name); eq(parts(val(read(t)[0], 'ADR'))[2], 'Calle de los Álamos 1234, '.repeat(4).slice(0, -2)); }
// the first time everybody with a number; then only who is new or changed
{ const L = [ann, { id: 'b', name: 'Bo Test', phone: '3035550146' }, { id: 'c', name: 'No Number', phone: '' }, { id: 'd', name: '', phone: '3035550147' }, null], A = C.people(L, null); eq([A.all.length, A.fresh.length], [2, 2]); eq(C.people(L, A.marks).fresh.length, 0);
  const M = [Object.assign({}, ann, { email: 'new@example.com' }), L[1], { id: 'e', name: 'Eve Test', phone: '3035550148' }]; eq(C.people(M, A.marks).fresh.map(x => x.id), [ann.id, 'e']); eq(C.people([], A.marks), { all: [], fresh: [], marks: {} }); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`contactsout: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js'); await start(); const browser = await chromium.launch();
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 600, hasTouch: w < 600, acceptDownloads: true }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u += (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
    await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => { gotoView('touch'); tcOpenPaste(); }); await p.waitForFunction(() => document.querySelector('#tcVcBtn').textContent && document.querySelector('#tcVcBtn').checkVisibility());
    const want = await p.evaluate(() => vcList()), txt = s => p.evaluate(s => { const e = document.querySelector(s); return e.hidden || !e.checkVisibility() ? null : e.textContent; }, s); ok(want.length > 20); eq([await txt('#tcVcBtn'), await txt('#tcVcAll')], [`Save ${want.length} clients to my contacts`, null]);
    const save = async s => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(s)]); const fs = require('fs'), t = fs.readFileSync(await d.path(), 'utf8'); return [d.suggestedFilename(), t]; };
    const [name, text] = await save('#tcVcBtn'); ok(/^(?:roost|histak)-clients-\d{4}-\d\d-\d\d\.vcf$/.test(name), name); ok(text.startsWith('BEGIN:VCARD\r\n'), 'no mark in front that a contacts app would trip over');
    const R = read(text); eq(R.map(c => [val(c, 'FN'), val(c, 'TEL')]), want.map(c => [c.name, '+1' + c.phone])); ok(!/medicare|advantage|supp|plan\b|humana|\$/i.test(text), 'nothing about their plans');
    eq(await p.evaluate(t => ctRead(t).length, text), want.length, 'the page reads its own file back');
    await p.waitForFunction(n => document.querySelector('#tcVcSay').textContent.includes(`(${n})`), want.length); eq([await txt('#tcVcBtn'), await txt('#tcVcAll')], [null, `All ${want.length} again`]);
    // one of them gets an email address: the next file has only that one; all again is always there
    await p.evaluate(() => { tcData().clients.find(c => c.phone).email = 'new@example.com'; return vcDraw(); }); eq(await txt('#tcVcBtn'), 'Save the 1 new or changed to my contacts'); const [, one] = await save('#tcVcBtn'); eq(read(one).map(c => val(c, 'EMAIL')), ['new@example.com']); await p.waitForFunction(() => document.querySelector('#tcVcBtn').hidden); eq(read((await save('#tcVcAll'))[1]).length, want.length);
    ok(!(await p.evaluate(c => Object.keys(localStorage).some(k => /contactsSent/.test(k) && localStorage.getItem(k).includes(c.name.split(' ')[1])), want[0])), 'no name is kept for it'); eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); eq(errs, []); await ctx.close();
  }
  await browser.close(); console.log(`contactsout: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
