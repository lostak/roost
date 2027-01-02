'use strict';
// Package check for Roost for Windows (desktop/scripts/pkgcheck.js, same file as My Life's). Dec 20 2026: My Life
// crashed on launch with "Cannot find module './glance'" because a file was missing from build.files; Roost listed
// its files by name the same way, and its core/ server is copied in by sync-core.js from a second list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const DESK = path.join(__dirname, '..', 'desktop');
const check = require('../desktop/scripts/pkgcheck');
const pkg = JSON.parse(fs.readFileSync(path.join(DESK, 'package.json'), 'utf8'));

test('after sync-core: every file Roost for Windows loads is packaged, the core server and its modules included', () => {
  execFileSync(process.execPath, [path.join(DESK, 'scripts', 'sync-core.js')], { stdio: 'ignore' });
  const { problems, reached } = check.checkSource(DESK);
  assert.deepStrictEqual(problems, []);
  for (const f of ['boot.js', 'rescue.js', 'main.js', 'care.js', 'selfupdate.js', 'lite.js', 'menu.js', 'preload.js', 'core/server.js', 'core/parser.js', 'core/hotkeys.js', 'core/datacache.js', 'renderer/loading.html', 'build/tray.png'])
    assert.ok(reached.includes(f), `${f} is followed`);
});

test('every local module the root server requires is copied by sync-core (a new root module cannot be left out)', () => {
  const root = path.join(__dirname, '..');
  const { reached, missing } = check.walk('server.js', check.diskReader(root));
  assert.deepStrictEqual(missing, [], 'every module the server requires exists');
  const list = fs.readFileSync(path.join(DESK, 'scripts', 'sync-core.js'), 'utf8').match(/const FILES = \[([^\]]*)\]/)[1];
  const synced = new Set([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  const notCopied = reached.filter((f) => !f.includes('/') && !synced.has(f));
  assert.deepStrictEqual(notCopied, [], 'add these to FILES in desktop/scripts/sync-core.js');
  // and the scripts the page itself asks the server for
  const page = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([a-z0-9]+\.js)"/g)].map((m) => m[1]);
  assert.ok(page.includes('hotkeys.js') && page.includes('askbook.js'), 'the page scripts are read');
  assert.deepStrictEqual(page.filter((f) => !synced.has(f)), [], 'page scripts missing from FILES in desktop/scripts/sync-core.js');
});

test('a module left out of the core copy is caught with its name', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-pkg-'));
  fs.mkdirSync(path.join(d, 'core'));
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ main: 'main.js', build: { files: ['*.js', 'core/**'] } }));
  fs.writeFileSync(path.join(d, 'main.js'), 'const CORE = path.join(__dirname, "core").replace(/app\\.asar([\\\\/])/, "app.asar.unpacked$1");\nutilityProcess.fork(path.join(CORE, "server.js"));');
  fs.writeFileSync(path.join(d, 'core', 'server.js'), 'require("./parser"); require("./newthing.js");');
  fs.writeFileSync(path.join(d, 'core', 'parser.js'), '');
  assert.deepStrictEqual(check.checkSource(d).problems, ['core/server.js loads ./newthing.js, but core/newthing.js does not exist']);
});

test('the build checks the packed app (afterPack) and runs the source check before electron-builder', () => {
  assert.strictEqual(pkg.main, 'boot.js');
  assert.strictEqual(pkg.build.afterPack, 'scripts/after-pack.js');
  assert.ok(pkg.build.files.includes('*.js'), 'every top-level module ships');
  assert.match(pkg.scripts.dist, /sync-core\.js && node scripts\/pkgcheck\.js && electron-builder/);
  assert.strictEqual(typeof require('../desktop/scripts/after-pack.js').default, 'function');
});

test('a packed folder missing a module fails the after-build check', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-out-'));
  const app = path.join(out, 'resources', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ main: 'boot.js' }));
  fs.writeFileSync(path.join(app, 'boot.js'), 'require("./main")');
  fs.writeFileSync(path.join(app, 'main.js'), 'require("./lite")');
  await assert.rejects(check.afterPack({ appOutDir: out, electronPlatformName: 'win32' }), /main\.js loads \.\/lite, but lite is not in the package/);
  fs.writeFileSync(path.join(app, 'lite.js'), '');
  await check.afterPack({ appOutDir: out, electronPlatformName: 'win32' });
});

test('pkgcheck.js and rescue.js are the same files My Life ships (kept identical by hand)', () => {
  for (const f of ['scripts/pkgcheck.js', 'rescue.js', 'boot.js']) assert.match(fs.readFileSync(path.join(DESK, f), 'utf8'), /\S/);
  assert.match(fs.readFileSync(path.join(DESK, 'scripts', 'pkgcheck.js'), 'utf8'), /The same file ships in My Life \(my-life\/desktop\/scripts\), Roost/);
});
