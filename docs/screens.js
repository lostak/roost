'use strict';
// Renders README screenshots from the synthetic demo book (docs/demo-data.js). No real data.
// Needs Playwright (not a Roost dependency). Chart.js and the fonts come from vendor/, as Roost serves them, so no
// internet is needed: node docs/screens.js [view,view]
// Desktop shots are 1360px wide at 1x; phone shots (start, refhome, search, history, yearend, estimated, cards) are 390px wide at 2x, so they stay
// sharp when the README shows them at phone size on a high-density screen.
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { summary } = require('./demo-data.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const data = JSON.stringify(summary());
const VIEWS = (process.argv[2] || 'welcome,overview,carriers,value,scorecard,ready,t65,reviews,prospects,retention,plan,month,check,disputes,paycal,rates,watch,switches,referrals,followups,season,start,refhome,search,history,yearend,estimated,cards').split(',');
const PHONE = new Set(['start', 'refhome', 'search', 'history', 'yearend', 'estimated', 'cards']);
const HISTORY_CLIENT = 'PLACEHOLDER, IRIS';   // a demo client with a rewrite, a clawback and an MA policy waiting for January
// Made-up 1099 amounts for the demo book's 2025: two match, one is short by the Dec 31 statement, one
// includes the Jan 7 statement, one is $1,000 off. Wellcare is left for the user to type.
const DEMO_1099 = { 2025: { Athene: 70452, Humana: 12828, UnitedHealthcare: 10088.84, Aetna: 6875.55, 'Mutual of Omaha': 7252.92 } };
// The demo book's 2026 estimated tax, seen on Dec 12, 2026: the first two payments made as suggested (rounded
// up to $100), the third $800 short, so the January payment catches it up.
const DEMO_TODAY = '2026-12-12T12:00:00';
// The desktop shots are taken two days after the demo book's newest statement (Wed Nov 18, 2026), in the middle of
// AEP 2026, with a made-up AEP target of 45 applications and $30,000 of initial commission.
const DESK_TODAY = '2026-11-20T12:00:00';
const DEMO_SEASON = { 'aep-2026': { apps: 45, commission: 30000 } };

async function openPage(b, phone, errs) {
  const p = await b.newPage(phone
    ? { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, colorScheme: 'dark', isMobile: true, hasTouch: true }
    : { viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  p.on('pageerror', e => errs.push(e.message));
  await p.route('http://roost.demo/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: html });
    if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: data });
    if (u.pathname === '/plan.js' || u.pathname === '/todos.js' || u.pathname === '/costs.js' || u.pathname === '/lists.js' || u.pathname === '/hotkeys.js' || u.pathname === '/askbook.js' || u.pathname === '/lite.js') return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, '..', u.pathname.slice(1))) });
    if (/^\/vendor\/[\w./-]+\.(js|woff2)$/.test(u.pathname) && !u.pathname.includes('..'))
      return r.fulfill({ contentType: u.pathname.endsWith('.js') ? 'text/javascript' : 'font/woff2', body: fs.readFileSync(path.join(__dirname, '..', u.pathname)) });
    return r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  if (!phone) { await p.clock.install({ time: new Date(DESK_TODAY) }); await p.clock.resume(); }
  await p.addInitScript(t => localStorage.setItem('roostSeasonTargets', JSON.stringify(t)), DEMO_SEASON);
  // The Getting started checklist is hidden for the other shots (it has its own).
  await p.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('roostOnboarding', JSON.stringify({ hidden: true, skipped: [] })); });
  await p.goto('http://roost.demo/');
  await p.waitForSelector('#content', { state: 'visible' });
  return p;
}

