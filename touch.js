'use strict';
// ---- Keep in touch: birthdays, years with you, and the clients you haven't been in touch with ---------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Clients stay with the agent who stays in touch between sales. Three reasons to reach out, from what the agent keeps
// and what the statements say, for every client with a policy in force:
//   birthday  the client's birthday, typed in (or pasted as a list) by the agent: the month and day only. A year that
//             comes with it is dropped before anything is saved.
//   anniv     the day they became your client: the first initial commission on any of their policies. A client whose
//             first policy was written before your earliest statement has no day we can know, so none is shown.
//   checkin   no touch in a year: nothing logged here, no annual review call that reached them (reviews.js), and no new
//             policy written for them, for more than QUIET_DAYS. Most residual first.
// A birthday or a client anniversary is marked done (a card, a call, a text, an email, a visit) or skipped for the
// year; any other touch can be logged on a client too. Each reason has a message template with {first} (their first
// name), {name}, {years} ("5 years") and {since} ("March 2021"), filled in for each client, ready to copy.
//
// A phone number the agent keeps for a client (typed in, or pasted with the birthdays) makes each reason one tap on a
// phone: Call (tel:) or Text with the message already written (sms:). US numbers, 10 digits, kept as digits only.
//
// Med Supp windows: some states let a client with a Medicare Supplement change it around their birthday each year with no
// health questions. Another agent can call them then too, so the clients whose window is open, or opens soon, are listed.
//
// The name they go by (Bob for Robert) is the one every message greets them with, and a second number can be kept with
// whose it is ("daughter Ann"), beside their own.
//
// Saved state: { c: { <client id>: { b?: 'MM-DD', p?: '3035551234', g?: 'Bob', q?: '3035550199', w?: 'daughter Ann', t?: [ { d: 'YYYY-MM-DD', k: kind, v: via, y?: year } ] } },
//   tpl?: { birthday?, anniv?, checkin? } }. A client is a short opaque id (the same hash of the name as reviews.js),
// so no name sits in the saved state; only a template that differs from the default is kept.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const { contacts } = require('./lists.js');
const DAY = 864e5;
const AHEAD_DAYS = 90;            // occasions listed this far ahead
const BEHIND_DAYS = 14;           // a birthday or anniversary missed stays on the list this long (a belated card)
const WEEK_DAYS = 7;
const QUIET_DAYS = 365;           // no touch for longer than this: due a check-in
const MAX_CLIENTS = 5000, MAX_LOG = 24, TPL_MAX = 600, BULK_MAX = 3000, HOME_MAX = 4;
const GOES_MAX = 24, WHOSE_MAX = 30;
const NOTE_MAX = 140;   // a touch's note (what was said on a call): one short line
const ID_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MD_RE = /^(\d{2})-(\d{2})$/;
const PHONE_RE = /^[2-9]\d{2}[2-9]\d{6}$/;   // a US number: area code and exchange never start with 0 or 1
const KINDS = { birthday: 'Birthday', anniv: 'Years with you', checkin: 'Check-in', other: 'Touch' };
const OCCASIONS = ['birthday', 'anniv'];
const VIAS = { card: 'Card', call: 'Call', text: 'Text', email: 'Email', visit: 'Visit', skip: 'Skipped' };
const DONE = { card: 'Card sent', call: 'Called', text: 'Texted', email: 'Emailed', visit: 'Visited', skip: 'Skipped this year' };
const TPL_KINDS = ['birthday', 'anniv', 'checkin'];
const DEFAULT_TPL = {
  birthday: "Happy birthday, {first}! I hope it's a wonderful day and a great year ahead. If anything about your coverage ever comes up, I'm just a call away.",
  anniv: "{first}, it's been {years} since you became my client. Thank you for trusting me with your coverage. If anything has changed, or someone you know needs help with Medicare, I'm always glad to help.",
  checkin: "Hi {first}, it's been a while, so I wanted to check in. How are you doing, and is your plan still working well for you? If anything has changed, I'm here to help.",
};
const LINE_ORDER = ['Medicare Advantage', 'Part D (PDP)', 'Med Supp', 'Dental / Vision', 'Hospital / Supplemental', 'Life / Final Expense', 'Annuity'];
// an annual review that reached the client counts as a touch; "no answer" doesn't
const REVIEW_TOUCH = ['kept', 'changed', 'added', 'declined', 'booked', 'callback'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const round0 = n => { const f = n - Math.floor(n); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+n.toPrecision(15)) : Math.round(n)) + 0; };   // to a whole number: half rounds up (23 of 40 is 57.5%, which a double can hold as 57.4999...: 58), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const arr = a => (Array.isArray(a) ? a : []);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const short = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}`; };
const shortY = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the same scheme as reviews.js and referrals.js): the same
// on the server, the desktop and a phone.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
// The same id as reviews.js, so a client's annual review counts as a touch here.
const clientId = name => hash12('client|' + normName(name));

