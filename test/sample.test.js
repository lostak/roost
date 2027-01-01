'use strict';
// "Look around with sample numbers": an agent with no statements yet sees the whole app on a made-up book, set around
// today. Nothing done in it is sent or kept, their own (empty) book is a tap away, and it lasts for this tab only.
// The same file in Roost and HiStak. Run: node test/sample.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const S = require('../samplebook.js'), { buildSummary } = require('../aggregate.js');

// ---- the book: the newest statement is from the last seven days whatever day it is, and moving it changes no amount ----
{
  const sum = l => Math.round(l.reduce((a, r) => a + r.pay_period_net, 0) * 100) / 100;
  for (const day of ['2026-11-18', '2026-12-28', '2027-01-01', '2027-02-28', '2028-02-29', '2031-07-04']) {
    const l = S.movedTo(day), last = l[l.length - 1].date, gap = (Date.parse(day) - Date.parse(last)) / 864e5;
    ok(gap >= 0 && gap < 7, `${day}: the newest sample statement is ${gap} days old`); eq(l.length, S.recs.length, `${day}: every statement`); eq(sum(l), sum(S.recs), `${day}: the same money`);
    ok(l.every((r, i) => r.year === +r.date.slice(0, 4) && (!i || Date.parse(r.date) - Date.parse(l[i - 1].date) === 6048e5)), `${day}: one a week, each in its own year`);
  }
  const s = S.sample(); ok(s.sample === true && s.statement_count === S.recs.length, 'the sample says that it is one'); ok(!buildSummary(S.recs, {}).sample, 'and an agent\'s own summary never does');
  eq([s.touch, s.apps, s.prospects, s.newclients, s.agenda].map(x => !!x), [true, true, true, true, true], 'with reminders, applications, prospects and new clients');
  const names = [...new Set(S.recs.flatMap(r => r.items.map(i => i.client)))]; ok(names.every(c => /^(SAMPLE|EXAMPLE|DEMO|TESTER|PLACEHOLDER|FICTION|MOCK|SPECIMEN), /.test(c)), 'every client is plainly made up');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`sample: ${n} checks passed (no browser: the page part skipped)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data')).body), none = Object.assign({}, now, buildSummary([], {})), real = JSON.parse((await A.request('GET', '/api/data?sample=1')).body);
  ok(!now.sample && real.sample, 'the server gives the sample only when asked'); ok(now.statement_count !== real.statement_count, 'and the agent\'s own book stays what it was');
  eq((await A.request('GET', '/api/data?sample=1', null, { signedOut: true })).status, fs.existsSync(path.join(ROOT, 'app.css')) ? 401 : 200, 'signed out, there is none to see');
  const browser = await chromium.launch();
  try {
    for (const [at, o] of [['a laptop', { viewport: { width: 1280, height: 850 } }], ['a phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
      const ctx = await browser.newContext(Object.assign({ reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }, o)); await ctx.addCookies(A.cookieFor());
      let old = false; const saves = [], errors = [];
      await ctx.route('**/api/**', r => { const q = r.request(), u = new URL(q.url()); if (q.method() !== 'GET' && !(u.pathname === '/api/ai' && u.search === '?sample=1')) { saves.push(q.method() + ' ' + u.pathname); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }); }
        return u.pathname === '/api/data' && (old || !u.searchParams.has('sample')) ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(none) }) : r.continue(); });
      const page = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.on('pageerror', e => errors.push(String(e))); await p.goto(A.HOME); await loaded(p); return p; };
      const loaded = async p => { await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').offsetWidth); await p.waitForTimeout(250); };
      const shown = (p, q) => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.checkVisibility(); }, q), store = p => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(e => !/_last_active$/.test(e[0])).sort()));
      const p = await page(); await p.evaluate(() => { localStorage.setItem('theme', 'dark'); for (const a of ['roost', 'histak']) localStorage.setItem(a + '.tourSeen', '1'); applyTheme('dark'); });
      ok(await shown(p, '[data-sample="start"]') && !await shown(p, '#sampleBar'), `${at}: offered on the first page`); await p.waitForTimeout(400); const before = await store(p); saves.length = 0;
      await Promise.all([p.waitForEvent('load'), p.click('[data-sample="start"]')]); await loaded(p);
      eq(await p.evaluate(() => [SAMPLE.on, DATA.sample, DATA.statement_count, document.body.classList.contains('dark')]), [true, true, real.statement_count, true], `${at}: the whole app on the sample, in the agent's own theme`);
      ok(!await shown(p, '#firstRun') && await shown(p, '.view.active'), `${at}: the dashboard, not the first page`);
      const views = await p.evaluate(() => [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))), bare = [];
      for (const v of views) { await p.evaluate(x => gotoView(x), v); await p.waitForTimeout(20); if (!await p.evaluate(() => { const b = document.getElementById('sampleBar'), r = b.getBoundingClientRect(); return b.checkVisibility() && r.left >= 0 && r.right <= innerWidth + 1 && document.querySelectorAll('#sampleBar').length === 1; })) bare.push(v); }
      eq(bare, [], `${at}: every page says these are sample numbers`); ok(views.length > 40, `${at}: all ${views.length} of them`);
      // saves of every kind: answered on the page, never sent
      const said = await p.evaluate(async () => { const out = []; for (const [u, b] of [['/api/goals', { year: 2026, net: 5 }], ['/api/profile', { convention_level: 3 }], ['/api/upload', {}], ['/api/todos', { action: 'add' }]]) { const r = await fetch(u, { method: 'POST', body: JSON.stringify(b) }); out.push([r.status, (await r.json()).message]); } localStorage.setItem('kept.sample', 'x'); return { out, back: localStorage.getItem('kept.sample'), len: localStorage.length > 0 }; });
      eq(said.out.map(x => x[0]), [409, 409, 409, 409], `${at}: a save is turned down`); ok(said.out.every(x => /sample numbers, so nothing is saved/.test(x[1])), `${at}: and says why`); ok(said.back === 'x' && said.len, `${at}: the page still finds what it keeps`);
      await p.evaluate(() => { gotoView('goals'); }); await p.evaluate(() => { const i = document.querySelector('#view-goals input[type=number], #view-goals input'); if (i) i.value = '123456'; try { saveGoal(); } catch (e) { /* asks first */ } }); await p.waitForTimeout(300);
      await p.evaluate(() => { applyTheme('light'); }); await p.evaluate(() => loadData(true)); ok(await p.evaluate(() => DATA.sample), `${at}: Refresh stays in the sample`);
      // what the app finds by itself is the sample's too, and nothing of it goes to an AI
      const finds = require('../ai.js').anomalies(real).map(x => x.title || x.text || ''); await p.evaluate(() => loadInsights()); await p.waitForFunction(k => document.querySelectorAll('#aiAnoms .revrow').length === k, finds.length);
      ok(finds.length > 0 && !/Nothing unusual/.test(await p.locator('#aiAnoms').innerText()), `${at}: AI Insights shows the ${finds.length} things worth a look in the sample`); eq(await p.evaluate(async () => (await fetch('/api/ai', { method: 'POST', body: JSON.stringify({ mode: 'summary' }) })).status), 409, `${at}: no summary is asked for`);
      const files = []; p.on('download', d => files.push(d.suggestedFilename())); await p.evaluate(() => { const a = document.querySelector('a[href^="/api/export"]'); if (a) a.click(); }); await p.waitForTimeout(400); eq(files, [], `${at}: Export doesn't hand over an empty file as if it were the sample`);
      eq(saves, [], `${at}: nothing was sent`);
      // another tab is the agent's own; so is this one after "Use my own statements", which goes straight to adding them
      const other = await page(); eq(await other.evaluate(() => [SAMPLE.on, DATA.statement_count, !!document.getElementById('sampleBar')]), [false, 0, false], `${at}: another tab shows the agent's own book`);
      eq((await store(other)).replace('"theme","light"', '"theme","dark"'), before, `${at}: nothing was left behind in the browser but the theme they picked`); await other.close();
      await Promise.all([p.waitForEvent('load'), at === 'a phone' ? p.click('#sampleBar .btn') : p.evaluate(() => { openUpload(); })]); await loaded(p);
      eq(await p.evaluate(() => [SAMPLE.on, DATA.statement_count, !!document.getElementById('sampleBar')]), [false, 0, false], `${at}: and out again`); ok(await shown(p, '#uploadModal') && await shown(p, '#firstRun'), `${at}: to the box that adds statements`);
      await p.reload(); await loaded(p); ok(!await shown(p, '#uploadModal'), `${at}: once`);
      // a server that knows no sample answers with the agent's own book: the page leaves the sample instead of pretending
      old = true; await p.click('[data-sample="start"]'); await p.waitForFunction(() => typeof SAMPLE !== 'undefined' && !SAMPLE.on && typeof DATA !== 'undefined' && DATA && document.querySelector('#firstRun').offsetWidth); await p.waitForTimeout(400);
      eq(await p.evaluate(() => [SAMPLE.on, sessionStorage.getItem('sampleNumbers')]), [false, null], `${at}: an older server: back on the first page`);
      eq(errors, [], `${at}: no errors`); await ctx.close();
    }
    console.log(`sample: ${n} checks passed`);
  } finally { await browser.close(); }
  process.exit(0);
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
