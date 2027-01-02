// ---- To-dos: the agent's own things to do, for a client or not, typed in plain words ------------------------------
// The same file in Roost and HiStak; only where the list is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings). It runs on the server (the list, in the summary as DATA.todos,
// and on the Agenda) and in the page (reading what is typed, as it is typed), so it has no Node modules and no I/O.
//
// Every other page's dates come from the statements or its own form. A promise made on the phone ("I'll call you
// Thursday about the dental card") had nowhere to go. Here it's one line:
//   "call Alice Sample thursday 2pm about her dental card"   -> Call Alice Sample about her dental card, Thu 2:00 PM
//   "every 3 months check in with Bo Example"                -> repeats; done once, it moves to the next date
// parseQuick() reads the day, the time, how often it repeats and which client it's about; with no day it is today, and
// a name that fits several clients comes back as choices to pick from.
//
// And a note to know before calling a client ("prefers mornings, husband is Bo"), one per client, kept until changed.
//
// Saved state: { i: [ { id, t: text, d: 'YYYY-MM-DD', h?: 'HH:MM', r?: '2w', a?: 31, c?: client id, x?: done on } ],
//   n?: { <client id>: 'note' } }. A client is a short opaque id (the same hash of the name as touch.js) and stands in
// the text as {c}, so no client's name is written by the app; r is every N days/weeks/months/years; a is the day of
// the month a monthly or yearly one belongs to (the 31st stays the 31st after a short month).
//
// An appointment is a to-do with a place: "meet Alice Sample Thursday 2pm at 12 Oak St". It has more to it than being
// done: a text to confirm it, a reminder an hour before instead of at its time, and afterwards whether they were there.
//   m: how you meet (HOWS), w?: where (an address, a place, a video link), p?: a prospect's or a Turning 65 person's id
//   (q12, p3) when it isn't a client, s?: the day a text to confirm went out, k?: 1 once they said yes,
//   o?: kept or noshow, on a done one. And t?: { confirm, missed, offer }, the agent's own words for the texts, and me?: the
//   agent's card { n: name, o: agency, p: ten digits, e: email, w: website, a: the address on their letters } (card.js).
//
// Before there is a time: a to-do for someone can hold the times offered to them, f?: ['YYYY-MM-DDTHH:MM', up to three].
// freeTimes() finds them in the agent's working hours, h?: { a: from, b: to, d: '12345' the days }, around everything that
// has a time already, the times others were offered among it, and not on a holiday.
//
// And the calls made in Call mode, k?: { g?: how many a week is the goal, l: ['2612261012r', ...] } : the day and time on the
// agent's own clock and how it went (CALLS), nothing about who. callStats() adds them up: this week, what calls turn into,
// and the time of day people pick up.
//
// And what's set aside on Home's list to close out a year, y?: { '2026': ['costs'] } (CLOSE_STEPS; the page works out the rest).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Todos = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 864e5;
  const TEXT_MAX = 160, NOTE_MAX = 300;
  const ALL_MAX = 12;               // to-dos added in one go
  const MAX_OPEN = 500, MAX_DONE = 200, DONE_DAYS = 90, APPT_DAYS = 550, MAX_APPTS = 1000, MAX_NOTES = 5000, MAX_AHEAD_YEARS = 10;
  const HOME_DONE = 20;             // done ones the page is given to look back at
  const ID_RE = /^[a-f0-9]{12}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/, TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/, REP_RE = /^([1-9]\d?)([dwmy])$/;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const HOWS = { home: 'At their home', office: 'At your office', phone: 'By phone', video: 'On video', place: 'Somewhere else', open: 'Place not set' };
  const OUTS = { kept: 'Kept', noshow: 'No-show' }, PID_RE = /^[qp][0-9]{1,6}$/, WHERE_MAX = 160, WORDS_MAX = 400;
  const OFFER_MAX = 3, OFFER_RE = /^(\d{4}-\d{2}-\d{2})T(([01]\d|2[0-3]):[0-5]\d)$/, HOURS = { a: '09:00', b: '17:00', d: '12345' };
  const APPT_AHEAD = 60;            // reminded this many minutes before
  const WORDING = {
    confirm: 'Hi {first}, this is to confirm our appointment {when}{place}. Does that still work for you?',
    missed: 'Hi {first}, sorry we missed each other {when}. When would be a better time for you?',
    offer: 'Hi {first}, would one of these times work for you: {times}? If not, tell me what does.',
  };
  // The same once the agent's own card is filled in: a new number on someone's phone says who it is.
  const WORDING_ME = {
    confirm: 'Hi {first}, it’s {me}. This is to confirm our appointment {when}{place}. Does that still work for you?',
    missed: 'Hi {first}, it’s {me}. Sorry we missed each other {when}. When would be a better time for you?',
    offer: 'Hi {first}, it’s {me}. Would one of these times work for you: {times}? If not, tell me what does.',
  };
  // For a client labelled Spanish (lists.js); the agent's own words for them are kept under the kind and "Es".
  const WORDING_ES = {
    confirm: 'Hola, {first}. Le escribo para confirmar nuestra cita {when}{place}. ¿Todavía le conviene?',
    missed: 'Hola, {first}. Siento que no pudimos vernos {when}. ¿Cuándo le convendría más?',
    offer: 'Hola, {first}. ¿Le conviene alguno de estos horarios: {times}? Si no, dígame cuál le queda mejor.',
  };
  const usual = (k, me) => (/Es$/.test(k) ? WORDING_ES[k.slice(0, -2)].replace('{first}.', me ? '{first}. Soy {me}.' : '{first}.') : (me ? WORDING_ME : WORDING)[k]);
  const WORD_KEYS = Object.keys(WORDING).flatMap(k => [k, k + 'Es']), usuals = me => Object.fromEntries(WORD_KEYS.map(k => [k, usual(k, me)]));
  // What somebody who sells for more than one company has to say before Medicare Advantage or Part D benefits are talked about
  // (42 CFR 422.2267(e)(41), as changed for 2027: from October 1, 2026 before the benefits instead of in the first minute, and
  // without the State Health Insurance Program). x companies, y plans, as a number or from and to; every: all there are in the area.
  const COUNT_RE = /^[1-9]\d{0,2}(?:-[1-9]\d{0,2})?$/, countOf = s => { const c = String(s == null ? '' : s).replace(/\s*(?:to|-|\u2013)\s*/g, '-').trim(); return COUNT_RE.test(c) && !(c.includes('-') && Number(c.split('-')[0]) >= Number(c.split('-')[1])) ? c : ''; };
  function medicareWords(x, y, every) {
    const a = countOf(x), b = countOf(y); if (!a || !b || a === '1') return '';
    const we = `urrently we represent ${a.replace('-', ' to ')} organizations which offer ${b.replace('-', ' to ')} products in your area.`;
    return every ? `C${we} You can always contact Medicare.gov or 1-800-MEDICARE for help with plan choices.` : `We do not offer every plan available in your area. C${we} Please contact Medicare.gov or 1-800-MEDICARE to get information on all of your options.`;
  }
  const ME_MAX = 60, MAIL_RE = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[a-z]{2,}$/i, WEB_RE = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"]*)?$/i;
  const CALLS = { a: 'an appointment', r: 'reached', v: 'a voicemail', n: 'no answer' }, CALL_RE = /^\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[01]\d|2[0-3])[0-5]\d[arvn]$/, CALL_AT = /^20(\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
  const CLOSE_STEPS = ['costs', 'forms', 'goal', 'nec', 'put', 'stmts', 'tax'], CLOSE_YEARS = 2;
  const CALL_DAYS = 200, MAX_CALLS = 6000, CALL_GOAL_MAX = 999;
  const UNIT = { d: 'day', w: 'week', m: 'month', y: 'year' };

  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const ms = d => Date.parse(d + 'T00:00:00Z');
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (d, n) => iso(ms(d) + n * DAY);
  const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
  const todayISO = () => { const d = new Date(); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };   // the day here, not in UTC
  const validDate = s => typeof s === 'string' && DATE_RE.test(s) && !isNaN(ms(s)) && iso(ms(s)) === s;
  const pad = n => String(n).padStart(2, '0');
  const monthDays = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m is 1-12
  const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
  function need(cond, msg) { if (!cond) throw new Error(msg); }
  // 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the same scheme, and the same client id, as touch.js).
  function fnv(str, seed) {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
  const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
  const clientId = name => hash12('client|' + normName(name));

  // "SAMPLE, ALICE M" -> "Alice M Sample"; a name without a comma is kept in its order.
  const cap = w => w.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  function plainName(name) {
    const s = String(name || '').trim().replace(/\s+/g, ' '), i = s.indexOf(',');
    return cap(i >= 0 ? (s.slice(i + 1).trim() + ' ' + s.slice(0, i).trim()).trim() : s);
  }
  // The words a client is called by: { first, last: [words] }, initials left out.
  function nameParts(name) {
    const s = String(name || '').trim().toLowerCase(), i = s.indexOf(',');
    const words = t => (t.match(/[\p{L}'’-]+/gu) || []).filter(w => w.replace(/[^\p{L}]/gu, '').length > 1 && !/^(jr|sr|ii|iii|iv)$/.test(w));
    if (i >= 0) return { first: words(s.slice(i + 1))[0] || '', last: words(s.slice(0, i)) };
    const w = words(s); return { first: w.length > 1 ? w[0] : '', last: w.length > 1 ? w.slice(1) : w };
  }

  // ---- how it reads ----
  function fmtTime(h) { const p = String(h).split(':').map(Number); return `${p[0] % 12 || 12}:${pad(p[1])} ${p[0] < 12 ? 'AM' : 'PM'}`; }
  function fmtDay(d, today) {
    const n = daysBetween(today, d), t = new Date(ms(d));
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    return `${WEEKDAYS[t.getUTCDay()]}, ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}${d.slice(0, 4) !== today.slice(0, 4) ? `, ${d.slice(0, 4)}` : ''}`;
  }
  function repeatLabel(r) {
    const m = REP_RE.exec(String(r || '')); if (!m) return '';
    return m[1] === '1' ? `Every ${UNIT[m[2]]}` : `Every ${m[1]} ${UNIT[m[2]]}s`;
  }
  // The line as it's shown: the client's name where {c} stands, or in front when the text doesn't say it.
  function titleOf(t, name) {
    const s = String(t || '');
    if (s.includes('{c}')) return s.split('{c}').join(name || 'your client');
    return name ? `${name}: ${s}` : s;
  }

  // ---- repeating ----
  function addMonths(d, n, anchor) {
    let y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
    return `${y}-${pad(m)}-${pad(Math.min(anchor || Number(d.slice(8)), monthDays(y, m)))}`;
  }
  // The next date of a repeating one: at least one step on, and after today (one done late doesn't come back late).
  function nextDate(d, r, today, anchor) {
    const m = REP_RE.exec(String(r || '')); if (!m) return null;
    const n = Number(m[1]);
    let out = d;
    if (m[2] === 'd' || m[2] === 'w') {
      const step = n * (m[2] === 'w' ? 7 : 1), late = daysBetween(d, today);
      out = addDays(d, step * Math.max(1, Math.floor(late / step) + 1));
    } else {
      const step = n * (m[2] === 'y' ? 12 : 1);
      for (let k = 1; k < 2400; k++) { out = addMonths(d, step * k, anchor); if (out > today) break; }
    }
    return out;
  }

  // ---- reading what is typed ----
  const WD = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tues: 2, tue: 2, wednesday: 3, weds: 3, wed: 3, thursday: 4, thurs: 4, thur: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
  const WD_RE = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|weds|wed|thurs|thur|thu|fri|sat)';
  const MON = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  const MON_RE = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
  const NUM_RE = '(\\d{1,2}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)';
  const TOD = { morning: '09:00', afternoon: '14:00', evening: '18:00', night: '18:00' };
  const END = '(?=$|[\\s,.;:!?)])';
  const numOf = s => (/^\d+$/.test(s) ? Number(s) : NUM[s.toLowerCase()] || 0);
  const nextWd = (today, wd, atLeast) => { let n = (wd - new Date(ms(today)).getUTCDay() + 7) % 7; if (n < atLeast) n += 7; return addDays(today, n); };
  const mondayOf = d => addDays(d, -((new Date(ms(d)).getUTCDay() + 6) % 7));
  function ymd(y, m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= monthDays(y, m) ? `${y}-${pad(m)}-${pad(d)}` : null; }
  // a month and day with no year: the next one from today
  function nextMD(today, m, d, yr) {
    const Y = Number(today.slice(0, 4));
    if (yr) return ymd(Number(yr) < 100 ? 2000 + Number(yr) : Number(yr), m, d);
    for (let y = Y; y <= Y + 4; y++) { const x = ymd(y, m, d); if (x && x >= today) return x; }
    return null;
  }
  function nextDom(today, d) {
    let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
    for (let i = 0; i < 13; i++) { const x = ymd(y, m, d); if (x && x >= today) return x; if (++m > 12) { m = 1; y++; } }
    return null;
  }
  // each: [pattern, (match, today) => a date or null (null: not a day after all, left in the text)]
  const DAYS = [
    [`(?:(?:on|by|due|for)\\s+)?(?:the\\s+)?day after tomorrow`, (m, t) => addDays(t, 2)],
    [`(?:(?:on|by|due|for)\\s+)?(today|tonight|tomorrow|tmrw|tmw|tomorow)`, (m, t) => (/^to(day|night)/i.test(m[1]) ? t : addDays(t, 1))],
    [`(?:(?:on|by|due|for)\\s+)?next\\s+${WD_RE}`, (m, t) => addDays(mondayOf(t), 7 + (WD[m[1].toLowerCase()] + 6) % 7)],
    [`(?:(?:on|by|due|for)\\s+)?this\\s+${WD_RE}`, (m, t) => nextWd(t, WD[m[1].toLowerCase()], 0)],
    [`(?:(?:on|by|due|for)\\s+)?(?:this|the)\\s+weekend`, (m, t) => nextWd(t, 6, 0)],
    [`(?:in\\s+)${NUM_RE}\\s+(day|week|month|year)s?`, (m, t) => { const n = numOf(m[1]), u = m[2].toLowerCase(); return !n ? null : u === 'day' ? addDays(t, n) : u === 'week' ? addDays(t, 7 * n) : addMonths(t, n * (u === 'year' ? 12 : 1)); }],
    [`${NUM_RE}\\s+(day|week|month|year)s?\\s+from\\s+(?:now|today)`, (m, t) => { const n = numOf(m[1]), u = m[2].toLowerCase(); return !n ? null : u === 'day' ? addDays(t, n) : u === 'week' ? addDays(t, 7 * n) : addMonths(t, n * (u === 'year' ? 12 : 1)); }],
    [`(?:(?:by|due)\\s+)?next\\s+week`, (m, t) => addDays(mondayOf(t), 7)],
    [`(?:(?:by|due)\\s+)?next\\s+month`, (m, t) => addMonths(t.slice(0, 8) + '01', 1)],
    [`(?:(?:by|at|due)\\s+)?(?:the\\s+)?end of (?:the\\s+|this\\s+)?month`, (m, t) => t.slice(0, 8) + pad(monthDays(Number(t.slice(0, 4)), Number(t.slice(5, 7))))],
    [`(?:(?:by|at|due)\\s+)?(?:the\\s+)?end of (?:the\\s+|this\\s+)?week`, (m, t) => nextWd(t, 5, 0)],
    [`(?:(?:on|by|due)\\s+)?${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?`, (m, t) => nextMD(t, MON[m[1].toLowerCase()], Number(m[2]), m[3])],
    [`(?:(?:on|by|due)\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON_RE}(?:,?\\s+(20\\d\\d))?`, (m, t) => nextMD(t, MON[m[2].toLowerCase()], Number(m[1]), m[3])],
    [`(?:(?:on|by|due)\\s+)?(20\\d\\d)-(\\d{2})-(\\d{2})`, m => ymd(Number(m[1]), Number(m[2]), Number(m[3]))],
    [`(?:(?:on|by|due)\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?`, (m, t) => nextMD(t, Number(m[1]), Number(m[2]), m[3])],
    [`(?:on|by|due)\\s+the\\s+(\\d{1,2})(?:st|nd|rd|th)`, (m, t) => nextDom(t, Number(m[1]))],
    [`(?:(?:on|by|due|for)\\s+)?${WD_RE}(?!\\s+life)`, (m, t) => nextWd(t, WD[m[1].toLowerCase()], 1)],
  ];
  // Only these can take a verb's place in front of a client's first or last name typed alone.
  const CUES = new Set(['call', 'text', 'email', 'phone', 'ring', 'visit', 'see', 'meet', 'with', 'for', 'remind', 'ask', 'tell', 'to', 'mail', 'thank', 'on', 'about', 'congratulate', 'send', 'invite', 'help', 'bring']);
  const STRONG = new Set(['call', 'text', 'email', 'phone', 'ring', 'visit', 'meet', 'with', 'remind', 'ask', 'tell', 'thank']);
  // first and last names that are everyday words too: they need a clear cue
  const WORDS = new Set(['will', 'mark', 'bill', 'grant', 'may', 'hope', 'faith', 'art', 'rose', 'sue', 'pat', 'rich', 'frank', 'grace', 'april', 'june', 'chase', 'joy', 'drew', 'dale', 'carry', 'page', 'price', 'cash', 'day', 'love', 'long', 'short', 'best', 'good', 'new', 'old', 'home', 'house', 'field', 'ford', 'card', 'case', 'cost', 'plan', 'part', 'her', 'his', 'him', 'them', 'their', 'the', 'and', 'an', 'all', 'more', 'back', 'small', 'little', 'young', 'white', 'black', 'brown', 'green', 'gray', 'king', 'major', 'church', 'bank', 'post', 'law', 'west', 'east', 'north', 'south', 'summer', 'winter', 'christmas', 'monday', 'friday', 'medicare', 'dental', 'vision', 'life', 'quote', 'renewal']);

  const tokens = s => { const out = [], re = /[\p{L}][\p{L}'’-]*/gu; let m; while ((m = re.exec(s))) { const poss = /['’]s$/i.exec(m[0]); out.push({ w: m[0].toLowerCase().replace(/['’]s$/, ''), raw: m[0], i: m.index, end: m.index + m[0].length - (poss ? 2 : 0) }); } return out; };
  const near = (s, a, b) => /^[\s,.]*$/.test(s.slice(a.end, b.i));   // next to each other: only a space, a comma or an initial's dot between
  // A client called by their full name, in either order, with or without a middle initial: { i, end, ids } or null.
  function findFull(s, people) {
    const T = tokens(s); let best = null;
    for (const p of people) {
      if (!p.first || !p.last.length) continue;
      const L = p.last.length;
      for (let k = 0; k < T.length; k++) {
        let at = null;
        if (T[k].w === p.first) {                                   // Alice [M] Sample
          let j = k + 1; if (T[j] && T[j].w.length === 1 && near(s, T[k], T[j])) j++;
          if (T[j + L - 1] && near(s, T[j - 1], T[j]) && p.last.every((w, x) => T[j + x].w === w && (!x || near(s, T[j + x - 1], T[j + x])))) at = [T[k].i, T[j + L - 1].end];
        }
        if (!at && T[k + L] && T[k].w === p.last[0] && p.last.every((w, x) => T[k + x].w === w && (!x || near(s, T[k + x - 1], T[k + x]))) && T[k + L].w === p.first && near(s, T[k + L - 1], T[k + L])) at = [T[k].i, (T[k + L + 1] && T[k + L + 1].w.length === 1 && near(s, T[k + L], T[k + L + 1]) ? T[k + L + 1] : T[k + L]).end];   // Sample, Alice [M]
        if (!at) continue;
        const len = at[1] - at[0];
        if (!best || len > best.end - best.i) best = { i: at[0], end: at[1], ids: [p.id] };
        else if (best.i === at[0] && best.end === at[1] && !best.ids.includes(p.id)) best.ids.push(p.id);
        break;
      }
    }
    return best;
  }
  // A client called by a first or a last name alone, right after a word like "call" or "with".
  function findSingle(s, people) {
    const T = tokens(s);
    for (let k = 0; k < T.length; k++) {
      const w = T[k].w, prev = k ? T[k - 1].w : '';
      if (w.length < 2 || !prev || !CUES.has(prev)) continue;
      const upper = /^\p{Lu}/u.test(T[k].raw);
      if (WORDS.has(w) && !(STRONG.has(prev) && upper)) continue;
      const hit = people.filter(p => p.first === w || (p.last.length === 1 && p.last[0] === w));
      if (hit.length) return { i: T[k].i, end: T[k].end, ids: hit.map(p => p.id) };
    }
    return null;
  }

  /**
   * The client a line is about, for other modules that read typed lines (costs.js). clients: [{ id, name }]; pick: the one
   * picked when a name fits several; alone: also a first or last name by itself, after a word like "with" or "to".
   * Returns { s: the line with {c} for the name when it's one client, ids: every client it could be }.
   */
  function findClient(s, clients, pick, alone) {
    const people = clients.map(c => Object.assign({ id: c.id }, nameParts(c.name))), f = findFull(s, people) || (alone ? findSingle(s, people) : null);
    if (!f) return { s, ids: [] };
    const ids = f.ids.includes(pick) ? [pick] : f.ids;
    return { s: ids.length === 1 ? s.slice(0, f.i) + '{c}' + s.slice(f.end) : s, ids };
  }

  // ---- appointments ----
  // "meet with Alice", "home visit", "Alice Sample appointment": the line itself is one. "Schedule a meeting", "prepare for the
  // appointment" are things to do about one.
  const MEET = '(?:appointment|appt|meeting|meet(?:\\s+up)?|visit|zoom(?:\\s+(?:call|meeting))?|facetime|video\\s+(?:call|chat|meeting)|lunch|coffee|breakfast|dinner|sit-?down)';
  const MEET_RE = new RegExp(`^\\s*(?:(?:i|we)\\s+)?(?:(?:an?|the|my|our)\\s+)?(?:(?:phone|video|home|house|office|in-person|first|review|sales|follow-?up|medicare|new)\\s+){0,2}${MEET}\\b|\\{c\\}(?:['’]s)?\\s+(?:(?:phone|video|home|office|review)\\s+)?(?:appointment|appt|meeting|visit|zoom)\\b`, 'i');
  const STREET = "(\\d{1,6}\\s+(?:[NSEW]\\.?\\s+)?(?:[\\p{L}\\d.'’-]+\\s+){1,4}(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|way|ct|court|pl|place|cir|circle|pkwy|parkway|hwy|highway|ter|terrace|trl|trail|loop|sq|square)\\b\\.?(?:,?\\s*(?:#|apt\\.?|unit|suite|ste\\.?)\\s*[\\w-]+)?)";
  const isMeeting = s => MEET_RE.test(String(s || ''));
  // Where a line says it is, taken out of it before the time is read ("at 12 Oak St" is no 12 o'clock): { s, how, where }.
  function takePlace(s) {
    let how = '', where = '';
    const out = (re, fn) => { const m = re.exec(s); if (!m) return false; fn(m); s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return true; };
    const has = re => re.test(s);
    out(/\s(?:(?:at|on|via)\s+)?(https?:\/\/\S+|(?:[\w-]+\.)?(?:zoom\.us|meet\.google\.com|teams\.\w+\.com)\/\S+)/i, m => { where = m[1]; how = 'video'; });
    if (!where) out(new RegExp(`\\s(?:(?:at|@)\\s+)?${STREET}`, 'iu'), m => { where = m[1].trim(); });
    if (out(/\s(?:at|in)\s+(?:her|his|their|the\s+client['’]?s|\{c\}(?:['’]s)?)\s+(?:home|house|place|apartment)(?=$|[\s,.])/i, () => { how = how || 'home'; })) { /* said */ }
    else if (out(/\s(?:at|in)\s+(?:my|our|the)\s+office(?=$|[\s,.])/i, () => { how = how || 'office'; })) { /* said */ }
    else if (out(/\s(?:on|by|over|via)\s+(?:the\s+)?phone(?=$|[\s,.])/i, () => { how = how || 'phone'; })) { /* said */ }
    else if (out(/\s(?:on|by|over|via)\s+(?:a\s+)?(?:zoom|video(?:\s+call)?|facetime|google\s+meet|teams)(?=$|[\s,.])/i, () => { how = how || 'video'; })) { /* said */ }
    if (!how) how = has(/\b(?:zoom|facetime|video)\b/i) ? 'video' : has(/\bphone\s+(?:appointment|appt|meeting)\b/i) ? 'phone' : has(/\b(?:home|house)\s+(?:visit|appointment|appt|meeting)\b|^\s*visit\b/i) ? 'home' : has(/\boffice\s+(?:visit|appointment|appt|meeting)\b/i) ? 'office' : where ? 'place' : '';
    return { s, how, where };
  }
  const whenSaid = (d, h, today) => {
    const n = daysBetween(today, d), wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(ms(d)).getUTCDay()], md = `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
    return (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n < 0 ? `on ${wd}` : `on ${wd}, ${md}`) + (h ? ` at ${fmtTime(h)}` : '');
  };
  const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const aLas = h => ` a la${Number(h.slice(0, 2)) % 12 === 1 ? '' : 's'} ${fmtTime(h)}`;
  const whenEs = (d, h, today, short) => {
    const n = daysBetween(today, d), wd = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(ms(d)).getUTCDay()];
    return (n === 0 ? 'hoy' : n === 1 ? 'mañana' : n === -1 ? 'ayer' : n < 0 || (short && n < 7) ? `el ${wd}` : `el ${wd} ${Number(d.slice(8))} de ${MES[Number(d.slice(5, 7)) - 1]}`) + (h ? aLas(h) : '');
  };
  /** The text to send about an appointment; a.es: in Spanish. kind: confirm or missed; a: { first, date, time, how, where, me }; words: the agent's own, if any. */
  // "Tuesday at 10:00 AM, Tuesday at 2:00 PM or Jan 5": the times to choose from; past a week, with the date.
  function timesSaid(times, today, es) {
    const one = at => { if (es) return whenEs(at.slice(0, 10), at.slice(11), today, true); const [d, h] = at.split('T'), n = daysBetween(today, d); return (n === 0 ? 'today' : n === 1 ? 'tomorrow' : whenSaid(d, null, today).slice(3).replace(n < 7 ? /,.*$/ : /$^/, '')) + ` at ${fmtTime(h)}`; };
    const l = times.map(one); return l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${es ? 'o' : 'or'} ${l[l.length - 1]}`;
  }
  function apptText(kind, a, words, today) {
    const es = !!a.es, now = validDate(today) ? today : todayISO(), there = es ? '' : 'there'; if (!words) words = usual(es ? kind + 'Es' : kind, a.me); if (es && !a.first) words = words.replace(/, ?\{first\}/, '');
    if (kind === 'offer') { const f = { first: a.first || there, times: timesSaid(a.times || [], now, es), me: a.me || '' }; return words.replace(/\{(first|times|me)\}/g, (m, k) => f[k]).trim(); }
    const w = a.where || '', isLink = /^https?:|\.(?:us|com)\//i.test(w);
    const place = es ? { home: ' en su casa', office: ` en mi oficina${w ? ', ' + w : ''}`, phone: ' por teléfono (yo le llamo)', video: ' por video', place: w ? ` en ${w}` : '', open: '' }[a.how] || '' : { home: ' at your home', office: ` at my office${w ? ', ' + w : ''}`, phone: ' by phone (I’ll call you)', video: ' on video', place: w ? ` at ${w}` : '', open: '' }[a.how] || '';
    const fill = { first: a.first || there, when: (es ? whenEs : whenSaid)(a.date, a.time, now), place, me: a.me || '' };
    const s = words.replace(/\{(first|when|place|me)\}/g, (m, k) => fill[k]).replace(/\s+([.,?!])/g, '$1').trim();
    return kind === 'confirm' && a.how === 'video' && isLink ? `${s} ${es ? 'El enlace' : 'The link'}: ${w}` : s;
  }

  // ---- times to offer ----
  // The days nobody makes an appointment on: New Year's Day, Memorial Day, July 4, Labor Day, Thanksgiving and the day after, Christmas.
  function isHoliday(d) {
    const md = d.slice(5), m = Number(d.slice(5, 7)), n = Number(d.slice(8)), wd = new Date(ms(d)).getUTCDay();
    return md === '01-01' || md === '07-04' || md === '12-25' || wd === 1 && (m === 5 && n > 24 || m === 9 && n < 8) || m === 11 && (wd === 4 && n > 21 && n < 29 || wd === 5 && n > 22 && n < 30);
  }
  function sanitizeHours(v) {
    if (!isObj(v) || !TIME_RE.test(String(v.a)) || !TIME_RE.test(String(v.b)) || typeof v.d !== 'string') return null;
    const d = [...'0123456'].filter(x => v.d.includes(x)).join(''); if (!d || minutes(v.b) - minutes(v.a) < 60) return null;
    return v.a === HOURS.a && v.b === HOURS.b && d === HOURS.d ? null : { a: v.a, b: v.b, d };
  }
  const minutes = h => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
  /**
   * The free hours of the next weeks, soonest first, as 'YYYY-MM-DDTHH:MM': from tomorrow on, in the working hours, an hour
   * and a half away from every appointment, an hour from a time offered to someone else, half an hour from a to-do with a time.
   * opts: { today, not: the to-do whose own offer doesn't count, days (ahead, 21) }.
   */
  function freeTimes(state, opts) {
    const o = opts || {}, today = validDate(o.today) ? o.today : todayISO(), st = sanitizeState(state, today), H = st.h || HOURS, busy = {}, out = [];
    const take = (d, h, gap) => { (busy[d] = busy[d] || []).push([minutes(h), gap]); };
    for (const it of st.i) { if (it.x || it.id === o.not) continue; if (it.h) take(it.d, it.h, it.m ? 90 : 30); for (const f of it.f || []) take(f.slice(0, 10), f.slice(11), 60); }
    for (let k = 1; k <= (o.days || 21); k++) {
      const d = addDays(today, k); if (!H.d.includes(String(new Date(ms(d)).getUTCDay())) || isHoliday(d)) continue;
      for (let m = Math.ceil(minutes(H.a) / 60) * 60; m + 60 <= minutes(H.b); m += 60) if (!(busy[d] || []).some(([x, gap]) => Math.abs(x - m) < gap)) out.push(`${d}T${pad(m / 60)}:00`);
    }
    return out;
  }
  // Three to start with: a morning and an afternoon on the first free day, then a morning on the next one.
  function pickTimes(free) {
    const days = [...new Set(free.map(f => f.slice(0, 10)))], near = (d, h, not) => free.filter(f => f.slice(0, 10) === d && !not.includes(f)).sort((a, b) => Math.abs(minutes(a.slice(11)) - h) - Math.abs(minutes(b.slice(11)) - h))[0];
    const out = []; for (const [i, h] of [[0, 600], [0, 840], [1, 660], [2, 840], [1, 840]]) { const f = days[i] && out.length < OFFER_MAX && near(days[i], h, out); if (f) out.push(f); }
    return out.sort();
  }

  /**
   * Read one typed line. opts: { today, now (minutes since midnight, for a time with no day), clients: [{ id, name }] (a
   * client's name as the statements have it), cid (the client it's for already: names aren't looked for), pick (the one picked when a
   * name fits several), meet (it's an appointment, whatever the words) }.
   * clients may hold prospects and Turning 65 people too, by their own ids (q12, p3): those come back as pid.
   * Returns { text, date, time, repeat, cid, pid, choices: [{ id, name }], dated (a day was typed), title, how, where } (how: an
   * appointment with someone; '' for a to-do).
   */
  function parseQuick(input, opts) {
    const o = opts || {}, today = validDate(o.today) ? o.today : todayISO();
    let s = ' ' + cleanText(String(input == null ? '' : input).replace(/[{}]/g, ' '), 400) + ' ';
    const clients = Array.isArray(o.clients) ? o.clients : [];
    const people = o.cid ? [] : clients.map(c => Object.assign({ id: c.id }, nameParts(c.name)));
    let ids = [], date = null, time = null, repeat = null;
    const swap = (i, end, put) => { s = s.slice(0, i) + put + s.slice(end); };
    // one client: {c} stands for the name; several it could be: the name stays as typed until one is picked
    const put = f => { if (!f) return; ids = f.ids.includes(o.pick) ? [o.pick] : f.ids; if (ids.length === 1) swap(f.i, f.end, '{c}'); };
    put(findFull(s, people));
    // an appointment says where before its time is looked for
    let how = '', where = '';
    if (o.meet || isMeeting(s)) { const pl = takePlace(s); s = pl.s; how = pl.how || 'open'; where = pl.where.slice(0, WHERE_MAX); }

    // how often: "every 2 weeks", "every thursday", "every month"; "monthly" only as the last word ("monthly premium" is text)
    const take = (re, fn) => { const m = re.exec(s); if (!m) return false; const r = fn(m); if (r === false) return false; swap(m.index, m.index + m[0].length, ' '); return true; };
    const rx = (body, flags) => new RegExp('\\s' + body + END, flags || 'i');
    let repWd = null;
    take(rx(`every\\s+(other\\s+)?${WD_RE}`), m => { repeat = m[1] ? '2w' : '1w'; repWd = WD[m[2].toLowerCase()]; }) ||
    take(rx(`every\\s+(?:(other)\\s+|${NUM_RE}\\s+)?(day|week|month|quarter|year)s?`), m => {
      const n = m[1] ? 2 : m[2] ? numOf(m[2]) : 1, u = m[3].toLowerCase(); if (!n) return false;
      repeat = u === 'quarter' ? `${Math.min(99, n * 3)}m` : `${n}${u[0]}`;
    }) ||
    take(rx('every\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)'), m => { const d = nextDom(today, Number(m[1])); if (!d) return false; repeat = '1m'; date = d; }) ||
    take(/\s(daily|weekly|monthly|quarterly|yearly|annually)[\s.!]*$/i, m => { repeat = { d: '1d', w: '1w', m: '1m', q: '3m', y: '1y', a: '1y' }[m[1][0].toLowerCase()]; });

    // the part of the day after a day ("tomorrow morning"), or by itself ("in the morning")
    let tod = null;
    take(new RegExp(`(\\s(?:today|tomorrow|tmrw|${WD_RE.slice(1, -1)}))\\s+(morning|afternoon|evening|night)` + END, 'i'), m => { tod = [m[1], m[2].toLowerCase()]; });
    if (tod) { time = TOD[tod[1]]; s = s.replace(/\s\s/, tod[0] + ' '); }
    else take(rx('(?:in\\s+the|this)\\s+(morning|afternoon|evening)'), m => { time = TOD[m[1].toLowerCase()]; });

    // the time: "2pm", "2:30 pm", "at 2", "14:00", "noon"
    const hm = (h, m, ap) => {
      const by24 = /^0/.test(h); h = Number(h); m = Number(m || 0);
      if (m > 59) return null;
      if (ap) { if (h < 1 || h > 12) return null; h = h % 12 + (/^p/i.test(ap) ? 12 : 0); }
      else if (h > 23) return null;
      else if (h >= 1 && h <= 6 && !by24) h += 12;                 // "at 2" is 2 PM; "06:15" is written by the 24-hour clock
      return `${pad(h)}:${pad(m)}`;
    };
    const setTime = (h, m, ap) => { const t = hm(h, m, ap); if (!t) return false; time = t; };
    take(rx('(?:(?:at|by|around|@)\\s*)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.?|p\\.m\\.?)'), m => setTime(m[1], m[2], m[3])) ||
    take(rx('(?:(?:at|by|around|@)\\s*)?(\\d{1,2})(?::(\\d{2}))?(a|p)'), m => setTime(m[1], m[2], m[3])) ||
    take(rx('(?:(?:at|by|around|@)\\s*)?(\\d{1,2}):(\\d{2})'), m => setTime(m[1], m[2])) ||
    take(rx('(?:at|around|@)\\s*(\\d{1,2})(?!\\s*(?:%|/|days?\\b|weeks?\\b|months?\\b|years?\\b|clients?\\b|policies\\b|people\\b))'), m => setTime(m[1])) ||
    take(rx('(?:(?:at|by|around)\\s+)?noon'), () => { time = '12:00'; });

    // the day
    if (!date) for (const [body, fn] of DAYS) {
      const re = rx(body, 'gi'); let m, hit = false;
      while ((m = re.exec(s))) { const d = fn(m, today); if (d) { date = d; if (/tonight/i.test(m[0]) && !time) time = TOD.night; swap(m.index, m.index + m[0].length, ' '); hit = true; break; } re.lastIndex = m.index + 1; }
      if (hit) break;
    }
    const dated = !!date;
    if (!date) {
      if (repWd != null) date = nextWd(today, repWd, 0);
      else if (time && o.now != null && Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) <= Number(o.now)) date = addDays(today, 1);   // "2pm" said at 4 PM is tomorrow
      else date = today;
    } else if (repWd != null && new Date(ms(date)).getUTCDay() !== repWd) date = nextWd(date, repWd, 0);

    if (!ids.length) put(findSingle(s, people));

    // what's left, tidied: "remind me to" and the joining words the day left behind are dropped
    let text = s.replace(/\s+/g, ' ').trim().replace(/^(?:please\s+)?(?:remind me (?:to|about)|remember to|don['’]?t forget (?:to|about)|need to|i need to|i have to|to-?do:?|to)\s+/i, '');
    text = text.replace(/\s+([,.;:!?])/g, '$1').replace(/[\s,;:]+$/, '').replace(/^[\s,;:.-]+/, '').replace(/\s+(?:on|at|by|due|and|around|@)$/i, '').trim();
    // "at Blue Spruce Cafe", once the day and the time are gone
    if (how === 'open' || how === 'home' && !where) { const m = /(?:^|\s)(?:at|@)\s+((?:the\s+)?\p{Lu}[^{}]{1,79})$/u.exec(text); if (m) { if (how === 'open') how = 'place'; where = m[1].trim(); text = text.slice(0, m.index).trim(); } }
    if (how && o.cid && !text.includes('{c}')) text = text.replace(/^(meet|zoom|facetime|visit)(\s+with)?$/i, '$1$2 {c}').replace(/^(lunch|coffee|breakfast|dinner|appointment|appt|meeting)$/i, '$1 with {c}');
    if (text.replace('{c}', '').trim() === '' && (ids.length === 1 || o.cid)) text = how ? 'Appointment with {c}' : 'Follow up with {c}';
    if (text && !text.startsWith('{c}')) text = text[0].toUpperCase() + text.slice(1);
    text = text.slice(0, TEXT_MAX).trim();
    const nameOf = id => { const c = clients.find(x => x.id === id); return c ? plainName(c.name) : ''; };
    const one = o.cid || (ids.length === 1 ? ids[0] : null), pid = one && PID_RE.test(one) ? one : null, cid = pid ? null : one;
    if (!one && ids.length < 2 && !o.meet) { if (where) text = cleanText(`${text} ${how === 'place' || how === 'home' ? 'at' : ''} ${where}`, TEXT_MAX); how = where = ''; }   // with nobody it's a to-do
    const choices = !o.cid && ids.length > 1 ? ids.map(id => ({ id, name: nameOf(id) })) : [];
    return { text, date, time, repeat, cid, pid, choices, dated, title: text ? titleOf(text, one ? nameOf(one) : '') : '', how, where };
  }

  // ---- saved state ----
  function sanitizeItem(v) {
    if (!isObj(v) || !ID_RE.test(String(v.id || '')) || !validDate(v.d)) return null;
    const t = cleanText(v.t, TEXT_MAX); if (!t) return null;
    const o = { id: v.id, t, d: v.d };
    if (typeof v.h === 'string' && TIME_RE.test(v.h)) o.h = v.h;
    if (typeof v.r === 'string' && REP_RE.test(v.r)) { o.r = v.r; if (/[my]$/.test(v.r) && Number.isInteger(v.a) && v.a >= 29 && v.a <= 31) o.a = v.a; }
    if (ID_RE.test(String(v.c || ''))) o.c = v.c;
    if (!o.c && PID_RE.test(String(v.p || ''))) o.p = v.p;
    if (validDate(v.x)) o.x = v.x;
    if (own(HOWS, String(v.m))) {
      o.m = v.m; const w = cleanText(v.w, WHERE_MAX); if (w) o.w = w;
      if (validDate(v.s)) o.s = v.s; if (v.k === 1) o.k = 1;
      if (o.x && own(OUTS, String(v.o))) o.o = v.o;
    } else if ((o.c || o.p) && Array.isArray(v.f)) { const f = [...new Set(v.f.filter(x => { const m = typeof x === 'string' && OFFER_RE.exec(x); return m && validDate(m[1]); }))].sort().slice(0, OFFER_MAX); if (f.length) o.f = f; }
    return o;
  }
  function sanitizeState(state, today) {
    const out = { i: [] };
    if (!isObj(state)) return out;
    // an appointment held stays long enough to set one enrollment season beside the one before it; the other things done go sooner
    const seen = new Set(), open = [], done = [], met = [], from = validDate(today) ? addDays(today, -DONE_DAYS) : '', since = validDate(today) ? addDays(today, -APPT_DAYS) : '';
    for (const v of Array.isArray(state.i) ? state.i : []) {
      const o = sanitizeItem(v); if (!o || seen.has(o.id)) continue;
      seen.add(o.id);
      if (!o.x) open.push(o); else if (o.m) { if (o.x >= since) met.push(o); } else if (o.x >= from) done.push(o);
    }
    const newest = (a, b) => (a.x < b.x ? 1 : a.x > b.x ? -1 : 0);
    out.i = open.slice(0, MAX_OPEN).concat(done.sort(newest).slice(0, MAX_DONE), met.sort(newest).slice(0, MAX_APPTS));
    if (isObj(state.n)) {
      const n = {}; let k = 0;
      for (const id of Object.keys(state.n)) {
        if (!ID_RE.test(id) || !own(state.n, id) || typeof state.n[id] !== 'string' || k >= MAX_NOTES) continue;
        const s = cleanText(state.n[id], NOTE_MAX); if (s) { n[id] = s; k++; }
      }
      if (k) out.n = n;
    }
    if (isObj(state.t)) {
      const t = {}; for (const k of WORD_KEYS) if (own(state.t, k) && typeof state.t[k] === 'string') { const s = cleanText(state.t[k], WORDS_MAX); if (s && s !== usual(k, false) && s !== usual(k, true)) t[k] = s; }
      if (Object.keys(t).length) out.t = t;
    }
    const h = sanitizeHours(state.h); if (h) out.h = h;
    const me = sanitizeMe(state.me); if (me) out.me = me;
    const k = sanitizeCalls(state.k, today); if (k) out.k = k;
    const y = sanitizeClose(state.y); if (y) out.y = y;
    return out;
  }
  function sanitizeClose(v) {
    if (!isObj(v)) return null;
    const out = {}, years = Object.keys(v).filter(y => /^20\d{2}$/.test(y) && Array.isArray(v[y])).sort().slice(-CLOSE_YEARS);
    for (const y of years) { const l = CLOSE_STEPS.filter(k => v[y].includes(k)); if (l.length) out[y] = l; }
    return Object.keys(out).length ? out : null;
  }
  function sanitizeCalls(v, today) {
    if (!isObj(v)) return null;
    const out = {}, from = validDate(today) ? addDays(today, -CALL_DAYS).slice(2).replace(/-/g, '') : '', l = (Array.isArray(v.l) ? v.l : []).filter(x => typeof x === 'string' && CALL_RE.test(x) && x.slice(0, 6) >= from).sort().slice(-MAX_CALLS);
    if (Number.isInteger(v.g) && v.g > 0 && v.g <= CALL_GOAL_MAX) out.g = v.g;
    if (l.length) out.l = l;
    return Object.keys(out).length ? out : null;
  }
  function sanitizeMe(v) {
    if (!isObj(v)) return null;
    const n = cleanText(v.n, ME_MAX); if (!n) return null;
    const out = { n }, o = cleanText(v.o, ME_MAX), e = cleanText(v.e, 80), w = cleanText(v.w, 120), a = cleanText(v.a, 140);
    if (countOf(v.x) && countOf(v.y)) { out.x = countOf(v.x); out.y = countOf(v.y); if (v.z === 1) out.z = 1; }
    if (a) out.a = a; if (o) out.o = o; if (/^\d{10}$/.test(String(v.p || ''))) out.p = String(v.p); if (MAIL_RE.test(e)) out.e = e; if (WEB_RE.test(w)) out.w = w;
    return out;
  }
  const isEmptyState = st => !isObj(st) || (!(Array.isArray(st.i) && st.i.length) && !(isObj(st.n) && Object.keys(st.n).length) && !(isObj(st.t) && Object.keys(st.t).length) && !isObj(st.h) && !isObj(st.me) && !isObj(st.k) && !isObj(st.y));

  /**
   * Apply one change from the agent (returns { state, id?, copy?, next? } with a new, tidied state; throws on bad input).
   *   add      {text, date?, time?, repeat?, cid?, pid?, how?, where?}   a new one (no date: today; how: an appointment)
   *   edit     {id, ...the same}       only the fields sent change ('' clears time, repeat, cid, pid, where; how '': no appointment)
   *   asked    {id, on}                a text to confirm the appointment went out (on: false takes it back)
   *   sure     {id, on}                they said yes
   *   (offer: up to three times on a to-do for someone; made an appointment at one of them, they've said yes to it already)
   *   hours    {from, to, days}        the working hours times are offered in; days: '12345' is Monday to Friday
   *   me       {name, org, phone, email, web}   the agent's card (all of them empty: none)
   *   called   {at, out, on}           a call made: when (the agent's own clock) and how it went (CALLS); on: false takes one back
   *   callgoal {n}                     how many calls a week is the goal (0: none)
   *   closeout {n, kind, on}           a step of closing out year n set aside (CLOSE_STEPS); on: false brings it back
   *   words    {kind, text}            the agent's own words for a text ('' the usual ones)
   *   done     {id, out?}                    done today; a repeating one moves to its next date and leaves a done copy (copy)
   *   move     {id, date}              another day
   *            out: kept or noshow, for an appointment
   *   delete   {id}
   *   restore  {id, item, drop?}       Undo: put it back as it was (no item: remove it); drop: the done copy to take away
   *   note     {cid, text}             what to know before calling a client ('' clears it)
   */
  function applyAction(state, o, today) {
    today = validDate(today) ? today : todayISO();
    const st = sanitizeState(state, today);
    o = isObj(o) ? o : {};
    const action = String(o.action || '');
    if (action === 'note') {
      const id = String(o.cid || ''); need(ID_RE.test(id), 'pick the client');
      need(o.text == null || typeof o.text === 'string', 'a note is text');
      const s = cleanText(o.text, NOTE_MAX), n = Object.assign({}, st.n || {});
      if (s) { need(own(n, id) || Object.keys(n).length < MAX_NOTES, `at most ${MAX_NOTES} notes`); n[id] = s; } else delete n[id];
      if (Object.keys(n).length) st.n = n; else delete st.n;
      return { state: sanitizeState(st, today), id };
    }
    if (action === 'words') {
      need(WORD_KEYS.includes(String(o.kind)), 'unknown message'); need(o.text == null || typeof o.text === 'string', 'a message is text');
      const k = String(o.kind), s = cleanText(o.text, WORDS_MAX), t = Object.assign({}, st.t || {}); if (s) t[k] = s; else delete t[k];
      st.t = t; return { state: sanitizeState(st, today), id: k };
    }
    if (action === 'me') {
      const text = k => { need(o[k] == null || typeof o[k] === 'string', 'the card is text'); return cleanText(o[k], 200); }, n = text('name'), e = text('email'), w = text('web'), a = text('addr'), d = text('phone').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
      if (!n && !e && !w && !d && !text('org')) { delete st.me; return { state: sanitizeState(st, today), id: 'me' }; }
      need(n, 'the card needs your name'); need(!d && !text('phone') || /^\d{10}$/.test(d), 'a phone number is 10 digits'); need(!e || MAIL_RE.test(e), 'that email address isn’t one'); need(!w || WEB_RE.test(w), 'that website isn’t one'); need(d || e, 'put in your phone number or your email');
      const was = st.me || {}, x = text('cos'), y = text('plans'); need(!x && !y || countOf(x) && countOf(y), 'how many companies and how many plans: a number in each, or from and to, like 3-5');
      st.me = { n, o: text('org'), p: d, e, w, a, ...(o.cos == null ? { x: was.x, y: was.y, z: was.z } : { x, y, z: o.every === true ? 1 : 0 }) }; return { state: sanitizeState(st, today), id: 'me' };
    }
    if (action === 'called') {
      const m = CALL_AT.exec(String(o.at)), x = m ? m.slice(1).join('') + o.out : ''; need(CALL_RE.test(x) && validDate(String(o.at).slice(0, 10)) && own(CALLS, String(o.out)), 'when was the call, and how did it go');
      need(String(o.at).slice(0, 10) <= addDays(today, 1), 'that call is still to come');   // a phone ahead of the server's day is fine
      const k = Object.assign({}, st.k || {}), l = (k.l || []).slice(), i = l.indexOf(x);
      if (o.on !== false) l.push(x); else if (i >= 0) l.splice(i, 1);
      k.l = l; st.k = k; return { state: sanitizeState(st, today), id: 'called' };
    }
    if (action === 'callgoal') {
      need(Number.isInteger(o.n) && o.n >= 0 && o.n <= CALL_GOAL_MAX, `a goal is a whole number up to ${CALL_GOAL_MAX}`);
      st.k = Object.assign({}, st.k || {}, { g: o.n }); return { state: sanitizeState(st, today), id: 'callgoal' };
    }
    if (action === 'closeout') {
      need(Number.isInteger(o.n) && o.n >= 2020 && o.n < Number(today.slice(0, 4)) + 1, 'which year is that'); need(CLOSE_STEPS.includes(o.kind), 'unknown step');
      const y = Object.assign({}, st.y || {}), l = (y[o.n] || []).filter(k => k !== o.kind); if (o.on !== false) l.push(o.kind);
      y[o.n] = l; st.y = y; return { state: sanitizeState(st, today), id: 'closeout' };
    }
    if (action === 'hours') {
      need(TIME_RE.test(String(o.from)) && TIME_RE.test(String(o.to)) && minutes(String(o.to)) - minutes(String(o.from)) >= 60, 'the hours must end at least an hour after they start'); need(/^[0-6]{1,7}$/.test(String(o.days)), 'pick a day you work');
      st.h = { a: String(o.from), b: String(o.to), d: String(o.days) }; return { state: sanitizeState(st, today), id: 'hours' };
    }
    const last = `${Number(today.slice(0, 4)) + MAX_AHEAD_YEARS}-12-31`;
    const setDate = (it, d) => { need(validDate(d) && d >= '2000-01-01' && d <= last, 'pick a day'); it.d = d; };
    const setFields = (it, creating) => {
      if (creating || o.text != null) { need(typeof o.text === 'string', 'say what to do'); const t = cleanText(o.text, TEXT_MAX); need(t, 'say what to do'); it.t = t; }
      const at = [it.d, it.h].join('|');
      if (creating || o.date != null) setDate(it, o.date == null || o.date === '' ? today : o.date);
      if (o.time != null) { if (o.time === '') delete it.h; else { need(TIME_RE.test(String(o.time)), 'the time must be a time of day'); it.h = String(o.time); } }
      const moved = at !== [it.d, it.h].join('|');
      if (o.repeat != null) { if (o.repeat === '') delete it.r; else { need(REP_RE.test(String(o.repeat)), 'how often must be every few days, weeks, months or years'); it.r = String(o.repeat); } }
      if (o.cid != null) { if (o.cid === '') delete it.c; else { need(ID_RE.test(String(o.cid)), 'pick the client'); it.c = String(o.cid); delete it.p; } }
      if (o.pid != null) { if (o.pid === '') delete it.p; else { need(PID_RE.test(String(o.pid)), 'pick the person'); it.p = String(o.pid); delete it.c; } }
      const was = [it.m, it.w].join('|'), offered = it.f;
      if (o.offer != null) { need(Array.isArray(o.offer) && o.offer.length <= OFFER_MAX && o.offer.every(x => OFFER_RE.test(String(x))), 'pick up to three times'); need(!o.offer.length || it.c || it.p, 'pick the person'); if (o.offer.length) it.f = o.offer.slice(); else delete it.f; }
      if (o.how != null) { if (o.how === '') { for (const k of ['m', 'w', 's', 'k']) delete it[k]; } else { need(own(HOWS, String(o.how)), 'pick how you meet'); it.m = String(o.how); } }
      if (it.m && o.where != null) { const w = cleanText(o.where, WHERE_MAX); if (w) it.w = w; else delete it.w; }
      // another day, time or place: what they said yes to is no longer it
      if (!creating && it.m && (moved || was !== [it.m, it.w].join('|'))) { delete it.s; delete it.k; }
      if (it.m) { if (offered && offered.includes(`${it.d}T${it.h}`)) it.k = 1; delete it.f; }   // a time they picked from the ones offered
      // the day of the month it belongs to, when a short month would lose it
      if (creating || o.date != null || o.repeat != null) { delete it.a; const dom = Number(it.d.slice(8)); if (it.r && /[my]$/.test(it.r) && dom >= 29) it.a = dom; }
    };
    const freshId = seed => { let k = 0, id; do id = hash12(`todo|${seed}|${k++}`); while (st.i.some(x => x.id === id)); return id; };
    if (action === 'add') {
      need(st.i.filter(x => !x.x).length < MAX_OPEN, `at most ${MAX_OPEN} to-dos at a time`);
      const it = {}; setFields(it, true);
      it.id = freshId(`${it.t}|${it.d}|${it.h || ''}|${it.c || it.p || ''}|${st.i.length}`);
      st.i.unshift(it);
      return { state: sanitizeState(st, today), id: it.id };
    }
    // several at once, for one client (happened.js): saved together, and taken back together
    if (action === 'addall') {
      need(Array.isArray(o.items) && o.items.length && o.items.length <= ALL_MAX && o.items.every(isObj), `pick up to ${ALL_MAX} to-dos`); need(ID_RE.test(String(o.cid)), 'pick the client'); const ids = [];
      for (const x of o.items) {
        need(typeof x.text === 'string', 'say what to do'); const it = { t: cleanText(x.text, TEXT_MAX), c: String(o.cid) }; need(it.t, 'say what to do'); setDate(it, x.date);
        if (st.i.some(y => !y.x && y.t === it.t && y.c === it.c)) continue;   // on the list already
        need(st.i.filter(y => !y.x).length < MAX_OPEN, `at most ${MAX_OPEN} to-dos at a time`);
        it.id = freshId(`${it.t}|${it.d}||${it.c}|${st.i.length}`); st.i.unshift(it); ids.push(it.id);
      }
      need(ids.length, 'these are on your list already'); return { state: sanitizeState(st, today), id: ids[0], ids };
    }
    if (action === 'dropall') {
      need(Array.isArray(o.ids) && o.ids.length && o.ids.length <= ALL_MAX && o.ids.every(x => ID_RE.test(String(x))), 'nothing to take back');
      st.i = st.i.filter(x => !o.ids.includes(x.id)); return { state: sanitizeState(st, today), id: String(o.ids[0]) };
    }
    const id = String(o.id || ''); need(ID_RE.test(id), 'no such to-do');
    const at = st.i.findIndex(x => x.id === id);
    if (action === 'restore') {
      const it = o.item == null ? null : sanitizeItem(Object.assign({}, o.item, { id }));
      need(o.item == null || it, 'nothing to put back');
      if (it) { if (at >= 0) st.i[at] = it; else { need(it.x || st.i.filter(x => !x.x).length < MAX_OPEN, `at most ${MAX_OPEN} to-dos at a time`); st.i.unshift(it); } }
      else if (at >= 0) st.i.splice(at, 1);
      if (o.drop != null) { need(ID_RE.test(String(o.drop)), 'nothing to put back'); st.i = st.i.filter(x => x.id !== o.drop || !x.x); }
      return { state: sanitizeState(st, today), id };
    }
    need(at >= 0, 'that to-do is gone');
    const it = st.i[at];
    if (action === 'edit') { setFields(it, false); return { state: sanitizeState(st, today), id }; }
    if (action === 'move') { need(!it.x, 'it’s done already'); if (it.d !== o.date) { delete it.s; delete it.k; } setDate(it, o.date); return { state: sanitizeState(st, today), id }; }   // the day of the month a monthly one belongs to stays
    if (action === 'delete') { st.i.splice(at, 1); return { state: sanitizeState(st, today), id }; }
    if (action === 'asked' || action === 'sure') {
      need(it.m && !it.x, 'that’s no open appointment'); const k = action === 'asked' ? 's' : 'k';
      if (o.on === false) delete it[k]; else it[k] = k === 's' ? today : 1; return { state: sanitizeState(st, today), id };
    }
    need(action === 'done', 'unknown action');
    need(!it.x, 'it’s done already');
    if (o.out != null) { need(it.m, 'that’s no appointment'); need(own(OUTS, String(o.out)), 'say how it went'); }
    if (!it.r) { it.x = today; if (o.out) it.o = String(o.out); return { state: sanitizeState(st, today), id }; }
    const copy = Object.assign({}, it, { id: freshId(`done|${id}|${it.d}|${today}`), x: today }); delete copy.r; delete copy.a; if (o.out) copy.o = String(o.out);
    delete it.s; delete it.k; it.d = nextDate(it.d, it.r, today, it.a); st.i.push(copy);
    return { state: sanitizeState(st, today), id, copy: copy.id, next: it.d };
  }

  /**
   * The list for the page and the Agenda. names: every client's name on the statements. opts: { today, people: { q12: { name, phone } } }
   * (prospects and Turning 65 people, by id). An appointment has appt: { how, how_label, where, asked, sure, said, text, missed }.
   * items: open, soonest first (one with a time before one without on the same day); done: the latest first, past: those before them, in short.
   */
  function buildTodos(state, names, opts) {
    const today = opts && validDate(opts.today) ? opts.today : todayISO();
    const st = sanitizeState(state, today), by = new Map(), ppl = isObj(opts && opts.people) ? opts.people : {}, words = st.t || {}, me = st.me || null, said = x => Object.assign({}, x, { me: me ? me.n : '' });
    for (const n of names || []) if (n) by.set(clientId(n), n);
    const view = it => {
      const client = it.c ? by.get(it.c) || null : null, who = !client && it.p && own(ppl, it.p) ? ppl[it.p] : null, name = client ? plainName(client) : who ? who.name : '', days = daysBetween(today, it.d);
      const x = { first: client && opts && isObj(opts.goes) && own(opts.goes, client) ? opts.goes[client] : cap(client ? nameParts(client).first || name.split(' ')[0] : name.split(' ')[0] || ''), date: it.d, time: it.h, how: it.m, where: it.w, es: !!(client && opts && isObj(opts.es) && own(opts.es, client)) }, E = x.es ? 'Es' : '';
      const appt = it.m ? { how: it.m, how_label: HOWS[it.m], where: it.w || '', asked: it.s || null, sure: it.k === 1, out: it.o || null, said: it.k === 1 ? 'Confirmed' : it.s ? 'Text sent' : 'Not confirmed',
        text: apptText('confirm', said(x), words['confirm' + E], today), missed: apptText('missed', said(x), words['missed' + E], today) } : null;
      return { id: it.id, title: titleOf(it.t, name), text: it.t, date: it.d, time: it.h || null, time_fmt: it.h ? fmtTime(it.h) : '', repeat: it.r || null, repeat_label: repeatLabel(it.r),
        cid: it.c || null, pid: it.p || null, client, name, phone: who && who.phone || '', appt, days, offer: it.f && !it.x ? { times: it.f.map(f => ({ at: f, date: f.slice(0, 10), time: f.slice(11), label: `${fmtDay(f.slice(0, 10), today)}, ${fmtTime(f.slice(11))}` })) } : null, late: !it.x && days < 0, done: it.x || null, raw: it };
    };
    const open = st.i.filter(x => !x.x).map(view), over = st.i.filter(x => x.x).sort((a, b) => (a.x < b.x ? 1 : a.x > b.x ? -1 : 0)), done = over.slice(0, HOME_DONE).map(view);
    const short = it => { const c = it.c ? by.get(it.c) || null : null, name = c ? plainName(c) : it.p && own(ppl, it.p) ? ppl[it.p].name : ''; return { id: it.id, title: titleOf(it.t, name), date: it.d, done: it.x, client: c, name, ...(it.m ? { appt: { where: it.w || '', ...(it.o ? { out: it.o } : {}) } } : {}) }; };
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    open.sort((a, b) => cmp(a.date, b.date) || cmp(a.time || '99', b.time || '99') || cmp(a.title, b.title));
    const notes = {}; for (const id of Object.keys(st.n || {})) if (by.has(id)) notes[by.get(id)] = st.n[id];
    const lately = over.filter(x => x.x >= addDays(today, -DONE_DAYS)), met = lately.filter(x => x.o), kept = met.filter(x => x.o === 'kept').length;
    return { today, items: open, done, ...(over.length > HOME_DONE ? { past: over.slice(HOME_DONE).map(short) } : {}), notes, words: Object.assign(usuals(!!me), words), me: me ? { name: me.n, org: me.o || '', phone: me.p || '', email: me.e || '', web: me.w || '', addr: me.a || '', ...(me.x ? { cos: me.x, plans: me.y, every: !!me.z, say: medicareWords(me.x, me.y, me.z) } : {}) } : null, hours: { from: (st.h || HOURS).a, to: (st.h || HOURS).b, days: (st.h || HOURS).d }, appts: { open: open.filter(x => x.appt).length, kept, noshow: met.length - kept, days: DONE_DAYS },
      calls: { goal: (st.k && st.k.g) || 0, list: (st.k && st.k.l) || [] }, closeout: st.y || {},
      totals: { open: open.length, late: open.filter(x => x.late).length, today: open.filter(x => x.days === 0).length, week: open.filter(x => x.days >= 0 && x.days < 7).length, done: lately.length, notes: Object.keys(notes).length } };
  }

  const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent, half up
  /** The Monday of a day's week. */
  const weekOf = d => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const hourSaid = h => (h % 24 === 0 ? 'midnight' : h === 12 ? 'noon' : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`);
  /**
   * What the calls come to. calls: buildTodos().calls ({ goal, list }). opts: { today, appts: { kept, noshow }, series: the
   * summary's statements ({ date, enrollments, advances }), apps_week: how many applications a week the year's goal takes }.
   *   week     this week so far: made, reached, appts, left (to the goal, null without one)
   *   weeks    the last 8, oldest first: { week, made }; streak: how many weeks in a row before this one made the goal
   *   span     the last 90 days, or since the first call counted: made, reached, appts, policies written and their first pay
   *   per      { calls, pay } a policy and a call, once there are 4 weeks, 30 calls and 2 policies to say it from; else null
   *   suggest  the calls a week the year's goal takes at that rate, or null
   *   best     { from, to, rate, all, calls } the two hours people pick up most, when they stand out from the rest; else null
   */
  function callStats(calls, opts) {
    const o = isObj(opts) ? opts : {}, today = validDate(o.today) ? o.today : todayISO(), goal = (calls && calls.goal) || 0;
    const list = ((calls && calls.list) || []).filter(x => CALL_RE.test(x)).map(x => ({ d: `20${x.slice(0, 2)}-${x.slice(2, 4)}-${x.slice(4, 6)}`, h: Number(x.slice(6, 8)), out: x[10] }));
    const sum = l => ({ made: l.length, reached: l.filter(x => x.out === 'r' || x.out === 'a').length, appts: l.filter(x => x.out === 'a').length });
    const w0 = weekOf(today), weeks = [], by = new Map(); for (const x of list) { const w = weekOf(x.d); by.set(w, (by.get(w) || 0) + 1); }
    for (let i = 7; i >= 0; i--) { const w = addDays(w0, -7 * i); weeks.push({ week: w, made: by.get(w) || 0 }); }
    const week = sum(list.filter(x => x.d >= w0)); week.left = goal ? Math.max(0, goal - week.made) : null;
    let streak = 0; while (goal && (by.get(addDays(w0, -7 * (streak + 1))) || 0) >= goal) streak++;
    const first = list.reduce((a, x) => (!a || x.d < a ? x.d : a), ''), since = first > addDays(today, -89) ? first : addDays(today, -89), late = list.filter(x => x.d >= since), days = first ? daysBetween(since, today) + 1 : 0;
    const paid = (Array.isArray(o.series) ? o.series : []).filter(r => first && r && r.date >= since && r.date <= today), add = f => paid.reduce((n, r) => n + (Number(r[f]) || 0), 0);
    const span = Object.assign(sum(late), { since: first ? since : null, days, policies: add('enrollments'), pay: round2(add('advances')), kept: (o.appts && o.appts.kept) || 0, noshow: (o.appts && o.appts.noshow) || 0 });
    const per = days >= 28 && span.made >= 30 && span.policies >= 2 ? { calls: Math.max(1, Math.round(span.made / span.policies)), pay: Math.round(span.pay / span.made) } : null;
    const suggest = per && o.apps_week > 0 ? Math.min(CALL_GOAL_MAX, Math.ceil(o.apps_week * span.made / span.policies)) : null;
    // two hours at a time; one stands out when it beats all the others together by 10 points and by more than chance (one in twenty)
    let best = null; const at = new Map(); for (const x of late) { const b = x.h - x.h % 2; at.set(b, (at.get(b) || []).concat(x)); }
    if (span.made >= 50) for (const [h, l] of at) {
      const a = sum(l), rest = span.made - a.made; if (a.made < 15 || rest < 15) continue;
      const p = a.reached / a.made, q = (span.reached - a.reached) / rest, all = span.reached / span.made, z = (p - q) / Math.sqrt(all * (1 - all) * (1 / a.made + 1 / rest) || 1);
      if (p - q >= .1 && z >= 1.645 && (!best || p > best.p)) best = { p, from: hourSaid(h), to: hourSaid(h + 2), rate: Math.round(p * 100), all: Math.round(all * 100), calls: a.made };
    }
    if (best) delete best.p;
    return { today, goal, week, weeks, streak, span, per, suggest, best, total: list.length };
  }

  /**
   * What was done from one day to another. entries: everything logged, as the page's ywBuild makes it ({ k: kind, t, x, d: day, c, n, talk, ahead }).
   * opts: { from, to, statements: [{ date, net }], calls: buildTodos().calls }.
   * { items: newest first, things, people: different people in touch, appts: kept, apps: written, todos: done, by_kind,
   *   statements, paid, calls: made in Call mode, reached }
   */
  function lookBack(entries, opts) {
    const { from, to } = opts, inside = d => !!d && d >= from && d <= to;
    const items = (entries || []).filter(e => e && inside(e.d) && !e.ahead && e.k && !/^Skipped|: skipped$/.test(e.t)).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
    const by = {}; for (const e of items) by[e.k] = (by[e.k] || 0) + 1;
    const pay = (opts.statements || []).filter(s => s && inside(s.date)), dial = ((opts.calls && opts.calls.list) || []).filter(x => CALL_RE.test(x) && inside(`20${x.slice(0, 2)}-${x.slice(2, 4)}-${x.slice(4, 6)}`));
    return { from, to, items, things: items.length, people: new Set(items.filter(e => e.talk).map(e => e.c || e.n)).size, appts: items.filter(e => e.k === 'appt' && e.talk).length, apps: by.app || 0, todos: by.todo || 0, by_kind: by,
      statements: pay.length, paid: round2(pay.reduce((n, s) => n + (Number(s.net) || 0), 0)), calls: dial.length, reached: dial.filter(x => x[10] === 'r' || x[10] === 'a').length };
  }

  /** The day and time of each person's next open appointment, by a client's, a prospect's or a Turning 65 person's id. */
  function apptDays(state, today) {
    const out = {};
    for (const it of sanitizeState(state, today).i) { const k = it.c || it.p; if (it.x || !it.m || !k) continue; const at = it.d + (it.h || '99'); if (!own(out, k) || at < out[k].date + (out[k].time || '99')) out[k] = { date: it.d, time: it.h || null, id: it.id }; }
    return out;
  }
  /** When to remind of one with a time: at its time, an appointment an hour before. { d, h } or null. */
  function remindAt(it) {
    if (!it || !it.h) return null; if (!it.m) return { d: it.d, h: it.h };
    const n = Number(it.h.slice(0, 2)) * 60 + Number(it.h.slice(3)) - APPT_AHEAD, d = n < 0 ? addDays(it.d, -1) : it.d, q = (n + 1440) % 1440;
    return { d, h: `${pad(Math.floor(q / 60))}:${pad(q % 60)}` };
  }

  return { medicareWords, parseQuick, callStats, lookBack, weekOf, CALLS, CALL_DAYS, CALL_GOAL_MAX, findClient, isMeeting, apptText, apptDays, remindAt, freeTimes, pickTimes, isHoliday, HOURS, OFFER_MAX, HOWS, OUTS, WORDING, WORDING_ME, WHERE_MAX, WORDS_MAX, buildTodos, applyAction, sanitizeState, isEmptyState, nextDate, clientId, plainName, titleOf, fmtTime, fmtDay, repeatLabel,
    TEXT_MAX, NOTE_MAX, MAX_OPEN, MAX_DONE, DONE_DAYS, APPT_DAYS, MAX_APPTS, ALL_MAX };
});
