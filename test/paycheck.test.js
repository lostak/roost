'use strict';
// A steady paycheck on Cash Flow (the block of that name, the same in Roost and HiStak): every figure found again by paying
// month after month from an account, what is typed and kept, and the card on a phone and a computer. Synthetic names.
// Run: node test/paycheck.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, near = (a, b, m) => ok(Math.abs(a - b) < .011, `${m || ''} ${a} / ${b}`);
const ROOT = path.join(__dirname, '..'), HISTAK = fs.existsSync(path.join(ROOT, 'app.js')), src = fs.readFileSync(path.join(ROOT, HISTAK ? 'app.js' : 'index.html'), 'utf8');
const block = /\/\/ =+ A STEADY PAYCHECK =+\n[\s\S]*?\/\/ =+ A STEADY PAYCHECK end =+/.exec(src)[0], fmt0 = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
const { psMonths, psFacts, psWords } = new Function('fmt0', 'document', block + '\nreturn {psMonths,psFacts,psWords};')(fmt0, { addEventListener() {} });

// which 12 months: the newest one counts once its statements are in (from the 25th), a month without pay is a month of nothing
const mk = (from, n, f) => Array.from({ length: n }, (_, i) => { const k = from + i; return { key: `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`, net: f(i) }; }), at = (y, m) => y * 12 + m - 1;
{ const l = mk(at(2025, 1), 20, i => 100 + i); // Jan 2025 to Aug 2026
  eq(psMonths(l, '2026-08-28').map(m => m.key).filter((x, i) => i % 11 === 0), ['2025-09', '2026-08']); eq(psMonths(l, '2026-08-24').map(m => m.key).filter((x, i) => i % 11 === 0), ['2025-08', '2026-07']); eq(psMonths(l, '2026-08-28').reduce((s, m) => s + m.net, 0), l.slice(8).reduce((s, m) => s + m.net, 0));
  eq(psMonths(l.filter(m => m.key !== '2026-02'), '2026-08-28')[5], { key: '2026-02', net: 0 }); eq(psMonths(l, '2026-01-30').map(m => m.key)[0], '2025-02');
  eq([psMonths(l.slice(8), '2026-08-28'), psMonths(l.slice(7), '2026-08-28').length, psMonths([], '2026-08-28'), psMonths(null, ''), psMonths(l, null)], [null, 12, null, null, null], 'the first month of all may be half a month, so it does not count'); }

// by hand: ten months of 1,000 and two of 4,000, nothing set aside. 18,000 a year is 1,500 a month
{ const net = [1000, 1000, 4000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 4000], F = psFacts(mk(at(2026, 1), 12, i => net[i]), 0, null, null);
  // after Feb 1,000 short; March puts 2,500 in (1,500 over); then 500 a month out: after Nov 1,500 - 4,000 = 2,500 short
  eq([F.avg, F.best, F.pay, F.need, F.low, F.end], [1500, 1500, 1500, 2500, 10, 2500]); eq(F.rows[10].left, 0, 'the account is just empty at its lowest'); ok(/\$2,500<\/b> in the account first\. It is at its lowest after November, and the months after/.test(psWords(F)));
  const G = psFacts(mk(at(2026, 1), 12, i => net[i]), 0, null, 1000); eq([G.short, G.safe], [1500, 1350], 'with 1,000: (1,000 + 14,000) / 11 months is 1,363, in steps of 25'); ok(/<b>\$1,000<\/b> is \$1,500 too little: it runs out by September\. With what you have, <b>\$1,350<\/b> a month lasts/.test(psWords(G)), psWords(G));
  const H = psFacts(mk(at(2026, 1), 12, i => net[i]), 0, null, 5000); eq([H.short, H.safe], [0, 1500]); ok(/is enough: the account never holds less than \$2,500, after November/.test(psWords(H)));
  const O = psFacts(mk(at(2026, 1), 12, i => net[i]), 0, 2000, null); eq([O.need, O.low], [8000, 10]); eq(O.end, 8000 - 6000, 'paying 500 over the average takes 6,000 out in a year');
  const E = psFacts(mk(at(2026, 1), 12, () => 1000), 100, null, null); eq([E.avg, E.best, E.need, E.low], [900, 900, 0, null]); ok(/empty account/.test(psWords(E))); eq(psFacts(mk(at(2026, 1), 12, () => 100), 200, null, null).rows, []); eq(psFacts(null, 0), null); }

