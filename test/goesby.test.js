'use strict';
// The name a client goes by, and a second number with whose it is: kept with the birthday and the phone number, used to
// greet them in every message, found by Search, shown on their page and on the call card, undone in one tap.
// The same file in Roost and HiStak. Run: node test/goesby.test.js
const assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..'), T = require(path.join(ROOT, 'touch.js')), S = require(path.join(ROOT, 'samplebook.js')), { buildSummary } = require(path.join(ROOT, 'aggregate.js'));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, bad = (o, re, st) => { assert.throws(() => T.applyAction(st || null, { action: 'details', id, ...o }, DAY), re); n++; };
const DAY = '2027-01-05', id = T.clientId('SAMPLE, ROBERT'), set = (o, st) => T.applyAction(st || null, { action: 'details', id, ...o }, DAY).state;

// ---- what is kept ----
const a = set({ b: '01-08', p: '(303) 555-0142', g: '  Bob ', q: '720.555.0199', w: 'daughter  Ann' });
eq(a.c[id], { b: '01-08', p: '3035550142', g: 'Bob', q: '7205550199', w: 'daughter Ann' }, 'tidied'); eq(T.sanitizeState(JSON.parse(JSON.stringify(a))), a, 'and the same once saved and read back');
eq(set({ g: 'Rob' }, a).c[id], { ...a.c[id], g: 'Rob' }, 'only what is sent changes'); eq(set({ q: '' }, a).c[id], { b: '01-08', p: '3035550142', g: 'Bob' }, 'without the second number, whose it is goes too');
eq(set({ g: 'Mary Jo' }).c[id], { g: 'Mary Jo' }, 'a name alone is worth keeping'); eq(set({ g: '' }, set({ g: 'Bob' })).c, {}, 'and cleared, nothing is left'); eq(set({ w: 'son' }, set({ g: 'Bob' })).c[id], { g: 'Bob' }, 'whose, without a number, is nothing');
bad({ g: '4 pm' }, /letters only/); bad({ g: '7up' }, /letters only/); bad({ q: '555' }, /10 digits/); bad({ p: '3035550142', q: '303-555-0142' }, /same as the first/); bad({}, /nothing to change/); eq(T.applyAction(a, { action: 'birthday', id, b: '01-08', g: 'X' }, DAY).state, a, 'only the details set it');
for (const g of ['J.R.', "D'Arcy", 'José', 'Anne-Marie']) eq(set({ g }).c[id].g, g, `${g} is a name`);
eq(T.applyAction(set({ g: 'X' }, a), { action: 'restore', id, rec: a.c[id] }, DAY).state, a, 'Undo puts all of it back'); eq(T.sanitizeState({ c: { [id]: { g: 7, q: '12', w: 'x' } } }).c, {}, 'nonsense is dropped');

// ---- what it does ----
const pols = ['SAMPLE, ROBERT', 'SAMPLE, ALICE'].map((client, i) => ({ client, policy: 'P' + i, family: 'Med Supp', carrier: 'Carrier', status: 'Yes', firstAdvance: '2024-01-10', firstResidual: '2024-02-10', lastResidual: '2026-12-10', residual: 300, residualPayments: 30 }));
const D = T.buildTouch(a, pols, { today: DAY }), bob = D.clients.find(c => c.id === id), alice = D.clients.find(c => c.id !== id);
eq([bob.first, bob.name, bob.goes, alice.first, alice.goes, alice.alt], ['Bob', 'Robert Sample', 'Bob', 'Alice', null, null], 'greeted as Bob, filed as Robert');
ok(D.upcoming.filter(o => o.cid === id).length === 2 && D.upcoming.filter(o => o.cid === id).every(o => /\bBob\b/.test(o.msg) && !/Robert/.test(o.msg)) && /^Hi Bob,/.test(bob.msg_checkin), 'in the birthday, the anniversary and the check-in');
eq([D.goes, D.reach['SAMPLE, ROBERT'].phone, D.reach['SAMPLE, ROBERT'].alt], [{ 'SAMPLE, ROBERT': 'Bob' }, '3035550142', { phone: '7205550199', phone_fmt: '(720) 555-0199', tel: 'tel:+17205550199', who: 'daughter Ann' }], 'both numbers');

