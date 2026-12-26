'use strict';
// "What each source pays back" (Prospects): which source a cost was spent on, by its words or picked by hand; the money each
// source took and brought in, added up by hand here; then the real page and server at phone and desktop size.
// The same file in Roost and HiStak. Run: node test/sources.test.js        (SHOT=<folder> keeps pictures)
const assert = require('assert');
const path = require('path');
const Costs = require('../costs.js'), { buildProspects, applyAction: pq, SOURCES } = require('../prospects.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- which source ----
eq(Costs.SOURCES.map(x => [x.k, x.label]).sort(), Object.entries(SOURCES).sort(), 'the sources are the ones of Prospects');
for (const [g, t, want] of [['marketing', 'Facebook ads', 'online'], ['leads', 'Google leads', 'online'], ['marketing', 'Website hosting', 'online'], ['marketing', 'Postcards', 'mail'], ['leads', 'Turning 65 mailer', 't65'],
  ['marketing', 'Booth at the senior fair', 'event'], ['marketing', 'Facebook ad for the seminar', 'event'], ['leads', 'Live transfers', 'inbound'], ['marketing', 'Radio spot', 'inbound'], ['marketing', 'Thank you gift, referral', 'referral'],
  ['leads', 'Shared list', null], ['marketing', 'Business cards', null], ['meals', 'Dinner for the seminar', 'event'], ['office', 'Postcards printing', 'mail'], ['meals', 'Lunch with {c}', null],
  ['crm', 'Google Workspace', null], ['phone', 'Internet', null], ['gas', 'Gas to the seminar', null], ['other', 'Tv for the office', null]]) eq(Costs.sourceOf({ a: 5, g, t }), want, `${g}: ${t}`);
eq(Costs.sourceOf({ m: 12, t: 'the seminar' }), null, 'a drive is no cost of a source');
eq([Costs.sourceOf({ a: 5, g: 'leads', t: 'Facebook ads', l: 'mail' }), Costs.sourceOf({ a: 5, g: 'marketing', t: 'Facebook ads', l: '-' }), Costs.sourceOf({ a: 5, g: 'meals', t: 'Pizza', l: 'event' })], ['mail', null, 'event'], 'picked by hand it counts, whatever the words say');

// ---- saved ----
{
  const T = '2026-06-20'; let s = null; const act = o => { const r = Costs.applyAction(s, o, T); s = r.state; return r; };
  const a = act({ action: 'cost', date: '2026-03-02', amount: 90, kind: 'leads', text: 'Shared list', every: '1m' }).id, b = act({ action: 'cost', date: '2026-04-02', amount: 40, kind: 'marketing', text: 'Banner', source: 'event' }).id, d = act({ action: 'drive', miles: 4, where: 'the bank' }).id;
  eq(s.items[b].l, 'event', 'picked while logging it');
  const was = act({ action: 'source', ids: [a + '@2026-05-02', b], source: 'online' }).was; eq([s.items[a].l, s.items[b].l, Object.keys(s.items).length], ['online', 'online', 3], 'a cost that repeats is one: all its times, nothing split');
  act({ action: 'restore', items: was }); eq([s.items[a].l, s.items[b].l], [undefined, 'event'], 'Undo');
  act({ action: 'edit', id: b, amount: 45 }); eq(s.items[b].l, 'event', 'another change leaves it'); act({ action: 'edit', id: b, source: '' }); eq(s.items[b].l, undefined, 'cleared');
  for (const bad of [{ ids: [], source: 'mail' }, { ids: [d], source: 'mail' }, { ids: [a], source: 'moon' }, { ids: ['k99'], source: 'mail' }, { ids: ['constructor'], source: 'mail' }]) assert.throws(() => Costs.applyAction(s, Object.assign({ action: 'source' }, bad), T)), n++;
  eq(Costs.sanitizeState({ items: { k1: { d: T, a: 5, g: 'leads', t: 'x', l: '<b>' } } }).items.k1.l, undefined, 'nothing else is kept');
}

// ---- what a sale paid: the policies bought since, not the client's older ones ----
{
  const pol = (client, firstAdvance, net, more) => Object.assign({ client, carrier: 'Humana', family: 'Medicare Advantage', product: 'MA', firstAdvance, net }, more);
  const pols = [pol('SAMPLE, ANN', '2026-02-10', 400.1), pol('SAMPLE, ANN', '2026-05-01', -120.05), pol('EXAMPLE, BO', '2023-01-05', 900), pol('EXAMPLE, BO', '2026-03-01', 250), pol('DEMO, CY', '2026-04-01', -80)];
  let st = null; const add = (name, src, date, stage, o) => { const r = pq(st, Object.assign({ action: 'add', name, src, date }, o), date); st = r.state; if (stage) st = pq(st, { action: 'stage', id: r.id, stage, date: '2026-04-20', reason: 'price' }, '2026-04-20').state; return r.id; };
  add('Ann Sample', 'event', '2026-02-01', 'won'); const bo = add('Bo Example', 'event', '2026-02-20', 'won'); add('Cy Demo', 'mail', '2026-03-20', 'won'); add('Di Mock', 'mail', '2025-12-30', 'won'); add('Ed Mock', 'event', '2026-04-01', 'lost'); add('Flo Mock', 'online', '2026-04-02');
  add('Gus Mock', 'referral', '2025-11-02', 'lost');
  st = pq(st, { action: 'link', id: bo, client: 'EXAMPLE, BO' }, '2026-04-21').state;
  const P = buildProspects(st, pols, { today: '2026-06-20', asOf: '2026-06-15' }).people, made = Object.fromEntries(P.map(p => [p.name, p.made]));
  eq(made, { 'Ann Sample': 280.05, 'Bo Example': 250, 'Cy Demo': -80, 'Di Mock': null, 'Ed Mock': null, 'Flo Mock': null, 'Gus Mock': null }, 'what each has paid');

  const items = [['2026-01-10', 100.1, 'marketing', 'Library seminar room'], ['2026-02-10', 65.05, 'meals', 'Seminar dinner'], ['2026-03-03', 400, 'marketing', 'Postcards'], ['2025-12-01', 50, 'marketing', 'Postcards'], ['2026-05-01', 30, 'leads', 'Shared list'],
    ['2026-06-01', 30, 'leads', 'shared  list'], ['2026-06-02', 75, 'marketing', 'Banner'], ['2026-06-03', 20, 'marketing', 'Logo', '-'], ['2026-06-04', 12, 'office', 'Paper']].map(([d, a, g, t, l], i) => Object.assign({ id: 'k' + (i + 1), d, a, g, t }, l ? { l } : {})).concat({ id: 'k50', d: '2026-02-10', m: 30, t: 'the seminar' });
  const Y = Costs.perSource(P, items, { year: 2026, typed: { 2026: { leads: 1000, eo: 500 }, 2025: { marketing: 70 } } });
  const show = r => [r.src, r.spent, r.came, r.open, r.won, r.lost, r.waiting, r.paid, r.each, r.net];
  eq(Y.rows.map(show), [['event', 165.15, 3, 0, 2, 1, 0, 530.05, 82.58, 364.9], ['online', 0, 1, 1, 0, 0, 0, 0, null, 0], ['mail', 400, 1, 0, 1, 0, 0, -80, 400, -480]], '2026, the best first');
  ok(Math.abs(Y.rows[0].back - 530.05 / 165.15) < 1e-9 && Y.rows[1].back === null, 'times the money came back');
  eq(show(Object.assign({ src: 'all' }, Y.total)), ['all', 565.15, 5, 1, 3, 1, 0, 450.05, 188.38, -115.1], 'all of 2026');
  eq(Y.loose.map(l => [l.t, l.ids, l.n, l.amount]), [['Banner', ['k7'], 1, 75], ['Shared list', ['k5', 'k6'], 2, 60]], 'what is on no source is asked, the same thing once'); eq([Y.loose_total, Y.typed], [135, 1000], 'and what was typed for the year');
  const A = Costs.perSource(P, items, { typed: { 2026: { leads: 1000 }, 2025: { marketing: 70 } } });
  eq(A.rows.map(show), [['event', 165.15, 3, 0, 2, 1, 0, 530.05, 82.58, 364.9], ['referral', 0, 1, 0, 0, 1, 0, 0, null, 0], ['online', 0, 1, 1, 0, 0, 0, 0, null, 0], ['mail', 450, 2, 0, 2, 0, 1, -80, 225, -530]], 'every year'); eq(A.typed, 1070, 'every year typed');
  const E = Costs.perSource(null, null, null); eq([E.rows, E.loose, E.total.each, E.typed], [[], [], null, 0], 'nothing yet');
  for (const k of ['spent', 'paid', 'came', 'won', 'lost', 'open', 'waiting']) eq(Math.round(A.rows.reduce((s, r) => s + r[k], 0) * 100), Math.round(A.total[k] * 100), `the rows add up: ${k}`);
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`sources: ${n} checks passed, no browser`); return; }
  const { HOME, BOOK, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const browser = await chromium.launch();
  try {
    for (const [w, h, touch, dark] of [[360, 740, true, true], [1360, 900, false, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      if (dark) await p.evaluate(() => document.body.classList.add('dark'));
      await p.evaluate(() => { startTour = () => {}; gotoView('prospects'); }); ok(await p.isHidden('#spCard'), `${at}: nothing to show yet`);
      const post = (u, b) => p.evaluate(async ([u, b]) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.json(); }, [u, b]);
      for (const [name, src] of [['Nora Example', 'event'], ['Owen Example', 'mail']]) await post('/api/prospects', { action: 'add', name, src });
      await post('/api/costs', { action: 'cost', amount: 340.5, kind: 'marketing', text: 'Postcards' }); await post('/api/costs', { action: 'cost', amount: 99, kind: 'leads', text: 'Shared list' });
      await p.evaluate(() => pqReload()); await p.waitForFunction(() => document.querySelectorAll('.sp-row').length === 2);
      const rows = () => p.$$eval('.sp-row', l => l.map(r => r.innerText.replace(/\s+/g, ' ').trim()));
      eq(await rows(), ['Event or seminar 1 came in No cost logged · nothing paid back yet', 'Mailer Nothing back yet 1 came in $341 spent · nothing paid back yet'], `${at}: what is spent and who came`);
      ok(await p.isHidden('#spYear') && /\$341 spent, 2 came in, 0 won\. \$0 paid back so far/.test(await p.innerText('#spHint')), `${at}: in words`);
      // the one on no source is asked, answered here, and Undo asks again
      eq(await p.$$eval('.sp-ask b', l => l.map(b => b.textContent)), ['Shared list'], `${at}: asked where it belongs`);
      const fits = async m => ok(await p.evaluate(() => { const c = document.getElementById('spCard'), hs = q => new Set([...c.querySelectorAll(q)].map(r => Math.round(r.getBoundingClientRect().height))).size < 2;
        return document.documentElement.scrollWidth <= document.documentElement.clientWidth && c.scrollWidth <= c.clientWidth && hs('.sp-row') && hs('.sp-ask li') && [...c.querySelectorAll('button,select')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 44 - 0.5); }), `${at}: ${m}: fits, rows equal, room for a finger`);
      if (process.env.SHOT) await p.locator('#spCard').screenshot({ path: path.join(process.env.SHOT, `sources-${w}-asked.png`) });
      if (process.env.DBG) console.log(await p.evaluate(() => { const c = document.getElementById('spCard'); return JSON.stringify([document.documentElement.scrollWidth, c.scrollWidth, c.clientWidth, ...[...c.querySelectorAll('.sp-row,.sp-ask li,button,select')].map(r => [r.className || r.id, Math.round(r.getBoundingClientRect().height)])]); }));
      await fits('asked');
      await p.selectOption('.sp-ask select', 'event'); await p.waitForFunction(() => !document.querySelector('.sp-ask')); ok(/Event or seminar Nothing back yet 1 came in \$99 spent/.test((await rows()).join('|')), `${at}: it is on its source`);
      await p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Undo' && b.offsetParent).click()); await p.waitForFunction(() => document.querySelectorAll('.sp-ask li').length === 1); ok(true, `${at}: Undo`);
      // logged from here, with the source read from the words, and changed by hand
      await p.click('#spCard [data-co="new"]'); await p.fill('#coIn', 'dialer 40'); ok(await p.isHidden('#coSrcL'), `${at}: not asked for other costs`);
      await p.fill('#coIn', 'Facebook ads 200'); eq(await p.inputValue('#coSrc'), 'online', `${at}: read from the words`); await p.selectOption('#coSrc', 'event');
      if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `sources-${w}-sheet.png`) });
      ok(await p.evaluate(() => { const c = document.querySelector('#coBg .td-card'); return c.scrollWidth <= c.clientWidth; }), `${at}: the box fits`);
      await p.click('#coForm .td-save'); await p.waitForFunction(() => coData().items.some(x => x.a === 200)); eq(await p.evaluate(() => coData().items.find(x => x.a === 200).l), 'event', `${at}: kept as picked`);
      // a win that is on the statements: paid back is what the statements' own lines add up to
      const lines = BOOK.flatMap(r => r.items.map(x => Object.assign({ on: r.date }, x))), who = lines.map(x => x.client).find(c => lines.filter(x => x.client === c).length > 5 && lines.find(x => x.client === c).section === 'advances');
      const mine = lines.filter(x => x.client === who), first = mine.map(x => x.on).sort()[0], sum = Math.round(mine.reduce((t, x) => t + x.payable, 0) * 100) / 100;
      const id = (await post('/api/prospects', { action: 'add', name: 'Pat Example', src: 'event', date: first })).id; await post('/api/prospects', { action: 'stage', id, stage: 'won', date: first }); await post('/api/prospects', { action: 'link', id, client: who });
      await p.evaluate(() => pqReload()); await p.waitForFunction(() => /2 came in/.test((document.querySelector('.sp-row') || document.body).innerText));
      eq(await p.evaluate(() => pqData().people.find(x => x.name === 'Pat Example').made), sum, `${at}: ${mine.length} lines on the statements`);
      const usd = v => '$' + Math.round(v).toLocaleString('en-US'), best = (await rows())[0]; ok(sum > 1000 && best.includes(`2 came in · 1 won · $200 a sale`) && best.includes(`$200 spent · ${usd(sum)} paid back`) && best.includes('times back'), `${at}: ${best}`);
      await p.selectOption('#spYear', first.slice(0, 4)); eq((await rows()).length, 1, `${at}: one year`); ok((await rows())[0].includes(`All yours 1 came in · 1 won No cost logged · ${usd(sum)} paid back`), `${at}: ${(await rows())[0]}`); await p.selectOption('#spYear', '');
      await fits('with a win'); if (process.env.SHOT) await p.locator('#spCard').screenshot({ path: path.join(process.env.SHOT, `sources-${w}.png`) });
      eq(errors, [], `${at}: no errors`); if (touch) for (const x of await p.evaluate(() => pqData().people.map(x => x.id))) await post('/api/prospects', { action: 'delete', id: x });
      if (touch) for (const x of await p.evaluate(() => coData().items.map(x => x.id))) await post('/api/costs', { action: 'delete', id: x });
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`sources: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error('FAILED', e.message.slice(0, 900)); process.exit(1); });
