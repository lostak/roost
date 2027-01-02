'use strict';
// A new agent's book: only the newest statements are in, and most of what pays residual was sold before the first of them.
// The book's own figures (policies in force, residual a year, book value, renewals) have to come out about the same from
// the last few statements as from all of them, no page may say what those statements can't show, and the Clients page
// shows the people behind it too, from what they pay since. The same file in Roost and HiStak.
// Run: node test/smallbook.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, near = (a, b, by, m) => ok(Math.abs(a - b) <= by, `${m} (${a}, ${b})`);
const Ask = require('../askbook.js'), { buildSummary } = require('../aggregate.js'), { buildScorecard } = require('../scorecard.js');
const demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
const recs = demo.recs.filter(r => !r.pending).sort((a, b) => (a.date < b.date ? -1 : 1)), last = recs[recs.length - 1].date, ms = d => Date.parse(d + 'T00:00:00Z');
const newest = k => recs.slice(-k), of = k => buildSummary(newest(k), {}), $0 = x => '$' + Math.round(x).toLocaleString('en-US');

// counted here from the statements themselves: who was paid residual in the last two months, and which sales are on them
const seen = k => { const sold = new Set(), back = new Set(newest(k).flatMap(r => (r.items || []).filter(it => it.section === 'chargebacks').map(it => it.policy))), paid = new Map(), names = new Set();
  for (const r of newest(k)) for (const it of r.items || []) { if (it.section === 'advances') { sold.add(it.policy); names.add(it.client); } if (it.section === 'commission' && it.policy && it.product !== 'MISC' && (ms(last) - ms(r.date)) / 864e5 <= 62) paid.set(it.policy, it.client); }
  const before = [...paid].filter(([p]) => !sold.has(p) && !back.has(p)); return { sold, paid, before, lines: newest(k).flatMap(r => (r.items || []).filter(it => it.section === 'commission' && it.policy)), people: new Set(before.map(([, c]) => c).filter(c => !names.has(c))) }; };
