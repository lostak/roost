'use strict';
// A copy of everything, and bringing it back (bringback.js, "Keep a copy, or bring one back" on Review): what was typed in
// goes into the export ZIP and comes out the same in either app; the real server gives a ZIP that the page opens, adds the
// statements that aren't here, skips the ones that are, puts back what was typed and undoes it. The same file in Roost and HiStak.
// Zero dependencies (the page part needs a browser). Run: node test/bringback.test.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = require('../bringback.js'), S = require('../samplebook.js'), { buildZip } = require('../ziplite.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, J = x => JSON.parse(JSON.stringify(x));

// ---- the file itself
const typed = J(S.sampleConfig()), prof = typed.profile;
const SECT = Object.fromEntries(B.SECTIONS.filter(k => prof[k]).map(k => [k, prof[k]]));
const own = { convention_level: 7, self_names: ['Demo Agent'], tax: { status: 'married', expenses: 1200 } };
const goals = { 2026: { net: 90000 } }, map = [{ kw: 'DEMO', name: 'Demo Life' }];
const roost = { ai_key: 'sk-secret', statements_dir: '/x', allowed_hosts: ['y'], mobile_sync_dir: '/z', goals, carrier_map: map, profile: { ...own, ...SECT, onboarding: { hidden: true }, tax: { ...own.tax, form1099: { 2025: { 'Demo Life': 400 } }, est_paid: { 2026: { 1: 500, 3: 700 } } } } };
const histak = { goals, carrier_map: map, ...SECT, onboarding: { hidden: true }, form1099: { 2025: { 'Demo Life': 400 } }, tax_paid: { 2026: { q1: { amount: 500, at: null }, q3: { amount: 700, at: null } } }, profile: own };
const fR = J(B.pack(roost, 'Roost', '2026-12-28')), fH = J(B.pack(histak, 'HiStak', '2026-12-28'));
eq(fR.settings, fH.settings, 'the same things typed into either app make the same file');
ok(!/sk-secret|statements_dir|allowed_hosts|mobile_sync/.test(JSON.stringify(fR)), 'no key, folder or address is in it');
const tidy = k => require(`../${k}.js`).sanitizeState(SECT[k]);
for (const [app, start] of [['Roost', { ai_key: 'mine', statements_dir: '/here' }], ['HiStak', {}]]) for (const f of [fR, fH]) {
  const c = B.put(J(start), B.open(J(f)).settings, app), at = app === 'Roost' ? c.profile : c;
  for (const k of Object.keys(SECT)) assert.deepStrictEqual(J(at[k]), J(tidy(k)), `${app}: ${k}`);
  eq([c.goals, c.carrier_map, c.ai_key, c.statements_dir], [goals, map, start.ai_key, start.statements_dir], `${app}: goals and carriers are back, its own key and folder untouched`);
  eq(app === 'Roost' ? [c.profile.tax.form1099, c.profile.tax.est_paid] : [c.form1099, c.tax_paid], app === 'Roost' ? [{ 2025: { 'Demo Life': 400 } }, { 2026: { 1: 500, 3: 700 } }] : [histak.form1099, histak.tax_paid], `${app}: the 1099s and the tax payments, each where this app keeps them`);
  eq([c.profile.convention_level, c.profile.self_names, c.profile.tax.status], [7, ['Demo Agent'], 'married'], `${app}: level, names and tax answers`);
  eq(J(B.pack(c, app, '2026-12-28').settings), J(B.open(J(f)).settings), `${app}: and a copy made from that is the same again`);
}
{ // what is there now makes way, whole, and Undo gives it back
  const c = J(roost), before = J(c), day = '2026-12-28', small = { what: fR.what, v: 1, app: 'Roost', made: day, settings: { todos: { i: prof.todos.i.slice(0, 1) } } };
  const a = B.answer(c, { file: small }, 'Roost', day, () => {}); eq([Object.keys(c.profile), c.goals, c.ai_key], [['todos'], undefined, 'sk-secret'], 'only what the copy holds is left of what was typed');
  B.answer(c, { file: J(a.was) }, 'Roost', day, () => {}); eq(J(B.open(J(B.pack(c, 'Roost', day)))), J(B.open(J(B.pack(before, 'Roost', day)))), 'Undo: as it was');
  const look = J(c), l = B.answer(look, { file: small, look: true }, 'Roost', day, () => { throw new Error('not asked for'); }); eq(look, J(c), 'a look changes nothing');
  eq([l.has, l.made, l.here[0]], [[[1, 'to-do', 'to-dos']], day, [prof.todos.i.length, 'to-do', 'to-dos']], 'and says what is in it and what is here');
  assert.throws(() => B.answer(c, { file: small }, 'Roost', day, () => { throw new Error('x'); }), /nothing was changed/); n++;
}
for (const [bad, says] of [[null, /isn’t a copy/], [{}, /isn’t a copy/], [{ ...fR, v: 2 }, /newer version/], [[1], /isn’t a copy/]]) { assert.throws(() => B.open(bad), e => e.plain && says.test(e.message)); n++; }
{ const evil = JSON.parse(`{"what":"${fR.what}","v":1,"settings":{"__proto__":{"x":1},"goals":{"__proto__":{"y":1},"2026":{"net":5}},"todos":{"i":"no"},"set_aside":{"a":1},"ai_key":"k","profile":[1]}}`), o = B.open(evil).settings;
  eq([Object.keys(o), o.goals, ({}).y], [['goals'], { 2026: { net: 5 } }, undefined], 'a made-up file brings nothing but what fits'); }