// ---- the pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`goesby: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), recs = S.movedTo('2027-01-01');
  for (const width of [1280, 390]) {
    const phone = width < 600, ctx = await b.newContext({ viewport: { width, height: 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(), errs = [], sent = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z'));
    const cfg = S.sampleConfig(), now = () => buildSummary(recs, cfg);
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    await p.route('**/api/touch', r => { const o = JSON.parse(r.request().postData()); sent.push(o); cfg.touch = cfg.profile.touch = T.applyAction(cfg.touch, o).state; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const know = () => p.locator('#cliReach .tc-know').innerText().then(s => s.replace(/\s+/g, ' ').trim()), who = await p.evaluate(() => { const has = DATA.touch.reach; return fuItems().map(x => x.client).find(c => has[c] && !DATA.touch.goes[c]); }); ok(who, 'somebody to call');
    await p.evaluate(() => openClient('DEMO, DAVID')); ok(/^Goes by Dave .*Daughter Ann \(303\) 555-0198 Change On paper$/.test(await know()), `${width}px: the sample shows one: ${await know()}`);
    eq(await p.locator('#cliReach a.tc-alt').isVisible(), phone, 'on a phone a tap calls it; a computer shows the number');
    await p.evaluate(c => openClient(c), who); const was = await know(); await p.click('#cliReach .tc-know .tc-cli-add'); await p.waitForFunction(() => document.activeElement.id === 'tcGoes', null, { timeout: 5000 }).catch(() => {}); eq(await p.evaluate(() => document.activeElement.id), 'tcGoes', 'Change opens the form, at the name');
    await p.fill('#tcGoes', '12'); await p.click('#tcForm button[type=submit]'); await p.waitForFunction(() => /letters only/.test(document.getElementById('tcMsg').innerText)); ok(true); await p.fill('#tcGoes', 'Zibby'); await p.fill('#tcAlt', await p.inputValue('#tcPhone')); await p.click('#tcForm button[type=submit]'); await p.waitForFunction(() => /same as the first/.test(document.getElementById('tcMsg').innerText)); ok(true); eq(sent, [], 'nothing is sent until it is right');
    await p.fill('#tcAlt', '303 555 0177'); await p.fill('#tcWhose', 'son Max'); await p.click('#tcForm button[type=submit]'); await p.waitForFunction(() => document.getElementById('view-client').classList.contains('active'));
    eq([sent.length, sent[0].action, sent[0].g, sent[0].q, sent[0].w], [1, 'details', 'Zibby', '3035550177', 'son Max']); ok(/Goes by Zibby.*Son Max \(303\) 555-0177/.test(await know()), 'back on their page, with it');
    eq(await p.evaluate(() => clientSearch(DATA.clients.list, 'zibby', 8).map(r => r.c.client)), [who], 'Search finds them by it'); eq(await p.evaluate(() => telMatches('3035550177').map(m => [m.client, m.fmt])), [[who, '(303) 555-0177, son Max']], 'and by the second number: who is calling');
    await p.evaluate(c => { const q = cmQueue(fuItems(), tcReachOf); CM = { src: CM_SRC.followups, q, calls: q.calls, no_phone: 0, i: 0, log: [], busy: false, err: '', ask: '', note: '' }; const d = document.createElement('div'); d.id = 'gbCard'; d.innerHTML = cmCardHtml(q.calls.find(x => x.client === c)); CM = null; document.body.append(d); }, who);
    eq([await p.locator('#gbCard .cm-goes').innerText(), (await p.locator('#gbCard .cm-via').innerText()).trim()], ['goes by Zibby', 'Or son Max: (303) 555-0177'], 'the call card says both');
    await p.evaluate(() => document.getElementById('gbCard').remove()); const undo = p.locator('#fuToast button').first(); await undo.click(); await p.waitForFunction(() => !Object.values(DATA.touch.goes).includes('Zibby')); await p.evaluate(c => openClient(c), who); eq(await know(), was, 'Undo takes it all back');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side'); eq(errs, [], 'no script errors'); await ctx.close();
  }
  await b.close(); console.log(`goesby: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
