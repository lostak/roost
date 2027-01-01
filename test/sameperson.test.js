'use strict';
// One client under two spellings (sameperson.js and its page block, the same in Roost and HiStak). The names that are asked about
// and the ones that never are; a book whose clients were written two ways, put together again, is the very same book in every
// figure; notes move with the person; and the pages, on a phone and a computer. Synthetic names. Run: node test/sameperson.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const P = require('../sameperson.js'), T = require('../touch.js'), L = require('../lists.js'), Todos = require('../todos.js'), { buildSummary, prepareRecords } = require('../aggregate.js'), S = require('../samplebook.js'), id = T.clientId;
const HISTAK = fs.existsSync(path.join(__dirname, '..', 'app.js')), at = c => (HISTAK ? c : c.profile);

// ---- which names ----
const al = (a, b) => { const r = P.alike(P.partsOf(a), P.partsOf(b)), q = P.alike(P.partsOf(b), P.partsOf(a)); eq(r, q, a + ' / ' + b + ': the same both ways'); return r && (r.sure ? 'ask' : 'more'); };
for (const [a, b, w] of [['SAMPLE, MARY', 'SAMPLE, MARY A', 'ask'], ['SAMPLE, MARY ANN', 'SAMPLE, MARY A.', 'ask'], ['SAMPLE, MARY A', 'SAMPLE, MARY B', null], ['SAMPLE, JOHN', 'SAMPLE, JOHN JR', null], ['SAMPLE JR, JOHN', 'SAMPLE, JOHN JR', 'ask'], ['SAMPLE, JOHN SR', 'SAMPLE, JOHN III', null],
  ['SAMPLE, MARY', 'MARY SAMPLE', 'ask'], ['MARY, SAMPLE', 'SAMPLE, MARY', 'ask'], ["O'SAMPLE, MARY", 'OSAMPLE, MARY', 'ask'], ['DE LA SAMPLE, ANA', 'DELASAMPLE, ANA', 'ask'], ['SAMPEL, MARY', 'SAMPLE, MARY', 'ask'], ['SAMPLES, MARY', 'SAMPLE, MARY', 'ask'], ['LEE, MARY', 'LEA, MARY', null],
  ['SAMPLE, ROBERT', 'SAMPLE, BOB', 'ask'], ['SAMPLE, FRANCIS', 'SAMPLE, FRANCES', 'more'], ['SAMPLE, M', 'SAMPLE, MARY', 'more'], ['SAMPLE-TESTER, MARY', 'TESTER, MARY', 'more'], ['SAMPLE, MARY', 'TESTER, MARY', null], ['SAMPLE, MARY', 'SAMPLE, CAROL', null], ['SAMPLE, MAR\u00cdA', 'SAMPLE, MARIA', 'ask'], ['', 'SAMPLE, MARY', null]]) eq(al(a, b), w, a + ' / ' + b);

// ---- who is asked about ----
const pol = (client, policy, family, o) => ({ client, policy, family, carrier: 'Aetna', status: 'Yes', firstAdvance: '2026-01-01', lastResidual: '2026-11-01', lastDate: '2026-11-01', net: 10, ...o }), MA = 'Medicare Advantage', DV = 'Dental / Vision';
const ask = (l, cfg, k, r) => P.suggest(l, cfg || {}, k || {}, r).map(x => [x.from, x.to, x.why.join(', ')]);
eq(ask([pol('SAMPLE, MARY', 'A1', MA), pol('SAMPLE, MARY A', 'B1', DV, { lastDate: '2026-12-01' })]), [['SAMPLE, MARY', 'SAMPLE, MARY A', 'only the middle name differs']], 'the newest spelling stays');
eq(ask([pol('SAMPLE, MARY', 'A1', MA), pol('SAMPLE, MARY A', 'B1', MA)]), [], 'two Medicare Advantage plans in force at once are two people'); eq(ask([pol('SAMPLE, MARY', 'A1', MA, { status: 'No' }), pol('SAMPLE, MARY A', 'B1', MA)]).length, 1, 'one that ended and the next can be one person');
eq(ask([pol('SAMPLE, FRANCIS', 'A1', DV), pol('SAMPLE, FRANCES', 'B1', DV)]), [], 'a couple, as far as anybody knows'); const k = { c: { [id('SAMPLE, FRANCIS')]: { b: '05-06' }, [id('SAMPLE, FRANCES')]: { b: '05-06' } } };
eq(ask([pol('SAMPLE, FRANCIS', 'A1', DV), pol('SAMPLE, FRANCES', 'B1', DV)], {}, k)[0][2], 'one letter of the first name differs, the same birthday'); k.c[id('SAMPLE, FRANCES')].b = '05-07'; eq(ask([pol('SAMPLE, MARY', 'A1', DV), pol('SAMPLE, MARY A', 'B1', DV)], {}, { c: { [id('SAMPLE, MARY')]: { b: '01-01' }, [id('SAMPLE, MARY A')]: { b: '01-02' } } }), [], 'two birthdays are two people');
const rec = (client, policy, section, date) => ({ date, items: [{ client, policy, section, carrier: 'Aetna', payable: 1 }] }), R2 = [rec('SAMPLE, MARY', 'A1', 'advances', '2026-01-01'), rec('TESTER, MARY', 'A1', 'commission', '2026-06-01')];
eq(ask([pol('SAMPLE, MARY', 'A1', MA)], {}, {}, R2), [['SAMPLE, MARY', 'TESTER, MARY', 'a different last name, the same policy number']].map(x => (P.suggest([pol('SAMPLE, MARY', 'A1', MA)], {}, {}, R2)[0].from === 'SAMPLE, MARY' ? x : [x[1], x[0], x[2]])), 'paid under a name from after a wedding: no policy of its own, found by the number');
const no = { same_people: [{ a: id('SAMPLE, MARY'), b: id('SAMPLE, MARY A'), no: true }] }; eq(ask([pol('SAMPLE, MARY', 'A1', DV), pol('SAMPLE, MARY A', 'B1', DV)], no), [], 'answered is answered');
// the sample and the demo book have no such pair
{ const s = buildSummary(S.movedTo('2027-01-01'), S.sampleConfig(), {}); eq([s.same, s.clients.list.filter(c => c.id !== id(c.client)).length], [{ ask: [], joined: [] }, 0]); }

