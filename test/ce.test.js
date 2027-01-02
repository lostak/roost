'use strict';
// Continuing education on Ready to sell (ready.js): the hours a license asks for, the courses taken, which license each counts
// for and what is left, on Home from four months before and in Ask; then the card itself on a computer and a phone. Made-up
// courses only. The same file in Roost and HiStak. Run: node test/ce.test.js
const assert = require('assert');
const { applyAction, buildReady, sanitizeState, hoursText, CE_HOME_DAYS } = require('../ready.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, throws = (f, re) => { assert.throws(f, re); n++; };
const T = '2026-11-20', run = (steps, t) => { let st = null; for (const o of steps) st = applyAction(st, o, t || T).state; return st; }, lic = (o) => Object.assign({ action: 'add', kind: 'license', state: 'TX', expires: '2027-01-31', hours: '24', eth: '3' }, o), course = (date, hours, eth, label) => ({ action: 'course', date, hours: String(hours), eth: eth ? String(eth) : '', label });
const ce = (st, t) => buildReady(st, [], { today: t || T }).dated.find(x => x.kind === 'license').ce;

// the days: two years, from the day after the one before; or as typed
eq([ce(run([lic()])).from, ce(run([lic({ expires: '2028-02-29' })])).from, ce(run([lic({ expires: '2027-02-28' })])).from, ce(run([lic({ from: '2024-02-01' })])).from], ['2025-02-01', '2026-03-01', '2025-03-01', '2024-02-01']);
// what counts: both ends of the days, not the day before, and not after it expired
{ const st = run([lic(), course('2025-01-31', 5), course('2025-02-01', 4, 1), course('2026-06-10', 8), course('2026-11-20', 1.5, 1.5)]), C = ce(st);
  eq([C.done, C.eth_done, C.left, C.eth_left, C.met, C.courses], [13.5, 2.5, 10.5, 0.5, false, 3]); const R = buildReady(st, [], { today: T }); eq(R.courses.map(c => [c.hours, c.counts.length]), [[1.5, 1], [8, 1], [4, 1], [5, 0]], 'the newest first'); eq(hoursText(C.left, C.eth_left), '10.5 CE hours to go, 0.5 of them ethics'); }
// ethics still missing when the hours are all there: that is what is left
{ const C = ce(run([lic(), course('2026-03-02', 24, 1)])); eq([C.left, C.eth_left, C.met], [2, 2, false]); eq(hoursText(2, 2), '2 CE hours to go, all in ethics'); eq(hoursText(1, 1), '1 CE hour to go, in ethics'); eq(hoursText(5, 0), '5 CE hours to go'); }
{ const C = ce(run([lic(), course('2026-03-02', 21), course('2026-03-09', 3, 3)])); eq([C.left, C.met], [0, true]); } { const C = ce(run([lic({ eth: '' }), course('2026-03-02', 30, 2)])); eq([C.left, C.eth, C.done, C.met], [0, 0, 30, true]); }
// one course for two licenses, and one that none of them takes; a license without hours asks for none
{ const R = buildReady(run([lic(), lic({ state: 'OK', expires: '2028-05-31', hours: '24', eth: '' }), lic({ state: 'NM', hours: '', eth: '' }), course('2026-07-01', 6), course('2025-05-01', 2)]), [], { today: T }), id = s => R.dated.find(x => x.state === s).id; eq(R.courses.map(c => c.counts.slice().sort()), [[id('TX'), id('OK')].sort(), [id('TX')]]); eq(R.dated.find(x => x.state === 'NM').ce, null); }
// ten made-up years of courses against a plain count
for (let s = 1; s <= 300; s++) { let x = (s * 7919 + 13) % 2147483647; const rnd = k => (x = (x * 48271) % 2147483647) % k, day = () => `20${24 + rnd(3)}-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`, H = 10 + rnd(30), E = rnd(5), L = Array.from({ length: rnd(9) }, () => { const h = 1 + rnd(8); return { d: day(), h, e: rnd(3) ? 0 : 1 + rnd(h) }; }), C = ce(run([lic({ hours: String(H), eth: E ? String(E) : '' }), ...L.map(c => course(c.d, c.h, c.e))], '2026-12-31'), '2026-12-31');
  const M = L.filter(c => c.d > '2025-01-31' && c.d <= '2027-01-31'), h = M.reduce((a, c) => a + c.h, 0), e = M.reduce((a, c) => a + c.e, 0); eq([C.done, C.eth_done, C.left, C.met], [h, e, Math.max(0, H - h, E - e), h >= H && e >= E], String(s)); }

// Home: from four months before, once; with the renewal when that is due too; not once the hours are done
{ const home = (t, more) => ((buildReady(run([lic({ expires: '2027-06-30' }), ...(more || [])], t), [], { today: t }).home || { rows: [] }).rows).filter(x => /license/.test(x.what)).map(x => [x.tag, x.text]);
  eq(CE_HOME_DAYS, 120); eq(home('2027-03-01'), []); eq(home('2027-03-02'), [['CE', '24 CE hours to go, 3 of them ethics, by Jun 30, 2027.']]); eq(home('2027-05-01'), [['Renew', 'Expires Jun 30, 2027, in 60 days. 24 CE hours to go, 3 of them ethics.']]); eq(home('2027-03-02', [course('2027-02-02', 24, 3)]), []); eq(home('2027-05-01', [course('2027-02-02', 24, 3)]), [['Renew', 'Expires Jun 30, 2027, in 60 days.']]); }

// renewed: courses count from the day after the old one expired, when the day was typed in; a new typed day is taken as it is
{ let st = run([lic({ expires: '2027-01-31', from: '2024-02-01' })]); const E = o => ce(applyAction(st, Object.assign({ action: 'edit', id: 'r1', state: 'TX', hours: '24', eth: '3' }, o), T).state); eq(E({ expires: '2030-01-31', from: '2024-02-01' }).from, '2027-02-01'); eq(E({ expires: '2030-01-31', from: '2027-03-01' }).from, '2027-03-01'); eq(E({ expires: '2027-02-28', from: '2024-02-01' }).from, '2024-02-01', 'a slip put right'); eq(E({ expires: '2030-01-31', from: '' }).from, '2028-02-01'); eq(E({ hours: '', eth: '', from: '', expires: '2030-01-31' }), null); }
// what is not taken, and what is saved
for (const [o, re] of [[course('2026-11-21', 3), /future/], [course('2026-11-01', 0), /hours/], [course('2026-11-01', 'abc'), /hours/], [course('2026-11-01', 201), /hours/], [course('2026-11-01', 2, 3), /ethics/], [course('2026-02-30', 2), /date/], [lic({ hours: '24', eth: '30' }), /ethics/], [lic({ hours: '', eth: '3' }), /ethics/], [lic({ from: '2027-02-01' }), /before/], [lic({ hours: 'lots' }), /number/]]) throws(() => applyAction(null, o, T), re);
{ const st = run([lic(), course('2026-06-10', 3, 3, 'Ethics <b>')]); eq(st.items.r2, { kind: 'course', label: 'Ethics b', done: '2026-06-10', hours: 3, eth: 3 }); eq(sanitizeState(JSON.parse(JSON.stringify(st))), st); eq(st.items.r1, { kind: 'license', state: 'TX', expires: '2027-01-31', hours: 24, eth: 3 }); const gone = applyAction(st, { action: 'delete', id: 'r2' }, T).state; eq(ce(gone).done, 0); eq(applyAction(gone, { action: 'restore', id: 'r2', item: st.items.r2 }, T).state.items.r2, st.items.r2); eq(run([{ action: 'add', kind: 'eo', label: 'Sample Mutual', expires: '2027-01-31', hours: '24' }]).items.r1, { kind: 'eo', label: 'Sample Mutual', expires: '2027-01-31' }); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`ce: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js'); await start(); const browser = await chromium.launch();
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 600, hasTouch: w < 600 }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
    // the page's own server part: a list kept here and changed by the same ready.js
    const t = await p.evaluate(() => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); }), plus = k => new Date(Date.parse(t + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10); let st = null; const sent = [];
    await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); });
    await p.route(/\/api\/ready(\?|$)/, async r => { const o = r.request().postDataJSON(); sent.push(o); try { const x = applyAction(st, o, t); st = x.state; await r.fulfill({ json: { status: 'ok', id: x.id } }); } catch (e) { await r.fulfill({ status: 400, json: { status: 'error', message: 'Ready: ' + e.message } }); } });
    await p.route(/\/api\/data(\?|$)/, async r => { const u = new URL(r.request().url()); u.searchParams.set('sample', '1'); const x = await r.fetch({ url: String(u) }), j = await x.json(); j.ready = buildReady(st, [], { today: t }); await r.fulfill({ response: x, json: j }); });
    await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('ready')); const seen = s => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.checkVisibility(); }, s), text = s => p.evaluate(s => document.querySelector(s).innerText.replace(/\s+/g, ' ').trim(), s);
    ok(!(await seen('#rdCeCard')), 'no license yet: nothing to count');
    // a license without hours: the card asks for them, and its button opens the license at the hours
    await p.evaluate(() => rdOpenForm()); await p.selectOption('#rdState', 'TX'); await p.fill('#rdExpires', plus(100)); await p.click('#rdForm [type=submit]'); await p.waitForSelector('#rdCe [data-act=ce]'); ok(/Set the hours/.test(await text('#rdCe'))); await p.click('#rdCe [data-act=ce]'); await p.waitForFunction(() => document.activeElement && document.activeElement.id === 'rdHours');
    await p.fill('#rdEth', '3'); await p.fill('#rdHours', ''); await p.click('#rdForm [type=submit]'); ok(/CE hours too/.test(await text('#rdMsg'))); await p.fill('#rdHours', '24'); await p.click('#rdForm [type=submit]'); await p.waitForFunction(() => /0 of 24 hours, 0 of 3 in ethics/.test(document.querySelector('#rdCe').innerText));
    // courses: without hours it says so, then they add up; the bar goes by what is left
    await p.click('#rdCeForm [type=submit]'); ok(/Put in the hours/.test(await text('#rdCeMsg'))); const add = async (name, hours, eth) => { await p.fill('#rdCeName', name); await p.fill('#rdCeHours', hours); await p.fill('#rdCeEth', eth); await p.click('#rdCeForm [type=submit]'); await p.waitForFunction(name => document.querySelector('#rdCourses').innerText.includes(name), name); };
    await add('Annuity basics', '8', ''); await add('Ethics for agents', '3', '3'); ok(/11 of 24 hours, 3 of 3 in ethics/.test(await text('#rdCe')) && /13 to go/i.test(await text('#rdCe')), await text('#rdCe')); eq(await p.evaluate(() => { const b = document.querySelector('.rd-ce'); return [b.max, b.value, document.querySelector('#rdCeName').value]; }), [24, 11, '']); ok(/counts for TX/.test(await text('#rdCourses')));
    eq(sent.filter(o => o.action === 'course').map(o => [o.label, o.date, o.hours, o.eth]), [['Annuity basics', t, '8', ''], ['Ethics for agents', t, '3', '3']]);
    ok(await p.evaluate(() => { const r = askNow('how many ce hours do i have left'); return r.kind === 'cehours' && r.head === '13 hours to go' && r.view === 'ready'; }), 'Ask says the same'); ok(await p.evaluate(() => readyCsvRows(rdData()).some(r => r[0] === 'CE course' && r[7] === '3 hours, 3 in ethics')), 'the spreadsheet has the courses');
    // one taken out, and Undo; then all done
    await p.click('#rdCourses [data-act=cedel]'); await p.waitForFunction(() => document.querySelectorAll('#rdCourses li').length === 1); ok(/8 of 24/.test(await text('#rdCe'))); await p.getByRole('button', { name: 'Undo' }).first().click(); await p.waitForFunction(() => document.querySelectorAll('#rdCourses li').length === 2); ok(/11 of 24/.test(await text('#rdCe')));
    await add('Long course', '13', ''); ok(/All 24 done, 3 of them ethics/.test(await text('#rdCe')), await text('#rdCe')); eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing wider than the screen');
    // the other kinds of cover ask for no hours
    await p.evaluate(() => rdOpenForm()); await p.selectOption('#rdKind', 'eo'); ok(!(await seen('#rdHours')) && !(await seen('#rdFrom'))); eq(errs, []); await ctx.close();
  }
  await browser.close(); console.log(`ce: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
