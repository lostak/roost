'use strict';
// "Something happened" (happened.js): a client moves, gets a no from the plan, dies. Every day it names is counted here a
// second way, against days worked out by hand from medicare.gov's wording; Ask knows the same; and on the page the to-dos are
// really saved by the app's own server and taken back with Undo. The same file in Roost and HiStak.
// Run: node test/happened.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const H = require('../happened.js'), Todos = require('../todos.js'), Lists = require('../lists.js'), Ask = require('../askbook.js'), B = require('../samplebook.js');
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const MA = 'Medicare Advantage', PD = 'Part D (PDP)', MS = 'Med Supp', LIFE = 'Life / Final Expense', ANN = 'Annuity', T = '2027-01-02';
const until = (k, d, f, t) => H.plan(k, d, f, t || T).days.map(x => [x.label, x.from, x.to]);

// ---- by hand ----
eq(until('moved', '2027-02-10', [MA]), [['Change the Medicare plan', '2027-02-10', '2027-04-30'], ['Med Supp without health questions', '2026-12-12', '2027-04-14']]);   // moves in February: March and April are the two full months
eq(until('moved', '2027-12-31', [PD]), [['Change the Medicare plan', '2027-12-31', '2028-02-29']]);      // into a leap year
eq(until('moved', '2027-02-10', [MS, 'Dental / Vision']), []);                                            // a Med Supp goes with them
eq(until('denied', '2026-12-28', [MA]), [['Appeal the plan’s answer', '2026-12-28', '2027-03-03']]);     // 65 days: 3 left of December, 31, 28, 3
eq(until('denied', '2026-12-28', [MS]), []); ok(/Medicare Summary Notice/.test(H.plan('denied', '2026-12-28', [MS], T).know.join(' ')));
eq(until('work', '2027-06-30', [MA]), [['Medicare Advantage or Part D', null, '2027-08-31'], ['Part B without a penalty', null, '2028-02-29']]);   // July and August; eight months: July to February
eq(until('helplost', '2026-11-30', [MA, MS]), [['Change the Medicare plan', '2026-11-30', '2027-02-28'], ['Start a paused Med Supp again', '2026-11-30', '2027-02-28']]);   // three months, and 90 days: 31 + 31 + 28
eq(until('helpgot', '2027-01-05', [MS]), [['Ask to pause the Med Supp', '2027-01-05', '2027-04-05']]);   // 26 + 28 + 31 + 5
eq(until('planends', '2027-12-31', [MA]), [['Pick a new Medicare plan', '2027-11-30', '2028-02-29'], ['Med Supp without health questions', '2027-11-01', '2028-03-03']]);   // 31 of January, 29, 3
eq(until('facility', '2027-03-15', [MA]), [['Change plans, if they moved out', '2027-03-15', '2027-05-31']]);
eq(until('income', '2027-01-15', [MA]), [['Appeal the income premium', '2027-01-15', '2027-03-16']]);    // 16 + 28 + 16
for (const k of ['family', 'card', 'bill', 'died', 'leaving']) eq(until(k, T, [MA, MS, LIFE]), [], k);

// ---- every day of two years, counted day by day ----
const DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10), step = (d, k) => { let t = Date.parse(d + 'T00:00:00Z'); for (let i = 0; i < Math.abs(k); i++) t += Math.sign(k) * DAY; return iso(t); };
const walkMonths = (d, k) => { let m = d.slice(0, 7), at = d, left = k; for (;;) { const nx = step(at, 1); if (nx.slice(0, 7) !== m) { if (!left) return at; left--; m = nx.slice(0, 7); } at = nx; } };   // to the end of this month, and k months more
for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2029, 0, 1); t += 3 * DAY) { const d = iso(t), end = k => H.plan(k, d, [MA, MS], T).days.map(x => x.to);
  eq([end('moved'), end('denied'), end('work'), end('facility')], [[walkMonths(d, 2), step(d, 63)], [step(d, 65)], [walkMonths(d, 2), walkMonths(d, 8)], [walkMonths(d, 2)]], d);
  const [a] = end('helplost'), dd = +d.slice(8), ad = +a.slice(8); ok((+a.slice(0, 4) * 12 + +a.slice(5, 7)) - (+d.slice(0, 4) * 12 + +d.slice(5, 7)) === 3 && (ad === dd || (ad < dd && step(a, 1).slice(8) === '01')), `three months from ${d}: ${a}`); }

