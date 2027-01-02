'use strict';
// The search box, typed the way people type: a few words that are no question ("med supp clients", "kate demo policies", "best aep")
// get their answer, and "add a note to Kate Demo" or "open Kate Demo" gets Kate Demo. In the real page, with the sample book.
// The same in Roost and HiStak. Run: node test/shortwords.test.js
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const { buildSummary } = require('../aggregate.js'), S = require('../samplebook.js'), DAY = '2027-01-02';
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('shortwords: skipped (no browser)'); process.exit(0); }
  const H = require('./fixtures/realapp.js'); await H.start(); const br = await chromium.launch(), errs = [], D = buildSummary(S.movedTo(DAY).filter(r => !r.pending), { ...S.sampleConfig(), today: DAY }, { today: DAY }), body = JSON.stringify(D);
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'America/Denver', serviceWorkers: 'block', reducedMotion: 'reduce' }); await ctx.addCookies(H.cookieFor()); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message));
  await p.addInitScript(() => { for (const k of ['roost', 'histak']) localStorage.setItem(k + '.tourSeen', '1'); }); await p.clock.setFixedTime(new Date(DAY + 'T18:00:00Z')); await p.route('**/api/data*', x => x.fulfill({ contentType: 'application/json', body })); await p.goto(H.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
  await p.click('.cmdk-trigger'); const top = async q => { await p.fill('#cmdkInput', q); return p.evaluate(q => { const r = cmdkResults(q).filter(x => !x.sec).slice(0, 6), shown = document.querySelectorAll('#cmdkList .cmdk-item').length; return { shown, l: r.map(x => x.type === 'ask' ? ['ask', x.a.kind, x.a.head, x.a.client || null] : x.type === 'client' ? ['client', x.c.client] : [x.type, x.label || '']) }; }, q); };
  const has = (fam, k) => D.clients.list.filter(c => c.detail.some(d => (d.status === 'Yes' || d.unpaid) && d[k || 'family'] === fam)).length;
  // a few words with an answer
  for (const [q, kind, head] of [['med supp clients', 'clients', `${has('Med Supp')} clients`], ['clients with med supp', 'clients', `${has('Med Supp')} clients`], ['humana clients', 'clients', `${has('Humana', 'carrier')} clients`], ['kate demo policies', 'policies', `${D.clients.list.find(c => c.client === 'DEMO, KATE').detail.filter(d => d.status === 'Yes' || d.unpaid).length} active policies`], ['best aep', 'bestseason', null], ['year to date', 'money', null]]) { const r = (await top(q)); eq(r.l[0].slice(0, 2), ['ask', kind], `${q}: ${JSON.stringify(r.l[0])}`); if (head) eq(r.l[0][2], head, q); ok(r.shown > 0, q); }
  // a few words that only look like somebody's: one's own words come before an answer, except for "… clients" and "… policies"
  for (const q of ['dental clients', 'plan g clients', 'clients by state', 'med supp policies']) eq((await top(q)).l[0][0], 'ask', q); eq((await top('heart doctor')).l[0][0], 'note'); eq((await top('dental calls')).l[0], ['note', (await top('dental calls')).l[0][1]]);
  for (const [q, w] of [['what do i do today', 'what should i do today'], ['what do i need to do this week', 'what should i do this week'], ['next tax deadline', 'when is my next tax payment'], ['spouses', 'which clients are couples']]) { const a = (await top(q)).l[0]; eq(a[0], 'ask', q); eq(a, (await top(w)).l[0], q); }
  // something to do for somebody: their page
  for (const q of ['add a note to Kate Demo', 'log a call with Kate Demo', 'open kate demo', 'new note for kate demo']) eq((await top(q)).l[0], ['client', 'DEMO, KATE'], q);
  for (const [q, c] of [['call Bob Sample', 'SAMPLE, BOB'], ['text Alice Demo', 'DEMO, ALICE']]) { const r = await top(q); eq([r.l[0][1], r.l[0][3], r.l[1]], ['phone', c, ['client', c]], q + ': the number, then the client'); }
  { const r = await top('show Kate Demo'); eq([r.l[0][1], r.l[1]], ['policies', ['client', 'DEMO, KATE']], 'what they have, then the client'); }
  // what worked before still does: a page by its name, a client, something to add, a question
  for (const [q, l] of [['carrier check', 'Carrier Check'], ['pay calendar', 'Pay Calendar'], ['turning 65', 'Turning 65'], ['keep in touch', 'Keep in Touch'], ['call lists', 'Call Lists'], ['chargeback watch', 'Chargeback Watch']]) eq((await top(q)).l[0], ['view', l], q);
  eq((await top('kate demo')).l[0], ['client', 'DEMO, KATE']); ok(/Call Bob Sample/.test(JSON.stringify((await top('call Bob Sample Friday at 2')).l[0])), 'a to-do with a day is still a to-do'); eq((await top('how many clients have med supp')).l[0].slice(0, 2), ['ask', 'clients']);
  eq(errs, []); await br.close(); console.log(`shortwords: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
