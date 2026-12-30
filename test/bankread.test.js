// A bank's own list of charges read into the log of costs (bankread.js, the page block "from a statement"): every bank's
// columns and signs, the place in plain words, what is logged already, and the list to tick on a phone and a computer.
// The same file in Roost and HiStak. Every charge here is made up.      Run: node test/bankread.test.js
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const B = require('../bankread.js'), C = require('../costs.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- the same three charges, a payment and a refund, the way each bank writes them ----
const WANT = [['2026-12-05', -12.5], ['2026-12-04', -400], ['2026-12-03', 38.5], ['2026-12-02', 1204.99], ['2026-12-01', 29.99]];
const BANKS = {
  'Chase card': `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
12/05/2026,12/06/2026,VISTAPRINT,Shopping,Return,12.50,
12/04/2026,12/04/2026,Payment Thank You-Mobile,,Payment,400.00,
12/03/2026,12/04/2026,SQ *BLUE SPRUCE CAFE,Food & Drink,Sale,-38.50,
12/02/2026,12/03/2026,BENEPATH INC,Professional Services,Sale,"-1,204.99",
12/01/2026,12/02/2026,ZOOM.US 888-799-9666,Professional Services,Sale,-29.99,`,
  'Chase checking': `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
CREDIT,12/05/2026,"REFUND VISTAPRINT",12.50,ACH_CREDIT,500.00,,
DSLIP,12/04/2026,"REMOTE ONLINE DEPOSIT #          1",400.00,CHECK_DEPOSIT,487.50,,
DEBIT,12/03/2026,"SQ *BLUE SPRUCE CAFE DENVER CO     12/02",-38.50,DEBIT_CARD,87.50,,
DEBIT,12/02/2026,"BENEPATH INC",-1204.99,DEBIT_CARD,126.00,,
DEBIT,12/01/2026,"ZOOM.US 888-799-9666",-29.99,DEBIT_CARD,1330.99,,`,
  'American Express': `Date,Description,Card Member,Account #,Amount
12/05/2026,VISTAPRINT,A SAMPLE,-01000,-12.50
12/04/2026,MOBILE PAYMENT - THANK YOU,A SAMPLE,-01000,-400.00
12/03/2026,TST* BLUE SPRUCE CAFE     DENVER              CO,A SAMPLE,-01000,38.50
12/02/2026,BENEPATH INC        SAMPLETOWN          NY,A SAMPLE,-01000,1204.99
12/01/2026,ZOOM.US 888-799-9666,A SAMPLE,-01000,29.99`,
  'Citi': `Status,Date,Description,Debit,Credit
Cleared,12/05/2026,"VISTAPRINT",,-12.50
Cleared,12/04/2026,"ONLINE PAYMENT, THANK YOU",,-400.00
Cleared,12/03/2026,"SQ *BLUE SPRUCE CAFE DENVER CO",38.50,
Cleared,12/02/2026,"BENEPATH INC",1204.99,
Cleared,12/01/2026,"ZOOM.US 888-799-9666",29.99,`,
  'Capital One': `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-12-05,2026-12-06,1234,VISTAPRINT,Merchandise,,12.50
2026-12-04,2026-12-04,1234,CAPITAL ONE MOBILE PYMT,Payment/Credit,,400.00
2026-12-03,2026-12-04,1234,SQ *BLUE SPRUCE CAFE,Dining,38.50,
2026-12-02,2026-12-03,1234,BENEPATH INC,Professional Services,1204.99,
2026-12-01,2026-12-02,1234,ZOOM.US,Internet,29.99,`,
  'Discover': `Trans. Date,Post Date,Description,Amount,Category
12/05/2026,12/05/2026,"VISTAPRINT",-12.50,"Merchandise"
12/04/2026,12/04/2026,"INTERNET PAYMENT - THANK YOU",-400.00,"Payments and Credits"
12/03/2026,12/03/2026,"SQ *BLUE SPRUCE CAFE DENVER CO",38.50,"Restaurants"
12/02/2026,12/02/2026,"BENEPATH INC",1204.99,"Services"
12/01/2026,12/01/2026,"ZOOM.US 888-799-9666 CA",29.99,"Services"`,
  'Apple Card': `Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By
12/05/2026,12/06/2026,"VISTAPRINT 1 MAIN ST SAMPLETOWN MA (RETURN)","Vistaprint","Other","Credit","-12.50","A Sample"
12/04/2026,12/04/2026,"ACH DEPOSIT INTERNET TRANSFER FROM ACCOUNT ENDING IN 0000","Ach Deposit Internet Transfer","Payment","Payment","-400.00","A Sample"
12/03/2026,12/04/2026,"SQ *BLUE SPRUCE CAFE 1 MAIN ST DENVER CO","Blue Spruce Cafe","Restaurants","Purchase","38.50","A Sample"
12/02/2026,12/03/2026,"BENEPATH INC","Benepath","Other","Purchase","1204.99","A Sample"
12/01/2026,12/02/2026,"ZOOM.US 888-799-9666","Zoom.us","Other","Purchase","29.99","A Sample"`,
  'Bank of America checking': `Description,,Summary Amt.
Beginning balance as of 12/01/2026,,"1,330.99"
Total credits,,"412.50"
Total debits,,"-1,273.48"
Ending balance as of 12/05/2026,,"470.01"

Date,Description,Amount,Running Bal.
12/01/2026,Beginning balance as of 12/01/2026,,"1,330.99"
12/01/2026,"ZOOM.US 12/01 PURCHASE 888-799-9666 CA","-29.99","1,301.00"
12/02/2026,"BENEPATH INC 12/02 PURCHASE SAMPLETOWN NY","-1,204.99","96.01"
12/03/2026,"SQ *BLUE SPRUCE 12/03 PURCHASE DENVER CO","-38.50","57.51"
12/04/2026,"SAMPLE CARRIER DES:COMMISSION ID:0000 INDN:A SAMPLE","400.00","457.51"
12/05/2026,"VISTAPRINT 12/05 REFUND","12.50","470.01"`,
  'Wells Fargo, no names over the columns': `"12/05/2026","12.50","*","","VISTAPRINT REFUND"
"12/04/2026","400.00","*","","SAMPLE CARRIER DIR DEP 261204"
"12/03/2026","-38.50","*","","PURCHASE AUTHORIZED ON 12/02 SQ *BLUE SPRUCE CAFE Denver CO S300000000000000 CARD 0000"
"12/02/2026","-1204.99","*","","BENEPATH INC"
"12/01/2026","-29.99","*","","RECURRING PAYMENT AUTHORIZED ON 11/30 ZOOM.US 888-799-9666 CA"`,
  'US Bank': `"Date","Transaction","Name","Memo","Amount"
"2026-12-05","CREDIT","VISTAPRINT","Download from usbank.com.","12.50"
"2026-12-04","CREDIT","ELECTRONIC DEPOSIT SAMPLE CARRIER","Download from usbank.com.","400.00"
"2026-12-03","DEBIT","SQ *BLUE SPRUCE CAFE","Download from usbank.com.","-38.50"
"2026-12-02","DEBIT","BENEPATH INC","Download from usbank.com.","-1204.99"
"2026-12-01","DEBIT","ZOOM.US","Download from usbank.com.","-29.99"`,
  'a credit union that says which way in a column': `Account Number;Post Date;Check;Description;Amount;Credit Debit Indicator
0000;12/05/2026;;VISTAPRINT;12.50;Credit
0000;12/04/2026;;SAMPLE CARRIER;400.00;Credit
0000;12/03/2026;;BLUE SPRUCE CAFE;38.50;Debit
0000;12/02/2026;;BENEPATH INC;1,204.99;Debit
0000;12/01/2026;;ZOOM.US;29.99;Debit`,
};
for (const [bank, csv] of Object.entries(BANKS)) for (const [how, text] of [['', csv], [', from Windows', '\uFEFF' + csv.replace(/\n/g, '\r\n') + '\r\n']]) {
  const r = B.read(text); eq(r.rows.map(x => [x.d, x.a]), WANT, bank + how); eq([r.unsure, !!r.none], [false, false], `${bank}${how}: sure of it`);
  const p = B.places(r.rows, []); eq(p.list.map(g => g.name.replace(/ (?:Denver|1 Main St).*$/, '').replace(/ 12\/0\d Purchase.*$/, '')).map(x => x.replace(/^Blue Spruce$/, 'Blue Spruce Cafe')).sort(), ['Benepath', 'Blue Spruce Cafe', 'Zoom'], `${bank}: the places in plain words`);
  eq(p.list.map(g => g.kind).sort(), ['crm', 'leads', bank === 'Bank of America checking' ? 'other' : 'meals'].sort(), `${bank}: and what kind they are`);
}
const OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST><DTSTART>20261201<DTEND>20261231
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261205120000[-7:MST]<TRNAMT>12.50<FITID>5<NAME>VISTAPRINT</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261204120000<TRNAMT>400.00<FITID>4<NAME>PAYMENT - THANK YOU</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261204
<DTUSER>20261203
<TRNAMT>-38.50
<FITID>3
<NAME>SQ *SPRUCE &amp; PINE CAFE
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>-1204.99<FITID>2<NAME>BENEPATH INC</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261201</DTPOSTED><TRNAMT>-29.99</TRNAMT><FITID>1</FITID><NAME>ZOOM.US</NAME></STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>-1.00</LEDGERBAL></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
{ const r = B.read(OFX); eq(r.rows.map(x => [x.d, x.a]), WANT, 'OFX, QFX and QBO, old and new'); eq(B.places(r.rows, []).list.map(g => g.name).sort(), ['Benepath', 'Spruce & Pine Cafe', 'Zoom'], 'with its places'); }

// only charges, no word that tells the sides apart; and one that could be either
eq(B.read('Date,Description,Amount\n12/01/2026,ACME A,5.00\n12/02/2026,ACME B,6.00').rows.map(r => r.a), [6, 5], 'only charges, written plain');
eq(B.read('Date,Description,Amount\n12/01/2026,ACME A,-5.00\n12/02/2026,ACME B,-6.00').rows.map(r => r.a), [6, 5], 'only charges, written with a minus');
{ const r = B.read('Date,Description,Amount\n12/01/2026,ACME A,-5.00\n12/02/2026,ACME B,6.00'); eq([r.rows.map(x => x.a), r.unsure], [[-6, 5], true], 'one of each: minus is money out, and it says it is not sure'); }
for (const t of ['', 'hello', 'a,b,c\n1,2,3', '<html><body>Sign in</body></html>', '%PDF-1.4 ...', null]) eq([B.read(t).rows.length, B.read(t).none], [0, true], `not a list: ${String(t).slice(0, 12)}`);
eq(B.read('Date,Description,Amount\n12/01/2026,A,5.00\n13/45/2026,B,6.00\n12/02/2026,"He said ""hi"", twice",$1,"').bad, 1, 'a line that makes no sense is counted, not guessed');
eq(['12/3/26', '2026-12-03', '2026-12-03T10:00:00', '03 Dec 2026', 'Dec 3, 2026', '20261203', '2/30/2026', '12/03/2026 10:15 AM', ''].map(B.dayOf), ['2026-12-03', '2026-12-03', '2026-12-03', '2026-12-03', '2026-12-03', '2026-12-03', null, '2026-12-03', null], 'days');
eq(['$1,234.56', '(12.00)', '-$5', '5.00-', '12.00 CR', '.5', '1,23', 'x', '', '0'].map(B.moneyOf), [1234.56, -12, -5, -5, -12, 0.5, null, null, null, 0], 'amounts');
for (const [t, want] of [['PURCHASE AUTHORIZED ON 12/03 KING SOOPERS #0123 LOUISVILLE CO S303337051234567 CARD 1234', 'King Soopers Louisville'], ['CHECKCARD 1203 SHELL OIL 57444212 DENVER CO', 'Shell Oil Denver'], ['AMZN Mktp US*2K3AB1XY0 Amzn.com/bill WA', 'Amazon'],
  ['FACEBK *X2Y3Z4 fb.me/ads CA', 'Facebook ads'], ['UBER   *TRIP HELP.UBER.COM CA', 'Uber'], ['Lead Heroes LLC 800-555-0199 TX', 'Lead Heroes'], ['USPS PO 0725550301 LOUISVILLE CO', 'USPS'], ['UNITED      0162345678901 UNITED.COM TX', 'United Airlines'], ['', 'Unknown'], ['<b>{c}</b>', 'B C /B']])
  eq(B.nameOf(t).name, want, `"${t.slice(0, 30)}"`);

// ---- what is in the log already, what only moved, what was paid back ----
{
  const rows = [['2026-12-20', 38.5, 'SQ *BLUE SPRUCE CAFE'], ['2026-12-20', 38.5, 'SQ *BLUE SPRUCE CAFE'], ['2026-12-10', 60, 'VISTAPRINT'], ['2026-12-15', -60, 'VISTAPRINT'], ['2026-12-11', 60, 'VISTAPRINT'], ['2026-12-01', 500, 'CHASE CREDIT CRD AUTOPAY'], ['2026-12-01', 100, 'ATM WITHDRAWAL 123 MAIN'], ['2026-12-02', 89, 'DIALER PRO'], ['2026-11-02', 89, 'DIALER PRO'], ['2026-12-03', 12, 'GROCERY BARN']].map(([d, a, t]) => ({ d, a, t }));
  const log = [{ id: 'k3', d: '2026-12-18', a: 38.5, g: 'meals', t: 'Lunch with Bo' }, { id: 'k2@2026-12-01', d: '2026-12-01', a: 89, g: 'crm', t: 'Dialer' }, { id: 'k9', d: '2026-10-01', a: 20, g: 'marketing', t: 'Vistaprint flyers' }, { id: 'k1', d: '2026-12-10', m: 38.5, t: 'The bank' }];
  const p = B.places(rows, log);
  eq([p.logged, p.moved, p.back, p.charges, p.from, p.to], [2, 2, 1, 4, '2026-11-02', '2026-12-20'], 'each logged cost stands for one charge; moved and paid back are left out');
  eq(p.list.map(g => [g.name, g.kind, g.known, g.rows.map(r => r.d), g.sum]), [['Dialer Pro', 'crm', true, ['2026-11-02'], 89], ['Vistaprint', 'marketing', true, ['2026-12-11'], 60], ['Blue Spruce Cafe', 'meals', false, ['2026-12-20'], 38.5], ['Grocery Barn', 'other', false, ['2026-12-03'], 12]], 'the ones logged before are first, with their kind');
  const all = p.list.flatMap(g => g.rows.map(r => ({ date: r.d, amount: r.a, kind: g.kind, text: g.name }))), r = C.applyAction(null, { action: 'many', items: all }, '2026-12-26');
  eq([Object.keys(r.state.items).length, r.state.n, C.buildCosts(r.state, [], { today: '2026-12-26' }).years[2026].spent], [4, 5, 199.5], 'logged together');
  eq(B.places(rows, C.buildCosts(r.state, [], { today: '2026-12-26' }).items.concat(log)).charges, 0, 'the same statement again: nothing left to log');
  eq(C.applyAction(r.state, { action: 'restore', items: r.was }, '2026-12-26').state.items, {}, 'and Undo takes all of them out');
  for (const items of [[], null, [{ date: '2026-12-01', amount: 0, kind: 'crm', text: 'x' }], [{ date: '2026-12-01', amount: 1, kind: 'nope', text: 'x' }], [null], Array(501).fill(all[0])]) { assert.throws(() => C.applyAction(null, { action: 'many', items }, '2026-12-26')); n++; }
}

// ---- did the pay arrive ----
{
  const pay = [['2026-10-02', 1000.1], ['2026-10-09', 900], ['2026-10-16', 850.25], ['2026-10-23', 700], ['2026-10-30', 640], ['2026-11-06', 300], ['2026-11-13', 200], ['2026-11-20', 410], ['2026-11-27', 0], ['2026-12-18', 505]].map(([d, a]) => ({ d, a }));
  const came = [['2026-10-06', 1000.1], ['2026-10-13', 900], ['2026-10-20', 850.25], ['2026-11-03', 590], ['2026-11-17', 500], ['2026-11-24', 77.7]].map(([d, a], i) => ({ d, a: -a, t: `SAMPLE FMO LLC DES:COMMISSION ID:${1000 + i} INDN:A SAMPLE` }));
  const rows = came.concat([{ d: '2026-10-21', a: -700, t: 'TRANSFER FROM SAVINGS' }, { d: '2026-10-25', a: -45, t: 'A FRIEND' }, { d: '2026-10-07', a: 61.2, t: 'GROCERY BARN' }, { d: '2026-12-20', a: 5, t: 'GROCERY BARN' }, { d: '2026-10-01', a: 5, t: 'GROCERY BARN' }]);
  const r = B.arrived(rows, pay), short = l => l.map(x => [x.d || x.on, x.a, x.on && x.d ? x.on : null]);
  eq(short(r.came), [['2026-11-13', 200, '2026-11-17'], ['2026-11-06', 300, '2026-11-17'], ['2026-10-16', 850.25, '2026-10-20'], ['2026-10-09', 900, '2026-10-13'], ['2026-10-02', 1000.1, '2026-10-06']], 'the exact amounts, and two paid as one');
  eq(r.other.map(x => [x.d, x.a, x.got, x.on]), [['2026-11-20', 410, 77.7, '2026-11-24'], ['2026-10-30', 640, 590, '2026-11-03']], 'another amount than the statement says');
  eq([short(r.missing), short(r.soon), r.extra, r.asked, r.sum], [[['2026-10-23', 700, null]], [['2026-12-18', 505, null]], [], 9, 3250.35], 'one never came, one may still come; a transfer of the same amount is not the pay');
  const x = B.arrived(rows.concat({ d: '2026-12-10', a: -321, t: 'SAMPLE FMO LLC DES:COMMISSION ID:2000' }), pay); eq(x.extra.map(e => [e.on, e.a]), [['2026-12-10', 321]], 'pay with no statement here');
  eq([B.rightWay(rows.map(q => ({ d: q.d, a: -q.a, t: q.t })), pay), B.rightWay(rows, pay) === rows], [rows, true], 'a file read the wrong way round is turned by your own pay');
  eq([B.arrived([], pay).asked, B.arrived(rows, []).asked], [0, 0], 'nothing to go by');
  // a year of weekly pay, two the same amount in a row, some dropped at random: exactly those are missing
  let seed = 7; const rnd = m => (seed = (seed * 16807) % 2147483647) % m;
  for (let k = 0; k < 60; k++) {
    const list = Array.from({ length: 52 }, (v, i) => ({ d: new Date(Date.UTC(2025, 0, 3 + i * 7)).toISOString().slice(0, 10), a: rnd(9) ? 500 + rnd(90000) / 100 : 512.5 })), gone = new Set(Array.from({ length: rnd(5) }, () => 2 + rnd(46)));
    const bank = [{ d: '2024-12-20', a: 1, t: 'X' }, { d: '2026-02-01', a: 1, t: 'X' }].concat(list.flatMap((c, i) => (gone.has(i) ? [] : [{ d: new Date(Date.parse(c.d) + (2 + rnd(3)) * 864e5).toISOString().slice(0, 10), a: -c.a, t: `FMO PAY 88${i}` }])));
    const g = B.arrived(bank, list), lost = [...gone].map(i => Math.round(list[i].a * 100)).sort(); eq([g.missing.concat(g.other).map(c => Math.round(c.a * 100)).sort(), g.extra.length, g.asked], [lost, 0, 52], `a year of pay ${k}`);
  }
}

// ---- the page: the file picked, ticked and logged ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; }
  if (!chromium) { console.log(`bankread: ${n} checks passed (the page part skipped: no browser)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js');
  await start(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-')), browser = await chromium.launch();
  try {
    for (const [w, h, touch] of [[360, 760, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); await ctx.addCookies(cookieFor());
      const p = await ctx.newPage(), errors = [], sent = []; p.on('pageerror', e => errors.push(String(e))); p.on('request', r => { if (r.method() === 'POST' && /\/api\/costs/.test(r.url())) sent.push(r.postData()); }); p.setDefaultTimeout(60000);
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && document.getElementById('content').style.display === 'block');
      const T = await p.evaluate(() => { startTour = () => {}; gotoView('expenses'); return isoToday(); });
      const on = k => { const d = new Date(Date.parse(T + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10); return `${d.slice(5, 7)}/${d.slice(8)}/${d.slice(0, 4)}`; }, iso = k => new Date(Date.parse(T + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
      const text = q => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.offsetParent).map(e => e.innerText.replace(/\s+/g, ' ').trim()), q), closed = () => p.waitForFunction(() => !document.getElementById('bkBg'));
      const toast = t => p.waitForFunction(x => [...document.querySelectorAll('body *')].some(e => !e.children.length && e.textContent === x && e.offsetParent !== null), t).then(() => n++);
      const pick = async (name, body) => { const f = path.join(dir, name); fs.writeFileSync(f, body); const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#coBox [data-bk="file"]')]); await c.setFiles(f); await p.waitForSelector('#bkBg'); };
      const post = b => p.evaluate(o => coPost(o), b), log = () => p.evaluate(() => coData().items.map(x => [x.d, x.a, x.g, x.t]));

      await post({ action: 'cost', date: iso(-40), amount: 15, kind: 'marketing', text: 'Vistaprint' }); await post({ action: 'cost', date: iso(-3), amount: 38.5, kind: 'meals', text: 'Lunch with Zed' });
      const many = Array.from({ length: 14 }, (x, i) => `${on(-9)},,GROCERY BARN ${'ABCDEFGHIJKLMN'[i]}STREET,Groceries,Sale,-${i + 1}.00,`).join('\n');
      const csv = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n${on(-1)},,Payment Thank You-Mobile,,Payment,400.00,\n${on(-2)},,SQ *BLUE SPRUCE CAFE,Food,Sale,-38.50,\n${on(-4)},,VISTAPRINT 402-935-7733,Shopping,Sale,-60.00,\n${on(-5)},,DIALER PRO,Services,Sale,-89.00,\n${on(-6)},,DIALER PRO,Services,Sale,-11.00,\n${many}`;
      await pick('chase.csv', csv);
      const day = k => p.evaluate(d => coDay(d), iso(k));
      eq((await text('#bkForm > .td-hint'))[0], `${await day(-9)} to ${await day(-1)}: 17 charges at 16 places. 1 is logged already. The file stays on this device.`, `${at}: what's in it`);
      eq((await text('#bkList .bk-row')).slice(0, 2), [`Vistaprint Marketing · ${await day(-4)} $60.00`, 'Dialer Pro CRM / software · 2 times $100.00'], `${at}: the known one first`);
      eq([await p.isChecked('#bkList [data-bk="all"] >> nth=0'), await p.isChecked('#bkList [data-bk="all"] >> nth=1'), await text('#bkSave')], [true, false, ['Log 1 cost, $60.00']], `${at}: and ticked`);
      ok(await p.evaluate(() => { const c = document.querySelector('#bkBg .td-card'), r = c.getBoundingClientRect(), s = document.getElementById('bkSave').getBoundingClientRect(), rows = [...document.querySelectorAll('.bk-row')].map(e => Math.round(e.getBoundingClientRect().height)); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1 && s.bottom <= r.bottom && s.top > r.top && c.scrollWidth <= c.clientWidth && document.getElementById('bkList').scrollHeight <= document.getElementById('bkList').clientHeight + 1 && new Set(rows).size === 1 && rows[0] >= 44 && [...document.querySelectorAll('#bkBg .btn,#bkBg .bk-tick')].every(b => b.getBoundingClientRect().height >= 43.9); }), `${at}: it fits, rows are the same height and the button is in sight`);
      if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `bank-${w}.png`) });
      await p.evaluate(() => document.querySelector('#bkList li:last-child').scrollIntoView({ block: 'end' })); ok(await p.evaluate(() => { const c = document.querySelector('#bkBg .td-card'); c.scrollTop = c.scrollHeight; const r = document.querySelector('.bk-turn').getBoundingClientRect(), s = document.querySelector('.bk-acts').getBoundingClientRect(); return r.bottom <= s.top + 1; }), `${at}: the end of the list can be reached`); await p.evaluate(() => { document.querySelector('#bkBg .td-card').scrollTop = 0; });
      // one place opened: one of its two charges, and another kind
      await p.click('#bkList [data-bk="open"] >> nth=1'); await p.check('#bkList [data-bk="one"] >> nth=0'); eq([await text('#bkSave'), await p.evaluate(() => document.querySelectorAll('#bkList [data-bk="all"]')[1].indeterminate)], [['Log 2 costs, $149.00'], true], `${at}: one of the two`);
      await p.selectOption('#bkList [data-bk="kind"]', 'leads'); ok((await text('#bkList .bk-row'))[1].includes('Leads · 2 times $100.00'), `${at}: as leads`); if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `bank-open-${w}.png`) });
      await p.fill('#bkQ', 'barn c'); eq((await text('#bkList .bk-row')).length, 1, `${at}: found by name`); await p.check('#bkList [data-bk="all"]'); await p.fill('#bkQ', 'zzz'); eq(await text('#bkList li'), ['No place by that name.'], `${at}: nothing by that name`); await p.fill('#bkQ', '');
      eq([await text('#bkSave'), await p.evaluate(() => document.querySelectorAll('#bkList [data-bk="all"]:checked').length)], [['Log 3 costs, $152.00'], 2], `${at}: what was ticked stays ticked`);
      sent.length = 0; await p.click('#bkSave'); await closed(); await toast('Logged 3 costs, $152.00.');
      eq((await log()).slice(0, 5), [[iso(-3), 38.5, 'meals', 'Lunch with Zed'], [iso(-4), 60, 'marketing', 'Vistaprint'], [iso(-5), 89, 'leads', 'Dialer Pro'], [iso(-9), 3, 'other', 'Grocery Barn Cstreet'], [iso(-40), 15, 'marketing', 'Vistaprint']], `${at}: logged on their days`);
      eq([sent.length, sent.some(b => /BLUE SPRUCE|Payment Thank|Grocery Barn A/i.test(b))], [1, false], `${at}: what wasn't ticked was sent nowhere`);
      // the same file again; Undo; the other formats; no list in it
      await pick('chase.csv', csv); ok((await text('#bkForm > .td-hint'))[0].includes('4 are logged already'), `${at}: the same file again`); eq(await text('#bkSave'), ['Log 1 cost, $11.00'], `${at}: the dialer's other one is offered`); await p.keyboard.press('Escape'); await closed();
      await p.evaluate(() => { [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Undo' && b.offsetParent !== null).pop().click(); }); await toast('Undone.'); eq((await log()).length, 2, `${at}: Undo takes all three out`);
      await pick('x.qfx', OFX.replace(/2026120(\d)/g, (m, d) => iso(-20 + Number(d)).replace(/-/g, ''))); eq((await text('#bkList b')).filter(t => !t.startsWith('$')).length, 3, `${at}: a QFX file`); await p.click('#bkBg [data-bk="turn"]'); await p.waitForFunction(() => /Vistaprint/.test(document.getElementById('bkForm').textContent)); n++; await p.keyboard.press('Escape');
      await pick('x.pdf', '%PDF-1.4 not a list'); eq([await text('#bkTitle'), (await text('#bkForm .td-hint'))[0].startsWith('That’s a PDF. On your bank’s site')], [['No charges found'], true], `${at}: says what to pick instead`); await p.click('#bkBg .td-save'); await closed();
      // did the pay arrive: the statements' own paychecks, one left out, one short, and one with no statement
      const checks = await p.evaluate(() => bkChecks()), last = checks.slice(-6), m2 = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), us = (d, k) => { const x = new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString(); return `${x.slice(5, 7)}/${x.slice(8, 10)}/${x.slice(0, 4)}`; };
      ok(last.length === 6, `${at}: paychecks to go by`); const lines = last.map((c, i) => (i === 1 ? '' : `${us(c.d, 3)},SAMPLE FMO DES:COMMISSION ID:${i},${(i === 3 ? c.a - 10 : c.a).toFixed(2)}`)).filter(Boolean);
      const bank = `Date,Description,Amount\n${us(last[0].d, 0)},GROCERY BARN,-5.00\n${lines.join('\n')}\n${us(last[5].d, 20)},SAMPLE FMO DES:COMMISSION ID:9,77.70\n${us(last[5].d, 30)},GROCERY BARN,-6.00`;
      const pays = async body => { const f = path.join(dir, 'pay.csv'); fs.writeFileSync(f, body); const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#view-month [data-bk="payfile"]')]); await c.setFiles(f); await p.waitForSelector('#bkBg'); };
      await p.evaluate(() => gotoView('month')); await pays(bank); const dOf = d => new Date(d + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(d.slice(0, 4) === T.slice(0, 4) ? {} : { year: 'numeric' }) }), asked = await p.evaluate(d => bkChecks().filter(c => c.d >= d).length, last[0].d);
      if (asked === 6) {
        eq([await text('#bkTitle'), (await text('#bkForm .td-hint'))[0].includes(`: 4 of 6 paychecks on your statements came in, ${m2(last.reduce((s, c, i) => s + (i === 1 || i === 3 ? 0 : c.a), 0))}.`)], [['2 paychecks to ask about'], true], `${at}: what came (${(await text('#bkForm .td-hint'))[0]})`);
        eq((await text('#bkPayList .co-row')).map(t => t.replace(/ Statement of.*$/, '')), [`${m2(last[1].a)} isn’t there`, `${m2(last[3].a - 10)} came, not ${m2(last[3].a)}`, `$77.70 with no statement here Came ${await dOf(new Date(Date.parse(last[5].d) + 20 * 864e5).toISOString().slice(0, 10))} · Sample Fmo`], `${at}: each of them`);
        ok(await p.evaluate(() => { const c = document.querySelector('#bkBg .td-card'), r = c.getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && c.scrollWidth <= c.clientWidth && new Set([...document.querySelectorAll('#bkPayList .co-row')].map(e => Math.round(e.getBoundingClientRect().height))).size === 1 && [...document.querySelectorAll('#bkPayList b,#bkPayList small')].every(e => e.scrollWidth <= e.clientWidth + 1); }), `${at}: it fits, nothing is cut off`); if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, `pay-${w}.png`) });
      }
      await p.click('#bkBg [data-bk="costs"]'); await p.waitForSelector('#bkList'); eq((await text('#bkList .bk-row')).map(t => t.split(' Other')[0]), ['Grocery Barn'], `${at}: the costs of the same file`); await p.click('#bkBg [data-bk="pay"]'); await p.waitForSelector('#bkPayList'); n++; await p.keyboard.press('Escape'); await closed();
      await pays('Date,Description,Amount\n' + last.map(c => `${us(c.d, 2)},GROCERY BARN,-5.00`).join('\n') + `\n${us(last[5].d, 30)},GROCERY BARN,-5.00`); eq([await text('#bkTitle'), await p.$('#bkPayList')], [['Your pay isn’t in this file'], null], `${at}: another account's file`); await p.click('#bkBg .td-save'); await closed();
      await post({ action: 'restore', items: { k1: null, k2: null } }); eq(await log(), [], `${at}: clean`);
      eq(errors, [], `${at}: no errors on the page`); await ctx.close();
    }
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(`bankread: ${n} checks passed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