eq(B.counts(fR.settings).slice(0, 2), [[prof.todos.i.length, 'to-do', 'to-dos'], [Object.keys(prof.prospects.items).length, 'prospect', 'prospects']], 'counted in an agent’s own words');

// ---- the real server and page
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`bringback: ${n} checks passed (no browser: the page was skipped)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bringback-')), browser = await chromium.launch();
  try {
    const post = (p, b) => A.request('POST', p, b), data = async () => JSON.parse((await A.request('GET', '/api/data')).body);
    await post('/api/todos', { action: 'add', text: 'Call Alice', date: '2030-01-02' }); await post('/api/goals', { year: 2026, net: 90000 });
    const bad = await post('/api/bring-back', { file: { what: 'x' } }); eq([bad.status, JSON.parse(bad.body).message], [400, 'That file isn’t a copy made by Roost or HiStak.'], 'the server says no in plain words');
    if (A.HISTAK) eq((await A.request('POST', '/api/bring-back', { file: fR, look: true }, { signedOut: true })).status, 401, 'nobody but the one signed in');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('review'));
    // the ZIP, saved from the card, opened by the page's own reader
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-bb=save]')]), zip = path.join(tmp, 'copy.zip'); await dl.saveAs(zip); ok(/-export-\d{4}-\d\d-\d\d\.zip$/.test(dl.suggestedFilename()), 'Save a copy gives the ZIP');
    const inside = await p.evaluate(async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), z = bbZip(u), txt = async k => new TextDecoder().decode(await z.get(k)()); return { names: [...z.keys()], file: JSON.parse(await txt('Backup/settings.json')), readme: await txt('README.txt') }; }, fs.readFileSync(zip).toString('base64'));
    eq([inside.file.settings.todos.i[0].t, inside.file.settings.goals], ['Call Alice', { 2026: { net: 90000 } }], 'with what was typed in it'); ok(/bring it all back/.test(inside.readme), 'and the README says how to bring it back');
    if (!A.HISTAK) eq(inside.names.filter(x => /^Statements\/\d{4}\/.*\.pdf$/.test(x)).length, A.BOOK.length, 'and every statement PDF');

    // on a computer where other things were typed since: the statements go in, what was typed only when ticked
    await post('/api/todos', { action: 'add', text: 'Typed since', date: '2030-01-03' });
    const F = require('./fixtures/statements.js'), pdf = F.fixturePdf(F.FIXTURES[0]), pic = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
    const mine = J(inside.file); const made = path.join(tmp, 'other.zip');
    fs.writeFileSync(made, buildZip([{ name: 'my copy/Statements/2031/one.pdf', data: pdf }, { name: 'my copy/Statements/2031/broken.pdf', data: '%PDF-1.4 nothing' }, { name: 'my copy/Receipts/2026/a.jpg', data: pic }, { name: 'my copy/Backup/settings.json', data: JSON.stringify(mine) }]));
    const choose = async f => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#bbCard [data-bb=pick]')]); await c.setFiles(f); await p.waitForSelector('#uploadResults .ur:not(.pending)'); };
    const says = () => p.evaluate(() => document.querySelector('#uploadResults .ur').innerText), titles = async () => (await data()).todos.items.map(x => x.text || x.title || x.t).sort();
    const before = (await data()).statement_count; await choose(made); const t = await says();
    ok(/2 statements/.test(t) && /1 to-do/.test(t) && /With 1 photo of a receipt/.test(t) && /takes the place of what is here now: 2 to-dos/.test(t), 'it says what is in the copy and what it replaces: ' + t);
    eq(await p.evaluate(() => [bbPdf.checked, bbSet.checked]), [true, false], 'with something typed here, only the statements are ticked');
    ok(await p.evaluate(() => { const m = document.querySelector('#uploadModal .modal'), b = [...m.querySelectorAll('.bb-opt,.bb-do .btn')]; return m.scrollWidth <= m.clientWidth && b.every(x => x.getBoundingClientRect().height >= 43.9 && x.scrollWidth <= x.clientWidth + 1); }), 'it fits a phone, easy to tap');
    await p.click('[data-bb=go]'); await p.waitForFunction(() => /^(It’s back|Not all)/.test((document.querySelector('.bb-h') || {}).innerText || '')); const done = await says();
    ok(/1 statement added/.test(done) && /1 file couldn’t be read: broken\.pdf/.test(done) && !/typed in is back/.test(done), 'one added, the broken one named: ' + done);
    eq([(await data()).statement_count, await titles()], [before + 1, ['Call Alice', 'Typed since']], 'the statement counts, what was typed is untouched');
    await p.evaluate(() => closeUpload()); await choose(made); await p.check('#bbSet'); await p.click('[data-bb=go]'); await p.waitForSelector('[data-bb=undo]'); const again = await says();
    ok(/was here already|here already/.test(again) && /What you typed in is back/.test(again), 'again: already here, and now what was typed too: ' + again); eq([(await data()).statement_count, await titles()], [before + 1, ['Call Alice']], 'as the copy has it');
    await p.waitForFunction(() => DATA.todos.items.length === 1); n++;
    await p.click('[data-bb=undo]'); await p.waitForFunction(() => /Undone/.test(document.querySelector('.bb-h').innerText)); eq(await titles(), ['Call Alice', 'Typed since'], 'Undo');
    // not one of ours
    fs.writeFileSync(path.join(tmp, 'x.zip'), buildZip([{ name: 'holiday.txt', data: 'hi' }])); fs.writeFileSync(path.join(tmp, 'y.zip'), 'no zip at all');
    for (const [f, want] of [['x.zip', /Not a copy made by Roost or HiStak/], ['y.zip', /can’t be opened/]]) { await p.evaluate(() => closeUpload()); await choose(path.join(tmp, f)); ok(want.test(await says()), f); }
    // dropped on Upload, and found in Search
    await p.evaluate(() => { closeUpload(); openUpload(); }); await p.setInputFiles('#fileInput', made); await p.waitForSelector('[data-bb=go]'); n++;
    for (const q of ['restore', 'new computer', 'how do i get my data back']) ok(await p.evaluate(q => { const r = cmdkResults(q).filter(x => x.type === 'view' || x.type === 'action')[0] || srchNear(q)[0]; return !!r && /^Keep a copy/.test(r.label); }, q), `Search: ${q}`);
    ok(await p.evaluate(() => { const b = document.querySelector('.bb-new [data-bb=pick]'); return !!b; }), 'the first visit offers it'); eq(errors, [], 'no page errors');
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(`bringback: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
