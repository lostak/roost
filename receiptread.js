// ---- What a receipt says: the place, the total and the day, from a photo of it --------------------------------------
// The same file in Roost and HiStak. The words are read on the device itself (vendor/ocr: Tesseract, in a worker), so the
// photo goes nowhere to be read; this file does the rest and has no I/O:
//   even(gray, w, h)        evens out the light of a photo (a shadow over half the paper hides the amounts from the reader)
//   rows(words)             the words as the lines a person sees: name on the left, amount on the right, also on a tilted photo
//   read(lines, today)      { amount, cur, date, time, place, kind, text, sure }
//   pays(lines)             is this a commission statement, which is pay and no cost?
//   nec(lines)              a tax form: { form: 'NEC' | 'MISC' | null, amount (box 1, 1a on the 2026 form), year, payer, near }
//   payerIn(text, names)    which of these carriers a payer's legal name belongs to, or null
// Nothing is made up: what isn't clear on the paper is null and is left to be typed. sure: the total is confirmed by the
// rest of the receipt (subtotal + tax + tip, cash - change, or the same amount said twice).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReceiptRead = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 864e5, OLD = 550;   // a receipt older than a year and a half is a misread date
  const pad = n => String(n).padStart(2, '0');
  const cents = n => Math.round(n * 100) / 100;

  // Every point against the brightest paper around it, so paper is white and print is dark wherever the shadow falls.
  function even(gray, w, h) {
    const cell = Math.max(8, Math.round(Math.max(w, h) / 48)), cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), top = new Float32Array(cw * ch);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      const hist = new Uint32Array(256); let n = 0;
      for (let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y += 2) for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += 2) { hist[gray[y * w + x]]++; n++; }
      let k = n * 0.2, v = 255; while (v > 0 && (k -= hist[v]) > 0) v--;   // the paper: the light fifth of the cell
      top[cy * cw + cx] = v;
    }
    const smooth = new Float32Array(cw * ch);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const y = cy + dy, x = cx + dx; if (y >= 0 && x >= 0 && y < ch && x < cw) { s += top[y * cw + x]; n++; } }
      smooth[cy * cw + cx] = s / n;
    }
    const out = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) {
      const fy = Math.max(0, Math.min(ch - 1, (y + 0.5) / cell - 0.5)), y0 = Math.floor(fy), y1 = Math.min(ch - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.max(0, Math.min(cw - 1, (x + 0.5) / cell - 0.5)), x0 = Math.floor(fx), x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0;
        const paper = (smooth[y0 * cw + x0] * (1 - tx) + smooth[y0 * cw + x1] * tx) * (1 - ty) + (smooth[y1 * cw + x0] * (1 - tx) + smooth[y1 * cw + x1] * tx) * ty;
        const v = gray[y * w + x] / Math.max(paper, 40);
        out[y * w + x] = (v - 0.35) / 0.6 * 255;   // all of the print to black, all of the paper to white
      }
    }
    return out;
  }

  // The ruled lines of a table, taken out of a picture made by even(): a reader takes cells in boxes for drawings and
  // skips them, or reads the lines as letters. A line is long, dark and thin, also when the page is a little askew.
  function unrule(ink, w, h) {
    const dark = i => ink[i] < 150, L = Math.max(60, Math.round(Math.max(w, h) / 42)), T = Math.max(5, Math.round(Math.max(w, h) / 320)), out = new Uint8ClampedArray(ink);
    const pass = (n, m, at, step) => {   // n lines of m points each; step: to the same point of the next line
      for (let a = 0; a < n; a++) for (let b = 0; b < m;) {
        if (!dark(at(a, b))) { b++; continue; }
        let e = b; while (e < m && dark(at(a, e))) e++;
        if (e - b >= L) {
          const thick = []; let thin = 0;
          for (let x = b; x < e; x++) {
            const i = at(a, x); let t = 1;
            for (let k = 1; a - k >= 0 && t < L && dark(i - k * step); k++) t++;
            for (let k = 1; a + k < n && t < L && dark(i + k * step); k++) t++;
            thick.push(t); if (t <= T) thin++;
          }
          if (thin > (e - b) * 0.6) thick.forEach((t, k) => {
            if (t > T && t < L) return;   // print that touches the line stays
            const i = at(a, b + k); out[i] = 255; if (a) out[i - step] = Math.max(out[i - step], ink[i - step] < 60 ? 0 : 255); if (a < n - 1) out[i + step] = Math.max(out[i + step], ink[i + step] < 60 ? 0 : 255);
          });
        }
        b = e;
      }
    };
    pass(h, w, (y, x) => y * w + x, w);
    pass(w, h, (x, y) => y * w + x, 1);
    return out;
  }

  // words: [{ t: text, x0, y0, x1, y1 }]. slope: how far the print falls per point to the right (a tilted photo).
  // cut: the words may come in pieces (a PDF's "T" "otal"), which touch.
  function rows(words, slope, cut) {
    const W = words.filter(w => w.t && w.t.trim()).map(w => ({ t: w.t.trim(), x0: w.x0, x1: w.x1, y: (w.y0 + w.y1) / 2 - (slope || 0) * (w.x0 + w.x1) / 2, h: w.y1 - w.y0 })).sort((a, b) => a.y - b.y);
    if (!W.length) return [];
    const hs = W.map(w => w.h).sort((a, b) => a - b), H = hs[hs.length >> 1], out = [];
    for (const w of W) {
      const at = out.filter(r => Math.abs(r.y - w.y) < H * 0.55).sort((a, b) => Math.abs(a.y - w.y) - Math.abs(b.y - w.y))[0];
      if (at) { at.w.push(w); at.y = at.w.reduce((s, x) => s + x.y, 0) / at.w.length; } else out.push({ y: w.y, w: [w] });
    }
    return out.sort((a, b) => a.y - b.y).map(r => r.w.sort((a, b) => a.x0 - b.x0).map((w, i, l) => (i && w.x0 - l[i - 1].x1 > H * 1.6 ? '  ' : i && !(cut && w.x0 - l[i - 1].x1 < H * 0.12) ? ' ' : '') + w.t).join(''));
  }

  // What the reader hands back (Tesseract's blocks) as rows. The tilt is the one most of its lines agree on.
  const fromBlocks = blocks => { const w = wordsOf(blocks); return rows(w.words, w.slope); };
  // the words where they stand, and the tilt of the paper
  function wordsOf(blocks) {
    const words = [], tilt = [];
    for (const B of blocks || []) for (const P of B.paragraphs || []) for (const L of P.lines || []) {
      const k = L.baseline; if (k && k.x1 - k.x0 > 120) tilt.push((k.y1 - k.y0) / (k.x1 - k.x0));
      for (const w of L.words || []) if (w.confidence > 20) words.push({ t: w.text, c: w.confidence, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
    }
    tilt.sort((a, b) => a - b);
    return { words, slope: tilt.length ? tilt[tilt.length >> 1] : 0 };
  }

  // Two readings of one picture made one: what only the second found is added, and where they read a number differently
  // the surer one counts and keeps the other (d). first, second: as wordsOf gives them.
  function twice(first, second) {
    const A = first.words.map(w => ({ ...w })), size = w => Math.max(1, (w.x1 - w.x0) * (w.y1 - w.y0)), sum = /^[-($]*\d[\d,]*[.,]\d{2}[-)]*$/;
    const over = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    for (const b of second.words) {
      const on = A.filter(a => over(a, b) > Math.min(size(a), size(b)) * 0.3);
      if (!on.length) { if (b.c > 50 && /[A-Za-z0-9]/.test(b.t)) A.push({ ...b }); continue; }
      const a = on[0]; if (on.length > 1 || a.t === b.t || over(a, b) < Math.max(size(a), size(b)) * 0.5) continue;
      const am = sum.test(a.t), bm = sum.test(b.t); if (am && !bm || !am && !bm && !(a.c < 60 && b.c > a.c + 15)) continue;
      const other = am && bm ? (b.c > a.c ? a.t : b.t) : undefined; if (!am || b.c > a.c) Object.assign(a, b); if (other) a.d = other;
    }
    return { words: A, slope: first.slope };
  }

  // ---- amounts ----
  // An amount has two decimals ($1,234.56, 1.234,56, 24 .50); 2.899 a gallon and 11.482 gallons aren't amounts, nor are 8.0%.
  const MONEY = /(?<![\d.,:/-])(-?)\s?([$€£]|EUR|USD|CHF|GBP)?\s?(-?)(\d{1,3}(?:[.,' ]\d{3})+|\d{1,6})\s?[.,]\s?(\d{2})(?![\d%]|[.,]\d|\s?%)\s?(-?)/gi;
  function amounts(line) {
    const out = []; let m; MONEY.lastIndex = 0;
    // the reader takes an O for a 0 and an l for a 1 inside a number
    const s = line.replace(/(?<=[\d.,$])[oO](?=[\d.,]|\b)/g, '0').replace(/(?<=\d[.,]?)[lI|](?=\d|\b)/g, '1').replace(/(?<=\$\s?)[lI|](?=\d)/g, '1').replace(/(?<=[\d][.,]\d?)[sS](?=\d|\b)/g, '5');
    while ((m = MONEY.exec(s))) out.push({ v: (m[1] || m[3] || m[6] ? -1 : 1) * Number(m[4].replace(/\D/g, '') + '.' + m[5]), at: m.index });
    return out;
  }
  const NOT_TOTAL = /\bsub\W{0,2}t|zwischensumme|netto|\b(?:total|you) sav|savings|\btax(?:es)? total|total tax|mwst|\bust\b|\bvat\b|items?\b.*\btotal|total (?:items?|qty|number|gallons|points)|reward|\bpoints\b|discount|\btip\b|gratuity|change|cash back/i;
  // [how plainly it says "this is what was paid", the words]
  const SAYS = [
    [6, /\bgrand total\b|\bgesamt(?:betrag|summe)\b|\btotal (?:sale|due|paid|charged?|amount|bezahlt)\b|\bamount (?:paid|charged)\b|\bzu zahlen\b|\border total\b/i],
    [5, /\bt[o0]ta[l1i|]\b|\bsumme\b|\bgesamt\b/i],
    [4, /\bamount due\b|\bbalance(?: due)?\b|\bto pay\b|\bpayment\b|\bbetrag\b|\bpaid\b/i],
    [3, /\b(?:visa|master ?card|amex|american express|discover|debit|credit|card|bar|karte)\b/i],
    [2, /\bamount\b/i],
  ];
  function total(lines) {
    const A = lines.map(l => amounts(l)), only = i => A[i].length && !/[a-z]{3}/i.test(lines[i].replace(/\b(?:usd|eur|chf|gbp)\b/gi, ''));
    // a line's own amount is its last one; "Total" alone on its line has it on the next
    const amt = i => (A[i].length ? A[i][A[i].length - 1].v : i + 1 < lines.length && only(i + 1) ? A[i + 1][A[i + 1].length - 1].v : null);
    const found = [], named = re => { for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) { const v = amt(i); if (v > 0) return v; } return null; };
    lines.forEach((l, i) => {
      if (NOT_TOTAL.test(l)) return;
      const s = SAYS.find(x => x[1].test(l)), v = s ? amt(i) : null; if (v > 0) found.push({ v, s: s[0], i });
    });
    const sub = named(/\bsub\W{0,2}t|zwischensumme/i), cash = named(/^\W*cash\b(?! back)|\bbar(?:geld)?\b|\btendered\b/i), change = named(/\bchange\b|r[uü]ckgeld/i);
    const tax = lines.reduce((s, l, i) => s + (/\b(?:sales |state |city |local )?tax\b/i.test(l) && !/total/i.test(l) && A[i].length ? A[i][A[i].length - 1].v : 0), 0);
    const tip = named(/^\W*(?:tip|gratuity)\b/i) || 0, near = (a, b) => Math.abs(a - b) < 0.015;
    const proof = v => (sub != null && (near(sub + tax + tip, v) && (tax || tip) || near(sub + tax, v) && tax > 0)) || (cash != null && change != null && near(cash - change, v));
    const says = v => found.filter(f => near(f.v, v)).length;
    let best = null;
    // the plainest words win, then the later line (a tip is added below the first total), then what the rest confirms
    for (const f of found) { const w = f.s * 10 + f.i / 1000 + (proof(f.v) ? 12 : 0) + Math.min(2, says(f.v) - 1) * 4 + (tip && near(f.v - tip, found.length ? Math.min(...found.map(x => x.v)) : 0) ? 15 : 0); if (!best || w > best.w) best = { v: f.v, w }; }
    if (!best && cash != null && change != null && cash > change) best = { v: cents(cash - change), w: 0 };
    if (!best && sub != null && tax > 0) best = { v: cents(sub + tax + tip), w: 0 };
    if (!best) {   // no word for it at all: one amount on the paper is the amount
      const all = [...new Set(A.flat().map(a => a.v).filter(v => v > 0))]; if (all.length === 1) return { amount: all[0], sure: false };
      return { amount: null, sure: false };
    }
    return { amount: cents(best.v), sure: !!proof(best.v) || says(best.v) > 1 };
  }

  // ---- the day ----
  const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  const monthNo = s => { const k = s.toLowerCase().replace('ä', 'a'), i = MON.indexOf({ mai: 'may', okt: 'oct', dez: 'dec', mrz: 'mar' }[k.slice(0, 3)] || k.slice(0, 3)); return i + 1; };
  const WORD = '(jan(?:uary|uar)?|feb(?:ruary|ruar)?|m(?:ar(?:ch)?|ärz|arz|rz)|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)';
  function day(lines, today) {
    const T = Date.parse(today + 'T00:00:00Z'), all = [];
    const add = (y, m, d, w) => {
      y = Number(y); m = Number(m); d = Number(d); if (y < 100) y += 2000;
      const t = Date.UTC(y, m - 1, d), x = new Date(t); if (!(m >= 1 && m <= 12) || x.getUTCDate() !== d || x.getUTCMonth() !== m - 1) return false;
      if (t > T + DAY || t < T - OLD * DAY) return false;   // a day ahead: bought in the evening, read past midnight elsewhere
      all.push({ t: Math.min(t, T), w }); return true;
    };
    for (const raw of lines) {
      const l = raw.replace(/(?<=\d)[oO](?=\d|\b)/g, '0').replace(/(?<=[\d/.-])[lI|](?=[\d/.-])/g, '1'), w = /\bdate\b|\bdatum\b|\bplaced\b|\bpaid on\b|\d:\d\d/i.test(l) ? 1 : 0; let m;
      if (/\b(?:exp(?:ir\w*)?|valid|due by|return by|through|until|offer|ends?)\b/i.test(l)) continue;
      for (m of l.matchAll(/(?<!\d)(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(m[1], m[2], m[3], w);
      for (m of l.matchAll(/(?<![\d.,])(\d{1,2})\s?([-/.])\s?(\d{1,2})\s?\2\s?(20\d\d|\d\d)(?![\d]|[.,]\d)/g)) {
        if (m[2] === '.') add(m[4], m[3], m[1], w); else add(m[4], m[1], m[3], w) || add(m[4], m[3], m[1], w);   // 26.12.2026 is a European day first
      }
      for (m of l.matchAll(new RegExp(WORD + '\\.?\\s*(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?[,.]?\\s*(20\\d\\d|\'?\\d\\d(?!:))', 'gi'))) add(m[3].replace("'", ''), monthNo(m[1]), m[2], w + 1);
      for (m of l.matchAll(new RegExp('(?<!\\d)(\\d{1,2})[-. ]{0,2}' + WORD + '[-. ,]{0,2}(20\\d\\d|\\d\\d(?!:))', 'gi'))) add(m[3], monthNo(m[2]), m[1], w + 1);
    }
    if (!all.length) return null;
    all.sort((a, b) => b.w - a.w || b.t - a.t);
    return new Date(all[0].t).toISOString().slice(0, 10);
  }
  function clock(lines) {
    for (const l of lines) { const m = /(?<![\d:])(\d{1,2}):(\d{2})(?::\d{2})?\s?([ap])?\.?m?\b/i.exec(l); if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) continue;
      let h = Number(m[1]); if (m[3]) h = h % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0); return pad(h) + ':' + m[2]; }
    return null;
  }

  // ---- the place ----
  const SKIP = /\b(?:receipt|invoice|welcome|thank|order|check\b|server|cashier|table|guest|customer|copy|merchant|terminal|register|reg|date|time|tel|phone|fax|www|http|\.com|store\s*#?\s*\d|suite\s*#?\s*\d|sale\b|transaction|member|visa|rechnung|beleg|uid|kassa|(?:bill(?:ed)?|sold|ship(?:ped)?) (?:to|on)\b|payment|account|billing|page \d|folio|arrival|departure|details\b|description\b|\w+@\w)/i;
  const STREET = /^\W*\d+[a-z]?\s+\w+|\b(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|hwy|highway|pkwy|parkway|ct|plaza|strasse|straße|gasse|platz)\b\.?(?:\W|$)|gasse\b|stra[sß]+e\b|\b[A-Z]{2}\s+\d{5}\b|\b\d{4,5}\s+[A-Z][a-z]+/;
  const SMALL = /^(?:and|of|the|at|in|on|by|for|de|la|le|und|der|die|das|am)$/i;
  function place(lines, again) {
    const paid = lines.findIndex(l => amounts(l).length);   // the name stands above what was bought
    for (const raw of lines.slice(0, paid < 0 ? 8 : Math.min(8, paid))) {
      // "Sample Leads LLC      Invoice Date": what stands beside the name is no part of it
      const cells = raw.split(/\s{2,}/), own = cells.length > 1 ? cells.filter(c => !SKIP.test(c) && !/^[\W\d]*$/.test(c)) : cells;
      if (!own.length || STREET.test(own.join(' '))) continue;
      let l = own.join(' ').replace(/\s+/g, ' ').replace(/^\W*(?:receipt|invoice|your order) from /i, '').replace(/^[^\p{L}\d]+|[^\p{L}\d.)!]+$/gu, '').replace(/\s*(?:#|no\.?|nr\.?)\s*\d+.*$/i, '').replace(/\s+\d{3,}$/, '').trim();
      if (amounts(l).length || SKIP.test(l) || STREET.test(l)) continue;
      // words the reader made of a logo or a line of stars are short and odd: keep the ones that look like words
      l = l.replace(/,?\s+(?:inc|llc|ltd|corp|gmbh)\.?$/i, ''); const parts = l.split(' ').map(p => p.replace(/[,;:]$/, '')), good = parts.filter(p => /^[\p{L}\d&'’.-]+$/u.test(p) && (/\p{L}{2}/u.test(p) || /^[&\d]+$/.test(p) || /^[A-Z]$/.test(p)));
      while (good.length && /^[\d.-]+$/.test(good[good.length - 1])) good.pop();
      if (good.length < parts.length * 0.6 || good.join('').replace(/[^\p{L}]/gu, '').length < 4 || !/[aeiouyäöü]/i.test(good.join(''))) continue;
      l = good.join(' '); const caps = l === l.toUpperCase();
      return l.split(' ').map((w, i) => (caps ? (i && SMALL.test(w) ? w.toLowerCase() : w.length <= 3 && !/[AEIOUY]/.test(w) ? w : w.toLowerCase().replace(/(^|[-.])\p{L}/gu, c => c.toUpperCase())) : w)).join(' ').slice(0, 60);
    }
    // an online shop's own mail starts with the order: the seller is named further down
    for (const raw of again ? [] : lines) { const m = /\bsold by:?\s+(.+)/i.exec(raw); if (m) { const n = place([m[1]], true); if (n) return n; } }
    return null;
  }

  // What was bought, when the name of the place doesn't say it: the kinds are costs.js's.
  const HINTS = [
    ['gas', /\b(?:unleaded|diesel|gallons?|pump|fuel|octane)\b/i, 'Gas'],
    ['parking', /\b(?:parking|garage|parked|toll)\b/i, 'Parking'],
    ['travel', /\b(?:trip fare|ride|riding|folio|room|zimmer|logis|nights?|boarding|passenger|taxi)\b/i, null],
    ['meals', /\b(?:server|table|guests?|gratuity|dine|entree|sandwich|burger|pizza|latte|coffee(?! beans)|espresso|cappuccino|salad|soup|fries|beer|wine|kellner|tisch|speisen|getr[aä]nke)\b/i, null],
    ['office', /\b(?:postage|stamps?|toner|ink|copy paper|envelopes?|business cards|flyers|printing)\b/i, null],
  ];
  function read(lines, today) {
    lines = (lines || []).map(l => String(l).trim()).filter(Boolean); const all = lines.join('\n');
    const T = total(lines), date = day(lines, today), time = clock(lines), name = place(lines);
    const cur = /€|\bEUR\b|\bMwSt\b/i.test(all) ? 'EUR' : /£|\bGBP\b/i.test(all) ? 'GBP' : /\bCHF\b/.test(all) ? 'CHF' : 'USD';
    const h = HINTS.find(x => x[1].test(all)), kind = h ? h[0] : null;
    const meal = !time ? 'Meal' : time < '10:30' ? 'Breakfast' : time < '15:30' ? 'Lunch' : 'Dinner';
    const word = kind === 'meals' ? meal : h && h[2] && !new RegExp('\\b' + h[2] + '\\b', 'i').test(name || '') ? h[2] : null;
    return { amount: T.amount, sure: T.sure, cur, date, time, place: name, kind, text: name ? (word ? `${word} at ${name}` : name) : word || '' };
  }
  // A second look at the same photo fills only what the first one didn't make out.
  function fill(a, b) {
    if (!a) return b; const o = Object.assign({}, a);
    if (o.amount == null && b.amount != null) { o.amount = b.amount; o.sure = b.sure; o.cur = b.cur; }
    if (!o.date) o.date = b.date; if (!o.time) o.time = b.time;
    if (!o.kind) o.kind = b.kind; if (!o.place && b.place || !o.text) { o.place = o.place || b.place; o.text = b.text || o.text; }
    return o;
  }

  // ---- a 1099-NEC ----
  // The amount is the one under "Nonemployee compensation" (box 1; 1a since the form of December 2026). When that label can't
  // be made out it is the largest on the form: nothing else on it can be more than box 1 (box 7, state income, is the same).
  const LABEL = /^\W*(?:payer|recipient).{0,3}s?\b|^(?:street address|city or town|state or province|country\b|zip or|or foreign|foreign postal|and telephone|telephone n|room or|apt\b|void\b|corrected|omb\b|form\b|\(rev|copy [abc12]\b|account number|2nd tin|fatca)/i;
  const cells = l => String(l).split(/\s{2,}/).map(s => s.trim()).filter(Boolean);
  // A payer's name can come apart: a speck read as "=" and a wide gap make "AETNA =  LIFE INSURANCE COMPANY" two cells. The
  // cells beside it are put back when they end like a company does and the first one doesn't.
  const ENDS = /\b(?:company|companies|co|inc|incorporated|corp|corporation|llc|lp|ltd|plans?)\W*$/i, bare = s => String(s).replace(/(^|\s)[^\w\s&]+(?=\s|$)/g, '$1').replace(/\s+/g, ' ').trim();
  function payerCell(l) {
    const c = cells(l), first = bare(c[0] || ''); if (!/[a-z]/i.test(first) || ENDS.test(first) || LABEL.test(first)) return c[0] || '';
    for (let k = 1, name = first; k < c.length; k++) { const s = bare(c[k]); if (/\d|\$/.test(s) || LABEL.test(s)) break; if (s) name += ' ' + s; if (s && ENDS.test(s)) return name; }
    return c[0] || '';
  }
  // The same company, read from a photo once and from a PDF the next time: up to two letters apart, or one of them cut short
  // ("Aetna" and "Aetna Life Insurance Company"). A name that ends like a company's is whole: "Humana Insurance Company" and
  // "Humana Insurance Company of Kentucky" are two. Which of the names in "seen" it is, or null for a new one.
  function samePayer(seen, name) {
    const flat = s => bare(s).toLowerCase().replace(/[^a-z0-9]/g, ''), b = flat(name);
    const near = a => { if (Math.abs(a.length - b.length) > 2) return false; let row = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length] <= 2; };
    const cut = (short, long) => flat(short).length >= 4 && !ENDS.test(short) && flat(long).startsWith(flat(short));
    const is = seen.find(s => near(flat(s))); if (is != null) return is;
    const part = seen.filter(s => cut(s, name) || cut(name, s)); return part.length === 1 ? part[0] : null;
  }
  // pay, not a cost: a commission statement, by the words such a page has and no receipt does
  function pays(lines) {
    const all = (lines || []).join('\n'), hits = [/\b(?:policy|policies|certificate|contract)\b/i, /\b(?:insured|member|client|subscriber|first name)s?\b/i, /\b(?:renewal|residual|charge\s?back|advance|first year|new business)s?\b/i, /\bpremium\b/i].filter(r => r.test(all)).length;
    return hits >= 2 && /\bcomm(?:ission)?s?\b/i.test(all) && (/\b(?:commissions?|compensation)\s+(?:statement|report|detail)/i.test(all) || (lines || []).filter(l => amounts(l).length).length >= 2);
  }
  function nec(lines) {
    lines = (lines || []).map(l => String(l).trim()).filter(Boolean);
    const all = lines.join('\n'), comp = /n[o0]n\s?emp[l1i]oyee\s+comp/i, misc = /1099\s?-?\s?MISC|miscellaneous\s+(?:information|income)/i, is = comp.test(all) || /1099\s?-?\s?NEC/i.test(all) || /1545-?\s?0116/.test(all);
    const out = { form: is ? 'NEC' : misc.test(all) ? 'MISC' : null, amount: null, year: null, payer: '', near: '' }; if (!out.form) return out;
    // the year: beside or under "For calendar year", else a year standing alone; the form's own revision date isn't it
    const y4 = s => { const m = /(?<![\d,.$-])2\s?0\s?(\d)\s?(\d)(?![\d,.-])/.exec(s.replace(/\(?\s*rev\b[^)]*\)?/ig, ' ').replace(/(?:january|april|november|december)\s+20\d\d/ig, ' ')); return m ? Number('20' + m[1] + m[2]) : null; };
    const at = lines.findIndex(l => /ca[l1i]endar\s+year|tax\s+year/i.test(l));
    if (at >= 0) out.year = y4(lines[at].replace(/^.*?(?:ca[l1i]endar|tax)\s+year/i, '')) || lines.slice(at + 1, at + 4).flatMap(cells).filter(c => c.length < 9).map(y4).find(Boolean) || null;
    if (!out.year) out.year = lines.flatMap(cells).filter(c => /^2\s?0\s?\d\s?\d$/.test(c)).map(y4)[0] || y4((/1099\s?-?\s?(?:NEC|MISC)[^\n]*/i.exec(all) || [''])[0]) || null;
    if (out.year && (out.year < 2015 || out.year > 2099)) out.year = null;
    if (out.form === 'NEC') {
      const money = l => amounts(l).map(a => a.v).filter(v => v > 0), whole = l => { const m = /\$\s?(\d{1,3}(?:,\d{3})+|\d{3,7})(?![\d.,])/.exec(l); return m ? Number(m[1].replace(/,/g, '')) : null; };
      // the title says "Nonemployee Compensation" too, without a box number, and stands above the box
      const spots = lines.map((l, i) => [i, l]).filter(([, l]) => comp.test(l)), box = spots.filter(([, l]) => /(?:^|\s)[1lI|]\s?a?\W{0,3}\s*n[o0]n\s?emp/i.test(l));
      for (const [i, l] of [...box, ...spots]) { const from = l.slice(l.search(comp));
        for (let k = i; k < Math.min(lines.length, i + 5) && out.amount == null; k++) { const s = k === i ? from : lines[k]; if (k > i && /direct sales|go[l1]den|income tax withheld|state (?:tax|income)|cash tips/i.test(s) && !money(s).length) break; const v = money(s); out.amount = v.length ? v[0] : whole(s); }
        if (out.amount != null) break; }
      const top = Math.max(0, ...lines.flatMap(money)); if (out.amount == null && top) out.amount = top;
    }
    // the payer: between its label and the recipient's
    const p = lines.findIndex(l => /payer.{0,3}s?\s+name/i.test(l)), r = lines.findIndex((l, i) => i > p && /recipient.{0,3}s?\s+(?:name|tin|identif)|payer.{0,3}s?\s+(?:tin|identif)/i.test(l));
    const mine = lines.slice(p < 0 ? 0 : p, r < 0 ? undefined : r);
    out.payer = (p < 0 ? '' : mine.map(l => payerCell(l).replace(/^.*(?:telephone n[o0]\.?|payer.{0,3}s?\s+name)(?!,)\s*/i, '')).find(c => /[a-z]{3}/i.test(c) && !LABEL.test(c) && !comp.test(c) && !/^\W*\d|\b[A-Z]{2}\s+\d{5}\b/.test(c))) || '';
    out.payer = out.payer.replace(/[\s.,;|=_~-]+$/, '').slice(0, 60); out.near = mine.join('\n');
    return out;
  }
  // The names on a 1099 are the companies', not the ones on the statements: what else each carrier's paper can say.
  const PAYERS = { Aetna: ['Aetna', 'Accendo'], UnitedHealthcare: ['United HealthCare', 'UnitedHealth', 'UHC'], Anthem: ['Anthem', 'Elevance', 'Rocky Mountain Hospital'], WellCare: ['WellCare', 'Centene'], Cigna: ['Cigna', 'HealthSpring'],
    'Mutual of Omaha': ['Mutual of Omaha', 'United of Omaha', 'Omaha Insurance Company', 'Omaha Supplemental'], GTL: ['Guarantee Trust Life'], 'F&G Life': ['Fidelity & Guaranty Life', 'F&G'], 'Great Western': ['Great Western Insurance'], Kaiser: ['Kaiser'] };
  function payerIn(text, names) {
    const flat = s => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, ''), T = flat(text); let best = null;
    for (const n of names || []) for (const [k, own] of [[n.replace(/\s*\(.*\)/, ''), 1], ...(PAYERS[Object.keys(PAYERS).find(k => k.toLowerCase() === n.toLowerCase())] || []).map(x => [x, 0])]) { const f = flat(k); if (f.length < 3 || !T.includes(f)) continue;
      if (f.length < 5 && !new RegExp('\\b' + k.replace(/[^\w]/g, '\\$&') + '\\b', 'i').test(text)) continue;   // GTL, AIG: a word of its own
      const w = f.length * 2 + own; if (!best || w > best.w) best = { n, w }; else if (w === best.w && n !== best.n) best = { n: null, w }; }
    return best && best.n;
  }

  return { even, unrule, rows, fromBlocks, wordsOf, twice, read, fill, amounts, pays, nec, payerIn, samePayer };
});
