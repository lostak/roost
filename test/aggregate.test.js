'use strict';
// Aggregate tests — zero dependencies, synthetic records only (no PII).
// Run: node test/aggregate.test.js
const assert = require('assert');
const { buildSummary, buildMonthChanges, buildAnniversaries, buildMonthLedger, buildTaxYears, buildCarrierCheck, buildClientHistory, irsDueDate } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const round = x => Math.round(x * 100) / 100;

const item = (section, policy, client, product, carrier, payable, premium) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable,
     agents: [{ name: 'JANE AGENT', level: 100 }] });

const mk = (date, items, opts = {}) => {
  const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4),
    pending: !!opts.pending, paid: opts.pending ? false : true,
    no_pay_reason: opts.pending ? 'below_minimum' : null,
    pay_period_net: opts.pending ? res : (adv + res + cb),
    advances_total: adv, residual_total: res, chargebacks_total: cb,
    pending_total: opts.pending ? res : 0,
    ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items };
};

// Six consecutive weekly statements. ALICE buys an annuity (P1), it's clawed back
// and reissued as a longer annuity (P2) = a rewrite. BOB's policy (Q9) is a true
// chargeback. The 4th week is an "issued but unpaid" pending statement. The last
// week also carries an office-expense FEE in the chargeback section (not a clawback).
const recs = [
  mk('2026-01-07', [item('advances', 'P1', 'TEST, ALICE', 'ATHENE PERF ELITE 10', 'Athene', 500, 1000)]),
  mk('2026-01-14', [item('commission', 'P1', 'TEST, ALICE', 'ATHENE PERF ELITE 10', 'Athene', 20)]),
  mk('2026-01-21', [item('advances', 'Q9', 'OTHER, BOB', 'HUMANA MED SUPP PLAN G', 'Humana', 300)]),
  mk('2026-01-28', [item('commission', 'P1', 'TEST, ALICE', 'ATHENE PERF ELITE 10', 'Athene', 20)], { pending: true }),
  mk('2026-02-04', [item('chargebacks', 'P1', 'TEST, ALICE', 'ATHENE PERF ELITE 10', 'Athene', -100),
                    item('advances', 'P2', 'TEST, ALICE', 'ATHENE PERF ELITE 15', 'Athene', 600, 1200)]),
  mk('2026-02-11', [item('chargebacks', 'Q9', 'OTHER, BOB', 'HUMANA MED SUPP PLAN G', 'Humana', -80),
                    item('chargebacks', '', '', 'Office Expense Fee 25/350', 'Fees', -25)]),
];
const s = buildSummary(recs, {});

// ---- rewrites ------------------------------------------------------------
eq(s.rewrites.count, 1, 'rewrites: one rewrite detected');
eq(s.rewrites.from_chargeback, 1, 'rewrites: it came from the initial-commission window');
const ev = s.rewrites.events[0];
ok(ev && ev.from_product === 'ATHENE PERF ELITE 10' && ev.to_product === 'ATHENE PERF ELITE 15',
  'rewrites: 10-yr annuity reissued as a 15-yr is captured as from -> to');

// ---- chargebacks: MISC/fees excluded, split reconciles -------------------
eq(s.chargebacks.total, -180, 'chargebacks: only policy clawbacks counted (-100 + -80); the -25 fee is excluded');
ok(!s.chargebacks.top.some(t => t.carrier === 'Fees'), 'chargebacks: no fee lines in the clawback list');
eq(s.chargebacks.true_chargebacks.amount, -80, 'chargebacks: BOB is a true chargeback');
eq(s.chargebacks.rewrites.amount, -100, 'chargebacks: ALICE\'s clawback is a rewrite');
ok(Math.abs(s.chargebacks.true_chargebacks.amount + s.chargebacks.rewrites.amount - s.chargebacks.total) < 0.01,
  'chargebacks: true + rewrite = total');

// ---- chargeback figures stay in sync across the app ----------------------
// The insights chargeback-rate must also exclude the fee: policy clawbacks are
// -180 on 1400 advanced = ~0.129 (not 205/1400 if the -25 fee leaked in).
ok(Math.abs(s.insights.stats.chargeback_rate - 0.129) < 0.005,
  'sync: insights chargeback rate uses policy clawbacks only (fee excluded)');
// Book Health's chargeback component scores off TRUE chargebacks (rewrites excluded).
const cbComp = s.health.components.find(c => c.key === 'chargebacks');
ok(cbComp && /rewritten for the same client and fees aren’t counted/.test(cbComp.detail),
  'sync: Book Health chargeback control is based on true chargebacks (rewrites/fees excluded)');

// ---- no-pay weeks counted, not flagged missing ---------------------------
eq(s.review.counts.gaps, 0, 'review: the pending (no-pay) week counts as covered, so no false gap');
eq(s.review.counts.no_pay, 1, 'review: the pending week is surfaced as a no-pay week');

// ---- trips / 1099 incentives: carved out of income AND chargebacks (net $0) ----
// ASB books a trip as an imputed-value income line plus an offsetting reversal the same week.
// It's taxable value you won, not cash — so it must not inflate bonus income, must not count
// as a chargeback, and must leave net untouched. The imputed value surfaces under trips.
const tripRecs = [
  mk('2026-03-06', [
    item('advances', 'A1', 'SMITH, JO', 'HUMANA MEDADVANTAGE', 'Humana', 300),
    item('commission', '1099MISC_TRIPS', 'TRIPS, 1099MISC', 'MISC', 'Bonus / Adjustment', 7000),
    item('chargebacks', '1099MISC_TRIPS', 'TRIPS, 1099MISC', 'MISC', 'Bonus / Adjustment', -7000),
  ]),
];
const st = buildSummary(tripRecs, {});
eq(st.trips.total, 7000, 'trips: imputed value = the positive 1099 leg');
eq(st.trips.count, 1, 'trips: one trip earned');
ok(!(st.bonuses.by_kind || []).some(k => /trip|1099/i.test(k.kind)), 'trips: not counted as a bonus kind');
eq(st.bonuses.total, 0, 'trips: bonus income excludes the trip');
eq(st.chargebacks.total, 0, 'trips: the offsetting reversal is NOT counted as a chargeback');
eq((st.years.find(y => y.year === 2026) || {}).net, 300, 'trips: net is cash only (300) — the trip nets to zero');

// ---- pay on a policy is never a trip or a bonus, whatever letters are in it ----
// A policy number with 1099 in it, a client called Tripp and an annuity with Bonus in its name each lost their pay to
// the trip and bonus buckets (found Dec 25 2026); a line that says it is an override or a trip still goes there.
{
  const w = buildSummary([mk('2026-03-06', [
    item('advances', 'A1', 'SMITH, JO', 'HUMANA MEDADVANTAGE', 'Humana', 300),
    item('commission', 'H1099234', 'SMITH, JO', 'AARP MEDICARE ADVANTAGE', 'UnitedHealthcare', 29),
    item('commission', 'M5', 'TRIPP, LINDA', 'MUTUAL MED SUPP PLAN G', 'Mutual of Omaha', 21),
    item('commission', 'M6', 'BONUSI, ANN', 'ATHENE BONUS GOLD', 'Athene', 11),
    item('chargebacks', 'D1099', 'TRIPPLET, RAY', 'HUMANA MEDADVANTAGE', 'Humana', -40),
    item('commission', '1099MISC_TRIPS', 'TRIPS, 1099MISC', 'MISC', 'Bonus / Adjustment', 7000),
    item('chargebacks', '1099MISC_TRIPS', 'TRIPS, 1099MISC', 'MISC', 'Bonus / Adjustment', -7000),
    item('commission', 'X1', 'AGENCY, OVERRIDE', 'HUMANA MEDADVANTAGE', 'Humana', 50),
    item('commission', '99999', 'PRODUCTION BONUS', 'MISC', 'Bonus / Adjustment', 75),
  ])], {}), y = w.years.find(x => x.year === 2026);
  eq([y.residual, y.chargebacks, y.bonus, w.trips.total, w.chargebacks.total].join(), '61,-40,125,7000,-40', 'policy pay stays pay; the trip, the override and the bonus go where they belong');
}

