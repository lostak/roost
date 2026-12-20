'use strict';
// Every file the server loads is committed (Dec 20 2026, after My Life for Windows shipped without glance.js and
// crashed with "Cannot find module './glance'"). The desktop runs this app straight from git (git pull), so a module
// that exists only on the machine that wrote it would crash the server everywhere else. Same test in Roost and HiStak.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const check = require('../desktop/scripts/pkgcheck');

function tracked() {
  try { return new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean)); }
  catch { return null; } // not a git checkout (a zip copy): nothing to compare
}

test('every module, page and file the server loads exists and is committed', (t) => {
  const { reached, missing, packages } = check.walk('server.js', check.diskReader(ROOT));
  assert.deepStrictEqual(missing, [], 'every file the server loads exists');
  assert.ok(reached.length > 10, `followed ${reached.length} files from server.js`);
  const pkg = require('../package.json');
  const deps = new Set(Object.keys(pkg.dependencies || {}));
  const { builtinModules } = require('node:module');
  const extra = [...new Set(packages.map((p) => p.name))].filter((n) => !builtinModules.includes(n) && !deps.has(n));
  assert.deepStrictEqual(extra, [], 'the server needs only Node built-ins and its dependencies');
  const git = tracked();
  if (!git) return t.skip('not a git checkout');
  assert.deepStrictEqual(reached.filter((f) => !git.has(f)), [], 'commit these files');
});

test('the check names a module that is not there', () => {
  const files = { 'server.js': 'require("./parser"); require("./newthing");', 'parser.js': '' };
  const reader = { exists: (r) => (r in files ? 'file' : null), read: (r) => files[r] };
  assert.deepStrictEqual(check.walk('server.js', reader).missing, [{ file: 'newthing', from: 'server.js', spec: './newthing' }]);
});

test('every checkout gets LF line ends, Windows too (the tests read source as LF)', () => {
  const attrs = require('node:fs').readFileSync(path.join(ROOT, '.gitattributes'), 'utf8');
  assert.match(attrs, /^\* text=auto eol=lf$/m);
  assert.match(attrs, /^\*\.bat text eol=crlf$/m);
  assert.match(attrs, /^vendor\/\*\* -text$/m);
});
