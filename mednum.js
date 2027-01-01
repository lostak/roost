'use strict';
// ---- Medicare's own numbers, the ones clients ask about ----------------------------------------------
// The deductibles, daily prices and limits of a year, with the year before beside them. The same file in Roost and HiStak.
// Shown on "Can they change plans?", and Ask reads them. ADD A YEAR EVERY NOVEMBER (checked Jan 1, 2027):
//   Part A   Federal Register notice 2026-23603 (2027); CMS fact sheet of Nov 14, 2025 (2026); premiums: medicare.gov, "Costs"
//   Part B   the same fact sheets and medicare.gov
//   Part D   CMS rate announcement: the standard plan's deductible, and the most anyone pays in a year (medicare.gov)
//   MA       CMS's limits for a plan's own maximum (in network; in and out together)
//   Medigap  CMS's yearly notices for the high deductible plans, and for K and L
// Pure data, no I/O, no Node modules (the phone builds run this file in the browser).
const ROWS = [
  ['a', 'a_ded', 'Hospital deductible, per benefit period', ''], ['a', 'a_61', 'Hospital, days 61 to 90', 'a day'], ['a', 'a_91', 'Hospital, days 91 to 150', 'a day'], ['a', 'a_snf', 'Skilled nursing, days 21 to 100', 'a day'], ['a', 'a_prem', 'Part A premium, under 30 quarters', 'a month'], ['a', 'a_prem30', 'Part A premium, 30 to 39 quarters', 'a month'],
  ['b', 'b_prem', 'Part B premium, standard', 'a month'], ['b', 'b_ded', 'Part B deductible, then 20%', 'a year'],
  ['d', 'd_ded', 'Drug deductible, at most', 'a year'], ['d', 'd_cap', 'The most for covered drugs', 'a year'],
  ['c', 'c_in', 'The most they pay, in network', 'a year'], ['c', 'c_all', 'The most, in and out of network', 'a year'],
  ['g', 'g_hd', 'High deductible plans (F, G)', 'a year'], ['g', 'g_k', 'Plan K: the most they pay', 'a year'], ['g', 'g_l', 'Plan L: the most they pay', 'a year'],
];
const GROUPS = { a: 'Part A', b: 'Part B', d: 'Part D', c: 'Medicare Advantage', g: 'Medigap' };
const YEARS = {
  2026: { a_ded: 1736, a_61: 434, a_91: 868, a_snf: 217, a_prem: 565, a_prem30: 311, b_prem: 202.90, b_ded: 283, d_ded: 615, d_cap: 2100, c_in: 9250, c_all: 13900, g_hd: 2950, g_k: 8000, g_l: 4000 },
  2027: { a_ded: 1776, a_61: 444, a_91: 888, a_snf: 222, a_prem: 597, a_prem30: 328, b_prem: 209.40, b_ded: 292, d_ded: 700, d_cap: 2400, c_in: 9850, c_all: 14800, g_hd: 3050, g_k: 8360, g_l: 4180 },
};
/** The year's numbers, or the newest there are: { year, rows: [{ k, g, l, per, v, was }] }; was: the year before, when it is known. */
function numbers(year) {
  const y = YEARS[year] ? +year : Math.max(...Object.keys(YEARS).map(Number)), N = YEARS[y], W = YEARS[y - 1];
  return { year: y, groups: GROUPS, rows: ROWS.map(([g, k, l, per]) => ({ k, g, l, per, v: N[k], was: W ? W[k] : null })) };
}
module.exports = { numbers, YEARS, ROWS };
