'use strict';
// The /api/data cache in the real server (datacache.js; same checks as HiStak's data-cache-server test, Roost's
// backend): server.js runs against a throwaway Commissions folder holding the synthetic big book
// (test/fixtures/big-book.js, ~2,000 clients, seeded through the parse cache, so no real PDF is needed), with a
// test clock (test/fixtures/clock-shift.js) so the day can turn over. It checks
//  - a warm /api/data answers from the cache, much faster than the cold build, with the very same bytes;
//  - every write endpoint drops the cache (the next load is built fresh, and shows the change);
//  - a statement added or changed on disk, or config.json edited by hand, is a miss (the key, not a hook);
//  - a new day is a miss (statuses and follow-ups use today);
//  - the phone-sync copy (ROOST_TAILNET_ONLY) caches its file the same way, and misses when a statement changes.
// The X-Data-Cache header says hit or miss. Synthetic data only. Zero dependencies.
// Run: node test/data-cache-server.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const { spawn } = require('child_process');
const { bigBook } = require('./fixtures/big-book.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- Commissions folders: the big book (speed, the day, phone sync) and a small one (the many writes) ----
const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'))[1]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-datacache-'));
const BASE_CONFIG = { convention_level: 'Gold', tailnet_owner: 'owner@example.com' };
function makeHome(name, recs) {
  const root = path.join(tmp, name), home = path.join(root, 'roost');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(root, 'Clients'), { recursive: true });   // already there, so the scan doesn't write a workbook per client
  const cache = {}, files = [];
  recs.forEach((rec, i) => {
    const dir = path.join(root, 'Statements', String(rec.year));
    fs.mkdirSync(dir, { recursive: true });
    const pdf = path.join(dir, `book-${String(i).padStart(3, '0')}.pdf`);
    fs.writeFileSync(pdf, '%PDF-1.4 synthetic');
    cache[pdf] = { mtime: fs.statSync(pdf).mtimeMs, v: PARSE_VERSION, rec };
    files.push(pdf);
  });
  fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify(cache));
  const writeConfig = o => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(o, null, 2));
  writeConfig(BASE_CONFIG);
  return { home, files, writeConfig };
}
const BIG = makeHome('big', bigBook()), SMALL = makeHome('small', bigBook({ clients: 60, weeks: 40 }));