// ---- every event, for every mix of policies, on both sides of its day ----
const MIX = [[], [MA], [PD, MS], [MS], [LIFE, ANN], ['Dental / Vision'], [MA, LIFE, 'Hospital / Supplemental']], seen = new Set();
for (const e of H.EVENTS) for (const f of MIX) for (const d of ['2026-09-01', '2026-12-30', T, '2027-02-28', '2027-12-31']) {
  const P = H.plan(e.k, d, f, T); ok(P && P.todo.length >= 1 && P.todo.length <= Todos.ALL_MAX && P.know.length >= 1, `${e.k} ${f} ${d}`);
  for (const t of P.todo) { ok(t.d >= T && t.t.includes('{c}') || /^(?:Ask the company|Check your license)/.test(t.t), t.t); ok(t.t.length <= Todos.TEXT_MAX && !/—|→|;/.test(t.t), t.t); seen.add(t.t); ok(!/undefined|NaN/.test(t.t + t.d)); }
  eq(P.todo.map(t => t.d), P.todo.map(t => t.d).slice().sort(), 'the first one first');
  for (const x of P.days) { eq(x.left, Math.round((Date.parse(x.to) - Date.parse(T)) / DAY)); eq(x.state, x.to < T ? 'over' : x.from && x.from > T ? 'ahead' : 'open'); ok(!x.from || x.from <= x.to);
    if (x.state === 'over') ok(!P.todo.some(t => /^Last (?:two weeks|week)/.test(t.t) && P.days.length === 1), `${e.k}: no last call for what is over`); }
  ok(!/medicare advantage ends|plan’s card/i.test(P.know.join(' ')) || !f.length || f.includes(MA) || f.includes(PD), 'nothing about a plan they do not have'); }
// what the to-dos say does not tell what happened to somebody's health or life
for (const t of seen) ok(!/\b(?:died|passed away|death|deceased|nursing|dementia|sick|diagnos|cancer|medicaid)\b/i.test(t), t);
eq(H.plan('nothing', T, [], T), null); eq(H.plan('moved', T, [], 'soon'), null); eq(H.plan('moved', '2027-02-31', [MA], T).day, T, 'no such day: today');
eq(H.KEYS.length, new Set(H.KEYS).size); eq(H.EVENTS.filter(e => e.last).map(e => e.k), ['died']);

// ---- what is asked ----
const READ = { moved: ['my client is moving to another state', 'what do i do when a client moves', 'what happens if a client moves to florida', 'client moved out of state', 'if a client relocates'],
  denied: ['client got denied', 'my client got denied what do i do', 'client got a denial letter', 'how do i appeal a prior authorization', 'how long does a client have to appeal', 'what do i do if their claim was denied', 'when is the deadline to appeal a denial'],
  work: ['client is losing employer coverage', 'what if a client loses group coverage', 'my client is retiring', 'what do i do when a client retires'], helplost: ['client lost medicaid', 'what do i do if a client loses extra help', 'my client is no longer on medicaid'],
  helpgot: ['my client got medicaid', 'client got approved for extra help', 'what if a client qualifies for medicaid'], facility: ['client is going into a nursing home', 'what do i do when a client moves into assisted living', 'my client left the nursing home'],
  leaving: ['client wants to cancel', 'client wants to switch agents', 'what do i do when a client wants to leave', 'my client wants to drop her med supp', 'client is canceling his policy', 'client is thinking about changing plans'],
  income: ['irmaa appeal', 'how do i lower irmaa', 'my client got an irmaa letter', 'client income went down', 'what is form ssa 44'], planends: ['client plan is ending', 'what do i do when a plan is discontinued', 'my client plan got cancelled by the carrier'],
  family: ['my client got married', 'what do i do when a client gets divorced', 'client is now widowed'], card: ['client lost their medicare card', 'how do i replace a medicare card', 'my client needs a new medicare card', 'stolen medicare card'],
  bill: ['client got a bill from medicare', 'my client keeps getting billed', 'what do i do when a client gets a bill'], died: ['client passed away what do i do', 'what do i do when a client dies', 'how do i report a death to social security', 'my client just died', 'client s husband died what happens to her plan'] };