// Whoever pays is a client, sold here or before: on the Clients list with what the statements show, once, and nobody is called new,
// "with you since" the first statement, or never paid, because of when the statements start. Counted from the lines themselves.
function people(S, s, at) {
  const over = new Set((S.downline.policies || []).map(p => p.policy)), rows = S.clients.list.flatMap(c => c.detail.map(d => ({ ...d, client: c.client }))), by = new Map(rows.map(d => [d.policy, d]));
  const mine = s.before.filter(([p]) => !over.has(p)); eq(mine.filter(([p]) => !(by.get(p) && by.get(p).before && by.get(p).status === 'Yes')), [], `${at}: everybody who pays residual is on Clients, as paying`);
  const old = rows.filter(d => d.before); eq(new Set(old.map(d => d.policy)).size, old.length, `${at}: each of those policies once`);
  eq(old.filter(d => s.sold.has(d.policy) || over.has(d.policy) || d.first_written || d.advances).map(d => d.policy), [], `${at}: a policy sold here, or a downline agent's, isn't one of them, and no sale is made up`);
  for (const d of old) { const got = s.lines.filter(l => l.policy === d.policy).reduce((x, l) => x + l.payable, 0); near(d.residual, got, 0.011, `${at}: ${d.policy} shows what it paid`); }
  eq(S.clients.count, S.clients.list.length, `${at}: the list is whole`); eq(S.retention.totals.policies, rows.length - old.length, `${at}: and no figure about sales or losses counts them`);
  const older = new Set(old.map(d => d.client)), first = S.series[0].date; const of2 = l => l.filter(c => older.has(c.client));
  eq(of2(S.reviews.clients).filter(c => c.since || c.first_review).map(c => c.client), [], `${at}: nobody from before is a first review`); eq(of2(S.touch.clients).filter(c => c.since).map(c => c.client), [], `${at}: or with you since the first statement`);
  eq(of2(S.referrals.ask).filter(c => c.first || !c.why.includes('with you from before your statements')).map(c => c.client), [], `${at}: to ask for a referral: with you from before`);
  const ma = new Set(old.filter(d => d.family === 'Medicare Advantage' && d.status === 'Yes').map(d => d.client)); eq([...ma].filter(c => !S.reviews.clients.some(r => r.client === c)), [], `${at}: their plans are reviewed each year like the others`);
  eq([...older].filter(c => S.clients.list.find(x => x.client === c).active && !S.touch.clients.some(t => t.client === c)), [], `${at}: and they are on Keep in touch`);
  const day = S.series[S.series.length - 1].date, n = Ask.ask('how many active clients do I have', S, { today: day }), live = new Set(rows.filter(d => d.status === 'Yes').map(d => d.client)); eq(n.value, live.size, `${at}: Ask your book counts them once`);
  const newest = Ask.ask('who are my newest clients', S, { today: day }); ok(!newest || !(newest.rows || []).some(r => older.has(r.client)), `${at}: none of them is a newest client (${first})`);
}
const full = of(recs.length), F = full.value;
for (const k of [1, 5, 13, 30, recs.length]) {
  const S = of(k), V = S.value, s = seen(k), at = `the last ${k}`, over = new Set((S.downline.policies || []).map(p => p.policy));
  eq(V.earlier.policies, s.before.filter(([p]) => !over.has(p)).length, `${at}: policies sold before the first statement are counted, a downline agent's aren't`);
  eq(V.inforce_policies, S.retention.totals.active + V.earlier.policies, `${at}: in force is those and the ones sold here`);
  ok(V.earlier.clients <= s.people.size && V.earlier.clients >= s.people.size - over.size, `${at}: and the people they belong to`);
  people(S, s, at);
  near(V.avg_residual_per_policy * V.inforce_policies, V.residual_annual, V.inforce_policies * 0.01, `${at}: the average policy times the policies is the residual a year`);
  const T = V.book_value.by_type, sum = f => T.reduce((x, t) => x + t[f], 0);
  near(sum('residual_annual'), V.residual_annual, 0.1, `${at}: the lines of business add up to the residual a year`); near(sum('mid'), V.book_value.mid, 0.1, `${at}: and to the book's value`);
  ok(V.book_value.low > V.residual_annual && V.book_value.mid > V.book_value.low, `${at}: a book that pays ${$0(V.residual_annual)} a year is worth something`);
  const B = S.forecast.projection_band, net = S.projections.net_ytd; ok(B.low <= B.base && B.base <= B.high && (Math.abs(B.base - net) < 1 || B.high - B.low > 1), `${at}: money still to come has a range`);
  const C = S.scorecard; ok(C.carriers.reduce((x, c) => x + c.share, 0) <= 101, `${at}: the carriers' shares are parts of a whole`);
  if (k <= 5) ok(C.carriers.some(c => c.residual_year > 0 && !c.graded), `${at}: a carrier too new to grade still shows what it pays`);
}
const held = S => new Map(S.clients.list.flatMap(c => c.detail.filter(d => d.status === 'Yes').map(d => [d.policy, d]))), theirs = new Set(full.downline.policies.map(p => p.policy)), F0 = held(full), year = last.slice(0, 4);
for (const k of [13, 30]) { const S = of(k), V = S.value, H = held(S), sold = seen(k).sold;
  // your own policies in force: the same ones as with every statement in, but an MA plan in its first year, which the sale's date would excuse a missed payment
  eq([...F0].filter(([p, d]) => !H.has(p) && !theirs.has(p) && !(d.family === 'Medicare Advantage' && d.first_written.slice(0, 4) === year && d.last_residual < S.series[S.series.length - 1].date)).map(([p]) => p), [], `the last ${k}: every policy of yours in force with the whole book is in force`);
  ok([...H.keys()].filter(p => !F0.has(p)).length <= H.size * 0.05, `the last ${k}: few more (taken back before these statements)`);
  near(V.residual_annual, F.residual_annual, 1, `the last ${k}: the same residual a year`);
  // not quite the same average: with the whole book in, an MA plan in its first year is in force although nothing came lately
  near(V.avg_residual_per_policy, F.avg_residual_per_policy, F.avg_residual_per_policy * 0.12, `the last ${k}: about the same average policy`); near(V.book_value.mid, F.book_value.mid, F.book_value.mid * 0.05, `the last ${k}: the same worth`); }