// 400 made-up years: pay month by month, and the figures hold to the cent. One dollar less to begin with, and it runs out
let seed = 7919; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (let t = 0; t < 400; t++) {
  const net = Array.from({ length: 12 }, () => Math.round((rnd() < .2 ? 20000 : 6000) * rnd() * 100 - (rnd() < .1 ? 200000 : 0)) / 100), aside = Math.round(rnd() * 150000) / 100, pay = rnd() < .5 ? null : Math.round(rnd() * 8000), have = rnd() < .5 ? null : Math.round(rnd() * 20000), F = psFacts(mk(at(2026, 1 + t % 12), 12, i => net[i]), aside, pay, have);
  const avg = net.reduce((a, b) => a + b, 0) / 12 - aside; if (avg < 1) { eq(F.rows, []); continue; }
  const walk = (start, p) => { let left = start, low = Infinity, when = 0; net.forEach((v, i) => { left += v - aside - p; if (left < low - .004) { low = left; when = i; } }); return { left, low, when }; };
  near(F.avg, avg); ok(F.best <= avg && avg - F.best < 50.01 && F.pay === (pay || F.best)); const w = walk(F.need, F.pay); ok(w.low > -.02 && (F.need === 0 || w.low < .02), 'just enough'); if (F.need > 0) { eq(w.when, F.low); ok(walk(F.need - 1, F.pay).low < 0); }
  const h = walk(have == null ? F.need : have, F.pay); near(F.end, h.left, 'end'); near(Math.min(...F.rows.map(r => r.left)), h.low, 'lowest'); near(F.short, Math.max(0, F.need - (have || 0)));
  ok(F.safe === 0 || walk(have || 0, F.safe).low > -.02, 'the safe pay holds all year'); ok(F.safe <= avg && (avg - F.safe < 25.01 || F.safe < 25 || walk(have || 0, F.safe + 25.01).low < 0.02), 'and it is the most there is'); ok(!/undefined|NaN/.test(psWords(F)));
}

