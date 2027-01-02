// ---- My card: the agent's name and number as a code a phone's camera reads --------------------------------------------
// The same file in Roost and HiStak, loaded only when the card is opened. vcard() writes the contact (vCard 3.0, RFC 2426),
// qr() turns a text into the squares of a QR code (ISO/IEC 18004: bytes, error correction M, versions 1 to 20), svg() draws
// them. Nothing is sent anywhere: the code holds the contact itself, not an address on the web.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.MyCard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = s => String(s || '').replace(/([\\,;])/g, '\\$1').replace(/[\r\n]+/g, ' ').trim();
  /** c: { name, org, phone (ten digits), email, web }. A phone needs the last name apart from the first; "Jr" stays with it. */
  function vcard(c) {
    const w = String(c.name || '').trim().split(/\s+/), tail = w.length > 2 && /^(?:jr|sr|ii|iii|iv)\.?$/i.test(w[w.length - 1]) ? 2 : 1;
    const last = w.length > 1 ? w.slice(-tail).join(' ') : '', first = w.length > 1 ? w.slice(0, -tail).join(' ') : w[0];
    return ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(last)};${esc(first)};;;`, `FN:${esc(c.name)}`, c.org ? `ORG:${esc(c.org)}` : '', c.phone ? `TEL;TYPE=CELL:+1${c.phone}` : '',
      c.email ? `EMAIL:${esc(c.email)}` : '', c.web ? `URL:${/^https?:/i.test(c.web) ? c.web : 'https://' + c.web}` : '', 'END:VCARD'].filter(Boolean).join('\r\n');
  }

  // ---- the code ----
  // level M, by version: error bytes in a block, and how many blocks
  const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26], BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16], TOP = 20;
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 255; };
  function divisor(n) { const r = new Array(n).fill(0); r[n - 1] = 1; let at = 1; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { r[j] = mul(r[j], at); if (j + 1 < n) r[j] ^= r[j + 1]; } at = mul(at, 2); } return r; }
  function remainder(data, div) { const r = div.map(() => 0); for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((d, i) => { r[i] ^= mul(d, f); }); } return r; }
  const marks = v => { if (v === 1) return []; const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, out = [6]; for (let p = v * 4 + 10; out.length < n; p -= step) out.splice(1, 0, p); return out; };
  const room = v => { let n = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; } return n >> 3; };   // all its bytes
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

  /** The code as rows of true (dark) and false, without the quiet edge around it. mask: only for tests, else the clearest. */
  function qr(text, mask) {
    const bytes = [...new TextEncoder().encode(String(text))]; let v = 1;
    while (v <= TOP && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > (room(v) - EC[v] * BLOCKS[v]) * 8) v++;
    if (v > TOP) throw new Error('that is too long for a code');
    // the bits: the mode, the length, the bytes, and filling up
    const bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); }, full = (room(v) - EC[v] * BLOCKS[v]) * 8;
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
    put(0, Math.min(4, full - bits.length)); put(0, (8 - bits.length % 8) % 8); for (let p = 0xec; bits.length < full; p ^= 0xec ^ 0x11) put(p, 8);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    // in blocks, each with its error bytes, dealt out one after the other
    const n = BLOCKS[v], e = EC[v], raw = room(v), short = n - raw % n, len = Math.floor(raw / n) - e, div = divisor(e), blocks = [];
    for (let i = 0, k = 0; i < n; i++) { const d = data.slice(k, k + len + (i < short ? 0 : 1)); k += d.length; blocks.push([d, remainder(d, div)]); }
    const all = []; for (let i = 0; i <= len; i++) for (const b of blocks) if (i < b[0].length) all.push(b[0][i]); for (let i = 0; i < e; i++) for (const b of blocks) all.push(b[1][i]);
    // the fixed squares
    const size = v * 4 + 17, m = Array.from({ length: size }, () => new Array(size).fill(false)), fixed = m.map(r => r.map(() => false));
    const set = (x, y, on) => { m[y][x] = !!on; fixed[y][x] = true; };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy; if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4); }
    const M = marks(v); M.forEach((cx, i) => M.forEach((cy, j) => { if (i === 0 && j === 0 || i === 0 && j === M.length - 1 || i === M.length - 1 && j === 0) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
    const format = k => {   // level M is 0; the mask; ten bits to check them by
      let r = k; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); const b = (k << 10 | r) ^ 0x5412, at = i => (b >>> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, at(i)); set(8, 7, at(6)); set(8, 8, at(7)); set(7, 8, at(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, at(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, at(i)); for (let i = 8; i < 15; i++) set(8, size - 15 + i, at(i)); set(8, size - 8, true);
    };
    format(0);
    if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = v << 12 | r; for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, (b >>> i) & 1); set(c, a, (b >>> i) & 1); } }
    // the bits, two columns at a time, up and down
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k; if (!fixed[y][x] && i < all.length * 8) { m[y][x] = !!((all[i >>> 3] >>> (7 - (i & 7))) & 1); i++; } } }
    // turned over by a pattern so that no big plain patches are left: the one that comes out best
    const turn = k => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[k](x, y) === 0) m[y][x] = !m[y][x]; };
    if (mask == null) { let best = Infinity; for (let k = 0; k < 8; k++) { turn(k); format(k); const p = penalty(m); if (p < best) { best = p; mask = k; } turn(k); } }
    turn(mask); format(mask); return m;
  }
  function penalty(m) {
    const n = m.length; let p = 0, dark = 0;
    const lines = m.concat(m[0].map((_, x) => m.map(r => r[x])));
    for (const l of lines) {
      const s = l.map(b => (b ? '1' : '0')).join(''); for (const run of s.match(/0+|1+/g)) if (run.length >= 5) p += run.length - 2;
      for (let i = 0; i + 11 <= n; i++) { const t = s.substr(i, 11); if (t === '10111010000' || t === '00001011101') p += 40; }
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y][x]) dark++; if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3; }
    return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  }
  /** The code as a picture, always dark on white with its quiet edge: a camera doesn't read a light one on dark. */
  function svg(text, label) {
    const m = qr(text), n = m.length + 8; let d = '';
    m.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x]) { let w = 1; while (r[x + w]) w++; d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`; x += w; } });
    return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="${String(label || 'QR code').replace(/[&<>"]/g, '')}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"></rect><path d="${d}" fill="#000"></path></svg>`;
  }

  // ---- clients for the phone's own contacts, so that it says who is calling ----
  const fold = l => { const out = []; let c = '', n = 0; for (const ch of l) { const k = new TextEncoder().encode(ch).length; if (n + k > 74) { out.push(c); c = ' '; n = 1; } c += ch; n += k; } return out.concat(c).join('\r\n'); };   // at most 75 bytes a line (RFC 2426)
  /** c: { id, name, goes, phone, alt, whose, email, addr } as Keep in touch has them: one card, no word about their plans. */
  function person(c) {
    const w = String(c.name || '').trim().split(/\s+/), tail = w.length > 2 && /^(?:jr|sr|ii|iii|iv)\.?$/i.test(w[w.length - 1]) ? 2 : 1, last = w.length > 1 ? w.slice(-tail).join(' ') : '', first = w.length > 1 ? w.slice(0, -tail).join(' ') : w[0];
    const a = /^(.*), ([^,]+), ([A-Z]{2}) (\d{5}(?:-\d{4})?)$/.exec(String(c.addr || ''));
    return ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(last)};${esc(first)};;;`, `FN:${esc(c.name)}`, c.goes ? `NICKNAME:${esc(c.goes)}` : '', `TEL;TYPE=CELL:+1${c.phone}`, c.alt ? `TEL;TYPE=HOME:+1${c.alt}` : '',
      c.alt && c.whose ? `NOTE:${esc(`The second number: ${c.whose}`)}` : '', c.email ? `EMAIL;TYPE=INTERNET:${esc(c.email)}` : '', a ? `ADR;TYPE=HOME:;;${esc(a[1])};${esc(a[2])};${a[3]};${a[4]};` : '', 'CATEGORIES:Clients', 'END:VCARD'].filter(Boolean).map(fold).join('\r\n');
  }
  // what is kept of a card already handed over: a short number that changes when anything in it does
  function mark(text) { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0; return h.toString(36); }
  /** Everybody with a phone number. had: { id: mark } of the ones handed over before. Gives { all, fresh, marks }, each a list of cards. */
  function people(list, had) {
    const L = (list || []).filter(c => c && /^\d{10}$/.test(String(c.phone || '')) && String(c.name || '').trim()).map(c => { const text = person(c); return { id: c.id, text, mark: mark(text) }; }), H = had || {};
    return { all: L, fresh: L.filter(x => H[x.id] !== x.mark), marks: Object.fromEntries(L.map(x => [x.id, x.mark])) };
  }

  return { vcard, qr, svg, person, people, mark };
});
