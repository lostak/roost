'use strict';
// Convention (ASB incentive trip) points, checked against figures worked out by hand. The same file in Roost and
// HiStak (listed in test/parity.test.js SHARED): the two apps must count the trip the same way. What it pins:
//   - the window runs on each policy's first payment, no lag by default (ASB credits a policy once it's issued and paid);
//   - an as-earned policy (no advance, only commission lines) counts from its first payment, unless it was already on
//     the books before the earliest statement (first pays within 45 days of it) or it's an annuity trail;
//   - an earlier same-family policy for the same client makes the new one a replacement only if it stopped paying
//     within 60 days of the new one (two policies both still paying are not a replacement);
//   - a split with a downline agent keeps your share as personal and their share as downline; a policy your downline
//     wrote outright is all downline.
// Synthetic data only, zero dependencies. Run: node test/convention.test.js
process.env.TZ = 'UTC';
const assert = require('assert');
const { buildSummary } = require('../aggregate.js');

let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const item = (section, policy, client, product, carrier, payable, premium, agents) =>
  ({ section, policy, client, product, carrier, premium: premium || 0, comm_pct: 0, payable, agents: agents || [] });
const mk = (date, items) => {
  const sum = s => Math.round(items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0) * 100) / 100;
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Pat Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null,
    pay_period_net: Math.round((adv + res + cb) * 100) / 100, advances_total: adv, residual_total: res, chargebacks_total: cb,
    pending_total: 0, ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items };
};
const MA = ['HUMANA MEDADVANTAGE PPO', 'Humana'], MS = ['AETNA MEDICARE SUPP PLAN G', 'Aetna'];
const HOSP = ['AFLAC HOSPITAL INDEMNITY', 'Aflac'], ANN = ['ATHENE PERF ELITE 10', 'Athene'];
const PEER = [{ name: 'PEER PAULA', level: 50 }], DL100 = [{ name: 'DOWN DANA', level: 100 }], DL50 = [{ name: 'DOWN DANA', level: 50 }];
// The hand book (the earliest statement is Dec 3 2025, so as-earned policies count from Jan 17 2026):
//   R0 Humana MA, OLD AL, paying since before Dec 3; last pays Dec 3      -> R1 (Feb 4) replaces it: excluded
//   K0 Humana MA, TWO TIA, still paying through Jun 3                     -> K1 (Feb 4) is NOT a replacement: 2,000
//   E0 Aflac hospital, as-earned from Dec 3 (an old policy)              -> not new business
//   T0 Athene annuity trail, first pays Feb 4                            -> a trail, never new business
//   L1 Humana MA advance Jan 28, before the window opens Feb 1           -> outside the window
//   A1 Humana MA advance 300, yours alone                                -> 2,000 personal
//   A2 Aetna Med Supp $100/mo, 50% with a peer (not downline), adv 150   -> 100 x 12 x 125% = 1,500 x 50% = 750 personal
//   D1 Humana MA your downline wrote outright (DOWN DANA at 100), adv 90 -> 2,000 downline
//   D2 Aetna Med Supp $200/mo, 50% with DOWN DANA, adv 100               -> 3,000: 1,500 personal + 1,500 downline
//   H1 Aflac hospital $40/mo as-earned (no advance), first pays Feb 4    -> 40 x 12 x 250% = 1,200 personal
//   K1 Humana MA advance 280                                             -> 2,000 personal
const BOOK = () => [
  mk('2025-12-03', [item('commission', 'R0', 'OLD, AL', ...MA, 30), item('commission', 'K0', 'TWO, TIA', ...MA, 30),
    item('commission', 'E0', 'EARLY, ED', ...HOSP, 10, 35)]),
  mk('2026-01-28', [item('advances', 'L1', 'LATE, LOU', ...MA, 300), item('commission', 'K0', 'TWO, TIA', ...MA, 30),
    item('commission', 'E0', 'EARLY, ED', ...HOSP, 10, 35)]),
  mk('2026-02-04', [
    item('advances', 'A1', 'NEW, NAN', ...MA, 300),
    item('advances', 'A2', 'SUPP, SAL', ...MS, 150, 100, PEER),
    item('advances', 'D1', 'DOWN, ONE', ...MA, 90, 0, DL100),
    item('advances', 'D2', 'DOWN, TWO', ...MS, 100, 200, DL50),
    item('commission', 'H1', 'HOSP, HAL', ...HOSP, 12, 40),
    item('commission', 'T0', 'TRAIL, TED', ...ANN, 50, 80000),
    item('advances', 'R1', 'OLD, AL', ...MA, 310),
    item('advances', 'K1', 'TWO, TIA', ...MA, 280),
    item('commission', 'K0', 'TWO, TIA', ...MA, 30)]),
  mk('2026-04-01', [item('commission', 'K0', 'TWO, TIA', ...MA, 30), item('commission', 'H1', 'HOSP, HAL', ...HOSP, 12, 40)]),
  mk('2026-06-03', [item('commission', 'K0', 'TWO, TIA', ...MA, 30), item('commission', 'K1', 'TWO, TIA', ...MA, 25)]),
];

