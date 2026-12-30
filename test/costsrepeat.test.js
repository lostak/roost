// Costs that repeat ("dialer $89 every month"): the days they fall on, what a change to one of them changes, and the box
// and the list on Expenses on a phone and a computer. The same file in Roost and HiStak.
const assert = require('assert');
const C = require('../costs.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- costs that repeat: saved once, counted on each of their days ----
{
  const T = '2026-12-26', P = (t, o) => { const r = C.parse(t, Object.assign({ today: T }, o)); return [r.every, r.date, r.amount, r.kind, r.text]; };
  for (const [t, want] of [
    ['dialer $89 every month', ['1m', T, 89, 'crm', 'Dialer']],
    ['zoom 16.50/mo', ['1m', T, 16.5, 'crm', 'Zoom']],
    ['zoom 16.50 / month', ['1m', T, 16.5, 'crm', 'Zoom']],
    ['E&O $540 every year on Mar 3', ['1y', '2026-03-03', 540, 'eo', 'E&O']],
    ['$49 a month crm since March', ['1m', '2026-03-01', 49, 'crm', 'Crm']],
    ['internet 80 monthly on the 5th', ['1m', '2026-12-05', 80, 'phone', 'Internet']],
    ['coffee from Blue Spruce $5 every friday', ['1w', '2026-12-25', 5, 'meals', 'Coffee from Blue Spruce']],
    ['leads $250 every 2 weeks starting Dec 1', ['2w', '2026-12-01', 250, 'leads', 'Leads']],
    ['leads $250 every other tuesday', ['2w', '2026-12-22', 250, 'leads', 'Leads']],
    ['rent $400 quarterly', ['3m', T, 400, 'office', 'Rent']],
    ['rent $400 every month starting Jan 5', ['1m', '2027-01-05', 400, 'office', 'Rent']],
    ['rent $400 every month since Jan 5', ['1m', '2026-01-05', 400, 'office', 'Rent']],
    ['rent $400 every month starting last week', null],
    ['$1,249 a year dialer pro', ['1y', T, 1249, 'crm', 'Dialer pro']],
    ['89 dialer every 3 months', ['3m', T, 89, 'crm', 'Dialer']],
    ['89 dialer every six months', ['6m', T, 89, 'crm', 'Dialer']],
    ['89 dialer every 40 months', [null, T, 89, 'crm', 'Dialer every 40 months']],
    ['lunch with a friend 38.50', [null, T, 38.5, 'meals', 'Lunch with a friend']],
    ['12 a week ago lunch', null],
  ]) { const got = P(t); if (want) eq(got, want, t); else if (/ago/.test(t)) eq(got.slice(0, 3), [null, '2026-12-19', 12], t); else eq(got[0], '1m', t); }
  eq(C.parse('34 miles to the bank every week', { today: T }).miles, 34, 'a drive is one drive');

  let st = null; const act = (o, t) => { const r = C.applyAction(st, o, t || T); st = r.state; return r; }, look = t => C.buildCosts(st, [], { today: t || T }), said = t => look(t).items.map(x => `${x.id} ${x.d} ${x.a}`);
  act({ action: 'cost', date: '2026-08-31', amount: 89, kind: 'crm', text: 'Dialer', every: '1m' });
  eq(said(), ['k1@2026-11-30 2026-11-30 89', 'k1@2026-10-31 2026-10-31 89', 'k1@2026-09-30 2026-09-30 89', 'k1 2026-08-31 89'], 'the 31st, or the last day of a shorter month');
  eq(look().repeats.map(x => [x.id, x.d]), [['k1@2026-12-31', '2026-12-31']], 'the next one');
  eq(said('2027-03-01').slice(0, 4).map(x => x.slice(3, 13)), ['2027-02-28', '2027-01-31', '2026-12-31', '2026-11-30'], 'and on, with nothing saved on the day');
  eq([look().years[2026].spent, look('2027-03-01').years[2026].spent, look('2027-03-01').years[2027].spent], [356, 445, 178], 'each year has its own');
  eq(C.costRows(look().items, 2026, () => '').slice(1).map(x => x[4]), [89, 89, 89, 89, 356], 'each time is a line of the list for the tax form');
  eq(look('2026-08-01').items.length, 0, 'none before it starts');

  // a new price from one of them on: what was before stays; the last day of the month stays the last day
  const before = JSON.stringify(st), r = act({ action: 'edit', id: 'k1@2026-11-30', date: '2026-11-30', amount: 99, kind: 'crm', text: 'Dialer' });
  eq(said('2027-02-01'), ['k2@2027-01-31 2027-01-31 99', 'k2@2026-12-31 2026-12-31 99', 'k2 2026-11-30 99', 'k1@2026-10-31 2026-10-31 89', 'k1@2026-09-30 2026-09-30 89', 'k1 2026-08-31 89'], 'a new price from November on');
  act({ action: 'restore', items: r.was }); eq(JSON.stringify(Object.assign({}, st, { n: 2 })), before, 'Undo puts back both');
  act({ action: 'edit', id: 'k1@2026-11-30', date: '2026-10-15', amount: 99 }); eq(said('2027-01-01').map(x => x.split(' ').slice(1)), [['2026-12-15', '99'], ['2026-11-15', '99'], ['2026-10-15', '99'], ['2026-09-30', '89'], ['2026-08-31', '89']], 'moved to the 15th from October on: no day counted twice');
  act({ action: 'restore', items: Object.assign({ [Object.keys(st.items)[1]]: null }, r.was) });
  // only one of them
  const one = act({ action: 'edit', id: 'k1@2026-10-31', only: true, amount: 45 });
  eq(said(), ['k1@2026-11-30 2026-11-30 89', `${one.id} 2026-10-31 45`, 'k1@2026-09-30 2026-09-30 89', 'k1 2026-08-31 89'], 'only October');
  ok(!st.items[one.id].e, 'and it is one cost');
  act({ action: 'restore', items: one.was }); eq(said().length, 4, 'Undo');
  const gone = act({ action: 'delete', id: 'k1', only: true }); eq(said().map(x => x.slice(3, 13)), ['2026-11-30', '2026-10-31', '2026-09-30'], 'the first one left out');
  eq(look().items.length, 3, 'three left');
  act({ action: 'edit', id: 'k1@2026-09-30', amount: 80 }); eq(said('2027-01-01').map(x => x.split(' ').slice(1)), [['2026-12-31', '80'], ['2026-11-30', '80'], ['2026-10-31', '80'], ['2026-09-30', '80']], 'all that are left, still on the last day');
  act({ action: 'restore', items: gone.was }); eq(said().length, 4, 'and back');
  const next = act({ action: 'delete', id: 'k1@2026-12-31', only: true }); eq(look().repeats[0].d, '2027-01-31', 'the next one skipped'); act({ action: 'restore', items: next.was });
  assert.throws(() => C.applyAction(st, { action: 'edit', id: 'k1@2026-12-31', only: true, amount: 5 }, T), /hasn’t come yet/); n++;
  act({ action: 'edit', id: 'k1@2026-12-31', amount: 120 }); eq([look().repeats.map(x => x.a), look().years[2026].spent], [[120], 356], 'a new price from the next one on'); act({ action: 'delete', id: Object.keys(st.items)[1] }); act({ action: 'restore', items: next.was });
  const stop = act({ action: 'stop', id: 'k1@2026-10-31' }); eq([said('2027-06-01').length, look().repeats], [4, undefined], 'stopped: what was logged stays'); act({ action: 'restore', items: stop.was });
  act({ action: 'delete', id: 'k1@2026-10-31' }); eq(said('2027-06-01').length, 2, 'deleted from October on');
  act({ action: 'delete', id: 'k1' }); eq(st.items, {}, 'all of it');

  // photo, receipts, start later, wrong ids
  act({ action: 'cost', date: '2026-10-05', amount: 89, kind: 'crm', text: 'Dialer', every: '1m', photo: 'a'.repeat(16), receipt: true });
  const its = look().items; eq(its.map(x => !!x.f), its.map((x, i) => i === its.length - 1 && !!x.f), 'a photo is of one receipt');
  st = null; act({ action: 'cost', date: '2027-01-05', amount: 400, kind: 'office', text: 'Rent', every: '1m' }); eq([look().items.length, look().repeats[0].d, look('2027-02-06').items.length], [0, '2027-01-05', 2], 'starts later');
  assert.throws(() => C.applyAction(null, { action: 'cost', date: '2027-01-05', amount: 400, kind: 'office', text: 'Rent' }, T), /hasn’t come yet/); n++;
  for (const id of ['k9', 'k1@2027-01-06', 'k1@2026-12-05', '__proto__', 'k1@x', 'k1@2027-02-30']) { assert.throws(() => C.applyAction(st, { action: 'delete', id }, T), /entry/); n++; }
  assert.throws(() => C.applyAction(st, { action: 'cost', amount: 1, kind: 'crm', text: 'x', every: '1d' }, T), /how often/); n++;
  assert.throws(() => C.applyAction(null, { action: 'restore', items: { constructor: {} } }, T), /entry/); n++;
  eq(C.repeating(look().repeats, { drive: false, cid: null, text: 'rent' }).id, 'k1', 'typed again by hand: it already logs itself');
  eq([C.aMonth({ a: 120, e: '1y' }), C.aMonth({ a: 30, e: '3m' }), Math.round(C.aMonth({ a: 10, e: '1w' }) * 100) / 100], [10, 10, 43.48], 'what it comes to in a month');
  // every start and every rhythm: the days are those of the calendar, one after the other, however it is cut
  for (const e of ['1w', '2w', '1m', '2m', '3m', '6m', '1y']) for (const d of ['2024-01-31', '2024-02-29', '2025-03-15', '2025-12-31']) {
    const days = C.daysOf({ d, e }, T), every = Number(e.slice(0, -1)), u = e.slice(-1), day = Number(d.slice(8));
    days.forEach((x, k) => { const b = new Date(d + 'T00:00:00Z'); let w; if (u === 'w') w = new Date(+b + k * every * 7 * 864e5); else { const m = b.getUTCMonth() + k * every * (u === 'y' ? 12 : 1), last = new Date(Date.UTC(b.getUTCFullYear(), m + 1, 0)).getUTCDate(); w = new Date(Date.UTC(b.getUTCFullYear(), m, Math.min(day, last))); } if (x !== w.toISOString().slice(0, 10)) assert.fail(`${e} from ${d}: ${x}`); });
    n++;
    if (days.length < 3) continue; const s0 = C.applyAction(null, { action: 'cost', date: d, amount: 10, kind: 'crm', text: 'x', every: e }, T).state, cut = days[Math.min(days.length - 1, 1)], s1 = C.applyAction(s0, { action: 'edit', id: 'k1@' + cut, amount: 11 }, T).state;
    eq(C.buildCosts(s1, [], { today: '2027-12-31' }).items.map(x => x.d).reverse(), C.daysOf({ d, e }, '2027-12-31'), `${e} from ${d}: cut in two, the same days`);
  }
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`repeating costs: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start();
  const browser = await chromium.launch();
  try {
    for (const [w, h, touch] of [[360, 760, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const T = await p.evaluate(() => { startTour = () => {}; gotoView('expenses'); return isoToday(); }), Y = T.slice(0, 4);
      const plus = k => new Date(Date.parse(T + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10), day = d => p.evaluate(x => coFrom(x), d);
      const text = q => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.offsetParent).map(e => e.innerText.replace(/\s+/g, ' ').trim()), q), closed = () => p.waitForFunction(() => !document.getElementById('coBg'));
      const toast = t => p.waitForFunction(x => [...document.querySelectorAll('body *')].some(e => !e.children.length && e.textContent === x && e.offsetParent !== null), t).then(() => n++);
      const undo = async () => { await p.evaluate(() => { [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Undo' && b.offsetParent !== null).pop().click(); }); await toast('Undone.'); };
      const log = () => p.evaluate(() => coData().items.map(x => [x.d, x.a]));
      const press = q => p.click(q), save = async () => { await press('#coForm .td-save'); await closed(); };
      const open = d => p.evaluate(x => coOpen({ id: coData().items.find(i => i.d === x).id }), d);
      const fits = async m => ok(await p.evaluate(() => { const c = document.querySelector('#coBg .td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...c.querySelectorAll('.btn,.td-in,.td-more input,.td-more select')].filter(b => b.offsetParent).every(b => { const q = b.getBoundingClientRect(); return q.height >= 43.9 && q.left >= r.left && q.right <= r.right && b.scrollWidth <= b.clientWidth + 1; }); }), `${at}: ${m} fits`);
      const wk = [0, -7, -14, -21].map(plus);

      // typed: what it will log is said before it does
      await press('#coBox [data-co="new"]'); await p.fill('#coIn', `dialer $20 every week since ${wk[3].slice(5).replace('-', '/')}`);
      eq(await text('#coRead'), [`$20.00 · CRM / software · every week from ${await day(wk[3])} 4 so far, $80.00 in all. After that it logs itself, next ${await day(plus(7))}.`], `${at}: what it read`);
      eq([await p.inputValue('#coRep'), await p.inputValue('#coDate')], ['1w', wk[3]], `${at}: and in the fields`); await fits('the box');
      await save(); await toast('Logged: $20.00, CRM / software, every week.');
      eq(await log(), wk.map(d => [d, 20]), `${at}: all four are in the log`);
      eq((await text('#coBox .co-list .co-row')).filter(t => /Dialer/.test(t)).length, wk.filter(d => d.startsWith(Y)).length, `${at}: and in the list`);
      ok((await text('#coBox .co-row'))[0].startsWith('Dialer Today · CRM / software · every week'), `${at}: ${(await text('#coBox .co-row'))[0]}`);
      eq(await p.evaluate(y => coTogether(y).total, Number(Y)), 20 * wk.filter(d => d.startsWith(Y)).length, `${at}: and in the year's total`);
      // the same again by hand
      await press('#coBox [data-co="new"]'); await p.fill('#coIn', 'dialer 20'); ok((await text('#coRead'))[0].endsWith(`Dialer already logs itself every week: $20.00, next ${await day(plus(7))}.`), `${at}: ${await text('#coRead')}`);
      await p.fill('#coIn', '3 miles to the bank every week'); ok(/this is one drive/.test((await text('#coRead'))[0]), `${at}: a drive doesn't repeat`); eq(await p.isVisible('#coRep'), false, `${at}: nor is it offered`); await p.keyboard.press('Escape');

      // a new price from one of them on, only one of them, one left out, and Undo each time
      await open(wk[1]); eq(await text('#coBg [data-scope].on'), ['From this one on'], `${at}: which ones`); eq(await p.evaluate(() => document.activeElement.id), touch ? 'coTitle' : 'coIn', `${at}: on a phone the whole box, not the keyboard over it`); await fits('changing one'); await p.fill('#coNum', '25'); await save();
      eq(await log(), [[wk[0], 25], [wk[1], 25], [wk[2], 20], [wk[3], 20]], `${at}: from there on`); await undo(); eq(await log(), wk.map(d => [d, 20]), `${at}: Undo`);
      await open(wk[1]); await press('#coBg [data-scope="one"]'); eq([await p.isVisible('#coRep'), await text('#coDel')], [false, ['Delete this one']], `${at}: only this one`); await p.fill('#coNum', '25'); await save();
      eq(await log(), [[wk[0], 20], [wk[1], 25], [wk[2], 20], [wk[3], 20]], `${at}: only that one`); await undo();
      await open(wk[2]); await p.check('#coRec'); eq(await text('#coBg [data-scope].on'), ['Only this one'], `${at}: a receipt is for one of them`); await save(); eq(await p.evaluate(() => coData().items.map(x => !!x.r)), [false, false, true, false], `${at}: that one has it`); await undo();
      await open(wk[2]); await press('#coBg [data-scope="one"]'); await press('#coDel'); await closed(); eq(await log(), [[wk[0], 20], [wk[1], 20], [wk[3], 20]], `${at}: one left out`); await undo();
      await open(wk[1]); eq(await text('#coDel'), ['Delete from here on'], `${at}: says what goes`); await press('#coDel'); await closed(); eq([await log(), await p.evaluate(() => coAuto().length)], [[[wk[2], 20], [wk[3], 20]], 0], `${at}: from there on`); await undo();

      // what's still to come: skip one, a new price from then on, no more
      eq((await text('#coBox .co-need'))[0], `1 cost logs itself, $${(20 * 365.25 / 12 / 7).toFixed(2)} a month. Show`, `${at}: how many and how much`);
      await press('#coBox [data-co="auto"]'); eq(await text('.co-autos .co-row'), [`Dialer Next ${await day(plus(7))} · CRM / software · every week $20.00`], `${at}: the next one`);
      await press('.co-autos .co-row'); eq([await text('#coDel'), await text('#coBg [data-scope]'), await p.isVisible('#coRec')], [['Skip this one'], [], false], `${at}: one that is still to come`); await fits('the next one');
      await press('#coDel'); await closed(); ok((await text('.co-autos .co-row'))[0].startsWith(`Dialer Next ${await day(plus(14))}`), `${at}: skipped`); await undo();
      await press('.co-autos .co-row'); await p.fill('#coNum', '30'); await save(); eq([await log(), (await text('.co-autos .co-row'))[0].slice(-6)], [wk.map(d => [d, 20]), '$30.00'], `${at}: from then on`); await undo();
      await press('.co-autos .co-row'); await press('#coBg [data-co="end"]'); await closed(); eq([await log(), await p.$('#coBox [data-co="auto"]')], [wk.map(d => [d, 20]), null], `${at}: no more, and what was logged stays`); await undo();
      await press('#coBox [data-co="auto"]');

      // picked instead of typed, starting later; and one that was there already
      await press('#coBox [data-co="new"]'); await p.fill('#coIn', 'rent $400'); await p.selectOption('#coRep', '1m'); await p.fill('#coDate', plus(10)); eq(await text('#coRead'), [`$400.00 · Office & postage · every month from ${await day(plus(10))} It logs itself from then on.`], `${at}: starts later`);
      await save(); eq([(await log()).length, await p.evaluate(() => coAuto().map(x => x.t))], [4, ['Dialer', 'Rent']], `${at}: not logged yet`); await undo();
      await press('#coBox [data-co="new"]'); await p.fill('#coIn', 'Zed CRM $49'); await save(); await p.evaluate(() => coOpen({ id: coData().items.find(x => x.a === 49).id })); await p.selectOption('#coRep', '1y'); await save();
      eq(await p.evaluate(() => coAuto().map(x => [x.a, x.e]).pop()), [49, '1y'], `${at}: made to repeat afterwards`);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${at}: nothing sticks out`);
      await p.evaluate(async () => { for (const id of new Set([...coData().items, ...coAuto()].map(x => x.id.split('@')[0]))) await fetch('/api/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id }) }); });
      eq(errors, [], `${at}: no errors on the page`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`repeating costs: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
