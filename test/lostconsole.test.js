'use strict';
// The program that started the app or its server can be gone (a terminal closed, an installer done). From then on every
// line written to it fails, and an unheard failure stops a Node program (in Electron: an error window, or a loop that
// takes a whole processor core when a handler prints it). server.js, and Roost's Windows app, let it fail.
// The same file in Roost and HiStak. Run: node test/lostconsole.test.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lostconsole-'));
// writes to both consoles after their reader has gone; true when it was still alive half a second later
const lives = first => new Promise(done => {
  const mark = path.join(dir, `alive-${n}-${Math.random().toString(36).slice(2)}`);
  const c = spawn(process.execPath, ['-e', `${first}\nprocess.stdin.once('data', () => { process.stdin.destroy(); const t = setInterval(() => { console.log('a line'); console.error('a line'); }, 20); setTimeout(() => { clearInterval(t); require('fs').writeFileSync(${JSON.stringify(mark)}, 'yes'); }, 500); });`], { stdio: ['pipe', 'pipe', 'pipe'] });
  c.stdout.destroy(); c.stderr.destroy(); setTimeout(() => c.stdin.end('go'), 150); c.on('exit', () => done(fs.existsSync(mark)));
});
(async () => {
  ok(!await lives(''), 'without the listener a lost console stops the program (so this test sees the fault)');
  for (const f of ['server.js', 'desktop/main.js'].filter(f => fs.existsSync(path.join(root, f)))) {
    const src = fs.readFileSync(path.join(root, f), 'utf8'), m = /^for \(const s of \[process\.stdout, process\.stderr\]\).*$/m.exec(src);
    ok(m, `${f}: both consoles may fail`); ok(m.index < src.search(/^const .*require\(/m), `${f}: before anything else runs`);
    ok(await lives(m[0]), `${f}: goes on when nobody reads what it prints`);
  }
  fs.rmSync(dir, { recursive: true, force: true }); console.log(`lostconsole: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