// ---- names and dates ----
// "SAMPLE, ALICE M" -> "Alice M Sample"; a name without a comma is kept in its order. Each word capitalised.
const cap = w => w.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function plainName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  const i = s.indexOf(',');
  return cap(i >= 0 ? (s.slice(i + 1).trim() + ' ' + s.slice(0, i).trim()).trim() : s);
}
// The first name to greet them by: the first word after the comma that isn't an initial ("SAMPLE, J ALICE" -> "Alice").
function firstName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  const i = s.indexOf(',');
  const words = (i >= 0 ? s.slice(i + 1) : s).split(/[\s.]+/).filter(Boolean);
  const w = words.find(x => x.replace(/[^\p{L}]/gu, '').length > 1) || words[0] || '';
  return cap(w);
}
const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// 'MM-DD' as a real month and day (Feb 29 allowed: it falls on Feb 28 in other years).
function validMD(md) {
  const m = MD_RE.exec(String(md || '')); if (!m) return false;
  const mo = Number(m[1]), d = Number(m[2]);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
}
// The day a month-day falls on in a year (Feb 29 on Feb 28 in a year that has none).
const onYear = (md, y) => (md === '02-29' && !leap(y) ? `${y}-02-28` : `${y}-${md}`);
const yearsText = n => (n === 1 ? 'a year' : `${n} years`);
const sinceText = iso => (validDate(iso) ? `${MONTHS_LONG[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '');
// Fill a template for one client. Unknown words in braces are left as they are.
function fillTemplate(tpl, ctx) {
  ctx = ctx || {};
  return String(tpl || '').replace(/\{(first|name|years|since)\}/g, (m, k) => {
    if (k === 'first') return ctx.first || ctx.name || 'there';
    if (k === 'name') return ctx.name || ctx.first || '';
    if (k === 'years') return ctx.years ? yearsText(ctx.years) : 'a while';
    return ctx.since ? sinceText(ctx.since) : '';
  }).replace(/ +([,.!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

// ---- phone numbers ----
// A typed or pasted US number as its 10 digits, or null: "(303) 555-1234", "303.555.1234", "+1 303 555 1234" and
// "1-303-555-1234 ext 12" all give '3035551234' (an extension is dropped: a text can't reach one).
function normPhone(s) {
  const t = String(s == null ? '' : s).replace(/\s*(?:x|ext\.?|extension)\s*\d{1,6}\s*$/i, '');
  if (/[^\d\s().+\-]/.test(t)) return null;
  let d = t.replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  return PHONE_RE.test(d) ? d : null;
}
const fmtPhone = p => (PHONE_RE.test(String(p || '')) ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : '');
const telHref = p => (PHONE_RE.test(String(p || '')) ? `tel:+1${p}` : '');
// A text with the message written in: "sms:+1...?&body=" opens it ready to send on Android and on an iPhone alike.
const smsHref = (p, body) => (PHONE_RE.test(String(p || '')) ? `sms:+1${p}` + (body ? `?&body=${encodeURIComponent(body)}` : '') : '');
// What a row needs to call or text a client: null with no number on file.
const other = r => (r && r.q ? { phone: r.q, phone_fmt: fmtPhone(r.q), tel: telHref(r.q), who: r.w || '' } : null);   // the second number, and whose it is
const reach = (p, body) => (PHONE_RE.test(String(p || '')) ? { phone: p, phone_fmt: fmtPhone(p), tel: telHref(p), sms: smsHref(p, body) } : null);

// ---- saved state ----
function sanitizeEntry(v, today) {
  if (!isObj(v) || !validDate(v.d) || !own(KINDS, String(v.k)) || !own(VIAS, String(v.v))) return null;
  const e = { d: v.d, k: String(v.k), v: String(v.v) };
  const n = typeof v.n === 'string' ? cleanText(v.n, NOTE_MAX) : ''; if (n) e.n = n;
  if (OCCASIONS.includes(e.k)) {
    const y = Number(v.y); if (!Number.isInteger(y) || y < 2000 || y > 2200) return null;
    e.y = y;
  } else if (e.v === 'skip') return null;
  return e;
}
function sanitizeLog(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) { const e = sanitizeEntry(v); if (e) out.push(e); }
  out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));   // stable: same-day entries keep their order
  return out.slice(-MAX_LOG);
}
function sanitizeRecord(r) {
  if (!isObj(r)) return null;
  const o = {};
  if (validMD(r.b)) o.b = String(r.b);
  if (typeof r.p === 'string' && PHONE_RE.test(r.p)) o.p = r.p;
  const g = goesIn(r.g); if (g) o.g = g;
  if (typeof r.q === 'string' && PHONE_RE.test(r.q) && r.q !== o.p) { o.q = r.q; const w = typeof r.w === 'string' ? cleanText(r.w, WHOSE_MAX) : ''; if (w) o.w = w; }
  const t = sanitizeLog(r.t); if (t.length) o.t = t;
  return kept(o) ? o : null;
}
const lastDate = r => (r.t && r.t.length ? r.t[r.t.length - 1].d : '');
function sanitizeState(state) {
  const out = { c: {} };
  if (!isObj(state)) return out;
  const keep = [];
  if (isObj(state.c)) for (const k of Object.keys(state.c)) {
    if (!ID_RE.test(k) || !own(state.c, k)) continue;
    const r = sanitizeRecord(state.c[k]); if (r) keep.push([k, r]);
  }
  // thousands of clients over the years: keep the ones with a birthday or a number, then the ones touched most lately
  if (keep.length > MAX_CLIENTS) keep.sort((a, b) => (!!(b[1].b || b[1].p || b[1].g || b[1].q) - !!(a[1].b || a[1].p || a[1].g || a[1].q)) || (lastDate(b[1]) < lastDate(a[1]) ? -1 : 1)).splice(MAX_CLIENTS);
  for (const [k, r] of keep) out.c[k] = r;
  if (isObj(state.tpl)) {
    const tpl = {};
    for (const k of TPL_KINDS) {
      if (!own(state.tpl, k) || typeof state.tpl[k] !== 'string') continue;
      const s = cleanText(state.tpl[k], TPL_MAX);
      if (s && s !== DEFAULT_TPL[k]) tpl[k] = s;
    }
    if (Object.keys(tpl).length) out.tpl = tpl;
  }
  return out;
}
const isEmptyState = st => !st || ((!isObj(st.c) || !Object.keys(st.c).length) && (!isObj(st.tpl) || !Object.keys(st.tpl).length));
function need(cond, msg) { if (!cond) throw new Error(msg); }
const kept = r => !!(r.b || r.p || r.g || r.q || (r.t && r.t.length));
// What they go by: a short name, letters first ("Bob", "Mary Jo", "J.R."); anything else is nothing.
const goesIn = v => { const s = typeof v === 'string' ? cleanText(v, GOES_MAX) : ''; return /^\p{L}[\p{L}\p{M}'’. -]*$/u.test(s) ? s : ''; };
// A phone field from the page: '' clears it; anything else must be a US number.
function phoneIn(v) {
  const s = String(v == null ? '' : v).trim();
  if (s === '') return '';
  const p = normPhone(s); need(p, 'a phone number is 10 digits, with the area code');
  return p;
}
function resolveId(o, msg) {
  let id = String(o.id || '');
  if (!ID_RE.test(id) && o.client != null) { const nm = cleanText(o.client, 120); need(nm, msg || 'pick the client'); id = clientId(nm); }
  need(ID_RE.test(id), 'invalid client id');
  return id;
}

/**
 * Apply one change from the agent (returns { state, id?, n?, entry? } with a new, tidied state; throws on bad input).
 *   birthday   {client | id, b, p?}    set a client's birthday ('MM-DD'), or clear it (b: ''); with p, their phone too
 *   details    {client | id, b?, p?, g?, q?, w?}   a client's birthday, phone number, the name they go by, a second number
 *              and whose it is: only the ones sent change ('' clears; without the second number, whose it is goes too)
 *   birthdays  {list: [{client | id, b?, p?}]}   many at once (a pasted list, or its Undo: '' clears; a line with
 *              neither clears the birthday); returns n, how many clients changed
 *   log        {client | id, kind, via, y?, date?, note?}   a touch: kind birthday | anniv (with y, the occasion's year; a
 *              second mark for the same occasion replaces the first; via skip skips it) | checkin | other; note: what
 *              was said, one short line (NOTE_MAX characters, tidied)
 *   remove     {id, i}                 take one touch off a client's log (by its place in the log)
 *   restore    {id, rec}               Undo: put a client's record back as it was (none removes them)
 *   template   {kind, text}            a message template (empty: back to the default)
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  const Y = Number(today.slice(0, 4));
  const room = id => need(st.c[id] || Object.keys(st.c).length < MAX_CLIENTS, `at most ${MAX_CLIENTS} clients`);
  if (action === 'template') {
    const k = String(o.kind || '');
    need(TPL_KINDS.includes(k), 'unknown message');
    const s = cleanText(o.text, TPL_MAX);
    const tpl = Object.assign({}, st.tpl || {});
    if (s && s !== DEFAULT_TPL[k]) tpl[k] = s; else delete tpl[k];
    if (Object.keys(tpl).length) st.tpl = tpl; else delete st.tpl;
    return { state: sanitizeState(st), kind: k };
  }
  if (action === 'birthdays') {
    need(Array.isArray(o.list) && o.list.length, 'nothing to add');
    need(o.list.length <= BULK_MAX, `at most ${BULK_MAX} at once`);
    let n = 0;
    for (const x of o.list) {
      need(isObj(x), 'each birthday needs a client and a day');
      const id = resolveId(x), hasP = x.p != null, hasB = x.b != null || !hasP;
      const b = String(x.b == null ? '' : x.b), p = hasP ? phoneIn(x.p) : null;
      need(!hasB || b === '' || validMD(b), 'a birthday is a month and a day');
      const r = st.c[id] || {};
      if ((hasB && (r.b || '') !== b) || (hasP && (r.p || '') !== p)) n++;
      if (hasB) { if (b) r.b = b; else delete r.b; }
      if (hasP) { if (p) r.p = p; else delete r.p; }
      if (kept(r)) { room(id); st.c[id] = r; } else delete st.c[id];
    }
    return { state: sanitizeState(st), n };
  }
  const id = resolveId(o);
  if (action === 'restore') {
    const r = sanitizeRecord(o.rec);
    if (r) { room(id); st.c[id] = r; } else delete st.c[id];
    return { state: sanitizeState(st), id };
  }
  if (action === 'remove') {
    const r = st.c[id], i = Number(o.i);
    need(r && r.t && Number.isInteger(i) && i >= 0 && i < r.t.length, 'nothing to remove');
    r.t.splice(i, 1); if (!r.t.length) delete r.t;
    if (!kept(r)) delete st.c[id];
    return { state: sanitizeState(st), id };
  }
  if (action === 'birthday' || action === 'details') {
    const hasB = action === 'birthday' || o.b != null, hasP = o.p != null;
    const more = action === 'details' ? ['g', 'q', 'w'].filter(k => o[k] != null) : [];
    need(hasB || hasP || more.length, 'nothing to change');
    const b = String(o.b == null ? '' : o.b), p = hasP ? phoneIn(o.p) : null, q = more.includes('q') ? phoneIn(o.q) : null, g = more.includes('g') ? goesIn(o.g) : null;
    need(!hasB || b === '' || validMD(b), 'a birthday is a month and a day');
    need(g !== '' || String(o.g).trim() === '', 'the name they go by is letters only');
    const r = st.c[id] || {};
    if (hasB) { if (b) r.b = b; else delete r.b; }
    if (hasP) { if (p) r.p = p; else delete r.p; }
    if (g != null) { if (g) r.g = g; else delete r.g; }
    if (q != null) { if (q) r.q = q; else { delete r.q; delete r.w; } }
    if (more.includes('w')) { const w = cleanText(o.w, WHOSE_MAX); if (w && r.q) r.w = w; else delete r.w; }
    need(!r.q || r.q !== r.p, 'the second number is the same as the first');
    if (kept(r)) { room(id); st.c[id] = r; } else delete st.c[id];
    return { state: sanitizeState(st), id };
  }
  need(action === 'log', 'unknown action');
  const kind = String(o.kind || ''), via = String(o.via || '');
  need(own(KINDS, kind), 'pick what the touch was for');
  need(own(VIAS, via), 'pick how you were in touch');
  let d = today;
  if (o.date != null && o.date !== '') { need(validDate(o.date) && o.date >= '2000-01-01', 'the date must be a date'); need(o.date <= today, 'the date can’t be in the future'); d = o.date; }
  const e = { d, k: kind, v: via };
  if (o.note != null) { need(typeof o.note === 'string', 'a note is text'); const n = cleanText(o.note, NOTE_MAX); if (n) e.n = n; }
  if (OCCASIONS.includes(kind)) {
    const y = Number(o.y);
    need(Number.isInteger(y) && y >= Y - 1 && y <= Y + 1, 'which year’s ' + (kind === 'birthday' ? 'birthday' : 'anniversary'));
    e.y = y;
  } else need(via !== 'skip', 'only a birthday or an anniversary can be skipped');
  room(id);
  const r = st.c[id] || {};
  const t = (r.t || []).filter(x => !(e.y && x.k === kind && x.y === e.y));   // one mark per occasion
  t.push(e); r.t = t; st.c[id] = r;
  return { state: sanitizeState(st), id, entry: e };
}

// ---- Med Supp windows ----
// State rules as of December 2026: the NAIC's chart (May 2026), KFF (October 2026) and the states' own pages. at: the window
// starts on the birthday, on the 1st of its month, or `before` days ahead of it; len: days, the first one counted (where a
// state says "a month" or "at least", the shorter reading). own: only their own insurer has to; letter: only the same plan
// letter. from: the first day the rule holds. Not here: Missouri (goes by the policy's own anniversary), and the states
// where the whole year or a fixed season is open (Connecticut, New York, Massachusetts, Maine, Washington and others).
const WINDOWS = {
  CA: { name: 'California', len: 60 }, DE: { name: 'Delaware', before: 30, len: 61 }, ID: { name: 'Idaho', len: 63 },
  IL: { name: 'Illinois', len: 45, own: 1, note: 'ages 65 to 75' }, IN: { name: 'Indiana', before: 28, len: 57, letter: 1 }, KY: { name: 'Kentucky', len: 60, letter: 1 },
  LA: { name: 'Louisiana', len: 63, own: 1 }, MD: { name: 'Maryland', len: 31 }, NV: { name: 'Nevada', month: 1, len: 60 },
  NM: { name: 'New Mexico', month: 1, len: 60, from: '2027-01-01' }, OK: { name: 'Oklahoma', len: 60 }, OR: { name: 'Oregon', before: 30, len: 61 },
  UT: { name: 'Utah', len: 60, own: 1 }, VA: { name: 'Virginia', len: 60, letter: 1 }, WV: { name: 'West Virginia', month: 1, len: 60, own: 1, note: 'every two years' },
  WY: { name: 'Wyoming', len: 63 } };
// The state is read off the phone number's area code: the only thing kept about a client that says where they live.
const AREAS = { CA: '209 213 279 310 323 341 350 357 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 738 747 760 805 818 820 831 837 840 858 909 916 925 949 951',
  DE: '302', ID: '208 986', IL: '217 224 309 312 331 447 464 618 630 708 730 773 779 815 847 861 872', IN: '219 260 317 463 574 765 812 930', KY: '270 364 502 606 859',
  LA: '225 318 337 457 504 985', MD: '227 240 301 410 443 667', NV: '702 725 775', NM: '505 575', OK: '405 539 572 580 918', OR: '458 503 541 971', UT: '385 435 801',
  VA: '276 434 540 571 686 703 757 804 826 948', WV: '304 681', WY: '307' };
const AREA_STATE = {}; for (const s of Object.keys(AREAS)) for (const a of AREAS[s].split(' ')) AREA_STATE[a] = s;
const SOON_DAYS = 60;             // a window opening within this many days is listed
/** The window a client's birthday opens in the state of their phone number: the one open now, or the next. Null without one. */
function switchWindow(md, phone, today) {
  const st = PHONE_RE.test(String(phone || '')) && validMD(md) ? AREA_STATE[String(phone).slice(0, 3)] : null; if (!st) return null;
  const R = WINDOWS[st], Y = Number(today.slice(0, 4));
  for (let y = Y - 1; y <= Y + 2; y++) {
    const b = onYear(md, y); let opens = R.month ? b.slice(0, 8) + '01' : addDays(b, -(R.before || 0)); const closes = addDays(opens, R.len - 1);
    if (R.from && opens < R.from) opens = R.from;
    if (closes >= today && closes >= opens) return { st, state: R.name, opens, closes, open: opens <= today, in: Math.max(0, days(today, opens)), left: days(today, closes), own: !!R.own, letter: !!R.letter, note: R.note || '' };
  }
  return null;
}
const windowMsg = (first, w) => `Hi ${first}, ${w.open ? `until ${MONTHS_LONG[Number(w.closes.slice(5, 7)) - 1]} ${Number(w.closes.slice(8))}` : `from ${MONTHS_LONG[Number(w.opens.slice(5, 7)) - 1]} ${Number(w.opens.slice(8))}`} you can change your Medicare Supplement plan${w.own ? ' with your insurance company' : ''} with no health questions. Would you like me to check what that could save you?`;

// ---- the book ----
// In force: not charged back or lost, and paying residual (or written lately and waiting for it), as reviews.js.
function inForce(p, t0) {
  if (p.hasChargeback || p.loss_type) return false;
  if (p.status === 'Yes') return true;
  if (p.status !== 'No Residual') return false;
  return p.family === 'Annuity' || (!!p.firstAdvance && t0 - ms(p.firstAdvance) <= 456 * DAY);
}
// Rough yearly value of a residual stream (average payment x how often it pays), as in reviews.js.
function annualResidual(p) {
  const n = p.residualPayments || 0;
  if (!(p.residual > 0) || !n) return 0;
  const span = p.firstResidual && p.lastResidual ? (ms(p.lastResidual) - ms(p.firstResidual)) / DAY : 0;
  const perYear = (n > 1 && span > 0) ? Math.min(52, Math.max(1, 365 / (span / (n - 1)))) : 12;
  return round2(p.residual / n * perYear);
}
const entryLabel = e => (OCCASIONS.includes(e.k) ? `${KINDS[e.k]} ${e.y}: ${DONE[e.v].toLowerCase()}` : `${KINDS[e.k]}: ${VIAS[e.v].toLowerCase()}`);

/**
 * state: the saved log. pols: the book's policies (aggregate's lifecycle rows). opts: { today, asOf (the newest
 * statement, for what's in force), reviews (the annual reviews' saved log: a review that reached the client is a touch),
 * checkins (the New clients log, newclients.js: so is a check-in call that did), lists (the call lists' saved state,
 * lists.js: so is someone reached or texted from one) }.
 */
function buildTouch(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const asOf = validDate(opts.asOf) ? opts.asOf : today;
  const t0 = ms(asOf < today ? asOf : today);
  const st = sanitizeState(state);
  const tpl = Object.assign({}, DEFAULT_TPL, st.tpl || {});
  const rv = isObj(opts.reviews) && isObj(opts.reviews.c) ? opts.reviews.c : {};
  const listed = contacts(opts.lists);
  const checkins = isObj(opts.checkins) && isObj(opts.checkins.c) ? opts.checkins.c : {};
  const Y = Number(today.slice(0, 4));
  const from = addDays(today, -BEHIND_DAYS), to = addDays(today, AHEAD_DAYS), yearAgo = addDays(today, -QUIET_DAYS);

  // every client, with what their policies say: in force or not, since when, their newest sale
  const by = new Map();
  for (const p of (pols || [])) {
    if (!p || !p.client) continue;
    const c = by.get(p.client) || { client: p.client, active: 0, fams: new Set(), carriers: new Set(), residual_year: 0, firstAdv: null, firstAny: null, lastAdv: null };
    const start = p.firstAdvance || p.firstResidual || null;
    if (p.firstAdvance && (!c.firstAdv || p.firstAdvance < c.firstAdv)) c.firstAdv = p.firstAdvance;
    if (p.firstAdvance && (!c.lastAdv || p.firstAdvance > c.lastAdv)) c.lastAdv = p.firstAdvance;
    if (start && (!c.firstAny || start < c.firstAny)) c.firstAny = start;
    if (inForce(p, t0)) {
      c.active++; if (p.family) c.fams.add(p.family); if (p.carrier) c.carriers.add(p.carrier);
      c.residual_year += annualResidual(p);
    }
    by.set(p.client, c);
  }
  const out = { today, as_of: asOf, kinds: KINDS, vias: VIAS, done_labels: DONE, templates: tpl, default_templates: DEFAULT_TPL,
    ahead_days: AHEAD_DAYS, behind_days: BEHIND_DAYS, quiet_days: QUIET_DAYS, clients: [], upcoming: [], windows: [], months: [], totals: null, home: null, reach: {}, goes: {} };
  // every client on the statements with a number kept (in force or not: a lapse's save call too), by name, for Call and
  // Text on the other pages (Follow-ups, Annual reviews, Retention, the client page); a plain text there, no message
  for (const c of by.values()) { const r = st.c[clientId(c.client)]; if (r && r.p) out.reach[c.client] = Object.assign(reach(r.p, ''), r.q ? { alt: other(r) } : {}, r.g ? { goes: r.g } : {}); if (r && r.g) out.goes[c.client] = r.g; }
  const viaYear = {};
  for (const k of Object.keys(VIAS)) if (k !== 'skip') viaYear[k] = 0;
  let touchesYear = 0;
  for (const c of by.values()) {
    if (!c.active) continue;
    const id = clientId(c.client), rec = st.c[id] || {}, log = rec.t || [];
    // the day they became your client: their first initial commission, when nothing of theirs started before it
    const since = c.firstAdv && c.firstAdv <= c.firstAny ? c.firstAdv : null;
    let years = 0;
    if (since) { years = Y - Number(since.slice(0, 4)); if (today < onYear(since.slice(5), Y)) years--; }
    // the last touch: one logged here (not a skip), an annual review that reached them, or a new policy written
    let last = null, lastHow = '', note = null;
    for (const e of log) if (e.n && (!note || e.d >= note.d)) note = { d: e.d, n: e.n, v: e.v };
    for (const e of log) if (e.v !== 'skip' && (!last || e.d >= last)) { last = e.d; lastHow = e.v; }
    for (const e of (Array.isArray(rv[id]) ? rv[id] : [])) if (e && REVIEW_TOUCH.includes(e.o) && validDate(e.d) && e.d <= today && (!last || e.d > last)) { last = e.d; lastHow = 'review'; }
    const met = checkins[id] ? arr(checkins[id].t).filter(e => e && (e.o === 'ok' || e.o === 'help') && validDate(e.d) && e.d <= today).map(e => e.d).sort().pop() : null;   // a check-in call on New clients
    if (met && (!last || met > last)) { last = met; lastHow = 'call'; }
    const on = own(listed, id) && listed[id].d <= today ? listed[id] : null;   // from a call list
    if (on && (!last || on.d > last)) { last = on.d; lastHow = on.v; }
    if (c.lastAdv && c.lastAdv <= today && (!last || c.lastAdv > last)) { last = c.lastAdv; lastHow = 'sale'; }
    for (const e of log) if (e.v !== 'skip' && e.d > yearAgo) { touchesYear++; viaYear[e.v]++; }
    // in touch within the year; with no touch at all, a client who came before your statements is due one
    const quiet = !last || last <= yearAgo;
    const first = rec.g || firstName(c.client), name = plainName(c.client);
    let bNext = null;
    if (rec.b) { bNext = onYear(rec.b, Y); if (bNext < today) bNext = onYear(rec.b, Y + 1); }
    const C = { id, client: c.client, first, name, lines: LINE_ORDER.filter(f => c.fams.has(f)).concat([...c.fams].filter(f => !LINE_ORDER.includes(f)).sort()),
      carriers: [...c.carriers].sort(), policies: c.active, residual_year: round2(c.residual_year), since, years: since ? years : null,
      b: rec.b || null, phone: rec.p || null, phone_fmt: rec.p ? fmtPhone(rec.p) : null, goes: rec.g || null, alt: other(rec), birthday_next: bNext, last_touch: last, last_how: lastHow, last_note: note, quiet, quiet_days: last ? days(last, today) : null,
      touches_year: log.filter(e => e.v !== 'skip' && e.d > yearAgo).length,
      history: log.map((e, i) => ({ i, d: e.d, k: e.k, v: e.v, y: e.y || null, n: e.n || null, label: entryLabel(e) })).reverse(),
      msg_checkin: fillTemplate(tpl.checkin, { first, name, years: since ? years : 0, since }) };
    const rc = reach(rec.p, C.msg_checkin); C.tel = rc ? rc.tel : null; C.sms = rc ? rc.sms : null;
    out.clients.push(C);
    const w = c.fams.has('Med Supp') ? switchWindow(rec.b, rec.p, today) : null;
    if (w && w.in <= SOON_DAYS) { const msg = windowMsg(first, w), r = reach(rec.p, msg); out.windows.push(Object.assign({ cid: id, client: c.client, first, name, residual_year: C.residual_year, msg, phone_fmt: r.phone_fmt, tel: r.tel, sms: r.sms, last_touch: last, last_how: lastHow }, w)); }
    // this client's birthday and anniversary, from BEHIND_DAYS ago to AHEAD_DAYS ahead
    const occ = [];
    if (rec.b) for (let y = Y - 1; y <= Y + 1; y++) { const d = onYear(rec.b, y); if (d >= from && d <= to) occ.push({ kind: 'birthday', d, y }); }
    if (since) for (let y = Y - 1; y <= Y + 1; y++) {
      const d = onYear(since.slice(5), y), n = y - Number(since.slice(0, 4));
      if (n >= 1 && d >= from && d <= to) occ.push({ kind: 'anniv', d, y, n });
    }
    for (const o of occ) {
      const mark = log.filter(e => e.k === o.kind && e.y === o.y).pop() || null;
      const status = !mark ? 'open' : mark.v === 'skip' ? 'skipped' : 'done';
      const ctx = { first, name, years: o.n || (since ? years : 0), since }, msg = fillTemplate(tpl[o.kind], ctx), rc = reach(rec.p, msg);
      out.upcoming.push({ id: hash12(`${o.kind}|${id}|${o.y}`), kind: o.kind, cid: id, client: c.client, first, name, date: o.d, y: o.y, in: days(today, o.d),
        years: o.n || null, since, lines: C.lines, status, done: mark ? { d: mark.d, v: mark.v, label: DONE[mark.v] } : null,
        missed: status === 'open' && o.d < today, msg, phone: rc ? rc.phone : null, phone_fmt: rc ? rc.phone_fmt : null, tel: rc ? rc.tel : null, sms: rc ? rc.sms : null });
    }
  }
  out.clients.sort((a, b) => (a.client < b.client ? -1 : a.client > b.client ? 1 : 0));
  out.upcoming.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (a.kind === b.kind ? 0 : a.kind === 'birthday' ? -1 : 1) || (a.client < b.client ? -1 : 1));

  out.windows.sort((a, b) => (a.open === b.open ? 0 : a.open ? -1 : 1) || (a.open ? a.left - b.left : a.in - b.in) || (a.client < b.client ? -1 : 1));   // open ones first, the soonest to close

  // a birthday inside its window says so (the agenda repeats it)
  for (const o of out.upcoming) { const w = o.kind === 'birthday' && out.windows.find(x => x.cid === o.cid); if (w && w.opens <= o.date && o.date <= w.closes) o.win = { state: w.state, closes: w.closes }; }

  // the year ahead: birthdays and anniversaries in each of the next 12 months (cards to buy), from this month
  const C = out.clients;
  for (let i = 0; i < 12; i++) {
    const m0 = (Number(today.slice(5, 7)) - 1 + i), y = Y + Math.floor(m0 / 12), m = m0 % 12, mm = String(m + 1).padStart(2, '0');
    let b = 0, a = 0;
    for (const c of C) {
      if (c.b && c.b.slice(0, 2) === mm) b++;
      if (c.since && c.since.slice(5, 7) === mm && y > Number(c.since.slice(0, 4))) a++;
    }
    out.months.push({ month: `${y}-${mm}`, label: MONTHS[m], year: y, birthdays: b, anniv: a, now: i === 0 });
  }

  // the numbers
  const U = out.upcoming, open = U.filter(o => o.status === 'open');
  const T = { clients: C.length, with_birthday: C.filter(c => c.b).length, with_phone: C.filter(c => c.phone).length, known_since: C.filter(c => c.since).length,
    reached: C.filter(c => !c.quiet).length, quiet: C.filter(c => c.quiet).length, reached_pct: 0,
    today: open.filter(o => o.in === 0).length, week: open.filter(o => o.in >= 0 && o.in <= WEEK_DAYS).length,
    week_birthdays: open.filter(o => o.in >= 0 && o.in <= WEEK_DAYS && o.kind === 'birthday').length,
    week_anniv: open.filter(o => o.in >= 0 && o.in <= WEEK_DAYS && o.kind === 'anniv').length,
    month: open.filter(o => o.in >= 0 && o.in <= 30).length, missed: open.filter(o => o.in < 0).length,
    done: U.filter(o => o.status === 'done').length, skipped: U.filter(o => o.status === 'skipped').length,
    touches_year: touchesYear, by_via: viaYear, residual_quiet: round2(C.filter(c => c.quiet).reduce((s, c) => s + c.residual_year, 0)) };
  T.reached_pct = T.clients ? round0(T.reached / T.clients * 100) : 0;
  out.totals = T;
  out.home = touchHome(out);
  return out;
}

// Home: the birthdays and client anniversaries this week (today first), then the ones missed in the last week. Null
// when there are none open.
function touchHome(D) {
  const open = D.upcoming.filter(o => o.status === 'open' && o.in >= -WEEK_DAYS && o.in <= WEEK_DAYS);
  if (!open.length) return null;
  const T = D.totals;
  const rank = o => (o.in >= 0 ? 0 : 1);
  const rows = open.slice().sort((a, b) => rank(a) - rank(b) || (rank(a) ? b.in - a.in : a.in - b.in) || (a.client < b.client ? -1 : 1)).slice(0, HOME_MAX)
    .map(o => ({ id: o.id, cid: o.cid, kind: o.kind, client: o.client, in: o.in, date: o.date, tel: o.tel, sms: o.sms,
      tag: o.in === 0 ? 'Today' : o.in === 1 ? 'Tomorrow' : o.in > 0 ? `In ${o.in} days` : 'Missed',
      text: o.kind === 'birthday' ? (o.in === 0 ? 'Birthday today' : o.in > 0 ? `Birthday ${short(o.date)}` : `Birthday was ${short(o.date)}: a belated card`)
        : (o.in < 0 ? `${yearsText(o.years).replace(/^a /, '1 ')} with you on ${short(o.date)}: a late thank-you` : `${yearsText(o.years).replace(/^a /, '1 ')} with you ${o.in === 0 ? 'today' : 'on ' + short(o.date)}`) }));
  const say = (b, a) => [b ? plural(b, 'birthday', 'birthdays') : '', a ? plural(a, 'anniversary', 'anniversaries') : ''].filter(Boolean).join(', ');
  const missed = open.filter(o => o.in < 0), missedWeek = missed.length;
  const title = T.week ? `${say(T.week_birthdays, T.week_anniv)} this week`
    : `${say(missed.filter(o => o.kind === 'birthday').length, missed.filter(o => o.kind === 'anniv').length)} missed this week`;
  return { title, top: `In touch with ${T.reached} of ${plural(T.clients, 'client', 'clients')} in the last year` + (missedWeek && T.week ? ` · ${missedWeek} missed` : ''),
    pct: T.reached_pct, rows, more: Math.max(0, open.length - rows.length) };
}

module.exports = { buildTouch, touchHome, applyAction, sanitizeState, isEmptyState, clientId, firstName, plainName, fillTemplate, validMD, onYear,
  normPhone, fmtPhone, telHref, smsHref, switchWindow, WINDOWS, SOON_DAYS,
  KINDS, VIAS, DONE, DEFAULT_TPL, TPL_KINDS, AHEAD_DAYS, BEHIND_DAYS, QUIET_DAYS, MAX_CLIENTS, MAX_LOG, TPL_MAX, BULK_MAX, NOTE_MAX, GOES_MAX, WHOSE_MAX, entryLabel, shortY };