// Ask: the same figures
const A = require('../askbook.js'), SB = require('../samplebook.js'), { buildSummary } = require('../aggregate.js'), DAY = '2027-08-30', D = buildSummary(SB.movedTo(DAY).filter(r => !r.pending), SB.sampleConfig());
{ const F = psFacts(psMonths(D.monthly, D.runrate.last_date), 2000, null, null), q = (t, f) => A.ask(t, D, { today: DAY, paycheck: () => f }) || {};
  for (const t of ['how much should i pay myself', 'how much can i pay myself every month', 'what salary can i pay myself', 'steady paycheck', 'how do i pay myself the same every month', 'how much can i spend a month']) { const r = q(t, F); eq([r.kind, r.value, r.head, r.view], ['paycheck', F.best, `${fmt0(F.best)} a month`, 'cashflow'], t); eq(r.rows[0].v, fmt0(F.need)); eq(q(t, null).kind, 'unsure', t + ': nothing to say without a year'); }
  for (const t of ['how much do i need in savings', 'how big a cushion do i need', 'how do i get through slow months', 'how much should i have saved up for slow months']) { const r = q(t, F); eq([r.kind, r.value, r.head], ['cushion', F.need, fmt0(F.need)], t); }
  eq(q('how much do i need in savings', psFacts(psMonths(D.monthly, D.runrate.last_date), 2000, null, 0)).rows.pop().v, fmt0(F.need), 'still missing'); eq(q('how much should i set aside', F).kind === 'paycheck', false); eq(q('can i take a month off', F).kind, 'timeoff'); for (const t of ['what if i take a month off', 'what if i stop working for a month']) eq(q(t, F).value, q('can i take a month off', F).value, t); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`paycheck: ${n} checks passed (no browser here)`); return; }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [];
  for (const width of [1280, 390]) {
    const phone = width < 600, w = `${width}px: `, ctx = await br.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(), sent = []; p.on('pageerror', e => errs.push(String(e)));
    await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body: JSON.stringify(D) })); await p.route('**/api/profile*', x => { sent.push(x.request().postDataJSON()); return x.fulfill({ contentType: 'application/json', body: '{"status":"ok"}' }); });
    await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count); await p.evaluate(() => gotoView('cashflow')); await p.evaluate(() => scrollToSection('psCard')); await p.waitForFunction(() => { const t = document.querySelector('.ps-top'); return t && t.innerText.trim(); }); const txt = s => p.locator(s).innerText().then(t => t.replace(/\s+/g, ' '));
    const A0 = await p.evaluate(() => ({ ...psAside(), year: estYearTax(estPlanFor(yeYears().slice(-1)[0], isoToday())) })); near(A0.tax * 12, A0.year, 'the tax of the table above'); ok(A0.tax > 0); const aside = A0.tax + A0.costs, M = psMonths(D.monthly, D.runrate.last_date), F = psFacts(M, aside, null, null);
    const top = await txt('.ps-top'); ok([F.best, F.need, F.avg].every(v => top.includes(fmt0(v))), w + top); eq(await p.evaluate(() => charts.ps.data.datasets.map(d => d.data.length)), [12, 12]); eq(await p.evaluate(() => charts.ps.data.datasets[0].data), F.after); eq(sent.length, 0, 'drawing the card keeps nothing');
    await p.click('#psCard .ps-more summary'); await p.waitForFunction(() => { const r = document.querySelector('#psCard .ps-more tbody tr:nth-child(5)'); return r && r.innerText.trim(); }); eq(await p.locator('#psCard .ps-more tbody tr').count(), 12); const row = await txt('#psCard .ps-more tbody tr:nth-child(5)'); ok([M[4].net, F.rows[4].after, F.rows[4].left].every(v => row.includes(fmt0(v))), w + row); const hs = await p.locator('#psCard .ps-more tbody tr').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().height)).filter(Boolean)); ok(Math.max(...hs) - Math.min(...hs) <= 1, w + 'rows are equally tall ' + hs);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'nothing sticks out'); if (phone) ok(await p.locator('#psCard :is(input,summary)').evaluateAll(l => l.every(x => x.getBoundingClientRect().height >= 43.5)), 'big enough for a finger');
    // typed: the card follows at once, and both figures go to the server with the tax settings
    await p.fill('#psPay', '4200'); await p.press('#psPay', 'Enter'); await p.waitForFunction(() => /\$4,200/.test(document.querySelector('.ps-top').textContent)); const G = psFacts(M, aside, 4200, null); ok((await txt('.ps-top')).includes(fmt0(G.need)), w + 'the account needed for 4,200');
    await p.fill('#psHave', '900'); await p.locator('#psHave').blur(); const K = psFacts(M, aside, 4200, 900); await p.waitForFunction(t => document.querySelector('.ps-say').innerText === t, psWords(K).replace(/<[^>]+>/g, ''));
    await p.waitForFunction(() => DATA.tax && DATA.tax.config && DATA.tax.config.cushion === 900, null, { timeout: 5000 }); const s = Object.assign({}, ...sent.map(x => x.tax)); eq([s.payme, s.cushion], [4200, 900], w + 'sent'); eq(await p.evaluate(() => askNow('how much should i pay myself').value), 4200, w + 'Search says the same');
    await p.fill('#psPay', ''); await p.locator('#psPay').blur(); await p.waitForFunction(t => document.querySelector('.ps-top b').textContent === t, fmt0(F.best)); await p.waitForFunction(() => DATA.tax.config.payme === null); eq(sent[sent.length - 1].tax.payme, null, w + 'emptied: back to what the year allows');
    await p.evaluate(() => { DATA.monthly = DATA.monthly.slice(-6); renderCashflow(); }); ok(/needs a full year/.test(await txt('#psBody')) && await p.evaluate(() => !charts.ps && !askNow('steady paycheck') || askNow('steady paycheck').kind === 'unsure'), w + 'too early to say'); await ctx.close();
  }
  eq(errs, []); await br.close(); console.log(`paycheck: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
