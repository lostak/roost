'use strict';
// Aggregate tests — zero dependencies, synthetic records only (no PII).
// Run: node test/aggregate.test.js
const assert = require('assert');
const { buildSummary, buildMonthChanges, buildAnniversaries, buildMonthLedger } = require('../aggregate.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };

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
  mk('2026-01-21', [item('advances', 'Q9', 'OTHER, BOB', 'HUMANA MEDADVANTAGE', 'Humana', 300)]),
  mk('2026-01-28', [item('commission', 'P1', 'TEST, ALICE', 'ATHENE PERF ELITE 10', 'Athene', 20)], { pending: true }),
  mk('2026-02-04', [item('chargebacks', 'P1', 'TEST, ALICE', 'ATHENE PERF ELITE 10', 'Athene', -100),
                    item('advances', 'P2', 'TEST, ALICE', 'ATHENE PERF ELITE 15', 'Athene', 600, 1200)]),
  mk('2026-02-11', [item('chargebacks', 'Q9', 'OTHER, BOB', 'HUMANA MEDADVANTAGE', 'Humana', -80),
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
ok(cbComp && /rewrites.*excluded|excluded/.test(cbComp.detail),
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
  const c = buildSummary(cv, {}).convention;
  eq(c.pay_lag_days, 0, 'convention: no issue->payment lag by default');
  eq(Math.round(c.personal_points), 600 + 1500 + 600 + 600, 'convention: personal = Feb advance + as-earned new + your split shares');
  eq(Math.round(c.downline_points), 1200 + 600, 'convention: downline = solo downline policy + their split share (peer share counts nowhere)');
  eq(Math.round(c.combined_points), Math.round(c.personal_points + c.downline_points), 'convention: combined = personal + downline');
  ok(!c.policies.some(p => p.policy === 'ANNTRAIL' || p.policy === 'OLDH' || p.policy === 'JANADV'),
    'convention: annuity trails, the existing book and pre-window payments are not credited');
  // Short history: a policy already on the books first "appears" at the earliest statement; it must not count.
  const short = buildSummary(cv.filter(r => r.date >= '2026-02-04'), {}).convention;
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

console.log('aggregate: ' + n + ' checks passed');
