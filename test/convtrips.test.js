'use strict';
// The convention trip when its window closes (January 31): the next one opens by itself the day after, with the closed one
// kept beside it. Held here: the same policies count in the closed window as on its last day, each policy counts in one window
// only, the pages and Ask say which trip they mean. The same file in Roost and HiStak. Run: node test/convtrips.test.js
process.env.TZ = 'UTC';
const assert = require('assert'), path = require('path');
const { buildSummary } = require('../aggregate.js'), Ask = require('../askbook.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, ok = (v, m) => { assert.ok(v, m); n++; };
const day = (iso, k) => new Date(Date.parse(iso + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);

// a statement a week from Nov 2025 to Mar 2027, one Medicare Advantage plan on each and a Med Supp of $100 a month on every other
const BOOK = []; let k = 0;
for (let d = '2025-11-05'; d <= '2027-03-10'; d = day(d, 7), k++) {
  const it = (policy, client, product, carrier, payable, premium) => ({ section: 'advances', policy, client, product, carrier, premium, comm_pct: 0, payable, agents: [] });
  const items = [it('M' + k, `MA${k}, ANN`, 'HUMANA MEDADVANTAGE PPO', 'Humana', 300, 0)]; if (k % 2) items.push(it('S' + k, `SUPP${k}, SAM`, 'AETNA MEDICARE SUPP PLAN G', 'Aetna', 150, 100));
  const adv = items.reduce((a, x) => a + x.payable, 0);
  BOOK.push({ file: d + '.pdf', holder: 'Pat Agent', date: d, year: +d.slice(0, 4), pending: false, paid: true, no_pay_reason: null, pay_period_net: adv, advances_total: adv, residual_total: 0, chargebacks_total: 0, pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items });
}
const at = (today, until, profile) => buildSummary(BOOK.filter(r => r.date <= (until || today)), { today, profile: Object.assign({ convention_level: 1 }, profile) });
const inW = (a, b) => BOOK.filter(r => r.date >= a && r.date <= b).flatMap(r => r.items), worth = l => l.reduce((s, x) => s + (x.policy[0] === 'M' ? 2000 : 1500), 0);

const end = at('2027-01-31').convention, turn = at('2027-02-01', '2027-01-31').convention, later = at('2027-03-10').convention;
eq([end.trip, end.window, end.days_left, end.last], [2027, { start: '2026-02-01', end: '2027-01-31' }, 0, undefined], 'its last day: still the 2027 trip, and no other');
eq([turn.trip, turn.window, turn.points, turn.apps, turn.days_left], [2028, { start: '2027-02-01', end: '2028-01-31' }, 0, 0, 364], 'the day after: the 2028 trip, from nothing');
for (const f of ['points', 'apps', 'points_ma', 'nonma_share', 'fyc', 'combined_points', 'policies', 'personal_series', 'by_family', 'window']) eq(turn.last[f], end[f], `the closed window keeps its ${f}`);
eq([end.points, end.apps], [worth(inW('2026-02-01', '2027-01-31')), inW('2026-02-01', '2027-01-31').length], 'worked out from the book itself'); eq([later.points, later.apps], [worth(inW('2027-02-01', '2028-01-31')), inW('2027-02-01', '2028-01-31').length]);
eq(later.last.points, end.points, 'what is sold in February adds nothing to the closed one'); eq(later.policies.filter(p => later.last.policies.some(x => x.policy === p.policy)).length, 0, 'each policy in one window');
eq([later.rules, later.last.trip, later.last.days_left, later.level, later.last.levels], [2027, 2027, 0, 1, undefined], 'whose rules these are; the levels are there once');
// a policy left out by hand is left out of both; a lag set by hand moves the payments of both, never the day the trip changes
const P0 = end.policies[0].policy; eq(at('2027-03-10', null, { convention_exclude: [P0] }).convention.last.points, end.points - end.policies[0].points);
const lag = at('2027-02-10', null, { convention_pay_lag_days: 30 }).convention; eq([lag.trip, lag.last.pay_window, lag.last.points], [2028, { start: '2026-03-03', end: '2027-03-02' }, worth(inW('2026-03-03', '2027-02-10'))]);
{ const s = buildSummary(BOOK, { today: '2029-06-01', profile: {} }).convention; eq([s.trip, s.window.start, s.last.trip, s.last.points], [2030, '2029-02-01', 2029, 0], 'years on'); }

// Ask
const q = (s, today, until) => Ask.ask(s, at(today, until), { today }) || {}, N = v => Math.round(v).toLocaleString('en-US');
for (const s of ['how many convention points do i have', 'how many points do i have for the 2028 trip']) { const a = q(s, '2027-03-10'); eq([a.kind, a.view], ['trip', 'convention'], s); ok(a.head.startsWith(N(s.includes('2028') ? 275000 - later.points : later.points)) || a.head.startsWith(N(later.points)), `${s}: ${a.head}`); }
for (const s of ['did i qualify for the 2027 trip', 'did i qualify for the last trip', 'did i make the 2027 convention']) { const a = q(s, '2027-03-10'); eq([a.kind, a.value, a.head, a.rows[a.rows.length - 1].v], ['trip', 275000 - end.points, `${N(275000 - end.points)} points short`, 'closed January 31, 2027'.replace('January', /Jan /.test(a.rows[a.rows.length - 1].v) ? 'Jan' : 'January')], s); }
{ const a = q('how many points did i have for the last convention', '2027-03-10'); ok(a.kind === 'trip' && !/so far/.test(a.line), a.line); }
{ const a = q('when does the convention window close', '2027-01-20'), b = q('when does the next convention window open', '2027-01-20'), c = q('when does the convention window close', '2027-03-10'); eq([a.value, b.value, c.value], ['2027-01-31', '2027-02-01', '2028-01-31']); ok(/11 days left/.test(a.line), a.line); }
eq([q('how many points do i need for the 2028 trip', '2027-01-20').head, q('did i qualify for the 2026 trip', '2027-01-20').head, q('how did i do on the last convention', '2027-01-20').head], ['Not open yet', 'Not counted here', 'Not counted here']);
eq(q('how much are my trips worth', '2027-03-10').head, 'None yet'); { const D = at('2027-03-10'); D.trips = { items: [{ date: '2026-05-06', amount: 4200 }], total: 4200 }; const a = Ask.ask('how much is my trip worth', D, { today: '2027-03-10' }); eq([a.kind, a.value, a.rows.length], ['tripworth', 4200, 1]); }

let chromium = null; try { ({ chromium } = require('playwright')); } catch (e) { /* no browser here */ }
(async () => {
  if (!chromium) { console.log(`convtrips: ${n} checks passed (no browser: the page was not tried)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const b = await chromium.launch(), feb = at('2027-02-10', '2027-01-27').convention;
  for (const [w, h] of [[1280, 860], [820, 1180], [390, 844], [320, 640]]) {
    const ph = w < 600, c = await b.newContext({ viewport: { width: w, height: h }, isMobile: ph, hasTouch: ph, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await c.addCookies(A.cookieFor()); const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u = u + (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); });
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const look = (C, home) => p.evaluate(([C, home]) => { if (C) DATA.convention = C; delete kept('Profile').convention_level; gotoView(home ? 'welcome' : 'convention'); if (home) renderWelcome(); else renderConvention(); const v = document.querySelector(home ? '#welTrip' : '#view-convention'), T = s => { const e = v.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, shown = s => { const e = v.querySelector(s); return !!e && e.getBoundingClientRect().height > 0; };
      return home ? { name: v.querySelector('#welTripName').textContent, note: T('#welTripNote'), chips: T('#welTripChips') } : { name: v.querySelector('#convName').textContent, which: shown('#convWhich') ? T('#convWhich') : '', on: (v.querySelector('#convWhich .on')||{}).textContent, kpis: T('#convKpis'), sim: shown('#convSimCard'), list: T('#convChecklist'), target: T('#convTarget'), pol: v.querySelectorAll('#convPolTable tbody tr').length, chart: charts.convPersonal.data.labels[0], small: [...v.querySelectorAll('#convWhich button')].filter(e => e.getBoundingClientRect().height < 44).length, wide: document.documentElement.scrollWidth - innerWidth }; }, [C, home]);
    const A1 = await look(end); eq([A1.name, A1.which, A1.sim], ['Convention tracker — ASB 2027 incentive trip', '', true], `${w}: one trip, nothing to choose`); ok(/Oct 1, 2025/.test(A1.target) && /Jan 31, 2027/.test(A1.list), A1.target);
    const B1 = await look(feb); eq([B1.name, B1.on, B1.sim, B1.small, B1.chart, B1.pol], ['Convention tracker — ASB 2028 incentive trip', '2028 trip', true, 0, "Feb '27", 0]); ok(/Counted by the 2027 trip’s rules/.test(B1.which) && /Oct 1, 2026/.test(B1.target) && /Jan 31, 2028/.test(B1.list), `${B1.which} ${B1.list}`); ok(B1.wide <= 0, 'no sideways scroll');
    await p.click('#convWhich [data-trip=last]'); const L = await look(null); eq([L.name, L.on, L.sim, L.chart], ['Convention tracker — ASB 2027 incentive trip', '2027 trip', false, "Feb '26"]);
    ok(/closed on Jan 31, 2027/.test(L.which) && /Your statements go to Jan 27, 2027/.test(L.which) && /Closed/i.test(L.kpis) && /short/.test(L.kpis + L.target) && !/to go/.test(L.kpis + L.target), `${L.which} | ${L.kpis} | ${L.target}`); ok(L.kpis.includes(N(275000 - feb.last.points)) && L.pol > 0 && /Oct 1, 2025/.test(L.target), L.kpis);
    eq(await p.evaluate(() => document.activeElement && document.activeElement.dataset.trip), 'last', 'the keyboard stays on the button'); if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `trips-${w}.png`) });
    const H = await look(null, true); ok(/2028 convention trip/.test(H.name) && /Your 2027 window closed with/.test(H.note) && H.note.includes(N(feb.last.points) + ' points') && /0\/25/.test(H.chips), JSON.stringify(H)); const H1 = await look(end, true); ok(/2027 convention trip/.test(H1.name) && /Convention tab/.test(H1.note), H1.note);
    ok(!/undefined|NaN/.test(JSON.stringify([A1, B1, L, H, H1])), 'nothing odd'); eq(errs, [], 'no error on the page'); await c.close();
  }
  await b.close(); console.log(`convtrips: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