// ---- book maturity --------------------------------------------------------
// The original 6-statement set spans ~2 months, so it's a "new" book.
ok(s.maturity, 'maturity: present on the summary');
eq(s.maturity.tier, 'new', 'maturity: a 2-month, few-statement book is "new"');
const matBig = [];
for (let m = 0; m < 14; m++) { const y = 2025 + (m >= 12 ? 1 : 0), mm = (m % 12) + 1;
  matBig.push(mk(`${y}-${String(mm).padStart(2, '0')}-10`, [item('commission', 'P1', 'X, Y', 'HUMANA MEDADVANTAGE', 'Humana', 20)])); }
const sMatBig = buildSummary(matBig, {});
eq(sMatBig.maturity.tier, 'established', 'maturity: a 14-month, 14-statement book is "established"');
ok(sMatBig.maturity.months_span >= 12, 'maturity: months_span is computed in calendar months');
const matMid = [];
for (let m = 1; m <= 6; m++) matMid.push(mk(`2026-${String(m).padStart(2, '0')}-10`, [item('commission', 'P1', 'X, Y', 'HUMANA MEDADVANTAGE', 'Humana', 20)]));
eq(buildSummary(matMid, {}).maturity.tier, 'building', 'maturity: a 6-month book is "building"');

// Convention planner baselines: per-line average points/app from YOUR history (all dates),
// replacements excluded; unwritten lines fall back to a flagged assumption.
{
  const sp = buildSummary(recs, { profile: { self_names: ['JANE AGENT'] } });
  const av = Object.fromEntries((sp.convention.avg_by_family || []).map(f => [f.family, f]));
  eq(av['Annuity'].avg_points, 150, 'planner: annuity avg = 15% of the one non-replacement annuity');
  eq(av['Annuity'].sample, 1, 'planner: the P1->P2 rewrite is excluded as a replacement');
  eq(av['Annuity'].avg_premium, 1000, 'planner: annuity avg premium is total premium');
  eq(av['Medicare Advantage'].avg_points, 2000, 'planner: MA is flat 2,000');
  ok(av['Med Supp'].default === true && av['Med Supp'].avg_points > 0 && av['Med Supp'].rate === 1.25,
    'planner: unwritten Med Supp falls back to a flagged default with the 125% rate');
}

// Convention credit (2027 ASB rules as reconciled against the ASB dashboard):
// credit date = first payment, no lag; as-earned-only policies count; splits give you your listed
// share; downline production counts toward combined only; annuity trails never count.
{
  const L = (section, policy, client, product, payable, premium, agents) =>
    ({ section, policy, client, product, carrier: 'Test', premium: premium || 0, comm_pct: 0, payable, agents: agents || [] });
  const DL = [{ name: 'DOWN LINE', level: 100 }];
  const months = ['2025-12-03', '2026-01-07', '2026-01-28', '2026-02-04', '2026-03-04', '2026-04-01', '2026-05-06', '2026-06-03'];
  const cv = months.map(d => {
    const its = [L('commission', 'OLDH', 'OLD, HOSP', 'CLI HOSP INDM', 4, 60)];          // existing book, pays monthly
    if (d === '2026-01-28') its.push(L('advances', 'JANADV', 'JAN, ADV', 'FINAL EXP', 300, 20));        // paid before Feb 1
    if (d === '2026-02-04') its.push(L('advances', 'FEBADV', 'FEB, ADV', 'FINAL EXP', 300, 20));        // 20*12*2.5 = 600
    if (d >= '2026-03-04') its.push(L('commission', 'NEWH', 'NEW, HOSP', 'CLI HOSP INDM', 15, 50));      // as-earned new: 1500
    if (d === '2026-03-04') {
      its.push(L('commission', 'ANNTRAIL', 'TRAIL, ANN', 'ATHENE PERF ELITE 10', 40, 250000));          // trail: never counts
      its.push(L('advances', 'PEER', 'PEER, SPLIT', 'FINAL EXP', 150, 40, [{ name: 'PEER AGENT', level: 50 }]));  // 1200 * 50% = 600
      its.push(L('advances', 'DSOLO', 'DL, SOLO', 'FINAL EXP', 50, 40, DL));                            // downline only: 1200
      its.push(L('advances', 'DSPLIT', 'DL, SPLIT', 'FINAL EXP', 150, 40, [{ name: 'DOWN LINE', level: 50 }])); // 600 me / 600 DL
    }
    return mk(d, its);
  });
  const c = buildSummary(cv, { today: '2026-07-01' }).convention;
  eq(c.pay_lag_days, 0, 'convention: no issue->payment lag by default');
  eq(Math.round(c.personal_points), 600 + 1500 + 600 + 600, 'convention: personal = Feb advance + as-earned new + your split shares');
  eq(Math.round(c.downline_points), 1200 + 600, 'convention: downline = solo downline policy + their split share (peer share counts nowhere)');
  eq(Math.round(c.combined_points), Math.round(c.personal_points + c.downline_points), 'convention: combined = personal + downline');
  ok(!c.policies.some(p => p.policy === 'ANNTRAIL' || p.policy === 'OLDH' || p.policy === 'JANADV'),
    'convention: annuity trails, the existing book and pre-window payments are not credited');
  // Short history: a policy already on the books first "appears" at the earliest statement; it must not count.
  const short = buildSummary(cv.filter(r => r.date >= '2026-02-04'), { today: '2026-07-01' }).convention;
  ok(!short.policies.some(p => p.policy === 'OLDH'), 'convention: existing as-earned book is not new business on a short history');
  ok(!short.policies.some(p => p.policy === 'NEWH'), 'convention: as-earned policy within 45 days of the earliest statement is ambiguous and skipped');
}