// ---- a whole book written two ways ----
const recs = S.movedTo('2027-01-01').filter(r => !r.pending), cfg0 = () => S.sampleConfig(), whole = buildSummary(recs, cfg0(), { today: '2027-01-05' }), names = whole.clients.list.filter(c => c.policies > 1).slice(0, 24).map(c => c.client);
const odd = new Map(names.map((c, i) => [c, i % 3 === 0 ? c + ' X' : i % 3 === 1 ? c.toLowerCase().replace(', ', ',  ') : c.replace(', ', ' JR, ')]));   // a middle letter, small letters and a space too many, another suffix
const first = new Map(names.map(c => [c, whole.clients.list.find(x => x.client === c).detail[0].policy]));
const newest = new Map(); for (const r of recs) for (const it of r.items) if (!(newest.get(it.client) > r.date)) newest.set(it.client, r.date);   // capitals and spaces: the newest statement's way is kept
const torn = recs.map(r => ({ ...r, items: r.items.map(it => (first.has(it.client) && first.get(it.client) === it.policy && (/[A-Z]/.test(odd.get(it.client)) || r.date < newest.get(it.client)) ? { ...it, client: odd.get(it.client) } : it)) }));
const cfg = cfg0(), apartBook = buildSummary(torn, cfg0(), { today: '2027-01-05' }); eq(apartBook.clients.count, whole.clients.count + names.filter((c, i) => i % 3 !== 1).length, 'torn: a page for each spelling, but capitals and spaces are never two people');
const asked = apartBook.same.ask.map(x => [x.from, x.to].sort().join()); for (const [c, o] of odd) if (/ X$/.test(o)) { const two = apartBook.clients.list.filter(x => x.client === c || x.client === o), both = f => two.every(x => x.detail.some(d => d.family === f && d.status === 'Yes' && d.last_residual)); eq(asked.includes([c, o].sort().join()), ![MA, 'Part D (PDP)', 'Med Supp'].some(both), o + ': asked about, unless both have a Medicare plan of one kind'); }
for (const [c, o] of odd) if (id(o) !== id(c)) P.change(torn, cfg, { a: id(o), b: id(c), do: 'same' });
const again = buildSummary(torn, cfg, { today: '2027-01-05' }), strip = s => { const o = JSON.parse(JSON.stringify(s)); delete o.same; delete o.generated_at; delete o.generated; for (const c of o.clients.list) delete c.aka; return o; };
{ const A = strip(whole), B = strip(again); for (const key of Object.keys(A)) { if (JSON.stringify(A[key]) !== JSON.stringify(B[key])) { try { assert.deepStrictEqual(B[key], A[key]); } catch (e) { e.message = key + ': ' + e.message.slice(0, 900); throw e; } } n++; } }
eq(again.clients.list.filter(c => c.aka).length, names.filter((c, i) => i % 3 !== 1).length, 'each says its other spelling'); eq(again.same.joined.length, again.clients.list.filter(c => c.aka).length);
eq(prepareRecords(torn, cfg).flatMap(r => r.items.map(i => i.client)).filter(c => [...odd.values()].includes(c)), [], 'the client folders and the workbook too'); ok(torn.some(r => r.items.some(i => [...odd.values()].includes(i.client))), 'the statements themselves are as they were');

