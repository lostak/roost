'use strict';
// Letters to print: the words filled in, who gets one and who may not be written to yet, the page drawn where a #10 window
// envelope shows the address, reworded letters kept, and "Mark as mailed" logged (and undone) on the call list, in Keep in
// touch and in Retention. The same file in Roost and HiStak. Run: node test/letters.test.js
const assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..'), M = f => require(path.join(ROOT, f)), L = M('lists.js'), T = M('touch.js'), P = M('lapses.js'), O = M('todos.js'), S = M('samplebook.js'), { buildSummary } = M('aggregate.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, no = (f, re) => { assert.throws(f, re); n++; };
const A = 'aaaaaaaaaaaa', B = 'bbbbbbbbbbbb', DAY = '2027-01-05';

// ---- the words ----
const who = { f: 'Ann', name: 'Ann Sample', c: ['Aetna'], yrs: '5 years' };
for (const k of Object.keys(L.LETTERS)) {
  const t = L.fillLetter(L.LETTERS[k].t, who), bare = L.fillLetter(L.LETTERS[k].t, {});
  ok(/^Dear Ann,/.test(t) && !/[{}]|  /.test(t), k + ': filled in'); ok(/^Dear friend,/.test(bare) && !/[{}]|  |undefined/.test(bare), k + ': reads right with nothing known');
  ok(L.LETTERS[k].t.length <= L.LETTER_MAX && !/premium|benefit|enroll|switch|\bfree\b|best plan|save money|star rating|Medicare Advantage/i.test(t), k + ': names no plan, price or benefit');
}
ok(L.fillLetter(L.LETTERS.left.t, who).includes('your Aetna plan with me has ended') && L.fillLetter(L.LETTERS.left.t, {}).includes('your plan with me has ended'), 'the carrier, when it is known');
eq(L.cleanLetter('\n\nDear <b>Ann</b>,\r\n\r\n\r\n\r\nHi   there\t!\n\n'), 'Dear b Ann /b ,\n\nHi there !', 'paragraphs stay, the rest is tidied');
eq(L.cleanLetter('x\n'.repeat(90)).split('\n').length, L.LETTER_LINES, 'a page of lines at most');

