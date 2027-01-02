'use strict';
// Your states (Ready to Sell): where the clients live, by the addresses kept, next to where a license is held (lists.js states),
// drawn as a map and a list; the questions about it ("am I licensed in Arizona", "who lives where I have no license"); and a move
// to a state without one. The same in Roost and HiStak. Run: node test/yourstates.test.js
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), Lists = require('../lists.js'), Ask = require('../askbook.js'), DAY = '2027-01-02';
// the rule, on people made up here
{
  const P = (name, a, more) => ({ id: name, name, client: name.toUpperCase(), on: true, a, y: 0, ...more }), L = (state, expires, status) => ({ kind: 'license', state, expires, status: status || 'ok' });
  const people = [P('Ann A', '1 Oak St, Denver, CO 80202', { y: 10 }), P('Ben B', '2 Oak St, Boulder, CO 80301-1234', { y: 90, g: [Lists.NO_CALL] }), P('Cy C', '3 Oak St, Mesa, AZ 85201'), P('Di D', '4 Oak St, Cheyenne, WY 82001'), P('Ed E', null), P('Gus G', '6 Oak St, Reno, NV 89501', { g: [Lists.PASSED] }), P('Flo F', '5 Oak St, Miami, FL 33101', { on: false })];
  const r = Lists.states(people, [L('CO', DAY), L('WY', '2027-01-01', 'expired'), L('TX', '2027-02-01', 'soon'), L('UT', null, 'nodate'), { kind: 'eo', state: '', expires: '2030-01-01' }], DAY);
  eq(r.rows.map(x => [x.st, x.n, x.ok, x.soon]), [['AZ', 1, false, false], ['WY', 1, false, false], ['CO', 2, true, false], ['TX', 0, true, true], ['UT', 0, true, false]], 'those with clients and no good license first; a license is good on its last day; no date kept counts as good');
  eq([r.on, r.addr, r.held, r.missing.map(x => x.st)], [5, 4, 3, ['AZ', 'WY']], 'who left or passed away is not counted; who wants no calls is'); eq(r.rows[2].people.map(p => p.name), ['Ben B', 'Ann A'], 'the one who pays the most first');
  eq(Lists.states([], [L('CO', '2026-01-01', 'expired'), L('CO', '2028-01-01')], DAY).rows.map(x => [x.ok, x.lic.expires]), [[true, '2028-01-01']], 'two for a state: the one that runs longest'); eq(Lists.states([], [], DAY), { rows: [], on: 0, addr: 0, held: 0, missing: [] });
}
const D = buildSummary(S.movedTo(DAY).filter(r => !r.pending), { ...S.sampleConfig(), today: DAY }, { today: DAY }), R = Lists.states(D.lists.people, D.ready.dated, DAY), N = D.ready.states, ask = (q, d) => Ask.ask(q, d || D, { today: DAY });
const inState = st => D.touch.clients.filter(c => new RegExp(`, ${st} \\d{5}$`).test(c.addr || '') && (D.lists.people.find(p => p.client === c.client) || {}).on).length;
for (const r of R.rows) eq(r.n, inState(r.st), r.st); ok(R.missing.length === 2 && R.held === 3, 'the sample book has both kinds');
// asked
for (const q of ['which states am I licensed in?', 'how many states am I licensed in', 'where can I sell?', 'licensed states', 'where am I licensed?']) { const a = ask(q); eq([a.kind, a.value, a.rows.map(x => x.l)], ['states', 3, R.rows.filter(r => r.ok).map(r => N[r.st])], q); ok(/3 clients live in a state with none/.test(a.note), q); }
for (const [q, k, v] of [['am I licensed in Arizona?', 'AZ', 0], ['can I sell in Florida?', 'FL', 0], ['can I sell in Texas', 'TX', 1], ['do I have a Colorado license?', 'CO', 1], ['do I need a license in New Mexico?', 'NM', 0], ['am I licensed to sell in Oklahoma', 'OK', 1]]) { const a = ask(q); eq([a.kind, a.key, a.value, a.head], ['states', k, v, v ? 'Yes' : 'No license saved'], q); eq(a.rows.map(x => x.v), inState(k) ? [String(inState(k))] : [], q); }
for (const q of ['which clients live in a state where I am not licensed?', 'who lives where I have no license?', 'do I have clients in a state I am not licensed in']) { const a = ask(q); eq([a.kind, a.value, a.rows.map(x => x.client)], ['states', 3, R.missing.flatMap(r => r.people.map(p => p.client))], q); ok(a.note.includes(`for ${R.addr} of ${R.on} active clients`), a.note); }
{ const E = { ...D, ready: { ...D.ready, dated: D.ready.dated.map(x => (x.state === 'TX' ? { ...x, expires: '2026-12-31', status: 'expired' } : x)) } }, a = ask('can I sell in Texas?', E); eq([a.value, a.head], [0, 'It ended Dec 31, 2026'], 'a license that ran out is none'); eq(ask('which clients live where I have no license', E).value, 3 + inState('TX')); }
eq([ask('which states am I licensed in', { ...D, ready: { ...D.ready, dated: [] } }).head, ask('who lives where I have no license', { ...D, lists: { ...D.lists, people: [] } }).head], ['No license saved', 'No addresses yet']);
// beside it: what had an answer keeps it, and clients counted by where they live
eq([ask('can I sell in another state?').kind === 'states', ask('when does my license expire').value, ask('how many annuities did I sell in 2026').kind === 'states'], [false, '2027-01-31', false]);
{ const a = ask('clients by state'); eq([a.head, a.value], ['Colorado', D.touch.clients.filter(c => / CO \d{5}$/.test(c.addr || '')).length]); eq(ask('how many clients do I have in each state').value, a.value); eq(ask('what state does Noah Mock live in?').kind, 'address'); }
{ const a = ask('which clients moved to another state?'); eq([a.kind, a.value, a.head], ['moved', null, 'Not kept here'], 'only the newest address is kept'); }
for (const [q, w] of [['med supp policies', 'how many active med supp policies do i have'], ['humana policies', 'how many active humana policies do i have'], ['best aep', 'what was my best aep']]) { const a = ask(q), b = ask(w); ok(a && a.value != null, q); eq([a.head, a.line, a.value], [b.head, b.line, b.value], q); }
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`yourstates: ${n} checks passed (no browser)`); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = []; let body = JSON.stringify(D);
  for (const w of [1280, 390]) {
    const ctx = await br.newContext({ viewport: { width: w, height: 850 }, isMobile: w < 600, hasTouch: w < 600, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    await p.evaluate(() => { history.replaceState(null, '', location.pathname + '?demo=0'); gotoView('ready'); }); await p.waitForSelector('#lmxCard:not([hidden])');
    const see = () => p.evaluate(() => ({ tiles: document.querySelectorAll('#lmxMap g').length, on: Object.fromEntries([...document.querySelectorAll('#lmxMap g.has')].map(g => [g.dataset.lmx, [g.classList[0], (g.querySelector('.n') || {}).textContent || '']])), list: [...document.querySelectorAll('#lmxList li')].map(li => [li.id.slice(4), li.querySelector('.rd-pill').textContent, li.querySelector('b').textContent, li.querySelectorAll('a').length, !!li.querySelector('[data-lmx-add]')]), hint: document.querySelector('#lmxHint').textContent, foot: document.querySelector('#lmxFoot').textContent, over: document.documentElement.scrollWidth - innerWidth }));
    const v = await see(); eq(v.tiles, 52, 'every state, DC and Puerto Rico'); eq(await p.evaluate(() => [Object.keys(LMX_AT).sort().join() === Object.keys(DATA.ready.states).sort().join(), new Set(Object.values(LMX_AT).map(String)).size]), [true, 52], 'the states a license can be kept for, each in its own place');
    eq(v.on, Object.fromEntries(R.rows.map(r => [r.st, [r.ok ? (r.soon ? 'soon' : 'ok') : 'no', r.n ? String(r.n) : '']]))); eq(v.list.map(x => x.slice(0, 3)), R.rows.map(r => [r.st, r.ok ? (r.soon ? 'Renew soon' : 'Licensed') : 'No license', `${N[r.st]}, ${r.n} client${r.n === 1 ? '' : 's'}`])); eq(v.list.map(x => x[4]), R.rows.map(r => !r.ok)); ok(v.over <= 0, 'nothing runs off the side');
    ok(/^3 clients live where you have no license saved\./.test(v.hint), v.hint); ok(v.foot.includes(`${R.addr} of ${R.on} active clients`), v.foot);
    if (w > 600) { await p.click('#lmxMap [data-lmx="TX"]'); eq(await p.evaluate(() => [...document.querySelectorAll('.lmx-on')].map(x => x.id)), ['lmx-TX'], 'a tile points at its line'); }
    await p.click('[data-lmx-add="AZ"]'); eq(await p.evaluate(() => [document.querySelector('#rdFormCard').hidden, document.querySelector('#rdKind').value, document.querySelector('#rdState').value, document.activeElement.id]), [false, 'license', 'AZ', 'rdExpires'], 'one tap from the gap to the form');
    if (w > 600) {
      // moved to a state without a license; then without addresses, and with neither
      const id = R.rows.find(r => r.st === 'CO').people[0].id, moved = to => p.evaluate(([id, to]) => { mvAsk(id, lsPerson(id).a, to); const t = document.querySelector('#mvBg').textContent; document.querySelector('#mvBg').remove(); return /You have no (.+?) license saved/.exec(t) ? RegExp.$1 : ''; }, [id, to]); eq([await moved('9 Oak St, Reno, NV 89501'), await moved('9 Oak St, Austin, TX 78702'), await moved('9 Oak St, Pueblo, CO 81004')], ['Nevada', '', '']);
      const draw = async f => { await p.evaluate(f); await p.evaluate(() => renderReady()); return p.evaluate(() => [document.querySelector('#lmxCard').hidden, document.querySelectorAll('#lmxList li').length, document.querySelector('#lmxHint').textContent.slice(0, 40)]); };
      eq(await draw(() => { for (const x of DATA.lists.people) x.a = null; }), [false, 3, 'The states you hold a license for. Save ']); eq((await draw(() => { DATA.ready.dated = []; }))[0], true, 'nothing to show, no card');
    }
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`yourstates: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
