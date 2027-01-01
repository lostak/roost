'use strict';
// Export ZIP (same layout as HiStak's /api/export/zip): server.js run against a throwaway Commissions folder
// with synthetic statements (seeded through the parse cache, so no real PDF is needed). Downloads
// /api/export/zip, reads the archive back with zlib (CRC checked) and checks the workbook, a workbook per
// client (two clients whose names clean up to the same folder get "(2)"), and the README.
// Zero dependencies. Run: node test/export-zip.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { crc32 } = require('../ziplite.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// Read a ZIP's central directory and inflate each entry.
function unzip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    assert.strictEqual(buf.readUInt32LE(p), 0x02014b50, 'central directory record');
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26), lxlen = buf.readUInt16LE(off + 28);
    const raw = buf.slice(off + 30 + lnlen + lxlen, off + 30 + lnlen + lxlen + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.strictEqual(crc32(data), crc, 'CRC matches for ' + name);
    out[name] = data;
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[1]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-zip-'));
const home = path.join(root, 'roost');
const year = path.join(root, 'Statements', '2026');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(year, { recursive: true });
const item = (policy, client, section, payable) => ({ section, policy, client, product: 'MED SUPP PLAN G', carrier: 'Demo Life', premium: 100, comm_pct: 20, payable, agents: [{ name: 'DEMO AGENT', level: 100 }] });
const stmts = [
  ['2026-03-06', [item('P-1', 'SAMPLE, ANN', 'advances', 300), item('P-2', 'TEST: BOB', 'advances', 200)]],
  ['2026-03-13', [item('P-1', 'SAMPLE, ANN', 'commission', 25), item('P-3', 'TEST BOB', 'advances', 150), item('P-2', 'TEST: BOB', 'chargebacks', -50)]],
];
const cache = {};
for (const [date, items] of stmts) {
  const pdf = path.join(year, `Statement ${date}.pdf`);
  fs.writeFileSync(pdf, '%PDF-1.4 synthetic');
  const sum = s => items.filter(i => i.section === s).reduce((a, i) => a + i.payable, 0);
  cache[pdf] = { mtime: fs.statSync(pdf).mtimeMs, v: PARSE_VERSION, rec: { file: path.basename(pdf), date, year: 2026, pending: false, paid: true,
    advances_total: sum('advances'), residual_total: sum('commission'), chargebacks_total: sum('chargebacks'),
    pay_period_net: sum('advances') + sum('commission') + sum('chargebacks'), items } };
}
fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify(cache));
// two costs with a photo of their receipt; the second one's photo is still on the phone
const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 65)]), pid = require('../receipts.js').idOf(photo);
let log = {}; for (const [date, text, amount, f] of [['2026-03-04', 'Lunch', 24.5, pid], ['2026-03-05', 'Parking', 6, '0123456789abcdef']]) log = require('../costs.js').applyAction(log, { action: 'cost', kind: 'meals', date, text, amount, photo: f }, '2026-03-14').state;
fs.mkdirSync(path.join(home, 'receipts')); fs.writeFileSync(path.join(home, 'receipts', pid + '.jpg'), photo);
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ profile: { costs: log } }));

