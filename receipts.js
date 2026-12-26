'use strict';
// Photos of receipts, beside the drives and costs they belong to (costs.js keeps only the photo's id with the cost).
// The same file in Roost and HiStak (test/parity.test.js); only how a file is written differs: HiStak seals it like the
// statement PDFs (storage.js), Roost keeps it in the folder beside its settings.
// The page makes the picture small and leaves out where and when it was taken before it gets here. A photo's id is taken
// from what's in it, so the same one sent twice is kept once. One that no cost has any more (deleted, or another photo in
// its place) goes after 30 days; until then Undo still finds it.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024, MAX_PHOTOS = 8000, KEEP_MS = 30 * 864e5;
const ID_RE = /^[0-9a-f]{16}$/;
const idOf = buf => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
const isJpeg = buf => Buffer.isBuffer(buf) && buf.length > 100 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
function refuse(code, message) { const e = new Error(message); e.code = code; throw e; }

// io: { read(file) -> Buffer, write(file, Buffer) }
function box(dir, io) {
  const file = id => path.join(dir, id + '.jpg');
  const list = () => { let names = []; try { names = fs.readdirSync(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    return names.filter(n => /^[0-9a-f]{16}\.jpg$/.test(n)).map(n => { const s = fs.statSync(path.join(dir, n)); return { id: n.slice(0, 16), bytes: s.size, at: s.mtimeMs }; }); };
  return {
    list,
    /** Keep one photo (a JPEG); returns its id. room: how many bytes may still be added, when there's a limit. */
    save(buf, room) {
      if (!isJpeg(buf)) refuse(400, 'that isn’t a photo');
      if (buf.length > MAX_BYTES) refuse(413, 'that photo is too big');
      const id = idOf(buf), had = list();
      if (had.some(x => x.id === id)) return id;
      if (had.length >= MAX_PHOTOS) refuse(413, `at most ${MAX_PHOTOS} photos`);
      if (room != null && buf.length > room) refuse(413, 'your account has reached its storage limit');
      fs.mkdirSync(dir, { recursive: true });
      io.write(file(id), buf); return id;
    },
    /** The photo, or null when it isn't here. */
    load(id) { if (!ID_RE.test(String(id))) return null; try { return io.read(file(id)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    /** Let go of what no cost has had for 30 days. used: the ids the log holds. Returns how many went. */
    tidy(used, now) {
      const keep = new Set(used); let n = 0;
      for (const x of list()) {
        if (keep.has(x.id)) { if (now - x.at > KEEP_MS / 2) { const t = new Date(now); fs.utimesSync(file(x.id), t, t); } }   // the 30 days start when it was last in the log
        else if (now - x.at > KEEP_MS) { fs.rmSync(file(x.id), { force: true }); n++; }
      }
      return n;
    },
  };
}
/** What the page sends: { jpeg: base64 }. */
function fromBody(o) {
  const s = o && o.jpeg; if (typeof s !== 'string' || !s || s.length > MAX_BYTES * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) refuse(400, 'that isn’t a photo');
  return Buffer.from(s, 'base64');
}

module.exports = { box, fromBody, idOf, isJpeg, ID_RE, MAX_BYTES, MAX_PHOTOS, KEEP_MS };
