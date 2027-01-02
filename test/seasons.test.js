'use strict';
// AEP / OEP season planner (seasons.js, in the summary as DATA.seasons). Synthetic policies only.
// Run: node test/seasons.test.js
const assert = require('assert');
const { buildSeasons, seasonWindow, seasonOf, seasonOfSale, sanitizeTargets } = require('../seasons.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// windows
const aep = seasonWindow('AEP', 2025);
eq([aep.key, aep.start, aep.end, aep.count_to, aep.medicare_to, aep.weeks], ['aep-2025', '2025-10-15', '2025-12-07', '2025-12-21', '2025-12-31', 12], 'AEP: Oct 15 - Dec 7, counted two weeks past, its Medicare plans to the day they start');
const oep = seasonWindow('oep', 2026);
eq([oep.key, oep.label, oep.start, oep.end, oep.count_to], ['oep-2026', 'OEP 2026', '2026-01-01', '2026-03-31', '2026-04-14'], 'OEP: Jan 1 - Mar 31');
eq(seasonOf('2025-12-20').key, 'aep-2025', 'a statement two weeks after Dec 7 still counts for AEP');
eq(seasonOf('2025-12-22'), null, 'after that, no season');
eq(seasonOf('2026-04-10').key, 'oep-2026', 'OEP runs into April by two weeks');
eq(seasonOf('2026-07-01'), null, 'summer: no season');
eq(seasonOf('junk'), null, 'junk date: no season');

// targets: allowlisted keys, whole numbers, in range, nothing else
eq(sanitizeTargets({ 'aep-2026': { apps: '40', commission: 15000.4 }, 'oep-2027': { apps: 0 }, 'xyz-2026': { apps: 3 },
  'aep-1999': { apps: 3 }, __proto__: { apps: 3 }, 'oep-2026': { apps: -2, commission: 'lots' }, 'aep-2025': { apps: 1e9, commission: 500 } }),
  { 'aep-2026': { apps: 40, commission: 15000 }, 'aep-2025': { commission: 500 } }, 'targets are tidied');
eq(sanitizeTargets(null), {}, 'no targets');
eq(sanitizeTargets([1, 2]), {}, 'a list is not targets');
const many = {}; for (let y = 2030; y < 2060; y++) { many['aep-' + y] = { apps: 1 }; many['oep-' + y] = { apps: 1 }; }
const kept = sanitizeTargets(many);
ok(Object.keys(kept).length === 40 && kept['aep-2059'] && !kept['oep-2030'], 'at most 40 seasons, the newest kept');

// a small synthetic book
const P = (o) => Object.assign({ client: 'SAMPLE, A', policy: 'P', carrier: 'Humana', product: 'HUMANA MEDADVANTAGE PPO', family: 'Medicare Advantage',
  advances: 300, chargebacks: 0, status: 'Yes', hasChargeback: false, firstAdvance: null, firstResidual: null, lastResidual: null, reenrolled: false, loss_type: null }, o);
const pols = [
  // members going into AEP 2025, paying residual
  P({ client: 'KEEP, A', policy: 'K1', firstAdvance: '2024-11-01', firstResidual: '2025-01-20', lastResidual: '2026-04-20' }),
  P({ client: 'LOST, B', policy: 'L1', family: 'Part D (PDP)', carrier: 'Wellcare', product: 'WELLCARE PDP', firstAdvance: '2024-11-05', firstResidual: '2025-01-20', lastResidual: '2026-01-10', status: 'No', loss_type: 'lapse' }),
  P({ client: 'MOVED, C', policy: 'M1', firstAdvance: '2024-11-05', firstResidual: '2025-01-20', lastResidual: '2025-12-20', status: 'No', reenrolled: true }),
  // AEP 2025 sales: a new client, a plan change for an existing one, a Med Supp, one charged back
  P({ client: 'NEW, D', policy: 'N1', firstAdvance: '2025-10-20', advances: 350, status: 'Yes', firstResidual: '2026-01-20', lastResidual: '2026-04-20' }),
  P({ client: 'MOVED, C', policy: 'M2', firstAdvance: '2025-11-10', advances: 250, firstResidual: '2026-01-20', lastResidual: '2026-04-20' }),
  P({ client: 'SUPP, E', policy: 'S1', family: 'Med Supp', carrier: 'Aetna', product: 'AETNA MED SUPP G', firstAdvance: '2025-12-19', advances: 260, status: 'Yes', firstResidual: '2026-01-20', lastResidual: '2026-04-20' }),
  P({ client: 'GONE, F', policy: 'G1', firstAdvance: '2025-11-03', advances: 320, hasChargeback: true, chargebacks: -320, lastChargeback: '2026-02-10', status: 'No Residual', loss_type: 'chargeback' }),
  // paid after the two weeks: the Medicare Advantage plan starts January 1, so it is AEP's; the Med Supp is no season's. And an OEP 2026 sale
  P({ client: 'NONE, I', policy: 'Y1', family: 'Med Supp', carrier: 'Aetna', product: 'AETNA MED SUPP G', firstAdvance: '2025-12-29', advances: 100, status: 'No' }),
  P({ client: 'LATE, G', policy: 'X1', firstAdvance: '2025-12-29', advances: 200 }),
  P({ client: 'OEP, H', policy: 'O1', firstAdvance: '2026-02-02', advances: 310, firstResidual: '2026-03-20', lastResidual: '2026-04-20' }),
];
const recs = [
  { date: '2024-10-02', items: [] },
  { date: '2026-04-20', items: [{ section: 'commission', policy: 'K1', payable: 25 }, { section: 'commission', policy: 'N1', payable: 30 }] },
  { date: '2026-04-27', pending: true, items: [] },
];
const S = buildSeasons(pols, recs, '2026-04-20', { targets: { 'aep-2025': { apps: 5 } } });
eq(S.list.map(s => s.key), ['oep-2027', 'aep-2026', 'oep-2026', 'aep-2025', 'oep-2025', 'aep-2024'], 'newest first, the next AEP and OEP included, nothing before the first statement');
eq(S.targets, { 'aep-2025': { apps: 5 } }, 'targets ride along, tidied');
const A = S.list.find(s => s.key === 'aep-2025');
eq([A.apps, A.medicare, A.commission, A.clients, A.new_clients, A.charged_back, A.charged_back_dollars], [5, 4, 1380, 5, 4, 1, -320],
  'AEP 2025: 5 apps (the Dec 19 Med Supp counts, the Dec 29 one does not, the Medicare Advantage of that day does), 4 new clients (a plan change is not), 1 charged back');
eq(A.weekly, [1, 1, 2, 3, 3, 3, 3, 3, 3, 4, 5, 5], 'week by week, cumulative');
eq(A.weekly_commission[9], 1180, 'commission by week too');
eq(A.by_family.map(f => f.family + ':' + f.apps), ['Medicare Advantage:4', 'Med Supp:1'], 'by line');
eq(A.coverage, 'full', 'statements cover the season');
eq(A.policies.find(p => p.policy === 'M2').new_client, false, 'a plan change for an existing client is not a new client');
eq(A.kept && [A.kept.base, A.kept.known, A.kept.lost, A.kept.kept, A.kept.pct], [3, true, 1, 2, 0.67], 'kept through AEP: the lapse counts, the move to a newer policy does not');
eq(A.kept.lost_list.map(p => p.policy), ['L1'], 'who left');
const O = S.list.find(s => s.key === 'oep-2026');
eq([O.apps, O.kept.base, O.kept.known], [1, 4, false], 'OEP 2026: one sale; last AEP\'s four MA members, not known before May');
const S2 = buildSeasons(pols, recs.concat([{ date: '2026-05-04', items: [] }]), '2026-05-04');
const O2 = S2.list.find(s => s.key === 'oep-2026');
eq([O2.kept.known, O2.kept.lost, O2.kept.kept], [true, 1, 3], 'from May: the charged-back one is lost');
const A26 = S.list.find(s => s.key === 'aep-2026');
eq([A26.coverage, A26.apps, A26.weekly.every(v => v === null)], ['none', 0, true], 'the next AEP: nothing yet');
const A24 = S.list.find(s => s.key === 'aep-2024');
eq(A24.coverage, 'full', 'statements from Oct 2 cover AEP 2024');
const S3 = buildSeasons(pols, [{ date: '2024-11-01', items: [] }, recs[1]], '2026-04-20');
eq(S3.list.find(s => s.key === 'aep-2024').coverage, 'partial', 'statements that start mid-season: partly counted');

// carriers that pay a plan when it starts: January's Medicare Advantage and Part D are AEP's too, and OEP's begin in February
{ const more = [['J1', 'Medicare Advantage', '2026-01-06'], ['J2', 'Part D (PDP)', '2026-01-31'], ['J3', 'Med Supp', '2026-01-06'], ['J4', 'Medicare Advantage', '2026-02-03']].map(([policy, family, d]) => P({ client: policy + ', A', policy, family, firstAdvance: d }));
  const at = january => { const X = buildSeasons(pols.concat(more), recs, '2026-04-20', { january }), of = k => X.list.find(s => s.key === k).policies.map(p => p.policy).filter(p => /^J/.test(p)); return [of('aep-2025'), of('oep-2026'), X.members.find(m => m.client === 'J1, A').aep, X.list.find(s => s.key === 'oep-2026').kept.base]; };
  eq(at(true), [['J1', 'J2'], ['J3', 'J4'], 'aep-2025', 5], 'paid as they start: two of them are AEP 2025\'s');
  eq(at(false), [[], ['J1', 'J3', 'J2', 'J4'], null, 4], 'paid as they are sold: January is OEP\'s');
  const both = pols.concat(more).map(p => [seasonOfSale(p, true), seasonOfSale(p, false)].map(w => (w ? w.key : null))); ok(both.every(x => x.length === 2), 'every policy has one season or none');
  eq(seasonOfSale(pols.find(p => p.policy === 'Y1')), null, 'a Med Supp of December 29: no season'); }

// the call list: Medicare members in force now, most residual first, AEP sales marked
eq(S.members.map(m => m.client), ['NEW, D', 'KEEP, A', 'LATE, G', 'MOVED, C', 'OEP, H'], 'in-force MA/PDP members, most residual first (not Med Supp, not the lapsed or charged back)');
eq(S.members.find(m => m.client === 'NEW, D').aep, 'aep-2025', 'written in AEP 2025');
eq(S.members.find(m => m.client === 'NEW, D').residual_12m, 30, 'residual in the last 12 months');
eq(S.members.find(m => m.client === 'KEEP, A').since, '2024-11-01', 'client since');
eq(S.members.find(m => m.client === 'MOVED, C').policies.map(p => p.policy), ['M2'], 'the replaced policy is not listed');
eq(buildSeasons([], [], null).list, [], 'no statements, no seasons');

// in the summary
const { summary } = require('../docs/demo-data.js');
const D = summary().seasons;
ok(D && D.list.length >= 4 && D.list[0].key.startsWith('oep-') && D.members.length > 10, 'the demo book has seasons and a call list');
ok(D.list.find(s => s.key === 'aep-2025').apps > 20, 'the demo AEP 2025 has its sales');
const { buildSummary } = require('../aggregate.js');
const recs2 = require('../docs/demo-data.js').recs;
eq(buildSummary(recs2, { profile: { season_targets: { 'aep-2026': { apps: '45' }, bad: 1 } } }).seasons.targets, { 'aep-2026': { apps: 45 } }, 'saved targets come back tidied');

console.log(`seasons: ${n} checks passed`);
