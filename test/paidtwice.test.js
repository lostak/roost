'use strict';
// An up-front commission that looks paid twice (paidtwice.js): what is asked about, and the many things that only look like it.
// Then the card on Carrier check in the real app, on a computer and a phone, and the answer in Search. The same file in both apps.
const assert = require('assert');
const { build, APART, LAST } = require('../paidtwice.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, ok = (v, m) => { assert.ok(v, m); n++; };
const line = (policy, section, payable, x) => ({ policy, section, payable, client: 'DEMO, ANA', carrier: 'Alpha Life', product: 'MED SUPP', ...x });
const st = (date, ...items) => ({ date, items }), fam = () => 'Med Supp';
const run = (recs, asOf = '2026-12-30') => build(recs, { asOf, family: fam });
const other = i => line('X' + i, 'advances', 100 + i, { client: 'SAMPLE, BOB' });   // the rest of the line: paid once
const rest = st('2026-05-01', ...Array.from({ length: 12 }, (_, i) => other(i)));

const one = run([rest, st('2026-09-02', line('P1', 'advances', 412.5)), st('2026-10-14', line('P1', 'advances', 412.5))]);
eq(one, { items: [{ client: 'DEMO, ANA', policy: 'P1', carrier: 'Alpha Life', product: 'MED SUPP', family: 'Med Supp', first: '2026-09-02', second: '2026-10-14', days: 42, amount: 412.5 }], total: 412.5 }, 'the same commission six weeks later');
const none = (recs, why, asOf) => eq(run([rest, ...recs], asOf).items, [], why);
const A = (d, x, p) => st(d, line(p || 'P1', 'advances', x));
none([A('2026-09-02', 412.5), A('2026-10-14', 412.4)], 'another amount is another payment');
none([A('2026-09-02', 412.5), A('2026-12-02', 412.5)], `more than ${APART} days apart`);
none([A('2025-01-08', 412.5), A('2026-01-07', 412.5)], 'the same plan enrolled anew a year later');
none([A('2026-09-02', 40), A('2026-10-02', 40), A('2026-11-02', 40)], 'paid month by month');
none([A('2026-09-02', 412.5), st('2026-09-30', line('P1', 'chargebacks', -412.5)), A('2026-10-14', 412.5)], 'taken back, then paid again');
none([A('2026-09-02', 412.5), A('2026-10-14', 412.5), st('2026-11-18', line('P1', 'chargebacks', -412.5))], 'taken back since');
none([A('2026-09-02', 12), A('2026-10-14', 12)], 'too little to write about');
none([A('2025-09-02', 412.5), A('2025-10-14', 412.5)], `more than ${LAST} days ago`);
none([A('2026-09-02', 412.5), { ...A('2026-10-14', 412.5), pending: true }], 'a statement that does not count yet');
none([A('2026-09-02', 412.5), A('2026-10-14', 412.5)], 'nothing of a later day', '2026-10-01');
none([st('2026-09-02', line('P1', 'commission', 20)), st('2026-10-02', line('P1', 'commission', 20))], 'a residual comes every month');
none([st('2026-09-02', line('', 'advances', 412.5)), st('2026-10-14', line('', 'advances', 412.5))], 'no policy number, no question');
none([st('2026-09-02', line('P1', 'advances', 412.5, { product: 'MISC' })), st('2026-10-14', line('P1', 'advances', 412.5, { product: 'MISC' }))], 'a fee or a bonus is no commission');
eq(run([rest, st('2026-09-02', line('P1', 'advances', 200), line('P1', 'advances', 212.5)), A('2026-10-14', 412.5)]).total, 412.5, 'two lines on one statement are one payment');
// a carrier that pays a line in two like parts
const parts = Array.from({ length: 4 }, (_, i) => ['2026-06-03', '2026-07-08'].map(d => st(d, line('H' + i, 'advances', 250 + i, { carrier: 'Halves Mutual' })))).flat();
eq(run([rest, ...parts]).items, [], 'paid in two parts on purpose: every policy of it is');
eq(run([rest, ...parts, A('2026-09-02', 412.5), A('2026-10-14', 412.5)]).items.map(x => x.policy), ['P1'], '... and another carrier is still asked about');
const two = run([rest, A('2026-09-02', 412.5), A('2026-10-14', 412.5), A('2026-10-07', 90.1, 'P2'), A('2026-11-04', 90.1, 'P2')]);
eq([two.items.map(x => x.policy), two.total], [['P2', 'P1'], 502.6], 'newest first, and the sum to the cent');
eq([build(null, {}), build([], { asOf: '2026-12-30' }), build([null, {}, { date: 'x', items: null }], { asOf: '2026-12-30' })].map(x => x.items.length), [0, 0, 0], 'nothing there');

// the sample book has none, and the app says so
const TODAY = (process.env.BOOK_TEST_DAY || new Date().toISOString()).slice(0, 10), sample = require('../samplebook.js').sample(TODAY), Ask = require('../askbook.js');
eq(sample.paidtwice, { items: [], total: 0 }, 'the sample book: nothing paid twice');
const P = sample.clients.list.flatMap(c => c.detail.map(p => ({ client: c.client, ...p }))).filter(p => p.status === 'Yes'), p0 = P[0], p1 = P.find(p => p.carrier !== p0.carrier);
const item = (p, amount, first, second) => ({ client: p.client, policy: p.policy, carrier: p.carrier, product: p.product, family: p.family, first, second, days: 30, amount });
const Y = +TODAY.slice(0, 4) - 1, with2 = { ...sample, paidtwice: { items: [item(p0, 412.5, `${Y}-10-07`, `${Y}-11-04`), item(p1, 90.1, `${Y}-08-05`, `${Y}-09-02`)], total: 502.6 } };
const ask = (q, D) => Ask.ask(q, D, { today: TODAY });
for (const q of ['Was I paid twice for anything?', 'did I get paid twice', 'duplicate payments', 'was anything paid twice', 'was I overpaid', 'did anyone pay me twice']) {
  const a = ask(q, with2), b = ask(q, sample); eq([a.kind, a.value, a.head, a.rows.length, a.view], ['paidtwice', 2, 'Maybe $502.60', 2, 'check'], q); eq([b.kind, b.value], ['paidtwice', 0], q + ' (none)'); ok(!/\$/.test(b.head + b.line), 'no sum where there is none'); }
for (const q of [`did ${p0.carrier} pay me twice`, `has ${p0.carrier} overpaid me`]) { const a = ask(q, with2); eq([a.kind, a.value, a.head], ['paidtwice', 1, 'Maybe $412.50'], q); ok(a.line.includes(p0.carrier), a.line); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log(`paidtwice: ${n} checks passed (pages skipped: no browser here)`); return; }
  const A = require('./fixtures/realapp.js'); await A.start(); const browser = await chromium.launch();
  try {
    for (const width of [390, 1280]) {
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor()); const p = await ctx.newPage(), bad = []; p.on('pageerror', e => bad.push(e.message));
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ sheet_names: [], year_folders: [], scan_log: [], failed: [], cached_count: 0, ...with2 }) }));
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const see = await p.evaluate(() => { gotoView('check'); const c = document.querySelector('#ptCard'); return { on: c.checkVisibility(), h: c.querySelector('h3').textContent, said: c.querySelector('p').textContent, rows: [...c.querySelectorAll('li')].map(l => l.innerText.replace(/\s+/g, ' ')), wide: c.scrollWidth - c.clientWidth, cut: [...c.querySelectorAll('b')].some(b => b.scrollWidth > b.clientWidth + 1), before: !!(c.compareDocumentPosition(document.querySelector('#chkCarriers')) & 4) }; });
      ok(see.on && see.before, `${width}: the card stands above the carriers`); eq([see.h, see.rows.length, see.wide <= 0, see.cut], ['Were these paid twice?', 2, true, false], `${width}: two rows that fit`);
      ok(see.said.includes('$502.60') && see.rows[0].includes('$412.50') && see.rows[0].includes(p0.policy), `${width}: ${JSON.stringify(see)}`);
      await p.click('#ptCard li a'); await p.waitForFunction(() => document.querySelector('.view.active').id === 'view-client');
      ok(await p.evaluate(() => /carrier check/i.test(document.querySelector('.view.active').innerText.slice(0, 400)) || /carrier check/i.test((document.querySelector('.view.active [class*=back]') || {}).innerText || '')), `${width}: Back from the client goes to Carrier check`);
      eq(await p.evaluate(() => { DATA.paidtwice = { items: [], total: 0 }; gotoView('check'); renderCheck(); return document.querySelector('#ptCard').hidden; }), true, `${width}: nothing found, no card`);
      eq(bad, [], `${width}: no error`); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`paidtwice: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
