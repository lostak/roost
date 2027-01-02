'use strict';
// Follow-ups (the call list): the same cases as HiStak's test/followups.test.js, run against Roost: which policies land
// on the list and why, how done / snooze / reopen marks apply, input validation and the saved-state cap (followups.js,
// through aggregate.js buildSummary with the marks in config.profile.followups), and the CSV the page downloads
// (index.html followupsCsvRows / exportFollowupsCsv / csvCell). HiStak's HTTP and per-account checks have no Roost
// counterpart (one agent, one computer); the page wiring is checked in test/ui-wiring.test.js.
// Zero dependencies, synthetic records only (no PII). Run: node test/followups.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildSummary } = require('../aggregate.js');
const fu = require('../followups.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const item = (section, policy, client, product, carrier, payable) =>
  ({ section, policy, client, product, carrier, premium: 0, comm_pct: 0, payable, agents: [{ name: 'JANE AGENT', level: 100 }] });
const mk = (date, items) => {
  const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
  const adv = sum('advances'), res = sum('commission'), cb = sum('chargebacks');
  return { file: date + '.pdf', holder: 'Jane Agent', date, year: +date.slice(0, 4), pending: false, paid: true, no_pay_reason: null,
    pay_period_net: adv + res + cb, advances_total: adv, residual_total: res, chargebacks_total: cb, pending_total: 0,
    ytd_advances: 0, ytd_commission: 0, ytd_chargebacks: 0, ytd_total: 0, items };
};
const MA = 'HUMANA MEDADVANTAGE', DENTAL = 'AMERITAS DENTAL', LIFE = 'UHC LIFE TERM 20';
// Latest statement: 2026-06-24 (the same book as HiStak's test).
//  MA-NEW   TEST, NEWMA    MA written 2026-05-20 (35 days before latest) -> in the 90-day window
//  MA-OLD   TEST, OLDMA    MA written 2026-01-07 (outside the window)
//  CB-1     TEST, GONE     life policy charged back 2026-06-10 with no replacement -> chargeback
//  RW-1/2   TEST, SWITCH   dental clawed back, reissued as new dental -> a rewrite, not on the list
//  LP-1     TEST, STOPPED  monthly dental residual that stopped 2026-03-25 -> residual stopped
//  OLD-CB   TEST, ANCIENT  chargeback back in Jan (too old to call about)
const recs = [];
const weeks = [];
for (let d = Date.parse('2026-01-07T00:00:00Z'); d <= Date.parse('2026-06-24T00:00:00Z'); d += 7 * 864e5) weeks.push(new Date(d).toISOString().slice(0, 10));
for (const w of weeks) {
  const items = [];
  if (w === '2026-01-07') items.push(item('advances', 'MA-OLD', 'TEST, OLDMA', MA, 'Humana', 300),
    item('advances', 'LP-1', 'TEST, STOPPED', DENTAL, 'Ameritas', 80),
    item('advances', 'OLD-CB', 'TEST, ANCIENT', LIFE, 'UHC', 400),
    item('advances', 'RW-1', 'TEST, SWITCH', DENTAL, 'Ameritas', 60));
  if (w === '2026-01-21') items.push(item('chargebacks', 'OLD-CB', 'TEST, ANCIENT', LIFE, 'UHC', -400));
  if (w === '2026-02-04') items.push(item('advances', 'CB-1', 'TEST, GONE', LIFE, 'UHC', 500));
  if (w === '2026-05-20') items.push(item('advances', 'MA-NEW', 'TEST, NEWMA', MA, 'Humana', 350));
  if (w === '2026-06-10') items.push(item('chargebacks', 'CB-1', 'TEST, GONE', LIFE, 'UHC', -250));
  if (w === '2026-04-01') items.push(item('chargebacks', 'RW-1', 'TEST, SWITCH', DENTAL, 'Ameritas', -60),
    item('advances', 'RW-2', 'TEST, SWITCH', 'AMERITAS DENTAL PLUS', 'Ameritas', 70));
  // LP-1 pays $10 residual on the last statement of each month Jan..Mar, then stops
  if (['2026-01-28', '2026-02-25', '2026-03-25'].includes(w)) items.push(item('commission', 'LP-1', 'TEST, STOPPED', DENTAL, 'Ameritas', 10));
  // MA-OLD keeps paying residual every week (still active)
  if (w > '2026-01-07') items.push(item('commission', 'MA-OLD', 'TEST, OLDMA', MA, 'Humana', 20));
  recs.push(mk(w, items));
}

const TODAY = '2026-06-26';
// Roost keeps the marks in its profile (config.json profile.followups; the phone's saved settings).
const build = (today, marks) => buildSummary(recs, { today, profile: marks ? { followups: marks } : {} }).followups;
const F = build(TODAY);
ok(F && Array.isArray(F.items), 'summary carries a follow-ups list');
eq(F.as_of, '2026-06-24', 'the list says which statements it is based on');
eq(F.today, TODAY, '... and the day it was built for');
const byPol = p => F.items.filter(i => i.policy === p);

// ---- which policies land on the list ----
const ma = byPol('MA-NEW');
eq(ma.length, 1, 'new MA inside the 90-day window is listed');
eq(ma[0].kind, 'ma_window', '... as a disenrollment-window call');
eq(ma[0].days_left, 90 - 37, '... with the days left in the window, from today and not from the newest statement');
eq(ma[0].due, '2026-08-18', '... and the day the window closes');
eq(ma[0].amount, 350, '... and the initial commission at stake');
eq([ma[0].client, ma[0].carrier, ma[0].date], ['TEST, NEWMA', 'Humana', '2026-05-20'], '... for that client and carrier, dated by the sale');
eq(byPol('MA-OLD').length, 0, 'MA written long ago and still paying is not listed');

const cb = byPol('CB-1');
eq(cb.map(i => i.kind), ['chargeback'], 'a recent chargeback with no replacement is listed');
eq(cb[0].amount, 250, '... with the amount clawed back');
eq(cb[0].date, '2026-06-10', '... dated by the chargeback, not the sale');
eq(byPol('OLD-CB').length, 0, 'a chargeback from months ago is not a call to make now');
eq(byPol('RW-1').length + byPol('RW-2').length, 0, 'a rewrite (client stayed) is not on the list');

const lp = byPol('LP-1');
eq(lp.map(i => i.kind), ['lapse'], 'residual that stopped recently is listed');
eq(lp[0].date, '2026-03-25', '... dated by the last residual');
ok(lp[0].amount >= 110 && lp[0].amount <= 135, 'a ~monthly $10 residual is valued at roughly $120-130 a year (' + lp[0].amount + ')');

const cross = F.items.filter(i => i.kind === 'cross_sell');
ok(cross.some(i => i.client === 'TEST, OLDMA' && /Dental/.test(i.missing)), 'active MA client with no dental is a cross-sell');
ok(!cross.some(i => i.client === 'TEST, GONE'), 'clients with nothing active are not cross-sell calls');
ok(cross.every(i => i.amount === null && i.policy === ''), 'a cross-sell is about the client, with no amount or policy');

eq(F.items.map(i => i.kind).filter((k, i, a) => a.indexOf(k) === i), ['ma_window', 'chargeback', 'lapse', 'cross_sell'],
  'most urgent first: disenroll window, chargebacks, stopped residual, then cross-sell');
ok(F.items.every(i => /^[a-f0-9]{12}$/.test(i.id)), 'every item has an opaque 12-hex id');
eq(new Set(F.items.map(i => i.id)).size, F.items.length, 'ids are unique');
ok(F.items.every(i => !i.id.includes(i.policy || '~') && !i.id.includes('TEST')), 'ids carry no policy number or name');
eq(ma[0].id, fu.fuId('ma_window', 'TEST, NEWMA', 'MA-NEW'), 'the id is the same hash the phone builds make (a mark syncs)');
ok(F.items.every(i => i.status === 'open'), 'with no marks, everything is open');
eq(F.counts.urgent, 3, 'three urgent calls');
eq(F.counts.at_stake, Math.round((350 + 250 + lp[0].amount) * 100) / 100, 'at stake sums the urgent amounts');
eq(F.counts.by_kind.cross_sell, cross.length, 'cross-sell openings are counted apart from the urgent calls');

// ---- done / snooze / reopen ----
let r = fu.applyAction({}, { id: ma[0].id, action: 'done' }, TODAY);
eq(r.status, 'done', 'done marks the item done');
eq(r.entry, { s: 'done', at: TODAY }, '... and records the day');
let s2 = build(TODAY, r.state);
eq(s2.items.find(i => i.id === ma[0].id).status, 'done', 'the mark is applied on the next build');
eq(s2.items.find(i => i.id === ma[0].id).done_at, TODAY, '... with the day it was done');
eq(s2.counts.urgent, 2, '... and it drops out of the urgent count');
eq(s2.counts.at_stake, Math.round((250 + lp[0].amount) * 100) / 100, '... and out of the amount at stake');
eq(s2.counts.done_week, 1, '... and counts as done this week');
eq(build('2026-07-04', r.state).counts.done_week, 0, 'done more than a week ago is no longer "this week"');
eq(s2.state, r.state, 'the saved marks travel with the list (the page merges in what it marked since)');

r = fu.applyAction(r.state, { id: cb[0].id, action: 'snooze', days: 14 }, TODAY);
eq(r.entry.until, '2026-07-10', 'snooze hides it for the given number of days');
s2 = build(TODAY, r.state);
eq(s2.items.find(i => i.id === cb[0].id).status, 'snoozed', 'snoozed while the date is ahead');
eq(s2.items.find(i => i.id === cb[0].id).until, '2026-07-10', '... until that day');
eq(s2.counts.snoozed, 1, '... and counted as snoozed, not urgent');
s2 = build('2026-07-10', r.state);
eq(s2.items.find(i => i.id === cb[0].id).status, 'open', 'and back on the list when the snooze ends');
eq(fu.applyAction(r.state, { id: cb[0].id, action: 'snooze' }, TODAY).entry.until, '2026-07-10', 'snooze defaults to two weeks');

r = fu.applyAction(r.state, { id: ma[0].id, action: 'reopen' }, TODAY);
eq(r.status, 'open', 'reopen clears the mark');
// Roost keeps an explicit "open" (HiStak deletes the key): the desktop and the phone merge their copies, newest wins.
eq(r.state[ma[0].id], { s: 'open', at: TODAY }, '... as an explicit open, so a synced copy can\'t bring "done" back');
eq(build(TODAY, r.state).items.find(i => i.id === ma[0].id).status, 'open', '... and the item is back on the list');

for (const bad of [{ id: 'P123', action: 'done' }, { id: ma[0].id, action: 'delete' }, { id: '<script>', action: 'done' },
  { id: ma[0].id, action: 'snooze', days: 0 }, { id: ma[0].id, action: 'snooze', days: 365 }, { id: ma[0].id, action: 'snooze', days: 'x' }]) {
  let threw = false; try { fu.applyAction({}, bad, TODAY); } catch { threw = true; }
  ok(threw, 'rejected: ' + JSON.stringify(bad));
}
const junk = fu.applyAction({ 'not-an-id': { s: 'done' }, abc: 5 }, { id: ma[0].id, action: 'done' }, TODAY).state;
eq(Object.keys(junk), [ma[0].id], 'junk keys in saved state are dropped');
const big = {}; for (let i = 0; i < 1600; i++) big[i.toString(16).padStart(12, '0')] = { s: 'done', at: '2025-01-01' };
eq(Object.keys(fu.applyAction(big, { id: ma[0].id, action: 'done' }, TODAY).state).length, 1500, 'saved state is capped');
ok(ma[0].id in fu.applyAction(big, { id: ma[0].id, action: 'done' }, TODAY).state, '... keeping the newest mark');
// what the desktop server and the phone builds save (sanitizeState): only well-formed marks
eq(fu.sanitizeState({ [ma[0].id]: { s: 'done', at: TODAY, x: '<b>' }, [cb[0].id]: { s: 'snooze', at: TODAY }, ['a'.repeat(12)]: { s: 'bogus' },
  ['b'.repeat(12)]: { s: 'snooze', until: '2026-07-10', at: 'yesterday' } }),
  { [ma[0].id]: { s: 'done', at: TODAY }, ['b'.repeat(12)]: { s: 'snooze', until: '2026-07-10' } },
  'saved marks are tidied: no snooze without its end date, no unknown status, no stray fields or non-dates');
eq(fu.sanitizeState([1, 2]), {}, 'a saved list (not an object) is ignored');

eq(fu.annualResidual({ residual: 0, residualPayments: 0 }), 0, 'no residual, no value');
eq(fu.annualResidual({ residual: 50, residualPayments: 1, firstResidual: '2026-01-01', lastResidual: '2026-01-01' }), 600, 'one payment is treated as monthly');
eq(fu.annualResidual({ residual: 40, residualPayments: 5, firstResidual: '2026-01-07', lastResidual: '2026-02-04' }), 416, 'weekly payments annualize x52');
eq(fu.annualResidual({ residual: 30, residualPayments: 3, firstResidual: '2026-01-28', lastResidual: '2026-03-25' }), 130.36, 'every 28 days: $10 x 365/28');

// ---- the CSV the page downloads: formula-injection safe, quoted, filtered like the screen ----
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
const page = DATA => new Function('DATA', 'localStorage', 'fmtDate',
  [html.match(/const FU_KINDS=\{[\s\S]*?\n\};/)[0], 'let fuKind="all", fuShowAll=false, saved=null;', one('fuStatus'), fnSrc('loadFuState'), fnSrc('fuItems'),
    one('fuRows'), fnSrc('fuWhyText'), fnSrc('followupsCsvRows'), fnSrc('csvCell'), one('toCsv'), fnSrc('exportFollowupsCsv'),
    `function isoToday(){ return "${TODAY}"; }`, 'function saveTextFile(name,text,mime){ saved={name,text,mime}; }'].join('\n')
  + '; return { csvCell, download: (kind, all) => { fuKind = kind || "all"; fuShowAll = !!all; saved = null; exportFollowupsCsv(); return saved; } };')(
  DATA, { getItem: () => null, setItem() {}, removeItem() {} }, d => d);
const C = page({}).csvCell;
for (const bad of ['=HYPERLINK("http://x","y")', '+1+2', '-2+3', '@SUM(A1)', '\t=1', '\r=1', '  =cmd|calc', '＝1+1', '＠x'])
  ok(/^"?'/.test(C(bad)), 'formula-looking text is defused with a leading apostrophe: ' + JSON.stringify(bad));
eq(C('=1+1'), "'=1+1", 'a defused cell keeps the original text after the apostrophe');
eq(C('TEST, GONE'), '"TEST, GONE"', 'commas are quoted');
eq(C('say "hi"'), '"say ""hi"""', 'quotes are doubled');
eq(C('two\nlines'), '"two\nlines"', 'line breaks are quoted');
eq(C(' padded '), '" padded "', 'leading or trailing spaces are kept, quoted');
eq(C(-250), '-250', 'real numbers stay numbers (a negative amount is not escaped)');
eq(C(null) + C(undefined) + C(NaN), '', 'empty values are blank');
eq(C('Humana'), 'Humana', 'plain text is untouched');
ok(fnSrc('saveTextFile').includes(String.raw`new TextEncoder().encode((/^text\/(?:calendar|vcard)$/.test(mime)?'':'\ufeff')+text)`), 'a CSV is saved with a UTF-8 BOM so Excel reads accents');

const parseCsv = t => { // tiny RFC 4180 reader for the checks below
  const rows = []; let row = [], cell = '', q = false;
  t = t.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && t[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  return rows;
};
const dl = (fl, kind, all) => page({ followups: fl }).download(kind, all);
const allDl = dl(build(TODAY));
eq(allDl.mime, 'text/csv', 'the download is a CSV');
eq(allDl.name, `roost-followups-${TODAY}.csv`, '... named for the day');
ok(/\r\n$/.test(allDl.text) && !/[^\r]\n/.test(allDl.text.replace(/"[^"]*"/g, '')), 'rows end in CRLF');
const rowsAll = parseCsv(allDl.text);
eq(rowsAll[0].slice(0, 6), ['Type', 'Status', 'Client', 'Carrier', 'Product', 'Policy'], 'header row');
eq(rowsAll[0][rowsAll[0].length - 1], 'Carrier Check', 'the last column is Carrier Check (as in HiStak)');
eq(rowsAll.length - 1, F.items.filter(i => i.status === 'open').length, 'one row per open item');
ok(rowsAll.every(r => r.length === rowsAll[0].length), 'every row has every column');
const col = name => rowsAll[0].indexOf(name);
const maRow = rowsAll.find(r => r[col('Policy')] === 'MA-NEW');
eq([maRow[col('Type')], maRow[col('Client')], maRow[col('Amount')], maRow[col('Window closes')], maRow[col('Days left')]],
  ['90-day window', 'TEST, NEWMA', '350', '2026-08-18', '53'], 'the MA row carries client, amount, window close and days left');
eq(rowsAll.find(r => r[col('Policy')] === 'CB-1')[col('Amount')], '250', 'the chargeback row carries the amount clawed back');
eq(rowsAll.slice(1).map(r => r[col('Type')]).filter((k, i, a) => a.indexOf(k) === i),
  ['90-day window', 'Chargeback', 'Residual stopped', 'Cross-sell'], 'same order as the in-app list');
const xs = rowsAll.find(r => r[col('Type')] === 'Cross-sell');
ok(xs[col('Missing')] && !xs[col('Amount')], 'cross-sell rows name the missing line and have no amount');
const onlyCb = dl(build(TODAY), 'chargeback');
eq(parseCsv(onlyCb.text).slice(1).map(r => r[col('Policy')]), ['CB-1'], 'kind filter keeps only that kind');
eq(onlyCb.name, `roost-followups-chargeback-${TODAY}.csv`, '... and is in the file name');
eq(dl(build(TODAY), 'cross_sell').name, `roost-followups-cross-sell-${TODAY}.csv`, '... spelled with a dash');
const marked = build(TODAY, fu.applyAction({}, { id: ma[0].id, action: 'done' }, TODAY).state);
ok(!parseCsv(dl(marked).text).some(r => r[col('Policy')] === 'MA-NEW'), 'done items are left out by default');
const withAll = dl(marked, 'all', true);
const withDone = parseCsv(withAll.text).find(r => r[col('Policy')] === 'MA-NEW');
eq([withDone[col('Status')], withDone[col('Done on')]], ['Done', TODAY], '... and included, with the day, when asked');
eq(withAll.name, `roost-followups-all-${TODAY}.csv`, '... and the file name says so');
eq(dl({ items: [] }), null, 'nothing to call: no file');
const evil = dl({ items: [{ id: 'a'.repeat(12), kind: 'lapse', client: '=HYPERLINK("http://x","CLICK")',
  policy: '+123', carrier: '@SUM(1)', product: '-1+1', family: '', amount: 10, date: '2026-01-01' }] });
const evilRow = parseCsv(evil.text)[1];
ok([col('Client'), col('Policy'), col('Carrier'), col('Product')].every(i => evilRow[i].startsWith("'")),
  'statement text that looks like a formula is exported as text');
const chk = parseCsv(dl({ items: [{ id: 'b'.repeat(12), kind: 'lapse', client: 'TEST, CHK', policy: 'P1', carrier: 'Humana',
  product: '', family: '', amount: 10, date: '2026-01-01', check: { text: 'Carrier Check: Missed. It may be Humana\'s late payment, not the client leaving. Check with Humana first.' } },
  { id: 'c'.repeat(12), kind: 'lapse', client: 'TEST, NONE', policy: 'P2', carrier: 'Humana', product: '', family: '', amount: 10, date: '2026-01-01' }] }).text);
eq(chk.slice(1).map(r => r[r.length - 1]), ['Carrier Check: Missed. It may be Humana\'s late payment, not the client leaving. Check with Humana first.', ''],
  '... with the note when Carrier Check flags the policy');

console.log(`followups: ${n} checks passed`);
