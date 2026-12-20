'use strict';
// Upkeep (Sunday rotation, Dec 20 2026): electron-updater pins semver ~7.7.3, which has a ReDoS in range parsing
// (GHSA-rfgr-cjwv-66j6, fixed in 7.8.6). package.json overrides it; this keeps the lockfile from sliding back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const atLeast = (v, min) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return true; };

test('every semver in the lockfile is 7.8.6 or newer (no ReDoS copy under electron-updater)', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "desktop", "package-lock.json"), 'utf8'));
  const copies = Object.entries(lock.packages || {}).filter(([k]) => /(^|\/)node_modules\/semver$/.test(k));
  assert.ok(copies.length >= 1, 'semver is in the lockfile');
  for (const [k, v] of copies) if (v.version.startsWith('7.')) assert.ok(atLeast(v.version, '7.8.6'), `${k} is ${v.version}`);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "desktop", "package.json"), 'utf8')).overrides.semver, '7.8.6');
});
