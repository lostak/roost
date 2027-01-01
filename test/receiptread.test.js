'use strict';
// A photo of a receipt fills in the place, the total, the day and the kind (receiptread.js, the page block "the receipt,
// read", vendor/ocr-7.0.0). First what the words mean, on made-up receipts (fixtures/receipt-cases.json); then the real page
// with the real reader on pictures of paper: straight, tilted under a shadow, held sideways, a receipt in euros, no receipt
// at all. What is typed always wins, and nothing leaves the device. The same file in Roost and HiStak.
// Run: node test/receiptread.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('../receiptread.js');
const { today, cases } = require('./fixtures/receipt-cases.json');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

for (const c of cases) { const got = R.read(c.lines, today); for (const k of Object.keys(c.want)) eq(got[k], c.want[k], `${c.name}: ${k}`); }

// amounts on a line
const am = s => R.amounts(s).map(a => a.v);
eq([am('Total $1,234.56'), am('1.234,56'), am('8.0%'), am('11.482 GAL @ 2.899'), am('-5.00 coupon'), am('12.00-'), am('12/22/26 07:55'), am('4242.4242')], [[1234.56], [1234.56], [], [], [-5], [-12], [], []], 'amounts have two decimals');

// words to rows: the amount far right belongs to the name on its left, on a tilted photo too
{ const at = (t, x, y, w) => ({ t, x0: x, y0: y + x * 0.06, x1: x + w, y1: y + x * 0.06 + 20 });
  const paper = [at('Subtotal', 20, 100, 90), at('29.90', 520, 100, 60), at('Total', 20, 130, 60), at('$32.54', 510, 130, 70)];
  eq(R.rows(paper, 0.06), ['Subtotal  29.90', 'Total  $32.54'], 'the tilt is taken out'); ok(R.rows(paper, 0).join('|') !== 'Subtotal  29.90|Total  $32.54', '... without it the rows come apart');
  eq(R.rows([{ t: 'T', x0: 0, y0: 0, x1: 10, y1: 20 }, { t: 'otal', x0: 10.5, y0: 0, x1: 40, y1: 20 }, { t: 'due', x0: 46, y0: 0, x1: 70, y1: 20 }], 0, true), ['Total due'], 'a word a PDF holds in pieces is one word');
  eq(R.rows([], 0), [], 'no words, no rows'); eq(R.fromBlocks(null), [], 'nothing read'); }
// the light evened out: print in the shadow is as dark as print in the light
{ const w = 200, h = 120, g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = (x % 20 < 3 && y % 12 < 6 ? 0.3 : 1) * (240 - x * 0.8);
  const e = R.even(g, w, h); ok(e[0] < 40 && e[180] < 40 && e[10] > 225 && e[190] > 225, 'print is dark and paper is white on both sides'); }
// a second look fills only what is missing
eq(R.fill({ amount: null, date: '2026-12-01', place: 'A', text: 'A', kind: null }, { amount: 5, sure: true, cur: 'USD', date: '2026-12-02', place: 'B', text: 'B', kind: 'meals' }), { amount: 5, sure: true, cur: 'USD', date: '2026-12-01', place: 'A', text: 'A', kind: 'meals', time: undefined }, 'the first look stands');

