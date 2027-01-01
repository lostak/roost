'use strict';
// A commission statement from any company, as it comes from their site: a list (CSV, a spreadsheet, or the web page some of
// them call .xls), read on the device. The same file in Roost and HiStak; the page reads the list, the server only what
// the page then files.
//   open(bytes, name)      -> { sheets: [{ name, rows }] }           the list as it lies there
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
    return s.rows.filter(r => r.some(c => c !== '')).map(r => r.map(c => { const t = String(c).replace(/\r?\n/g, ' '); return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(',')).join('\r\n');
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
      'commission payable', 'payable commission', 'payable comm', 'commissions', 'commission', 'comm', 'amount paid', 'paid amount', 'payment amount', 'net amount', 'net paid', 'net payment', 'total paid', 'payable', 'compensation', 'compensation amount', 'payment', 'amount', 'amt', 'total', 'paid'],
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
  function build(rows, set) {
    const M = set.map || {}, at = (r, f) => (M[f] == null || M[f] < 0 ? '' : r[M[f]] == null ? '' : r[M[f]]), left = [], days = new Map(), paidOn = new Map(); let own = null, total = 0;
    const leave = (i, why, r) => left.push({ line: i + 1, why, text: clean(r.filter(c => c !== '').slice(0, 4).join(' \u00b7 '), 90) });
    const items = []; let loose = 0;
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
    const ask = { line: 0, kind: 0, name: loose, back: flip ? backs.length : 0 };   // lines that need a word from the person: no line of business, no kind, a name that could be either way round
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
      if (!days.has(it.day)) days.set(it.day, []); days.get(it.day).push(line);
    }
    const from = clean(set.carrier || [...new Set(items.map(x => x.carrier))].filter(c => c !== 'Other').slice(0, 2).join(' and ') || 'A list', 60);
    const statements = [...days.entries()].map(([d, list]) => record({ date: d, items: list, holder: clean(set.holder, 60) || null, sheet: from }));
    return { statements, left, total: round2(total), own, lines: items.length, ask };
  }
  // the record parser.js makes from a statement, with nothing on it but what a list can say
  function record(o) {
    const sum = s => round2(o.items.filter(i => i.section === s).reduce((t, i) => t + i.payable, 0)), net = round2(o.items.reduce((t, i) => t + i.payable, 0));
    return { file: '', holder: o.holder || null, date: o.date, year: Number(o.date.slice(0, 4)), pending: false, paid: net >= 0, no_pay_reason: net < 0 ? 'chargebacks' : null, pay_period_net: net,
      advances_total: sum('advances'), residual_total: sum('commission'), chargebacks_total: sum('chargebacks'), pending_total: 0, ytd_advances: null, ytd_commission: null, ytd_chargebacks: null, ytd_total: null, items: o.items, sheet: o.sheet };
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
  return { open, isBook, bookText, guess, build, pdf, take, means, dayOf, moneyOf, companyOf, lineOf, nameOf, layout, kindOf, FIELDS, LINES, COMPANIES: COMPANIES.map(c => c[1]) };
});
