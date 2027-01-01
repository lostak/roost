'use strict';
// Search finds what the agent wrote, and a client's page lists it. Until Jan 1 2027 "who had the cataract surgery?" found
// nothing: Search knew names, policies and pages, not one note, and a client's notes stood on eight pages. Here every note of
// the demo book has to be found by its own words, under the right name; each word's finds are worked out again by hand; then
// the pages: what opens, what a client's page lists, and a note that is code stays words.
// The same file in Roost and HiStak. Run: node test/ownwords.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const S = require('../samplebook.js'), T = require('../todos.js'), { buildSummary } = require('../aggregate.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean), sp = s => String(s).replace(/\s+/g, ' ').trim();

// ---- a done to-do stays findable after the twenty the page shows ----
{
  const day = k => new Date(Date.UTC(2027, 0, 1) - k * 864e5).toISOString().slice(0, 10), i = Array.from({ length: 30 }, (_, k) => ({ id: (k + 1).toString(16).padStart(12, '0'), t: `Thing ${k}`, d: day(k), x: day(k) })), b = T.buildTodos({ i }, [], { today: '2027-01-01' });
  eq([b.done.length, b.past.length], [20, 10], 'twenty to look back at, and the rest in short'); eq([...b.done, ...b.past].map(x => x.title).sort(), i.map(x => x.t).sort(), 'every one of them once'); ok(!('past' in T.buildTodos({ i: i.slice(0, 20) }, [], { today: '2027-01-01' })), 'nothing more is sent when there is no more');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`ownwords: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), browser = await chromium.launch(), list = now.clients.list;
  const open = async (width, data) => {
    const ctx = await browser.newContext({ viewport: { width, height: 840 }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data || now) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    return p;
  };
  const p = await open(1280), all = await p.evaluate(() => ywAll().map(e => ({ t: e.t, x: e.x, d: e.d, c: e.c, n: e.n, go: e.go || null, p: !!e.p, top: !!e.top })));

  // ---- every note of the demo book is in it, under its own client ----
  const has = (x, c, what) => ok(all.some(e => sp(e.x).includes(sp(x)) && (c === undefined || e.c === (c || null))), `${what}: "${x}" (${c || 'nobody'})`);
  let notes = 0; const note = (x, c, what) => { if (x) { has(x, c, what); notes++; } };
  for (const [c, x] of Object.entries(now.todos.notes)) note(x, c, 'the pinned note');
  for (const t of now.todos.items.concat(now.todos.done)) note(t.title, t.client, 'a to-do');
  for (const c of now.touch.clients) { for (const h of c.history) note(h.n, c.client, 'keep in touch'); if (c.alt) note(c.alt.who, c.client, 'whose second number'); }
  for (const c of now.reviews.clients) for (const h of c.history) note(h.note, c.client, 'a review'); for (const l of now.lapses.lapses) for (const h of l.history) note(h.note, l.client, 'a save call');
  for (const c of now.newclients.people) for (const h of c.history || []) note(h.n, c.client, 'a new client'); for (const a of now.apps.items) note(a.note, a.client, 'an application');
  for (const q of now.prospects.people) { note(q.note, q.client, 'a prospect'); ok(all.some(e => e.n === q.name && e.go && e.go[1] === q.id), `${q.name} is there by name`); } for (const q of now.t65.people) note(q.note, q.client, 'turning 65');
  for (const i of now.disputes.items) { note(i.note, i.client, 'a dispute'); note(i.ref, i.client, 'its case number'); for (const e of i.log || []) note(e.note, i.client, 'what the carrier said'); } for (const s of now.soa.items) note(s.where, s.client, 'where a scope is kept');
  { const by = new Map(now.lists.people.map(q => [q.id, q])); for (const l of now.lists.lists) { has(l.n, null, 'a call list'); for (const [id, log] of Object.entries(l.t || {})) for (const e of log) if (e.n && by.has(id)) note(e.n, by.get(id).client, 'a call from a list'); } for (const q of now.lists.people) for (const g of q.g) note(g, q.client, 'a label'); }
  ok(notes >= 50, `${notes} notes looked for`); ok(all.every(e => !/undefined|null|\{c\}|[A-Z]{3,}, [A-Z]{3,}/.test(`${e.t} ${e.x} ${e.n}`)), 'every line reads as words'); eq(all.filter(e => e.c && !list.some(c => c.client === e.c)), [], 'every client has a page');
  eq(new Set(all.map(e => JSON.stringify(e))).size, all.length, 'nothing twice');

  // ---- each word ever written: the entries that have it, no others ----
  const SMALL = await p.evaluate(() => YW_SMALL.source), small = new RegExp(SMALL), words = [...new Set(all.flatMap(e => plain(e.x)))].filter(w => w.length > 2 && !small.test(w)), key = e => [e.t, e.x, e.d, e.n].join('|');
  const got = await p.evaluate(ws => ws.map(w => ywSearch(ywAll(), w).map(h => [h.e.t, h.e.x, h.e.d, h.e.n].join('|'))), words);
  words.forEach((w, i) => { const own = all.filter(e => plain(e.x).some(t => t.startsWith(w)) || (e.p && !e.c && plain(e.n).some(t => t.startsWith(w)))).map(key); eq([...got[i]].sort(), own.sort(), `"${w}" finds exactly where it was written`); });
  ok(words.length > 150, `${words.length} words`);
  const find = (q, some) => p.evaluate(([q, some]) => ywSearch(ywAll(), q, some).map(h => h.e.n), [q, some]);
  // every word has to be there; the small words of a question don't count; a typo is forgiven in a long word, never in a short one or a number
  eq(await find('who has the heart doctor?'), ['Kate Demo']); eq(await find('heart brochure'), [], 'two words of two notes'); eq(await find('brochrue'), await find('brochure'), 'a typo'); eq(await find('nah'), [], 'not "Ann" or "had"'); eq(await find('who is the'), [], 'nothing but small words'); eq(await find(''), []);
  ok((await find('heart parachute', true)).includes('Kate Demo') && !(await find('heart parachute')).length, 'half of the words: only as the closest');
  eq(await find('change parachute', true), [], '"change" alone is no clue');
  const pq = now.prospects.people.find(q => !q.client && !q.note && !q.step), cli = list.find(c => !all.some(e => e.c === c.client && plain(e.x).includes(plain(T.plainName(c.client))[0])));
  eq((await find(pq.name)).every(x => x === pq.name) && (await find(pq.name)).length > 0, true, 'a prospect with nothing written is found by name'); if (cli) ok(!(await find(T.plainName(cli.client))).includes(T.plainName(cli.client)), 'a client is found as a client, not as every line about them');

  // ---- in Search ----
  const type = async (q, t) => { await q.evaluate(() => openCmdk()); await q.fill('#cmdkInput', t); return q.evaluate(() => [...document.querySelectorAll('#cmdkList > *')].map(e => e.classList.contains('cmdk-sec') ? `# ${e.textContent}` : (e.querySelector('.cl-name') || e).textContent)); };
  const shut = q => q.evaluate(() => closeCmdk()).then(() => q.waitForTimeout(250));
  for (const width of [1280, 390, 360]) {
    const q = width === 1280 ? p : await open(width), at = `${width}px: `;
    eq(await type(q, 'heart doctor'), ['# What you wrote', 'Kate Demo'], at + 'a note, and nothing else');
    eq(await q.evaluate(() => { const r = document.querySelector('.cmdk-yw'); return [[...r.querySelectorAll('mark')].map(m => m.textContent), r.querySelector('.yw-t').textContent.replace(/\u00a0/g, ' '), r.scrollWidth <= r.clientWidth, [...r.querySelectorAll('.yw-x,.yw-t,.cl-name')].every(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1)]; }), [['heart', 'doctor'], `Before it starts: needs help · ${await q.evaluate(d => fmtDate(d), all.find(e => /heart/.test(e.x)).d)}`.replace(/\u00a0/g, ' '), true, true], at + 'the words marked, what it was and when, nothing cut');
    await q.keyboard.press('Enter'); await q.waitForFunction(() => document.querySelector('#cliYw .yw-hit')); await q.waitForTimeout(250);
    eq(await q.evaluate(() => { const r = document.querySelector('.yw-hit').getBoundingClientRect(); return [document.querySelector('.view.active').id, document.getElementById('cliDetailName').textContent, r.top > 60 && r.bottom < innerHeight, /heart doctor/.test(document.querySelector('.yw-hit').textContent), document.querySelector('#nav a.active').dataset.view]; }), ['view-client', await q.evaluate(() => titleize('DEMO, KATE')), true, true, 'clients'], at + 'Enter opens their page at that line');
    // a prospect, a to-do, a dispute and a list open themselves
    for (const [say, wait] of [[pq.name, () => document.getElementById('view-prospects').classList.contains('active')], ['dental brochure', () => document.getElementById('tdBg')], ['UHC 9054', () => document.getElementById('view-disputes').classList.contains('active')], ['dental calls winter', () => document.getElementById('view-lists').classList.contains('active')]]) {
      await type(q, say); await q.evaluate(() => document.querySelector('.cmdk-yw').click()); await q.waitForFunction(wait); n++; await q.evaluate(() => { const b = document.getElementById('tdBg'); if (b) tdClose(); }); await q.waitForTimeout(200); }
    const miss = await type(q, 'parachute zeppelin'); eq(miss.filter(x => /wrote/.test(x)), [], at + 'nothing written: no section'); await shut(q);
    if (width !== 1280) { eq(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, at + 'nothing wider than the screen'); }
  }
  // Ask reads them as well: when I last talked to somebody, and what was said
  { await type(p, 'when did i last talk to kate demo'); const a = await p.evaluate(() => document.querySelector('#cmdkList .ask, #cmdkList .cmdk-item').textContent.replace(/\u00a0/g, ' ')), l = all.filter(e => e.c === 'DEMO, KATE'), t = now.touch.clients.find(c => c.client === 'DEMO, KATE'); ok(/The last time you were in touch with Kate Demo/.test(a) && /heart doctor/.test(a), a); const d = [t.last_touch, ...l.filter(e => /heart doctor/.test(e.x)).map(e => e.d)].sort().pop(); ok(a.includes(new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })), `${d}: ${a}`);
    await type(p, 'what did carol tester say'); ok(/Her daughter said to call after lunch/.test(await p.evaluate(() => document.querySelector('#cmdkList').textContent)), 'what somebody said'); }
  eq((await type(p, 'taxes'))[0], '# Go to', 'a page by its name still comes first'); eq((await type(p, T.plainName(list[0].client)))[0], '# Clients', 'and a client by theirs'); await shut(p);

  // ---- a client's page lists theirs by day ----
  const busy = Object.entries(all.filter(e => e.c && !e.top).reduce((m, e) => (m[e.c] = (m[e.c] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]);
  const many = JSON.parse(JSON.stringify(now)), who = busy[0][0], tc = many.touch.clients.find(c => c.client === who), bad = '<img src=x onerror="window.__hit=1"> & "quoted"';
  tc.history = Array.from({ length: 12 }, (_, i) => ({ i, d: `2025-0${1 + (i % 9)}-1${i % 9}`, k: 'checkin', v: 'call', y: null, n: i === 11 ? bad : i % 2 ? `Talk number ${i}` : null, label: 'Check-in: call' })); const want = all.filter(e => e.c === who && !e.top && !/^(Check-in|Birthday|Years with you)/.test(e.t)).length + 12;
  for (const width of [1280, 390, 360]) {
    const q = await open(width, many), at = `${width}px: `, R = () => q.evaluate(() => [...document.querySelectorAll('#cliYw > .yw')].map(r => ({ d: r.querySelector('.yw-d').textContent, w: r.querySelector('.yw-w').textContent, cut: [...r.querySelectorAll('*')].some(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline'), h: r.offsetHeight })));
    await q.evaluate(c => openClient(c), who); eq((await R()).length, width < 600 ? 4 : 6, at + 'the newest few'); eq(await q.textContent('#cliYwAll'), `Show all ${want}`); await q.click('#cliYwAll'); const rows = await R(); eq(rows.length, want, at + 'all of them');
    const days = await q.evaluate(() => ywOf(_ywName).map(e => e.d)); eq(days, [...days].sort().reverse(), at + 'the newest first'); ok(rows.every(r => !r.cut && r.h >= 50 && /\d{4}/.test(r.d)), at + 'each with its day, none cut'); ok(rows.some(r => r.w.includes(bad)) && !await q.evaluate(() => window.__hit || document.querySelector('#cliYw img')), at + 'code in a note is words'); eq(await q.evaluate(() => document.activeElement.className), 'yw', 'the keyboard goes on where the list grew');
    ok(await q.evaluate(c => ![...document.querySelectorAll('#cliYwCard,#cliYwCard *')].some(e => [...e.attributes].some(a => a.value.toUpperCase().includes(c.split(',')[0]))), who), at + 'no name in an attribute'); ok(await q.evaluate(() => [...document.querySelectorAll('#cliYwCard button')].filter(b => b.offsetHeight).every(b => b.offsetHeight >= (innerWidth < 600 ? 32 : 30))), at + 'buttons to hit');
    eq(await type(q, 'quoted onerror').then(r => r[0]), '# What you wrote'); ok(!await q.evaluate(() => window.__hit || document.querySelector('#cmdkList img')), at + 'and in Search'); await shut(q);
    const txt = await q.evaluate(() => ywText(_ywName)); eq(txt.split('\n').filter(l => /^[A-Z][a-z]{2} \d/.test(l)).length, want, at + 'Copy has every line'); ok(txt.startsWith(T.plainName(who)) && txt.includes(bad) && !/\u00a0/.test(txt), 'under their name, in their words');
    // what was just logged is on the page they are on
    await q.evaluate(c => { const l = JSON.parse(JSON.stringify(DATA.lists)), id = l.people.find(x => x.client === c).id; l.lists[0].t[id] = [{ d: '2027-01-01', o: 'ok', n: 'Sister is moving in' }]; agTake({ lists: l }); }, who); await q.waitForFunction(() => /Sister is moving in/.test(document.getElementById('cliYw').textContent)); n++;
    if (width === 1280) { const none = await q.evaluate(() => DATA.clients.list.find(c => !ywOf(c.client).length).client); await q.evaluate(c => openClient(c), none); eq(await q.evaluate(() => document.getElementById('cliYwCard').offsetHeight), 0, 'nothing logged: no empty card'); }
    eq(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, at + 'nothing wider than the screen'); await q.close();
  }

  // ---- fast with a large book ----
  const ms = await p.evaluate(() => { const D = { touch: { clients: [] }, todos: {}, lists: {} }; for (let i = 0; i < 3000; i++) D.touch.clients.push({ client: `PERSON${i}, ANN`, history: Array.from({ length: 6 }, (_, k) => ({ d: `2026-0${1 + k}-11`, label: 'Check-in: call', n: `Talked about the knee operation and plan number ${i * k}` })) }); const a = performance.now(), l = ywBuild(D), b = performance.now(); ywSearch(l, 'knee operation'); ywSearch(l, 'opertion'); return [l.length, b - a, performance.now() - b]; });
  eq(ms[0], 18000); ok(ms[1] < 1500 && ms[2] < 2500, `18,000 notes: gathered in ${ms[1].toFixed(0)} ms, searched twice in ${ms[2].toFixed(0)} ms`);
  await browser.close(); console.log(`ownwords: ${n} checks passed (18,000 notes: ${ms[1].toFixed(0)} ms to gather, ${ms[2].toFixed(0)} ms for two searches)`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
