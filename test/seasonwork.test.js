'use strict';
// "What AEP took" on the AEP & OEP page: the people, appointments, scopes and policies of a season as one shape, last season's as an
// outline, and what it cost. In the real page, on a book and a log written out here, so every figure is known beforehand.
// The same in Roost and HiStak. Run: node test/seasonwork.test.js
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), Costs = require('../costs.js'), DAY = '2026-12-20';
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('seasonwork: skipped (no browser)'); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [], sum = buildSummary(S.movedTo(DAY).filter(r => !r.pending), { ...S.sampleConfig(), today: DAY }, { today: DAY });
  const of = k => sum.seasons.list.find(s => s.key === k), A = of('aep-2026'), P = of('aep-2025');
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', x => errs.push(x.message)); await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); const clock = d => p.clock.setFixedTime(new Date(d + 'T18:00:00Z')); await clock(DAY);
    await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(sum) })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    // what was logged: [clients, from, appointments, missed, scopes] a season, one a day from the day given, and money and miles in and around AEP 2026
    const log = (sets, costs, calls, key) => p.evaluate(([sets, costs, calls, key]) => {
      const D = window.DATA || DATA, names = D.clients.list.map(c => c.client), plus = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10), touch = {}, done = [], soa = []; let i = 0;
      for (const [people, from, met, missed, scopes, days = 40] of sets) {
        for (let k = 0; k < people; k++) (touch[names[k]] = touch[names[k]] || []).push({ d: plus(from, k % days), v: 'call', label: 'Called', n: '' });
        for (let k = 0; k < met + missed; k++) done.push({ id: 'a' + i++, title: 'Visit', date: plus(from, k), done: plus(from, k), client: names[k % people], name: '', appt: { where: '', out: k < met ? 'kept' : 'noshow' } });
        for (let k = 0; k < scopes; k++) soa.push({ id: 's' + i++, signed: plus(from, k), name: 'Pat Example', client: null, how_label: '', where: '' });
      }
      DATA = { ...D, touch: { ...D.touch, clients: Object.keys(touch).map(c => ({ client: c, history: touch[c] })) }, reviews: { ...D.reviews, clients: [] }, lapses: { ...D.lapses, lapses: [] }, newclients: { ...D.newclients, people: [] }, lists: null, prospects: null, t65: null, disputes: null, followups: null,
        apps: { ...D.apps, items: [] }, soa: { ...D.soa, items: soa }, todos: { ...D.todos, items: [], done: done.slice(0, 20), past: done.slice(20), calls: { ...(D.todos || {}).calls, list: calls } }, costs: { ...D.costs, items: costs } };
      gotoView('season'); renderSeason(key); const c = document.querySelector('#swCard'), t = e => e ? e.innerText.replace(/\s+/g, ' ').trim() : '', all = s => [...c.querySelectorAll(s)];
      const width = (li, cls) => { const g = li.querySelector('polygon.' + cls); if (!g) return null; const x = g.getAttribute('points').split(' ').map(a => +a.split(',')[0]); return [x[1] - x[0], x[2] - x[3]].map(v => +v.toFixed(1)); };
      return { hidden: c.hidden, title: t(c.querySelector('h3')), hint: t(c.querySelector('.hint')), rows: all('.sw-steps li').map(li => [t(li.querySelector('.sw-l')), t(li.querySelector('.sw-v b')), t(li.querySelector('.sw-v small'))]), now: all('.sw-steps li').map(li => width(li, 'sw-now')), then: all('.sw-steps li').map(li => width(li, 'sw-then')),
        facts: all('.sw-facts div').map(d => t(d)), wide: document.documentElement.scrollWidth <= innerWidth + 1, cut: all('.sw-l,.sw-v,.sw-facts dd').filter(e => e.scrollWidth > e.clientWidth + 1).length, tall: all('.sw-steps li').map(li => Math.round(li.getBoundingClientRect().height)) };
    }, [sets, costs, calls, key]);
    const COSTS = [{ id: 'c1', d: '2026-10-15', a: 100, g: 'ads', t: 'Mailer' }, { id: 'c2', d: '2026-12-07', a: 50.5, g: 'ads', t: 'Lunch' }, { id: 'c3', d: '2026-10-20', m: 40, t: 'Visit', p: 'x' }, { id: 'c4', d: '2026-12-08', a: 999, g: 'ads', t: 'After it' }, { id: 'c5', d: '2026-10-14', m: 500, t: 'Before it', p: 'x' }];
    // both seasons logged: 60 people, 25 kept of 28, 20 scopes; the year before 40, 10 kept of 12, 8 scopes
    let r = await log([[60, '2026-10-15', 25, 3, 20], [40, '2025-10-15', 10, 2, 8]], COSTS, [], 'aep-2026');
    const top = 60, pct = v => +(2 * +(v / top * 50).toFixed(1)).toFixed(1), num = a => a.map(pct), steps = v => v.map((x, i) => num([x, v[Math.min(i + 1, v.length - 1)]]));
    eq([r.hidden, r.title, r.wide, r.cut], [false, 'What AEP 2026 took', true, 0], w); eq(r.rows, [['People in touch with', '60', '40 in AEP 2025'], ['Appointments kept', '25', '10 in AEP 2025'], ['Scopes signed', '20', '8 in AEP 2025'], ['Policies sold on your statements', String(A.apps), `${P.apps} in AEP 2025`]], w + 'the missed ones are not among those kept');
    eq(r.now, steps([60, 25, 20, A.apps]), w + 'each step is as wide as its number, and narrows to the next'); eq(r.then, steps([40, 10, 8, P.apps]), w + 'the season before on the same scale'); ok(/The outline is AEP 2025\.$/.test(r.hint), r.hint); ok(new Set(r.tall).size === 1 || phone, w + r.tall);
    const worth = COSTS.slice(0, 3).reduce((k, i) => k + Costs.worth(i), 0); ok(worth > 150.5 + 40 * .6 && worth < 150.5 + 40 * .9, 'the drive is worth its miles');
    eq(r.facts[1], `A policy brought $${Math.round(A.commission / A.apps).toLocaleString('en-US')} up front`, w); eq(r.facts[3], `It cost you $${Math.round(worth)} $151 spent, 1 drive, 40 miles`, w + 'the days before and after it are not in it');
    eq(r.facts[2], `People for each policy ${(60 / A.apps).toFixed(1).replace(/\.0$/, '')}` + (40 >= P.apps ? ` ${(40 / P.apps).toFixed(1).replace(/\.0$/, '')} in AEP 2025` : ''), w);
    const weeks = A.weekly.filter(v => v != null), by = weeks.map((v, i) => v - (i ? weeks[i - 1] : 0)), m = Math.max(...by), at = new Date(Date.parse('2026-10-15') + by.indexOf(m) * 7 * 864e5); eq(r.facts[0], `Best week ${m} policies paid in the week of ${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`, w);
    // asked in words, it is the same count
    eq(await p.evaluate(() => ['how many people did I talk to in AEP 2026', 'how many appointments did I keep in AEP 2026', 'how many scopes did I get in AEP 2025', 'what did AEP 2026 cost me', 'what percent of my AEP appointments turned into a sale'].map(q => { const a = askNow(q); return [a.kind, a.head]; })).then(a => [...a.slice(0, 4), a[4][0]]), [['seasonwork', '60 people'], ['seasonwork', '25 appointments'], ['seasonwork', '8 scopes'], ['seasoncost', '$' + worth.toFixed(2)], 'apptsale'], w);
    // the year before only in part: its numbers where there are some, no outline, and nothing said to be none
    r = await log([[60, '2026-10-15', 25, 0, 20], [40, '2025-10-15', 0, 0, 0]], [], [], 'aep-2026'); eq(r.rows.map(x => x[2]), ['40 in AEP 2025', '', '', `${P.apps} in AEP 2025`], w); eq(r.then, [null, null, null, null]); ok(!/outline/.test(r.hint) && !r.facts.some(f => /cost you/.test(f)), w + r.hint);
    // calls: the ones made in the season and the ones picked up; none for a season they are no longer kept for
    const CALLS = ['2610141000r', '2610151000r', '2611021130n', '2611021140v', '2612071700a', '2612081000r']; r = await log([[60, '2026-10-15', 25, 0, 20]], [], CALLS, 'aep-2026'); eq(r.rows[0][0], 'People in touch with 4 calls, 2 picked up', w); r = await log([[20, '2026-01-02', 5, 0, 2]], [], ['2602021000r'], 'oep-2026'); eq(r.rows[0].slice(0, 2), ['People in touch with', '20'], w + 'calls of last winter are gone by December');
    // next to nothing logged: no shape out of it, and what would fill it
    r = await log([[3, '2026-10-15', 1, 0, 1]], COSTS, [], 'aep-2026'); ok(A.apps >= 16); eq([r.hidden, r.rows.length, r.hint], [false, 0, `3 people or visits are logged beside ${A.apps} policies sold. Log calls, visits, reviews and scopes on their pages, and this shows what a season takes.`], w); ok(r.facts.some(f => /^It cost you/.test(f)) && !r.facts.some(f => /^People for/.test(f)), w);
    // nothing logged, nothing said; and a season too long ago for its appointments leaves them out
    r = await log([], COSTS, [], 'aep-2026'); eq([r.hidden, r.rows], [true, []], w + 'nothing logged'); r = await log([[30, '2025-01-02', 9, 0, 4]], [], [], 'oep-2025'); eq(r.rows.map(x => x[0]), ['People in touch with', 'Scopes signed', 'Policies sold on your statements'], w + 'appointments of 2025 are no longer kept'); eq(r.title, 'What OEP 2025 took');
    // a season still open: the one before only up to the same day
    await clock('2026-02-10'); r = await log([[30, '2026-01-01', 12, 0, 6], [40, '2025-01-01', 15, 0, 12]], [], [], 'oep-2026'); eq([r.title, r.rows[0]], ['What OEP 2026 takes', ['People in touch with', '30', '40 in OEP 2025']], w);
    await clock('2026-01-10'); r = await log([[16, '2026-01-01', 5, 0, 2, 8], [40, '2025-01-01', 15, 0, 12]], [], [], 'oep-2026'); eq(r.rows.slice(0, 3), [['People in touch with', '16', '10 in OEP 2025'], ['Appointments kept', '5', '10 in OEP 2025'], ['Scopes signed', '2', '10 in OEP 2025']], w + 'ten days in, ten days of the last one'); ok(/by the same day/.test(r.hint) || r.then[0] === null, r.hint);
    await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`seasonwork: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
