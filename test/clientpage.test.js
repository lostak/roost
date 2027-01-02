'use strict';
// A client's page with the demo book: what is coming up first (every figure worked out again here from the book), the
// actions used now and then behind "⋯" on a phone, two lines to a policy, and a history that starts with the newest.
// The same file in Roost and HiStak. Run: node test/clientpage.test.js
const assert = require('assert'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const usd = x => '$' + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], day = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('clientpage: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), browser = await chromium.launch();
  const open = async (width, big) => {
    const ctx = await browser.newContext({ viewport: { width, height: 840 }, isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(now) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    return p;
  };
  const go = async (p, name) => { await p.evaluate(c => openClient(c), name); await p.waitForTimeout(300); };
  const list = now.clients.list, cw = (now.cbwatch && now.cbwatch.items) || [], chk = now.carrier_check.carriers.flatMap(k => k.items || []), dps = ((now.disputes && now.disputes.items) || []).filter(i => i.open), trouble = i => i.kind === 'likely' || i.kind === 'check';
  const rows = p => p.evaluate(() => [...document.querySelectorAll('#cliHistNext > .cn')].map(d => { const t = s => d.querySelector(s).textContent; return { k: d.className.replace('cn cn-', ''), t: t('.cn-w b'), w: t('.cn-w small'), a: t('.cn-a b'), s: t('.cn-a small'), d: [...d.querySelectorAll('.cn-d p')].map(e => e.textContent), h: d.offsetHeight, go: (d.querySelector('[data-cn]') || { dataset: {} }).dataset.cn || '' }; }));

  // ---- what is coming up: each client's rows against the book ----
  const p = await open(1280), of = (l, c) => l.filter(i => i.client === c.client);
  let sums = 0, dues = 0, anns = 0;
  for (const c of list) {
    const R = await p.evaluate(c => JSON.parse(JSON.stringify(cnRows(c).map(({ k, t, a, s, d, go }) => ({ k, t, a, s, d, go }))).replace(/\u00a0/g, ' ')), c.client), open = of(cw, c).filter(i => !trouble(i)), due = of(cw, c).filter(trouble).length + of(chk, c).length + of(dps, c).length;
    eq(R.filter(r => r.k === 'due').length, due, 'a line for each dispute, likely chargeback and residual to check'); dues += due;
    const cb = R.filter(r => r.k === 'cb'); eq(cb.length, open.length ? 1 : 0, 'the open chargeback windows are one line');
    if (open.length) { const cents = open.reduce((s, i) => s + Math.round(i.at_risk * 100), 0), last = open.map(i => i.safe_on).sort().pop(); eq(cb[0].a, usd(cents / 100), 'what could still come back, added up'); eq(cb[0].d.length, open.length, 'each policy is in it');
      for (const i of open) ok(cb[0].d.some(d => d.includes(usd(i.at_risk)) && d.includes(day(i.safe_on)) && d.includes(i.why)), 'with its own amount, day and reason'); if (open.length > 1) sums++; else eq(cb[0].s, `until ${day(last)}`, 'one policy: its day'); }
    anns += R.filter(r => r.k === 'ann').length; eq(R.filter(r => r.k === 'anu').length, now.annuities.items.filter(x => x.client === c.client).length, 'a line for each annuity'); const kinds = R.map(r => ['due', 'cb', 'anu', 'ann'].indexOf(r.k)); eq(kinds, [...kinds].sort(), 'what needs doing first, then the windows, the annuities, then the anniversaries');
  }
  ok(sums >= 1 && dues >= 3 && anns >= 5, `the demo book has all of them: ${sums}, ${dues}, ${anns}`);

  // ---- a client with many policies, on a computer and on phones ----
  const big = list.filter(c => c.policies >= 5 && of(cw, c).filter(i => !trouble(i)).length > 1).sort((a, b) => b.policies - a.policies)[0], dp = dps[0], chkOne = chk[0];
  for (const width of [1280, 390, 360]) {
    const q = width === 1280 ? p : await open(width), phone = width < 640, most = phone ? 6 : 20; await go(q, big.client);
    const R = await rows(q); eq(new Set(R.map(r => r.h)).size, 1, `${width}px: the lines are all as tall: ${R.map(r => r.h)}`); ok(R[0].h <= 62, 'and low');
    const P = await q.evaluate(() => { const V = document.querySelector('#view-client'), top = s => { const e = V.querySelector(s); return e && e.offsetHeight ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }, E = s => [...V.querySelectorAll(s)].filter(e => e.offsetHeight);
      return { order: ['.kpis', '#cliDetailFuCard', '#cliNextCard', '#cliDetailTable', '#cliDetailRef .card', '#cliHistCard'].map(top).filter(x => x != null), tall: V.offsetHeight, wide: document.documentElement.scrollWidth - innerWidth, cross: !!top('#cliDetailCross'), fuCross: !!V.querySelector('#cliDetailFu .fu-item [class*="cross"], #cliDetailFu .k-cross_sell') || /cross-sell/i.test((V.querySelector('#cliDetailFu') || {}).textContent || ''),
        btns: E('.cli-bar button').filter(b => !b.closest('.cli-f:not(.none)')).map(b => b.id || b.textContent), cards: E('#cliDetailTable tbody tr').map(r => [r.offsetHeight, [...r.cells].filter(c => c.offsetHeight).map(c => c.dataset.label || 'Policy')]), hist: E('#cliHist .hist-row').map(r => [r.offsetHeight, r.querySelector('.hist-amt').textContent]), yrs: E('#cliHist .hist-row.yr').map(r => (r.querySelector('.hist-when').offsetHeight ? r.querySelector('.hist-when b').textContent : (/^(?:[A-Z][a-z]+ \d+(?:, \d{4})? \u2013 )?[A-Z][a-z]+ \d+, (\d{4}) /.exec(r.querySelector('.hist-d').textContent) || [])[1])), more: E('#cliHistAll').map(b => b.textContent) }; });
    eq(P.order, [...P.order].sort((a, b) => a - b), `${width}px: figures, follow-ups, what is coming up, policies, household, history`); ok(P.wide <= 0, 'nothing wider than the screen'); if (P.fuCross) eq(P.cross, false, 'the cross-sell idea is said once');
    // the actions: what isn't there yet is a button; on a phone the rest waits behind the dots
    const all = ['+ To-do', '+ Appointment', await q.textContent('#cliLs [data-ls=labels]'), await q.textContent('#cliCosts button')];
    if (phone) { ok(P.btns.includes('cliMore') && P.btns.length <= 5 && !P.btns.includes(all[2]), `a phone starts with a few: ${P.btns}`); await q.click('#cliMore');
      const on = await q.evaluate(() => [[...document.querySelectorAll('.cli-bar button')].filter(b => b.offsetHeight).map(b => b.textContent), document.getElementById('cliMore').getAttribute('aria-expanded'), document.getElementById('cliMore').getAttribute('aria-label')]); ok(all.every(x => on[0].includes(x)), `the dots show all of them: ${on[0]}`); eq(on.slice(1), ['true', 'Fewer actions'], 'and say so');
      await go(q, big.client); eq(await q.getAttribute('#cliMore', 'aria-expanded'), 'false', 'the next client starts folded'); }
    else ok(all.every(x => P.btns.includes(x)) && !P.btns.includes('cliMore'), `a computer shows them all: ${P.btns}`);
    // policies: two lines on a phone, every field behind the dots
    eq(P.cards.length, big.detail.length, 'every policy'); eq(new Set(P.cards.map(c => c[0])).size, 1, 'of one height');
    if (phone) { ok(P.cards[0][0] <= 72, `a policy takes two lines: ${P.cards[0][0]}px`); eq(P.cards[0][1].sort(), ['Line', 'Net', 'Policy', 'Status', P.cards[0][1].find(x => x === 'Carrier') || 'Policy'].sort(), 'its number, carrier, line, status and net');
      await q.click('#cliDetailTable .card-more'); ok(await q.evaluate(() => [...document.querySelector('#cliDetailTable tbody tr').cells].every(c => c.offsetHeight || c.classList.contains('mc-empty'))), 'the dots open the rest'); eq(await q.evaluate(() => _hist.pol), null, 'without picking the policy'); }
    // history: the newest first, the year at its first entry, and all of it on a tap
    const ev = big.history.slice().reverse(), money = e => e.a == null ? '' : (e.a > 0 ? '+' : e.a < 0 ? '-' : '') + usd(Math.abs(e.a)), cut = ev.length > most + 2;
    eq(P.hist.map(h => h[1]), (cut ? ev.slice(0, most) : ev).map(money), `${width}px: the newest ${most}`); eq(new Set(P.hist.map(h => h[0])).size, 1, 'rows of one height'); ok(P.hist[0][0] <= (phone ? 72 : 60), `and low: ${P.hist[0][0]}px`); eq(P.more, cut ? [`Show all ${ev.length}`] : [], 'and how many there are');
    const years = l => [...new Set(l.map(e => String(e.e || e.d).slice(0, 4)))]; eq(P.yrs, years(cut ? ev.slice(0, most) : ev), 'each year once');
    if (cut) { await q.click('#cliHistAll'); eq(await q.evaluate(() => [document.querySelectorAll('#cliHist .hist-row').length, document.getElementById('cliHistMore').hidden, [...document.querySelectorAll('#cliHist .hist-row')].indexOf(document.activeElement)]), [ev.length, true, most], 'Show all: the whole of it, and the keyboard goes on where it stopped'); }
    if (phone) ok(P.tall < 3750, `the page is ${P.tall}px (it was over 6,000; since January 2027 their calls and notes are on it too)`);
    // one policy's history, and back to all
    await q.evaluate(() => { const r = document.querySelector('#cliDetailTable tbody tr:nth-child(2)'); r.click(); }); const pol = big.detail[1].policy; eq(await q.evaluate(() => [_hist.pol, document.querySelectorAll('#cliHist .hist-row').length]), [pol, ev.filter(e => e.p === pol).length], 'a tap on a policy shows its own history'); ok((await rows(q)).length === R.length, 'what is coming up stays whole');
    // no name or policy in what this card writes
    ok(await q.evaluate(c => ![...document.querySelectorAll('#cliNextCard,#cliNextCard *')].some(e => [...e.attributes].some(a => a.value.toUpperCase().includes(c.split(',')[0].toUpperCase()))), big.client), 'no name in an attribute');
    // where each line goes
    if (chkOne) { await go(q, chkOne.client); await q.click('#cliHistNext .cn-due:has([data-cn=check]) summary'); await q.click('#cliHistNext [open] [data-cn=check]'); eq(await q.evaluate(() => document.querySelector('.view.active').id), 'view-check', 'a residual to check opens Carrier check'); }
    if (dp) { await go(q, dp.client); await q.click('#cliHistNext .cn-due:has([data-cn=disputes]) summary'); await q.click('#cliHistNext [open] [data-cn=disputes]'); eq(await q.evaluate(() => document.querySelector('.view.active').id), 'view-disputes', 'a dispute opens Disputes'); }
    await go(q, big.client); await q.click('#cliHistNext .cn-cb summary'); await q.click('#cliHistNext [open] [data-cn=watch]'); eq(await q.evaluate(() => document.querySelector('.view.active').id), 'view-watch', 'the windows open Chargeback watch');
    // a client with nothing coming up has no empty card
    const calm = await q.evaluate(() => (DATA.clients.list.find(c => !cnRows(c.client).length) || {}).client); if (calm) { await go(q, calm); eq(await q.evaluate(() => [document.getElementById('cliNextCard').offsetHeight, document.getElementById('cliHistNext').textContent]), [0, ''], 'nothing coming up: no card'); }
  }
  { // drawn again while it is read (something was saved, newer data is in): same place, same button; another client starts at the top
    const q = await open(390), two = [...list].sort((a, b) => b.policies - a.policies).slice(0, 2).map(c => c.client); await go(q, two[0]);
    await q.evaluate(() => { window.scrollTo(0, 600); document.querySelector('#cliReach [data-pp="open"]').focus({ preventScroll: true }); applyRoute(); }); await q.waitForTimeout(300);
    eq(await q.evaluate(() => [Math.round(scrollY), document.activeElement.dataset.pp]), [600, 'open'], 'a page drawn again keeps its place and the button in use');
    await go(q, two[1]); eq(await q.evaluate(() => Math.round(scrollY)), 0, 'the next client starts at the top');
  }
  // what there is gets a box, what there isn't a button
  const b = await p.evaluate(() => { const out = []; for (const id of ['cliSoa', 'cliCosts']) { const e = document.getElementById(id); out.push(e.classList.contains('none'), !!e.querySelector('button')); } return out; }); eq([b[1], b[3]], [true, true], 'a scope and a drive can always be logged here');
  await browser.close(); console.log(`clientpage: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
