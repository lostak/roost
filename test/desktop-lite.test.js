'use strict';
// Roost for Windows lite start (desktop/lite.js): on a slow PC (the 2-core, 4-thread laptop) a Roost that Windows starts
// hidden at sign-in waits in the tray, with no server, scan or hidden page, until it's opened; the desktop is unchanged.
// Run: node test/desktop-lite.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../desktop/lite.js');
const PAGE = require('../lite.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (v, m) => { assert.ok(v, m); n++; };

const w = (startedHidden, threads, env) => L.waitInTray({ startedHidden, threads, env: env || {} });
eq(w(true, 4), true, 'laptop, started at sign-in: waits in the tray');
eq(w(true, 2), true, '2 threads, started at sign-in: waits');
eq(w(false, 4), false, 'laptop, opened by hand: starts at once');
eq(w(true, 16), false, 'desktop, started at sign-in: starts as before (scans, ready in the tray)');
eq(w(true, 0), false, 'unknown thread count: starts as before');
eq(w(true, 16, { ROOST_LITE_START: '1' }), true, 'forced on');
eq(w(false, 16, { ROOST_LITE_START: '1' }), false, 'forced on still only applies to a hidden start');
eq(w(true, 4, { ROOST_LITE_START: '0' }), false, 'forced off');
eq(L.SLOW_THREADS, PAGE.SLOW_THREADS, 'the same "slow computer" line as the page\'s lite mode');

// wiring in main.js
const main = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
const ready = main.slice(main.indexOf('app.whenReady()'), main.indexOf('app.on("before-quit"'));
ok(/lite\.waitInTray\(\{ startedHidden, threads: os\.cpus\(\)\.length, env: process\.env \}\)/.test(ready), 'startup asks lite.waitInTray');
ok(ready.indexOf('buildTray()') < ready.indexOf('waitInTray') && ready.indexOf('setupUpdates()') < ready.indexOf('waitInTray'),
  'the tray and self-updates start before the lite check (a waiting Roost still updates itself)');
ok(!/createWindow\(\)|loadRoost\(\)/.test(ready.slice(0, ready.indexOf('waitInTray'))), 'no window or server before the lite check');
ok(/\n    begin\(\);/.test(ready), 'otherwise it starts as before');
ok(/function show\(\) \{\n  if \(!started\) \{ startedHidden = false; begin\(\); \}/.test(main), 'opening a waiting Roost starts it, shown');
ok(/app\.on\("second-instance", show\)/.test(main) && /tray\.on\("click", show\)/.test(main), 'a second launch or a tray click opens it');
ok(/window-all-closed", \(\) => \{ if \(started\) app\.quit\(\); \}/.test(main), 'a waiting Roost (no window yet) does not quit');
ok(require('../desktop/scripts/pkgcheck').isPacked('lite.js', JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'desktop', 'package.json'), 'utf8')).build.files), 'the installer ships desktop/lite.js');
// no separate graphics process on a slow computer (memory: measured 99 -> 42 MB private in the tray on the laptop)
const slow = (threads, env) => L.slowPC({ threads, env: env || {} });
eq([slow(4), slow(2), slow(8), slow(16), slow(0)], [true, true, false, false, false], 'slow computers: 4 threads or fewer');
eq([slow(16, { ROOST_LITE_START: '1' }), slow(4, { ROOST_LITE_START: '0' })], [true, false], 'the same override as the lite start');
const calls = [];
L.lowMemory({ disableHardwareAcceleration: () => calls.push('disable'), commandLine: { appendSwitch: s => calls.push(s) } });
eq(calls, ['disable', 'in-process-gpu'], 'hardware acceleration off, GPU work in the main process');
const at = main.indexOf('if (lite.slowPC({ threads: os.cpus().length, env: process.env })) lite.lowMemory(app);');
ok(at > 0 && at < main.indexOf('app.whenReady()'), 'main.js applies it before the app is ready');
console.log('desktop-lite: ' + n + ' checks passed');
