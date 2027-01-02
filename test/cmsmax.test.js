'use strict';
// Medicare pay against the most CMS allows (cmsmax.js and its card on Pay rates, the same in Roost and HiStak): the CMS
// amounts themselves; each carrier's share; January's raise; who still pays last year's amount once the year has turned
// (and who only looks like it: a January payment for December, a plan change, a December start); where the agent sells;
// what the card says. Amounts worked out by hand, synthetic data only. Run: node test/cmsmax.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { buildCms, ENDING, cmsMax, CMS_MAX, LAST_YEAR } = require('../cmsmax.js');
const { buildRates } = require('../rates.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const MA = 'Medicare Advantage', PD = 'Part D (PDP)';

// ---- the amounts (the CMS memos for contract years 2021 to 2027) ----
eq([cmsMax(MA, 'new', 2027), cmsMax(MA, 'renewal', 2027), cmsMax(PD, 'new', 2027), cmsMax(PD, 'renewal', 2027)], [725, 363, 130, 65], '2027, most states');
eq([cmsMax(MA, 'new', 2026), cmsMax(MA, 'renewal', 2026), cmsMax(PD, 'new', 2026), cmsMax(PD, 'renewal', 2026)], [694, 347, 114, 57], '2026, most states');
eq([cmsMax(MA, 'new', 2027, 'ctpa'), cmsMax(MA, 'new', 2027, 'canj'), cmsMax(MA, 'renewal', 2027, 'prvi')], [816, 902, 248], '2027 by region');
eq([cmsMax(PD, 'new', 2027, 'canj'), cmsMax('Med Supp', 'new', 2027), cmsMax(MA, 'new', LAST_YEAR + 1)], [130, null, null], 'Part D has one amount; other lines and unpublished years have none');
for (const t of [...Object.values(CMS_MAX.ma), CMS_MAX.pdp]) {
  eq(Object.keys(t).map(Number), Object.keys(CMS_MAX.pdp).map(Number), 'every table has the same years');
  for (const [y, [a, b]] of Object.entries(t)) ok(b === Math.round(a / 2 + 1e-9) || b === Math.floor(a / 2), `${y}: a renewal is half a new member (${a}, ${b})`);
  Object.values(t).reduce((p, v) => { ok(v[0] > p[0] && v[1] > p[1], 'goes up every year'); return v; });
}

// ---- a book, through rates.js as the apps build it ----
const family = p => (/ADVANTAGE/.test(p) ? MA : /PDP/.test(p) ? PD : 'Med Supp');
const iso = t => new Date(t).toISOString().slice(0, 10);
function book() {
  const by = {};
  const put = (date, it) => (by[date] ||= []).push({ client: 'SAMPLE, ' + it.policy, premium: 0, comm_pct: 0, ...it });
  const B = {
    adv: (date, carrier, product, policy, payable) => put(date, { section: 'advances', carrier, product, policy, payable }),
    // a month's residual on the 10th, from..to ('2026-02'..'2026-12'), amt a month (or a function of 'YYYY-MM')
    pay: (carrier, product, policy, from, to, amt) => { for (let m = from; m <= to;) { put(m + '-10', { section: 'commission', carrier, product, policy, payable: typeof amt === 'function' ? amt(m) : amt });
      const [y, k] = m.split('-').map(Number); m = k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; } },
    cms: asOf => buildRates(Object.keys(by).sort().filter(d => d <= asOf).map(date => ({ date, pending: false, items: by[date] })), asOf, { family }).cms,
  };
  return B;
}
const row = (c, carrier, f) => c.rows.find(r => r.carrier === carrier && r.family === f);

{
  const B = book();
  // Full Co: 4 members at the full 2026 renewal ($347 / 12 = $28.92 a month) and 3 new at the full amount in AEP.
  for (let i = 1; i <= 4; i++) B.pay('Full Co', 'FULL ADVANTAGE', 'F' + i, '2025-02', '2026-12', m => (m < '2026' ? 26.08 : 28.92));
  for (let i = 1; i <= 3; i++) B.adv('2025-11-1' + i, 'Full Co', 'FULL ADVANTAGE', 'FN' + i, 694);
  B.adv('2025-11-14', 'Full Co', 'FULL ADVANTAGE', 'FSW', 347);        // moved from another plan: half
  B.adv('2026-06-10', 'Full Co', 'FULL ADVANTAGE', 'FMID', 404.83);    // starts mid year: 7 of 12 months, not a rate
  // Part Co: pays 80% of the Part D amount.
  for (let i = 1; i <= 2; i++) B.pay('Part Co', 'PART PDP', 'P' + i, '2026-02', '2026-12', 3.8);   // $45.60 a year of $57
  B.pay('Supp Co', 'SUPP PLAN G', 'S1', '2026-02', '2026-12', 20);
  const c = B.cms('2026-12-10');
  eq(c.rows.map(r => [r.carrier, r.members]), [['Full Co', 4], ['Part Co', 2]], 'Medicare Advantage and Part D only, most members first');
  const f = row(c, 'Full Co', MA);
  eq([f.new.year, f.new.paid, f.new.max, f.new.share, f.new.n, f.new.half], [2026, 694, 694, 100, 3, 1], 'new: the full amount, the plan change counted apart, the mid-year start left out');
  eq([f.renewal.year, f.renewal.paid, f.renewal.max, f.renewal.share], [2026, 347.04, 347, 100], 'renewal: twelve payments of $28.92');
  eq(f.renewal.by_year.map(y => [y.year, y.share]), [[2025, 100], [2026, 100]], 'year by year');
  eq([row(c, 'Part Co', PD).renewal.share, row(c, 'Part Co', PD).new], [80, null], '80% of the most allowed');
  // January 2027: Full Co 4 x (363 - 347) = 64; Part Co 2 x (65 - 57) x 80% = 12.80
  eq([c.raise.year, c.raise.count, c.raise.annual], [2027, 6, 76.8], "January's raise at the share each pays");
  eq(c.raise.rows.map(r => [r.carrier, r.count, r.each, r.annual]), [['Full Co', 4, 16, 64], ['Part Co', 2, 6.4, 12.8]], 'by carrier');
  eq([c.old.count, c.region, c.next.ma, c.next.pdp], [0, 'us', [725, 363], [130, 65]], 'nothing at an old amount in December; the 2027 amounts');
  eq(B.cms('2026-06-10').raise, null, "no word of next year's raise before CMS publishes it");
}
{
  // The year turns. Good Co pays the raise from February, Slow Co doesn't, Late Co's February payment isn't in yet.
  const B = book();
  for (let i = 1; i <= 3; i++) {
    B.pay('Good Co', 'GOOD ADVANTAGE', 'G' + i, '2026-02', '2027-02', m => (m >= '2027-02' ? 30.25 : 28.92));
    B.pay('Slow Co', 'SLOW ADVANTAGE', 'S' + i, '2026-02', '2027-03', 28.92);
    B.pay('Late Co', 'LATE ADVANTAGE', 'L' + i, '2026-02', '2027-01', 28.92);
  }
  const jan = B.cms('2027-01-20');
  eq([jan.old.count, jan.raise.count, jan.raise.annual], [0, 9, 144], 'January is too early to say: its payment is for December. 9 x $16 still to come');
  const feb = B.cms('2027-02-16');
  eq(feb.old.items.map(i => [i.kind, i.carrier, i.count, i.each, i.gap, i.paid, i.expected]), [['renewal', 'Slow Co', 3, 16, 48, 347.04, 363.04]], 'mid February: Slow Co still pays the 2026 amount');
  eq(feb.raise.rows.map(r => r.carrier), ['Late Co'], 'Late Co is still to come; Good Co has paid it; Slow Co is a check, not a raise to come');
  eq(row(feb, 'Good Co', MA).renewal.by_year.map(y => [y.year, y.paid, y.share]), [[2026, 347.04, 100], [2027, 363, 100]], 'Good Co is at 100% of the 2027 amount');
}
{
  // New members after January 1 at last year's amount: paid in January at $694, not $725.
  const B = book();
  for (const d of ['2025-11-05', '2025-11-12', '2025-12-03']) B.adv(d, 'New Co', 'NEW ADVANTAGE', 'N' + d, 694);
  B.adv('2026-11-12', 'New Co', 'NEW ADVANTAGE', 'NOV', 694);      // could have started in December: not listed
  B.adv('2027-01-13', 'New Co', 'NEW ADVANTAGE', 'JANOLD', 694);
  B.adv('2027-01-13', 'New Co', 'NEW ADVANTAGE', 'JANOK', 725);
  B.adv('2027-01-13', 'New Co', 'NEW ADVANTAGE', 'JANHALF', 362.5);   // a plan change
  const c = B.cms('2027-01-27');
  eq(c.old.items.map(i => [i.kind, i.policy, i.paid, i.expected, i.gap]), [['new', 'JANOLD', 694, 725, 31]], "one new member at last year's amount");
  eq([c.old.count, c.old.gap], [1, 31], 'and its total');
}
{
  // Pays 90% one year and 60% the next: a carrier keeping more shows as a drop, not as an error.
  const B = book();
  for (let i = 1; i <= 2; i++) B.pay('Keep Co', 'KEEP ADVANTAGE', 'K' + i, '2025-02', '2026-10', m => (m < '2026' ? 313 * 0.9 / 12 : 347 * 0.6 / 12));
  eq(row(B.cms('2026-10-10'), 'Keep Co', MA).renewal.by_year.map(y => y.share), [90, 60], 'the share by year');
}
{
  // Where you sell: California's amounts, matched to the dollar.
  const B = book();
  for (let i = 1; i <= 3; i++) { B.adv('2025-11-0' + i, 'West Co', 'WEST ADVANTAGE', 'W' + i, 864); B.pay('West Co', 'WEST ADVANTAGE', 'WR' + i, '2026-02', '2026-11', 36); }
  const c = B.cms('2026-11-20');
  eq([c.region, c.region_label, row(c, 'West Co', MA).new.share, row(c, 'West Co', MA).renewal.share, c.next.ma[0]], ['canj', 'California and New Jersey', 100, 100, 902], 'California');
  const D = book();
  for (let i = 1; i <= 3; i++) D.adv('2025-11-0' + i, 'Low Co', 'LOW ADVANTAGE', 'X' + i, 474);     // 68% of $694, and Puerto Rico's amount
  eq([D.cms('2026-11-20').region, row(D.cms('2026-11-20'), 'Low Co', MA).new.share], ['us', 68], 'one match by chance is not a region');
}
eq(buildCms([], {}, null).rows, [], 'an empty book');
eq(buildCms([{ policy: 'A', carrier: 'C', family: MA, kind: 'new', date: '2030-11-01', year: 2031, amt: 900 }], {}, '2030-11-10').rows, [], 'a year CMS has not published yet: nothing guessed');

// ---- the card ----
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= MOST CMS ALLOWS =================[\s\S]*?\/\/ ================= MOST CMS ALLOWS end =================/) || [])[0]).find(Boolean);
  ok(js, 'the card is on the page');
  const usd = (v, d) => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const page = new Function('DATA', '$', 'fmt', 'fmt0', 'fmtDate', 'esc', 'titleize', 'chkPlural', js + '\nreturn {cmsCard,cmsHome,cmsPart,cmsTrend};')(null, () => null, v => usd(v, 2), v => usd(v, 0), d => d, s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), s => s, (k, a, b) => k + ' ' + (k === 1 ? a : b));
  const B = book();
  for (let i = 1; i <= 3; i++) { B.pay('A&B Co', 'AB ADVANTAGE', 'S' + i, '2026-02', '2027-03', 28.92); B.pay('Good Co', 'GOOD PDP', 'G' + i, '2026-02', '2026-12', 4.75); }
  const dec = page.cmsCard(B.cms('2026-12-20')), feb = page.cmsCard(B.cms('2027-02-20'));
  ok(dec.includes('For 2027 in most states: $725 for a new Medicare Advantage member and $363 a renewal year; $130 and $65 for Part D.'), 'the amounts for the year ahead');
  ok(dec.includes('2027 raise on your renewals: about $72 a year') && dec.includes('A&amp;B Co Medicare Advantage: $48') && dec.includes('3 members at $16 more a year each') && dec.includes('Good Co Part D: $24'), 'the raise, by carrier: 3 x 16 and 3 x 8');
  ok(!dec.includes('Still at last year'), 'no check in December');
  // the limits CMS proposes to end from 2028: a year of the renewals paid under them, by hand, from the day it was published until summer
  { const c = B.cms('2026-12-20'), want = Math.round((3 * 28.92 * 12 + 3 * 4.75 * 12) * 100) / 100; eq(c.ending, { year: 2028, members: 6, annual: want }, 'six members, a year of each');
    ok(dec.includes('CMS proposes to end these limits from 2028') && dec.includes(`${usd(want, 0)} a year of your renewals, from 6 members,`) && dec.includes('Nothing is decided yet, and 2027 pays as it stands.'), 'and the card says so');
    for (const [d, on] of [['2026-11-24', false], ['2026-11-25', true], ['2027-06-30', true], ['2027-07-01', false], ['2028-02-20', false]]) eq(!!buildCms([], {}, d).ending || d >= ENDING.since && d < ENDING.until, on, d);
    eq([B.cms('2026-11-20').ending, B.cms('2027-07-10').ending, buildCms([], {}, '2026-12-20').ending], [undefined, undefined, undefined], 'not before it was published, not after the decision is due, not without renewals'); }
  ok(feb.includes('Still at last year&rsquo;s amount: $48') && feb.includes('3 renewals still at the 2026 amount') && feb.includes('$347.04 a year each; $363.04 for 2027'), 'the check in February');
  eq(page.cmsHome(B.cms('2026-12-20')), null, 'Home: nothing in December');
  eq(page.cmsHome(B.cms('2027-02-20')), { t: 'A&B Co still paying last year’s Medicare amount', d: '3 payments at the 2026 rate, about $48 a year short. Ask when the raise will come through.' }, 'Home in February');
  eq(page.cmsCard({ rows: [], old: { items: [] } }), '', 'no Medicare: no card');
  ok(/none"><span class="cms-k">New<\/span><span class="cms-v">Not enough yet/.test(page.cmsPart('New', null)) && />over</.test(page.cmsPart('New', { paid: 900, max: 694, share: 130, year: 2026 })), 'no rate yet; more than the most allowed');
  for (const t of files) ok(!/MOST CMS ALLOWS =[\s\S]*?(onclick=|style=")[\s\S]*?MOST CMS ALLOWS end/.test(t), 'no inline handlers or styles (HiStak allows none)');
}
console.log(`cmsmax: ${n} checks passed`);