// ---- kept and logged ----
let st = L.applyAction(null, { action: 'letter', k: 'thanks', m: 'Dear {first},\n\nThanks!' }, DAY).state; eq(st.w, { thanks: 'Dear {first},\n\nThanks!' }); eq(L.sanitizeState(JSON.parse(JSON.stringify(st))), st); eq(L.isEmptyState(st), false);
eq(L.applyAction(st, { action: 'letter', k: 'thanks', m: '' }, DAY).state.w, undefined, 'back to the first wording'); eq(L.applyAction(null, { action: 'letter', k: 'thanks', m: L.LETTERS.thanks.t }, DAY).state.w, undefined, 'the same words aren’t kept'); no(() => L.applyAction(null, { action: 'letter', k: 'nope', m: 'x' }), /unknown letter/);
let r = L.applyAction(st, { action: 'save', n: 'Mine', r: { st: 'all' } }, DAY); const id = r.id; st = L.applyAction(r.state, { action: 'log', id, c: A, o: 'na' }, '2027-01-02').state;
r = L.applyAction(st, { action: 'mailed', id, cs: [A, B, A] }, DAY); eq([r.n, r.state.l[0].t[A].map(e => e.o), r.state.l[0].t[B]], [2, ['na', 'lt'], [{ d: DAY, o: 'lt' }]], 'once each'); eq(L.applyAction(r.state, { action: 'mailed', id, cs: [A, B] }, DAY).n, 0, 'twice in a day is once');
eq(L.applyAction(r.state, { action: 'mailed', id, cs: [A, B], off: true }, DAY).state, st, 'Undo: as it was'); no(() => L.applyAction(st, { action: 'mailed', id, cs: ['Ann Sample'] }, DAY), /who it went to/); eq(L.contacts(r.state)[B], { d: DAY, v: 'letter' }, 'a letter counts as being in touch');
const ppl = [{ id: A, name: 'Ann', on: true, l: ['ms'], c: [], g: [], y: 9, p: '3035550142' }, { id: B, name: 'Bo', on: false, l: ['ma'], c: [], g: [], y: 0, p: null }], at = d => L.work(r.state.l[0], ppl, d).rows.map(x => [x.p.name, x.status, x.due]);
eq(at('2027-01-14'), [['Ann', 'wait', '2027-01-15'], ['Bo', 'done', null]], 'a call ten days after the letter; who left a Medicare plan: the next step is theirs'); eq(at('2027-01-15')[0], ['Ann', 'call', '2027-01-15']);
ok(/^Letter sent Jan 5, call again/.test(L.say(L.work(r.state.l[0], ppl, '2027-01-08').rows[0], '2027-01-08')));
const t0 = T.applyAction(null, { action: 'log', id: A, kind: 'birthday', via: 'skip', y: 2027 }, DAY).state, t1 = T.applyAction(t0, { action: 'mailed', list: [{ id: A, kind: 'birthday', y: 2027 }, { id: B }] }, DAY);
eq([t1.n, t1.state.c[A].t, t1.state.c[B].t], [2, [{ d: DAY, k: 'birthday', v: 'letter', y: 2027 }], [{ d: DAY, k: 'checkin', v: 'letter' }]], 'a birthday letter marks that birthday, another is a check-in');
eq(T.applyAction(t1.state, { action: 'mailed', list: [{ id: A, kind: 'birthday', y: 2027 }, { id: B, kind: 'checkin' }], off: true }, DAY).state.c, {}, 'undone'); no(() => T.applyAction(null, { action: 'mailed', list: [{ id: A, kind: 'birthday', y: 1999 }] }, DAY), /which year/); no(() => T.applyAction(null, { action: 'mailed', list: [] }, DAY), /who it went to/);
const p1 = P.applyAction(null, { action: 'letters', ids: [A, B, A] }, DAY); eq([p1.n, p1.state.p], [2, { [A]: [{ d: DAY, o: 'letter' }], [B]: [{ d: DAY, o: 'letter' }] }]); eq(P.applyAction(p1.state, { action: 'letters', ids: [A, B], off: true }, DAY).state.p, {}); no(() => P.applyAction(null, { action: 'letters', ids: ['x'] }, DAY), /who it went to/);
eq(O.applyAction(null, { action: 'me', name: 'Jane Agent', phone: '3035550100', addr: '100 Market St, Denver, CO 80202' }, DAY).state.me.a, '100 Market St, Denver, CO 80202', 'the agent’s own address, for the letterhead');