// ---- "What changed": month-over-month explainer ----
{
  const C = (pol, cli, amt) => item('commission', pol, cli, 'AETNA MEDICARE SUPP PLAN G', 'Aetna', amt);
  const A = (pol, cli, amt, carrier) => item('advances', pol, cli, 'HUMANA MEDADVANTAGE', carrier || 'Humana', amt);
  const recs = [
    // March: R1, R2, R4 pay residual; one new app.
    mk('2026-03-04', [C('R1', 'ONE, ANN', 20), C('R2', 'TWO, BEA', 15), C('R4', 'FOUR, DEE', 10), A('N1', 'NEW, ONE', 300)]),
    mk('2026-03-11', []), mk('2026-03-18', []), mk('2026-03-25', []),
    // April: R1 pays more, R2 goes quiet for good, R4 skips (pays again in May), R3 starts, a clawback on N1.
    mk('2026-04-01', [C('R1', 'ONE, ANN', 25), C('R3', 'THREE, CAL', 12), A('N2', 'NEW, TWO', 200, 'Aetna'), A('N3', 'NEW, THREE', 100)]),
    mk('2026-04-08', [item('chargebacks', 'N1', 'NEW, ONE', 'HUMANA MEDADVANTAGE', 'Humana', -150)]),
    mk('2026-04-15', []), mk('2026-04-22', []), mk('2026-04-29', []),
    // May: two statements so far (weekly cadence, so more are due this month).
    mk('2026-05-06', [C('R1', 'ONE, ANN', 25), C('R3', 'THREE, CAL', 12), C('R4', 'FOUR, DEE', 10)]),
    mk('2026-05-13', [A('N4', 'NEW, FOUR', 50)]),
  ];
  const ch = buildMonthChanges(recs);
  eq(ch.months.length, 2, 'changes: one entry per month after the first');
  eq(ch.latest_key, '2026-05', 'changes: latest month');
  eq(ch.default_key, '2026-04', 'changes: default is the latest complete month, not one still filling in');
  const apr = ch.months.find(m => m.key === '2026-04');
  eq(apr.prev_key, '2026-03', 'changes: compares with the month before');
  eq(apr.partial, false, 'changes: a finished month is not partial');
  eq(apr.statements, 5, 'changes: statements in the month');
  eq(apr.prev_statements, 4, 'changes: statements in the month before');
  eq(apr.net, 300 + 37 - 150, 'changes: month net');
  eq(apr.delta, (300 + 37 - 150) - (300 + 45), 'changes: net delta');
  const sumParts = apr.parts.reduce((a, p) => a + p.delta, 0);
  ok(Math.abs(sumParts - apr.delta) < 0.01, 'changes: the bridge parts add up to the net change');
  eq(apr.parts.find(p => p.key === 'chargebacks').delta, -150, 'changes: chargeback part');
  eq(apr.apps, 2, 'changes: new applications this month');
  eq(apr.prev_apps, 1, 'changes: new applications the month before');
  eq(JSON.stringify(apr.apps_by_family), JSON.stringify([{ family: 'Medicare Advantage', count: 2 }]), 'changes: new applications by line of business');
  const R = apr.residual;
  eq(R.started_count, 1, 'changes: one policy started paying residual');
  eq(R.started[0].policy, 'R3', 'changes: the started policy is named');
  eq(R.started[0].first_ever, true, 'changes: a first-ever residual is flagged');
  eq(R.stopped_count, 2, 'changes: two policies paid last month but not this month');
  eq(R.stopped.find(s => s.policy === 'R2').status, 'missing', 'changes: a policy that never paid again is "missing"');
  const r4 = R.stopped.find(s => s.policy === 'R4');
  eq(r4.status, 'resumed', 'changes: a policy that paid again later is timing, not a loss');
  eq(r4.resumed_label, 'May 2026', 'changes: says when it paid again');
  eq(R.missing_count, 1, 'changes: only the truly quiet policy needs a follow-up');
  eq(R.changed_count, 1, 'changes: one continuing policy paid a different amount');
  eq(R.changed_total, 5, 'changes: and by how much');
  const resPart = apr.parts.find(p => p.key === 'residual').delta;
  ok(Math.abs(R.started_total + R.stopped_total + R.changed_total + R.unattributed - resPart) < 0.01,
    'changes: started - stopped + changed explains the whole residual move');
  eq(R.unattributed, 0, 'changes: nothing left unexplained when every line has a policy');
  eq(apr.chargeback_count, 1, 'changes: clawbacks listed');
  eq(apr.chargebacks[0].client, 'NEW, ONE', 'changes: clawback names the client');
  const nbH = apr.new_business.find(x => x.carrier === 'Humana'), nbA = apr.new_business.find(x => x.carrier === 'Aetna');
  eq(nbH.delta, -200, 'changes: new business by carrier (down)');
  eq(nbA.delta, 200, 'changes: new business by carrier (up)');
  // May is still filling in: compared like-for-like with April's first two statements.
  const may = ch.months.find(m => m.key === '2026-05');
  eq(may.partial, true, 'changes: a month with statements still due is partial');
  eq(may.prev_statements, 2, 'changes: partial month is compared with the same number of statements before');
  eq(may.prev_statements_all, 5, 'changes: ...and still knows the full count');
  eq(may.prev_net, 300 + 37 - 150, 'changes: like-for-like base = first two April statements');
  ok(may.residual.stopped.every(s => s.status !== 'missing'), 'changes: nothing is called missing in a month that is not over');
  // Wired into the summary; empty books don't break.
  ok(buildSummary(recs, {}).changes && buildSummary(recs, {}).changes.months.length === 2, 'changes: part of buildSummary');
  eq(buildMonthChanges([]).months.length, 0, 'changes: empty book');
  eq(buildMonthChanges(recs.slice(0, 4)).months.length, 0, 'changes: a single month has nothing to compare');
  // Monthly statements: a month is complete once its statement is in.
  const monthlyRecs = [mk('2026-01-15', [C('R1', 'ONE, ANN', 20)]), mk('2026-02-15', [C('R1', 'ONE, ANN', 20)]), mk('2026-03-15', [C('R1', 'ONE, ANN', 22)])];
  const mc = buildMonthChanges(monthlyRecs);
  eq(mc.months[mc.months.length - 1].partial, false, 'changes: monthly cadence — latest month is complete');
  eq(mc.default_key, '2026-03', 'changes: monthly cadence — default is the latest month');
}

// ---- Policy anniversaries (a call list) ----
{
  const MS = 'AETNA MEDICARE SUPP PLAN G', MA = 'HUMANA MEDADVANTAGE', FE = 'AMERICO FINAL EXPENSE WL';
  const it = (sec, pol, cli, prod, amt) => item(sec, pol, cli, prod, 'Aetna', amt);
  const recs = [];
  for (let i = 0; i <= 12; i++) {   // monthly statements, 2025-01-05 .. 2026-01-05
    const y = 2025 + Math.floor(i / 12), m = (i % 12) + 1, date = `${y}-${String(m).padStart(2, '0')}-05`;
    const items = [];
    if (i === 0) items.push(it('advances', 'L1', 'LIFE, LOU', FE, 300));
    if (i >= 1) items.push(it('commission', 'L1', 'LIFE, LOU', FE, 10));
    if (i === 1) items.push(it('advances', 'S1', 'SUPP, SUE', MS, 200), it('advances', 'M1', 'ADV, AL', MA, 600), it('advances', 'Z1', 'GONE, ZED', MS, 150));
    if (i >= 2) items.push(it('commission', 'S1', 'SUPP, SUE', MS, 20), it('commission', 'M1', 'ADV, AL', MA, 25));
    if (i >= 2 && i <= 5) items.push(it('commission', 'Z1', 'GONE, ZED', MS, 15));             // stopped paying mid-2025
    if (i === 2) items.push(it('advances', 'C1', 'CLAW, CY', MS, 180));
    if (i === 4) items.push(it('chargebacks', 'C1', 'CLAW, CY', MS, -180));
    items.push(it('commission', 'X1', 'OLD, OLIVE', MS, 18));                                  // on the books before the first statement
    if (i === 3) items.push(it('advances', 'Y1', 'LATE, YVES', MS, 160));
    if (i >= 4) items.push(it('commission', 'Y1', 'LATE, YVES', MS, 12));
    recs.push(mk(date, items));
  }
  const A = buildSummary(recs, {}).retention.anniversaries;
  eq(A.as_of, '2026-01-05', 'anniversaries: counted from the latest statement');
  const by = Object.fromEntries(A.list.map(x => [x.policy, x]));
  eq(Object.keys(by).sort().join(','), 'L1,S1,Y1', 'anniversaries: in-force Med Supp / life only; MA, clawed-back, lapsed and no-initial-on-file policies are left out');
  eq(by.S1.date, '2026-02-05', 'anniversaries: one year after the first initial commission');
  eq(by.S1.in_days, 31, 'anniversaries: days from the latest statement');
  eq(by.S1.year, 1, 'anniversaries: policy year');
  eq(by.S1.residual_12m, 20 * 11, 'anniversaries: residual paid in the last 12 months');
  ok(/re-shop/.test(by.S1.topic) && /rate/i.test(by.S1.why), 'anniversaries: Med Supp says why to call');
  eq(by.L1.date, '2026-01-05', 'anniversaries: an anniversary on the latest statement date counts (today)');
  eq(by.L1.in_days, 0, 'anniversaries: zero days away');
  eq(by.Y1.date, '2026-04-05', 'anniversaries: 90 days out is still listed (the page picks 30/60/90)');
  eq(A.list.map(x => x.policy).join(','), 'L1,S1,Y1', 'anniversaries: soonest first');
  // Leap day: Feb 29 falls on Feb 28 in other years; the window caps how far ahead it looks.
  const leap = buildAnniversaries([{ policy: 'LP', client: 'LEAP, ANN', family: 'Med Supp', status: 'Yes', firstAdvance: '2024-02-29' }],
    [mk('2024-02-29', [it('advances', 'LP', 'LEAP, ANN', MS, 100)]), mk('2025-02-01', [it('commission', 'LP', 'LEAP, ANN', MS, 9)])], '2025-02-01');
  eq(leap.list[0].date, '2025-02-28', 'anniversaries: Feb 29 starts land on Feb 28');
  eq(buildAnniversaries([{ policy: 'LP', client: 'LEAP, ANN', family: 'Med Supp', status: 'Yes', firstAdvance: '2024-09-01' }], [mk('2024-09-01', [])], '2025-02-01').count, 0,
    'anniversaries: nothing beyond the look-ahead window');
  eq(buildAnniversaries([], [], '0000-00-00').count, 0, 'anniversaries: an empty book');
  // Old statements: the list reaches 100 days past today (up to a year), so the page can still show the
  // next 90 days and the anniversaries that went by since the latest statement.
  const sep = [{ policy: 'LP', client: 'LEAP, ANN', family: 'Med Supp', status: 'Yes', firstAdvance: '2024-09-01' }];
  const old = buildAnniversaries(sep, [mk('2024-09-01', [])], '2025-02-01', { today: '2025-06-01' });
  eq(old.days, 120 + 100, 'anniversaries: stale statements widen the window to 100 days past today');
  eq(old.list.map(x => x.date).join(), '2025-09-01', 'anniversaries: ...so an anniversary 90 days from today is still listed');
  eq(buildAnniversaries(sep, [mk('2024-09-01', [])], '2025-02-01', { today: '2025-02-10' }).days, 150, 'anniversaries: fresh statements keep the 150-day window');
  eq(buildAnniversaries(sep, [mk('2024-09-01', [])], '2025-02-01', { today: '2027-02-01' }).days, 366, 'anniversaries: the window stops at a year');
  eq(buildSummary(recs, { today: '2026-01-05' }).retention.anniversaries.days, 150, 'anniversaries: buildSummary passes today through (fresh)');
  eq(buildSummary(recs, { today: '2026-05-05' }).retention.anniversaries.days, 120 + 100, 'anniversaries: buildSummary passes today through (stale)');
}

