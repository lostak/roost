'use strict';
// The federal tax figures of each year and what the Taxes page works out from them. The same file in Roost and HiStak
// (test/parity.test.js). The tables are checked against a second set of numbers the IRS prints beside them: the tax
// already owed where each rate starts. Run: node test/taxes.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.005, `${m}: ${a}, not ${b}`); n++; };

const files = ['app.js', 'index.html'].map(f => path.join(__dirname, '..', f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')), page = files.join('\n');
const block = page.match(/\/\/ =+ TAX FIGURES =+\n[\s\S]*?\/\/ =+ TAX FIGURES end =+/)[0];
const T = new Function('fmt0', block + '\nreturn { TAX_YEARS, taxFigures, taxFiguresNote, bracketTax, calcTax };')(v => '$' + Math.round(v).toLocaleString('en-US'));

// What the IRS prints as the tax up to where each rate starts (Rev. Proc. 2024-40, 2025-32 and 2026-35, section on rates).
const PRINTED = {
  2025: { mfj: [2385, 11157, 35302, 80398, 114462, 202154.5], hoh: [1700, 7442, 15912, 38460, 55484, 187031.5], single: [1192.5, 5578.5, 17651, 40199, 57231, 188769.75] },
  2026: { mfj: [2480, 11600, 35932, 82048, 116896, 206583.5], hoh: [1770, 7740, 16155, 39207, 56631, 191171], single: [1240, 5800, 17966, 41024, 58448, 192979.25] },
  2027: { mfj: [2560, 11974, 37098, 84714, 120698, 213290.5], hoh: [1825, 7993, 16672, 40480, 58480, 197360], single: [1280, 5987, 18549, 42357, 60349, 199237.75] },
};
eq(Object.keys(T.TAX_YEARS), Object.keys(PRINTED), 'every year here is checked');
for (const y of Object.keys(PRINTED)) for (const s of Object.keys(PRINTED[y])) {
  const from = T.TAX_YEARS[y].from[s]; eq(from.length, 7, `${y} ${s}: seven rates`);
  PRINTED[y][s].forEach((tax, i) => near(T.bracketTax(from[i + 1], s, y), tax, `${y} ${s}: the tax at $${from[i + 1]}`));
  near(T.bracketTax(from[6] + 1000, s, y), PRINTED[y][s][5] + 370, `${y} ${s}: 37% above that`);
}
eq([2025, 2026, 2027].map(y => T.TAX_YEARS[y].std), [{ single: 15750, mfj: 31500, hoh: 23625 }, { single: 16100, mfj: 32200, hoh: 24150 }, { single: 16600, mfj: 33200, hoh: 24925 }], 'the standard deductions');
eq([2025, 2026, 2027].map(y => [T.TAX_YEARS[y].ssBase, T.TAX_YEARS[y].sep]), [[176100, 70000], [184500, 72000], [192300, 75000]], 'Social Security\'s wage base, and the most into a SEP');

// 2026, single, $100,000 earned and $10,000 spent, 4.4% state, by hand:
//   self-employment tax  90,000 x 92.35% = 83,115 x 15.3%                             = 12,716.60 (half: 6,358.30)
//   less the standard deduction  90,000 - 6,358.30 - 16,100                           = 67,541.70
//   QBI  20% of the smaller of 83,641.70 and 67,541.70                                = 13,508.34, leaves 54,033.36
//   income tax  5,800 + 22% of (54,033.36 - 50,400) = 6,599.34; state 67,541.70 x 4.4% = 2,971.83
const me = { status: 'single', entity: 'sole', income: 100000, expenses: 10000, other: 0, retire: 0, stateRate: 4.4 };
{ const r = T.calcTax({ ...me, year: 2026 }), c = v => Math.round(v * 100) / 100;
  eq([c(r.seOrPayroll), c(r.qbi), c(r.taxable), c(r.fed), c(r.state), r.addlMed, c(r.total)], [12716.6, 13508.34, 54033.36, 6599.34, 2971.83, 0, 22287.77], '2026 by hand'); }
{ const by = [2025, 2026, 2027].map(y => T.calcTax({ ...me, year: y }).fed); ok(by[0] > by[1] && by[1] > by[2], `the same income is taxed a little less each year (${by.map(Math.round)})`); }
// above Social Security's wage base only Medicare goes on: 2026, $300,000 -> 277,050 x 2.9% + 184,500 x 12.4%, and 0.9% above $200,000
{ const r = T.calcTax({ ...me, income: 300000, expenses: 0, year: 2026 }); near(r.seOrPayroll, 277050 * 0.029 + 184500 * 0.124, 'the wage base'); near(r.addlMed, 77050 * 0.009, 'the additional Medicare tax'); }
{ const s = T.calcTax({ ...me, entity: 'scorp', salary: 200000, income: 300000, expenses: 0, year: 2027 }); near(s.seOrPayroll, 192300 * 0.124 + 200000 * 0.029, 'an S-corp\'s payroll tax stops at the wage base too'); }
// the least the QBI deduction is, from 2026: $400 once the business brings $1,000; never more than there is to deduct from
{ const small = y => T.calcTax({ ...me, income: 1200, expenses: 0, stateRate: 0, other: 30000, year: y }).qbi; near(small(2025), (1200 - 1200 * 0.9235 * 0.153 / 2) * 0.2, '2025: a fifth'); eq([small(2026), small(2027)], [400, 415], '2026 and 2027: the least'); }
eq([T.calcTax({ ...me, income: 900, expenses: 0, other: 30000, year: 2026 }).qbi < 200, T.calcTax({ ...me, income: 5000, expenses: 0, year: 2026 }).qbi], [true, 0], 'not under $1,000, and nothing off nothing');

// which year's figures: its own; before the first and after the last the nearest, and it says so
eq([2023, 2025, 2026, 2027, 2030].map(y => T.taxFigures(y).year), [2025, 2025, 2026, 2027, 2027], 'the year\'s own, or the nearest');
ok(/^Figures are the IRS's own for 2026: .*\$16,100 single, \$32,200 married.*\$184,500/.test(T.taxFiguresNote(2026)), T.taxFiguresNote(2026)); ok(/IRS's for 2027, the nearest to 2030/.test(T.taxFiguresNote(2030)), 'a year without its own says whose it is');
eq(T.calcTax({ ...me, year: 2030 }), T.calcTax({ ...me, year: 2027 }), 'and is worked out with them');
{ const now = new Date().getFullYear(); eq(T.calcTax(me), T.calcTax({ ...me, year: now }), 'no year: this one'); }

// each page's estimate names the year it is for, and nothing still says 2025
ok(/id="taxFigures"/.test(page) && page.includes("$('#taxFigures').textContent=taxFiguresNote(inp.year)"), 'the Taxes page says whose figures they are');
ok(/const inp=\{year:Number\(\$\('#taxYear'\)\.value\)/.test(page) && page.includes('estTaxOn(Object.assign({},inp,{year:Y.year})'), 'the page and the quarterly payments use the tax year\'s own');
ok(!/TAX2025|finalized \(2025\)|for 2025\)/.test(page), 'nothing is left on 2025');
console.log(`taxes: ${n} checks passed`);
