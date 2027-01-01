'use strict';
// The sheet for a meeting: who, what they have, what to see to first, what to ask, and no pay on it; on one page of paper.
// The appointment as a calendar file that any calendar reads, the same event when it's brought in again. And a text about an
// appointment greets them as they go by. The same file in Roost and HiStak. Run: node test/meetsheet.test.js
const assert = require('assert'), path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..'), M = f => require(path.join(ROOT, f)), T = M('touch.js'), L = M('lists.js'), O = M('todos.js'), W = M('soa.js'), S = M('samplebook.js'), { buildSummary } = M('aggregate.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const DAY = '2027-01-01', recs = S.movedTo(DAY), book = o => { const c = S.sampleConfig(); Object.assign(c, o || {}); return c; };

// ---- greeted as they go by ----
{
  const cfg = book(), id = T.clientId('DEMO, DAVID'); cfg.todos = cfg.profile.todos = O.applyAction(cfg.todos, { action: 'add', text: 'Appointment with {c}', date: '2027-01-05', time: '14:00', cid: id, how: 'home' }, DAY).state;
  const D = buildSummary(recs, cfg), t = D.todos.items.find(x => x.cid === id && x.appt); ok(/^Hi Dave,/.test(t.appt.text) && /^Hi Dave,/.test(t.appt.missed), 'the text to confirm, and the one after a no-show: ' + t.appt.text); eq(t.name, 'David Demo', 'their name stays their name');
  const gone = D.lists.people.find(p => !p.on); cfg.touch = cfg.profile.touch = T.applyAction(cfg.touch, { action: 'details', id: gone.id, g: 'Skip' }, DAY).state; eq(buildSummary(recs, cfg).lists.people.find(p => p.id === gone.id).f, 'Skip', 'somebody who left too');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`meetsheet: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z'));
    const cfg = book(), id = T.clientId('DEMO, DAVID'), set = (k, m, o) => { const z = m.applyAction(cfg[k], o, DAY); cfg[k] = cfg.profile[k] = z.state; return z; };
    set('touch', T, { action: 'details', id, a: '14 Main St, Denver, CO 80202' }); set('todos', O, { action: 'note', cid: id, text: 'Likes mornings, two dogs' }); const at = set('todos', O, { action: 'add', text: 'Appointment with {c}', date: '2027-01-05', time: '14:00', cid: id, how: 'home' }).id; set('todos', O, { action: 'add', text: 'Bring the Part D list to {c}', date: '2027-01-04', cid: id }); set('todos', O, { action: 'add', text: 'Appointment with {c}', date: '2027-02-20', time: '09:30', cid: T.clientId('DEMO, KATE'), how: 'phone' });
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(buildSummary(recs, cfg)) })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const txt = s => p.locator(s).first().innerText().then(s => s.replace(/\u00a0/g, ' ')), D = buildSummary(recs, cfg), c = D.clients.list.find(x => x.client === 'DEMO, DAVID');

    await p.evaluate(i => mtOpen(i), at); await p.click('#mtBg [data-ms="appt"]'); let s = await txt('#msBg .ms-doc');
    for (const x of ['David Demo', 'Jan 5, 2027, 2:00 PM', 'At their home, 14 Main St, Denver, CO 80202', '(720) 555-0103', '(303) 555-0198', 'goes by Dave', 'What Dave has with you', 'Bring the Part D list to David Demo', 'Likes mornings, two dogs', 'email']) ok(s.includes(x), w + x);
    const held = c.detail.filter(x => x.status !== 'No'); eq(await p.locator('#msBg .ms-plans li').count(), held.length, w + 'each policy in force'); for (const x of held) ok(s.includes(x.carrier) && s.includes(`no. ${x.policy}`), w + x.policy);
    ok(!/\$|residual|commission|chargeback|advance/i.test(s), w + 'nothing about pay'); eq((s.match(/14 Main St/g) || []).length, 1, w + 'the address once'); ok(/No Scope of Appointment on file/.test(s), w + 'no Scope yet: said first');
    await p.click('#msNotes'); s = await txt('#msBg .ms-doc'); ok(!s.includes('two dogs'), w + 'without my notes');
    // on paper: one letter page, nothing else of the app, room to write
    await p.click('#msBg [data-ms="print"]'); eq(await p.evaluate(() => window.__printed), 1); await p.emulateMedia({ media: 'print' });
    const pr = await p.evaluate(() => ({ other: [...document.body.children].filter(e => e.id !== 'msSheet' && getComputedStyle(e).display !== 'none' && e.offsetHeight).length, lines: [...document.querySelectorAll('#msSheet .ms-lines i')].filter(e => e.offsetHeight >= 28).length, dark: getComputedStyle(document.querySelector('#msSheet h2')).color })); eq(pr, { other: 0, lines: 7, dark: 'rgb(0, 0, 0)' }, w + 'black on white, lines to write on');
    if (!phone) { const pdf = (await p.pdf({ format: 'Letter', preferCSSPageSize: true })).toString('latin1'); eq((pdf.match(/\/Type\s*\/Page\b/g) || []).length, 1, 'one page'); } await p.evaluate(() => dispatchEvent(new Event('afterprint'))); await p.emulateMedia({ media: null }); eq(await p.evaluate(() => [document.documentElement.className.includes('ms-on'), document.getElementById('msSheet').children.length]), [false, 0]);

    // the calendar file
    const save = async sel => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return [d.suggestedFilename(), fs.readFileSync(await d.path(), 'utf8')]; };
    const [name, one] = await save('#msBg [data-ms="ics"]'); eq(name, 'appointment-2027-01-05.ics'); ok(one.startsWith('BEGIN:VCALENDAR\r\n') && one.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(one), w + 'as the standard has it');
    for (const x of ['DTSTART:20270105T140000', 'DTEND:20270105T150000', 'SUMMARY:David Demo', 'LOCATION:14 Main St\\, Denver\\, CO 80202', 'TRIGGER:-PT1H', `UID:appt-${at}@`]) ok(one.includes(x), w + x);
    await p.keyboard.press('Escape'); eq(await p.evaluate(() => [!!document.getElementById('msBg'), !!document.getElementById('mtBg')]), [false, true], w + 'Escape closes the sheet, not the appointment under it'); await p.evaluate(() => mtClose());
    await p.evaluate(() => gotoView('agenda')); const [, all] = await save('#agAppts [data-ms="all"]'), ahead = D.todos.items.filter(t => t.appt && `${t.date}T${t.time || '23:59'}` > '2027-01-01T11:00').length; eq((all.match(/BEGIN:VEVENT/g) || []).length, ahead, w + 'every appointment ahead, also the ones after this week'); ok(all.includes('DTSTART:20270220T093000'));
    // late at night, long names and other alphabets
    const odd = await p.evaluate(() => msIcs([{ id: 'x1', date: '2027-12-31', time: '23:30', title: 'Zoë, “the” ' + 'é'.repeat(60) + '; x', text: 'x', appt: { how: 'place', where: 'Line\\one' } }, { id: 'x2', date: '2027-01-09', time: null, title: 'No time', text: 'x', appt: { how: 'open', where: '' } }], 0)); ok(odd.includes('DTEND:20280101T003000') && odd.includes('DTSTART;VALUE=DATE:20270109') && odd.includes('LOCATION:Line\\\\one'), w + 'over midnight, and a day without a time');
    ok(odd.split('\r\n').every(l => Buffer.byteLength(l) <= 75) && odd.replace(/\r\n /g, '').includes('Zoë\\, “the” ' + 'é'.repeat(60) + '\\; x'), w + 'lines of 75 bytes at most, no letter cut in two');

    // a client without an appointment, one with a Scope on file, and a prospect
    const so = D.soa.items.find(x => x.client && x.status === 'ok' && D.lists.people.some(q => q.client === x.client && q.on)); await p.evaluate(q => openClient(q), so.client); await p.click('#cliReach [data-pp="open"]'); await p.click('#ppBg [data-pp="me"]'); s = await txt('#msBg .ms-doc'); ok(s.includes('Scope of Appointment on file: ' + so.products.map(x => D.soa.products[x]).join(', ').slice(0, 10)) && !(await p.locator('#msBg [data-ms="ics"]').count()), w + 'the Scope on file, no calendar without a time'); await p.keyboard.press('Escape');
    const q = D.prospects.people.find(x => x.open && x.note); await p.evaluate(i => msOpen({ pid: i }), q.id); s = await txt('#msBg .ms-doc'); ok(s.includes(q.name) && s.includes(q.note) && s.includes('Who else helps you decide?') && !s.includes('has with you'), w + 'a prospect: their own questions');
    eq(await p.evaluate(() => { const c = document.querySelector('.ms-card'); return [c.scrollWidth <= c.clientWidth, document.documentElement.scrollWidth <= innerWidth]; }), [true, true], w + 'nothing sticks out'); await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`meetsheet: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
