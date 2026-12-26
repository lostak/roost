'use strict';
// Your year's story: every number on it worked out by hand here from a small made-up book, and in the real app: each page
// fits a phone and a desktop, the keys, a swipe, Back and Home's line work, and the picture has no client and no money in it
// unless it's asked for. The same file in Roost and HiStak. Run: node test/yearstory.test.js   (SHOT=<folder> keeps pictures)
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a === undefined ? a : JSON.parse(JSON.stringify(a)), b, m); n++; };
const src = ['app.js', 'index.html'].map(f => path.join(__dirname, '..', f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))
  .map(t => (t.match(/\/\/ =+ YOUR YEAR =+\n[\s\S]*?\/\/ =+ YOUR YEAR end =+/) || [])[0]).find(Boolean);
const doc = { addEventListener() {} }, W = vm.createContext({ document: doc, window: doc, fmt0: x => (x < 0 ? '-' : '') + '$' + Math.round(Math.abs(x)).toLocaleString('en-US'), fmtDate: d => d, esc: x => String(x).replace(/</g, '&lt;') });
vm.runInContext(src + '\nthis.B=ysBuild;this.P=ysPages;this.Yr=ysYear;this.F=ysFacts;', W);

// one statement a month from January 2025; 2026 pays residual 100 more each month than 2025 did, and writes one policy more
const series = [];
for (let m = 1; m <= 12; m++) { const mm = String(m).padStart(2, '0');
  series.push({ date: `2025-${mm}-10`, year: 2025, enrollments: m, advances: 100 * m, residual: 50 * m, chargebacks: 0, net: 150 * m });
  if (m <= 11) series.push({ date: `2026-${mm}-12`, year: 2026, enrollments: m === 10 ? 20 : 2, advances: 200, residual: 50 * m + 100, chargebacks: m === 6 ? -90 : 0, net: 300 + 50 * m - (m === 6 ? 90 : 0) }); }