// ---- answers ----
const a = id('SAMPLE, MARY'), b = id('SAMPLE, MARY A'), c = id('SAMPLE, M'), X = ['SAMPLE, MARY', 'SAMPLE, MARY A', 'SAMPLE, M'].map((x, i) => rec(x, 'P' + i, 'advances', '2026-0' + (i + 1) + '-01')), bad = (o, re) => { assert.throws(() => P.change(X, {}, o), e => e.plain && re.test(e.message)); n++; };
bad({}, /Pick/); bad({ a, b: a, do: 'same' }, /Pick/); bad({ a, b: 'x', do: 'same' }, /Pick/); bad({ a, b, do: 'eat' }, /Pick/); bad({ a, b: id('NOBODY, NED'), do: 'same' }, /isn’t on a statement/); bad({ a: '__proto__', b, do: 'same' }, /Pick/);
{ const g = {}; P.change(X, g, { a, b, do: 'no' }); eq(g.same_people, [{ a, b, no: true }]); P.change(X, g, { a: b, b: a, do: 'ask' }); eq(g, {}, 'two people, taken back'); P.change(X, g, { a, b, do: 'same' }); P.change(X, g, { a: b, b: c, do: 'same' }); eq([...P.targets(g)], [[a, c], [b, c]], 'a chain ends at one name');
  eq(P.apply(X, g).records.flatMap(r => r.items.map(i => i.client)), ['SAMPLE, M', 'SAMPLE, M', 'SAMPLE, M']); assert.throws(() => P.change(X, g, { a: c, b: a, do: 'same' }), /already/); P.change(X, g, { a: b, do: 'apart' }); eq(P.apply(X, g).records.flatMap(r => r.items.map(i => i.client)), ['SAMPLE, MARY A', 'SAMPLE, MARY A', 'SAMPLE, M'], 'separate again'); P.change(X, g, { a, do: 'apart' }); eq(g, {}); }
eq([...P.targets({ same_people: [{ a, b }, { a: b, b: a }] })].length, 2, 'two devices, two ways round: it ends'); ok(P.apply(X, { same_people: [{ a, b }, { a: b, b: a }] }).records.length === 3); for (const junk of [null, 5, [null, 1, { a: 'x', b }], 'x']) eq(P.targets({ same_people: junk }).size, 0);
eq(P.apply(X, {}).records, X, 'nothing said: the very same'); ok(P.apply(X, {}).records === X);

// ---- notes go with the person ----
{ const g = { touch: null }; let st = T.applyAction(null, { action: 'details', id: a, p: '3035550142', b: '05-06' }, '2027-01-02').state; st = T.applyAction(st, { action: 'details', id: b, p: '3035550143' }, '2027-01-02').state; const ls = L.applyAction(L.applyAction(null, { action: 'labels', c: a, g: ['VIP', 'Golf'] }, '2027-01-02').state, { action: 'labels', c: b, g: ['VIP'] }, '2027-01-02').state;
  const td = Todos.applyAction(null, { action: 'add', text: 'Call {c}', cid: a, date: '2027-01-09' }, '2027-01-02').state; g.profile = { touch: st, lists: ls, todos: td }; delete g.touch; P.change(X, g, { a, b, do: 'same' });
  eq(T.sanitizeState(g.profile.touch).c[b].p, '3035550143', 'the number on the one that stays'); eq(T.sanitizeState(g.profile.touch).c[b].b, '05-06', 'the birthday only the other had'); eq(Object.keys(g.profile.touch.c), [b]); eq(L.sanitizeState(g.profile.lists).g, { [b]: ['Golf', 'VIP'].filter(x => x) }, 'labels of both, once'); ok(JSON.stringify(g.profile.todos).includes(b) && !JSON.stringify(g.profile).includes(a), 'to-dos too, and nothing is left behind'); }