eq(Object.keys(READ).sort(), H.KEYS.slice().sort(), 'every event can be asked about');
for (const [k, l] of Object.entries(READ)) for (const q of l) { const r = H.read(q); eq(r && [r.key, r.who], [k, ''], q); const a = Ask.ask(q, null, { today: T }); ok(a && a.kind === 'happened' && a.value === k && a.rows.length && a.client === null && /January 2027/.test(a.note), q); }
for (const q of ['who passed away', 'who moved to another plan', 'how many clients died', 'what is my income', 'when can i retire', 'what if i stop working', 'if i died', 'what is irmaa', 'what is medicaid', 'client moved to another carrier', 'clients on medicaid', 'how do i appeal a commission', 'when is my next trip', 'what does a bill cost', 'alice tester birthday', '', null]) { const r = H.read(q); ok(!r || (r.who && !/client/.test(r.who)), `${q}: another question (${JSON.stringify(r)})`); }
{ const S = B.sample(T), at = q => Ask.ask(q, S, { today: T }), c = S.clients.list.find(x => x.client === 'TESTER, ALICE');
  const a = at('Alice Tester is moving to Arizona'); eq([a.kind, a.value, a.client, a.head], ['happened', 'moved', 'TESTER, ALICE', 'Moving: Alice Tester']); eq(a.rows.map(r => r.l), H.plan('moved', T, c.families, T).todo.map(t => t.t.replace('{c}', 'Alice Tester')));
  eq(at('alice tester passed away').value, 'died'); eq(at('Nobody Known is moving to Arizona'), at('Nobody Known is moving to Arizona')); ok((at('Nobody Known is moving to Arizona') || {}).kind !== 'happened', 'no such client');
  const hows = Ask.ask('how do I mark a client as passed away', S, { today: T }); eq([hows.kind, hows.view], ['howto', 'clients']); }