(async () => {
  const b = await chromium.launch();
  const errs = [], pages = {};
  const page = async phone => (pages[phone] ||= await openPage(b, phone, errs));
  for (const v of VIEWS) {
    const p = await page(PHONE.has(v));
    const out = path.join(__dirname, `screenshot-${v}.png`);
    if (v === 'start') {
      // Getting started on the phone: the checklist at the top of Home, two steps to go.
      await p.evaluate(() => { localStorage.removeItem('roostOnboarding'); gotoView('welcome'); renderOnboarding(); });
      await p.waitForTimeout(300);
      const top = await p.evaluate(() => document.getElementById('onbCard').getBoundingClientRect().top + window.scrollY - 12);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: top, width: 390, height: 780 } });
      await p.evaluate(() => { localStorage.setItem('roostOnboarding', JSON.stringify({ hidden: true, skipped: [] })); renderOnboarding(); });
    } else if (v === 'refhome') {
      // Home on the phone: the referrals and households worth a call (a thank-you, a household gap, a client to ask).
      await p.evaluate(() => gotoView('welcome'));
      await p.waitForTimeout(400);
      const top = await p.evaluate(() => document.getElementById('welRefLab').getBoundingClientRect().top + window.scrollY - 12);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: top, width: 390, height: 780 } });
    } else if (v === 'search') {
      // Client search as it looks on the phone: one tap on Search, a misspelled name, the matches.
      await p.evaluate(() => gotoView('overview'));
      await p.click('.cmdk-trigger'); await p.waitForTimeout(150);
      await p.keyboard.type('smaple'); await p.waitForTimeout(300);
      await p.screenshot({ path: out });
      await p.keyboard.press('Escape');
    } else if (v === 'history') {
      // A client's history on the phone: what's coming up, then every payment and change, newest first.
      await p.evaluate(c => { gotoView('clients'); openClient(c); }, HISTORY_CLIENT);
      await p.waitForTimeout(400);
      // Just the card, from the top of the page (a full-page shot keeps the sticky bar and the back-to-top button out of it).
      const top = await p.evaluate(() => document.getElementById('cliHistCard').getBoundingClientRect().top + window.scrollY - 2);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: top, width: 390, height: 780 } });
    } else if (v === 'yearend') {
      // The 1099 check on the phone: each carrier's 1099 against its statements, and why one is off.
      await p.evaluate(e => { localStorage.setItem('roost1099', JSON.stringify(e)); openYearEnd(2025); }, DEMO_1099);
      await p.waitForTimeout(400);
      const top = await p.evaluate(() => document.getElementById('ye1099Card').getBoundingClientRect().top + window.scrollY - 2);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: top, width: 390, height: 780 } });
      await p.evaluate(() => localStorage.removeItem('roost1099'));
    } else if (v === 'estimated') {
      // Estimated tax on the phone: pay $X by the next date, and each 1040-ES payment from what was earned.
      await p.clock.setFixedTime(new Date(DEMO_TODAY));
      await p.evaluate(() => {
        const Y = yeYears().find(y => y.year === 2026), paid = {};
        for (const n of [1, 2, 3]) {
          const s = estPlanFor(Y).rows[n - 1].suggested;
          paid[n] = Math.ceil(s / 100) * 100 - (n === 3 ? 800 : 0);
          localStorage.setItem('roostEstPaid', JSON.stringify({ 2026: paid }));
        }
        openYearEnd(2026);
      });
      await p.waitForTimeout(400);
      const top = await p.evaluate(() => document.getElementById('yeEstCard').getBoundingClientRect().top + window.scrollY - 2);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: top, width: 390, height: 780 } });
      await p.evaluate(() => localStorage.removeItem('roostEstPaid'));
    } else if (v === 'season') {
      // AEP & OEP in the middle of AEP 2026: the target and pace, then week by week against AEP 2025.
      await p.evaluate(() => openSeason('aep-2026'));
      await p.waitForTimeout(1200);
      await p.screenshot({ path: out });
    } else if (v === 'rates') {
      // Pay rates: what was paid under the rate and the year's rate changes, from the top of the page down to the schedule.
      await p.evaluate(() => gotoView('rates'));
      await p.waitForTimeout(1200);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1120 } });
    } else if (v === 'paycal') {
      // Pay calendar: this month's residual in, still to come and late, then each carrier month by month.
      await p.evaluate(() => gotoView('paycal'));
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1310 } });
    } else if (v === 'watch') {
      // Chargeback watch: what could still come back, the policies showing trouble, and how much is earned month by month.
      await p.evaluate(() => gotoView('watch'));
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1240 } });
    } else if (v === 'disputes') {
      // Carrier disputes: what's in dispute and recovered, then the open ones (one looks paid, one due a chase, one the
      // carrier is fixing), down to what Carrier Check flags that isn't raised yet.
      await p.evaluate(() => gotoView('disputes'));
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1400 } });
    } else if (v === 'switches') {
      // Plan changes: this year's clients who moved to a new plan or carrier, and what each move did to your pay.
      await p.evaluate(() => gotoView('switches'));
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1180 } });
    } else if (v === 't65') {
      // Turning 65: who's in a window, who to talk to now, the year ahead, then the people to act on with their windows.
      await p.evaluate(() => gotoView('t65'));
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1260 } });
    } else if (v === 'reviews') {
      // Annual reviews: the season's count and pace, the outcomes month by month, then the calls due and the clients to review.
      await p.evaluate(() => { gotoView('reviews'); rvPick('todo'); window.scrollTo(0, 0); });
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1400 } });
    } else if (v === 'plan') {
      // Income planner: a saved plan (a bigger AEP, 24 months, its own goal): the totals, the policies a month, the chart
      // and how far it gets toward the goal.
      await p.evaluate(() => { gotoView('plan'); const c = document.querySelector('#plChips button[data-sel="s2"]'); if (c) c.click(); window.scrollTo(0, 0); });
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1180 } });
    } else if (v === 'prospects') {
      // Prospects: the four cards, quick add, the open list (due first), then where clients come from.
      await p.evaluate(() => { gotoView('prospects'); pqPick('open'); window.scrollTo(0, 0); });
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1500 } });
    } else if (v === 'retention') {
      // Retention: the lapses to work (a save call due today first), then each month's business at 3, 6 and 12 months
      // and why clients left.
      await p.evaluate(() => { gotoView('retention'); lpPick('work'); });
      await p.waitForTimeout(700);
      const top = await p.evaluate(() => document.getElementById('lpListCard').getBoundingClientRect().top + window.scrollY - 80);
      await p.evaluate(y => window.scrollTo(0, y), top);
      await p.waitForTimeout(200);
      await p.screenshot({ path: out, clip: { x: 0, y: top, width: 1360, height: 1500 }, fullPage: true });
    } else if (v === 'referrals') {
      // Referrals & households: the totals, the note form, who to thank and who to ask, then the first households.
      await p.evaluate(() => gotoView('referrals'));
      await p.waitForTimeout(700);
      await p.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width: 1360, height: 1240 } });
    } else if (v === 'cards') {
      // A wide table on the phone: the two-row top bar, then Clients as labelled cards (no sideways scrolling).
      await p.evaluate(() => { gotoView('clients'); window.scrollTo(0, 0); });
      await p.waitForTimeout(500);
      await p.evaluate(() => document.activeElement && document.activeElement.blur());
      const top = await p.evaluate(() => document.getElementById('cliKpis').getBoundingClientRect().top + window.scrollY - 118);
      await p.evaluate(y => window.scrollTo(0, y), top);
      await p.waitForTimeout(200);
      await p.screenshot({ path: out });
    } else {
      await p.evaluate(v => gotoView(v), v);
      await p.waitForTimeout(700);
      await p.screenshot({ path: out });
    }
    console.log('saved', v);
  }
  if (errs.length) console.log('page errors:', errs);
  await b.close();
})();