const D = { series: series.slice().reverse(), new_by_carrier: [{ carrier: 'Small <Co>', 2026: 550 }, { carrier: 'Big Co', 2026: 1650, 2025: 1 }, { carrier: 'Old Co', 2025: 900 }],
  lists: { people: [{ s: '2026-02-12', on: true }, { s: '2026-07-12', on: false }, { s: '2025-01-10', on: true }, { s: null, on: true }] },
  todos: { calls: { list: [...Array(3)].map(() => '2511200900r').concat([...Array(12)].map(() => '2611230900r'), [...Array(8)].map(() => '2611240900n'), ['2611250900a']) } } };
{
  const Y = W.B(D, '2026-12-26', 2026);
  eq([Y.statements, Y.first, Y.last, Y.done], [11, '2026-01-12', '2026-11-12', false]);
  eq([Y.policies.n, Y.policies.before, Y.policies.best], [40, 66, { month: 'October', n: 20 }], '10 x 2 + 20; 1 to 11 the year before, by Nov 12');
  eq([Y.pay.net, Y.pay.advances, Y.pay.residual, Y.pay.back, Y.pay.before], [6510, 2200, 4400, -90, 9900], '11 x 300 + 50 x 66 - 90; 150 x 66');
  eq([Y.pay.best, Y.pay.bars.length], [{ month: 'November', n: 850 }, 12]);
  eq([Y.book.month, Y.book.before, Y.book.from, Y.book.to], [600, 500, 'September', 'November'], 'November is whole by December: (550 + 600 + 650) / 3, and 450, 500, 550 a year before');
  eq(Y.carriers, [{ n: 'Big Co', v: 1650, share: 75 }, { n: 'Small <Co>', v: 550, share: 25 }]); eq(Y.people, { fresh: 2, now: 3 }, 'the one there from the first statement on is not new');
  eq(Y.calls, { made: 21, reached: 13, appts: 1, since: '2026-11-23' });
  const P = W.P(Y); eq(P.map(p => p.k), ['start', 'policies', 'pay', 'book', 'carriers', 'people', 'calls', 'end']);
  eq([P[1].say[0], P[2].say[0], P[3].say[1]], ['<b>39% less</b> than by the same day in 2025.', '<b>34% less</b> than by the same day in 2025.', 'A year before it was $500: <b>$100 a month more</b>.']);
  ok(!/<Co>/.test(P[4].art) && /Small &lt;Co>/.test(P[4].art), 'a carrier’s name is text'); eq(P[2].say[1], '$2,200 from new policies, $4,400 from the ones you already had, and $90 taken back.');
  eq(W.F(Y, false), [['40', 'policies written'], ['2', 'new clients'], ['3', 'people looked after'], ['21', 'calls made'], ['October', 'best month']]);
  eq(W.F(Y, true).map(f => f[0]), ['40', '$6,510', '$600', '2', '3']); ok(!JSON.stringify(W.F(Y, false)).includes('$'), 'no money in it unless asked');
  eq(W.B(D, '2026-11-20', 2026).book.to, 'October', 'a month still running is left out');
  const J = W.B(D, '2027-01-05', 2026); eq([J.done, J.policies.before, J.book.to], [true, 78, 'December'], 'the year is over: against all of 2025');
  const F = W.B(D, '2026-12-26', 2025); eq([F.policies.n, F.policies.before, F.pay.before, F.book.before], [78, null, null, null], 'nothing to hold the first year against'); ok(!/than|year before/.test(W.P(F).map(p => p.say.join(' ')).join(' ')), 'and nothing is said about it');
  eq([W.B(D, '2026-12-26', 2024), W.B({}, '2026-12-26', 2026), W.B(null, '2026-12-26', 2026)], [null, null, null], 'no statements, no story');
  eq([W.Yr('2027-01-31'), W.Yr('2027-02-01'), W.Yr('2026-12-15')], [2026, 2027, 2026], 'in January it is the year that just ended');
  const one = W.B({ series: [series[0]] }, '2025-02-01', 2025); eq([one.book, W.P(one).map(p => p.k)], [null, ['start', 'policies', 'pay', 'end']], 'one statement'); eq(W.P(one)[1].unit, 'policy written');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`yearstory: ${n} checks passed, no browser`); return; }
  const { HOME, BOOK, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch(), LAST = BOOK.map(r => String(r.date)).sort().pop(), YEAR = LAST.slice(0, 4);
  try {
    for (const [w, h, touch, dark] of [[360, 740, true, true], [844, 390, true, false], [1360, 900, false, false]]) {
      const px = `${w}x${h}`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && /Content Security/.test(m.text())) errs.push(m.text()); });
      await p.clock.setFixedTime(new Date(`${YEAR}-12-28T15:00:00Z`));
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); if (dark) await p.evaluate(() => document.body.classList.add('dark'));
      const go = p.locator('#welYear'); ok(await go.isVisible(), `${px}: Home says it's there`); eq(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${px}: Home is no wider than the screen`); eq((await go.innerText()).includes(`Your ${YEAR} so far`), true); await go.click();
      const names = await p.evaluate(() => DATA.lists.people.map(x => x.client)); ok(names.length > 10);
      const kinds = await p.evaluate(() => YS.P.map(x => x.k)); ok(kinds.length >= 6, `${px}: ${kinds}`);
      for (let i = 0; i < kinds.length; i++) {
        await p.waitForTimeout(650); const see = await p.evaluate(() => { const b = document.getElementById('ysBg'), r = b.querySelector('.ys-foot').getBoundingClientRect(), big = b.querySelector('.ys-big').getBoundingClientRect(); return { over: b.scrollWidth - b.clientWidth, foot: r.bottom <= innerHeight + 1 || b.scrollHeight > b.clientHeight, big: big.left >= 0 && big.right <= innerWidth, text: b.innerText, small: [...b.querySelectorAll('button')].filter(x => x.getClientRects().length && x.getBoundingClientRect().height < 44).length }; });
        eq([see.over, see.foot, see.big, see.small], [0, true, true, 0], `${px}: ${kinds[i]} fits`); ok(!/NaN|undefined|null|Infinity/.test(see.text), see.text); ok(!names.some(x => see.text.includes(x)), 'no client on it');
        if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `year-${px}-${i}-${kinds[i]}.png`) });
        if (i < kinds.length - 1) { if (i % 2) await p.keyboard.press('ArrowRight'); else await p.locator('[data-ys="next"]').click(); }
      }
      eq(await p.evaluate(() => YS.i), kinds.length - 1, 'the last page'); await p.keyboard.press('ArrowRight'); eq(await p.evaluate(() => YS.i), kinds.length - 1, 'and there it ends');
      for (const money of [false, true]) {
        if (money) await p.locator('#ysMoney').check(); const [d] = await Promise.all([p.waitForEvent('download'), p.locator('[data-ys="pic"]').click()]); eq(d.suggestedFilename(), `my-${YEAR}.png`);
        const f = fs.readFileSync(await d.path()); eq([f.toString('latin1', 1, 4), f.readUInt32BE(16), f.readUInt32BE(20)], ['PNG', 1080, 1350]); if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, `year-${px}-pic${money ? '-money' : ''}.png`), f);
      }
      if (touch) { await p.evaluate(() => { const t = (type, x) => document.getElementById('ysPage').dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchstart' ? [new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 })] : [], changedTouches: [new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 })] })); t('touchstart', 100); t('touchend', 260); }); eq(await p.evaluate(() => YS.i), kinds.length - 2, 'a swipe goes back'); }
      await p.evaluate(() => history.back()); await p.waitForTimeout(200); eq([await p.locator('#ysBg').count(), await p.evaluate(() => document.querySelector('.view.active').id)], [0, 'view-welcome'], 'Back closes it');
      await p.evaluate(() => gotoView('yearend')); await p.locator('#yeStoryBtn').click(); eq(await p.locator('.ys-big').innerText(), String(await p.evaluate(() => _yeYear)), 'the year picked on the Year-end page'); await p.locator('[data-ys="close"]').first().click(); eq(await p.locator('#ysBg').count(), 0);
      await p.clock.setFixedTime(new Date(`${YEAR}-10-02T15:00:00Z`)); eq(await p.evaluate(() => { ysHome(); return document.getElementById('welYear').hidden; }), true, 'Home says nothing about it in October');
      eq(errs, []); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`yearstory: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
