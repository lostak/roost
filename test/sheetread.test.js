'use strict';
// A commission list from any company's own site (CSV, a spreadsheet, the web page some call .xls), from the file to the
// dashboard: every column read right, every dollar where it belongs, nothing private kept, and the list's own total met.
// The same file in Roost and HiStak. Made-up people only.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), os = require('os');
const S = require('../sheetread.js'), { buildSummary } = require('../aggregate.js');
let checks = 0; const fails = [], ok = (c, what) => { checks++; if (!c) fails.push(what); }, eq = (a, b, what) => { checks++; const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) fails.push(`${what}: ${x}, not ${y}`); };
const bytes = s => new Uint8Array(Buffer.from(s, 'utf8')), near = (a, b) => Math.abs(a - b) < .005;
const crcOf = b => zlib.crc32 ? zlib.crc32(b) : 0;
function zip(files, store) {   // what Excel writes, as small as it goes
  const out = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), d = store ? raw : zlib.deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(store ? 0 : 8, 8); h.writeUInt32LE(crcOf(raw), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(store ? 0 : 8, 10); c.writeUInt32LE(crcOf(raw), 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    out.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const D = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(D.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...out, D, e]));
}
const X = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function book(sheets, o) {   // { name: rows }; words go to the shared list, numbers stay numbers
  const shared = [], files = { '[Content_Types].xml': '<Types/>' }, rel = [], list = []; o = o || {};
  Object.entries(sheets).forEach(([name, rows], i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0"?><worksheet><sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => { if (c === '' || c == null) return ''; const at = String.fromCharCode(65 + x) + (y + 1); if (typeof c === 'number') return `<c r="${at}" s="${(o.style || {})[at[0]] || 0}"><v>${c}</v></c>`; if (c[0] === '~') return `<c r="${at}" t="inlineStr"><is><t>${X(c.slice(1))}</t></is></c>`; shared.push(c); return `<c r="${at}" t="s"><v>${shared.length - 1}</v></c>`; }).join('')}</row>`).join('')}</sheetData></worksheet>`;
    rel.push(`<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`); list.push(`<sheet name="${X(name)}" sheetId="${i + 1}"${o.hide === name ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`);
  });
  files['xl/workbook.xml'] = `<workbook><sheets>${list.join('')}</sheets></workbook>`; files['xl/_rels/workbook.xml.rels'] = `<Relationships>${rel.join('')}</Relationships>`;
  if (o.styles) files['xl/styles.xml'] = o.styles; files['xl/sharedStrings.xml'] = `<sst>${shared.map(s => `<si><t xml:space="preserve">${X(s)}</t></si>`).join('')}</sst>`; return zip(files, o.store);
}
const read = async (b, name) => { const o = await S.open(b, name || 'list.csv'), rows = o.sheets[0].rows, g = S.guess(rows, { name: name || 'list.csv', sheet: o.sheets[0].name }); return { o, rows, g, set: { head: g.head, map: { ...g.map }, paid: g.paid || '', carrier: g.carrier || '', line: '', kind: 'auto', order: g.order || 'first', holder: '' } }; };
const run = async (b, name, more) => { const r = await read(b, name); return { ...r, res: S.build(r.rows, { ...r.set, ...more }) }; };
const HUMANA = `Humana Commission Statement,,,,,,,
Paid date: 01/15/2027,,,,,,,
Member Name,Policy Number,Plan Name,Effective Date,Commission Type,Commission Amount,MBI,Premium
"SAMPLE, JANE Q",H123456789,Humana Gold Plus H1036-054 (HMO),01/01/2027,Initial,$694.00,1EG4-TE5-MK73,0
Bob Example Jr,H222345,HumanaChoice PPO,1/1/2024,Renewal,28.92,,0
"DEMO, KATE",H333456,Humana Medicare Supplement Plan G,3/1/2026,Chargeback,(120.50),,145
"MOCK, IRIS",H333457,Humana Basic Rx Plan,1/1/2027,,45.00,,35
"TESTER, SAM",H333458,Value Plus,1/1/2025,Renewal,12.25,,35
,,,,HRA Bonus,25,,
"NODATE, TIM",H333459,Value Plus,1/1/2025,Renewal,,,35
Total,,,,,684.67,,
`;
async function reading() {
  // ---- single cells ----
  for (const [v, n] of [['$1,234.56', 1234.56], ['(12.00)', -12], ['- $5', -5], ['5.00-', -5], ['12.00 CR', -12], ['\u22127.5', -7.5], ['$(3.25)', -3.25], ['.5', .5], [0, 0], ['12%', null], ['abc', null], ['', null], ['1,23', null], ['1-2', null]]) eq(S.moneyOf(v), n, `the amount "${v}"`);
  for (const [v, d] of [['1/5/2027', '2027-01-05'], ['01-05-27', '2027-01-05'], ['2027-01-05T00:00:00', '2027-01-05'], ['20270105', '2027-01-05'], ['5-Jan-2027', '2027-01-05'], ['January 5, 2027', '2027-01-05'], [46392, '2027-01-05'], ['2/30/2027', null], ['13/1/2027', null], ['694', null]]) eq(S.dayOf(v), d, `the day "${v}"`);
  for (const [v, o, n] of [['Jane Q Sample', 'first', 'SAMPLE, JANE Q'], ['Sample Jane Q', 'last', 'SAMPLE, JANE Q'], ['sample,jane', 'first', 'SAMPLE, JANE'], ['Bob Example Jr', 'first', 'EXAMPLE JR, BOB'], ['Ana de la Cruz', 'first', 'DE LA CRUZ, ANA'], ['Mr. Tom Test', 'first', 'TEST, TOM'], ['Cher', 'first', 'CHER']]) eq(S.nameOf(v, o), n, `the name "${v}"`);
  for (const [v, l] of [['Humana Gold Plus H1036-054 (HMO)', 'MED ADV'], ['Medicare Supplement Plan G', 'MED SUPP'], ['Plan N', 'MED SUPP'], ['SilverScript Choice PDP', 'PDP'], ['Hospital Indemnity', 'HOSPITAL'], ['Dental Value', 'DENTAL'], ['5 Year MYGA', 'ANNUITY'], ['Living Promise Whole Life', 'LIFE'], ['Value Plus', '']]) eq(S.lineOf(v), l, `the kind of plan "${v}"`);
  for (const [v, c] of [['UHC', 'UnitedHealthcare'], ['HUMANA INC', 'Humana'], ['United of Omaha Life', 'United of Omaha'], ['SOMEWHERE MUTUAL', 'Somewhere Mutual']]) eq(S.companyOf(v), c, `the company "${v}"`);
  for (const [l, f] of [['Comm Amt', 'amount'], ['COMMISSION_AMOUNT', 'amount'], ['Mbr Name', 'client'], ['Writing Agent Name', undefined], ['Date of Birth', 'private'], ['Medicare Number', 'private'], ['Policy Eff Date', 'effective'], ['Period Ending', 'paid'], ['Commission %', 'rate'], ['Comm Type', 'kind'], ['Agency Name', undefined]]) eq((S.means(l) || [])[0], f, `the column "${l}"`);

  // ---- a list with a heading above it, every kind of line, a total ----
  const h = await run(bytes(HUMANA), 'humana.csv'), st = h.res.statements;
  eq([h.g.head, h.g.sure, h.g.paid, h.g.carrier, h.g.secret], [2, true, '2027-01-15', 'Humana', [6]], 'Humana: the heading row, the day, the company and the private column');
  eq(st.length, 1, 'Humana: one statement'); eq([h.res.total, h.res.own, h.res.lines], [684.67, 684.67, 6], 'Humana: its total is the list\u2019s own');
  eq(st[0].items.map(i => [i.section, i.client, i.policy, i.product, i.payable]), [['advances', 'SAMPLE, JANE Q', 'H123456789', 'MED ADV HUMANA GOLD PLUS H1036-054 (HMO)', 694], ['commission', 'EXAMPLE JR, BOB', 'H222345', 'MED ADV HUMANACHOICE PPO', 28.92], ['chargebacks', 'DEMO, KATE', 'H333456', 'MED SUPP HUMANA MEDICARE SUPPLEMENT PLAN G', -120.5],
    ['advances', 'MOCK, IRIS', 'H333457', 'PDP HUMANA BASIC RX PLAN', 45], ['commission', 'TESTER, SAM', 'H333458', 'VALUE PLUS', 12.25], ['commission', 'HRA BONUS', '', 'MISC', 25]], 'Humana: each line, its kind, client, policy, plan and amount');
  eq([st[0].advances_total, st[0].residual_total, st[0].chargebacks_total, st[0].pay_period_net], [739, 66.17, -120.5, 684.67], 'Humana: the sums by kind'); ok(near(st[0].advances_total + st[0].residual_total + st[0].chargebacks_total, st[0].pay_period_net), 'Humana: the kinds add up to the pay');
  eq(h.res.left.map(l => [l.line, l.why]), [[10, 'no amount'], [11, 'a total']], 'Humana: each line left out, and why'); eq(h.res.ask, { line: 1, kind: 1, name: 1, back: 0 }, 'Humana: what it has to ask');
  ok(!/1EG4/.test(JSON.stringify(h.res)), 'Humana: no Medicare number anywhere');
  eq(S.build(h.rows, { ...h.set, line: 'PDP' }).statements[0].items[4].product, 'PDP VALUE PLUS', 'a plan with no kind named takes the one chosen'); eq(S.build(h.rows, { ...h.set, kind: 'residual' }).statements[0].items[3].section, 'commission', 'a payment with no type takes the one chosen');

  // ---- other separators, several pay dates, first and last name apart, a minus nobody wrote ----
  const t = await run(bytes('\ufeffCarrier\tLast Name\tFirst Name\tCert No\tProduct\tPaid Date\tTrans Type\tPaid Amount\nAetna\tSample\tJane\t00123\tMedicare Supplement\t01/08/2027\tChargeback\t50.00\nCIGNA HEALTH\tDemo\tKate\t00124\tPDP\t12/11/2026\tRenewal\t10.10\nAetna\tMock\tIris\t00125\tMedicare Supplement\t01/08/2027\tRenewal\t20.20\n'), 'all.tsv');
  eq(t.res.statements.map(s => [s.date, s.pay_period_net, s.year]), [['2026-12-11', 10.1, 2026], ['2027-01-08', -29.8, 2027]], 'one statement a pay date, in order, with its year'); eq(t.res.ask.back, 1, 'a chargeback with no minus is said'); eq(t.res.statements[1].items.map(i => [i.client, i.policy, i.payable, i.carrier]), [['SAMPLE, JANE', '00123', -50, 'Aetna'], ['MOCK, IRIS', '00125', 20.2, 'Aetna']], 'zeros at the front of a number stay, and the chargeback is taken off');
  ok(t.res.statements[1].paid === false && t.res.statements[1].no_pay_reason === 'chargebacks', 'a day below zero wasn\u2019t paid');
  const total = await run(bytes('Client,Policy,Type,Commission\nJane Sample,A1,Chargeback,50\nKate Demo,A2,Renewal,80\nTotal,,,130\n'), 'x.csv', { paid: '2027-01-08', carrier: 'Aetna' }); eq([total.res.total, total.res.ask.back], [130, 0], 'a chargeback the list\u2019s own total adds stays as it is');
  const semi = await run(bytes('Client;Policy;Commission\n"Sample; Jane ""JJ""";A1;"1,234.50"\n'), 'x.csv', { paid: '2027-01-08', carrier: 'Aetna' }); eq(semi.res.statements[0].items[0].payable, 1234.5, 'semicolons, quotes inside quotes and a comma in an amount'); ok(semi.res.statements[0].items[0].client.includes('"JJ"'), 'a quote inside a name stays');
  const again = await run(bytes('Client,Policy,Effective Date,Paid Date,Commission\nJane Sample,A1,1/1/2027,1/8/2027,300\nJane Sample,A1,1/1/2027,2/8/2027,25\nKate Demo,A2,1/1/2020,1/8/2027,25\n'), 'x.csv', { carrier: 'Aetna' }); eq(again.res.statements.map(s => s.items.map(i => i.section)), [['advances', 'commission'], ['commission']], 'with no type: the first payment near the start is new business, every later one residual');
  const mbi = await run(bytes('Member Name,Member ID,Commission\nJane Sample,1EG4-TE5-MK73,10\nKate Demo,2EG4TE5MK74,12\n'), 'x.csv', { paid: '2027-01-08', carrier: 'Humana' }); ok(mbi.res.lines === 2 && !/EG4/i.test(JSON.stringify(mbi.res.statements)), 'a Medicare number in the member ID column is never kept'); ok(mbi.res.statements[0].items.every(i => i.policy), 'each of those policies still has a name of its own'); ok(new Set(mbi.res.statements[0].items.map(i => i.policy)).size === 2, 'and not the same one');

  // ---- spreadsheets ----
  const rows = [['Devoted Health'], [], ['Member Name', 'Policy Number', 'Plan Type', 'Payment Date', 'Commission Type', 'Commission'], ['Jane Sample', '~D100', 'HMO', 46392, 'Initial', 694], ['Kate Demo', 'D101', 'HMO', 46392, 'Renewal', 28.915]];
  for (const store of [false, true]) { const x = await run(book({ 'Notes & more': [['nothing here']], 'Jan': rows, 'Old': rows }, { hide: 'Old', store }), 'devoted.xlsx'); eq(x.o.sheets.map(s => s.name), ['Jan'], 'a spreadsheet: only the sheets with a list, none that is hidden'); eq(x.res.statements.map(s => [s.sheet, s.date, s.pay_period_net, s.items.map(i => i.policy)]), [['Devoted', '2027-01-05', 722.92, ['D100', 'D101']]], 'a spreadsheet: company, day, cents and policies'); }
  // days kept as numbers, known only by their style; the same sheet as text, for people and charges
  const styled = book({ 'Who to call': [['x']], 'Charges': [['Date', 'Description', 'Amount'], [46392, 'Dialer, Inc "Pro"', 20], [46393, 'Gas', 46392]] }, { styles: '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="m/d/yy;@"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="44"/></cellXfs></styleSheet>', style: { A: 1, C: 2 } });
  eq(await S.bookText(styled), 'Date,Description,Amount\r\n2027-01-05,"Dialer, Inc ""Pro""",20\r\n2027-01-06,Gas,46392', 'a spreadsheet as text: days as days, money as money, the fullest sheet'); eq([S.isBook(styled), S.isBook(bytes('a,b')), S.isBook(new Uint8Array(0))], [true, false, false], 'and only a spreadsheet is one');
  const web = await run(bytes('<html><body><table><tr><th>Insured Name</th><th>Policy No</th><th>Plan</th><th>Comm Amt</th></tr><tr><td>Sample&nbsp;Jane</td><td>7&#48;1</td><td>Medicare Supp Plan G</td><td>$31.10</td></tr><tr><td>Demo Kate</td><td>702</td><td>Medicare Supp Plan N</td><td>$8.90</td></tr></table></body></html>'), 'Mutual of Omaha 2027-01-08.xls', { order: 'last' });
  eq(web.res.statements.map(s => [s.sheet, s.date, s.pay_period_net, s.items.map(i => i.client + ' ' + i.policy)]), [['Mutual of Omaha', '2027-01-08', 40, ['SAMPLE, JANE 701', 'DEMO, KATE 702']]], 'a web page named .xls: the day and the company from the file\u2019s name');
  for (const [b, code] of [[[0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3], 'xls'], [[0x50, 0x4b, 3, 4, 0, 0, 0, 0], 'broken'], [[...Buffer.from('hello')], 'empty'], [[...Buffer.from('%PDF-1.4')], 'pdf'], [[...zip({ 'a.txt': 'x' })], 'kind'], [[], 'empty']]) { let e = null; try { await S.open(new Uint8Array(b), 'x'); } catch (x) { e = x; } ok(e && e.plain && e.code === code, `a file that is no list says so (${code}): ${e && e.message}`); }

  // ---- the PDF it is filed as ----
  const rec = st[0], pdf = S.pdf({ ...rec, holder: 'Ann Agent' }), back = S.take(pdf), text = Buffer.from(pdf).toString('latin1');
  eq(back, { ...rec, holder: 'Ann Agent' }, 'the PDF gives back exactly what was read'); ok(/^%PDF-1\.4\n%RSHEET1 /.test(text) && /%%EOF\n$/.test(text), 'it is a PDF'); ok(/Humana: commissions paid 1\/15\/2027/.test(text) && /\(\$694\.00\)/.test(text) && /\(-\$120\.50\)/.test(text), 'and says what was paid to whoever opens it');
  const xref = Number(/startxref\n(\d+)/.exec(text)[1]); ok(text.slice(xref, xref + 4) === 'xref' && [...text.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].every((m, i) => text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)), 'its parts are where its index says');
  eq(Buffer.from(S.pdf(rec)).equals(Buffer.from(S.pdf(rec))), true, 'the same list makes the same file, so adding it twice is noticed'); eq(S.take(bytes('%PDF-1.4\nplain')), null, 'any other PDF is left to the statement reader');
  const many = S.take(S.pdf({ ...rec, items: Array.from({ length: 200 }, (_, i) => ({ ...rec.items[1], policy: 'P' + i, payable: 1.1 })) })); eq([many.items.length, many.pay_period_net], [200, 220], 'a long list keeps every line');
  const bad = o => S.take(bytes('%PDF-1.4\n%RSHEET1 ' + Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url') + '\n')), line = ['a', 'P1', 'X', 'Y', 'Z', 0, null, 5];
  for (const o of ['{', {}, { v: 2, date: '2027-01-01', items: [] }, { v: 1, date: '2027-02-30', items: [line] }, { v: 1, date: '2027-01-01', items: 'x' }]) eq(bad(o), null, `a made-up mark is refused: ${JSON.stringify(o)}`);
  const odd = bad({ v: 1, date: '2027-01-01', sheet: '<b>x</b>', items: [line, ['z', 'P', 'X', 'Y', 'Z', 0, 0, 5], ['a', 'P2', '<img src=x>', 'Y', 'Z', 'no', 'no', 1e12], ['c', 'P3', '<script>', 'Y\u0000', '', 'no', 'no', 7], 'x'] }); eq([odd.items.length, odd.pay_period_net, /[<>\u0000]/.test(JSON.stringify(odd))], [2, 12, false], 'nothing in a mark is taken on trust');
}
// ---- what the dashboard makes of it ----
function adding() {
  const own = (date, net, items) => ({ file: '', holder: 'AGENT, ANN', date, year: +date.slice(0, 4), pending: false, paid: net >= 0, no_pay_reason: null, pay_period_net: net, advances_total: 0, residual_total: net, chargebacks_total: 0, pending_total: 0, ytd_total: null, items });
  const line = (policy, client, payable, carrier) => ({ section: 'commission', policy, client, product: 'MED ADV HMO', carrier, premium: 0, comm_pct: null, payable, agents: [] });
  const weeks = Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2026, 7, 5) + i * 7 * 864e5).toISOString().slice(0, 10)), base = weeks.map((d, i) => own(d, 30, i % 4 ? [line('A' + i % 4, 'ONE, ' + i % 4, 30, 'Aetna')] : [line('A9', 'NINE, N', 30, 'Aetna')]));
  const list = S.build([['Name', 'Policy', 'Commission', 'Type'], ['Jane Sample', 'H1', 100, 'Renewal'], ['Kate Demo', 'H2', 50, 'Renewal']], { head: 0, map: { client: 0, policy: 1, amount: 2, kind: 3 }, paid: '2026-10-15', carrier: 'Humana', order: 'first', kind: 'auto', line: 'MED ADV' }).statements[0];
  const A = buildSummary(base, {}), B = buildSummary([...base, list], {}), net = s => s.years.reduce((t, y) => t + y.net, 0), of = (s, p) => s.policies.find(x => x.policy === p);
  ok(of(B, 'H1') && near(of(B, 'H1').total, 100) && near(of(B, 'H2').total, 50), 'its policies are in the book with what they paid'); eq([of(B, 'H1').src, of(B, 'A1').src], ['Humana', undefined], 'and say which list they are from');
  ok(near(B.policies.reduce((t, p) => t + p.total, 0) - A.policies.reduce((t, p) => t + p.total, 0), 150), 'the book grew by the list and nothing else'); ok(near(net(B) - net(A), 150), `and so did the year: ${net(B) - net(A)}`);
  ok(A.paycal.next_statements.length > 4, 'there are days to expect one'); eq([B.paycal.next_statements, B.paycal.cadence], [A.paycal.next_statements, 7], 'a company\u2019s list doesn\u2019t move the day your next statement is due');
  const gone = s => JSON.stringify([...(s.followups && s.followups.items || [])].filter(i => /H1|H2/.test(i.policy || '')).map(i => i.kind)); eq(gone(B), '[]', 'policies on a list that comes now and then aren\u2019t called stopped because your own statements went on');
  const same = base.map(r => r.date === '2026-10-14' ? r : r), day = buildSummary([...same, { ...list, date: '2026-10-14' }], {}); ok(near(day.policies.reduce((t, p) => t + p.total, 0), B.policies.reduce((t, p) => t + p.total, 0)), 'a list paid the same day as a statement is added to it, not put over it');

  // on a whole book: a one-cent list that comes two months after the newest statement moves no figure but the days it names
  // (before this held, it cut the book's value to a third and made half the book look lapsed)
  const demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f)))).recs.filter(r => r.date < '2026-09-20');
  const book0 = l => buildSummary(JSON.parse(JSON.stringify(l ? [...demo, l] : demo)), { today: '2026-11-20' }), of1 = (date, n, pay) => S.build([['Name', 'Policy', 'Commission', 'Type'], ...Array.from({ length: n }, (_, i) => ['Pat Sample' + 'abcdefghij'[i % 10] + 'abcdef'[i / 10 | 0], 'H' + i, pay, 'Renewal'])], { head: 0, map: { client: 0, policy: 1, amount: 2, kind: 3 }, paid: date, carrier: 'Humana', order: 'first', kind: 'auto', line: 'MED ADV' }).statements[0];
  const P = book0(), moved = (x, y) => { const out = [], walk = (a, b, at) => {
    if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > Math.max(1.01, Math.abs(a) * .02)) out.push(`${at} ${a} ${b}`); }
    else if (Array.isArray(a) && Array.isArray(b)) { if (Math.abs(a.length - b.length) > 1) out.push(`${at} ${a.length} ${b.length}`); else if (a.length === b.length && a.length < 14) a.forEach((v, i) => walk(v, b[i], `${at}[${i}]`)); }
    else if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], at ? at + '.' + k : k); }; walk(x, y, ''); return out; };
  const named = /^(maturity\.months_span|audit\.reconciliation|years\[\d\]\.avg_per_statement|ledger\.|tax_years\.years\[\d\]\.est_periods\[\d\]\.months_so_far|runrate\.recent_monthly|projections\.last_stmt_month)/;
  for (const date of ['2026-11-15', '2026-10-02', '2026-07-08']) eq(moved(P, book0(of1(date, 1, .01))).filter(x => !named.test(x)), [], `a one-cent list of ${date} moves nothing`);
  // sixty renewals: the same money whenever the list comes, and not one of them new business
  const near1 = book0(of1('2026-09-10', 60, 28)), late = book0(of1('2026-11-15', 60, 28)), sixty = 60 * 28;
  eq([near1.runrate.annual, late.runrate.annual], Array(2).fill(Math.round((P.runrate.annual + sixty / 90 * 365) * 100) / 100), 'the yearly residual grows by the list, the same however late it comes');
  for (const [what, B] of [['the same week', near1], ['two months later', late]]) { eq([B.convention.points, B.convention.apps, B.enrollments && B.enrollments.total], [P.convention.points, P.convention.apps, P.enrollments && P.enrollments.total], `${what}: no convention points and no new business`);
    const y = (b, k) => b.years.find(x => x.year === 2026)[k]; ok(near(y(B, 'net') - y(P, 'net'), sixty) && near(y(B, 'residual') - y(P, 'residual'), sixty), `${what}: the year has its dollars, as residual`);
    eq([B.value.inforce_policies - P.value.inforce_policies, B.retention.totals.lapsed, B.retention.totals.persistency], [60, P.retention.totals.lapsed, P.retention.totals.persistency], `${what}: sixty more policies pay, and nobody lapsed`); }
  const ch = b => b.changes.months.find(m => m.key === '2026-09'); eq([ch(near1).prev_last_date, ch(near1).prev_net], [ch(P).prev_last_date, ch(P).prev_net], 'part of a month is held against the same part of the month before, list or no list'); eq([late.changes.latest_key, late.changes.default_key], [P.changes.latest_key, P.changes.default_key], 'and a list alone in a later month is no month to compare');
  const ended = buildSummary([...base.map(r => ({ ...r, date: r.date.replace('2026', '2022'), year: 2022 })), list], {}); ok(ended.runrate.annual > 0 && near(ended.runrate.annual, 150 / 90 * 365), `statements that stopped years ago don't count as coming in: ${ended.runrate.annual}`);
}
module.exports = { HUMANA, book, run };
if (require.main === module) (async () => {
  await reading(); adding(); await (process.env.NOPAGES ? async () => {} : require('./fixtures/sheet-pages.js'))({ ok, eq, HUMANA, book, near });
  if (fails.length) { console.error('sheetread:\n  ' + fails.join('\n  ')); process.exit(1); } console.log(`sheetread: ${checks} checks passed`); process.exit(0);
})().catch(e => { console.error(fails.join('\n'), e); process.exit(1); });
