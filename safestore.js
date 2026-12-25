'use strict';
// Writing files that must never be half-written. Same file in Roost and HiStak; zero dependencies.
// fs.writeFileSync empties a file before it fills it, so a crash, a full disk or a power cut in between leaves nothing
// or half of it. Here the new contents go to a temp file beside the old one, are forced to disk, and only then take its
// place, so at every moment the file is either the whole old one or the whole new one.
const fs = require('fs');
const path = require('path');

// Windows refuses for a moment while a virus scanner, a backup or a sync tool has the file open.
const BUSY = ['EBUSY', 'EPERM', 'EACCES', 'EMFILE', 'ENFILE', 'EAGAIN', 'UNKNOWN'];
const WAITS = [15, 40, 100, 250, 500];   // ms between tries, under a second in all
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function retry(fn) {
  for (let i = 0; ; i++) {
    try { return fn(); }
    catch (e) { if (i >= WAITS.length || !BUSY.includes(e.code)) throw e; sleep(WAITS[i]); }
  }
}

let seq = 0;
// Replace `file` with `data` in one step. On an error the old file is as it was, and no temp file is left behind.
function writeFileAtomic(file, data, opts = {}) {
  let target = file, mode = opts.mode;
  try { target = fs.realpathSync(file); } catch {}                                    // a link keeps pointing where it did
  if (mode === undefined) { try { mode = fs.statSync(target).mode & 0o777; } catch {} }   // and permissions stay
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}-${++seq}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'wx', mode === undefined ? 0o666 : mode);
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    retry(() => fs.renameSync(tmp, target));
  } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
}

// This computer's date, 2026-12-25: the name of the day's copy.
function dayStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
// The dated copies in a folder ("<prefix>2026-12-25<suffix>"), newest first. Anything else there is left alone.
function datedCopies(dir, prefix, suffix) {
  let names = []; try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter(n => n.startsWith(prefix) && n.endsWith(suffix) && /^\d{4}-\d{2}-\d{2}$/.test(n.slice(prefix.length, n.length - suffix.length)))
    .sort().reverse().map(n => path.join(dir, n));
}
function pruneCopies(dir, prefix, suffix, keep) {
  for (const f of datedCopies(dir, prefix, suffix).slice(keep)) { try { fs.unlinkSync(f); } catch {} }
}

module.exports = { writeFileAtomic, retry, dayStamp, datedCopies, pruneCopies };
