'use strict';
// A commission statement from any company, as it comes from their site: a list (CSV, a spreadsheet, or the web page some of
// them call .xls), read on the device. The same file in Roost and HiStak; the page reads the list, the server only what
// the page then files.
//   open(bytes, name)      -> { sheets: [{ name, rows }] }           the list as it lies there
//   laid(pages)           -> { sheets }                                the same from the words on a PDF's or a photo's pages
//   bookText(bytes)       -> text                                     a spreadsheet of people or charges, as the CSV it could have been
//   guess(rows, o)         -> { head, labels, map, paid, carrier }   which column is what, from its name and what is in it
//   build(rows, set)       -> { statements, left, total, own }       one statement a pay date, and each line left out with why
//   pdf(rec), take(bytes)  the statement as a plain PDF anyone can open, with what was read inside it; and back again
// A statement read here is filed as that PDF, so it lives where the others do: the Statements folder, the phone's way to
// the computer, the copy, the bin. Never kept: a date of birth, a Medicare or Social Security number.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SheetRead = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_ROWS = 20000, MAX_CELLS = 400000, MAX_OUT = 8e7, MAX_ITEMS = 5000;
  const pad = n => String(n).padStart(2, '0');
  const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };
  const letters = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9#%]+/g, '');
  const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/[\s\u00a0\u202f]+/g, ' ').trim().slice(0, max || 120).trim();
  const plain = (msg, code) => Object.assign(new Error(msg), { plain: true, code });

  // ---- cells ----
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const ymd = (y, m, d) => { y = Number(y); if (y < 100) y += 2000; const s = `${y}-${pad(m)}-${pad(d)}`, t = new Date(s + 'T00:00:00Z'); return y > 1979 && y < 2100 && !isNaN(t) && t.toISOString().slice(0, 10) === s ? s : null; };
  function dayOf(v) {
    if (v == null || v === '') return null;
    const s = String(v).trim(); let m;
    if (/^\d{5}(\.\d+)?$/.test(s) && Number(s) >= 32874 && Number(s) < 73051) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5).toISOString().slice(0, 10);   // a spreadsheet's own day number
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s))) return ymd(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[,\s].*)?$/.exec(s))) return ymd(m[3], m[1], m[2]);
    if ((m = /^(20\d{2})(\d{2})(\d{2})$/.exec(s))) return ymd(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})[-\s]([a-z]{3})[a-z]*\.?[-\s,]+(\d{4}|\d{2})$/i.exec(s)) && MON.includes(m[2].toLowerCase())) return ymd(m[3], MON.indexOf(m[2].toLowerCase()) + 1, m[1]);
    if ((m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s)) && MON.includes(m[1].toLowerCase())) return ymd(m[3], MON.indexOf(m[1].toLowerCase()) + 1, m[2]);
    return null;
  }
  // "$1,234.56", "(12.00)", "- $5", "5.00-", "12.00 CR" (money back); not an amount: null
  function moneyOf(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = String(v == null ? '' : v).trim().replace(/[\u2212\u2013]/g, '-'); if (!s || /%/.test(s)) return null;
    let minus = false;
    if (/^\(.*\)$/.test(s)) { minus = true; s = s.slice(1, -1); } else if (/^-?\$?\s*\(.*\)$/.test(s)) { minus = true; s = s.replace(/[()]/g, ''); }
    if (/\s*cr$/i.test(s)) { minus = true; s = s.replace(/\s*cr$/i, ''); }
    s = s.replace(/usd/i, '').replace(/[$\s]/g, '');
    if (/-$/.test(s)) { minus = true; s = s.slice(0, -1); }
    if (/^-/.test(s)) { minus = true; s = s.replace(/^-+/, ''); }
    if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/.test(s) || !/\d/.test(s)) return null;
    const n = Number(s.replace(/,/g, '')); return isFinite(n) ? (minus ? -n : n) : null;
  }

  // ---- the file ----
  function textOf(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\ufeff/, ''); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
  }
  function csv(text) {
    const head = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 12), score = c => head.reduce((s, l) => s + Math.min(40, l.replace(/"[^"]*"/g, '').split(c).length - 1), 0);
    const sep = [',', '\t', ';', '|'].map(c => [score(c), c]).sort((a, b) => b[0] - a[0])[0][1];
    const rows = []; let row = [], cell = '', q = false, was = false, cells = 0;
    const end = () => { row.push(was ? cell : cell.trim()); cell = ''; was = false; cells++; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
      if (c === '"' && !cell.trim()) { q = true; was = true; cell = ''; } else if (c === sep) end();
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; end(); rows.push(row); row = []; if (rows.length > MAX_ROWS || cells > MAX_CELLS) throw plain('This list is too long to read in one go. Split it by year, then add each part.', 'long'); }
      else if (!was || c.trim()) cell += c;
    }
    if (cell || row.length) { end(); rows.push(row); }
    return rows.map(r => r.map(x => x.replace(/^="?(.*?)"?$/, '$1').trim()));   // ="00123": a number a spreadsheet was told to leave alone
  }
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
  const unent = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => { if (e[0] === '#') { const c = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; } return ENT[e.toLowerCase()] || m; });
  function html(text) {
    const out = [];
    for (const t of text.match(/<table[\s\S]*?<\/table>/gi) || []) {
      const rows = (t.match(/<tr[\s\S]*?(?=<\/tr>|<tr|<\/table>)/gi) || []).slice(0, MAX_ROWS).map(r => [...r.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)(?=<\/t[dh]>|<t[dh]\b|$)/gi)].flatMap(m => {
        const span = Math.min(50, Number((/colspan\s*=\s*["']?(\d+)/i.exec(m[1]) || [])[1]) || 1); return [unent(m[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(), ...Array(span - 1).fill('')]; }));
      if (rows.length > 1) out.push({ name: '', rows });
    }
    return out;
  }
  async function inflate(raw) {
    const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > MAX_OUT) { r.cancel(); throw plain('This spreadsheet is too big to read.', 'long'); } parts.push(value); }
    const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
  }
  async function unzip(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), bad = () => plain('This spreadsheet is damaged. Download it again.', 'broken');
    let e = b.length - 22; while (e >= 0 && e > b.length - 66000 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0 || v.getUint32(e, true) !== 0x06054b50) throw bad();
    const files = new Map(); let p = v.getUint32(e + 16, true);
    for (let i = 0, n = v.getUint16(e + 10, true); i < n && i < 2000; i++) {
      if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw bad();
      const nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), size = v.getUint32(p + 20, true), how = v.getUint16(p + 10, true);
      files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)).replace(/^\//, ''), { at, size, how });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return async name => {
      const f = files.get(name); if (!f) return null;
      if (f.at + 30 > b.length || v.getUint32(f.at, true) !== 0x04034b50) throw bad();
      const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.subarray(from, from + f.size);
      try { return new TextDecoder().decode(f.how === 0 ? raw : await inflate(raw)); } catch (x) { if (x.plain) throw x; throw bad(); }
    };
  }
  // which of a book's cell styles are days: a spreadsheet keeps a day as a number, and only its style says so
  function dayStyles(xml) {
    const own = new Map([...String(xml || '').matchAll(/<(?:\w+:)?numFmt\b[^>]*>/g)].map(m => [(/numFmtId="(\d+)"/.exec(m[0]) || [])[1], unent((/formatCode="([^"]*)"/.exec(m[0]) || [])[1] || '')]));
    const xfs = (/<(?:\w+:)?cellXfs\b[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(String(xml || '')) || [''])[0], is = id => { const n = Number(id), f = own.get(id); return f != null ? /[dy]/i.test(f.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '')) : n >= 14 && n <= 17 || n === 22; };
    return [...xfs.matchAll(/<(?:\w+:)?xf\b[^>]*>/g)].map(m => is((/numFmtId="(\d+)"/.exec(m[0]) || [])[1] || '0'));
  }
  async function xlsx(b) {
    const read = await unzip(b), book = await read('xl/workbook.xml'); if (!book) throw plain('This isn\u2019t a spreadsheet Excel would open. Save it as .xlsx or CSV, then add it again.', 'kind');
    const words = s => unent([...s.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => m[1]).join(''));
    const shared = [...(await read('xl/sharedStrings.xml') || '').matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map(m => words(m[1] || ''));
    const rels = new Map([...(await read('xl/_rels/workbook.xml.rels') || '').matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map(m => [(/\bId="([^"]*)"/.exec(m[0]) || [])[1], (/\bTarget="([^"]*)"/.exec(m[0]) || [])[1]]));
    const early = /<(?:\w+:)?workbookPr\b[^>]*date1904="(?:1|true)"/.test(book) ? 1462 : 0, days = dayStyles(await read('xl/styles.xml')), out = [];
    const num = (v, s) => { const n = Number(v); return days[s] && n > 59 && n < 2958466 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(n + early) * 864e5).toISOString().slice(0, 10) : n; }; let cells = 0;
    for (const s of [...book.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)].slice(0, 30)) {
      if (/state="(?:hidden|veryHidden)"/.test(s[0])) continue;
      const to = rels.get((/\br:id="([^"]*)"|\bid="([^"]*)"/.exec(s[0]) || []).slice(1).find(Boolean)) || '', xml = await read(/^\//.test(to) ? to.slice(1) : 'xl/' + to); if (!xml) continue;
      const rows = [];
      for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
        const row = []; let at = -1;
        for (const c of (r[2] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const ref = /\br="([A-Z]+)\d+"/.exec(c[1]); at = ref ? [...ref[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : at + 1; if (at > 400) continue;
          const t = (/\bt="(\w+)"/.exec(c[1]) || [])[1], val = (/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2] || '') || [])[1];
          while (row.length < at) row.push('');
          row[at] = t === 's' ? shared[Number(val)] || '' : t === 'inlineStr' ? words(c[2] || '') : t === 'str' ? unent(val || '') : t === 'e' ? '' : val == null ? '' : t === 'd' ? val : num(val, Number((/\bs="(\d+)"/.exec(c[1]) || [])[1]));
          if (++cells > MAX_CELLS) throw plain('This list is too long to read in one go. Split it by year, then add each part.', 'long');
        }
        const n = Number((/\br="(\d+)"/.exec(r[1]) || [])[1]); while (n && rows.length < n - 1 && rows.length < MAX_ROWS) rows.push([]);
        rows.push(row); if (rows.length > MAX_ROWS) throw plain('This list is too long to read in one go. Split it by year, then add each part.', 'long');
      }
      if (rows.some(r => r.some(c => c !== '' && c != null))) out.push({ name: clean(unent((/\bname="([^"]*)"/.exec(s[0]) || [])[1] || ''), 60), rows });
    }
    return out;
  }
  async function open(bytes, name) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); let sheets;
    if (b[0] === 0x50 && b[1] === 0x4b) sheets = await xlsx(b);
    else if (b[0] === 0xd0 && b[1] === 0xcf) throw plain('This is an old kind of spreadsheet (.xls). Open it, save it as .xlsx or CSV, then add that.', 'xls');
    else { const t = textOf(b); if (/^%PDF-/.test(t)) throw plain('This is a PDF.', 'pdf'); sheets = /^\s*<[\s\S]*<table/i.test(t.slice(0, 200000)) ? html(t) : [{ name: '', rows: csv(t) }]; }
    sheets = sheets.map(s => ({ ...s, rows: s.rows.map(r => r.map(c => (c == null ? '' : c))) })).filter(s => s.rows.filter(r => r.filter(c => c !== '').length > 1).length > 1);
    if (!sheets.length) throw plain('There is no list in this file.', 'empty');
    return { sheets, name: clean(name, 120) };
  }

  // For the lists of people and of charges, which are read as text: a spreadsheet's fullest sheet, as a CSV. Nothing else.
  const isBook = b => b.length > 3 && (b[0] === 0x50 && b[1] === 0x4b || b[0] === 0xd0 && b[1] === 0xcf);
  async function bookText(bytes) {
    const o = await open(bytes, ''), size = s => s.rows.reduce((n, r) => n + r.filter(c => c !== '').length, 0), s = o.sheets.slice().sort((a, b) => size(b) - size(a))[0];
    return said(s.rows);
  }
  const said = rows => rows.filter(r => r.some(c => c !== '')).map(r => r.map(c => { const t = String(c).replace(/\r?\n/g, ' '); return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(',')).join('\r\n');
  // The same for pages (a PDF): what stands in columns as a list, and everything on them line by line. The reader of people
  // (leadread.js) takes the one that says more.
  function pageText(pages) {
    const list = []; for (const people of ['phones', true]) try { list.push(...laid(pages, { people }).sheets.map(s => said(s.rows))); } catch (e) { /* no columns */ }
    const P = pages.slice(0, 200).map(p => linesOf(p, true)), at = l => l.text + '@' + Math.round(l.y / (l.H * 2)), seen = new Map(); for (const L of P) for (const k of new Set(L.map(at))) seen.set(k, (seen.get(k) || 0) + 1);
    const own = l => !/^page \d+(?: of \d+)?$/i.test(l.text) && (/:/.test(l.text) || seen.get(at(l)) < 2);   // not what stands on every page
    // cards, side by side or under each other: each place on the page where many lines begin, read down; a wider gap ends a card
    const cards = P.map(all => { const L = all.filter(own), F = L.flatMap(l => l.f.map(f => ({ t: f.t, x: f.x0, y: l.y, H: l.H }))), starts = [];
      for (const f of F.slice().sort((a, b) => a.x - b.x)) { const s = starts[starts.length - 1]; if (s && f.x - s.x < f.H) s.n++; else starts.push({ x: f.x, n: 1 }); }
      const cols = starts.filter(s => s.n > 1 && s.n >= L.length * .2); if (!cols.length) return ''; const of = f => cols.reduce((m, c, i) => (c.x <= f.x + f.H ? i : m), 0);
      return cols.map((c, i) => { const lines = []; for (const f of F.filter(f => of(f) === i)) { const p = lines[lines.length - 1]; if (p && Math.abs(p.y - f.y) < f.H * .5) p.t += ' ' + f.t; else lines.push({ ...f }); }
        const gaps = lines.slice(1).map((l, k) => l.y - lines[k].y), usual = gaps.length ? gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length * .3)] : 0; return lines.map((l, k) => (k && gaps[k - 1] > usual * 1.35 ? '\n' : '') + l.t).join('\n'); }).join('\n\n'); }).join('\n\n');
    return { list, cards, text: P.map(L => L.filter(own).map(l => l.text).join('\n')).join('\n\n') };
  }

  // ---- what a column is ----
  const NAMES = {
    first: ['first name', 'member first name', 'insured first name', 'client first name', 'subscriber first name', 'policyholder first name', 'mbr first name', 'fname', 'first'],
    last: ['last name', 'member last name', 'insured last name', 'client last name', 'subscriber last name', 'policyholder last name', 'mbr last name', 'lname', 'surname', 'last'],
    client: ['member name', 'client name', 'insured name', 'name of insured', 'insureds name', 'policyholder name', 'policy holder name', 'subscriber name', 'customer name', 'enrollee name', 'beneficiary name', 'annuitant name', 'applicant name', 'owner name', 'mbr name',
      'group name', 'name group name', 'member', 'client', 'insured', 'primary insured', 'policyholder', 'policy holder', 'subscriber', 'customer', 'enrollee', 'beneficiary', 'annuitant', 'applicant', 'owner', 'full name', 'name'],
    policy: ['policy number', 'policy no', 'policy #', 'policy id', 'policy num', 'pol number', 'pol no', 'pol #', 'pol num', 'policy nbr', 'policynbr', 'policy', 'certificate number', 'certificate no', 'certificate', 'cert number', 'cert no', 'cert #', 'cert id', 'certificate #', 'contract number', 'contract no', 'member id', 'member number', 'member no', 'mbr id', 'umid', 'subscriber id',
      'subscriber number', 'enrollee id', 'humana id', 'account number', 'group number', 'application id', 'application number', 'confirmation number'],
    product: ['product name', 'plan name', 'product', 'plan', 'product description', 'plan description', 'product type', 'plan type', 'line of business', 'lob', 'coverage type', 'coverage', 'type of product', 'policy type', 'benefit'],
    carrier: ['carrier name', 'carrier', 'insurance company', 'insurance carrier', 'insurer', 'issuer', 'company name', 'company', 'payer', 'brand'],
    amount: ['commission amount', 'commission paid', 'commission payment', 'paid commission', 'net commission', 'total commission', 'commission earned', 'earned commission', 'current commission', 'agent commission', 'your commission', 'commission due', 'comm amount', 'comm amt', 'comm paid',
      'commission payable', 'payable commission', 'payable comm', 'net payable', 'net commissions', 'total due', 'net due', 'commissions', 'commission', 'comm', 'amount paid', 'paid amount', 'payment amount', 'net amount', 'net paid', 'net payment', 'total paid', 'payable', 'compensation', 'compensation amount', 'payment', 'amount', 'amt', 'total', 'paid'],
    kind: ['commission type', 'comm type', 'commission category', 'payment type', 'pay type', 'compensation type', 'earning type', 'earnings type', 'transaction type', 'trans type', 'tran type', 'trans desc', 'transaction description', 'activity type', 'entry type', 'new renewal', 'first year renewal', 'new or renewal', 'fyr renewal',
      'commission description', 'commission reason', 'payment reason', 'reason', 'activity', 'transaction', 'type', 'category', 'description', 'comments', 'comment', 'status'],
    paid: ['paid date', 'payment date', 'date paid', 'statement date', 'commission date', 'check date', 'pay date', 'pay period date', 'pay period', 'pay period end', 'eft date', 'deposit date', 'period ending', 'period end', 'period end date', 'process date', 'processed date', 'processing date',
      'posted date', 'post date', 'transaction date', 'activity date', 'commission period', 'commission month', 'date'],
    effective: ['effective date', 'eff date', 'policy effective date', 'policy eff date', 'coverage effective date', 'original effective date', 'plan effective date', 'effective', 'eff dt', 'issue date', 'policy date', 'start date', 'coverage start date', 'effdate'],
    premium: ['commissionable premium', 'premium amount', 'premium paid', 'paid premium', 'premium received', 'annual premium', 'monthly premium', 'modal premium', 'target premium', 'premium', 'prem', 'total premium received this month'],
    rate: ['commission rate', 'comm rate', 'commission %', 'comm %', 'commission percent', 'commission percentage', 'commission pct', 'comm pct', 'rate', 'percent', 'percentage', 'pct', '%'],
    private: ['dob', 'date of birth', 'birth date', 'birthdate', 'member dob', 'insured dob', 'ssn', 'social security number', 'medicare number', 'medicare id', 'mbi', 'hicn', 'mbi number', 'medicare beneficiary identifier'],
  };
  const FIELDS = ['client', 'first', 'last', 'policy', 'product', 'carrier', 'amount', 'kind', 'paid', 'effective', 'premium', 'rate'];
  const MEANS = new Map(); for (const f of Object.keys(NAMES)) NAMES[f].forEach((w, i) => { if (!MEANS.has(letters(w))) MEANS.set(letters(w), [f, i]); });
  // [the field, how good a match: 0 best], for a column's name as the company writes it
  function means(label) {
    const s = String(label == null ? '' : label).replace(/[_/]/g, ' ').replace(/\((?:\$|usd|mm\/dd\/yyyy)\)/gi, ' ').trim(), k = letters(s); if (!k || s.length > 60) return null;
    const hit = MEANS.get(k) || MEANS.get(k.replace(/#$/, 'number')) || MEANS.get(k.replace(/#/g, '')); if (hit) return hit;
    const t = ' ' + s.toLowerCase().replace(/[^a-z0-9#%]+/g, ' ') + ' ', has = re => re.test(t);
    if (has(/ (dob|birth|ssn|social security|mbi|hicn) /) || has(/ medicare (number|id|no|#) /)) return ['private', 0];
    if (has(/ (agent|broker|producer|writing|agency|npn|payee|upline) /) && !has(/ comm/)) return null;
    if (has(/ (rate|percent|percentage|pct|%) /)) return ['rate', 60];
    if (has(/ prem(ium)? /)) return ['premium', 60];
    if (has(/ (effective|eff) /)) return ['effective', 60];
    if (has(/ dates? /)) return has(/ (paid|pay|payment|statement|check|process|processed|deposit|period|commission) /) ? ['paid', 60] : null;
    if (has(/ comm(ission)?s? /)) return has(/ (type|category|code|reason|description|schedule|level) /) ? ['kind', 60] : ['amount', 60];
    if (has(/ (policy|pol|certificate|cert|contract) /) && has(/ (number|no|num|id|#) /)) return ['policy', 60];
    if (has(/ (member|insured|client|subscriber|customer|enrollee|policyholder) /) && has(/ name /)) return has(/ first /) ? ['first', 60] : has(/ last /) ? ['last', 60] : ['client', 60];
    if (has(/ (trans|tran|transaction|payment|pay|comp|compensation|earnings?) /) && has(/ (type|code|category|desc|description|reason) /)) return ['kind', 60];
    if (has(/ (plan|product) /)) return ['product', 60];
    return null;
  }

  // ---- companies and lines of business, in the words the rest of the app uses ----
  const COMPANIES = [[/united\s*of\s*omaha/i, 'United of Omaha'], [/mutual\s*of\s*omaha|omaha\s*(med|ins|supp)/i, 'Mutual of Omaha'], [/united\s*health|\buhc\b|\baarp\b|unitedhealthcare/i, 'UnitedHealthcare'], [/humana/i, 'Humana'], [/accendo/i, 'Accendo (Aetna)'],
    [/aetna|silverscript|continental\s*life|american\s*continental/i, 'Aetna'], [/well\s*care|centene/i, 'WellCare'], [/cigna|health\s*spring/i, 'Cigna'], [/anthem/i, 'Anthem'], [/devoted/i, 'Devoted'], [/kaiser/i, 'Kaiser'], [/\bscan\b(?!ned)/i, 'SCAN Health'], [/select\s*health/i, 'SelectHealth'],
    [/gerber/i, 'Gerber'], [/clear\s*spring/i, 'ClearSpring'], [/athene/i, 'Athene'], [/americo\b/i, 'Americo'], [/medico\b/i, 'Medico'], [/royal\s*neighbors/i, 'Royal Neighbors'], [/bankers\s*fidelity/i, 'Bankers Fidelity'], [/great\s*western/i, 'Great Western'], [/national\s*western/i, 'National Western'],
    [/guarantee\s*trust|\bgtl\b/i, 'GTL'], [/united\s*national\s*life/i, 'United National Life'], [/\bf\s*&\s*g\b|fidelity\s*(&|and)\s*guaranty/i, 'F&G Life'], [/monumental/i, 'Monumental'], [/\baig\b|corebridge/i, 'AIG'],
    [/alignment/i, 'Alignment'], [/zing\s*health/i, 'Zing Health'], [/blue\s*(cross|shield)|\bbcbs/i, 'Blue Cross Blue Shield'], [/molina/i, 'Molina'], [/highmark/i, 'Highmark'], [/transamerica/i, 'Transamerica'], [/foresters/i, 'Foresters'], [/physicians\s*mutual/i, 'Physicians Mutual']];
  function companyOf(s, known) { const t = clean(s, 60); if (!t) return ''; const hit = COMPANIES.find(c => c[0].test(t)); return hit ? hit[1] : known ? '' : /^[A-Z0-9 &.,'-]+$/.test(t) && t.length > 5 ? t.toLowerCase().replace(/(^|[\s&-])[a-z]/g, x => x.toUpperCase()) : t; }
  const LINES = [['MED ADV', 'Medicare Advantage'], ['MED SUPP', 'Med Supp'], ['PDP', 'Part D (PDP)'], ['HOSPITAL', 'Hospital / Supplemental'], ['DENTAL', 'Dental / Vision'], ['ANNUITY', 'Annuity'], ['LIFE', 'Life / Final Expense']];
  function lineOf(s) {
    const p = ' ' + String(s || '').toUpperCase() + ' ';
    if (/MED(ICARE)?\.?\s*SUPP|MEDSUPP|MEDIGAP|SUPPLEMENT\s*(INS|PLAN)|\bPLAN\s+[A-N]\b(?!\w)|\bHIGH\s*DED\w*\s+[FG]\b/.test(p)) return 'MED SUPP';
    if (/\bPDP\b|PART\s*D\b|PRESCRIPTION|\bS\d{4}\b|\bRX\b(?!.*(HMO|PPO))/.test(p) && !/\bMA-?PD\b|HMO|PPO/.test(p)) return 'PDP';
    if (/MED(ICARE)?\.?\s*ADV|\bMA-?PD\b|\bMA\b|\b[HR]\d{4}\b|\bHMO\b|HMO-|\bPPO\b|\bPFFS\b|\b[DCI]-?SNP\b|GOLD\s*PLUS|HUMANACHOICE/.test(p)) return 'MED ADV';
    if (/HOSP|INDEMNITY|RECOVERY|CANCER|HEART|STROKE|CRITICAL|ACCIDENT/.test(p)) return 'HOSPITAL';
    if (/DENTAL|VISION|HEARING|\bDVH\b/.test(p)) return 'DENTAL';
    if (/ANNUIT|\bMYGA\b|\bFIA\b|\bSPIA\b/.test(p)) return 'ANNUITY';
    if (/LIFE|FINAL\s*EXP|\bTERM\b|\bIUL\b|\bFE\b|BURIAL/.test(p)) return 'LIFE';
    return '';
  }
  const SUFFIX = /^(jr|sr|ii|iii|iv|v|md|phd)\.?$/i, PARTICLE = /^(van|von|de|del|della|der|den|di|da|la|le|st\.?|mc|mac|ter|ten|al|el|bin|san|santa)$/i;
  // the way the statements write a client: SAMPLE, JANE Q
  function nameOf(s, order) {
    let t = clean(s, 80).replace(/\s*,\s*/g, ', ').replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, ''); if (!t) return '';
    if (!t.includes(',')) {
      const w = t.split(' '), tail = w.length > 2 && SUFFIX.test(w[w.length - 1]) ? ' ' + w.pop() : '';
      if (w.length > 1) { if (order === 'last') t = w[0] + tail + ', ' + w.slice(1).join(' '); else { let i = w.length - 1; while (i > 1 && PARTICLE.test(w[i - 1])) i--; t = w.slice(i).join(' ') + tail + ', ' + w.slice(0, i).join(' '); } }
    }
    return t.toUpperCase().replace(/[.]/g, '').replace(/,\s*$/, '').trim();
  }
  const MBI = /^[1-9][AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d-?[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d-?[AC-HJKMNP-RT-Y]{2}\d{2}$/i, SSN = /^\d{3}-\d{2}-\d{4}$/;
  const isPrivate = s => MBI.test(String(s).trim()) || SSN.test(String(s).trim());

  // ---- which row names the columns, and which column is what ----
  function guess(rows, o) {
    o = o || {}; let best = null;
    rows.slice(0, 40).forEach((r, i) => {
      const seen = new Map(); r.forEach((c, j) => { if (typeof c === 'number' || moneyOf(c) != null || dayOf(c)) return; const m = means(c); if (m && (!seen.has(m[0]) || seen.get(m[0])[1] > m[1])) seen.set(m[0], [j, m[1]]); });
      const who = seen.has('client') || seen.has('last') || seen.has('policy'), score = [...seen.keys()].length + (seen.has('amount') ? 2 : 0) + (who ? 2 : 0);
      if (seen.size >= 2 && (!best || score > best.score)) best = { score, head: i, sure: seen.has('amount') && who };
    });
    const wide = rows.findIndex(r => r.filter(c => c !== '').length >= 3), head = best ? best.head : Math.max(0, wide), labels = [], n = Math.max(...rows.slice(head, head + 200).map(r => r.length), 0);
    for (let j = 0; j < n; j++) labels.push(clean((rows[head] || [])[j], 60));
    const body = rows.slice(head + 1).filter(r => r.filter(c => c !== '').length > 1).slice(0, 300), share = (j, f) => { const v = body.map(r => r[j]).filter(c => c !== '' && c != null); return v.length ? v.filter(f).length / v.length : 0; };
    const map = {}, take = {}, secret = new Set();
    labels.forEach((l, j) => {
      const m = means(l); if (!m) return; if (m[0] === 'private') { secret.add(j); return; }
      if (m[0] === 'amount' && share(j, c => moneyOf(c) != null) < .6) return; if ((m[0] === 'paid' || m[0] === 'effective') && share(j, c => dayOf(c)) < .6) return;
      if (m[0] === 'premium' && share(j, c => moneyOf(c) != null) < .6) return; if (m[0] !== 'amount' && m[0] !== 'rate' && m[0] !== 'premium' && !share(j, () => true)) return;
      if (m[0] === 'kind' && share(j, c => /[a-z]/i.test(String(c))) < .5) return;
      if (!(m[0] in take) || m[1] < take[m[0]]) { take[m[0]] = m[1]; map[m[0]] = j; }
    });
    if (map.client != null && map.last != null && map.first != null) delete map.client;
    if (map.client == null && map.first != null && map.last == null) { map.client = map.first; delete map.first; }
    if (map.policy != null && share(map.policy, isPrivate) > .2) delete map.policy;
    // "Jan 15, 2027" or the company's name above the list, or in the file's name
    const above = rows.slice(0, head).flat().filter(c => c !== '').map(c => String(c)), around = [...above, o.sheet || '', o.name || ''].join(' | ');
    const day = s => { const m = /(\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})(?!\d)|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|[A-Z][a-z]{2,8}\.?\s+\d{1,2},?\s+\d{4}|(?<!\d)20\d{6}(?!\d))/.exec(s); return m ? dayOf(m[1]) : null; };
    const said = above.find(c => /(paid|pay|check|statement|period|deposit)/i.test(c) && day(c)), paid = map.paid != null ? null : (said && day(said.replace(/^.*?(through|to|-)\s+(?=\S*\d)/i, ''))) || above.map(c => dayOf(c)).find(Boolean) || day(o.name || '') || null;
    const product = map.product == null ? '' : body.map(r => r[map.product]).join(' ').slice(0, 4000);
    return { head, labels, map, secret: [...secret], sure: !!(best && best.sure && map.amount != null), paid, carrier: map.carrier != null ? '' : companyOf(around, true) || companyOf(product, true),
      order: map.client != null && body.filter(r => /^\S+,?\s+\S/.test(String(r[map.client]))).length ? 'first' : '' };
  }

  // ---- the lines ----
  const BACK = /charge\s*-?\s*back|claw|recoup|recover|revers|retract|rapid|dis-?enrol|cancel|unearned|refund|lapse|terminat|take\s*back/i, EXTRA = /bonus|override|incentive|spiff|marketing|admin|\bhra\b|trip|1099|adjust/i,
    FIRST = /initial|first|\b1st\b|\bnew\b|advance|\bfy[cr]?\b|true\s*-?\s*up|new\s*business|issue/i, AGAIN = /renew|residual|trail|recur|as\s*-?\s*earned|level|subsequent|\b(2nd|3rd|[4-9]th|10th)\b|ongoing|\bry\b/i, TOTAL = /^\s*(grand\s+|sub\s*-?\s*|statement\s+|report\s+|page\s+)?total|^\s*(balance|amount)\s+(forward|due)|^\s*previous\s+balance|^\s*net\s+(pay|check)/i;
  const KIND_WORDS = { new: 'New business', residual: 'Residual', back: 'Chargeback', extra: 'Bonus' };
  function kindOf(words, amount, o) {
    const w = String(words || '');
    if (EXTRA.test(w) && !(AGAIN.test(w) || BACK.test(w))) return amount < 0 ? 'back' : 'extra';
    if (BACK.test(w)) return 'back';
    if (amount < 0) return AGAIN.test(w) ? 'residual' : 'back';
    if (AGAIN.test(w) && !/non-?renew/i.test(w)) return 'residual';
    if (FIRST.test(w)) return 'new';
    return o;
  }
  // set: { head, map, paid (one day for all), carrier, line, order: 'first' | 'last', kind: 'auto' | 'new' | 'residual', holder }
  // may: [[line, the other amount it could be]]. The one choice of those that makes up the gap; none, or several: none.
  function mend(may, gap) {
    const want = Math.round(gap * 100), d = may.map(([x, v]) => Math.round((v - x.amount) * 100)); if (!want || !may.length || may.length > 40) return [];
    let ways = new Map([[0, []]]); for (let i = 0; i < d.length; i++) { const next = new Map(ways); for (const [s, w] of ways) { const t = s + d[i]; next.set(t, next.has(t) ? null : w && [...w, i]); } if (next.size > 3e4) return []; ways = next; }
    return (ways.get(want) || []).map(i => may[i]);
  }
  // A picture misreads a letter here and there ("O" for "0"). Where the book has the same client or the same policy, the book's
  // own spelling is taken. book: [{ policy, client }]. Gives how many cells changed.
  function settle(rows, g, book) {
    const M = g.map, P = M.policy, C = M.client; if (P == null || P < 0) return 0; const plain = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), same = s => plain(s).replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6'), bag = s => plain(nameOf(clean(s, 80), g.order)).split('').sort().join('');
    const by = new Map(), who = new Map(); for (const b of book || []) { const k = same(b.policy); if (k.length < 6) continue; by.set(k, by.has(k) && by.get(k).policy !== b.policy ? null : b); const n = bag(b.client); if (!who.has(n)) who.set(n, []); who.get(n).push(b); }
    const near = (a, b, most) => { if (Math.abs(a.length - b.length) > most) return false; let p = 0, q = 0; while (p < a.length && a[p] === b[p]) p++; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++; return Math.max(a.length, b.length) - p - q <= most; };
    let n = 0; rows.forEach((r, i) => {
      if (i <= g.head || !r[P]) return; const k = same(r[P]), c = C != null && C >= 0 ? r[C] : ''; let hit = by.get(k) || null;
      if (!hit && c && k.length >= 6) { const s = (who.get(bag(c)) || []).filter(b => near(same(b.policy), k, 1)); if (new Set(s.map(b => b.policy)).size === 1) hit = s[0]; }
      if (!hit) return; if (plain(hit.policy) !== plain(r[P])) { r[P] = hit.policy; n++; }
      if (c && hit.client && bag(c) !== bag(hit.client) && near(plain(nameOf(clean(c, 80), g.order)), plain(hit.client), 2)) { r[C] = hit.client; n++; }
    });
    return n;
  }
  function build(rows, set) {
    const M = set.map || {}, at = (r, f) => (M[f] == null || M[f] < 0 ? '' : r[M[f]] == null ? '' : r[M[f]]), left = [], days = new Map(), paidOn = new Map(); let own = null, total = 0;
    const leave = (i, why, r) => left.push({ line: i + 1, why, text: clean(r.filter(c => c !== '').slice(0, 4).join(' \u00b7 '), 90) });
    const items = [], where = new Map(), unsure = new Map(); let loose = 0;
    rows.forEach((r, i) => {
      if (i <= set.head || !r.some(c => c !== '')) return;
      const amount = moneyOf(at(r, 'amount')), pol0 = clean(at(r, 'policy'), 40), secret = isPrivate(pol0), policy = secret ? '' : pol0.toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9-]/g, '');
      const who = M.last != null && M.last >= 0 ? [clean(at(r, 'last'), 50), clean(at(r, 'first'), 50)].filter(Boolean).join(', ') : clean(at(r, 'client'), 80), words = clean(at(r, 'kind'), 80);
      const first = r.find(c => c !== ''), sum = r.find(c => typeof c === 'string' && TOTAL.test(c));
      if (sum !== undefined && (!policy || !who || TOTAL.test(who) || TOTAL.test(pol0))) { if (amount != null && /grand|statement|report|^\s*total/i.test(sum)) own = amount; if (amount != null) leave(i, 'a total', r); return; }
      if (letters(at(r, 'amount')) && means(at(r, 'amount')) && amount == null && letters(at(r, 'amount')) === letters((rows[set.head] || [])[M.amount])) return;   // the column names again, on the next page
      if (amount == null) { if (r.filter(c => c !== '').length > 1) leave(i, 'no amount', r); return; }
      if (!amount) { leave(i, 'an amount of 0', r); return; }
      if (!policy && !who && !words && typeof first !== 'string') { leave(i, 'no client or policy', r); return; }
      const day = (M.paid != null && M.paid >= 0 ? dayOf(at(r, 'paid')) : null) || set.paid || null; if (!day) { leave(i, 'no pay date', r); return; }
      if (items.length >= MAX_ITEMS) { leave(i, 'more lines than one list can have', r); return; }
      const product = clean(at(r, 'product'), 80), carrier = companyOf(at(r, 'carrier')) || set.carrier || companyOf(product, true) || 'Other', client = nameOf(who, set.order); if (who && !who.includes(',') && /\s/.test(who)) loose++;
      items.push({ i, day, amount, policy, client, words, product, carrier, eff: dayOf(at(r, 'effective')), premium: moneyOf(at(r, 'premium')), rate: moneyOf(String(at(r, 'rate')).replace('%', '')), line: lineOf(product) || lineOf(words) || set.line || '' });
    });
    // some lists write a chargeback without its minus: when not one of them has it, and the list's own total agrees or says nothing
    const backs = items.filter(x => /charge\s*-?\s*back|claw|recoup|take\s*back/i.test(x.words) && !/revers|return|credit|restor/i.test(x.words)), all = items.reduce((t, x) => t + x.amount, 0), off = backs.reduce((t, x) => t + x.amount, 0);
    const flip = backs.length && backs.every(x => x.amount > 0) && (own == null || Math.abs(all - 2 * off - own) < Math.abs(all - own)); if (flip) for (const x of backs) x.amount = -x.amount;
    // some of them have it and some don't, or a picture was read two ways: the one choice that comes to the list's own total
    const two = new Map(set.doubt || []), may = flip || own == null ? [] : backs.filter(x => x.amount > 0).map(x => [x, -x.amount]).concat(items.filter(x => two.has(x.amount)).map(x => [x, two.get(x.amount)])), put = mend(may, own - all), bare = put.filter(([x, v]) => v === -x.amount); for (const [x, v] of put) { x.was = x.amount; x.amount = v; }
    const ask = { line: 0, kind: 0, name: loose, back: flip ? backs.length : bare.length };   // lines that need a word from the person: no line of business, no kind, a name that could be either way round
    // no words on what a payment is: a policy's first one, near its start, is new business; the ones after are residual
    items.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.i - b.i));
    const idOf = it => it.policy || (it.client ? ((it.carrier.match(/[A-Za-z]/g) || []).slice(0, 3).join('') + '-' + it.client.replace(/[^A-Z]/g, '').slice(0, 14) + (it.line ? '-' + it.line.replace(/[^A-Z]/g, '').slice(0, 5) : '')).toUpperCase() : '');
    for (const it of items) {
      const id = idOf(it), before = paidOn.get(id) || 0, near = it.eff ? (Date.parse(it.day) - Date.parse(it.eff)) / 864e5 : null;
      const auto = set.kind === 'new' ? 'new' : set.kind === 'residual' ? 'residual' : near != null && near > -75 && near < 150 && !before ? 'new' : 'residual', k = kindOf(it.words, it.amount, auto);
      if (k !== 'extra') { if (!lineOf(it.product) && !lineOf(it.words)) ask.line++; if (it.amount > 0 && !kindOf(it.words, 1, '')) ask.kind++; }
      if (k !== 'back') paidOn.set(id, before + 1);
      const section = k === 'new' ? 'advances' : k === 'back' ? 'chargebacks' : 'commission', a = round2(it.amount); total += a;
      const line = { section, policy: k === 'extra' ? '' : id, client: k === 'extra' ? clean(/bonus|override|trip|1099|adjust/i.test(it.words) ? it.words : it.words + ' bonus', 60).toUpperCase() : it.client, product: k === 'extra' ? 'MISC' : clean([it.line, it.product.toUpperCase()].filter(Boolean).join(' '), 90) || 'PRODUCT NOT SAID',
        carrier: it.carrier, premium: it.premium == null ? 0 : round2(Math.abs(it.premium)), comm_pct: it.rate == null || !(it.rate > 0) ? null : round2(it.rate < 1.5 && it.rate % 1 ? it.rate * 100 : it.rate), payable: a, agents: [] };
      where.set(line, it.i); if (two.has(it.amount) && it.was == null) unsure.set(it.i, two.get(it.amount)); if (!days.has(it.day)) days.set(it.day, []); days.get(it.day).push(line);
    }
    const from = clean(set.carrier || [...new Set(items.map(x => x.carrier))].filter(c => c !== 'Other').slice(0, 2).join(' and ') || 'A list', 60);
    const statements = [...days.entries()].map(([d, list]) => record({ date: d, items: list, holder: clean(set.holder, 60) || null, sheet: from }));
    return { statements, left, total: round2(total), own, lines: items.length, ask, where, unsure };
  }
  // the record parser.js makes from a statement, with nothing on it but what a list can say
  function record(o) {
    const sum = s => round2(o.items.filter(i => i.section === s).reduce((t, i) => t + i.payable, 0)), net = round2(o.items.reduce((t, i) => t + i.payable, 0));
    return { file: '', holder: o.holder || null, date: o.date, year: Number(o.date.slice(0, 4)), pending: false, paid: net >= 0, no_pay_reason: net < 0 ? 'chargebacks' : null, pay_period_net: net,
      advances_total: sum('advances'), residual_total: sum('commission'), chargebacks_total: sum('chargebacks'), pending_total: 0, ytd_advances: null, ytd_commission: null, ytd_chargebacks: null, ytd_total: null, items: o.items, sheet: o.sheet };
  }

  // ---- a page with words on it: a PDF, a scan or a photo ----
  // laid(pages) -> the tables on them as sheets, the one with the payments first, the way open() gives a spreadsheet.
  // pages: [{ words: [{ t, x0, x1, y0, y1 }], slope, photo }], y downwards; slope: a photo's tilt; photo: read by the
  // reader, which takes an O for a 0. o.people: a list of clients with no pay in it, whose lines have a number or a day. Nothing in a PDF says what a column is, so: the line of words that name columns is
  // looked for, a column ends where the fewest lines are cut through, a wrapped name goes back to its line, and a heading
  // such as "Renewals" or "Humana" above some lines becomes a column of theirs.
  const CENTS = /^[-(]{0,2}\$?\s?[-(]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?-?(?:\s?CR)?$/i, DAY = /^(?:\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|\d{1,2}-[A-Z][a-z]{2}-\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2}, ?\d{4})$/i;
  const SUM = /\b(?:sub\s*-?\s*)?totals?\b|^\s*(?:balance|amount)\s+(?:forward|due)|\bprevious\s+balance|^\s*net\s+(?:pay|check)/i, SAYPAY = /(paid|pay|check|statement|period|deposit|eft)/i;
  const ownCell = t => CENTS.test(t) || DAY.test(t) && !!dayOf(t), across = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), mid = l => l.slice().sort((a, b) => a - b)[l.length >> 1] || 0;
  const DATED = /(\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})(?!\d)|\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2,8}\.?\s+\d{1,2},?\s+\d{4})/;
  const join = (a, b) => (!a ? b : !b ? a : /[A-Za-z0-9]-$/.test(a) ? a + b : a + ' ' + b);
  // pdf.js' pieces of text as words on a page: turn is the page's own [a b c d e f], so a page lying on its side stands up
  function pageOf(items, turn) {
    const words = [], [a, b, c, d, e, f] = turn || [1, 0, 0, -1, 0, 0], k = Math.hypot(a, b);
    for (const i of items || []) {
      const m = i.transform, t = String(i.str || '').replace(/\0/g, ''); if (!m || !t.trim()) continue;
      const x = a * m[4] + c * m[5] + e, y = b * m[4] + d * m[5] + f, dx = a * m[0] + c * m[1], dy = b * m[0] + d * m[1], n = Math.hypot(dx, dy) || 1, h = Math.hypot(m[2], m[3]) * k || 1, w = (i.width || 0) * k;
      words.push({ t, font: i.fontName, x, y, ux: dx / n, uy: dy / n, h, w });
    }
    const side = words.filter(w => Math.abs(w.uy) > .7).length > words.length / 2, up = side && mid(words.filter(w => Math.abs(w.uy) > .7).map(w => w.uy)) < 0;   // a table printed sideways on an upright page
    const out = words.filter(w => (side ? Math.abs(w.uy) > .7 : w.ux > .7)).map(w => { const [x, y] = side ? (up ? [-w.y, w.x] : [w.y, -w.x]) : [w.x, w.y]; return { t: w.t, font: w.font, x0: x, x1: x + w.w, y0: y - w.h, y1: y }; });
    // bold made by printing a word twice, a hair apart, is one word; and a font that doesn't say how wide it is may not reach over the next piece
    const rows = new Map(); for (const w of out) { const r = Math.round(w.y1 / 2); if (!rows.has(r)) rows.set(r, []); rows.get(r).push(w); }
    for (const l of rows.values()) { l.sort((p, q) => p.x0 - q.x0); for (let i = 0; i + 1 < l.length; i++) { const p = l[i], q = l[i + 1]; if (p.t === q.t && q.x0 - p.x0 < Math.min(1.5, (p.y1 - p.y0) * .2)) { p.twin = true; continue; } if (p.x1 > q.x0 + (p.y1 - p.y0) * .3 && q.x0 - p.x0 > (p.x1 - p.x0) * .2) p.x1 = q.x0 - (p.y1 - p.y0) * .6; } }
    return { words: out.filter(w => !w.twin) };
  }
  const broad = c => (/[iljtfrI.,:;'|!()\[\] \/-]/.test(c) ? .31 : /[mwMW@%]/.test(c) ? .86 : /[A-Z&#]/.test(c) ? .68 : .55);   // how wide a letter is, near enough
  const TEL = /(?:^|\D)\(?\d{3}\)?[-. ]{0,2}\d{3}[-. ]?\d{4}(?!\d)/;
  // people: a list of clients, where a row is known by a day or a number; 'phones': of people to call, by their number
  function linesOf(page, people) {
    // some fonts give every space twice: two are then one, and no gap between columns
    const P0 = page.words || [], two = P0.filter(w => /\S {2}\S/.test(w.t)).length; if (two > 3 && P0.filter(w => /\S (?:\S| {2,})/.test(w.t)).length < two * .1) page = { ...page, words: P0.map(w => ({ ...w, t: String(w.t).replace(/ {2}/g, ' ') })) };
    const W = [], tilt = page.slope || 0;
    const em = (page.words || []).filter(w => String(w.t).trim().length > 3).map(w => (w.x1 - w.x0) / String(w.t).length / Math.max(1, w.y1 - w.y0)), m0 = mid(em), typed = !page.photo && em.length > 5 && m0 > .5 && m0 < .7 && em.filter(x => Math.abs(x - m0) < .012).length > em.length * .8;   // every letter as wide as the next: a typewriter's print, where a space is as wide as they are
    let src = 0; for (const w of page.words || []) { src++;
      let t = String(w.t == null ? '' : w.t).replace(/[\u00a0\u202f\t]/g, ' '); if (!t.trim()) continue;
      if (page.photo) {   // specks and bits of ruled lines read as letters, an O for a 0, a comma for the point
        t = t.trim().replace(/^[\u2018\u2019\u201c\u201d'"`|[\]{}_~=\u2014]+(?=[\w$(-])/, '').replace(/(\w|\))[\u2018\u201c\u201d"`|[\]{}_~=]+$/, '$1')
          .replace(/^[!;:.,\\/Il1]*(\(\$?\d[\d,]*\.\d{2}\))\S{1,2}$/, '$1').replace(/^[!;:]?([-$]{0,2}\d[\d,]*\.\d{2}-?)[!;:\\/'\u2019.,]{0,2}$/, '$1');   // "(247.20)!": the line beside it
        if (!/[A-Za-z0-9]/.test(t) && !/^[-()#%&$]$/.test(t) || /^[ijl]$/.test(t)) continue;
        if (/\d/.test(t) && /^[-($\dOolI|,.)]+$/.test(t)) t = t.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/,(?=\d{2}[-)]*$)/, '.');
      }
      // a PDF gives "01/15/2027 Renewal" as one piece when two cells stand close: it is taken by the word, each where its letters put it
      const even = typed || page.photo || /\S {2,}\S/.test(t), at = [0]; for (const c of [...t].length === t.length ? t : t.split('')) at.push(at[at.length - 1] + (even ? c.length : broad(c) * c.length)); const u = (w.x1 - w.x0) / at[at.length - 1], h = Math.max(1, w.y1 - w.y0), y = (w.y0 + w.y1) / 2 - tilt * (w.x0 + w.x1) / 2;
      for (const m of t.matchAll(/\S+/g)) if (!/^[$|_.\u2022-]+$/.test(m[0]) || m[0] === '-') W.push({ t: m[0], x0: w.x0 + u * at[m.index], x1: w.x0 + u * at[m.index + m[0].length], y, h, src, font: w.font });
    }
    const wide = new Set((page.words || []).map((w, i) => (/\S {2,}\S/.test(w.t) ? i + 1 : 0)));   // a line of a printed report: one piece, its columns set apart by spaces
    W.sort((a, b) => a.y - b.y); const H = mid(W.map(w => w.h)), lines = [];
    for (const w of W) { let at = null; for (let i = lines.length - 1; i >= 0 && i > lines.length - 6; i--) { const d = Math.abs(lines[i].y - w.y); if (d < H * .5 && (!at || d < Math.abs(at.y - w.y))) at = lines[i]; } if (at) { at.w.push(w); at.y += (w.y - at.y) / at.w.length; } else lines.push({ y: w.y, w: [w] }); }
    return lines.sort((a, b) => a.y - b.y).map(l => {
      const f = [], H = mid(l.w.map(w => w.h)); l.w.sort((a, b) => a.x0 - b.x0);
      for (let i = 0; i + 2 < l.w.length; i++) { const [a, b, c] = l.w.slice(i, i + 3), t = `${a.t} ${b.t} ${c.t}`; if (/^[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}$/i.test(t) && dayOf(t) && c.x0 - a.x1 < H * 4) l.w.splice(i, 3, { ...a, t, x1: c.x1 }); }   // "Jan 15, 2027" is one day, not three words
      for (const w of l.w) {
        const a = f[f.length - 1], gap = a ? w.x0 - a.x1 : 0, near = a && (gap < H * (typed ? .8 : page.photo ? .72 : .4) || a.p[a.p.length - 1].src === w.src && !wide.has(w.src));
        if (near && (/^[-(]$/.test(a.t) || w.t === ')' || w.t === '-' && CENTS.test(a.t) || !ownCell(a.t) && !ownCell(w.t) || gap < H * .1)) { a.t += (gap < H * .12 || /^[-(]$/.test(a.t) || w.t === ')' ? '' : ' ') + w.t; a.x1 = Math.max(a.x1, w.x1); a.p.push(w); }
        else f.push({ t: w.t, x0: w.x0, x1: w.x1, p: [w] });
      }
      // print on paper stands wider than a reader's boxes say: "Insured" and "Name" are one heading, not two
      if (page.photo) for (let i = 0; i + 1 < f.length; i++) { const a = f[i], b = f[i + 1]; const gap = b.x0 - a.x1; if (gap < H * 1.5 && wordy(a) && wordy(b) && rank(a.t + ' ' + b.t) < 60 && (gap < H * 1.25 || !(rank(a.t) < 60 && rank(b.t) < 60 && means(a.t)[0] !== means(b.t)[0]))) { f.splice(i, 2, { t: a.t + ' ' + b.t, x0: a.x0, x1: b.x1, p: [...a.p, ...b.p] }); i--; } }
      const g = f.filter(x => x.t !== '-'); return { y: l.y, H, f: g, text: g.map(x => x.t).join(' '), cents: people === 'phones' ? g.some(x => TEL.test(x.t)) : g.some(x => CENTS.test(x.t) || people && (DAY.test(x.t) || /^[A-Z]{0,4}-?\d{5,}[A-Z0-9-]*$/i.test(x.t))) };
    }).filter(l => l.f.length);
  }
  const wordy = f => !ownCell(f.t) && !/\d{3}/.test(f.t) && f.t.length <= 45 && /[a-z#%$]/i.test(f.t);
  const rank = t => { const m = means(t); return m ? m[1] : 999; };
  // a whole line of names can come as one piece: taken apart when nearly all of its words are names of columns
  const apart = l => { if (l.apart) return l.apart; const f = l.f.flatMap(x => { if (x.p.length < 3 || !wordy({ ...x, t: x.p[0].t }) || /\d{3}/.test(x.t)) return [x]; const S = segments(x.p, () => 0), known = S.filter(q => rank(q.t) < 60); return known.reduce((n, q) => n + q.p.length, 0) >= x.p.length * .6 && new Set(known.map(q => means(q.t)[0])).size > 1 ? S : [x]; }); return (l.apart = f.length > l.f.length ? { ...l, f } : l); };
  let folk = false; const FOLK = /^(?:(?:primary|home|cell|mobile|best|daytime|evening|contact|main)? ?(?:phone|telephone|tel|cell|mobile)(?: ?(?:number|no\.?|#|\d))?|(?:home|street|mailing|full)? ?address(?: ?(?:line)? ?\d)?|street|city|town|zip(?: ?code)?|e-?mail(?: address)?|notes?|comments?|interest(?:ed in)?|product interest)$/i;   // columns of a list of people
  const namesCols = l0 => { const l = apart(l0); if (l.f.length < 2 || l.f.filter(wordy).length < l.f.length * .8) return 0; const k = new Set(l.f.map(f => (means(f.t) || [''])[0]).filter(Boolean)); if (folk) for (const f of l.f) if (FOLK.test(f.t)) k.add(f.t); return k.size >= 2 && ['amount', 'policy', 'client', 'last', 'premium'].some(x => k.has(x)) ? k.size : 0; };
  // A column's name from the words on up to three lines: of what stands above, on and under its line, the part that is a name.
  const say = l => l.slice().sort((a, b) => a.x0 - b.x0).map(w => w.t).join(' ');
  function named(c) { const u = say(c.up), d = say(c.down), m = say(c.p); c.t = [join(join(u, m), d), join(u, m), join(m, d), m].filter(Boolean).sort((a, b) => Math.min(rank(a), 60) - Math.min(rank(b), 60) || b.length - a.length)[0] || join(u, d); const all = [...c.p, ...c.up, ...c.down]; c.x0 = Math.min(...all.map(w => w.x0)); c.x1 = Math.max(...all.map(w => w.x1)); return c; }
  function stack(lines) {
    const base = lines.reduce((a, b) => (b.f.length > a.f.length ? b : a)), at = lines.indexOf(base), cols = base.f.map(f => ({ x0: f.x0, x1: f.x1, p: f.p, up: [], down: [] }));
    lines.forEach((l, k) => { if (k === at) return; for (const f of l.f) for (const w of f.p) { let on = cols.filter(c => across(c, w) > 0).sort((a, b) => across(b, w) - across(a, w))[0]; if (!on) { on = cols.find(c => c.of === f) || (cols.push({ x0: w.x0, x1: w.x1, p: [], up: [], down: [], of: f }), cols[cols.length - 1]); on.x0 = Math.min(on.x0, w.x0); on.x1 = Math.max(on.x1, w.x1); } if (on.of && (on.line == null || on.line === k)) { on.line = k; on.p.push(w); } else on[k < at && !on.of ? 'up' : 'down'].push(w); } });
    return cols.map(named).sort((a, b) => a.x0 - b.x0);
  }
  const known = cols => { const k = cols.filter(c => rank(c.t) < 60); return new Set(k.map(c => means(c.t)[0])).size + k.length / 100; };   // names it knows, each kind once: "Payment" twice is worse than "Payment type" and "Payment"
  // the lines that name the columns, two or three under each other when the names are long: { from, to, cols }
  function headAt(L, i) {
    let from = i, to = i, lines = [apart(L[i])], cols = stack(lines); const label = l => l.f.every(wordy), close = (a, b) => Math.abs(a.y - b.y) < Math.max(a.H, b.H) * 1.75;
    const more = (l, up) => { const a = apart(l), next = up ? [a, ...lines] : [...lines, a], c = stack(next), was = known(cols), now = known(c), W = a.f.flatMap(f => f.p), on = W.filter(w => cols.some(c => across(c, w) > 0)).length; return now > was || a.f.length > 1 && now >= was - .02 && on >= W.length * .6 ? { lines: next, cols: c } : null; };
    while (to + 1 < L.length && to - i < 2 && label(L[to + 1]) && close(L[to], L[to + 1])) { const m = more(L[to + 1]); if (!m) break; ({ lines, cols } = m); to++; }
    while (from > 0 && i - from < 2 && label(L[from - 1]) && close(L[from], L[from - 1])) { const m = more(L[from - 1], true); if (!m) break; ({ lines, cols } = m); from--; }
    if (from === i && to === i && L[i - 1] && L[i + 1] && [i - 1, i + 1].every(k => label(L[k]) && close(L[i], L[k]))) { const c = stack([apart(L[i - 1]), ...lines, apart(L[i + 1])]); if (known(c) > known(cols)) { cols = c; from--; to++; } }   // "Policy" above the line and "Number" under it, with nothing between them
    return { from, to, cols };
  }
  // where a column ends: between two names, the place the fewest lines are cut through, and of those the widest
  function cutsOf(cols, lines) {
    const out = []; let F = []; const take = lines.length > 1200 ? lines.filter((l, i) => i % Math.ceil(lines.length / 1200) === 0) : lines; take.forEach((l, r) => l.f.forEach(f => F.push({ x0: f.x0 - l.dx, x1: f.x1 - l.dx, r, p: f.p.map(w => [w.x0 - l.dx, w.x1 - l.dx]) }))); const rows = Math.max(1, take.length);
    for (let i = 0; i + 1 < cols.length; i++) {
      const A = cols[i], B = cols[i + 1], lo = A.x0 + 1, hi = Math.max(lo + 1, B.x1 - 1), G = F.filter(f => f.x1 > lo && f.x0 < hi), at = [...new Set([lo, hi, A.x1, B.x0, ...G.flatMap(f => [f.x0, f.x1])])].filter(x => x >= lo && x <= hi).sort((a, b) => a - b), spans = [];
      for (let k = 0; k + 1 < at.length; k++) { const x = (at[k] + at[k + 1]) / 2; if (at[k + 1] - at[k] < .01) continue; const cost = G.reduce((n, f) => n + (f.x0 < x && f.x1 > x ? (f.p.some(w => w[0] < x && w[1] > x) ? 1 : .4) : 0), 0) + (x < A.x1 || x > B.x0 ? rows * .8 : 0), last = spans[spans.length - 1]; if (last && last.cost === cost) last.b = at[k + 1]; else spans.push({ a: at[k], b: at[k + 1], cost }); }
      if (!spans.length) { out.push({ x: (A.x1 + B.x0) / 2 }); continue; }
      const least = Math.min(...spans.map(s => s.cost)), ok = spans.filter(s => s.cost <= least + rows * .02 && s.b - s.a > .5), from = ok.length ? ok : spans.filter(s => s.cost === least), wide = Math.max(...from.map(s => s.b - s.a)), best = least > rows * .05 ? from.filter(s => s.b - s.a >= wide * .7).reduce((a, b) => (Math.abs(b.b - B.x0) < Math.abs(a.b - B.x0) ? b : a)) : from.find(s => s.b - s.a === wide);   // when every gap is only the space between two words: the one before the next name
      const holes = ok.filter(s => s.cost <= rows * .03);   // two gaps with something between them in many lines: a column nobody named
      const first = holes[0], end = holes[holes.length - 1]; if (holes.length > 1) { const between = { x0: first.b, x1: end.a }, has = new Set(F.filter(f => f.x0 >= between.x0 - .5 && f.x1 <= between.x1 + .5).map(f => f.r)).size; if (has >= rows * .25 && between.x0 >= A.x1 - 1 && between.x1 <= B.x0 + 1) { out.push({ x: (first.a + first.b) / 2, blank: between }, { x: (end.a + end.b) / 2 }); continue; } }
      out.push({ x: (best.a + best.b) / 2 });
    }
    return out;
  }
  // Names that stand close to each other read as one. W: the words; cost(k): what speaks against a column ending before word k
  // (Infinity: not there). The split that makes the most of them a name this file knows.
  const SIDE = /^(?:state|st|writing agent|agent|agent name|agent id|mbi|split|months?|mode|lob|status|level|region|county|term|term date)$/i;   // names of columns this file has no use for, but knows as names
  function segments(W, cost) {
    const text = (a, b) => W.slice(a, b).map(w => w.t).join(' '), worth = (a, b) => { const r = rank(text(a, b)); return r < 60 ? 3 : r < 999 || SIDE.test(text(a, b)) ? 1.5 : 0; }, best = [{ v: 0, at: 0 }];
    for (let b = 1; b <= W.length; b++) { best[b] = { v: -Infinity }; for (let a = Math.max(0, b - 7); a < b; a++) { const c = a ? 1 + cost(a) + (rank(text(a - 1, a + 1)) < 60 ? 3 : 0) : 0, v = best[a].v - c + worth(a, b); if (v > best[b].v + 1e-9) best[b] = { v, at: a }; } }
    const out = []; for (let b = W.length; b > 0; b = best[b].at) { const a = best[b].at, p = W.slice(a, b); out.unshift({ t: text(a, b), x0: p[0].x0, x1: p[p.length - 1].x1, p }); } return out;
  }
  function splitNames(cols, lines) {
    const out = [], n = Math.max(1, lines.length), W = lines.map(l => l.f.flatMap(f => f.p.map(w => [w.x0 - l.dx, w.x1 - l.dx])));
    for (const c of cols) {
      if (c.p.length < 2 || rank(c.t) < 60 && c.t.includes(say(c.p))) { out.push(c); continue; }
      const S = segments(c.p, k => {
        const a = c.p[k - 1], b = c.p[k], x = (a.x1 + b.x0) / 2, cut = W.filter(l => l.some(w => w[0] < x - 2 && w[1] > x + 2)).length / n, sides = Math.min(W.filter(l => l.some(w => w[1] <= x + 2 && w[1] > c.x0 - 2)).length, W.filter(l => l.some(w => w[0] >= x - 2 && w[0] < c.x1 + 2)).length) / n;
        return sides < .4 ? Infinity : cut * 5 - (cut < .05 && n > 2 ? 1.2 : 0);
      });
      if (S.length < 2) { out.push(c); continue; }
      const parts = S.map(q => ({ x0: q.x0, x1: q.x1, p: q.p, up: [], down: [] })); for (const k of ['up', 'down']) for (const w of c[k]) parts.slice().sort((a, b) => across(b, w) - across(a, w))[0][k].push(w);
      out.push(...parts.map(named));
    }
    return out;
  }
  const headingSays = t => { const s = t.replace(/\s*\(?\bcont(?:inued|'d|\.)?\)?\s*$/i, ''), d = DATED.exec(s), day = d && SAYPAY.test(s) ? dayOf(d[1]) : null, kind = kindOf(s, 1, ''); return { kind: kind ? s : '', line: lineOf(s) ? s : '', carrier: companyOf(s, true), day, any: !!(kind || lineOf(s) || companyOf(s, true) || day || SUM.test(s) || /:\s*$/.test(s)) }; };
  function laid(pages, o) {
    const people = folk = (o && o.people) || false, P = pages.slice(0, 200).map(p => linesOf(p, people)), tables = new Map(), out = [], note = (l, above) => { const c = [l.text]; for (const f of l.f) { if (!dayOf(f.t) && !DATED.test(f.t)) continue; const up = above && above.f.find(a => across(a, f) > 0); if (up && SAYPAY.test(up.t)) c.push(up.t + ' ' + f.t); } return c; };
    // what stands at the same place on two pages is the page's own, not a line of the list
    const same = l => l.text.replace(/\d+/g, '0'), seen = new Map(); P.forEach((L, p) => L.forEach(l => { if (l.cents) return; const k = same(l) + '@' + Math.round(l.y / (l.H * 2)); (seen.get(k) || seen.set(k, new Set()).get(k)).add(p); }));
    const page = l => !l.cents && (seen.get(same(l) + '@' + Math.round(l.y / (l.H * 2))) || { size: 0 }).size > 1;
    let T = null; const before = [], dates = [];
    P.forEach((L, p) => {
      const money = L.filter(l => l.cents && l.f.length > 1), out = l => !money.length || l.y < money[0].y && T == null || l.y < money[0].y - l.H * 4 || l.y > money[money.length - 1].y + l.H * 2.2; let skip = -1, dx = 0; const heads = new Map();
      for (let i = 0; i < L.length; i++) if (!heads.has(i) && i > skip && namesCols(L[i])) { const h = headAt(L, i); for (let k = h.from; k <= h.to; k++) heads.set(k, h); skip = h.to; }
      for (let i = 0; i < L.length; i++) {
        const l = L[i], h = heads.get(i);
        if (h) { const key = layout(h.cols.map(c => c.t)); T = tables.get(key); if (!T) { T = { cols: h.cols, body: [], title: i && !L[i - 1].cents ? L[i - 1].text : '', p }; tables.set(key, T); } dx = T.cols.length === h.cols.length ? mid(h.cols.map((c, k) => c.x0 - T.cols[k].x0)) : 0; T.fresh = true; i = h.to; continue; }
        const says = people === 'phones' ? {} : headingSays(l.text); if (says.day && !l.cents) dates.push(says.day); const pair = note(l, L[i - 1]);
        if (!T) { before.push(pair); continue; }
        if (page(l) && out(l)) { if (says.day || says.carrier) before.push(pair); if (says.day) T.body.push({ ...l, dx, p, says: { day: says.day }, head: true }); continue; }
        T.body.push({ ...l, dx, p, says });
      }
    });
    for (const T of tables.values()) {
      const real = T.body.filter(l => l.cents && l.f.length > 1); if (!real.length) continue;
      const cutBy = people === 'phones' ? T.body : real; T.cols = splitNames(T.cols, cutBy); const cuts = cutsOf(T.cols, cutBy), edge = cuts.map(c => c.x); let named = 0;
      T.labels = [T.cols[0].t]; for (const c of cuts) T.labels.push(c.blank ? '' : T.cols[++named].t);   // a column nobody named has no name here either
      // the name stands over the middle of its column and its words at the side: the column without a name beside an empty one is that one
      for (let c = 0; c < T.labels.length; c++) { if (T.labels[c]) continue; const full = k => real.filter(l => l.f.some(f => { const x = (f.x0 + f.x1) / 2 - l.dx; return x > (k ? edge[k - 1] : -Infinity) && x < (k < edge.length ? edge[k] : Infinity); })).length / real.length, to = [c + 1, c - 1].find(k => T.labels[k] && full(k) < .1); if (to == null) continue; edge.splice(Math.min(c, to), 1); T.labels.splice(c, 1); c--; }
      // money beyond the last name, in most lines next to the last column's own: a column whose name could not be read
      { const end = edge.length ? edge[edge.length - 1] : -Infinity, two = real.filter(l => l.cents).map(l => l.f.flatMap(f => f.p.filter(w => CENTS.test(w.t))).filter(w => w.x0 - l.dx > end).map(w => [w.x0 - l.dx, w.x1 - l.dx])), M = two.filter(m => m.length); if (M.length > 2 && M.filter(m => m.length === 2).length > M.length * .6) { const D = M.filter(m => m.length === 2), a = Math.max(...D.map(m => m[0][1])), b = Math.min(...D.map(m => m[1][0])); if (b > a) { edge.push((a + b) / 2); T.labels.push(''); } } }
      const N = T.labels.length, colOf = (a, b) => { let best = 0, most = -1; for (let c = 0; c < N; c++) { const o = Math.min(b, c < N - 1 ? edge[c] : Infinity) - Math.max(a, c ? edge[c - 1] : -Infinity); if (o > most) { most = o; best = c; } } return best; };
      const rows = []; let sec = { kind: '', line: '', carrier: '', day: '' }, last = null, wait = []; const extra = { kind: 0, line: 0, carrier: 0, day: 0 }, has = f => T.labels.some(t => (means(t) || [])[0] === f);
      const cellsOf = l => { const r = Array(N).fill(''); for (const f of l.f) { const a = f.x0 - l.dx, b = f.x1 - l.dx, over = edge.filter(x => x > a + 1 && x < b - 1).length; for (const q of over && f.p.length > 1 ? f.p : [f]) { const c = colOf(q.x0 - l.dx, q.x1 - l.dx); r[c] = join(r[c], q.t); } } if (pol > 0) { const m = /^((?:[A-Z][A-Za-z.]? )+)(\S*\d{3}\S*)$/.exec(r[pol]); if (m && /[a-z]$/i.test(r[pol - 1])) { r[pol - 1] += ' ' + m[1].trim(); r[pol] = m[2]; } } return r; };   // the middle initial of a long name, in the next column by a hair
      const B = T.body, pol = T.labels.findIndex(t => (means(t) || [])[0] === 'policy'), who = T.labels.map((t, i) => [(means(t) || [])[0], i]).filter(x => x[0] === 'client' || x[0] === 'last').map(x => x[1])[0];
      const row = (l, r) => ({ r, l, sec: { ...sec } });
      // a line without money between two with money: on the side of the widest gap it is nearer to, however many lines a name takes
      const sideOf = i => {
        const at = B[i], run = [at]; let a = i - 1, b = i + 1; while (B[a] && !B[a].cents && B[a].p === at.p && i - a < 9) run.unshift(B[a--]); while (B[b] && !B[b].cents && B[b].p === at.p && b - i < 9) run.push(B[b++]);
        const P = B[a] && B[a].cents && B[a].p === at.p ? B[a] : null, Q = B[b] && B[b].cents && B[b].p === at.p ? B[b] : null, all = [P, ...run, Q], gaps = all.slice(1).map((x, k) => (x && all[k] ? x.y - all[k].y : Infinity)), most = Math.max(...gaps), cut = gaps.findIndex(g => g >= most * .97), k = run.indexOf(at), even = most < Math.min(...gaps) * 1.03, back = gaps.slice(0, k + 1).every(g => g < at.H * 2.6), on = gaps.slice(k + 1).every(g => g < at.H * 2.6);
        return even ? { d1: back ? 1 : Infinity, d2: on ? 1.02 : Infinity, nx: Q } : { d1: back && k < cut ? 1 : Infinity, d2: on && k >= cut ? 1 : Infinity, nx: Q };
      };
      B.forEach((l, i) => {
        const r = cellsOf(l), n = r.filter(Boolean).length, cross = edge.filter(x => l.f.some(f => !ownCell(f.t) && f.p.some(w => x > w.x0 - l.dx + 1 && x < w.x1 - l.dx - 1))).length, talk = (l.text.match(/\b(?:the|of|are|is|for|to|and|your|you|under|until|this|or|if|be|will|not|any|from|with)\b/g) || []).length, spans = cross > 0 && (!l.cents || talk > 1) && (cross > 1 || talk > 2), words = l.f.filter(f => !ownCell(f.t)).map(f => f.t).join(' ');
        if (l.head) { if (l.says.day) sec.day = l.says.day; return; }
        if (l.cents && SUM.test(words) && l.f.filter(f => !ownCell(f.t)).length <= 3) { const v = r.map(c => (CENTS.test(c) ? c : '')); let at = v.findIndex(c => c === ''); if (at < 0) at = 0; v[at] = (/^\s*(?:(?:grand|statement|report|net)\s+)?totals?\b(?:\s*(?:net|gross|commissions?|paid|due|amounts?|payments?|payable|earned|this|statement|period|for|all|lines|policies|of|the|agent|producer|check|deposit|compensation|[:=-]))*\s*$/i.test(words) || /^\s*net\s+(?:pay|check)/i.test(words) ? '' : 'Subtotal: ') + words; rows.push(row(l, v)); last = null; return; }
        if (l.cents && !spans) { rows.push(last = row(l, r)); return; }
        const side = l.cents ? { d1: Infinity, d2: Infinity } : sideOf(i), nx = side.nx && !SUM.test(side.nx.text) ? side.nx : null, d1 = last && last.l.p === l.p ? side.d1 : Infinity, d2 = nx ? side.d2 : Infinity, far = 3, to = nx && cellsOf(nx), empty = nx && to.every((c, j) => !r[j] || !c), font = nx && l.f[0].p[0].font, alike = empty || nx && (font ? nx.f.some(f => f.p[0].font === font) : l.f.some(f => f.x0 - l.dx > edge[0]));
        if (!l.cents && !spans && n >= Math.max(3, Math.ceil(N * .5)) && (pol >= 0 ? /\d{3}/.test(r[pol]) : d1 === Infinity && d2 === Infinity)) { rows.push(last = row(l, r)); return; }
        const left = l.f[0].x0 - l.dx < (edge[0] == null ? Infinity : edge[0]);
        if (!l.cents && l.says.any && !(d2 < far && empty && !spans && (!font || nx.f.some(f => f.p[0].font === font))) && (spans || n <= 2 && left && people !== 'phones' && headingSays(l.f[0].t).any)) { const s = l.says; if (s.day) sec.day = s.day; if (!SUM.test(l.text)) { if (s.carrier && !(s.kind || s.line)) sec = { ...sec, carrier: s.carrier, kind: '', line: '' }; else { if (s.carrier) sec.carrier = s.carrier; if (s.kind) sec.kind = s.kind; if (s.line) sec.line = s.line; } } rows.push(row(l, [l.text])); last = null; return; }
        if (spans || l.cents) { rows.push(row(l, [l.text])); return; }
        // the rest of a name or a plan that didn't fit on its line
        if (d2 < far && alike && (d2 < d1 || !last || empty && d2 < d1 * 1.03 && last && r.some((c, j) => c && last.r[j]))) wait.push({ nx, r }); else if (d1 < far) r.forEach((c, j) => { if (c) last.r[j] = join(last.r[j], c); }); else rows.push(row(l, [l.text]));
      });
      for (const w of wait.reverse()) { const x = rows.find(x => x.l.y === w.nx.y && x.l.p === w.nx.p); if (x) w.r.forEach((c, j) => { if (c) x.r[j] = join(c, x.r[j]); }); }
      // a part's sum under it, whatever its line says ("al for Aetna" at the cut edge of a photo): a name and the sum, nothing else
      if (pol >= 0) { const at = T.labels.map((t, i) => [(means(t) || [])[0], i]).filter(x => x[0] === 'amount').map(x => x[1])[0], c = at == null ? N - 1 : at; let sum = 0, k = 0; for (const x of rows) { if (x.r.length !== N) { if (!x.l.cents) { sum = 0; k = 0; } continue; } if (x.r.some(t => SUM.test(t))) { sum = 0; k = 0; continue; } const v = CENTS.test(x.r[c]) ? moneyOf(x.r[c]) : null; if (v == null) continue; if (k && !x.r[pol] && Math.abs(v - sum) < .005 && x.r.filter(Boolean).length <= 2) { const j = x.r.findIndex((t, j) => t && j !== c), i = j < 0 ? (c ? 0 : 1) : j; x.r[i] = 'Subtotal: ' + x.r[i]; sum = 0; k = 0; continue; } sum = round2(sum + v); k++; } }
      // a client written once above several payments
      let prev = null; const same = T.labels.map((t, i) => [(means(t) || [])[0], i]).filter(x => ['first', 'product', 'carrier', 'effective'].includes(x[0])).map(x => x[1]); for (const x of rows) { if (x.r.length !== N || !x.l.cents || x.r.some(c => SUM.test(c))) { if (x.r.length === N && x.r.some(c => SUM.test(c))) prev = null; continue; } const f = [who, pol].filter(j => j != null && j >= 0); if (f.length && f.every(j => !x.r[j]) && prev && x.r.some(c => c && !CENTS.test(c))) { f.forEach(j => { x.r[j] = prev.r[j]; }); same.forEach(j => { if (!x.r[j]) x.r[j] = prev.r[j]; }); } else prev = x; }
      for (const x of rows) for (const k of ['kind', 'line', 'carrier', 'day']) if (x.r.length === N && x.sec[k]) extra[k]++;
      const many = new Set(rows.filter(x => x.r.length === N && x.sec.day).map(x => x.sec.day)).size > 1, more = [['kind', 'Payment type', !has('kind')], ['line', 'Product type', !has('product')], ['carrier', 'Carrier', !has('carrier')], ['day', 'Paid date', !has('paid') && many]].filter(m => m[2] && extra[m[0]]);
      if (pages.some(p => p.photo)) for (let c = 0; c < N; c++) {   // in a column of amounts "1044" has lost its point, and "7.18 i" has a speck beside it
        const V = rows.filter(x => x.r.length === N && x.r[c]), M = V.map(x => x.r[c].replace(/^(\S{0,2} )?([-($]*\$?[\d,]+\.\d{2}[-)]*)( \S{1,2})?$/, '$2')); if (M.filter(t => CENTS.test(t)).length < V.length * .6) continue;
        V.forEach((x, i) => { x.r[c] = CENTS.test(M[i]) ? M[i] : M[i].replace(/^([-($]*)(\d{1,4})(\d{2})([-)]*)$/, '$1$2.$3$4'); });
      }
      T.rows = rows.map(x => (x.r.length === N ? [...x.r.map(c => (CENTS.test(c) ? moneyOf(c) : c)), ...more.map(m => x.sec[m[0]] || '')] : x.r)); if (!has('amount')) { const say = c => T.rows.filter(r => r.length >= N && typeof r[c] === 'number'), sum = r => r.some(c => typeof c === 'string' && SUM.test(c)), c = T.labels.findIndex((t, c) => { if (t) return false; const v = say(c), all = round2(v.filter(r => !sum(r)).reduce((t, r) => t + r[c], 0)); return v.length > 2 && v.some(r => sum(r) && Math.abs(r[c] - all) < .005); }); if (c >= 0) T.labels[c] = 'Amount paid'; }   // the one the total adds up
      T.labels.push(...more.map(m => m[1]));
      out.push(T);
    }
    if (!out.length) throw plain('No list of ' + (people ? 'clients' : 'payments') + ' was found on these pages.', 'none');
    const keep = before.length > 30 ? before.filter((r, i) => i < 8 || r.some(c => DATED.test(c) || companyOf(c, true))).slice(0, 30) : before;
    const sheets = out.map(T => { const rows = [...keep, T.labels, ...T.rows], g = guess(rows, {}); oneTotal(rows, g); const n = g.map.amount == null ? (people ? T.rows.length : 0) : rows.slice(g.head + 1).filter(r => typeof r[g.map.amount] === 'number').length; return { name: clean(T.title, 60) || 'Page ' + (T.p + 1), rows, g, n }; }).sort((a, b) => (b.g.sure - a.g.sure) || b.n - a.n);
    const all = people ? null : allOf(sheets, keep); return { sheets: [...(all ? [all] : []), ...sheets].map(s => ({ name: s.name, rows: s.rows })) };
  }
  // several lines that say "Total", one for each part of the list: only the one that adds up to all of it is the list's own
  function oneTotal(rows, g) {
    const a = g.map.amount; if (a == null) return; const isSum = r => r.find(c => typeof c === 'string' && /^\s*(?:grand |statement |report )?total/i.test(c)), sums = rows.filter((r, i) => i > g.head && isSum(r) && typeof r[a] === 'number'); if (sums.length < 2) return;
    const all = round2(rows.reduce((t, r, i) => t + (i > g.head && typeof r[a] === 'number' && !r.some(c => typeof c === 'string' && SUM.test(c)) ? r[a] : 0), 0)), own = sums.find(r => Math.abs(r[a] - all) < .005) || sums.find(r => /grand|statement|report/i.test(isSum(r))) || (Math.abs(round2(sums.reduce((t, r) => t + r[a], 0)) - all) < .005 ? null : sums[sums.length - 1]);
    for (const r of sums) if (r !== own) { const i = r.findIndex(c => typeof c === 'string' && /total/i.test(c)); r[i] = 'Subtotal: ' + r[i]; }
  }
  // the payments of one PDF in two tables (commissions, then adjustments), as one list; not when the second says the first again
  function allOf(sheets, keep) {
    const S = sheets.filter(s => s.g.sure && s.n); if (S.length < 2) return null; const pays = S.map(s => { const m = s.g.map, l = s.rows.slice(s.g.head + 1).filter(r => typeof r[m.amount] === 'number' && !r.some(c => typeof c === 'string' && SUM.test(c))); return { m, l, keys: l.map(r => letters(m.policy != null ? r[m.policy] : r[m.client != null ? m.client : m.last]) + '|' + r[m.amount]), sum: round2(l.reduce((t, r) => t + r[m.amount], 0)), own: s.rows.find(r => typeof r[m.amount] === 'number' && r.some(c => typeof c === 'string' && /^\s*(?:grand |statement |report )?total/i.test(c))), g: s.g }; });
    const take = [pays[0]], had = new Set(pays[0].keys); for (const p of pays.slice(1)) { if (!p.l.length || p.keys.filter(k => had.has(k)).length >= p.l.length * .3 || take.some(t => Math.abs(t.sum - p.sum) < .005)) continue; take.push(p); p.keys.forEach(k => had.add(k)); } if (take.length < 2) return null;
    const F = FIELDS.filter(f => take.some(p => p.m[f] != null)), labels = F.map(f => { const p = take.find(p => p.m[f] != null); return p.g.labels[p.m[f]]; }), rows = [...keep, labels]; for (const p of take) for (const r of p.l) rows.push(F.map(f => (p.m[f] == null ? '' : r[p.m[f]] == null ? '' : r[p.m[f]])));
    const end = take.filter(p => p.own), whole = round2(take.reduce((t, p) => t + p.sum, 0)); if (end.length === 1 && take.length > 1 && Math.abs(end[0].own[end[0].m.amount] - whole) < .005) end.push(...take.filter(p => !p.own).map(() => ({ own: { 0: 0 }, m: { amount: 0 } })));   // one total at the end, for both
    if (end.length === take.length) rows.push(F.map((f, i) => (f === 'amount' ? round2(end.reduce((t, p) => t + p.own[p.m.amount], 0)) : i === (F[0] === 'amount' ? 1 : 0) ? 'Total' : ''))); return { name: 'All of it', rows };
  }

  // ---- as a PDF ----
  const MARK = '%RSHEET1 ', WIN = { '\u2019': '\'', '\u2018': '\'', '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...' };
  const b64 = { to: s => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
    from: s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))) };
  const money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  function pdf(rec) {
    const esc = (s, max) => String(s == null ? '' : s).replace(/[\u2013-\u2026]/g, c => WIN[c] || '?').replace(/[^\x20-\x7e\xa1-\xff]/g, '?').slice(0, max).replace(/[\\()]/g, '\\$&');
    const keep = { v: 1, holder: rec.holder, date: rec.date, sheet: rec.sheet, items: rec.items.map(i => [{ advances: 'a', commission: 'c', chargebacks: 'b' }[i.section], i.policy, i.client, i.product, i.carrier, i.premium, i.comm_pct, i.payable]) };
    const PER = 46, pages = Math.max(1, Math.ceil(rec.items.length / PER)), objs = [], word = { advances: KIND_WORDS.new, commission: KIND_WORDS.residual, chargebacks: KIND_WORDS.back };
    const put = (x, y, size, s, bold) => `BT /F${bold ? 2 : 1} ${size} Tf ${x} ${y} Td (${s}) Tj ET\n`, right = (x, y, size, s, bold) => put((x - s.length * size * .53).toFixed(1), y, size, s, bold);
    objs.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    for (let p = 0; p < pages; p++) {
      let s = ''; const [y, m, d] = rec.date.split('-').map(Number);
      s += put(40, 752, 15, esc(`${rec.sheet}: commissions paid ${m}/${d}/${y}`, 70), true) + put(40, 735, 9, esc(`Read from a list${rec.holder ? ' for ' + rec.holder : ''}. ${rec.items.length} line${rec.items.length === 1 ? '' : 's'}, ${money(rec.pay_period_net)}. Page ${p + 1} of ${pages}.`, 130));
      for (const [x, t] of [[40, 'Client'], [170, 'Policy'], [262, 'Product'], [424, 'Kind']]) s += put(x, 712, 8, t, true); s += right(572, 712, 8, 'Paid', true) + '40 706 m 572 706 l S\n';
      rec.items.slice(p * PER, (p + 1) * PER).forEach((i, k) => { const y0 = 693 - k * 13.5; s += put(40, y0, 8, esc(i.client, 27)) + put(170, y0, 8, esc(i.policy, 18)) + put(262, y0, 8, esc(i.carrier + ' ' + i.product, 34)) + put(424, y0, 8, i.product === 'MISC' ? KIND_WORDS.extra : word[i.section]) + right(572, y0, 8, money(i.payable)); });
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + p * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}endstream`);
    }
    let out = '%PDF-1.4\n' + MARK + b64.to(JSON.stringify(keep)) + '\n'; const at = [];
    objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    const b = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i); return b;
  }
  // What was read, from such a PDF; null for any other. Nothing in it is taken on trust: it went through someone's folder.
  function take(bytes) {
    let head = ''; for (let i = 0; i < 40 && i < bytes.length; i++) head += String.fromCharCode(bytes[i]);
    const from = head.indexOf(MARK); if (!head.startsWith('%PDF-') || from < 0) return null;
    let end = from + MARK.length; while (end < bytes.length && bytes[end] !== 10 && bytes[end] !== 13) end++;
    let s = ''; for (let i = from + MARK.length; i < end; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(end, i + 8192)));
    let k; try { k = JSON.parse(b64.from(s)); } catch (e) { return null; }
    if (!k || k.v !== 1 || !Array.isArray(k.items) || !dayOf(k.date) || dayOf(k.date) !== k.date) return null;
    const num = (v, or) => (typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e8 ? round2(v) : or), SEC = { a: 'advances', c: 'commission', b: 'chargebacks' };
    const items = k.items.slice(0, MAX_ITEMS).filter(i => Array.isArray(i) && SEC[i[0]] && num(i[7], null) != null).map(i => ({ section: SEC[i[0]], policy: clean(i[1], 40), client: clean(i[2], 80), product: clean(i[3], 90), carrier: clean(i[4], 60) || 'Other', premium: num(i[5], 0), comm_pct: num(i[6], null), payable: num(i[7], 0), agents: [] }));
    return record({ date: k.date, holder: clean(k.holder, 60) || null, sheet: clean(k.sheet, 60) || 'A list', items });
  }
  // the layout's name for remembering what each column was: the same company's next list has the same columns
  const layout = labels => labels.map(letters).filter(Boolean).join('|').slice(0, 1500);
  return { open, laid, pageOf, settle, isBook, bookText, pageText, guess, build, pdf, take, means, dayOf, moneyOf, companyOf, lineOf, nameOf, layout, kindOf, FIELDS, LINES, COMPANIES: COMPANIES.map(c => c[1]) };
});