// ---- Month summary (bookkeeping ledger) ----
{
  const it = (sec, pol, carrier, amt) => item(sec, pol, 'SAMPLE, SAM', 'AETNA MEDICARE SUPP PLAN G', carrier, amt);
  const fee = mk('2025-12-26', [it('advances', 'A1', 'Aetna', 300), it('commission', 'H1', 'Humana', 40)]);
  fee.pay_period_net = 330;   // a $10 fee the sections don't carry
  const recs = [
    mk('2025-12-19', [it('advances', 'A0', 'Aetna', 100)]),
    fee,
    mk('2026-01-02', [it('advances', 'A2', 'Aetna', 200), it('commission', 'H1', 'Humana', 40)]),
    mk('2026-01-09', [it('commission', 'H1', 'Humana', 40), it('chargebacks', 'A2', 'Aetna', -200)]),
    mk('2026-01-13', [it('commission', 'H1', 'Humana', 5)], { pending: true }),
    mk('2026-01-16', [it('advances', 'A3', 'Aetna', 50), it('commission', 'H1', 'Humana', 40)]),
  ];
  const L = buildMonthLedger(recs.filter(r => !r.pending), recs.filter(r => r.pending));
  eq(L.months.map(m => m.key).join(), '2025-12,2026-01', 'ledger: one entry per month, oldest first');
  eq(L.latest_key, '2026-01', 'ledger: latest month');
  const [dec, jan] = L.months;
  eq(dec.label, 'December 2025', 'ledger: month label');
  eq(dec.totals.net, 430, 'ledger: month net is the statements\' net');
  eq(dec.totals.other, -10, 'ledger: a fee the sections don\'t carry shows as Fees & other');
  eq(dec.by_carrier.reduce((s, c) => s + c.net, 0) + dec.totals.other, dec.totals.net, 'ledger: carriers plus fees add up to the month');
  eq(jan.statements.length, 4, 'ledger: the no-pay statement is listed');
  eq(jan.statement_count, 3, 'ledger: ...but not counted');
  const pend = jan.statements.find(r => r.date === '2026-01-13');
  ok(!pend.counted && !pend.paid && pend.no_pay_reason === 'below_minimum', 'ledger: no-pay statement says why');
  eq(jan.totals.net, 240 + (40 - 200) + 90, 'ledger: totals leave the no-pay statement out');
  eq(jan.totals.chargebacks, -200, 'ledger: chargebacks');
  const neg = jan.statements.find(r => r.date === '2026-01-09');
  ok(!neg.paid && neg.counted && neg.net === -160, 'ledger: a negative week counts but paid no check');
  eq(jan.paid.checks, 2, 'ledger: checks actually paid');
  eq(jan.paid.amount, 330, 'ledger: amount actually paid');
  const aet = jan.by_carrier.find(c => c.carrier === 'Aetna');
  ok(aet.advances === 250 && aet.chargebacks === -200 && aet.net === 50, 'ledger: by carrier, by kind');
  eq(jan.ytd.net, jan.totals.net, 'ledger: year to date starts over in January');
  eq(jan.ytd.from_key, '2026-01', 'ledger: year to date runs from January');
  eq(dec.ytd.statements, 2, 'ledger: year-to-date statement count');
  ok(!dec.partial, 'ledger: a finished month is not partial');
  ok(jan.partial && jan.next_due === '2026-01-23', 'ledger: the latest month is partial when the next statement is due inside it');
  eq(buildMonthLedger([], []).months.length, 0, 'ledger: an empty book');
  const S = buildSummary(recs, {});
  ok(S.ledger && S.ledger.months.length === 2 && S.ledger.months[1].statements.length === 4, 'ledger: in the summary, with no-pay statements');
}

