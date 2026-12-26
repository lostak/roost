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
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Todos = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 864e5;
  const TEXT_MAX = 160, NOTE_MAX = 300;
  const MAX_OPEN = 500, MAX_DONE = 200, DONE_DAYS = 90, MAX_NOTES = 5000, MAX_AHEAD_YEARS = 10;
  const HOME_DONE = 20;             // done ones the page is given to look back at
  const ID_RE = /^[a-f0-9]{12}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/, TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/, REP_RE = /^([1-9]\d?)([dwmy])$/;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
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
  const CUES = new Set(['call', 'text', 'email', 'phone', 'ring', 'visit', 'see', 'meet', 'with', 'for', 'remind', 'ask', 'tell', 'to', 'mail', 'thank', 'on', 'about', 'congratulate']);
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

  /**
   * Read one typed line. opts: { today, now (minutes since midnight, for a time with no day), clients: [{ id, name }] (a
   * client's name as the statements have it), cid (the client it's for already: names aren't looked for), pick (the one picked when a
   * name fits several) }.
   * Returns { text, date, time, repeat, cid, choices: [{ id, name }], dated (a day was typed), title }.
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
    if (text.replace('{c}', '').trim() === '' && (ids.length === 1 || o.cid)) text = 'Follow up with {c}';
    if (text && !text.startsWith('{c}')) text = text[0].toUpperCase() + text.slice(1);
    text = text.slice(0, TEXT_MAX).trim();
    const nameOf = id => { const c = clients.find(x => x.id === id); return c ? plainName(c.name) : ''; };
    const cid = o.cid || (ids.length === 1 ? ids[0] : null);
    const choices = !o.cid && ids.length > 1 ? ids.map(id => ({ id, name: nameOf(id) })) : [];
    return { text, date, time, repeat, cid, choices, dated, title: text ? titleOf(text, cid ? nameOf(cid) : '') : '' };
  }

  // ---- saved state ----
  function sanitizeItem(v) {
    if (!isObj(v) || !ID_RE.test(String(v.id || '')) || !validDate(v.d)) return null;
    const t = cleanText(v.t, TEXT_MAX); if (!t) return null;
    const o = { id: v.id, t, d: v.d };
    if (typeof v.h === 'string' && TIME_RE.test(v.h)) o.h = v.h;
    if (typeof v.r === 'string' && REP_RE.test(v.r)) { o.r = v.r; if (/[my]$/.test(v.r) && Number.isInteger(v.a) && v.a >= 29 && v.a <= 31) o.a = v.a; }
    if (ID_RE.test(String(v.c || ''))) o.c = v.c;
    if (validDate(v.x)) o.x = v.x;
    return o;
  }
  function sanitizeState(state, today) {
    const out = { i: [] };
    if (!isObj(state)) return out;
    const seen = new Set(), open = [], done = [], from = validDate(today) ? addDays(today, -DONE_DAYS) : '';
    for (const v of Array.isArray(state.i) ? state.i : []) {
      const o = sanitizeItem(v); if (!o || seen.has(o.id)) continue;
      seen.add(o.id);
      if (!o.x) open.push(o); else if (o.x >= from) done.push(o);
    }
    done.sort((a, b) => (a.x < b.x ? 1 : a.x > b.x ? -1 : 0));
    out.i = open.slice(0, MAX_OPEN).concat(done.slice(0, MAX_DONE));
    if (isObj(state.n)) {
      const n = {}; let k = 0;
      for (const id of Object.keys(state.n)) {
        if (!ID_RE.test(id) || !own(state.n, id) || typeof state.n[id] !== 'string' || k >= MAX_NOTES) continue;
        const s = cleanText(state.n[id], NOTE_MAX); if (s) { n[id] = s; k++; }
      }
      if (k) out.n = n;
    }
    return out;
  }
  const isEmptyState = st => !isObj(st) || (!(Array.isArray(st.i) && st.i.length) && !(isObj(st.n) && Object.keys(st.n).length));

  /**
   * Apply one change from the agent (returns { state, id?, copy?, next? } with a new, tidied state; throws on bad input).
   *   add      {text, date?, time?, repeat?, cid?}   a new one (no date: today)
   *   edit     {id, text?, date?, time?, repeat?, cid?}   only the fields sent change ('' clears time, repeat, cid)
   *   done     {id}                    done today; a repeating one moves to its next date and leaves a done copy (copy)
   *   move     {id, date}              another day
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
    const last = `${Number(today.slice(0, 4)) + MAX_AHEAD_YEARS}-12-31`;
    const setDate = (it, d) => { need(validDate(d) && d >= '2000-01-01' && d <= last, 'pick a day'); it.d = d; };
    const setFields = (it, creating) => {
      if (creating || o.text != null) { need(typeof o.text === 'string', 'say what to do'); const t = cleanText(o.text, TEXT_MAX); need(t, 'say what to do'); it.t = t; }
      if (creating || o.date != null) setDate(it, o.date == null || o.date === '' ? today : o.date);
      if (o.time != null) { if (o.time === '') delete it.h; else { need(TIME_RE.test(String(o.time)), 'the time must be a time of day'); it.h = String(o.time); } }
      if (o.repeat != null) { if (o.repeat === '') delete it.r; else { need(REP_RE.test(String(o.repeat)), 'how often must be every few days, weeks, months or years'); it.r = String(o.repeat); } }
      if (o.cid != null) { if (o.cid === '') delete it.c; else { need(ID_RE.test(String(o.cid)), 'pick the client'); it.c = String(o.cid); } }
      // the day of the month it belongs to, when a short month would lose it
      if (creating || o.date != null || o.repeat != null) { delete it.a; const dom = Number(it.d.slice(8)); if (it.r && /[my]$/.test(it.r) && dom >= 29) it.a = dom; }
    };
    const freshId = seed => { let k = 0, id; do id = hash12(`todo|${seed}|${k++}`); while (st.i.some(x => x.id === id)); return id; };
    if (action === 'add') {
      need(st.i.filter(x => !x.x).length < MAX_OPEN, `at most ${MAX_OPEN} to-dos at a time`);
      const it = {}; setFields(it, true);
      it.id = freshId(`${it.t}|${it.d}|${it.h || ''}|${it.c || ''}|${st.i.length}`);
      st.i.unshift(it);
      return { state: sanitizeState(st, today), id: it.id };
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
    if (action === 'move') { need(!it.x, 'it’s done already'); setDate(it, o.date); return { state: sanitizeState(st, today), id }; }   // the day of the month a monthly one belongs to stays
    if (action === 'delete') { st.i.splice(at, 1); return { state: sanitizeState(st, today), id }; }
    need(action === 'done', 'unknown action');
    need(!it.x, 'it’s done already');
    if (!it.r) { it.x = today; return { state: sanitizeState(st, today), id }; }
    const copy = Object.assign({}, it, { id: freshId(`done|${id}|${it.d}|${today}`), x: today }); delete copy.r; delete copy.a;
    it.d = nextDate(it.d, it.r, today, it.a); st.i.push(copy);
    return { state: sanitizeState(st, today), id, copy: copy.id, next: it.d };
  }

  /**
   * The list for the page and the Agenda. names: every client's name on the statements. opts: { today }.
   * items: open, soonest first (one with a time before one without on the same day); done: the latest first.
   */
  function buildTodos(state, names, opts) {
    const today = opts && validDate(opts.today) ? opts.today : todayISO();
    const st = sanitizeState(state, today), by = new Map();
    for (const n of names || []) if (n) by.set(clientId(n), n);
    const view = it => {
      const client = it.c ? by.get(it.c) || null : null, name = client ? plainName(client) : '', days = daysBetween(today, it.d);
      return { id: it.id, title: titleOf(it.t, name), text: it.t, date: it.d, time: it.h || null, time_fmt: it.h ? fmtTime(it.h) : '', repeat: it.r || null, repeat_label: repeatLabel(it.r),
        cid: it.c || null, client, name, days, late: !it.x && days < 0, done: it.x || null, raw: it };
    };
    const open = st.i.filter(x => !x.x).map(view), done = st.i.filter(x => x.x).map(view);
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    open.sort((a, b) => cmp(a.date, b.date) || cmp(a.time || '99', b.time || '99') || cmp(a.title, b.title));
    const notes = {}; for (const id of Object.keys(st.n || {})) if (by.has(id)) notes[by.get(id)] = st.n[id];
    return { today, items: open, done: done.slice(0, HOME_DONE), notes,
      totals: { open: open.length, late: open.filter(x => x.late).length, today: open.filter(x => x.days === 0).length, week: open.filter(x => x.days >= 0 && x.days < 7).length, done: done.length, notes: Object.keys(notes).length } };
  }

  return { parseQuick, findClient, buildTodos, applyAction, sanitizeState, isEmptyState, nextDate, clientId, plainName, titleOf, fmtTime, fmtDay, repeatLabel,
    TEXT_MAX, NOTE_MAX, MAX_OPEN, MAX_DONE, DONE_DAYS };
});