// ---- several to-dos at once ----
{ const cid = Todos.clientId('TESTER, ALICE'), items = H.plan('moved', T, [MA], T).todo.map(t => ({ text: t.t, date: t.d })); let r = Todos.applyAction({}, { action: 'addall', cid, items }, T);
  eq(r.ids.length, items.length); eq(new Set(r.ids).size, items.length); eq(r.state.i.map(x => [x.t, x.d, x.c]).reverse(), items.map(x => [x.text, x.date, cid]));
  assert.throws(() => Todos.applyAction(r.state, { action: 'addall', cid, items }, T), /already/); n++;
  const more = Todos.applyAction(r.state, { action: 'addall', cid, items: items.slice(0, 1).concat({ text: 'Another', date: T }) }, T); eq(more.ids.length, 1, 'only what is not there yet');
  const gone = Todos.applyAction(more.state, { action: 'dropall', ids: r.ids }, T).state; eq(gone.i.map(x => x.t), ['Another']);
  for (const o of [{ items }, { cid, items: [] }, { cid, items: [{ text: '', date: T }] }, { cid, items: [{ text: 'x', date: 'soon' }] }, { cid, items: Array(13).fill({ text: 'x', date: T }) }, { cid, items: 'x' }]) { assert.throws(() => Todos.applyAction({}, { action: 'addall', ...o }, T)); n++; }
  const box = Todos.buildTodos(r.state, new Set(['TESTER, ALICE']), { today: T }); ok(box.items.some(t => t.title === 'Look up whether the plan of Alice Tester is sold at the new address'), 'the name stands where it belongs');
  const SI = path.join(__dirname, '..', 'settings-input.js'); if (fs.existsSync(SI)) { const { applyTodos } = require(SI); eq(applyTodos({}, { action: 'addall', cid, items }, T).ids.length, items.length); eq(applyTodos(r.state, { action: 'dropall', ids: r.ids }, T).state.i || [], []);
    for (const o of [{ action: 'add', text: 'x', items }, { action: 'addall', cid, items: [{ text: 'x', date: T, x: 1 }] }, { action: 'addall', cid, items: [{ text: 5, date: T }] }, { action: 'dropall', ids: ['x'] }, { action: 'add', text: 'x', ids: r.ids }]) { assert.throws(() => applyTodos({}, o, T)); n++; } } }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`happened: ${n} checks passed (no browser: the pages were skipped)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js'); await start(); const browser = await chromium.launch(); let round = 0;
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', serviceWorkers: 'block', ...(w < 600 ? { hasTouch: true, isMobile: true } : {}) }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (/Content Security Policy/.test(m.text())) errs.push(m.text()); }); await p.addInitScript(() => { for (const k of ['roost.tourSeen', 'histak.tourSeen']) localStorage.setItem(k, '1'); });
    await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); const t = await p.evaluate(() => isoToday());
    // somebody with a Medicare plan who is on a few lists already
    const who = await p.evaluate(k => DATA.clients.list.filter(c => c.active > 0 && !c.passed && DATA.touch.clients.some(x => x.client === c.client) && (c.detail || []).some(d => d.status !== 'No' && /Medicare Advantage/.test(d.family)))[k].client, round++);
    const name = await p.evaluate(c => Todos.plainName(c), who), text = s => p.evaluate(s => document.querySelector(s).innerText.replace(/\s+/g, ' ').trim(), s), mine = () => p.evaluate(c => DATA.todos.items.filter(x => x.client === c).map(x => x.title), who);
    await p.evaluate(c => openClient(c), who); if (w < 600) { ok(!await p.isVisible('[data-hp=open]'), 'behind the three dots on a phone'); await p.click('#cliMore'); } await p.click('[data-hp=open]');
    eq(await p.$$eval('#hpForm .hp-pick', l => l.map(b => b.textContent)), H.EVENTS.map(e => e.label)); eq(await p.evaluate(() => document.activeElement.id), 'hpTitle'); ok((await text('#hpTitle')).includes(name));
    { const box = await p.$$eval('#hpForm .hp-pick', l => l.map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.height), r.left >= 0 && r.right <= innerWidth]; })); eq(new Set(box.map(x => x[0])).size, 1, 'all of one height'); ok(box.every(x => x[1] && x[0] >= 44)); }
    // each one drawn as happened.js says, and nothing is cut off
    const fams = await p.evaluate(c => hpLines(c), who); ok(fams.includes(MA));
    for (const e of H.EVENTS) { await p.click(`[data-hp=pick][data-k=${e.k}]`); const P = H.plan(e.k, t, fams, t), day = P.days.map(x => x.to);
      eq(await p.$$eval('#hpForm .hp-day .hp-what', l => l.map(x => x.textContent)), P.days.map(x => x.label), e.k); eq(await p.evaluate(() => [...document.querySelectorAll('#hpForm .hp-until')].map(x => x.textContent)), await p.evaluate(d => d.map(x => `until ${fmtDate(x)}`), day));
      eq(await p.$$eval('#hpForm .hp-know li', l => l.map(x => x.textContent)), P.know); eq(await p.$$eval('#hpForm .hp-todo span', l => l.map(x => x.firstChild.textContent)), P.todo.map(x => x.t.replace(/\{c\}/g, name)));
      ok(await p.evaluate(() => { const c = document.querySelector('.hp-card'), r = c.getBoundingClientRect(); return c.scrollWidth <= c.clientWidth && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }), `${e.k} fits at ${w}`);
      for (const x of await p.$$eval('#hpForm .hp-bar .w', l => l.map(r => [+r.getAttribute('x'), +r.getAttribute('width')]))) ok(x[0] >= 0 && x[1] > 0 && x[0] + x[1] <= 100.01, 'the line stays on its calendar');
      await p.click('[data-hp=back]'); }
    // another day: the days move with it; one to-do left out; saved by the app, listed on the page, and taken back
    const plus = k => step(t, k); await p.click('[data-hp=pick][data-k=moved]'); await p.fill('#hpDay', plus(40)); const P = H.plan('moved', plus(40), fams, t); eq(await p.$$eval('#hpForm .hp-until', l => l[0].textContent), `until ${await p.evaluate(d => fmtDate(d), P.days[0].to)}`); ok(/Opens/.test(await text('.hp-left')));
    eq(await p.evaluate(() => document.activeElement.id), 'hpDay', 'the day keeps the cursor'); await p.click('#hpForm .hp-todo input >> nth=1'); ok((await text('#hpSave')) === `Add ${P.todo.length - 1} to-dos`); const was = await mine();
    await p.click('#hpSave'); await p.waitForFunction(() => !document.getElementById('hpBg')); const want = P.todo.filter((x, i) => i !== 1).map(x => x.t.replace(/\{c\}/g, name)); eq((await mine()).filter(x => !was.includes(x)).sort(), want.slice().sort()); ok((await text('#cliTodos')).includes(want[0]), 'on their page');
    await p.getByRole('button', { name: 'Undo' }).first().click(); await p.waitForFunction(([c, k]) => DATA.todos.items.filter(x => x.client === c).length === k, [who, was.length]); eq(await mine(), was);
    // nothing picked, nothing to press; Escape closes it
    await p.evaluate(c => hpOpen(c, 'card'), who); for (const i of await p.$$('#hpForm .hp-todo input')) await i.uncheck(); ok(await p.evaluate(() => document.getElementById('hpSave').disabled)); await p.keyboard.press('Escape'); eq(await p.$('#hpBg'), null);
    // asked in Search: the client opens with it
    await p.evaluate(() => openCmdk()); await p.fill('#cmdkInput', `${name} passed away`); await p.waitForSelector('#cmdkList .ask-card'); ok(/Passed away/.test(await text('#cmdkList .ask-card'))); await p.click('#cmdkList .ask-card'); await p.waitForSelector('#hpBg'); ok((await text('#hpTitle')).startsWith('Passed away'));
    // marked: out of every list at once, the money stays, and Undo brings them back
    const places = () => p.evaluate(c => [DATA.touch.clients.some(x => x.client === c), DATA.followups.items.some(x => x.client === c), DATA.reviews.clients.some(x => x.client === c), lsNoCall(c), !!DATA.clients.list.find(x => x.client === c).passed, DATA.clients.list.find(x => x.client === c).net], who), before = await places(); eq([before[0], before[3], before[4]], [true, false, false]);
    await p.click('#hpSave'); await p.waitForFunction(() => !document.getElementById('hpBg')); eq(await places(), [false, false, false, true, true, before[5]]); ok((await text('#cliLs')).includes('Passed away'), 'the label stands on their page');
    ok(!/Cross-sell opening/.test(await text('#cliDetailCross')) && !/cross-sell/i.test(await p.evaluate(() => { const e = document.getElementById('cliDetailFuCard'); return e.hidden || getComputedStyle(e).display === 'none' ? '' : e.innerText; })));
    await p.evaluate(c => hpOpen(c, 'died'), who); ok(/left out of every call, birthday, review and list already/.test(await text('#hpForm')) && !await p.$('#hpMark')); await p.keyboard.press('Escape');
    await p.getByRole('button', { name: 'Undo' }).first().click(); await p.waitForFunction(c => !DATA.clients.list.find(x => x.client === c).passed && !DATA.todos.items.some(x => x.client === c && /family of/.test(x.title)), who); eq(await places(), before);
    eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); eq(errs, []); await ctx.close();
  }
  await browser.close(); console.log(`happened: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