// ---- Carrier check: what each carrier should have paid vs what it paid ----
{
  // 78 weekly statements; each residual pays every fourth week. The newest statement is 2026-03-25.
  const W = 78, day0 = Date.parse('2024-10-02T00:00:00Z');
  const dateOf = w => new Date(day0 + w * 7 * 864e5).toISOString().slice(0, 10);
  const weeks = Array.from({ length: W }, () => []);
  const MS = 'AETNA MEDICARE SUPP PLAN G', MA = 'HUMANA MEDADVANTAGE PPO';
  const res = (pol, client, product, carrier, from, to, amt, extra) => {
    for (let w = from; w <= to; w += 4) weeks[w].push(Object.assign(item('commission', pol, client, product, carrier, amt), extra ? extra(w) : {}));
  };
  const adv = (pol, client, product, carrier, w, amt) => weeks[w].push(item('advances', pol, client, product, carrier, amt));
  for (const [p, c] of [['A1', 'ONE, ANN'], ['A2', 'TWO, BEA'], ['A3', 'THREE, CY'], ['A4', 'FOUR, DEE'], ['A6', 'SIX, EVE'], ['A7', 'SEVEN, SAM'], ['A9', 'NINE, NED'], ['A10', 'TEN, TIA']])
    adv(p, c, MS, 'Aetna', 0, 300);
  res('A1', 'ONE, ANN', MS, 'Aetna', 8, 76, 25);                                   // pays on time: nothing to check
  res('A2', 'TWO, BEA', MS, 'Aetna', 8, 68, 25);                                   // stopped: two payments missed
  res('A3', 'THREE, CY', MS, 'Aetna', 8, 72, 25); res('A3', 'THREE, CY', MS, 'Aetna', 76, 76, 10);   // paid short
  res('A4', 'FOUR, DEE', MS, 'Aetna', 8, 72, 25, () => ({ comm_pct: 20, premium: 1500 }));
  res('A4', 'FOUR, DEE', MS, 'Aetna', 76, 76, 15, () => ({ comm_pct: 12, premium: 1500 }));          // rate cut
  adv('A5', 'FIVE, FAY', MS, 'Aetna', 63, 300);                                    // residual never started
  res('A6', 'SIX, EVE', MS, 'Aetna', 8, 68, 25); weeks[74].push(item('chargebacks', 'A6', 'SIX, EVE', MS, 'Aetna', -100));   // charged back
  res('A7', 'SEVEN, SAM', MS, 'Aetna', 8, 68, 25); adv('A8', 'SEVEN, SAM', MS, 'Aetna', 70, 300);    // rewritten
  res('A9', 'NINE, NED', MS, 'Aetna', 8, 40, 25);                                  // stopped long ago: a lapse
  res('A10', 'TEN, TIA', MS, 'Aetna', 8, 72, 25, () => ({ comm_pct: 20, premium: 2000 }));
  res('A10', 'TEN, TIA', MS, 'Aetna', 76, 76, 12.5, () => ({ comm_pct: 20, premium: 1000 }));       // the premium went down
  adv('B1', 'ELEVEN, BO', MS, 'Mutual of Omaha', 23, 300);                         // rate step-down on the anniversary
  res('B1', 'ELEVEN, BO', MS, 'Mutual of Omaha', 32, 72, 25, () => ({ comm_pct: 20, premium: 1500 }));
  res('B1', 'ELEVEN, BO', MS, 'Mutual of Omaha', 76, 76, 15, () => ({ comm_pct: 12, premium: 1500 }));
  for (const [p, c] of [['M1', 'MA, ONE'], ['M2', 'MA, TWO'], ['M3', 'MA, THREE']]) { adv(p, c, MA, 'Humana', 0, 400); res(p, c, MA, 'Humana', 14, 76, 20); }
  adv('M4', 'MA, FOUR', MA, 'Humana', 53, 400);                                    // written Oct 8, 2025: residual due by mid-Feb
  adv('M5', 'MA, FIVE', MA, 'Humana', 57, 400);                                    // written in the fall enrollment: its first year is 2026, nothing due before 2027
  for (const [p, c] of [['H1', 'HUM, A'], ['H2', 'HUM, B'], ['H3', 'HUM, C'], ['H4', 'HUM, D']]) res(p, c, MA, 'Humana', 2, 66, 20);   // all stop at once
  const recs = weeks.map((items, w) => mk(dateOf(w), items));
  const asOf = dateOf(W - 1);
  eq(asOf, '2026-03-25', 'check: newest statement');

  const S = buildSummary(recs, {});
  const K = S.carrier_check;
  ok(K && K.as_of === asOf, 'check: in the summary, as of the newest statement');
  const all = K.carriers.flatMap(c => c.items), by = p => all.find(i => i.policy === p);
  eq(all.map(i => i.policy).sort().join(), 'A2,A3,A4,A5,H1,H2,H3,H4,M4', 'check: exactly the policies to check');
  const a2 = by('A2');
  ok(a2.kind === 'missed' && a2.missed === 2 && a2.expected === 50 && a2.paid === 0 && a2.gap === 50, 'check: a stopped residual owes its usual payment for each one due');
  eq(a2.last_paid, dateOf(68), 'check: missed says when it last paid');
  ok(/every month through/.test(a2.why) && /Two payments due/.test(a2.why), 'check: missed says why: ' + a2.why);
  const a3 = by('A3');
  ok(a3.kind === 'short' && a3.expected === 25 && a3.paid === 10 && a3.gap === 15, 'check: a short payment is measured against its own usual');
  const a4 = by('A4');
  ok(a4.kind === 'rate' && a4.rate_now === 12 && a4.rate_before === 20 && a4.gap === 10, 'check: a lower commission rate on the same premium is a rate cut');
  ok(/fell to 12% from 20% on the same premium/.test(a4.why), 'check: rate cut says so: ' + a4.why);
  const a5 = by('A5');
  ok(a5.kind === 'not_started' && a5.written === dateOf(63) && a5.missed === 2 && a5.expected === 50, 'check: residual not started after the usual wait, sized from the carrier\'s residual-to-advance');
  ok(/usually starts about 56 days after the advance/.test(a5.why), 'check: not started says how long it usually takes: ' + a5.why);
  const m4 = by('M4');
  ok(m4.kind === 'not_started' && m4.due === '2026-01-01' && m4.missed === 3 && m4.expected === 60, 'check: Medicare Advantage residual is due the January after it was written');
  ok(!by('A6') && !by('A7') && !by('A9') && !by('A10') && !by('B1') && !by('A1'),
    'check: charged back, rewritten, long-lapsed, premium-explained, anniversary step-downs and on-time policies are left out');

  const hum = K.carriers.find(c => c.carrier === 'Humana'), aet = K.carriers.find(c => c.carrier === 'Aetna');
  ok(hum.batch && hum.kinds.missed === 4 && hum.paying === 7, 'check: most of a carrier missing at once reads as a late carrier payment');
  ok(!aet.batch, 'check: one missed policy is not a batch');
  eq(aet.gap, 50 + 15 + 10 + 50, 'check: carrier total is its policies\' gaps');
  eq(aet.expected - aet.paid, aet.gap, 'check: should have paid minus paid is the gap');
  eq(hum.gap, 4 * 40 + 60, 'check: Humana total');
  eq(K.carriers[0].carrier, 'Humana', 'check: carriers sorted by how much is short');
  eq(K.total.gap, round(aet.gap + hum.gap), 'check: grand total');
  eq(K.total.count, 9, 'check: grand count');
  ok(K.by_kind.missed.count === 5 && K.by_kind.short.count === 1 && K.by_kind.rate.count === 1 && K.by_kind.not_started.count === 2, 'check: counts by kind');
  eq(hum.residual_30d, 3 * 20, 'check: what the carrier paid in residual in the last 30 days, for scale');
  ok(hum.items.every((x, i, a) => !i || a[i - 1].gap >= x.gap), 'check: biggest first within a carrier');

  // A book that never gets Medicare Advantage residual doesn't expect it.
  const noMA = recs.map(r => ({ ...r, items: r.items.filter(i => !/^M[1-3]$/.test(i.policy)) }));
  ok(!buildCarrierCheck(noMA, [], asOf).carriers.flatMap(c => c.items).some(i => i.policy === 'M4'), 'check: no MA residual history, no MA expectation');
  // As of an earlier statement, the A2 payment wasn't due yet.
  ok(!buildCarrierCheck(recs, [], dateOf(70)).carriers.flatMap(c => c.items).some(i => i.policy === 'A2'), 'check: nothing is missed before it is due (plus grace)');
  eq(buildCarrierCheck([], [], null).total.count, 0, 'check: an empty book');
  eq(buildCarrierCheck(recs, [], '0000-00-00').carriers.length, 0, 'check: no statements');
}

// Client search rows: each client's latest payment (newest statement they're on, all their policies added up).
{
  const two = [
    mk('2026-03-04', [item('advances', 'C1', 'SEARCH, CARA', 'HUMANA MEDADVANTAGE', 'Humana', 300),
                      item('advances', 'C2', 'SEARCH, CARA', 'AETNA MED SUPP', 'Aetna', 200)]),
    mk('2026-04-01', [item('commission', 'C1', 'SEARCH, CARA', 'HUMANA MEDADVANTAGE', 'Humana', 25),
                      item('commission', 'C2', 'SEARCH, CARA', 'AETNA MED SUPP', 'Aetna', 18.5),
                      item('commission', 'C2', 'SEARCH, CARA', 'AETNA MED SUPP', 'Aetna', 1.5)]),
    mk('2026-03-18', [item('commission', 'C1', 'SEARCH, CARA', 'HUMANA MEDADVANTAGE', 'Humana', 24)]),   // out of order on purpose
    mk('2026-04-08', [item('chargebacks', 'D1', 'SEARCH, DAN', 'WELLCARE PDP', 'Wellcare', -40),
                      item('advances', 'D1', 'SEARCH, DAN', 'WELLCARE PDP', 'Wellcare', 80)]),
    mk('2026-04-15', [item('commission', 'C1', 'SEARCH, CARA', 'HUMANA MEDADVANTAGE', 'Humana', 9)], { pending: true }),
  ];
  const L = buildSummary(two, {}).clients.list, cara = L.find(c => c.client === 'SEARCH, CARA'), dan = L.find(c => c.client === 'SEARCH, DAN');
  ok(cara.last_paid && cara.last_paid.date === '2026-04-01', 'client search: latest payment is the newest statement, not file order nor a pending one');
  eq(cara.last_paid.amount, 45, 'client search: every policy and line on that statement adds up');
  const c2 = cara.detail.find(p => p.policy === 'C2');
  ok(c2.last_date === '2026-04-01' && c2.last_amount === 20, 'client search: each policy has its own latest payment');
  ok(dan.last_paid.date === '2026-04-08' && dan.last_paid.amount === 40, 'client search: a statement with a clawback and an advance nets out');
}

