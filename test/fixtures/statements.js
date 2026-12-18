'use strict';
// Golden statement fixtures for the parser. SYNTHETIC ONLY: every client, agent and policy number
// here is made up (no real statement content is ever committed).
//
// Each fixture describes a statement the way it sits on the page (glyph runs at x/y positions) and
// is rendered into a real PDF by makePdf(), so the golden test exercises the whole upload path:
// PDF bytes -> pdftext.js (fonts, ToUnicode, content streams) -> layout detection -> parser.js.
// `carriers` lists the carrier each line item must be filed under, in order, so a change to the
// carrier keyword table that re-files a line shows up as a named failure, not just a JSON diff.
//
// Layouts:
//   classic-*   The prior single-line layout: one text line per policy, writing agents that wrap
//               onto continuation lines, all three sections, every carrier keyword in the table.
//   pending-*   "Pending Commission Statement" (net below the payout minimum, nothing paid).
//   column-*    The 2026 column layout: client names, products and agent lists wrap onto extra
//               lines, and the section title splits across two lines ("Advances &" / "Initial ...").
const zlib = require('zlib');

// ---------- a tiny PDF writer (Type0 font with a ToUnicode map, Flate content streams) ----------
const hex4 = s => [...s].map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
function makePdf(pages, { width = 792, height = 612 } = {}) {
  const objs = []; // [num, body(Buffer|string)]
  const add = body => { objs.push(body); return objs.length; };
  const stream = (dict, data) => {
    const z = zlib.deflateSync(Buffer.from(data, 'latin1'));
    return Buffer.concat([Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, 'latin1'), z,
      Buffer.from('\nendstream', 'latin1')]);
  };
  const catalog = add(null), pagesObj = add(null);
  const cmap = add(stream('', [
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def',
    '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
    '1 beginbfrange', '<0020> <00FF> <0020>', 'endbfrange',
    'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'].join('\n')));
  const cid = add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Helvetica /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 >>');
  const font = add(`<< /Type /Font /Subtype /Type0 /BaseFont /Helvetica /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${cmap} 0 R >>`);
  const kids = [];
  for (const runs of pages) {
    const ops = runs.map(r => `BT /F1 ${r.size || 8} Tf 1 0 0 1 ${r.x} ${r.y} Tm <${hex4(r.t)}> Tj ET`).join('\n');
    const content = add(stream('', ops));
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const parts = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets = [];
  let len = parts[0].length;
  objs.forEach((body, i) => {
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]);
    offsets.push(len); parts.push(b); len += b.length;
  });
  const xref = ['xref', `0 ${objs.length + 1}`, '0000000000 65535 f ', ...offsets.map(o => String(o).padStart(10, '0') + ' 00000 n ')].join('\n');
  parts.push(Buffer.from(`${xref}\ntrailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${len}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

// ---------- layout helpers ----------
const usd = n => (n < 0 ? '$-' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = rows => round2(rows.reduce((a, r) => a + r.pay, 0));

// Classic layout: each statement line is a row of column runs at one y; the extractor rebuilds the
// line with spaces between columns.
function classicPages({ holder, date, ytd, sections, pending }) {
  const pages = [[]]; let y = 580;
  const line = (cols, dy = 12) => {
    if (y < 40) { pages.push([]); y = 580; }
    for (const [x, t] of cols) if (t) pages[pages.length - 1].push({ x, y, t });
    y -= dy;
  };
  const all = [].concat(...Object.values(sections));
  const net = sum(all);
  if (pending) {
    line([[20, 'Pending Commission Statement']]); line([[20, holder]]); line([[20, date]]);
    line([[20, `Pay Period: ${usd(net).replace('$', '$ ')}`]]); line([[20, `Year To Date: $ ${ytd.total}`]], 20);
  } else {
    line([[20, 'Commission Statement']]); line([[20, holder]], 16);
    line([[20, `Pay Period (${date}): ${usd(net)}`]]);
    line([[20, `YTD Advances & Initial Annuity Payouts: $${ytd.adv}`]]);
    line([[20, `YTD Commission Earnings: $${ytd.comm}`]]);
    line([[20, `YTD Chargebacks & Expense Adjustments: $${ytd.cb}`]]);
    line([[20, `YTD Total: $ ${ytd.total}`]], 20);
  }
  const titles = { advances: 'Advances & Initial Annuity Payouts', commission: 'Commission Earnings Year To Date', chargebacks: 'Chargebacks & Expense Adjustments' };
  for (const [sec, rows] of Object.entries(sections)) {
    if (!pending) line([[20, titles[sec]]]);
    line([[20, 'Policy'], [90, 'Client'], [200, 'Product'], [330, 'Eff Date'], [390, 'Prem Due'], [450, 'Mode'], [480, 'Premium'], [540, 'Comm %'], [590, 'Payable'], [650, 'Writing Agent']]);
    for (const r of rows) {
      line([[20, r.policy], [90, r.client], [200, r.product], [330, r.eff], [390, r.due], [450, r.mode], [480, usd(r.prem)],
        [540, r.pct], [590, usd(r.pay)], [650, (r.agents || []).slice(0, 1).join(' ')]]);
      for (const a of (r.agents || []).slice(1)) line([[650, a]]);
    }
    y -= 8;
  }
  return pages;
}

// 2026 column layout: a row's client / product / agents wrap onto lines just below the row.
function columnPage({ holder, date, ytd, sections }) {
  const runs = []; let y = 580;
  const put = (x, t, yy = y) => { if (t) runs.push({ x, y: yy, t }); };
  const all = [].concat(...Object.values(sections));
  put(20, 'Commission Statement'); y -= 12; put(20, holder); y -= 16;
  put(20, `Pay Period (${date}): ${usd(sum(all))}`); y -= 12;
  put(20, `YTD Advances & Initial Annuity Payouts: $${ytd.adv}`); y -= 12;
  put(20, `YTD Commission Earnings: $${ytd.comm}`); y -= 12;
  put(20, `YTD Chargebacks & Expense Adjustments: $${ytd.cb}`); y -= 12;
  put(20, `YTD Total: $ ${ytd.total}`); y -= 22;
  const titles = { advances: ['Advances &', 'Initial Annuity Payouts'], commission: ['Commission Earnings Year To Date'], chargebacks: ['Chargebacks & Expense', 'Adjustments'] };
  for (const [sec, rows] of Object.entries(sections)) {
    for (const t of titles[sec]) { put(20, t); y -= 11; }
    for (const [x, t] of [[20, 'Policy'], [80, 'Client'], [180, 'Product'], [260, 'Eff Date'], [320, 'Prem Due'], [380, 'Mode'], [420, 'Premium'], [490, 'Comm %'], [560, 'Payable Comm'], [690, 'Writing Agent']]) put(x, t);
    y -= 16;
    for (const r of rows) {
      const wrap = (x, parts) => parts.forEach((t, i) => put(x, t, y - i * 9));
      wrap(20, [r.policy]); wrap(80, r.client); wrap(180, r.product);
      put(260, r.eff); put(320, r.due); put(380, r.mode); put(420, usd(r.prem)); put(490, r.pct); put(560, usd(r.pay));
      wrap(690, r.agents || []);
      y -= 9 * Math.max(r.client.length, r.product.length, (r.agents || []).length, 1) + 8;
    }
    y -= 6;
  }
  return runs;
}

// ---------- the fixtures ----------
const A = 'DEMO AGENT (100)';
const row = (policy, client, product, carrier, prem, pct, pay, extra) =>
  Object.assign({ policy, client, product, carrier, eff: '05/01/2026', due: '06/01/2026', mode: 'M', prem, pct, pay, agents: [A] }, extra || {});

// One advance line per carrier keyword in parser.js, so each mapping is pinned by name.
const CARRIER_ROWS = [
  row('UO1000001', 'SAMPLE, ANNA', 'UNITEDOFOMAHA TERM LIFE', 'United of Omaha', 600, '50.000', 300),
  row('HU1000002', 'TEST, BEN', 'HUMANA MEDADVANTAGE', 'Humana', 1200, '25.000', 300),
  row('DV1000003', 'DEMO, CARA', 'DEVOTED MAPD', 'Devoted', 1100, '25.000', 275),
  row('KP1000004', 'FAKE, DAN', 'KAISER SENIOR ADVANTAGE', 'Kaiser', 1000, '25.000', 250),
  row('UH1000005', 'PLACEHOLDER, EVE', 'UHC DUAL COMPLETE', 'UnitedHealthcare', 1000, '30.000', 300),
  row('AI1000006', 'EXAMPLE, FRED', 'AIG GUARANTEED ISSUE WL', 'AIG', 900, '80.000', 720),
  row('GT1000007', 'SYNTH, GINA', 'GTL HERITAGE PLAN', 'GTL', 500, '90.000', 450),
  row('GA1000008', 'MOCK, HAL', 'GTA FINAL EXPENSE', 'GTL', 400, '90.000', 360),
  row('CLI100009', 'SAMPLE, IVY', 'RECOVERY CARE', 'Aetna', 300, '40.000', 120),
  row('UN1000010', 'TEST, JON', 'UNL ACCIDENT', 'United National Life', 200, '50.000', 100),
  row('FG1000011', 'DEMO, KAY', 'FGL SAFE INCOME', 'F&G Life', 2000, '6.000', 120),
  row('MO1000012', 'FAKE, LEO', 'MONUMENTAL WHOLE LIFE', 'Monumental', 700, '60.000', 420),
  row('FX1000013', 'PLACEHOLDER, MAE', 'FEX SIMPLIFIED', 'Monumental', 500, '60.000', 300),
  row('MU1000014', 'EXAMPLE, NED', 'MUTUAL LIVING PROMISE', 'Mutual of Omaha', 800, '70.000', 560),
  row('BK1000015', 'SYNTH, OLA', 'BANKERS LIFE MED SUPP', 'Bankers', 1500, '20.000', 300),
  row('AE1000016', 'MOCK, PAM', 'AETNA VISION', 'Aetna', 100, '40.000', 40),
  row('WC1000017', 'SAMPLE, QUIN', 'WELLCARE VALUE SCRIPT', 'WellCare', 400, '20.000', 80),
  row('AN1000018', 'TEST, RAE', 'ANTHEM MEDIBLUE', 'Anthem', 1000, '25.000', 250),
  row('CG1000019', 'DEMO, SAL', 'CIGNA PREFERRED', 'Cigna', 1000, '25.000', 250),
  row('GB1000020', 'FAKE, TIA', 'GERBER GROW UP PLAN', 'Gerber', 300, '50.000', 150),
  row('CS1000021', 'PLACEHOLDER, UMA', 'CLEARSPRING HMO', 'ClearSpring', 1000, '25.000', 250),
  row('AT1000022', 'EXAMPLE, VAL', 'ATHENE PERF ELITE 10', 'Athene', 50000, '7.000', 3500),
  row('OM1000023', 'SYNTH, WES', 'OMAHA MEDSUPP PLAN G', 'Mutual of Omaha', 1800, '18.000', 324),
  row('AM1000024', 'MOCK, XENA', 'AMER-AMIC EAGLE PREMIER', 'Americo', 600, '80.000', 480),
  row('AM1000025', 'SAMPLE, YURI', 'AMERICO HMS 2.0', 'Americo', 600, '80.000', 480),
  row('MD1000026', 'TEST, ZED', 'MEDICO HOSPITAL INDEMNITY', 'Medico', 400, '40.000', 160),
  row('RN1000027', 'DEMO, ABE', 'RNA SIMPLIFIED WL', 'Royal Neighbors', 700, '70.000', 490),
  row('AC1000028', 'FAKE, BEA', 'ACCENDO FINAL EXPENSE', 'Accendo (Aetna)', 500, '70.000', 350),
  row('BF1000029', 'PLACEHOLDER, COY', 'BFLIC FUTURE SECURITY', 'Bankers Fidelity', 600, '60.000', 360),
  row('GW1000030', 'EXAMPLE, DEE', 'GWIC PRE-NEED', 'Great Western', 3000, '5.000', 150),
  row('NW1000031', 'SYNTH, EDD', 'NWL FIXED ANNUITY', 'National Western', 20000, '6.000', 1200),
  row('SC1000032', 'MOCK, FAY', 'SCAN BALANCE', 'SCAN Health', 1000, '25.000', 250),
  row('NG1000033', 'SAMPLE, GUS', 'NGIS DENTAL', 'NGIS', 400, '25.000', 100),
  row('CC1000034', 'TEST, HUE', 'CIC FINAL EXPENSE', 'CIC', 500, '60.000', 300),
  row('SH1000035', 'DEMO, IDA', 'SELECT HEALTH MEDICARE', 'SelectHealth', 1000, '25.000', 250),
  row('ZZ1000036', 'FAKE, JUD', 'NOVEL CARRIER PLAN', 'Other', 500, '20.000', 100),
];

const FIXTURES = [
  {
    name: 'classic-all-carriers',
    file: 'Statement 6-24-2026.pdf',
    layout: 'classic',
    page: { holder: 'Demo Agent', date: '06/24/2026', ytd: { adv: '20,000.00', comm: '4,000.00', cb: '-1,000.00', total: '23,000.00' },
      sections: {
        advances: CARRIER_ROWS.map((r, i) => i === 1 ? Object.assign({}, r, { agents: ['DEMO AGENT (50)', 'SECOND WRITER (50)'] }) : r),
        commission: [
          row('HU1000002', 'TEST, BEN', 'HUMANA MEDADVANTAGE', 'Humana', 1200, '2.000', 24),
          row('MU0900001', 'SAMPLE, ANNA J', 'MUTUAL OMAHA FINAL EXPENSE', 'Mutual of Omaha', 400, '5.000', 20),
        ],
        chargebacks: [
          row('UH0800002', 'TEST, JON', 'UHC LIFE TERM 20', 'UnitedHealthcare', 500, '50.000', -250),
          // Known quirk, pinned so any change is deliberate: in the classic layout a fee line with no policy
          // number reads its first long word as the policy ("OFFICE"); the 2026 column parser does not.
          Object.assign(row('', '', 'OFFICE EXPENSE FEE', 'Fees', 0, '0.000', -25), { eff: '06/20/2026', due: '', mode: '', agents: [] }),
          Object.assign(row('', '', 'MISC PRODUCTION BONUS', 'Bonus / Adjustment', 0, '0.000', 75), { eff: '06/20/2026', due: '', mode: '', agents: [] }),
        ],
      } },
  },
  {
    name: 'classic-llc-negative-net',
    file: 'whatever-name.pdf', // the date comes from the statement itself, not the file name
    layout: 'classic',
    page: { holder: 'Demo Agency Llc', date: '07/01/2026', ytd: { adv: '1,000.00', comm: '100.00', cb: '-900.00', total: '200.00' },
      sections: {
        advances: [row('HU2000001', 'SAMPLE, KIM', 'HUMANA MEDADVANTAGE', 'Humana', 800, '25.000', 200)],
        chargebacks: [row('AE2000002', 'TEST, LOU', 'AETNA ACCENDO MED SUPP', 'Aetna', 3000, '20.000', -600)],
      } },
  },
  {
    name: 'pending-below-minimum',
    file: 'Pending 6-17-2026.pdf',
    layout: 'classic',
    page: { pending: true, holder: 'Demo Agent', date: '06/17/2026', ytd: { total: '9,876.54' },
      sections: { pending: [row('HU3000001', 'DEMO, MAX', 'HUMANA MEDADVANTAGE', 'Humana', 300, '15.000', 45)] } },
  },
  {
    name: 'column-2026-wrapped',
    file: 'Statement 7-8-2026.pdf',
    layout: 'column',
    page: { holder: 'Demo Agent', date: '07/08/2026', ytd: { adv: '21,000.00', comm: '4,100.00', cb: '-1,100.00', total: '24,000.00' },
      sections: {
        advances: [
          row('HU4000001', ['PLACEHOLDER-LONGNAME,', 'EVELYN R'], ['HUMANA', 'MEDADVANTAGE PPO'], 'Humana', 1200, '25.000', 300,
            { agents: ['DEMO AGENT (50)', 'SECOND WRITER (50)'] }),
          row('CLI400002', ['TEST, NOAH'], ['CANCER HEART', 'STROKE'], 'Aetna', 400, '40.000', 160),
          row('AT4000003', ['EXAMPLE, OTTO'], ['ATHENE PERF', 'ELITE 10'], 'Athene', 40000, '7.000', 2800),
        ],
        commission: [row('UH4000004', ['SYNTH, PIA'], ['UHC DUAL', 'COMPLETE'], 'UnitedHealthcare', 1000, '2.500', 25)],
        chargebacks: [
          row('MU4000005', ['MOCK, RAY'], ['MUTUAL LIVING', 'PROMISE'], 'Mutual of Omaha', 800, '70.000', -280),
          Object.assign(row('', [], ['OFFICE EXPENSE', 'FEE'], 'Fees', 0, '0.000', -25), { eff: '07/03/2026', due: '', mode: '', agents: [] }),
        ],
      } },
  },
];

/** Render a fixture to PDF bytes. */
function fixturePdf(fx) {
  return makePdf(fx.layout === 'column' ? [columnPage(fx.page)] : classicPages(fx.page));
}
/** The carriers the fixture's line items must be filed under, in statement order. */
function fixtureCarriers(fx) {
  return [].concat(...Object.values(fx.page.sections)).map(r => r.carrier);
}

module.exports = { FIXTURES, fixturePdf, fixtureCarriers, makePdf };