// ---- the page ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`letters: ${n} checks passed (no browser here for the page)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const b = await chromium.launch(), recs = S.movedTo('2027-01-01');
  const errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await b.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(), sent = [];
    p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); window.print = () => { window.__printed = document.querySelectorAll('#ltSheet .lt-page').length; window.__pages = [...document.querySelectorAll('#ltSheet .lt-to')].map(e => e.children.length); }; }); await p.clock.setFixedTime(new Date('2027-01-01T18:00:00Z'));
    const cfg = S.sampleConfig(); for (const x of Object.values(cfg.touch.c)) delete x.a;   // the sample's own addresses out: this test gives its own
    const now = () => buildSummary(recs, cfg), D0 = now(), mods = { touch: T, lists: L, lapses: P, todos: O };
    const addr = (pid, a) => { cfg.touch = cfg.profile.touch = T.applyAction(cfg.touch, { action: 'details', id: pid, a }, '2027-01-01').state; };
    D0.touch.clients.slice(0, 12).forEach((c, i) => { if (i % 3 !== 1) addr(c.id, `${i + 11} Main St, Apt 4, Denver, CO 80202`); });
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    for (const k of Object.keys(mods)) await p.route('**/api/' + k, x => { const o = JSON.parse(x.request().postData()); sent.push([k, o]); let body; try { const z = mods[k].applyAction(cfg[k], o, '2027-01-01'); cfg[k] = cfg.profile[k] = z.state; body = { status: 'ok', id: z.id, n: z.n }; } catch (e) { body = { status: 'error', message: e.message }; } x.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const txt = s => p.locator(s).first().innerText(), lt = a => p.click(`#ltBg [data-lt="${a}"]`);

    // everyone in Keep in touch: the ones with an address get one, the others can be given one here
    await p.evaluate(() => { gotoView('touch'); tcPick('all'); }); await p.click('#tcLetBtn');
    const all = D0.touch.clients.length; ok((await txt('.lt-n')).startsWith(`8 of ${all} have a mailing address`), w + 'how many get one'); eq(await txt('#ltAt'), '1 of 8'); ok(/Print 8 letters/.test(await txt('#ltBg [data-lt="print"]')));
    const first = D0.touch.clients[0]; ok((await txt('#ltPaper .lt-body')).startsWith(`Dear ${first.first},`), w + 'the preview is the first one’s'); await lt('prev'); eq(await txt('#ltAt'), '8 of 8', w + 'round to the last'); await lt('next');
    await p.click('.lt-miss summary'); const inp = p.locator('.lt-addr').first(), who2 = await inp.getAttribute('data-id'); await inp.fill('Denver'); await inp.press('Tab'); ok(/street, the city, the state and the ZIP/.test(await txt('#ltErr')), w + 'half an address: said');
    await inp.fill('5 Elm St\u002c Boulder CO 80301'); await inp.press('Tab'); await p.waitForFunction(() => /^9 of/.test(document.querySelector('.lt-n').innerText)); eq(cfg.touch.c[who2].a, '5 Elm St, Boulder, CO 80301', w + 'kept tidy, and one letter more');
    // the letterhead
    await p.click('#ltBg [data-lt="me"]'); await p.fill('#mc-name', 'Jane Agent'); await p.fill('#mc-phone', '303-555-0100'); await p.fill('#mc-addr', '100 Market St, Denver, CO 80202'); await p.click('#mcForm .td-save'); await p.waitForFunction(() => /Jane Agent/.test(document.querySelector('#ltPaper .lt-head').innerText));
    eq(await txt('#ltPaper .lt-head'), 'Jane Agent\n100 Market St, Denver, CO 80202 · (303) 555-0100'); ok(/Sincerely,\s+Jane Agent\s+\(303\) 555-0100$/.test(await txt('#ltPaper .lt-body')), w + 'signed'); eq(await p.evaluate(() => !!document.getElementById('mcBg')), false, w + 'and back at the letter');
    // every letter fits its page; one that doesn't is said and isn't printed
    for (const k of await p.$$eval('#ltBg [data-lt="kind"]', l => l.map(e => e.dataset.k))) { await p.click(`#ltBg [data-k="${k}"]`); eq(await p.evaluate(() => LT.over), false, w + k + ' fits a page'); }
    await p.click('#ltBg [data-k="thanks"]'); await p.fill('#ltMsg', 'line\n'.repeat(40)); ok(/more than one page/.test(await txt('#ltErr')), w + 'too long: said'); await lt('print'); eq(await p.evaluate(() => window.__printed), undefined, w + 'and not printed');
    await p.fill('#ltMsg', 'Dear {first},\n\nThank you &amp; yours, <b>{name}</b>.'); ok(!await p.evaluate(() => LT.over)); const mark = (await txt('#ltPaper .lt-to')).split('\n')[0]; ok((await txt('#ltPaper .lt-body')).includes(`Thank you &amp; yours, b ${mark} /b .`), w + 'typed marks are words, not HTML');
    // where it all stands on paper: what the window of a #10 envelope shows, wherever the page has slid to, is the address and nothing else
    await lt('print'); eq(await p.evaluate(() => window.__printed), 9); ok((await p.evaluate(() => window.__pages)).every(x => x === 3), w + 'name, street, town'); eq(cfg.lists.w, { thanks: 'Dear {first},\n\nThank you &amp; yours, b {name} /b .' }, w + 'the new words are kept');
    await p.emulateMedia({ media: 'print' }); const box = await p.evaluate(() => { const s = document.querySelector('#ltSheet'), pg = s.querySelector('.lt-page').getBoundingClientRect(), q = (e, f) => { const g = document.createRange(); g.selectNodeContents(s.querySelector(e)); const z = g.getBoundingClientRect(); return [z.left - pg.left, z.top - pg.top, z.right - pg.left, z.bottom - pg.top].map(v => v / 96); }; return { page: [pg.width / 96, pg.height / 96], head: q('.lt-head'), date: q('.lt-date'), to: q('.lt-to'), body: q('.lt-body'), pages: s.children.length, other: [...document.body.children].filter(e => e !== s && getComputedStyle(e).display !== 'none' && e.offsetHeight).length }; }); await p.emulateMedia({ media: null });
    eq([box.page.map(v => Math.round(v * 100) / 100), box.pages, box.other], [[8.5, 10.99], 9, 0], w + 'a letter page each, nothing else of the app');
    // a #10 envelope is 9.5 by 4.125 in, its window 4.5 by 1.125, 0.875 from the left and 0.5 from the bottom; the folded page is 8.5 by 3.67, so it can slide 1 in across and 0.45 up and down
    const [l, t, rr, bt] = box.to, win = { l: 0.875, r: 4.375, t: 2.5, b: 3.167 }; ok(l >= win.l && rr <= win.r && t >= win.t && bt <= win.b, w + 'the address is in the window however it slides: ' + JSON.stringify(box.to));
    ok(box.head[3] < box.date[1] && box.date[3] < 2.042 && box.body[1] > 3.667 && box.body[3] < 10.5, w + 'nothing else is: ' + JSON.stringify(box));
    await p.evaluate(() => window.dispatchEvent(new Event('afterprint'))); eq(await p.evaluate(() => [document.documentElement.classList.contains('lt-on'), document.querySelector('#ltSheet').children.length]), [false, 0], w + 'put away after');
    // in the mail
    sent.length = 0; await lt('mailed'); await p.waitForFunction(() => /9 letters marked as mailed today/.test((document.querySelector('#fuToastMsg') || {}).innerText || '')); eq(sent.map(x => [x[0], x[1].action, x[1].list.length]), [['touch', 'mailed', 9]]); ok(!/[A-Za-z]{3}, |SAMPLE|DEMO/.test(JSON.stringify(sent)), w + 'coded ids only'); eq(now().touch.clients.filter(c => c.last_how === 'letter' && c.last_touch === '2027-01-01').length >= 8, true, w + 'in touch today, by letter');
    await p.click('#fuToast button'); await p.waitForFunction(() => /Undone/.test((document.querySelector('#fuToastMsg') || {}).innerText || '')); eq(now().touch.clients.filter(c => c.last_how === 'letter').length, 0, w + 'Undo');

    // birthdays and years with you: each its own letter, its own people
    await p.evaluate(() => tcPick('soon')); const occ = now().touch.upcoming.filter(o => o.status === 'open' && o.in <= 30); await p.click('#tcLetBtn'); eq(await p.$$eval('#ltBg [data-lt="kind"]', l => l.map(e => e.dataset.k).sort()), [...new Set(occ.map(o => o.kind))].sort(), w + 'the letters this list needs');
    if (occ.some(o => o.kind === 'anniv')) { await p.click('#ltBg [data-k="anniv"]'); ok(/It has been (a year|\d+ years) since/.test(await txt('#ltPaper .lt-body')), w + 'how long, for that one'); } await p.keyboard.press('Escape'); eq(await p.evaluate(() => [!!document.getElementById('ltBg'), LT]), [false, null], w + 'Escape closes it');

    // Retention: a letter to who left and may not be called; not before April 1 to who changed plans at AEP
    await p.evaluate(() => gotoView('retention')); const write = now().lapses.lapses.filter(x => x.rule === 'write' && x.status === 'open'), names = new Set(write.map(x => x.client)); eq(await txt('#lpLetBtn'), `Letters (${names.size})`, w + 'how many to write to');
    for (const c of names) addr(T.clientId(c), '9 Pine St, Denver, CO 80202'); await p.evaluate(() => lpReload()); await p.click('#lpLetBtn'); ok((await txt('#ltPaper .lt-body')).includes(`your ${write[0].carrier} plan with me has ended`), w + 'the plan that ended');
    sent.length = 0; await lt('mailed'); await p.waitForFunction(() => /mailed today/.test((document.querySelector('#fuToastMsg') || {}).innerText || '')); eq(now().lapses.lapses.filter(x => names.has(x.client) && x.rule === 'write' && x.status === 'open').length, 0, w + 'written to'); eq(await p.evaluate(() => $('#lpLetBtn').hidden), true, w + 'no one left to write to'); ok(sent.some(x => x[0] === 'lapses' && x[1].action === 'letters' && x[1].ids.length === write.length));
    const wait = await p.evaluate(() => { const q = lsData().people.find(x => !x.on); DATA.lapses.lapses.unshift({ id: 'cccccccccccc', client: q.client, still: [], rule: 'wait', status: 'wait' }); ltOpen({ to: [{ cid: q.id }] }); return [$('#ltBg').innerText, !!document.querySelector('#ltBg [data-lt="print"]')]; }); ok(/Not before April 1/.test(wait[0]) && !wait[1], w + 'left at AEP: no letter yet'); await p.evaluate(() => ltClose());

    // a call list, and one client
    const lid = cfg.lists.l[0].id, P0 = L.work(cfg.lists.l[0], now().lists.people, '2027-01-01').rows.filter(x => x.status !== 'done').slice(0, 2); for (const x of P0) addr(x.p.id, '7 Oak St, Denver, CO 80202');
    await p.evaluate(() => lsReload()); await p.evaluate(i => { gotoView('lists'); lsShowList(i); }, lid); await p.click('#lsBox [data-lt="list"]'); const k = now().lists.people.filter(x => x.a && L.work(cfg.lists.l[0], [x], '2027-01-01').rows.some(y => y.status !== 'done')).length; ok((await txt('.lt-n')).startsWith(`${k} of `)); await lt('mailed'); await p.waitForFunction(() => !document.getElementById('ltBg'));
    eq(P0.map(x => cfg.lists.l[0].t[x.p.id].slice(-1)[0].o), ['lt', 'lt'], w + 'on the list: letter sent, call in ten days'); await p.click('#fuToast button'); await p.waitForFunction(() => /Undone/.test((document.querySelector('#fuToastMsg') || {}).innerText || '')); ok(!JSON.stringify(cfg.lists.l[0].t || {}).includes('"lt"'), w + 'Undo there too');
    await p.evaluate(c => openClient(c), first.client); await p.click('#cliReach [data-pp="open"]'); await p.click('#ppBg [data-pp="letter"]'); eq(await txt('#ltTitle'), `Letter to ${first.name}`); ok(/Print the letter/.test(await txt('#ltBg [data-lt="print"]')));
    const fit = await p.evaluate(() => { const c = document.querySelector('.lt-card'); return [c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - innerWidth]; }); ok(fit.every(v => v <= 0), w + 'nothing sticks out sideways'); await ctx.close();
  }
  eq(errs, []); await b.close(); console.log(`letters: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