// Client history: every payment and status change, policy by policy, runs collapsed.
{
  const H = 'HIST, HAL', MS = 'AETNA MED SUPP', weeks = [];
  const day = w => new Date(Date.UTC(2025, 0, 1) + w * 7 * 864e5).toISOString().slice(0, 10);
  for (let w = 0; w <= 60; w++) weeks.push([]);
  weeks[0].push(item('advances', 'H1', H, MS, 'Aetna', 240));
  // Monthly residual (every 4 weeks) at $20 for six payments, then two missed, then back at $20 x2,
  // then a rate cut to $14 for three payments.
  for (const w of [4, 8, 12, 16, 20, 24]) weeks[w].push(item('commission', 'H1', H, MS, 'Aetna', 20));
  for (const w of [36, 40]) weeks[w].push(item('commission', 'H1', H, MS, 'Aetna', 20));
  for (const w of [44, 48, 52]) weeks[w].push(item('commission', 'H1', H, MS, 'Aetna', 14));
  weeks[44].push(item('commission', 'H1', H, MS, 'Aetna', 0));                  // a $0 line adds nothing
  // A second policy: written, paid twice, clawed back under another spelling of the name.
  weeks[10].push(item('advances', 'H2', H, 'WELLCARE PDP', 'Wellcare', 80));
  for (const w of [14, 18]) weeks[w].push(item('commission', 'H2', H, 'WELLCARE PDP', 'Wellcare', 5));
  weeks[20].push(item('chargebacks', 'H2', 'HIST, HAL J', 'WELLCARE PDP', 'Wellcare', -40));
  // Medicare Advantage written this year: residual starts in January.
  weeks[58].push(item('advances', 'H3', H, 'HUMANA MEDADVANTAGE', 'Humana', 300));
  // Somebody else's policy with the same number as nobody here; a pending statement is ignored.
  weeks[30].push(item('advances', 'X1', 'ELSE, EVE', MS, 'Aetna', 100));
  const recsH = weeks.map((items, w) => mk(day(w), items));
  recsH.push(mk(day(61), [item('commission', 'H1', H, MS, 'Aetna', 99)], { pending: true }));
  const S = buildSummary(recsH, {}), hal = S.clients.list.find(c => c.client === H), hist = hal.history;
  const of = (pol, k) => hist.filter(e => e.p === pol && e.k === k);
  ok(Array.isArray(hist) && hist.length, 'history: each client carries a history');
  eq(of('H1', 'written').length, 1, 'history: written once');
  eq(of('H1', 'written')[0].a, 240, 'history: written with its new-business commission');
  const runs = of('H1', 'residual');
  eq(runs.length, 3, 'history: residual collapses into runs, split by a gap and by an amount change');
  ok(runs[0].n === 6 && runs[0].u === 20 && runs[0].a === 120 && runs[0].d === day(4) && runs[0].e === day(24), 'history: a run has its payments, usual amount, total and dates');
  ok(runs[1].resumed && runs[1].n === 2 && runs[1].w == null, 'history: the run after a gap is marked resumed');
  ok(runs[2].w === 20 && runs[2].u === 14 && runs[2].n === 3, 'history: an amount change says what it was before');
  const gap = of('H1', 'gap');
  ok(gap.length === 1 && gap[0].d === day(24) && gap[0].e === day(36) && gap[0].days === 84 && gap[0].missed === 2, 'history: a gap says how long and about how many payments');
  ok(!hist.some(e => e.a === 99), 'history: pending statements are left out');
  eq(of('H2', 'chargeback').length, 1, 'history: a clawback filed under another spelling of the name still lands on the policy');
  eq(of('H2', 'chargeback')[0].a, -40, 'history: the clawback amount');
  ok(of('H3', 'waiting').length === 1 && of('H3', 'waiting')[0].from === day(58).slice(0, 4) * 1 + 1 + '-01', 'history: MA written this year waits for January');
  ok(!hist.some(e => e.p === 'X1'), 'history: another client\'s policy stays theirs');
  const ends = hist.map(e => e.e || e.d);
  ok(ends.every((d, i) => !i || ends[i - 1] <= d), 'history: oldest first, by when each event ends');
  // Residual stopped (no chargeback, nothing in months) and a rewrite into a newer policy.
  const lone = [mk('2025-01-01', [item('advances', 'L1', 'LONE, LU', MS, 'Aetna', 200)]),
    mk('2025-02-01', [item('commission', 'L1', 'LONE, LU', MS, 'Aetna', 10)]),
    mk('2025-03-01', [item('commission', 'L1', 'LONE, LU', MS, 'Aetna', 10)]),
    mk('2025-09-01', [item('advances', 'Z1', 'OTHER, OZ', 'WELLCARE PDP', 'Wellcare', 50)])];
  const lu = buildSummary(lone, {}).clients.list.find(c => c.client === 'LONE, LU').history;
  ok(lu.some(e => e.k === 'stopped' && e.p === 'L1' && e.d === '2025-03-01'), 'history: residual that stopped says since when');
  const pols = [{ client: 'RE, RAY', policy: 'R1', family: 'Med Supp', status: 'No', loss_type: 'rewrite', rewritten_into: 'R2', lastResidual: '2025-02-01', firstAdvance: '2025-01-01' },
    { client: 'RE, RAY', policy: 'R2', family: 'Med Supp', status: 'Yes', firstAdvance: '2025-03-01' }];
  const ray = buildClientHistory([mk('2025-01-01', [item('advances', 'R1', 'RE, RAY', MS, 'Aetna', 200)]), mk('2025-02-01', [item('commission', 'R1', 'RE, RAY', MS, 'Aetna', 9)]),
    mk('2025-03-01', [item('advances', 'R2', 'RE, RAY', MS, 'Mutual', 220)])], pols)['RE, RAY'];
  ok(ray.some(e => e.k === 'rewritten' && e.p === 'R1' && e.to === 'R2') && !ray.some(e => e.k === 'stopped'), 'history: a rewrite names the new policy instead of calling it stopped');
  eq(Object.keys(buildClientHistory([], [])).length, 0, 'history: no statements, no history');
}