const PORT = require('./fixtures/port.js').freePort();
const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_HOST: '127.0.0.1', ROOST_TAILNET_ONLY: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
function get(p) {
  return new Promise((resolve, reject) => {
    const r = http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
  });
}
async function waitUp() {
  for (let i = 0; i < 300; i++) { try { await get('/api/data'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}

// Wiring: the top bar's Export is the ZIP (Excel stays in Ctrl K), and Roost Mobile / Android build the same ZIP.
{
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const html = read('index.html'), mb = read('mobile/build.js'), rt = read('mobile/mobile-runtime.js');
  ok(html.includes('<a class="btn tonal" href="/api/export/zip" title="Export: a ZIP with the full Excel workbook and a workbook per client" aria-label="Export">'), 'the top bar exports the ZIP');
  ok(/label:'Export ZIP: workbook \+ one per client',ic:'[^']+',run:\(\)=>location\.href='\/api\/export\/zip'\}/.test(html) && /run:\(\)=>location\.href='\/api\/export'\}/.test(html), 'Ctrl K offers the ZIP and the plain workbook');
  ok(/RM\.exportZip = async function/.test(rt) && /core\.buildExportZip\(sortedRecs\(\)/.test(rt) && /filename: 'roost-export-' \+ stamp \+ '\.zip'/.test(rt), 'Roost Mobile saves the same ZIP');
  ok(/\['parsePdfBuffer', 'buildWorkbook', 'buildExportZip'\]\.map\(grab\)/.test(mb) && /server\.match\(\/\^const \.\+ = require/.test(mb) && /'ziplite\.js'/.test(mb) && /buildExportZip: S\.buildExportZip/.test(mb), 'the phone build bundles buildExportZip and ziplite, and reads what it needs from server.js');
  ok(/onclick="RM\.exportZip\(\)"/.test(mb) && /run:\(\)=>RM\.exportZip\(\)\}/.test(mb), 'the phone top bar, menu and Ctrl K export the ZIP');
  ok(/"ziplite\.js"/.test(read('desktop/scripts/sync-core.js')), 'the Windows app ships ziplite.js');
}

(async () => {
  try {
    await waitUp();
    const r = await get('/api/export/zip');
    eq(r.status, 200, 'the export answers');
    eq(r.headers['content-type'], 'application/zip', 'as a ZIP');
    ok(/attachment; filename="roost-export-\d{4}-\d{2}-\d{2}\.zip"/.test(r.headers['content-disposition']), 'named roost-export-<date>.zip');
    const z = unzip(r.body);
    const names = Object.keys(z);
    const book = names.find(x => /^commissions-\d{4}-\d{2}-\d{2}\.xlsx$/.test(x));
    ok(book, 'the full workbook is in it');
    ok(z[book].slice(0, 2).toString() === 'PK' && Object.keys(unzip(z[book])).includes('xl/workbook.xml'), 'the workbook is a real .xlsx');
    ok(names.includes('Clients/SAMPLE, ANN/SAMPLE, ANN.xlsx'), 'a workbook per client in its own folder');
    ok(names.includes('Clients/TEST BOB/TEST BOB.xlsx') && names.includes('Clients/TEST BOB (2)/TEST BOB.xlsx'), 'two clients whose names clean up the same get their own folders');
    ok(!names.some(x => /[:]/.test(x.replace(/^Clients\//, ''))), 'folder names are safe on Windows');
    const sheet = unzip(z['Clients/SAMPLE, ANN/SAMPLE, ANN.xlsx'])['xl/worksheets/sheet1.xml'].toString('utf8');
    ok(sheet.includes('P-1') && !sheet.includes('P-2'), "a client's workbook has their policies only");
    const readme = z['README.txt'] && z['README.txt'].toString('utf8');
    ok(readme && /3 client folder\(s\), 3 policies, from 2 statement\(s\)/.test(readme), 'the README counts what is inside');
    eq(names.filter(x => /\.pdf$/i.test(x)), ['Statements/2026/Statement 2026-03-06.pdf', 'Statements/2026/Statement 2026-03-13.pdf'], 'the statement PDFs, by year'); eq(z['Statements/2026/Statement 2026-03-06.pdf'].toString(), '%PDF-1.4 synthetic', 'as they are');
    ok(/Statements\/<year>/.test(readme) && /Review page, "Keep a copy, or bring one back"/.test(readme), 'and the README says what is in it and how to bring it back');
    { const b = JSON.parse(z['Backup/settings.json']); eq([b.app, Object.keys(b.settings.costs.items).length], ['Roost', 2], 'what was typed in is there too'); }
    const pics = names.filter(x => x.startsWith('Receipts/')); eq(pics.map(x => /^Receipts\/2026\/2026-03-04 Lunch \$24\.50\.jpg$/.test(x)), [true], 'the receipt that is here, named by day, cost and amount: ' + pics); ok(z[pics[0]].equals(photo), 'the very same photo');
    ok(/Receipts\/<year>/.test(readme), 'and the README says so');
    const xl = await get('/api/export');
    eq(xl.headers['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'the plain Excel export still works');
    console.log(`export-zip: ${n} checks passed`);
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally {
    child.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
