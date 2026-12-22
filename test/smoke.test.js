'use strict';
// End-to-end smoke test of Roost's critical path: the real server (server.js) starts on a free port against a
// throwaway Commissions folder holding four synthetic statement PDFs (test/fixtures/statements.js, rendered to real
// PDF bytes, the same fixtures as HiStak's parser goldens), reads and parses them itself (pdftext.js -> parser.js),
// and serves the page and /api/data. The totals are checked against figures worked out by hand from the fixtures:
//   Statement 6-24-2026 (Demo Agent)       advances 14,389   residual 44   chargeback lines -200   net 14,233
//   Statement 7-1-2026  (Demo Agency Llc)  advances    200   residual  0   chargeback lines -600   net   -400
//   Statement 7-8-2026  (Demo Agent)       advances  3,260   residual 25   chargeback lines -305   net  2,980
//   Pending 6-17-2026   (below the payout minimum: 45 pending, not paid, not counted)
// So 2026: advances 17,849, residual 69, chargeback lines -1,105, net 16,813 over three paid statements. The true
// chargebacks (a policy's advance taken back) are -250 -600 -280 = -1,130 (the -200 and -305 lines also hold a
// -25 office fee each, and the June one a +75 bonus adjustment), 6.33% of the advances.
// Offline, deterministic (fixed TZ; nothing here depends on today), synthetic data only, zero dependencies.
// Run: node test/smoke.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const net = require('net');
const { spawn } = require('child_process');
const { FIXTURES, fixturePdf } = require('./fixtures/statements.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-smoke-'));
const home = path.join(tmp, 'roost'), stmts = path.join(tmp, 'Statements', '2026');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(stmts, { recursive: true });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ convention_level: 'Gold' }, null, 2));
for (const fx of FIXTURES) fs.writeFileSync(path.join(stmts, fx.name + '.pdf'), fixturePdf(fx));

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer(); s.unref(); s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'Content-Type': 'application/json' } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    if (body !== undefined) r.write(JSON.stringify(body));
    r.end();
  });
}

let child, childErr = '';
const finish = code => { try { if (child) child.kill(); } catch {} try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} process.exit(code); };
const timer = setTimeout(() => { console.error('smoke: timed out\n' + childErr); finish(1); }, 50e3);

(async () => {
  try {
    const port = await freePort();
    child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      env: { ...process.env, ROOST_HOME: home, PORT: String(port), ROOST_HOST: '127.0.0.1', ROOST_TAILNET_ONLY: '', TZ: 'UTC' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stderr.on('data', d => { childErr += d; }); child.stdout.on('data', () => {});
    child.on('exit', c => { if (c != null && c !== 0) childErr += `\n(server exited ${c})`; });
    let up = false;
    for (let i = 0; i < 200 && !up; i++) { try { await request(port, 'GET', '/'); up = true; } catch { await new Promise(r => setTimeout(r, 100)); } }
    ok(up, 'the server starts and answers: ' + childErr);

    // ---- the page ----
    const page = await request(port, 'GET', '/');
    eq(page.status, 200, 'GET / answers 200');
    ok(/text\/html/.test(page.headers['content-type'] || '') && /Roost/.test(page.body.toString('utf8')), 'GET / is the Roost page');

    // ---- /api/data: the statements read off disk, the totals worked out by hand ----
    const r = await request(port, 'GET', '/api/data');
    eq(r.status, 200, '/api/data answers 200');
    const d = JSON.parse(r.body);
    eq(d.statement_count, 3, 'three paid statements (the pending one is not counted)');
    eq(d.all_years, [2026], 'one year');
    eq(d.holders_available, ['Demo Agency Llc', 'Demo Agent'], 'both holders found (personal + LLC)');
    const y = d.years[0];
    eq([y.year, y.statements, y.advances, y.residual, y.chargebacks, y.bonus, y.net, y.gross],
      [2026, 3, 17849, 69, -1105, 0, 16813, 17918], '2026 totals: advances, residual, chargeback lines, net, gross');
    eq(y.avg_per_statement, 5604.33, 'average net per statement: 16,813 / 3');
    eq(d.monthly.map(m => [m.key, m.statements, m.advances, m.residual, m.chargebacks, m.net]),
      [['2026-06', 1, 14389, 44, -200, 14233], ['2026-07', 2, 3460, 25, -905, 2580]], 'by month: June, then July (LLC + personal)');
    eq(d.series.map(s => [s.date, s.net]), [['2026-06-24', 14233], ['2026-07-01', -400], ['2026-07-08', 2980]], 'each statement\'s net, in date order');
    eq([d.chargebacks.total, d.chargebacks.count, d.chargebacks.rate_vs_advances, d.chargebacks.total_advances],
      [-1130, 3, 6.33, 17849], 'true chargebacks: -250 -600 -280 = -1,130, 6.33% of advances');
    eq([d.pending.count, d.pending.latest_date, d.pending.latest_total], [1, '2026-06-17', 45], 'the pending statement: $45 below the minimum');
    const ty = d.tax_years.years.find(t => t.year === 2026);
    eq(ty.totals.net, 16813, 'Year-End: the year\'s net');
    eq(ty.quarters.map(q => q.net), [0, 14233, 2580, 0], 'Year-End: net by quarter (Q2 June, Q3 July)');
    const athene = d.new_by_carrier.find(c => c.carrier === 'Athene');
    eq(athene && athene.total, 6300, 'new business by carrier: Athene 3,500 (June) + 2,800 (July)');
    ok(d.clients.count >= 30, `clients listed (${d.clients.count})`);

    // ---- cached, and the holder lens ----
    const again = await request(port, 'GET', '/api/data');
    eq(again.headers['x-data-cache'], 'hit', 'a second load answers from the cache');
    ok(again.body.equals(r.body), 'with the very same bytes');
    const llc = JSON.parse((await request(port, 'GET', '/api/data?holder=Demo%20Agency%20Llc')).body);
    eq([llc.statement_count, llc.years[0].net, llc.years[0].advances], [1, -400, 200], 'the LLC alone: one statement, net -400');

    // ---- a write goes through and shows on the next load ----
    const w = await request(port, 'POST', '/api/goals', { year: 2026, net: 50000 });
    ok(w.status === 200, '/api/goals saves (' + w.status + ' ' + w.body + ')');
    const after = await request(port, 'GET', '/api/data');
    eq(after.headers['x-data-cache'], 'miss', 'a write drops the cache');
    const ad = JSON.parse(after.body);
    eq(ad.goals.config['2026'], { net: 50000 }, 'the saved goal is in the data');
    eq(ad.years[0].net, 16813, 'the totals are unchanged by a goal');

    console.log(`smoke: ${n} checks passed`);
    clearTimeout(timer); finish(0);
  } catch (e) {
    console.error(e && e.stack || e); if (childErr) console.error('server stderr:\n' + childErr);
    clearTimeout(timer); finish(1);
  }
})();