// ---- the page, with the real reader ----
const PAPER = {
  cafe: [['BLUE SPRUCE CAFE', '1200 Test Ave, Denver CO', '', 'Server: Kim', 'DAY  12:41 PM', '', '2 Turkey Sandwich    21.90', '1 Iced Tea            3.25', '1 Latte               4.75', '', 'Subtotal             29.90', 'Tax                   2.64', 'Total               $32.54', '', 'VISA **********4242', 'Thank you, come again!'], 'Lunch at Blue Spruce Cafe', '32.54', 'meals'],
  euro: [['Zum Beispielwirt', 'Beispielgasse 7, 1010 Wien', '', 'DAY  19:32', '', 'Schnitzel            18,90', 'Suppe                 6,50', '', 'Summe EUR            25,40', 'MwSt 10%              2,31'], 'Zum Beispielwirt', '', ''],
};
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`receiptread: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start();
  const browser = await chromium.launch(), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  try {
    const cam = await browser.newPage({ viewport: { width: 1000, height: 1300 } });
    const photo = async (lines, turn, shade) => { const side = Math.abs(turn) === 90;
      await cam.setContent(`<body style="margin:0;background:#5b4a3c;overflow:hidden"><div style="position:absolute;left:180px;top:${side ? 330 : 140}px;width:600px;padding:40px 34px;background:#fbfaf6;color:#2b2b2b;transform:rotate(${turn}deg);filter:blur(.4px);font:30px monospace;white-space:pre;line-height:1.45">${lines.map(esc).join('\n')}</div>${shade ? '<div style="position:absolute;inset:0;background:linear-gradient(115deg,rgba(0,0,0,.5),rgba(0,0,0,0) 60%)"></div>' : ''}</body>`);
      return cam.screenshot({ type: 'jpeg', quality: 75 }); };
    for (const [w, h, touch] of [[360, 740, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = [], out = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      p.on('request', r => { if (!r.url().startsWith(new URL(HOME).origin) && !/^(?:blob|data):/.test(r.url()) || /\/api\/receipt/.test(r.url())) out.push(r.url()); });
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const [d, us, eu] = await p.evaluate(() => { startTour = () => {}; gotoView('expenses'); const t = Date.parse(isoToday() + 'T00:00:00Z') - 3 * 864e5, i = new Date(t).toISOString().slice(0, 10), [y, m, x] = i.split('-'); return [i, `${m}/${x}/${y}`, `${x}.${m}.${y}`]; });
      const open = () => p.click('#coBox [data-co="new"]'), shut = () => p.evaluate(() => coClose());
      const pick = buffer => p.setInputFiles('#coFile', { name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer }), done = () => p.waitForFunction(() => CO && CO.photo && !CO.photo.making && !CO.photo.reading);
      const says = () => p.evaluate(() => [document.getElementById('coIn').value, document.getElementById('coNum').value, document.getElementById('coDate').value, document.getElementById('coKind').value, document.querySelector('#coShot span').textContent]);
      const [cafe, name, sum, kind] = PAPER.cafe, page = (l, day) => l.map(x => x.replace('DAY', day));

      // its picture is all a cost takes
      await open(); await pick(await photo(page(cafe, us), 2, true)); await p.waitForFunction(() => /Reading the receipt/.test(document.querySelector('#coShot span').textContent)); n++; await done();
      eq(await says(), [name, sum, d, kind, 'Read from the photo. Is it right?'], `${at}: tilted, half in the shade: place, total, day and kind`);
      eq(out, [], `${at}: nothing went anywhere to read it`);
      if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `receiptread-${w}.png`) });
      ok(await p.evaluate(() => { const c = document.querySelector('#coBg .td-card'); return c.scrollWidth <= c.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; }), `${at}: it fits`);
      await p.click('#coForm .td-save'); await p.waitForFunction(() => !document.getElementById('coBg'));
      eq(await p.evaluate(() => { const x = coData().items[0]; return [x.t, x.a, x.d, x.g, x.r, !!x.f]; }), [name, 32.54, d, kind, 1, true], `${at}: logged as read, with its photo`);

      // held sideways; what is typed wins; the photo taken off takes what it said with it
      if (touch) { await open(); await pick(await photo(page(cafe, us), 90)); await done(); eq((await says()).slice(0, 3), [name, sum, d], `${at}: held sideways`); await shut(); }
      await open(); await p.fill('#coIn', 'Client lunch $30 today'); await pick(await photo(page(cafe, us), 0)); await done();
      eq((await says()).slice(0, 2).concat((await says())[4]), ['Client lunch $30 today', '30', 'The receipt says $32.54'], `${at}: what is typed stays, and the difference is said`); ok((await says())[2] !== d, `${at}: the typed day stays`);
      await p.fill('#coIn', 'Client lunch'); eq((await says()).slice(1, 3), [sum, d], `${at}: what isn't typed comes from the photo`);
      await p.click('[data-co="unshot"]'); eq(await p.inputValue('#coNum'), '', `${at}: taken off, its total goes too`); await shut();

      // euros aren't dollars; no receipt on the picture: it is still kept, and nothing is made up
      await open(); await pick(await photo(page(PAPER.euro[0], eu), 0)); await done(); const e = await says();
      eq([e[1], e[2], e[4]], ['', d, 'The receipt says 25.40 EUR. What was it in dollars?'], `${at}: euros are asked for in dollars`); ok(/Beispielwirt$/.test(e[0]), `${at}: the place is read (${e[0]})`); await shut();
      if (touch) { await open(); await pick(await photo(['', '', ''], 0)); await done(); eq((await says()).slice(0, 2).concat((await says())[4]), ['', '', 'The receipt is with it'], `${at}: a picture with no words on it`); await shut(); }

      // Log it pressed while it reads: it waits for the total, then shows it instead of saving what nobody saw
      await open(); const soon = p.waitForFunction(() => { if (!(CO && CO.photo && (CO.photo.making || CO.photo.reading))) return false; document.querySelector('#coForm .td-save').click(); return true; }, null, { polling: 5 });   // from inside the page: on a busy machine a click from outside can come after it has read
      await pick(await photo(page(cafe, us), 0)); await soon; await done(); await p.waitForTimeout(100); eq((await says()).slice(0, 2), [name, sum], `${at}: Log it waits for the total and shows it`); await shut();
      await p.evaluate(async () => { for (const x of [...coData().items]) await fetch('/api/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id: x.id }) }); });
      eq(errors, [], `${at}: no errors on the page`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`receiptread: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