const CLOCK = path.join(__dirname, 'fixtures', 'clock-shift.js');
let childErr = '';
function start(home, port, tailnetOnly) {
  const c = spawn(process.execPath, ['--require', CLOCK, path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, ROOST_HOME: home, PORT: String(port), ROOST_HOST: '127.0.0.1', ROOST_TAILNET_ONLY: tailnetOnly ? '1' : '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  c.stderr.on('data', d => { childErr += d; }); c.stdout.on('data', () => {});
  return c;
}
const PORT = 6200 + Math.floor(Math.random() * 300), SPORT = PORT + 400, TPORT = PORT + 800;
const child = start(BIG.home, PORT, false), small = start(SMALL.home, SPORT, false);

function request(port, method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const t0 = process.hrtime.bigint();
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'Content-Type': 'application/json', ...headers } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: Number(process.hrtime.bigint() - t0) / 1e6 }));
    });
    r.on('error', reject);
    if (body !== undefined) r.write(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    r.end();
  });
}
const get = p => request(PORT, 'GET', p);
const sget = p => request(SPORT, 'GET', p);
const spost = (p, body) => request(SPORT, 'POST', p, body === undefined ? {} : body);
const state = r => r.headers['x-data-cache'];
async function waitUp(port, p) {
  for (let i = 0; i < 300; i++) { try { await request(port, 'GET', p); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('server did not start: ' + childErr);
}
// Move the server's clock (in the child, through test/fixtures/clock-shift.js) and wait until it's applied.
const shiftClock = (proc, ms) => new Promise(resolve => { proc.once('message', resolve); proc.send({ clockOffsetMs: ms }); });

(async () => {
  let tchild;
  try {
    const { files, writeConfig } = BIG;
    await waitUp(PORT, '/api/mobile-sync-dir');
    await waitUp(SPORT, '/api/mobile-sync-dir');

    // ---- cold, then warm ----
    const cold = await get('/api/data');
    eq([cold.status, state(cold)], [200, 'miss'], 'the first load builds the data (a miss)');
    const data = JSON.parse(cold.body);
    ok(data.statement_count === files.length && data.clients.count >= 1900, `the big book is served (${data.clients.count} clients)`);
    const warms = [];
    for (let i = 0; i < 3; i++) warms.push(await get('/api/data'));
    ok(warms.every(w => state(w) === 'hit'), 'loading again answers from the cache (hits)');
    ok(warms.every(w => w.body.equals(cold.body)), 'a hit is the very same bytes as the build');
    const warm = Math.min(...warms.map(w => w.ms));
    console.log(`data-cache: /api/data on the big book: cold ${Math.round(cold.ms)} ms, warm ${Math.round(warm)} ms (x${(cold.ms / warm).toFixed(0)} faster)`);
    ok(warm * 4 < cold.ms, `a warm /api/data is much faster than a cold one (${Math.round(warm)} ms vs ${Math.round(cold.ms)} ms)`);

    // ---- another book (holder view) is its own entry ----
    eq(state(await get('/api/data?holder=__personal__')), 'miss', 'another holder view: a miss');
    eq(state(await get('/api/data?holder=__personal__')), 'hit', '...then a hit');
    eq(state(await get('/api/data')), 'hit', 'the combined view is still cached alongside it');

    // (on the small book, so the many rebuilds are quick)
    eq(state(await sget('/api/data')), 'miss', 'small book: the first load is a miss');
    // ---- every write endpoint drops the cache ----
    const WRITES = [
      ['/api/goals', { year: 2026, net: 123456 }],
      ['/api/expenses', { year: 2026, items: [] }],
      ['/api/profile', { name: 'Demo Agent' }],
      ['/api/carrier-map', { map: {} }],
      ['/api/dismiss-gap', { after: '2026-01-02', before: '2026-01-16' }],
      ['/api/downline-overrides', { include: [], exclude: [] }],
      ['/api/downline-hierarchy', { parents: {} }],
      ['/api/referrals', { action: 'noop' }],
      ['/api/disputes', { action: 'noop' }],
      ['/api/ready', { action: 'noop' }],
      ['/api/t65', { action: 'add', name: 'Demo Prospect', born: `${new Date().getUTCFullYear() - 64}-03` }],
      ['/api/reviews', { action: 'log', client: 'Demo Client', outcome: 'kept' }],
      ['/api/plan', { action: 'save', scenario: { name: 'Demo plan', n: { ma: 3, ms: 2 }, aep: 3 } }],
      ['/api/prospects', { action: 'add', name: 'Demo Lead', src: 'event' }],
      ['/api/lapses', { action: 'log', client: 'Demo Client', policy: 'D1', outcome: 'gone', reason: 'cost' }],
      ['/api/touch', { action: 'template', kind: 'birthday', text: 'Happy birthday, {first}!' }],
      ['/api/todos', { action: 'add', text: 'Order cards' }],
      ['/api/costs', { action: 'drive', miles: 12, where: 'Demo office', date: '2026-11-02' }],
      ['/api/soa', { action: 'add', nm: 'Demo Signer', d: '2026-11-02', p: ['ma'], h: 'esign' }],
      ['/api/newclients', { action: 'phone', id: 'aaaaaaaaaaaa', p: '303-555-0143' }],
      ['/api/lists', { action: 'labels', c: 'aaaaaaaaaaaa', g: ['VIP'] }],
      ['/api/apps', { action: 'add', nm: 'Demo Applicant', car: 'Humana', f: 'ma', w: '2026-11-02' }],
      ['/api/ai-key', { key: '' }],
      ['/api/dev-unlock', { action: 'lock' }],
      ['/api/contact', {}],
      ['/api/mobile-sync-dir', { dir: '' }],
      ['/api/upload?name=not-a-statement.pdf', 'not a pdf'],
    ];
    for (const [p, body] of WRITES) {
      ok(state(await sget('/api/data')) === 'hit', `before ${p}: a hit`);
      const w = await spost(p, body);
      ok(w.status < 500, `${p} answered (${w.status})`);
      eq(state(await sget('/api/data')), 'miss', `after ${p}: the next load is built fresh (a miss)`);
    }
    const after = JSON.parse((await sget('/api/data')).body);
    eq(after.goals.config['2026'].net, 123456, 'and it shows what was saved (the goal)');
    eq(after.t65.people.map(p => p.name), ['Demo Prospect'], '... and the person added on Turning 65');
    ok(after.reviews && after.reviews.season && after.reviews.season.plan_year >= 2026, '... and the annual reviews built with it');
    eq(after.plan.scenarios.map(s => [s.id, s.name, s.n]), [['s1', 'Demo plan', { ma: 3, ms: 2 }]], '... and the income plan saved');
    eq(after.prospects.people.map(p => [p.name, p.src, p.stage]), [['Demo Lead', 'event', 'new']], '... and the prospect added');
    ok(after.lapses && after.lapses.cohorts && after.lapses.totals, '... and the lapses built with it');
    ok(after.touch && after.touch.templates.birthday === 'Happy birthday, {first}!', '... and the birthday message saved for Keep in touch');
    ok(after.apps && after.apps.items.map(i => [i.name, i.carrier, i.line]).join() === 'Demo Applicant,Humana,Medicare Advantage', '... and the application logged');
    // Organize: only applying it moves files, so only that drops the cache.
    eq(state(await sget('/api/organize')), undefined, 'Organize preview answered');
    eq(state(await sget('/api/data')), 'hit', 'an Organize preview changes nothing: still a hit');

    // ---- changes on disk are misses by key ----
    const t = new Date(Date.now() + 60e3);
    fs.utimesSync(SMALL.files[5], t, t);
    eq(state(await sget('/api/data')), 'miss', 'a statement file changed on disk: a miss');
    eq(state(await sget('/api/data')), 'hit', '...then a hit');
    fs.writeFileSync(path.join(path.dirname(SMALL.files[0]), 'new-import.pdf'), '%PDF-1.4 synthetic, not readable');
    eq(state(await sget('/api/data')), 'miss', 'a new statement imported into a year folder: a miss');
    SMALL.writeConfig({ convention_level: 'Gold', tailnet_owner: 'owner@example.com', goals: { 2026: { net: 999 } } });
    const edited = await sget('/api/data');
    eq(state(edited), 'miss', 'config.json edited by hand: a miss');
    eq(JSON.parse(edited.body).goals.config['2026'].net, 999, '...showing the edit');
    fs.unlinkSync(path.join(path.dirname(SMALL.files[0]), 'new-import.pdf'));
    eq(state(await sget('/api/data')), 'miss', 'a statement removed: a miss');

    // ---- a new day ----
    eq(state(await get('/api/data')), 'hit', 'same day: a hit');
    await shiftClock(child, 86400e3);
    const nextDay = await get('/api/data');
    eq(state(nextDay), 'miss', 'the next day: a miss (statuses use today)');
    eq(state(await get('/api/data')), 'hit', '...then a hit for the rest of that day');
    await shiftClock(child, 0);

    // ---- the phone-sync copy ----
    tchild = start(BIG.home, TPORT, true);
    await waitUp(TPORT, '/api/tailnet-ping');
    const owner = { 'Tailscale-User-Login': 'owner@example.com' };
    const s1 = await request(TPORT, 'GET', '/api/tailnet-sync', undefined, owner);
    eq([s1.status, state(s1)], [200, 'miss'], 'phone sync: the first request builds the file (a miss)');
    const s2 = await request(TPORT, 'GET', '/api/tailnet-sync', undefined, owner);
    ok(state(s2) === 'hit' && s2.body.equals(s1.body) && s2.headers.etag === s1.headers.etag, 'phone sync again: a hit, the same file and ETag');
    console.log(`data-cache: phone sync: cold ${Math.round(s1.ms)} ms, warm ${Math.round(s2.ms)} ms`);
    ok(s2.ms < s1.ms, 'a warm phone sync is faster');
    eq((await request(TPORT, 'GET', '/api/tailnet-sync', undefined, { ...owner, 'If-None-Match': s1.headers.etag })).status, 304, 'unchanged: 304 by ETag');
    const t2 = new Date(Date.now() + 120e3);
    fs.utimesSync(files[7], t2, t2);
    const s3 = await request(TPORT, 'GET', '/api/tailnet-sync', undefined, owner);
    eq(state(s3), 'miss', 'phone sync after a statement changed on disk: a miss');
    writeConfig({ convention_level: 'Gold', tailnet_owner: 'owner@example.com', goals: { 2026: { net: 1000 } } });
    const s4 = await request(TPORT, 'GET', '/api/tailnet-sync', undefined, owner);
    ok(state(s4) === 'miss' && s4.headers.etag !== s3.headers.etag, 'phone sync after a setting changed: a miss, and a new ETag');

    // ---- nothing new on disk from the cache ----
    const listing = fs.readdirSync(BIG.home).sort();
    ok(!listing.some(f => /cache/i.test(f) && f !== '.parse_cache.json'), `no cache file written (${listing.join(', ')})`);

    console.log(`data-cache-server: ${n} checks passed`);
  } catch (e) {
    console.error(e); if (childErr) console.error(childErr.slice(-2000)); process.exitCode = 1;
  } finally {
    child.kill(); small.kill(); if (tchild) tchild.kill();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
})();
