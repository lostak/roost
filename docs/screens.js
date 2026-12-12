'use strict';
// Renders README screenshots from the synthetic demo book (docs/demo-data.js). No real data.
// Needs Playwright (not a Roost dependency). Chart.js is loaded from CHARTJS (a local chart.umd.js) when set,
// otherwise from the CDN as usual: CHARTJS=/path/chart.umd.js node docs/screens.js [view,view]
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { summary } = require('./demo-data.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const data = JSON.stringify(summary());
const VIEWS = (process.argv[2] || 'welcome,overview,carriers,value,month,check,search').split(',');

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('http://roost.demo/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/' ) return r.fulfill({ contentType: 'text/html', body: html });
    if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: data });
    return r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  if (process.env.CHARTJS) await p.route(/chart\.umd/, r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(process.env.CHARTJS, 'utf8') }));
  await p.addInitScript(() => localStorage.setItem('roost.tourSeen', '1'));
  await p.goto('http://roost.demo/');
  await p.waitForSelector('#content', { state: 'visible' });
  for (const v of VIEWS) {
    if (v === 'search') {
      // Client search as it looks on the phone: one tap on Search, a misspelled name, the matches.
      await p.setViewportSize({ width: 390, height: 700 });
      await p.evaluate(() => gotoView('overview'));
      await p.click('.cmdk-trigger'); await p.waitForTimeout(150);
      await p.keyboard.type('smaple'); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(__dirname, 'screenshot-search.png') });
      await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1360, height: 860 });
      console.log('saved', v);
      continue;
    }
    await p.evaluate(v => gotoView(v), v);
    await p.waitForTimeout(700);
    await p.screenshot({ path: path.join(__dirname, `screenshot-${v}.png`) });
    console.log('saved', v);
  }
  if (errs.length) console.log('page errors:', errs);
  await b.close();
})();
