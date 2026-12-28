'use strict';
// Every page as a person reads it on January 2: no date written the computer's way (2027-01-31) but for a file's own name, no "NaN" or
// "undefined", no "1 years", and the pages that split at New Year count both sides of it. The real app, phone size, a made-up book.
// The same file in Roost and HiStak. Run: node test/datesshown.test.js
const assert = require('assert'), path = require('path');
const { buildSummary } = require('../aggregate.js'), TODAY = '2027-01-02';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b) => { assert.deepStrictEqual(a, b); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('datesshown: skipped, no browser'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  // the made-up book, moved by whole weeks so its newest statement is the last one of 2026
  const last = A.BOOK.reduce((d, r) => (r.date > d ? r.date : d), ''), move = Date.parse('2026-12-30T00:00:00Z') - Date.parse(last + 'T00:00:00Z'), to = d => new Date(Date.parse(d + 'T00:00:00Z') + move).toISOString().slice(0, 10);
  const book = A.BOOK.map(r => ({ ...r, date: to(r.date), year: Number(to(r.date).slice(0, 4)), file: to(r.date) + '.pdf' }));
  const now = await A.request('GET', '/api/data'); assert.equal(now.status, 200);
  const data = Object.assign(JSON.parse(now.body), buildSummary(book, { convention_level: 'Gold', today: TODAY }));
  const browser = await chromium.launch(); try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); await p.clock.setFixedTime(new Date(TODAY + 'T17:00:00Z'));
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    const views = await p.evaluate(() => [...document.querySelectorAll('.view')].map(v => v.id.replace('view-', ''))); ok(views.length > 40, 'every page: ' + views.length);
    const found = [];
    for (const v of views) {
      const bad = await p.evaluate(v => { gotoView(v); return (document.querySelector('.view.active').innerText.match(/.{0,40}(\b20\d\d-\d\d-\d\d\b(?!\.pdf)|\bNaN\b|\bundefined\b|\bInfinity\b|\[object|(?<![\d.,:$–-])1 (?:new |more |other )?(?:years|quarters|months|weeks|days|hours|minutes|times|carriers|clients|people|statements|policies|payments|chargebacks|residuals|applications|apps|calls|lines|forms|costs|miles|items|products|switches|disputes|prospects|leads|referrals|reviews|rows|files|agents|records)\b).{0,20}/) || [''])[0]; }, v);
      n++; if (bad) found.push(`${v}: "${bad}"`);
    }
    assert.deepStrictEqual(found, [], 'dates and numbers as a person writes them');
    // When the data was read, beside your name at the top: stamped in UTC, said in the reader's own time (Denver here, 7 hours behind)
    eq(await p.evaluate(() => [['2026-12-28T00:23:57', '2026-12-27T18:00:00-07:00'], ['2026-12-28T00:23:57Z', '2026-12-28T09:00:00-07:00'], ['2026-12-28T00:23:57', '2027-01-02T09:00:00-07:00'], ['', '2027-01-02T09:00:00-07:00']].map(([s, now]) => whenSaid(s, new Date(now)))), ['5:23 PM', 'Dec 27, 5:23 PM', 'Dec 27, 2026, 5:23 PM', '']);
    ok(/updated (\w{3} \d+, )?(\d{4}, )?\d+:\d\d [AP]M$/.test(await p.evaluate(() => document.getElementById('meta').textContent)), 'and the bar says it that way');
    // Comparison with one year in the chart
    const across = years => p.evaluate(years => { const was = DATA.series, last = was[was.length - 1], from = RANGE_START; RANGE_START = null; DATA.series = Array.from({ length: years }, (_, i) => ({ ...last, date: Number(last.date.slice(0, 4)) - i + last.date.slice(4) })); cmp.dim = 'year'; gotoView('compare'); renderComparison(); const t = document.getElementById('cmpStats').innerText; DATA.series = was; RANGE_START = from; renderComparison(); return t.match(/across \d+ \w+/)[0]; }, years);
    eq([await across(1), await across(2)], ['across 1 year', 'across 2 years']);
    // Income planner: the year's total is January (no statement yet, so all of it) and February to December of the plan
    const plan = await p.evaluate(() => { gotoView('plan'); const P = window.IncomePlan, B = plBase(), R = P.project(B, _plDraft, { goal: plGoal(B) }), card = [...document.querySelectorAll('#plKpis .card')][1];
      return { start: B.start, year: R.years[0].total, now: R.goal.now, shown: Number(card.querySelector('.val').textContent.replace(/[^\d]/g, '')), label: card.querySelector('.label').textContent, says: card.querySelector('.sub').textContent }; });
    assert.equal(plan.start, '2027-02'); ok(plan.now > 0, 'January has something to come'); ok(Math.abs(plan.shown - plan.year - plan.now) <= 1 && plan.label === '2027 in the plan', `${plan.shown} is ${plan.now} for January and ${plan.year} after it`);
    ok(/still to come this month/.test(plan.says), 'and it says so: ' + plan.says);
    // AEP & OEP: this one has just opened, and last year's is named with its count
    const sea = await p.evaluate(() => { gotoView('season'); const L = DATA.seasons.list, s = L.find(x => x.label === 'OEP 2027'), prev = seaPrevOf(DATA.seasons, s); return { prev: prev && prev.coverage, apps: prev && prev.apps, text: document.getElementById('seaKpis').innerText.replace(/\s+/g, ' ') }; });
    ok(sea.prev && sea.prev !== 'none' ? sea.text.includes(`OEP 2026: ${sea.apps} app`) : /no season a year earlier/.test(sea.text), JSON.stringify(sea));
    assert.deepStrictEqual(errors, []);
  } finally { await browser.close(); }
  console.log(`datesshown: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