// ---- the default: no lag, the window is Feb 1 2026 to Jan 31 2027 by first payment ----
{
  const C = buildSummary(BOOK(), { today: '2026-06-10', profile: {} }).convention;
  eq([C.pay_lag_days, C.pay_window], [0, { start: '2026-02-01', end: '2027-01-31' }], 'no lag by default: the window is the issue window');
  const pts = Object.fromEntries(C.policies.map(p => [p.policy, [p.points, p.self_share, p.excluded, p.auto_replacement]]));
  eq(pts, {
    A1: [2000, 100, false, false], K1: [2000, 100, false, false], D2: [1500, 50, false, false], H1: [1200, 100, false, false],
    A2: [750, 50, false, false], R1: [2000, 100, true, true], D1: [0, 0, false, false],
  }, 'each policy in the window: its points, your share and whether it was taken out as a replacement');
  // personal: A1 2,000 + K1 2,000 + D2 1,500 + H1 1,200 + A2 750 = 7,450; MA 4,000 of it, non-MA 3,450 (46%, under half)
  eq([C.points, C.points_ma, C.points_nonma, C.nonma_share, C.nonma_rule_met], [7450, 4000, 3450, 0.46, false], 'personal points');
  // apps: the five you hold a share of (R1 is a replacement; D1 is all downline)
  eq([C.apps, C.auto_replacements], [5, 1], 'apps and replacements');
  // downline: D1 2,000 + D2 1,500 = 3,500; combined 7,450 + 3,500 = 10,950
  eq([C.downline_points, C.combined_points], [3500, 10950], 'downline and combined points');
  // first-year commission paid to you: advances on counted policies you're on (A1 300, A2 150, D2 100, K1 280) = 830;
  // D1 (your downline's alone), R1 (a replacement) and L1 (before the window) are left out
  eq(C.fyc, 830, 'first-year commission');
  eq(C.by_family.map(f => [f.family, f.policies, f.points]),
    [['Medicare Advantage', 2, 4000], ['Med Supp', 2, 2250], ['Hospital / Supplemental', 1, 1200]], 'by line: yours, so D1 (your downline wrote it) is not in it');
  eq(C.by_family.reduce((a, f) => a + f.policies, 0), C.apps, 'the lines add up to the applications');
  eq(C.personal_series, [{ date: '2026-02-04', points: 7450 }], 'all of it credited on Feb 4');
}

// ---- forcing a replacement back in, and a lag set by hand ----
{
  const C = buildSummary(BOOK(), { today: '2026-06-10', profile: { convention_include: ['R1'] } }).convention;
  eq([C.points, C.apps, C.auto_replacements], [9450, 6, 1], 'R1 forced in: 7,450 + 2,000, six apps (still flagged as an auto replacement)');
  const L = buildSummary(BOOK(), { today: '2026-06-10', profile: { convention_pay_lag_days: 30 } }).convention;
  // a 30-day lag moves the window to Mar 3 2026 - Mar 2 2027: nothing in this book first pays inside it
  eq([L.pay_lag_days, L.pay_window, L.points, L.apps], [30, { start: '2026-03-03', end: '2027-03-02' }, 0, 0], 'a 30-day lag set by hand');
}

console.log(`convention: ${n} checks passed`);
