// A bank's or a card's own list of charges, as it comes from their site (CSV, or the OFX, QFX and QBO files made for money
// apps), read on the device: the file itself is sent nowhere, only what is ticked is logged. The same file in Roost and HiStak.
//   read(text)            -> { rows: [{ d: '2026-12-03', a: 38.5, t: 'the bank's words' }], bad, unsure }   a above 0: money out
//   places(rows, log)     -> what was bought, by place, for the list to tick: the ones logged before are ticked already
// Every bank has its own columns and its own idea of which way minus goes. What tells them apart: two columns (debit, credit),
// a column that says DEBIT or CREDIT, words that only stand on one side ("payment received, thank you"), or else what most
// lines are.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./costs.js'));
  else root.BankRead = factory(root.Costs);
})(typeof self !== 'undefined' ? self : this, function (Costs) {
  'use strict';
  const MAX_ROWS = 20000, NEAR = 5;   // lines read; days a charge may stand after the day it was logged for
  const pad = n => String(n).padStart(2, '0'), cents = n => Math.round(n * 100) / 100;
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const ymd = (y, m, d) => { y = Number(y); if (y < 100) y += 2000; const s = `${y}-${pad(m)}-${pad(d)}`, t = new Date(s + 'T00:00:00Z'); return y > 1999 && y < 2100 && !isNaN(t) && t.toISOString().slice(0, 10) === s ? s : null; };

  function dayOf(v) {
    const s = String(v == null ? '' : v).trim(); let m;
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s))) return ymd(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[,\s].*)?$/.exec(s))) return ymd(m[3], m[1], m[2]);
    if ((m = /^(\d{4})(\d{2})(\d{2})(?:\d{6}.*|\[.*)?$/.exec(s))) return ymd(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})[-\s]([a-z]{3})[a-z]*\.?[-\s,]+(\d{4}|\d{2})$/i.exec(s)) && MON.includes(m[2].toLowerCase())) return ymd(m[3], MON.indexOf(m[2].toLowerCase()) + 1, m[1]);
    if ((m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s)) && MON.includes(m[1].toLowerCase())) return ymd(m[3], MON.indexOf(m[1].toLowerCase()) + 1, m[2]);
    return null;
  }
  // "$1,234.56", "(12.00)", "- $5", "5.00-", "12.00 CR"; not a number: null
  function moneyOf(v) {
    let s = String(v == null ? '' : v).trim().replace(/\u2212/g, '-'); if (!s) return null;
    let minus = false; if (/^\(.*\)$/.test(s)) { minus = true; s = s.slice(1, -1); } if (/\s*cr$/i.test(s)) { minus = true; s = s.replace(/\s*cr$/i, ''); } s = s.replace(/\s*dr$/i, '');
    s = s.replace(/usd|[$\s]/gi, ''); if (/^-|-$/.test(s)) { minus = !minus; s = s.replace(/^-|-$/, ''); } s = s.replace(/^\+/, '');
    if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/.test(s) || !/\d/.test(s)) return null;
    const n = cents(Number(s.replace(/,/g, ''))); return minus ? -n : n;
  }

  function cells(text) {
    const head = text.slice(0, 4000), count = c => head.split(c).length, sep = [',', ';', '\t', '|'].sort((a, b) => count(b) - count(a))[0], out = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length && out.length < MAX_ROWS + 60; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell.trim()) { q = true; cell = ''; }
      else if (c === sep) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); cell = ''; if (row.some(Boolean)) out.push(row); row = []; }
      else cell += c;
    }
    row.push(cell.trim()); if (row.some(Boolean)) out.push(row);
    return out;
  }
  const pickCol = (head, tries) => { for (const re of tries) { const i = head.findIndex(h => re.test(h)); if (i >= 0) return i; } return -1; };
  function columns(all) {
    for (let r = 0; r < Math.min(all.length, 40); r++) {
      const h = all[r].map(x => x.toLowerCase().replace(/[_\s]+/g, ' ').trim()); if (h.length < 3 || h.some(x => dayOf(x))) continue;
      const date = pickCol(h, [/^(?:transaction|trans\.?|purchase|authori[sz]ed) date\b/, /^date\b/, /^(?:post(?:ed|ing)?|clearing|settlement|effective) date\b/, /\bdate\b/]); if (date < 0) continue;
      const debit = pickCol(h, [/^(?:debits?|withdrawals?|money out|paid out|charges?|amount debit)\b/]), credit = pickCol(h, [/^(?:credits?|deposits?|money in|paid in|payments?|amount credit)\b(?!.*(?:indicator|type|card))/]), amount = pickCol(h, [/^(?:transaction )?amount\b/, /^(?:net|gross|total)$/, /\bamount\b/]);
      const two = debit >= 0 && credit >= 0 && debit !== credit; if (!two && amount < 0) continue;
      const text = pickCol(h, [/^merchant(?: name)?$/, /^(?:transaction |original |full )?description\b/, /^(?:payee|name|merchant)\b/, /^(?:details|narrative|particulars)\b/, /^memo\b/, /description/]); if (text < 0) continue;
      return { from: r + 1, date, debit: two ? debit : -1, credit: two ? credit : -1, amount, text, more: pickCol(h, [/^description\b/]), say: h.map((x, i) => i).filter(i => ![date, amount, text].includes(i) && !/categor|balance|memo|number|account|card/.test(h[i])) };
    }
    // no names over the columns (Wells Fargo): the one that is a day in every line, the one that is money, the longest words
    const some = all.slice(0, 60), wide = Math.max(...some.map(r => r.length)), every = f => { for (let c = 0; c < wide; c++) if (some.every(r => f(r[c]))) return c; return -1; };
    const date = every(v => !!dayOf(v)), amount = every(v => moneyOf(v) != null && !dayOf(v) && /[.\-]/.test(String(v))); if (date < 0 || amount < 0) return null;
    let text = -1, best = 0; for (let c = 0; c < wide; c++) { const len = some.reduce((s, r) => s + (/[a-z]{3}/i.test(r[c] || '') ? r[c].length : 0), 0); if (c !== date && c !== amount && len > best) { best = len; text = c; } }
    return text < 0 ? null : { from: 0, date, debit: -1, credit: -1, amount, text, more: -1, say: [] };
  }

  const IN = /\b(?:thank you|payments? received|payroll|direct dep(?:osit)?|dir dep|mobile deposit|ach deposit|deposit from|refund(?:ed)?|cash ?back (?:bonus|reward)|statement credit|interest (?:paid|payment|earned)|zelle (?:from|payment from)|transfer from|return)\b/i;
  const OUT = /\b(?:purchase|pos|debit card|checkcard|withdrawal|atm|check (?:#|no|\d)|zelle (?:to|payment to)|transfer to|autopay payment to|bill ?pay(?:ment)?|recurring payment authorized|(?:service|annual|late|maintenance) fee|sale)\b/i;
  function fromCsv(text) {
    const all = cells(text), c = columns(all); if (!c) return { rows: [], bad: 0, unsure: false, none: true };
    const rows = []; let bad = 0;
    for (const r of all.slice(c.from, c.from + MAX_ROWS)) {
      const d = dayOf(r[c.date]); let a;
      if (c.debit >= 0) { const o = moneyOf(r[c.debit]), i = moneyOf(r[c.credit]); a = o || i ? cents(Math.abs(o || 0) - Math.abs(i || 0)) : c.amount >= 0 ? moneyOf(r[c.amount]) : null; } else a = moneyOf(r[c.amount]);
      if (!d || a == null) { if (r.filter(Boolean).length > 2) bad++; continue; }
      if (!a) continue;
      const words = r[c.text] || (c.more >= 0 && r[c.more]) || ''; rows.push({ d, a, t: words, all: c.say.map(i => r[i]).concat(words, c.more >= 0 && c.more !== c.text ? r[c.more] : '').join(' '), say: c.say.map(i => String(r[i] || '').trim().toLowerCase()) });
    }
    let unsure = false;
    if (c.debit < 0 && rows.length) {
      const says = c.say.findIndex((x, i) => rows.every(r => /^(?:debit|credit|dr|cr|dslip|check)$/.test(r.say[i])) && rows.some(r => /^(?:debit|dr)$/.test(r.say[i])));
      if (says >= 0) for (const r of rows) r.a = /^(?:credit|cr|dslip)$/.test(r.say[says]) ? -Math.abs(r.a) : Math.abs(r.a);
      else {
        let v = 0; for (const r of rows) { const i = IN.test(r.all), o = OUT.test(r.all); if (i !== o) v += (i ? -1 : 1) * Math.sign(r.a); }   // above 0: plus is money out
        const plus = rows.filter(r => r.a > 0).length / rows.length;
        if (!v) { v = plus === 1 || plus >= 0.7 ? 1 : -1; unsure = plus > 0.3 && plus < 0.7; }
        if (v < 0) for (const r of rows) r.a = -r.a;
      }
    }
    return { rows: rows.map(r => ({ d: r.d, a: r.a, t: r.t })), bad, unsure };
  }
  const plain = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').trim();
  function fromOfx(text) {
    const rows = []; let bad = 0;
    for (const part of text.split(/<STMTTRN>/i).slice(1, MAX_ROWS + 1)) {
      const x = part.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0], tag = n => { const m = new RegExp(`<${n}>([^<\\r\\n]*)`, 'i').exec(x); return m ? plain(m[1]) : ''; };
      const d = dayOf((tag('DTUSER') || tag('DTPOSTED')).slice(0, 8)), a = moneyOf(tag('TRNAMT')); if (!d || a == null) { bad++; continue; }
      if (a) rows.push({ d, a: -a, t: tag('NAME') || tag('MEMO') });
    }
    return { rows, bad, unsure: false };
  }
  function read(text) {
    const s = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const r = /<OFX>|OFXHEADER/i.test(s.slice(0, 3000)) ? fromOfx(s) : fromCsv(s);
    r.rows.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
    return r;
  }

  // ---- the place, as a person would write it ----
  // [the bank's words, the name, the kind of cost]. The kinds are those of costs.js.
  const KNOWN = [
    [/^facebk|^facebook|^meta ads/i, 'Facebook ads', 'marketing'], [/^google\s*\*?\s*ads/i, 'Google Ads', 'marketing'], [/^google\s*\*?\s*(?:gsuite|workspace)/i, 'Google Workspace', 'crm'], [/^(?:amzn|amazon)/i, 'Amazon', 'office'],
    [/^united\s+\d{6}|^united air/i, 'United Airlines', 'travel'], [/^uber\s*\*?\s*eats/i, 'Uber Eats', 'meals'], [/^uber/i, 'Uber', 'travel'], [/^lyft/i, 'Lyft', 'travel'], [/^doordash|^dd \*?doordash/i, 'DoorDash', 'meals'], [/^grubhub/i, 'Grubhub', 'meals'], [/^zoom(?:\.us|\.com|\s|$)/i, 'Zoom', 'crm'],
    [/^ringcentral/i, 'RingCentral', 'phone'], [/^usps/i, 'USPS', 'office'], [/^(?:the )?ups\b/i, 'UPS', 'office'], [/^fedex/i, 'FedEx', 'office'], [/^vistaprint|^vista\s?print/i, 'Vistaprint', 'marketing'], [/^canva/i, 'Canva', 'crm'], [/^mailchimp|^intuit \*?mailchimp/i, 'Mailchimp', 'marketing'],
    [/^intuit|^quickbooks/i, 'QuickBooks', 'crm'], [/^calendly/i, 'Calendly', 'crm'], [/^docusign/i, 'DocuSign', 'crm'], [/^adobe/i, 'Adobe', 'crm'], [/^microsoft|^msft/i, 'Microsoft', 'crm'], [/^openai|^chatgpt/i, 'ChatGPT', 'crm'], [/^anthropic|^claude/i, 'Claude', 'crm'], [/^godaddy|^dnh\*godaddy/i, 'GoDaddy', 'marketing'], [/^squarespace|^sqsp/i, 'Squarespace', 'marketing'],
    [/^nipr\b/i, 'NIPR', 'eo'], [/^ahip\b/i, 'AHIP', 'eo'], [/^benepath/i, 'Benepath', 'leads'], [/^linkedin/i, 'LinkedIn', 'marketing'], [/^at&t|^att\*|^att\s/i, 'AT&T', 'phone'], [/^t-?mobile/i, 'T-Mobile', 'phone'], [/^verizon|^vzwrlss/i, 'Verizon', 'phone'], [/^comcast|^xfinity/i, 'Xfinity', 'phone'], [/^spectrum/i, 'Spectrum', 'phone'],
  ];
  const WORDS = [
    ['gas', /\b(?:shell|chevron|exxon\w*|conoco|phillips 66|sinclair|maverik|7-?eleven|circle k|bp|texaco|mobil|valero|loaf n jug|kum ?& ?go|speedway|wawa|sunoco|arco|jiffy lube|autozone|o'?reilly auto|discount tire|car ?wash)\b/i],
    ['parking', /\b(?:parking|parkmobile|park ?mobile|paybyphone|spothero|toll\w*|e-?470|express ?lanes?|e-?zpass)\b/i],
    ['travel', /\b(?:hotel|inn|marriott|hilton|hyatt|hampton|holiday|sheraton|westin|airbnb|vrbo|expedia|booking\.com|united\s+0\d|united airlines|southwes\w*|delta air|american air\w*|frontier air\w*|alaska air|jetblue|hertz|avis|enterprise rent\w*|national car|amtrak|taxi)\b/i],
    ['meals', /\b(?:restaurant|cafe|caf\u00e9|coffee|starbucks|dunkin\w*|chipotle|mcdonald\w*|panera|subway|grill|bistro|pizza\w*|taco|taqueria|diner|bakery|brew\w*|kitchen|sushi|bbq|burger\w*|wendy\w*|chick-?fil-?a|eatery|deli|bagel\w*|noodles?|steakhouse|tavern)\b/i],
  ];
  const UPPER = new Set(['usps', 'ups', 'llc', 'nipr', 'ahip', 'crm', 'bp', 'usa', 'us', 'atm', 'cvs', 'ihop', 'bbq', 'aarp', 'uhc', 'ce', 'ii', 'iii']), STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY';
  function nameOf(t) {
    let s = ' ' + plain(t).replace(/[\u0000-\u001f<>{}]/g, ' ') + ' ';
    s = s.replace(/^\s*(?:(?:pos|visa|dbt crd|debit card|checkcard|check card|ach|web|recurring|card|purchase|authorized|payment|debit|withdrawal|dda|pur|on|pre-?auth\w*|signature|pin|ap|aplpay|apple pay|gpay|external|online)\s+|\d{2}\/\d{2}(?:\/\d{2,4})?\s+|\d{4}\s+|#\d+\s+|-\s+)+/i, ' ').trim();
    s = s.replace(/^(?:sq|tst|pp|paypal|sp|in|py|fsp|cke|clv|spo|ec|bt|ppl|sqc|wpy|2co\.com|dri|dnh|ap)\s*\*\s*/i, '');
    for (const [re, name, kind] of KNOWN) if (re.test(s)) return { name, kind };
    s = s.split(/\s{3,}/)[0];
    s = s.replace(/\*\s*(?=[a-z0-9]*\d)[a-z0-9]{4,}.*$/i, ' ').replace(/\*/g, ' ').replace(/\s(?:(?:www\.|https?:)\S+|\S+\.(?:com|net|org|us|io|co)(?:\/\S*)?)(?=\s|$)/gi, ' ')
      .replace(/\s\(?\d{3}\)?[-.\s]?\d{3}[-.]?\d{4}.*$/, ' ').replace(/\s\d{3}-\d{7}.*$/, ' ').replace(/\s(?:card|ref|id|conf|trace|web id|ppd id|auth)\s*[:#]?\s*[a-z]*\d{3,}.*$/i, ' ').replace(/\s[sp]\d{9,}.*$/i, ' ')
      .replace(/\s#?\s?\d{3,}(?=\s|$)/g, ' ').replace(/\s#\s?\d+(?=\s|$)/g, ' ').replace(new RegExp(`\\s(?:${STATES})(?:\\s+(?:us|usa))?\\s*$`), ' ').replace(/\s(?:inc|llc|corp|co|ltd)\.?(?=\s|$)/gi, ' ').replace(/[\s,;:#-]+$/, '').replace(/\s+/g, ' ').trim();
    const small = s === s.toLowerCase(), shout = /(?:^|\s)[^a-z\s]*\p{Lu}{4}[^a-z\s]*(?=\s|$)/u.test(s) || !/[a-z]/.test(s);
    const name = !small && !shout ? s : s.split(' ').map(w => (UPPER.has(w.toLowerCase()) ? w.toUpperCase() : small || !/[a-z]/.test(w) ? w.toLowerCase().replace(/^[^\p{L}]*\p{L}|[-/&.]\p{L}/gu, x => x.toUpperCase()) : w)).join(' ');
    const k = WORDS.find(x => x[1].test(s)); return { name: name.slice(0, 60) || 'Unknown', kind: k ? k[0] : null };
  }
  // Money that only moves from one place to another is no cost.
  const MOVED = /\b(?:thank you|credit c(?:rd|ard) (?:autopay|payment|pmt)|card (?:autopay|payment)|epayment|e-payment|autopay payment|crcardpmt|payment to .{0,30}\bcard|(?:online|internet|mobile|recurring|automatic|scheduled)?\s*(?:banking )?transfer (?:to|from)|(?:atm|cash) withdrawal|withdrawal (?:made in|authorized)|atm|cash advance|interest charge\w*|save as you go|mortgage|loan (?:pmt|payment))\b/i;
  const key = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const apart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

  /**
   * rows: from read(); log: what's logged ([{ d, a, g, t }], costs.js items). Returns { list: [{ key, name, kind, known,
   * rows: [{ d, a }], sum }], charges (how many lines are in the list), logged, moved, back (bought and paid back), from, to }.
   * A charge that is in the log already (the same amount, the same day or up to a few days before) is left out, each once.
   */
  function places(rows, log) {
    const had = new Map(); for (const x of log || []) if (x.a > 0) { const k = x.a.toFixed(2); if (!had.has(k)) had.set(k, []); had.get(k).push({ d: x.d, t: key(x.t), used: false }); }
    const known = new Map(); for (const x of log || []) if (x.a > 0 && !known.has(key(x.t))) known.set(key(x.t), x.g);
    // "Vistaprint flyers" logged before is Vistaprint on the statement
    const before = k => known.get(k) || known.get([...known.keys()].find(x => x.length > 3 && (x.startsWith(k + ' ') || k.startsWith(x + ' '))));
    const ins = rows.filter(r => r.a < 0).map(r => ({ d: r.d, a: -r.a, k: key(nameOf(r.t).name), used: false })), by = new Map(), out = { list: [], charges: 0, logged: 0, moved: 0, back: 0, from: '', to: '' };
    for (const r of rows) { if (!out.from || r.d < out.from) out.from = r.d; if (r.d > out.to) out.to = r.d; }
    for (const r of rows.filter(q => q.a > 0).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))) {
      if (MOVED.test(r.t)) { out.moved++; continue; }
      const n = nameOf(r.t), k = key(n.name), same = (had.get(r.a.toFixed(2)) || []).filter(x => !x.used && apart(x.d, r.d) <= NEAR && (x.d <= r.d || apart(x.d, r.d) <= 1 || x.t === k)).sort((a, b) => (b.t === k) - (a.t === k) || apart(a.d, r.d) - apart(b.d, r.d))[0];
      if (same) { same.used = true; out.logged++; continue; }
      const again = ins.find(x => !x.used && x.k === k && x.a === r.a && x.d >= r.d && apart(x.d, r.d) <= 90); if (again) { again.used = true; out.back++; continue; }
      if (!by.has(k)) { const was = before(k), line = was ? null : Costs.parse(`${n.name} $1`, { today: r.d }); by.set(k, { key: k, name: n.name, kind: was || n.kind || (line.sure ? line.kind : 'other'), known: !!was, rows: [], sum: 0 }); }
      const g = by.get(k); g.rows.push({ d: r.d, a: r.a }); g.sum = cents(g.sum + r.a); out.charges++;
    }
    out.list = [...by.values()].sort((a, b) => b.known - a.known || b.rows.length - a.rows.length || b.sum - a.sum || (a.name < b.name ? -1 : 1)); for (const g of out.list) g.rows.reverse();
    return out;
  }
  return { read, places, nameOf, dayOf, moneyOf };
});
