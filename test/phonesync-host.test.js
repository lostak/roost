'use strict';
// phonesync/host.js, the desktop copy the phone gets its numbers from, against a real git repository on disk: it moves
// to a newer version only after that version answered a sync with every statement, stays put when it doesn't, and
// survives being offline (Dec 25 2026: the copy had served code from Dec 11 because its two pulls ran before the PC was
// online). Made-up statements. Run: node test/phonesync-host.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const host = require('../phonesync/host.js');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };

const REPO = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-host-'));
const origin = path.join(tmp, 'origin'), root = path.join(tmp, 'roost-sync'), code = path.join(root, 'code'), home = path.join(root, 'data');
const trialDir = path.join(root, 'trial');
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const release = (file, text, m) => { fs.writeFileSync(path.join(origin, file), text); git(origin, 'add', '-A'); git(origin, 'commit', '-qm', m); return git(origin, 'rev-parse', 'HEAD'); };
const PORT = require('./fixtures/port.js').freePort();
const POINTER = path.join(tmp, 'pointer', 'home.json');

(async () => {
  let live;
  try {
    // Roost itself as version 1, and two statements it already knows (through its cache, so no real PDF is needed)
    fs.mkdirSync(path.join(origin, 'phonesync'), { recursive: true });
    for (const f of fs.readdirSync(REPO)) if (/\.js$/.test(f)) fs.copyFileSync(path.join(REPO, f), path.join(origin, f));
    fs.copyFileSync(path.join(REPO, 'phonesync', 'host.js'), path.join(origin, 'phonesync', 'host.js'));
    execFileSync('git', ['init', '-q', '-b', 'main', origin]);
    const v1 = release('note.txt', '1', 'v1');
    const server = fs.readFileSync(path.join(origin, 'server.js'), 'utf8');
    const year = path.join(tmp, 'Statements', '2026');
    fs.mkdirSync(year, { recursive: true }); fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ tailnet_owner: 'owner@example.com', statements_dir: path.join(tmp, 'Statements') }));
    const v = +(/const PARSE_VERSION = (\d+)/.exec(server)[1]), cache = {};
    for (const d of ['2026-03-06', '2026-03-13']) {
      const f = path.join(year, d + '.pdf'); fs.writeFileSync(f, '%PDF-1.4 synthetic');
      cache[f] = { mtime: fs.statSync(f).mtimeMs, v, rec: { file: d + '.pdf', date: d, year: 2026, pay_period_net: 100, items: [] } };
    }
    fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify(cache));
    execFileSync('git', ['clone', '-q', origin, code], { stdio: 'ignore' });

    const run = () => new Promise((resolve) => {
      live = spawn(process.execPath, [path.join(code, 'phonesync', 'host.js')], { env: { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_POINTER: POINTER }, stdio: 'ignore' });
      (async () => { for (let i = 0; i < 100; i++) { const n = await host.statements(PORT, 'owner@example.com', 5000); if (n !== null) return resolve(n); await new Promise(r => setTimeout(r, 100)); } resolve(null); })();
    });
    const stop = () => new Promise((r) => { live.on('exit', r); live.kill(); });
    const look = (refused) => host.check({ code, home, trialDir, port: PORT, refused, wait: 15000 });

    eq(await run(), 2, 'the copy the phone talks to is up, with both statements');
    eq(await host.statements(PORT, 'other@example.com', 5000), null, 'someone else is still refused');
    eq(await look(), { state: 'current', commit: v1 }, 'nothing new');

    // a good version: tried first, then taken; the one that is running keeps answering all along
    const v2 = release('note.txt', '2', 'v2');
    eq(await look(), { state: 'updated', commit: v2, from: v1, statements: 2 }, 'a newer version that works is taken');
    eq([git(code, 'rev-parse', 'HEAD'), git(code, 'status', '--porcelain'), git(code, 'branch', '--show-current')], [v2, '', 'main'], 'the clone is on it, clean, still on main');
    eq(await host.statements(PORT, 'owner@example.com', 5000), 2, 'and the phone was answered meanwhile');
    ok(!fs.existsSync(trialDir), 'the trial folder is gone');

    // versions that must never reach the phone
    const refuse = async (text, note, m) => {
      const bad = release('server.js', text, m), r = await look();
      eq(r, { state: 'refused', commit: v2, refused: bad, note }, m);
      eq(git(code, 'rev-parse', 'HEAD'), v2, m + ': the clone stays where it was');
      return bad;
    };
    await refuse("require('./not-there.js');\n" + server, 'the new version did not answer', 'a version that crashes');
    const fewer = await refuse(server.replace('return { recs, config, unread };', 'return { recs: recs.slice(1), config, unread };'),
      'the new version found 1 statements, this one has 2', 'a version that loses a statement');
    const t = Date.now(), again = await look(fewer);
    eq([again.state, again.refused], ['refused', fewer], 'the same bad version is not tried again');
    ok(Date.now() - t < 3000, 'and costs nothing');
    const v5 = release('server.js', server, 'v5');
    eq((await look(fewer)).commit, v5, 'the next good one is taken');

    // no internet: said, tried again soon, nothing changed
    fs.renameSync(origin, origin + '-away');
    const off = await look();
    eq([off.state, off.commit], ['offline', v5], 'offline: the version it has stays');
    eq([host.nextLook('offline'), host.nextLook('current')], [120000, 1800000], 'it looks again in 2 minutes, otherwise every half hour');
    fs.renameSync(origin + '-away', origin);

    const at = (h) => host.stillRefused({ refused: 'abc', refused_at: new Date(Date.UTC(2026, 11, 25, 12) - h * 3600e3).toISOString() }, Date.UTC(2026, 11, 25, 12));
    eq([at(1), at(5.9), at(6.1), host.stillRefused(null, 0), host.stillRefused({ state: 'current' }, 0)], ['abc', 'abc', null, null, null], 'a refused version gets another chance after 6 hours');

    // someone changed the clone by hand: not overwritten
    const v6 = release('note.txt', '6', 'v6');
    fs.writeFileSync(path.join(code, 'note.txt'), 'by hand');
    eq((await look()).state, 'stuck', 'a changed clone is not overwritten');
    eq(fs.readFileSync(path.join(code, 'note.txt'), 'utf8'), 'by hand');
    git(code, 'checkout', '-q', '--', 'note.txt');

    // the real thing, start to finish: it finds v6 by itself, ends with 75, and comes back on it
    await stop(); await run();
    const ended = await new Promise((r) => live.on('exit', r));
    eq([ended, git(code, 'rev-parse', 'HEAD')], [host.RESTART, v6], 'on its own: updated, and asks to be started again');
    const st = JSON.parse(fs.readFileSync(path.join(root, 'status.json'), 'utf8'));
    eq([st.state, st.commit, st.statements], ['updated', v6, 2], 'status.json says so');
    eq(await run(), 2, 'started again: the phone gets both statements');

    // Roost's window on this computer finds the folder it syncs with
    eq(JSON.parse(fs.readFileSync(POINTER, 'utf8')), { home }, 'a pointer to the data folder, for the window');
    ok(/JSON\.parse\(fs\.readFileSync\(process\.env\.ROOST_POINTER \|\| path\.join\(h, "\.roost", "home\.json"\)/.test(fs.readFileSync(path.join(REPO, 'desktop', 'main.js'), 'utf8')), 'desktop/main.js looks there');

    // started twice: the second waits and looks for no updates, and takes over when the first stops
    { const said = []; let mine = false; const turn = host.myTurn(PORT, { every: 40, log: t => said.push(t) }).then(() => { mine = true; });
      await new Promise(r => setTimeout(r, 200)); eq([mine, said.length], [false, 1], 'the second copy waits, and says so once');
      await stop(); await turn; ok(mine, 'and takes over when the first one is gone'); }

    // run.ps1 starts this file, and starts it again at once after an update
    const ps = fs.readFileSync(path.join(REPO, 'phonesync', 'run.ps1'), 'utf8');
    ok(ps.includes("'code\\phonesync\\host.js'") && ps.includes('$ended -eq ' + host.RESTART), 'run.ps1 matches host.js');
    console.log(`phonesync-host: ${pass} checks passed`);
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally {
    if (live && live.exitCode === null) { live.kill(); await new Promise(r => setTimeout(r, 300)); }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
})();