eq(P.move({ [a]: [{ d: '2026-02-01' }], [b]: [{ d: '2026-01-01' }, { d: '2026-03-01' }], z: [a, b, 'q'] }, a, b), { [b]: [{ d: '2026-01-01' }, { d: '2026-02-01' }, { d: '2026-03-01' }], z: [b, 'q'] }, 'a log in order of its days, a name once');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`sameperson: ${n} checks passed (no browser here for the pages)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  const ONE = [MA, 'Part D (PDP)', 'Med Supp'], d = whole.clients.list.find(c => c.policies > 1 && c.detail.some(x => !ONE.includes(x.family))), dp = d.detail.find(x => !ONE.includes(x.family)).policy, e = whole.clients.list.find(c => c !== d && c.detail.some(x => x.advances > 0 && x.residual > 0)), ep = e.detail.find(x => x.advances > 0 && x.residual > 0).policy;
  const two = recs.map(r => ({ ...r, items: r.items.map(it => (it.client === d.client && it.policy === dp ? { ...it, client: d.client + ' Q' } : it.client === e.client && it.policy === ep && it.section === 'commission' ? { ...it, client: e.client + ' Z' } : it)) }));
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage();
    p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); const g = cfg0(), now = () => buildSummary(two, g, { today: '2027-01-05' });
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(now()) }));
    await p.route('**/api/same-person', x => { const o = JSON.parse(x.request().postData()); let body; try { let r; for (const y of o.all || [o]) r = P.change(two, g, y); body = { status: 'ok', ...r }; } catch (er) { body = { status: 'error', message: er.message }; } x.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); const txt = s => p.locator(s).first().innerText().then(t => t.replace(/\s+/g, ' ')), count = s => p.locator(s).count(), A0 = now().same.ask; ok(A0.length >= 1 && A0[0].number, w + 'the one with the same policy number comes first');
    await p.evaluate(() => gotoView('clients')); eq(await count('#cliSame .duo-row'), A0.length); ok((await txt('#cliSame .duo-why')).includes('same policy number'), w + await txt('#cliSame .duo-why'));
    const before = await p.evaluate(() => DATA.clients.count); await p.click('#cliSame [data-duo="same"]'); await p.waitForFunction(k => DATA.same.ask.length === k, A0.length - 1); eq(now().same.joined.length, 1);
    await p.evaluate(c => openClient(c), e.client); const spelled = now().clients.list.find(x => x.aka).client; await p.evaluate(c => openClient(c), spelled); ok(/^Also written .+ Separate/.test(await txt('#cliAka')), w + await txt('#cliAka')); eq(await p.evaluate(c => DATA.clients.list.find(x => x.client === c).residual, spelled), e.residual, w + 'all of the residual is on one page again');
    await p.click('#cliAka [data-duo="apart"]'); await p.waitForFunction(k => DATA.same.ask.length === k, A0.length); eq(now().same.joined.length, 0, w + 'and separate again');
    // put together by hand, from the client's page
    const other = now().clients.list.find(x => x.client === d.client + ' Q'); await p.evaluate(c => openClient(c), d.client); await p.click('#cliAka [data-duo="pick"]'); await p.fill('#duoFind', other.client.replace(',', '')); await p.waitForFunction(() => document.querySelectorAll('#duoRows .nc-open').length); await p.click('#duoRows .nc-open'); await p.waitForFunction(() => DATA.same.joined.length === 1);
    eq(await p.evaluate(c => DATA.clients.list.find(x => x.client === c).policies, d.client), d.policies, w + 'all of their policies'); await p.waitForFunction(() => /^Also written/.test(document.getElementById('cliAka').innerText.trim()), null, { timeout: 5000 }); eq(await p.evaluate(() => document.querySelector('.view.active').id), 'view-client', w + 'still on their page'); eq(await p.evaluate(q => clientSearch(DATA.clients.list, q, 3)[0].c.client, other.client), d.client, w + 'Search knows the other spelling');
    // two people: it does not ask again, and Undo asks again
    await p.evaluate(() => gotoView('clients')); const left = await count('#cliSame .duo-row'); if (left) { await p.click('#cliSame [data-duo="no"]'); await p.waitForFunction(k => DATA.same.ask.length === k, left - 1); eq(await count('#cliSame .duo-row'), left - 1, w + 'two people: gone'); await p.evaluate(() => document.querySelector('.fu-toast button').click()); await p.waitForFunction(k => DATA.same.ask.length === k, left); }
    ok(!(await p.evaluate(list => [...document.querySelectorAll('#cliSame *,#cliAka *')].some(x => [...x.attributes].some(q => list.some(z => q.value.toUpperCase().includes(z)))), [d.client, e.client])), w + 'no name in an attribute'); eq(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, true);
    await ctx.close();
  }
  // the server itself: refuses what it should, and keeps what it is told
  const r = await H.request('POST', '/api/same-person', { a: 'x', do: 'same' }); ok(r.status >= 400 && /Pick two clients/.test(r.body), 'refused in plain words');
  eq(errs, []); await br.close(); console.log(`sameperson: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