// ---- Year-end report: the year by quarter and by carrier, and what a 1099 check needs ----
{
  const MA = 'HUMANA MEDADVANTAGE', MS = 'AETNA MED SUPP PLAN G';
  const fee = (r, amt) => { r.pay_period_net += amt; return r; };   // a fee the sections don't carry
  const ty = [
    mk('2024-12-27', [item('advances', 'Y0', 'OLD, OLA', MA, 'Humana', 100)]),
    mk('2025-01-08', [item('advances', 'Y1', 'ONE, ANN', MA, 'Humana', 300)]),
    mk('2025-02-12', [item('commission', 'Y1', 'ONE, ANN', MA, 'Humana', 25), item('advances', 'Y2', 'TWO, TOM', MS, 'Aetna', 200)]),
    mk('2025-05-14', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18), item('chargebacks', 'Y1', 'ONE, ANN', MA, 'Humana', -150)]),
    mk('2025-06-11', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18)], { pending: true }),
    fee(mk('2025-08-13', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18)]), -12),
    mk('2025-12-24', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 18), item('advances', 'Y3', 'THREE, TIA', MA, 'Humana', 320)]),
    mk('2026-01-07', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 20), item('commission', 'Y3', 'THREE, TIA', MA, 'Humana', 26)]),
    mk('2026-02-11', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 20)]),
  ];
  // a trip award booked and reversed the same week (net $0 cash, imputed value $500)
  const tripWeek = mk('2025-08-20', [item('commission', 'TRIP 1099', '1099 TRIP AWARD', 'MISC', 'Bonus / Adjustment', 500),
    item('chargebacks', 'TRIP 1099', '1099 TRIP AWARD', 'MISC', 'Bonus / Adjustment', -500)]);
  const S = buildSummary(ty.concat([tripWeek]), {});
  const T = S.tax_years;
  eq(T.years.map(y => y.year).join(), '2024,2025,2026', 'year-end: one entry per year, oldest first');
  const Y = T.years.find(y => y.year === 2025);
  eq(Y.statements, 6, 'year-end: statements counted (the no-pay one left out, the trip week counted)');
  eq(Y.first + ' ' + Y.last, '2025-01-08 2025-12-24', 'year-end: first and last statement');
  ok(Y.complete, 'year-end: a year with a later year after it is complete');
  eq(Y.totals.advances, 820, 'year-end: new business');
  eq(Y.totals.residual, 25 + 18 + 18 + 18, 'year-end: residual (no-pay week left out)');
  eq(Y.totals.chargebacks, -150, 'year-end: chargebacks (the trip reversal is not one)');
  eq(Y.totals.other, -12, 'year-end: a fee the sections don\'t carry');
  eq(Y.totals.net, 820 + 79 - 150 - 12, 'year-end: net');
  const yr = S.years.find(y => y.year === 2025);
  eq(Y.totals.net, yr.net, 'year-end: the same net as the rest of Roost');
  eq(Y.quarters.length, 4, 'year-end: four quarters, always');
  eq(Y.quarters.map(q => q.statements).join(), '2,1,2,1', 'year-end: statements per quarter');
  eq(Y.quarters[0].net, 300 + 25 + 200, 'year-end: Q1 net');
  eq(Y.quarters[1].net, 18 - 150, 'year-end: Q2 net, with the chargeback');
  eq(Y.quarters[2].other, -12, 'year-end: the fee lands in its quarter');
  eq(Y.quarters[3].months, 'Oct–Dec', 'year-end: quarter months');
  eq(round(Y.quarters.reduce((s, q) => s + q.net, 0)), Y.totals.net, 'year-end: quarters add up to the year');
  const hum = Y.by_carrier.find(c => c.carrier === 'Humana'), aet = Y.by_carrier.find(c => c.carrier === 'Aetna');
  ok(hum && aet && Y.by_carrier[0] === hum, 'year-end: carriers, biggest first');
  eq(hum.net, 300 + 25 - 150 + 320, 'year-end: a carrier\'s net is after its chargebacks');
  eq(hum.chargebacks, -150, 'year-end: a carrier\'s chargebacks');
  eq(hum.quarters.join(), '325,-150,0,320', 'year-end: a carrier\'s quarters');
  eq(aet.net, 200 + 18 * 3, 'year-end: Aetna');
  ok(!Y.by_carrier.some(c => c.carrier === 'Bonus / Adjustment'), 'year-end: trip legs aren\'t a carrier\'s pay');
  ok(Y.unassigned && Y.unassigned.net === -12 && Y.unassigned.quarters[2] === -12, 'year-end: the fee is not on a carrier');
  eq(round(Y.by_carrier.reduce((s, c) => s + c.net, 0) + Y.unassigned.net), Y.totals.net, 'year-end: carriers plus the rest add up to the year');
  eq(Y.trip_imputed, 500, 'year-end: imputed trip value (on a 1099, not in cash)');
  ok(Y.edges.last && Y.edges.last.date === '2025-12-24' && Y.edges.last.by_carrier.Humana === 320 && Y.edges.last.by_carrier.Aetna === 18, 'year-end: the statement at the end of the year, by carrier');
  ok(Y.edges.next_first && Y.edges.next_first.date === '2026-01-07' && Y.edges.next_first.net === 46 && Y.edges.next_first.by_carrier.Humana === 26, 'year-end: next year\'s first statement, by carrier');
  const Y24 = T.years.find(y => y.year === 2024);
  ok(Y24.edges.last && Y24.edges.next_first.date === '2025-01-08', 'year-end: edges for an earlier year too');
  eq(Y24.unassigned, null, 'year-end: nothing off the carriers, no extra row');
  const Y26 = T.years.find(y => y.year === 2026);
  ok(!Y26.complete && Y26.next_due && Y26.edges.next_first === null, 'year-end: the latest year is not over yet');
  eq(Y26.quarters[1].statements, 0, 'year-end: a quarter with no statements yet');
  eq(T.latest_year, 2026, 'year-end: latest year');
  eq(T.default_year, 2025, 'year-end: in filing season (Jan to Apr), opens on the year that just ended');
  // Mid-year: opens on the current year; a mid-year statement isn't a year-end edge.
  const mid = buildTaxYears(ty.filter(r => !r.pending).concat([mk('2026-06-10', [item('commission', 'Y2', 'TWO, TOM', MS, 'Aetna', 20)])]));
  eq(mid.default_year, 2026, 'year-end: after April, opens on the current year');
  // A December statement whose next one is due in January closes the year.
  const dec = buildTaxYears([mk('2025-12-03', []), mk('2025-12-17', []), mk('2025-12-31', [item('advances', 'D1', 'DEC, DI', MA, 'Humana', 90)])]);
  ok(dec.years[0].complete, 'year-end: the next statement due in January closes the year');
  ok(!buildTaxYears([mk('2025-12-03', []), mk('2025-12-10', [])]).years[0].complete, 'year-end: another December statement due: not over');
  const none = buildTaxYears([]);
  ok(none.years.length === 0 && none.default_year === null, 'year-end: no statements, no years');

  // Estimated tax: the IRS periods (Jan–Mar, Apr–May, Jun–Aug, Sep–Dec), not calendar quarters.
  const E = Y.est_periods;
  eq(E.length, 4, 'estimated tax: four payments');
  eq(E.map(p => p.from + '/' + p.to).join(), '2025-01-01/2025-03-31,2025-04-01/2025-05-31,2025-06-01/2025-08-31,2025-09-01/2025-12-31', 'estimated tax: the IRS periods');
  eq(E.map(p => p.months).join(), '3,5,8,12', 'estimated tax: months into the year at the end of each (to annualize)');
  eq(E.map(p => p.due).join(), '2025-04-15,2025-06-16,2025-09-15,2026-01-15', 'estimated tax: due dates (June 15, 2025 was a Sunday; the last is next January)');
  eq(E.map(p => p.statements).join(), '2,1,2,1', 'estimated tax: statements in each period (the no-pay one left out)');
  eq(E.map(p => p.net).join(), '525,-132,6,338', 'estimated tax: net pay in each period, after chargebacks and fees');
  eq(E[2].trip_imputed, 500, 'estimated tax: trip awards count as income where they were booked');
  eq(E.map(p => p.income).join(), '525,-132,506,338', 'estimated tax: income = net pay + trip awards');
  eq(E.map(p => p.income_to_date).join(), '525,393,899,1237', 'estimated tax: income to the end of each period');
  eq(E[3].income_to_date, round(Y.totals.net + Y.trip_imputed), 'estimated tax: the year\'s income, all told');
  ok(E.every(p => p.status === 'closed' && p.months_so_far === p.months), 'estimated tax: a finished year is closed');
  eq(E[1].label + ' ' + E[1].n, '2nd payment 2', 'estimated tax: labels');
  const E26 = Y26.est_periods;
  eq(E26.map(p => p.status).join(), 'open,ahead,ahead,ahead', 'estimated tax: this year: the first period is under way, the rest ahead');
  eq(E26[0].months_so_far, round(42 / 365 * 12), 'estimated tax: an open period annualizes over the months so far (to the latest statement)');
  ok(E26.slice(1).every(p => p.months_so_far === 0 && p.income === 0), 'estimated tax: periods ahead have nothing yet');
  eq(E26[0].income, 66, 'estimated tax: this year so far');
  eq(T.years.find(y => y.year === 2024).est_periods.map(p => p.income).join(), '0,0,0,100', 'estimated tax: a first year that started in the fall');
  // A period is closed once the next statement falls after it, even before the year is over.
  const jun = buildTaxYears([mk('2026-05-20', []), mk('2026-05-27', [item('advances', 'J1', 'JUN, JO', MA, 'Humana', 40)])]).years[0].est_periods;
  eq(jun.map(p => p.status).join(), 'closed,closed,ahead,ahead', 'estimated tax: the next statement (June 3) is in the next period: May\'s is closed');
  eq(jun[1].income + ' ' + jun[1].months_so_far, '40 5', 'estimated tax: a closed period annualizes over its own months');
  // IRS due dates: weekends and DC holidays move to the next business day.
  eq(irsDueDate('2026-04-15'), '2026-04-15', 'due date: a weekday stays');
  eq(irsDueDate('2024-01-15'), '2024-01-16', 'due date: Martin Luther King Jr. Day');
  eq(irsDueDate('2023-04-15'), '2023-04-18', 'due date: a Saturday, then Emancipation Day observed Monday');
  eq(irsDueDate('2022-04-15'), '2022-04-18', 'due date: Emancipation Day observed on Friday the 15th');
  eq(irsDueDate('2028-01-15'), '2028-01-18', 'due date: a Saturday, then MLK Day');
  eq(irsDueDate('2025-09-15'), '2025-09-15', 'due date: September');
}

