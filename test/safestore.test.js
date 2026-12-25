'use strict';
// Files that must never be half-written (safestore.js). Same file in Roost and HiStak. Zero dependencies.
// Run: node test/safestore.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const S = require('../safestore.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safestore-'));
const F = path.join(dir, 'notes.json');
const real = { rename: fs.renameSync, writeFile: fs.writeFileSync };

// ---- a plain write, over nothing and over something ----
S.writeFileAtomic(F, 'one'); eq(fs.readFileSync(F, 'utf8'), 'one', 'a new file');
S.writeFileAtomic(F, Buffer.from([0, 255, 7])); eq([...fs.readFileSync(F)], [0, 255, 7], 'bytes, over the old text');
eq(fs.readdirSync(dir), ['notes.json'], 'no temp file left');

// ---- the disk fills up half way: the old file is whole, and the temp file is gone ----
S.writeFileAtomic(F, 'the old notes');
fs.writeFileSync = (fd, data) => { real.writeFile(fd, String(data).slice(0, 3)); throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); };
assert.throws(() => S.writeFileAtomic(F, 'the new notes'), /disk full/); n++;
fs.writeFileSync = real.writeFile;
eq(fs.readFileSync(F, 'utf8'), 'the old notes', 'old contents after a full disk');
eq(fs.readdirSync(dir), ['notes.json'], 'no temp file left after a full disk');

// ---- the process dies between the write and the swap: the old file is whole ----
const died = `const fs = require('fs'); fs.renameSync = () => process.exit(9); require(${JSON.stringify(path.join(__dirname, '..', 'safestore.js'))}).writeFileAtomic(${JSON.stringify(F)}, 'never lands');`;
assert.throws(() => execFileSync(process.execPath, ['-e', died], { stdio: 'ignore' }), e => e.status === 9); n++;
eq(fs.readFileSync(F, 'utf8'), 'the old notes', 'old contents after a crash');
for (const f of fs.readdirSync(dir)) if (f !== 'notes.json') fs.unlinkSync(path.join(dir, f));

// ---- Windows has the file open for a moment: tried again; for good: an error, old contents, no litter ----
let tries = 0;
fs.renameSync = (a, b) => { if (++tries < 3) throw Object.assign(new Error('busy'), { code: 'EPERM' }); real.rename(a, b); };
S.writeFileAtomic(F, 'third time lucky'); eq([tries, fs.readFileSync(F, 'utf8')], [3, 'third time lucky'], 'waits out a busy file');
fs.renameSync = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
assert.throws(() => S.writeFileAtomic(F, 'no'), { code: 'EBUSY' }); n++;
fs.renameSync = real.rename;
eq([fs.readFileSync(F, 'utf8'), fs.readdirSync(dir)], ['third time lucky', ['notes.json']], 'a file that stays busy is untouched');
tries = 0;
assert.throws(() => S.retry(() => { tries++; throw Object.assign(new Error('gone'), { code: 'ENOENT' }); }), { code: 'ENOENT' });
eq(tries, 1, 'a missing file is not waited for');

// ---- permissions and links stay (not on Windows) ----
if (process.platform !== 'win32') {
  fs.chmodSync(F, 0o600); S.writeFileAtomic(F, 'private'); eq(fs.statSync(F).mode & 0o777, 0o600, 'permissions kept');
  const link = path.join(dir, 'link.json'); fs.symlinkSync(F, link); S.writeFileAtomic(link, 'through the link');
  ok(fs.lstatSync(link).isSymbolicLink(), 'still a link'); eq(fs.readFileSync(F, 'utf8'), 'through the link', 'its target has the new contents');
  fs.unlinkSync(link);
}

// ---- dated copies: newest first, only the right names, the oldest dropped ----
const C = path.join(dir, 'copies'); fs.mkdirSync(C);
for (const f of ['a-2026-12-30.db', 'a-2027-01-02.db', 'a-2026-12-31.db', 'a-notes.db', 'b-2027-01-01.db', 'a-2027-01-01.db.bak']) fs.writeFileSync(path.join(C, f), '');
const names = () => S.datedCopies(C, 'a-', '.db').map(f => path.basename(f));
eq(names(), ['a-2027-01-02.db', 'a-2026-12-31.db', 'a-2026-12-30.db'], 'newest first, across the year');
S.pruneCopies(C, 'a-', '.db', 2);
eq(fs.readdirSync(C).sort(), ['a-2026-12-31.db', 'a-2027-01-01.db.bak', 'a-2027-01-02.db', 'a-notes.db', 'b-2027-01-01.db'], 'only the oldest of its own goes');
eq(S.datedCopies(path.join(dir, 'nowhere'), 'a-', '.db'), [], 'no folder, no copies');
eq(S.dayStamp(new Date(2027, 0, 5, 23, 59)), '2027-01-05', "this computer's date");

fs.rmSync(dir, { recursive: true, force: true });
console.log(`safestore: ${n} checks passed`);