eq(F.earlier, { policies: 0, clients: 0 }, 'with every statement in, nobody is missing');
{ // the scorecard by itself: what was sold earlier counts in the pay and in no mark
  const p = { carrier: 'Aetna', family: 'Med Supp', status: 'Yes', advances: 100, firstAdvance: '2026-10-01', residual: 40, residualPayments: 2, firstResidual: '2026-10-01', lastResidual: '2026-10-31' }, was = { carrier: 'AETNA', residual: 60, residualPayments: 2, firstResidual: '2026-10-01', lastResidual: '2026-10-31' }, other = Object.assign({}, was, { carrier: 'Humana' });
  const one = o => buildScorecard([p], '2026-10-31', o).carriers[0], a = one({}), b = one({ earlier: [was] }), c = one({ earlier: [was, other] });
  near(b.residual_year, a.residual_year * 2.5, 0.05, 'its pay is added'); eq([b.policies, b.marks, b.grade], [a.policies, a.marks, a.grade], 'its marks stay as they were'); near(c.share, 62.5, 0.1, 'and a carrier with no card is still part of the whole'); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`smallbook: ${n} checks passed (no browser)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start(); const now = JSON.parse((await A.request('GET', '/api/data')).body), browser = await chromium.launch();
  try {
    for (const [k, width] of [[1, 390], [5, 1280], [recs.length, 390]]) {
      const S = of(k), at = `${k} statement${k === 1 ? '' : 's'}, ${width} px`, V = S.value, ctx = await browser.newContext({ viewport: { width, height: 850 }, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e))); p.setDefaultTimeout(30000); await p.addInitScript(() => { for (const a of ['roost', 'histak']) localStorage.setItem(a + '.tourSeen', '1'); });
      const body = JSON.stringify(Object.assign({}, now, S)); await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      const page = {}; for (const v of await p.evaluate(() => [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)))) { await p.evaluate(x => gotoView(x), v); await p.waitForTimeout(60); page[v] = await p.evaluate(() => document.querySelector('.view.active').innerText.replace(/\s+/g, ' ')); }
      for (const [v, t] of Object.entries(page)) ok(!/\b1 (statements|policies|clients|members|override lines|people)\b(?! (is|a))|~\$0 in|usual \$0(?![.\d])|NaN|undefined|Infinity/.test(t.replace(/\d[\d,.]*1 |[\d.]+[-–]1 /g, '')), `${at}: ${v} says what it knows (${(t.match(/.{30}(\b1 (statements|policies|clients|members|override lines|people)\b|~\$0 in|usual \$0(?![.\d])|NaN|undefined|Infinity).{20}/) || [''])[0]})`);
      ok(page.value.includes($0(V.book_value.mid)) && page.value.includes(`${V.inforce_policies} still paying residual`), `${at}: Book value shows the worth and the policies behind it`);
      ok(new RegExp(`Active policies ${V.inforce_policies} of ${S.retention.totals.policies + V.earlier.policies} all-time`, 'i').test(page['cat-book']) && page['cat-outlook'].includes(`${V.inforce_policies} paying residual`), `${at}: the same number on Book and Outlook`);
      const done = Math.abs(S.forecast.projection_band.base - S.projections.net_ytd) < 1; eq(/is complete|it’s all in|it's all in/.test(page.forecast), done, `${at}: a year with money still to come isn't called complete`);
      const note = await p.evaluate(() => { const e = document.getElementById('cliEarlier'); gotoView('clients'); return e.checkVisibility() ? e.innerText.replace(/\s+/g, ' ') : null; });
      const old = S.clients.list.filter(c => c.detail.some(d => d.before)).length;
      if (old) ok(note.startsWith(`${old} of these clients ${old === 1 ? 'has' : 'have'} a policy sold before your first statement here (`) && note.includes('Add older statements'), `${at}: Clients says what isn't here: ${note}`), await p.click('#cliEarlier a'), ok(await p.evaluate(() => document.getElementById('uploadModal').classList.contains('open')), `${at}: and opens the Upload box`);
      else eq(note, null, `${at}: nobody missing, nothing said`);
      { // a carrier's own list of everybody it pays for, against the book: nobody on it was never paid
        const R = await p.evaluate(() => { const M = bklMine(DATA).filter(x => x.status === 'Yes'); return [...new Set(M.map(x => x.carrier))].map(c => { const l = M.filter(x => x.carrier === c).map(x => ({ name: x.client, policy: x.policy, carrier: c, line: x.family, st: 'on', eff: '2020-01-01' })), r = bklBuild(l, bklMine(DATA), { today: isoToday(), year: {} }); return [c, l.length, r.unpaid.length, r.stopped.length]; }); });
        eq(R.filter(x => x[2] || x[3]), [], `${at}: a carrier's list of them finds nobody unpaid`); eq(R.reduce((x, r) => x + r[1], 0), V.inforce_policies, `${at}: and covers every policy in force`);
      }
      if (k <= 5) ok(page.welcome.includes(`Your ${V.inforce_policies} policies in force pay about ${$0(V.residual_annual)} a year in residual`), `${at}: Home says what already comes in`);
      if (k === 1) ok(/Most charged back — no chargebacks yet/i.test(page.products) && /Top residual line — no residual yet/i.test(page.products), `${at}: no line is named the worst at $0`);
      eq(errors, [], `${at}: no errors`); await ctx.close();
    }
    console.log(`smallbook: ${n} checks passed`);
  } finally { await browser.close(); }
  process.exit(0);
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