// Follow-ups (followups.js, in the summary as DATA.followups): who to call, and the marks saved in the profile.
{
  const fu = require('../followups.js');
  const MAP = 'HUMANA MEDADVANTAGE PPO', SUPP = 'AETNA MEDICARE SUPP PLAN G', DEN = 'DENTAL VISION PLAN';
  const weeks = ['2026-06-03', '2026-06-10', '2026-07-01', '2026-08-05', '2026-09-02', '2026-09-09', '2026-09-16'];
  const recs = weeks.map(d => mk(d, []));
  // NEW: MA written Aug 5 (inside the 90-day window as of Sep 16), plus a dental line (no cross-sell for her)
  recs[3].items.push(item('advances', 'N1', 'NEW, NORA', MAP, 'Humana', 400), item('advances', 'N2', 'NEW, NORA', DEN, 'Humana', 50));
  // OLD: MA written in June: past day 90 by Sep 16
  recs[0].items.push(item('advances', 'O1', 'OLD, OSCAR', MAP, 'Humana', 300));
  // CB: an annuity clawed back Sep 2 with nothing written since
  recs[1].items.push(item('advances', 'C1', 'BACK, CARL', 'ATHENE PERF ELITE 10', 'Athene', 2000));
  recs[4].items.push(item('chargebacks', 'C1', 'BACK, CARL', 'ATHENE PERF ELITE 10', 'Athene', -2000));
  // LAPSE: Med Supp residual in June and July, then nothing for 11 weeks
  recs[0].items.push(item('advances', 'L1', 'GONE, GINA', SUPP, 'Aetna', 200));
  for (const i of [0, 2]) recs[i].items.push(item('commission', 'L1', 'GONE, GINA', SUPP, 'Aetna', 30));
  // keep OSCAR and NORA's residual going so they read as active
  for (const i of [4, 5, 6]) recs[i].items.push(item('commission', 'O1', 'OLD, OSCAR', MAP, 'Humana', 25), item('commission', 'N2', 'NEW, NORA', DEN, 'Humana', 5));
  const S = buildSummary(recs, { today: '2026-09-20' }), F = S.followups;
  const by = k => F.items.filter(i => i.kind === k);
  eq(F.as_of, '2026-09-16', 'follow-ups: as of the newest statement');
  eq(by('ma_window').map(i => i.client).join(), 'NEW, NORA', 'follow-ups: MA inside the 90-day window (not one past it)');
  const w = by('ma_window')[0];
  ok(w.amount === 400 && w.date === '2026-08-05' && w.due === '2026-11-03' && w.days_left === 44, 'follow-ups: the window\'s commission, close date and days left (from today, Sep 20, not the statement of Sep 16)');
  const cb = by('chargeback')[0];
  ok(cb && cb.client === 'BACK, CARL' && cb.amount === 2000 && cb.date === '2026-09-02', 'follow-ups: a fresh chargeback with no rewrite, what was clawed back');
  const lp = by('lapse')[0];
  ok(lp && lp.client === 'GONE, GINA' && lp.date === '2026-07-01' && lp.amount > 300 && lp.amount < 420, 'follow-ups: residual that stopped, about a year of it');
  ok(by('cross_sell').some(i => i.client === 'OLD, OSCAR' && /Dental/.test(i.missing)) && !by('cross_sell').some(i => i.client === 'NEW, NORA' && /Dental/.test(i.missing)),
    'follow-ups: cross-sell for a Medicare client without dental, not for one with it');
  eq(F.items.slice(0, 3).map(i => i.kind).join(), 'ma_window,chargeback,lapse', 'follow-ups: windows first, then chargebacks, stops, cross-sell');
  ok(F.items.every(i => /^[0-9a-f]{12}$/.test(i.id)) && new Set(F.items.map(i => i.id)).size === F.items.length, 'follow-ups: each has its own 12-hex id');
  eq(w.id, fu.fuId('ma_window', 'NEW, NORA', 'N1'), 'follow-ups: the id is the same on every run (and on the phone)');
  ok(!JSON.stringify(F.state).includes('NORA'), 'follow-ups: saved marks hold no names');
  eq(F.counts.urgent, 3, 'follow-ups: three calls that can\'t wait');
  eq(F.counts.at_stake, round(400 + 2000 + lp.amount), 'follow-ups: what those calls protect');
  // Marks from the profile
  let st = fu.applyAction({}, { id: w.id, action: 'done' }, '2026-09-20').state;
  st = fu.applyAction(st, { id: cb.id, action: 'snooze', days: 14 }, '2026-09-20').state;
  const S2 = buildSummary(recs, { today: '2026-09-21', profile: { followups: st } }).followups;
  const g = id => S2.items.find(i => i.id === id);
  ok(g(w.id).status === 'done' && g(w.id).done_at === '2026-09-20' && g(cb.id).status === 'snoozed' && g(cb.id).until === '2026-10-04', 'follow-ups: done and snoozed marks apply');
  ok(S2.counts.urgent === 1 && S2.counts.done === 1 && S2.counts.done_week === 1 && S2.counts.snoozed === 1, 'follow-ups: counts follow the marks');
  eq(buildSummary(recs, { today: '2026-10-04', profile: { followups: st } }).followups.items.find(i => i.id === cb.id).status, 'open', 'follow-ups: a snooze ends on its date');
  eq(fu.applyAction(st, { id: w.id, action: 'reopen' }, '2026-09-22').status, 'open', 'follow-ups: reopen');
  eq(fu.applyAction(st, { id: w.id, action: 'reopen' }, '2026-09-22').state[w.id].s, 'open', 'follow-ups: reopen is kept as a mark, so a browser\'s copy and the saved one merge');
  assert.throws(() => fu.applyAction({}, { id: 'NOTANID', action: 'done' }), /invalid/); n++;
  assert.throws(() => fu.applyAction({}, { id: w.id, action: 'snooze', days: 120 }), /1-90/); n++;
  // What /api/profile keeps (desktop and phone)
  const clean = fu.sanitizeState({ [w.id]: { s: 'done', at: '2026-09-20', extra: 'x' }, abcdefabcdef: { s: 'snooze' }, ['0'.repeat(12)]: { s: 'nope' },
    '__proto__': { s: 'done' }, 'ABCDEF123456': { s: 'done' }, ['1'.repeat(12)]: { s: 'snooze', until: '2026-10-01', at: 'yesterday' } });
  eq(JSON.stringify(clean), JSON.stringify({ [w.id]: { s: 'done', at: '2026-09-20' }, ['1'.repeat(12)]: { s: 'snooze', until: '2026-10-01' } }), 'follow-ups: saved marks are tidied (ids, kinds, dates)');
  ok(Object.keys(fu.sanitizeState(Array.from({ length: 1600 }, (_, i) => i).reduce((o, i) => (o[i.toString(16).padStart(12, '0')] = { s: 'done', at: '2026-01-01' }, o), {}))).length === 1500, 'follow-ups: at most 1,500 marks kept');
  eq(Object.keys(fu.sanitizeState(null)).length + Object.keys(fu.sanitizeState([1])).length, 0, 'follow-ups: nothing saved yet');
}

// Getting started: the checklist's saved state rides along in the summary, tidied.
{
  const { onboardingState } = require('../aggregate.js');
  eq(JSON.stringify(buildSummary([mk('2026-01-07', [])], { profile: { onboarding: { hidden: true, skipped: ['goal', 'review', 'goal'] } } }).onboarding),
    '{"hidden":true,"skipped":["goal"]}', 'onboarding: hidden and the optional steps skipped');
  eq(JSON.stringify(onboardingState([1])), '{"hidden":false,"skipped":[]}', 'onboarding: nothing saved');
}

// product families: the same rules in Roost and HiStak. GTL Advantage Plus names states (".../KY/MA/ND") but is not
// Medicare Advantage; these carriers' product names carry none of the usual family keywords.
{
  const fam = { 'GTL ADV PLUS KY/MA/ND': 'Hospital / Supplemental', 'D/V SHIELD': 'Dental / Vision', 'PERF ANNE ELITE 7': 'Annuity',
    'SAFE INCOME PLUS': 'Annuity', 'PATHSETTER': 'Life / Final Expense', 'PERM PRO 2': 'Life / Final Expense', 'HUMANA MEDADVANTAGE PPO': 'Medicare Advantage' };
  const s = buildSummary([mk('2026-01-07', Object.keys(fam).map((p, i) => item('advances', 'F' + i, 'FAMILY, TEST' + i, p, 'Test Carrier', 100)))]);
  const got = Object.fromEntries(s.products.by_family.map(f => [f.key, f.policies]));
  const want = {}; for (const f of Object.values(fam)) want[f] = (want[f] || 0) + 1;
  assert.deepStrictEqual(got, want, 'product families: ' + JSON.stringify(got)); n++;
}

console.log('aggregate: ' + n + ' checks passed');
