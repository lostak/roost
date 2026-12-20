'use strict';
// desktop/rescue.js (same file as My Life's): a copy that cannot load main.js still updates itself (Dec 20 2026).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const rescue = require('../desktop/rescue');

function fakes({ packaged = true, lock = true, argv = [] } = {}) {
  const app = new EventEmitter();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-'));
  Object.assign(app, {
    isPackaged: packaged, quits: 0, getName: () => 'Roost', getPath: () => dataDir,
    requestSingleInstanceLock: () => lock, quit() { this.quits++; }, isReady: () => true, whenReady: () => Promise.resolve(),
  });
  const boxes = [];
  const dialog = { showMessageBox: (o) => { boxes.push(o); return Promise.resolve({ response: 0 }); } };
  const up = new EventEmitter();
  Object.assign(up, { checks: 0, installs: [], checkForUpdates() { this.checks++; return Promise.resolve(); }, quitAndInstall(...a) { this.installs.push(a); } });
  const intervals = [];
  const timers = { setTimeout: () => 0, setInterval: (fn, ms) => { intervals.push({ fn, ms }); return 0; } };
  const logs = [];
  return { app, dialog, up, timers, intervals, boxes, logs, dataDir, deps: { electron: { app, dialog }, autoUpdater: up, timers, argv, log: (t) => logs.push(t) } };
}
const tick = () => new Promise((r) => setImmediate(r));

test('run(): the app loads normally, no rescue', () => {
  let loaded = 0;
  assert.strictEqual(rescue.run(() => { loaded++; }, {}), 'app');
  assert.strictEqual(loaded, 1);
});

test('run(): a missing module starts the rescue, which checks for an update at once and every 30 minutes', () => {
  const f = fakes();
  const r = rescue.run(() => { const e = new Error("Cannot find module './glance'"); e.code = 'MODULE_NOT_FOUND'; throw e; }, f.deps);
  assert.strictEqual(r, 'rescue');
  assert.strictEqual(f.up.checks, 1);
  assert.strictEqual(f.intervals.length, 1);
  assert.strictEqual(f.intervals[0].ms, 30 * 60e3);
  f.intervals[0].fn();
  assert.strictEqual(f.up.checks, 2);
  assert.strictEqual(f.up.autoDownload, true);
  assert.match(f.logs[0], /could not start: Error: Cannot find module '\.\/glance'/);
});

test('a downloaded fix installs silently and starts the app again, once', () => {
  const f = fakes();
  rescue.start(new Error('x'), f.deps);
  f.up.emit('update-downloaded', { version: '1.1.67' });
  f.up.emit('update-downloaded', { version: '1.1.67' });
  assert.deepStrictEqual(f.up.installs, [[true, true]]);
  assert.ok(f.logs.includes('installing 1.1.67'));
});

test('started with Windows (--hidden): never shows a box, and the fixed copy comes back to the tray', async () => {
  const f = fakes({ argv: ['Roost.exe', '--hidden'] });
  rescue.start(new Error('x'), f.deps);
  f.up.emit('update-not-available');
  f.up.emit('error', new Error('offline'));
  await tick();
  assert.strictEqual(f.boxes.length, 0);
  f.up.emit('update-downloaded', { version: '1.1.67' });
  const marker = JSON.parse(fs.readFileSync(path.join(f.dataDir, 'relaunch-hidden.json'), 'utf8'));
  assert.ok(Math.abs(marker.at - Date.now()) < 5000);
  assert.ok(require('../desktop/selfupdate').startHidden([], f.dataDir), 'selfupdate.js reads the marker and starts hidden');
});

test('opened by hand with no fix out yet: one plain box, again only if opened again', async () => {
  const f = fakes({ argv: ['Roost.exe'] });
  rescue.start(new Error('x'), f.deps);
  f.up.emit('update-not-available');
  f.up.emit('update-not-available');
  await tick();
  assert.strictEqual(f.boxes.length, 1);
  assert.strictEqual(f.boxes[0].message, 'Roost hit a problem starting and is repairing itself.');
  assert.match(f.boxes[0].detail, /You don't need to do anything/);
  f.app.emit('second-instance');
  await tick();
  assert.strictEqual(f.boxes.length, 2);
  f.app.emit('window-all-closed'); // no quit: it keeps waiting for the fix
  assert.strictEqual(f.app.quits, 0);
});

test('a second copy leaves; a dev copy does not try to update', () => {
  const two = fakes({ lock: false });
  assert.strictEqual(rescue.start(new Error('x'), two.deps).state, 'second-copy');
  assert.strictEqual(two.app.quits, 1);
  assert.strictEqual(two.up.checks, 0);
  const dev = fakes({ packaged: false });
  assert.strictEqual(rescue.start(new Error('x'), dev.deps).state, 'dev');
  assert.strictEqual(dev.up.checks, 0);
});

test('boot.js is the entry and loads main.js through the rescue; rescue.js needs nothing but electron + electron-updater', () => {
  const dir = path.join(__dirname, '..', 'desktop');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).main, 'boot.js');
  assert.match(fs.readFileSync(path.join(dir, 'boot.js'), 'utf8'), /require\("\.\/rescue"\)\.run\(\(\) => require\("\.\/main"\)\)/);
  const reqs = [...fs.readFileSync(path.join(dir, 'rescue.js'), 'utf8').matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual([...new Set(reqs)], ['./selfupdate', 'electron', 'electron-updater', 'node:fs', 'node:path']);
});
