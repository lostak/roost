// ---- Drives and costs: what the work costs, logged when it happens, in one typed line -----------------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json / the phone's
// own store; HiStak: the account's settings). It runs on the server (the log and its yearly totals, in the summary as
// DATA.costs) and in the page (reading what is typed, as it is typed), so it has no Node modules and no I/O. Reading a
// client's name is todos.js's, the same as for a to-do.
//
//   "34 miles to Alice Sample and back"  -> 68 miles, Alice Sample, a client visit; worth 68 x the IRS rate of that day
//   "drove to Alice yesterday"           -> the miles it was the last time
//   "41,200 to 41,234 to the bank"       -> 34 miles, from the odometer
//   "lunch with Bo 38.50"                -> $38.50, Meals, about Bo Example
//   "dialer $89 every month"             -> $89, CRM / software, today and on every 26th after it, by itself
//
// What counts: a drive is worth its miles at the IRS standard rate of its day (irs.gov/tax-professionals/
// standard-mileage-rates), which already holds gas, repairs and insurance, so a "gas" entry is kept but never added on
// top. Of a business meal half is deductible (Pub. 463); all of it is a cost. For a drive the IRS wants the day, where to,
// what for and the miles, written down at or near the time, and the car's miles for the whole year (Pub. 463).
//
// Saved state: { items: { k1: { d: 'YYYY-MM-DD', m: miles, t: where, p: what for, c?: client id } | { d, a: dollars,
//   g: kind, t: what, c?: client id, r?: 1 (has the receipt), f?: its photo (receipts.js),
//   l?: the source of clients it was spent on, picked by hand ('-': none; else the words say it, sourceOf),
//   e?: how often it repeats ('1m', '1y', '2w'), x?: the last day it may fall on, s?: [days left out],
//   o?: its day of the month when d is shorter than that (31: on the 31st, or the month's last day) } }, n: the next number, o?: { '2026': the car's miles that
//   year } }. A client is the coded id of todos.js and stands in the text as {c}.
//
// A cost that repeats is saved once and counted on each of its days up to today: nothing has to run on the day, and a
// phone that was off misses none. buildCosts lists each time as an entry of its own, 'k12@2026-05-01' (the first: 'k12');
// its "repeats" are the ones still going, with their next day.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./todos.js'));
  else root.Costs = factory(root.Todos);
})(typeof self !== 'undefined' ? self : this, function (Todos) {
  'use strict';

  const DAY = 864e5;
  const TEXT_MAX = 120, MAX_ITEMS = 8000, MAX_MANY = 500, MAX_MILES = 2000, MAX_AMOUNT = 1e6, RECEIPT_FROM = 75;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, ID_RE = /^k[1-9]\d{0,5}$/, TIME_RE = /^(k[1-9]\d{0,5})(?:@(\d{4}-\d{2}-\d{2}))?$/, EVERY_RE = /^(?:[1-9]|1[0-2])[wmy]$/, CID_RE = /^[a-f0-9]{12}$/, PHOTO_RE = /^[a-f0-9]{16}$/;
  // The IRS standard rate for business miles, cents a mile, from that day on. The last one holds until the next is known.
  const RATES = [['2020-01-01', 57.5], ['2021-01-01', 56], ['2022-01-01', 58.5], ['2022-07-01', 62.5], ['2023-01-01', 65.5], ['2024-01-01', 67],
    ['2025-01-01', 70], ['2026-01-01', 72.5], ['2026-07-01', 76], ['2027-01-01', 76.5]];
  const RATES_TO = '2027-12-31';   // the last day the IRS has published a rate for
  // [key, name, share of it that's deductible, the words that mean it]. The first six are the Expenses page's own kinds.
  const KINDS = [
    ['leads', 'Leads', 1, /\b(?:leads?|lead vendor|live transfers?|benepath|shared list)\b/i],
    ['marketing', 'Marketing', 1, /\b(?:marketing|ads?|adverti[sz]\w*|facebook|google ads|flyers?|postcards?|mailers?|business cards?|brochures?|signs?|banners?|booth|sponsor\w*|website|domain|giveaways?|event)\b/i],
    ['eo', 'E&O / licensing', 1, /(?:\be\s?&\s?o\b|\berrors and omissions\b|\blicen[sc]\w*\b|\bappointment fees?\b|\bahip\b|\bnipr\b|\bce\b|\bcontinuing ed\w*\b|\bcertification\b)/i],
    ['crm', 'CRM / software', 1, /\b(?:crm|software|subscription|app|dialer|zoom|microsoft|office 365|quickbooks|docusign|dropbox|chatgpt|claude|hosting)\b/i],
    ['staff', 'Staff / VA', 1, /\b(?:staff|va|virtual assistant|assistant|payroll|contractor|admin help)\b/i],
    ['meals', 'Meals', 0.5, /\b(?:lunch|dinner|breakfast|brunch|coffee|meal|meals|restaurant|drinks|starbucks|cafe|snacks?)\b/i],
    ['parking', 'Parking & tolls', 1, /\b(?:parking|parked|meter|tolls?)\b/i],
    ['travel', 'Travel', 1, /\b(?:hotel|motel|lodging|airbnb|flight|airfare|airline|uber|lyft|taxi|cab|train|bus|rental car|luggage|baggage)\b/i],
    ['phone', 'Phone & internet', 1, /\b(?:phone|cell|internet|wifi|wi-fi|verizon|t-mobile|at&t|comcast|xfinity)\b/i],
    ['office', 'Office & postage', 1, /\b(?:office|postage|stamps?|shipping|ups|fedex|usps|printer|printing|print|ink|toner|paper|folders?|envelopes?|desk|chair|laptop|computer|monitor|staples|rent)\b/i],
    ['gas', 'Gas & repairs', 0, /\b(?:gas|gasoline|fuel|diesel|oil change|tires?|car wash|car repair|car insurance|mechanic|brakes?|registration)\b/i],
    ['other', 'Other', 1, null],
  ];
  const KIND = new Map(KINDS.map(k => [k[0], { k: k[0], label: k[1], share: k[2] }]));
  const WHYS = ['Client visit', 'Enrollment', 'Appointment', 'Event', 'Errand'];

  // Where new clients come from (prospects.js's sources), and the words of a cost that say it was spent there. The first that
  // fits counts; one picked by hand ('l' on the entry, '-' for none of them) always does. Money for leads or marketing
  // belongs somewhere; any other cost only when its words say so ("dinner for the seminar").
  const SOURCES = [
    ['t65', 'Turning 65', /\b(?:turning 65|t-?65|aging in)\b/i],
    ['event', 'Event or seminar', /\b(?:events?|seminars?|workshops?|booth|expo|(?:health|senior|county) fair|sponsor\w*|open house|lunch and learn|giveaways?)\b/i],
    ['mail', 'Mailer', /\b(?:mailers?|mailings?|direct mail|postcards?|eddm|every door|letters?)\b/i],
    ['inbound', 'Inbound call', /\b(?:inbound|live transfers?|pay per call|call leads?|radio|tv|billboards?|yellow pages)\b/i],
    ['referral', 'Referral', /\b(?:referrals?|referred|thank[- ]you (?:gifts?|cards?))\b/i],
    ['online', 'Website or online', /\b(?:facebook|fb|instagram|google|youtube|tiktok|linkedin|nextdoor|online|internet|web(?:site)?|domain|seo|benepath|quotewizard|everquote|web leads?)\b/i],
    ['other', 'Other', null],
  ];
  const SRC_KEYS = new Set(SOURCES.map(x => x[0])), FOR_SALES = new Set(['leads', 'marketing']);

  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const ms = d => Date.parse(d + 'T00:00:00Z');
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const pad = n => String(n).padStart(2, '0');
  const addDays = (d, n) => iso(ms(d) + n * DAY);
  const validDate = s => typeof s === 'string' && DATE_RE.test(s) && !isNaN(ms(s)) && iso(ms(s)) === s;
  const todayISO = () => { const d = new Date(); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };   // the day here, not in UTC
  const cents = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const tenth = n => Math.round((Number(n) + 1e-9) * 10) / 10;
  const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX).trim();
  const cap = s => (s && !s.startsWith('{c}') ? s[0].toUpperCase() + s.slice(1) : s);
  function need(cond, msg) { if (!cond) throw new Error(msg); }

  // ---- worth ----
  function rateFor(d) { let r = RATES[0]; for (const x of RATES) if (x[0] <= d) r = x; return { cents: r[1], sure: d >= RATES[0][0] && d <= RATES_TO }; }
  const isDrive = it => isObj(it) && it.m != null;
  // Whole tenths of a mile times whole tenths of a cent, so half a cent is really half: 30.2 miles at 72.5¢ is $21.90 (21.895).
  const worth = it => (isDrive(it) ? Math.round(Math.round(it.m * 10) * Math.round(rateFor(it.d).cents * 10) / 100) / 100 : it.a);
  const share = it => (isDrive(it) ? 1 : (KIND.get(it.g) || KIND.get('other')).share);
  const missing = it => !isDrive(it) && !it.r && it.a >= RECEIPT_FROM && it.g !== 'gas';   // Pub. 463: a receipt from $75 on (lodging always)
  // The source a cost was spent on, or null. guessed: nobody picked it.
  function sourceOf(it) {
    if (isDrive(it) || it.g === 'gas') return null;
    if (it.l) return it.l === '-' ? null : it.l;
    const hit = SOURCES.find(x => x[2] && x[2].test(String(it.t || '')));
    return hit && (FOR_SALES.has(it.g) || ['event', 'mail'].includes(hit[0])) ? hit[0] : null;
  }
  const noReceipt = it => missing(it) || (!isDrive(it) && !it.r && it.g === 'travel' && /\b(?:hotel|motel|lodging|airbnb)\b/i.test(it.t));

  // ---- costs that repeat ----
  const AHEAD = 400, MAX_TIMES = 1200, MAX_OUT = 200;   // how far off the first one may be (days); times counted; days left out
  /** Every day a cost falls on up to `to`, the ones left out not among them. The 31st is the 30th in a short month. */
  function daysOf(it, to) {
    const out = [], end = it.x && it.x < to ? it.x : to, day = it.o || Number(it.d.slice(8)); let d = it.d;
    for (let k = 0; d <= end && k < MAX_TIMES; k++) { if (!it.s || !it.s.includes(d)) out.push(d); if (!it.e) break; d = Todos.nextDate(d, it.e, d, day); }
    return out;
  }
  /** The next day after today it falls on, or null when it doesn't repeat (any more). */
  const nextOf = (it, today) => (it.e ? daysOf(it, addDays(today, 2 * AHEAD + 366 * 12)).find(d => d > today) || null : null);
  // One of its times as an entry. A photo shows one receipt, so it stays with the first; "I have the receipts" is said of all.
  function timeOf(id, it, d) { const o = Object.assign({ id: d === it.d ? id : `${id}@${d}` }, it, { d }); delete o.s; if (d !== it.d && o.f) { delete o.f; delete o.r; } return o; }
  const nextYear = d => Todos.nextDate(d, '1y', d, Number(d.slice(8)));
  // What it comes to in a month, for "$214 a month".
  const aMonth = it => { const n = Number(it.e.slice(0, -1)), u = it.e.slice(-1); return u === 'm' ? it.a / n : u === 'y' ? it.a / n / 12 : it.a * 365.25 / 12 / (7 * n); };

  // ---- reading what is typed ----
  const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const WD_RE = '(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?';
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MON_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const END = '(?=$|[\\s,.;:!?)])';
  const ymd = (y, m, d) => { const s = `${y}-${pad(m)}-${pad(d)}`; return validDate(s) ? s : null; };
  // what's logged has happened: a month and day with no year is the latest one, not the next
  function lastMD(today, m, d, yr) {
    if (yr) return ymd(Number(yr) < 100 ? 2000 + Number(yr) : Number(yr), m, d);
    for (let y = Number(today.slice(0, 4)), k = 0; k < 5; k++) { const x = ymd(y - k, m, d); if (x && x <= today) return x; }
    return null;
  }
  const DAYS = [
    ['(?:on\\s+)?(today|this morning|this afternoon|tonight)', (m, t) => t],
    ['the\\s+day before yesterday', (m, t) => addDays(t, -2)],
    ['(?:on\\s+)?(?:yesterday|last night)', (m, t) => addDays(t, -1)],
    ['(\\d{1,3})\\s+days?\\s+ago', (m, t) => addDays(t, -Number(m[1]))],
    ['(?:a|one)\\s+week\\s+ago', (m, t) => addDays(t, -7)],
    [`(?:on\\s+)?(last\\s+)?${WD_RE}`, (m, t) => { const wd = WD.indexOf(m[2].slice(0, 3).toLowerCase()), n = (new Date(ms(t)).getUTCDay() - wd + 7) % 7; return addDays(t, -(n || (m[1] ? 7 : 0))); }],
    [`(?:on\\s+)?${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?`, (m, t) => lastMD(t, MON.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, Number(m[2]), m[3])],
    ['(?:on\\s+)?(20\\d\\d)-(\\d{2})-(\\d{2})', m => ymd(Number(m[1]), Number(m[2]), Number(m[3]))],
    ['(?:on\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?', (m, t) => lastMD(t, Number(m[1]), Number(m[2]), m[3])],
  ];
  const key = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}{}]+/gu, ' ').replace(/\b(?:the|a|an|my)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const sameplace = (a, b) => (a.c || '') === (b.c || '') && key(a.t) === key(b.t);

  /**
   * Read one typed line. opts: { today, clients: [{ id, name }], cid (the client it's for already), pick (the one picked when
   * a name fits several), log: [entries as saved, the latest first] (for the miles of a drive made before, and the kind a
   * thing was the last time) }.
   * Returns { drive, date, dated, miles, back (typed one way, counted both), known (the miles are the last drive's), amount,
   * kind, sure (the kind was typed or logged before), where, why, text, cid, choices: [{ id, name }], both (a cost in the
   * same line as a drive: { amount, kind, text }), every (a cost that repeats: '1m') }.
   */
  function parse(input, opts) {
    const o = opts || {}, today = validDate(o.today) ? o.today : todayISO(), log = Array.isArray(o.log) ? o.log : [];
    let s = ' ' + String(input == null ? '' : input).replace(/[\u0000-\u001f\u007f<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) + ' ';
    const clients = Array.isArray(o.clients) ? o.clients : [];
    const who = Todos.findClient(s, o.cid ? [] : clients, o.pick);
    s = who.s;
    const take = (re, fn) => { const m = re.exec(s); if (!m) return false; const r = fn(m); if (r === false || r === null) return false; s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return true; };
    const rx = body => new RegExp('\\s' + body + END, 'i');
    const num = t => Number(String(t).replace(/,/g, ''));

    // how often: "every month", "every 2 weeks", "every friday", "$89 a month", "89/mo", "monthly"
    let every = null, date = null; const U = { w: 'w', m: 'm', q: 'm', y: 'y', a: 'y' }, often = (n, u) => { u = u[0].toLowerCase(); every = `${n * (u === 'q' ? 3 : 1)}${U[u]}`; if (!EVERY_RE.test(every)) every = null; return !!every; };
    if (!take(rx(`every\\s+(other\\s+)?${WD_RE}`), m => { every = m[1] ? '2w' : '1w'; const wd = WD.indexOf(m[2].slice(0, 3).toLowerCase()); date = addDays(today, -((new Date(ms(today)).getUTCDay() - wd + 7) % 7)); })
      && !take(rx('(?:of\\s+)?(?:every|each)\\s+(?:(other|second)\\s+|(\\d{1,2}|two|three|six)\\s+)?(week|month|quarter|year)s?'), m => often(m[1] ? 2 : m[2] ? { two: 2, three: 3, six: 6 }[m[2].toLowerCase()] || Number(m[2]) : 1, m[3]))
      && !take(/\s?\/\s?(wk|week|mo|month|qtr|quarter|yr|year)\.?(?=$|[\s,;:!?)])/i, m => often(1, m[1]))
      && !take(/(?<=\d)\s(?:a|per)\s+(week|month|quarter|year)(?!\s+ago)(?=$|[\s,.;:!?)])/i, m => often(1, m[1])))
      take(rx('(weekly|monthly|quarterly|yearly|annually)'), m => often(1, m[1]));
    let starts = false; if (every) s = s.replace(/\s(since|starting|beginning|from)(?:\s+on)?(?=\s(?:\d|the\s+\d|today\b|yesterday\b|last\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?(?:\s|$)))/i, (m, w) => { starts = !/since/i.test(w); return ''; });
    if (!date) for (const [body, fn] of DAYS) if (take(rx(body), m => { const d = fn(m, today); if (!d) return false; date = d; })) break;
    if (every && !date) {   // "on the 5th" is the latest 5th, "since March" the 1st of it
      take(rx('(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)?'), m => { for (let k = 0; k < 3; k++) { const t = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1)), d = ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, Number(m[1])); if (d && d <= today) { date = d; return true; } } return false; })
        || take(rx(MON_RE), m => { date = lastMD(today, MON.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, 1); return !!date; });
    }
    if (starts && date) { const next = nextYear(date), off = d => Math.abs(ms(d) - ms(today)); if (off(next) < off(date)) date = next; }   // "starting Jan 5", said in December

    let miles = null, back = false, amount = null, drive = false;
    // the odometer, before and after: "41,200 to 41,234", "odometer 200-234"
    take(/\s(?:(?:odo(?:meter)?|from)\s+)?(\d{1,3},\d{3}|\d{4,6})(?:\.(\d))?\s*(?:-|–|—|to)\s*(\d{1,3},\d{3}|\d{4,6})(?:\.(\d))?(?:\s*(?:mi|miles?))?(?=$|[\s,.;:!?)])/i, m => {
      const a = num(m[1]) + Number(m[2] || 0) / 10, b = num(m[3]) + Number(m[4] || 0) / 10; if (!(b > a) || b - a > MAX_MILES) return false; miles = tenth(b - a); });
    if (miles == null) take(/\s(\d{1,4}(?:\.\d{1,2})?)\s*-?\s*(?:mi\.?|miles?)(?=$|[\s,.;:!?)])/i, m => { miles = tenth(Number(m[1])); });
    if (miles == null) take(/\smiles\s+(?=to\s.*?\s(\d{1,4}(?:\.\d)?)[\s.]*$)/i, m => { miles = tenth(Number(m[1])); s = s.replace(/\s\d{1,4}(?:\.\d)?[\s.]*$/, ' '); });   // "miles to the Denver office 45"
    if (take(/[\s,](?:each way|one way and back|there and back|both ways|and back(?: again)?|(?:x|×)\s?2)(?=$|[\s,.;:!?)])/i, () => {})) { back = true; drive = true; if (miles != null) miles = tenth(miles * 2); }
    take(/[\s,](?:round[ -]?trip|total)(?=$|[\s,.;:!?)])/i, m => { if (/total/i.test(m[0]) && miles == null) return false; if (/round/i.test(m[0])) drive = true; });   // "68 miles round trip" is 68
    if (take(/\s(?:i\s+)?(?:drive|drove|driving|drives|mileage)(?:\s+(?:out|over))?(?=$|[\s,.;:!?)])/i, () => {}) || miles != null) drive = true;

    const money = /\s(?:for\s+)?\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?=$|[\s,;:!?)]|\.(?:\s|$))/i;
    let both = null;
    if (drive) {   // "... and $6 parking": a cost of its own, saved beside the drive
      take(/[\s,](?:(?:and|plus|with|\+)\s+)?\$\s?(\d+(?:\.\d{1,2})?)(?:\s+(?:(?:for|of|in)\s+)?([^,.;$]*))?/i, m => {
        const t = String(m[2] || '').replace(/\{c\}/g, '').trim(), k = KINDS.find(x => x[3] && x[3].test(t));
        if (!(num(m[1]) > 0)) return false;
        both = { amount: cents(num(m[1])), kind: k ? k[0] : 'other', text: cap(clean(t)) };
      });
    }
    else {
      take(money, m => { amount = cents(num(m[1])); }) ||
      take(/\s(?:for\s+)?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?:\s*(?:dollars|bucks|usd))?(?=$|[\s,;:!?)]|\.(?:\s|$))/i, m => { amount = cents(num(m[1])); }) ||
      take(/\s(?:for\s+)?(\d{1,3}(?:,\d{3})+|\d+)\s*(?:dollars|bucks|usd)(?=$|[\s,.;:!?)])/i, m => { amount = cents(num(m[1])); });
      if (amount == null) {   // a bare whole number: the last one, or the first when the line starts with it
        const all = s.match(/\s\$?\d[\d,.]*(?=\s)/g) || [];
        const first = /^\s(\d{1,3}(?:,\d{3})+|\d+)(?=\s)/.exec(s), last = /\s(?:for\s+)?(\d{1,3}(?:,\d{3})+|\d+)[\s.]*$/i.exec(s), m = last || first || (all.length === 1 ? /\s(\d{1,3}(?:,\d{3})+|\d+)(?=\s)/.exec(s) : null);
        if (m) { amount = cents(num(m[1])); s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length) + ' '; }
      }
    }

    // a name by itself after the day and the numbers are gone ("lunch with bo")
    let ids = who.ids;
    if (!ids.length && !o.cid) { const again = Todos.findClient(s, clients, o.pick, true); ids = again.ids; s = again.s; }
    const cid = o.cid || (ids.length === 1 ? ids[0] : null);
    const nameOf = id => { const c = clients.find(x => x.id === id); return c ? Todos.plainName(c.name) : ''; };
    const choices = !o.cid && ids.length > 1 ? ids.map(id => ({ id, name: nameOf(id) })) : [];
    const tidy = t => t.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/^[\s,;:.\-–—]+/, '').replace(/[\s,;:.\-–—]+$/, '').replace(/(?:^|\s+)(?:on|at|for|to|and|from|,)$/i, '').trim();
    let text = tidy(s);
    const out = { drive, date: date || today, dated: !!date, miles: null, back: false, known: false, amount: null, kind: null, sure: false, where: '', why: '', text: '', cid, choices, both: null, every: null };

    if (drive) {
      text = tidy(text.replace(/^(?:(?:and|for|of)\s+)+/i, ''));
      const at = /(?:^|\s)to\s+/i.exec(' ' + text), rest = at ? (' ' + text).slice(at.index + at[0].length) : text;
      const pre = at ? tidy((' ' + text).slice(0, at.index)) : '';
      const cut = /\s*(?:,|;|\s-\s|\s–\s|\sfor\s|\sabout\s|\sre:?\s|\(|:\s)\s*/i.exec(rest);
      let where = tidy(cut ? rest.slice(0, cut.index) : rest), why = tidy(cut ? rest.slice(cut.index + cut[0].length).replace(/\)$/, '') : '');
      if (!at && /^(?:for|about)\s/i.test(rest)) { why = tidy(rest.replace(/^(?:for|about)\s+/i, '')); where = ''; }
      if (/^(?:see|visit|meet|meet with|enroll|sign up|help)\s+\{c\}$/i.test(where)) { if (/^(?:enroll|sign up)/i.test(where) && !why) why = 'Enrollment'; where = '{c}'; }
      if (pre && !why) why = pre;
      if (!where && cid) where = '{c}';
      out.where = cap(clean(where)); out.why = cap(clean(why));
      const was = out.where ? log.find(x => isDrive(x) && sameplace(x, { c: cid || '', t: out.where })) : null;
      if (miles == null && was) { miles = was.m; out.known = true; }
      if (!out.why) out.why = was && was.p ? was.p : cid ? 'Client visit' : '';
      out.miles = miles != null && miles > 0 && miles <= MAX_MILES ? miles : null; out.back = back && !out.known;
      out.both = both; out.every = every;
      return out;
    }
    const kind = KINDS.find(k => k[3] && k[3].test(text)), was = text ? log.find(x => !isDrive(x) && key(x.t) === key(text)) : null;
    out.text = cap(clean(text));
    out.amount = amount != null && amount > 0 && amount <= MAX_AMOUNT ? amount : null;
    out.kind = was ? was.g : kind ? kind[0] : 'other'; out.sure = !!(was || kind); out.every = every;
    return out;
  }

  // ---- saved state ----
  function sanitizeItem(v) {
    if (!isObj(v) || !validDate(v.d)) return null;
    const c = CID_RE.test(String(v.c || '')) ? { c: v.c } : {};
    if (v.m != null) {
      const m = tenth(v.m), t = clean(v.t); if (!(m > 0) || m > MAX_MILES || !t) return null;
      const o = Object.assign({ d: v.d, m, t }, c), p = clean(v.p); if (p) o.p = p; return o;
    }
    const a = cents(v.a), t = clean(v.t); if (!(a > 0) || a > MAX_AMOUNT) return null;
    const o = Object.assign({ d: v.d, a, g: KIND.has(v.g) ? v.g : 'other', t: t || KIND.get(KIND.has(v.g) ? v.g : 'other').label }, c); if (v.r) o.r = 1; if (PHOTO_RE.test(String(v.f || ''))) { o.r = 1; o.f = v.f; }
    if (v.l === '-' || SRC_KEYS.has(v.l)) o.l = v.l;
    if (EVERY_RE.test(String(v.e || ''))) {
      o.e = v.e; if (Number.isInteger(v.o) && v.o <= 31 && v.o > Number(v.d.slice(8)) && !/w$/.test(v.e) && Number(addDays(v.d, 1).slice(8)) === 1) o.o = v.o;
      if (validDate(v.x)) { if (v.x < v.d) return null; o.x = v.x; }
      const out = Array.isArray(v.s) ? [...new Set(v.s.filter(d => validDate(d) && d >= v.d && !(o.x && d > o.x)))].sort().slice(-MAX_OUT) : []; if (out.length) o.s = out;
    }
    return o;
  }
  const numOf = id => parseInt(id.slice(1), 10);
  function sanitizeState(state) {
    const out = { items: {}, n: 1 }; if (!isObj(state)) return out;
    const ids = isObj(state.items) ? Object.keys(state.items).filter(k => ID_RE.test(k) && own(state.items, k)).sort((a, b) => numOf(a) - numOf(b)) : [];
    const old = ids.length > MAX_ITEMS ? new Set(ids.filter(k => !isObj(state.items[k]) || !state.items[k].e).slice(0, ids.length - MAX_ITEMS)) : null;   // what goes on by itself is no old entry
    for (const id of ids) { if (old && old.has(id)) continue; const it = sanitizeItem(state.items[id]); if (it) out.items[id] = it; }
    out.n = Math.max(1, Number.isInteger(state.n) && state.n < 1e6 ? state.n : 1, ...ids.slice(-1).map(id => numOf(id) + 1));
    if (isObj(state.o)) { const o = {}; for (const y of Object.keys(state.o)) { const v = Math.round(Number(state.o[y])); if (/^20\d\d$/.test(y) && v > 0 && v <= 500000) o[y] = v; } if (Object.keys(o).length) out.o = o; }
    if (isObj(state.h)) { const h = {}; for (const y of Object.keys(state.h)) { const v = isObj(state.h[y]) ? state.h[y] : {}, a = Math.round(Number(v.a)), m = Math.round(Number(v.m == null ? 12 : v.m)); if (/^20\d\d$/.test(y) && a > 0 && a <= 5000 && m > 0) h[y] = m < 12 ? { a, m } : { a }; } if (Object.keys(h).length) out.h = h; }
    return out;
  }
  const isEmptyState = st => !isObj(st) || (!(isObj(st.items) && Object.keys(st.items).length) && !['o', 'h'].some(k => isObj(st[k]) && Object.keys(st[k]).length));

  /**
   * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
   *   drive    {date?, miles, where, why?, cid?}         a drive (no date: today)
   *   cost     {date?, amount, kind, text?, cid?, receipt?, photo?, every?}   photo: its id ('' takes it off); every: '1m'
   *   many     {items: [{date, amount, kind, text}]}     several costs at once, from a bank's list (bankread.js)
   *   edit     {id, ...the same fields, only?}           only the fields sent change ('' clears why, cid and every)
   *   delete   {id, only?}
   *   source   {ids, source}                             which source these were spent on ('-': none), all their times
   *   stop     {id}                                      it repeats no more; what is logged up to today stays
   *   restore  {id, item} or {items: {id: item}}         Undo: put it back as it was (no item: remove it)
   * One time of a cost that repeats ('k12@2026-05-01', or 'k12' for the first) is changed or deleted from that day on, the
   * ones before it stay as they were; only: that one time and no other. was: what to restore, { id: the item before }.
   *   odometer {year, miles}                             all the car's miles that year ('' clears it)
   *   home     {year, feet, months?}                     the room at home used only for work ('' clears it; no months: 12)
   */
  function applyAction(state, o, today) {
    today = validDate(today) ? today : todayISO();
    const st = sanitizeState(state); o = isObj(o) ? o : {};
    const action = String(o.action || ''), had = {}, done = id => ({ state: sanitizeState(st), id, was: had });
    const keep = id => { if (!own(had, id)) had[id] = own(st.items, id) ? JSON.parse(JSON.stringify(st.items[id])) : null; };
    if (action === 'odometer') {
      const y = String(o.year); need(/^20\d\d$/.test(y), 'pick the year');
      const all = Object.assign({}, st.o || {});
      if (o.miles == null || o.miles === '') delete all[y];
      else { const v = Math.round(Number(o.miles)); need(v > 0 && v <= 500000, 'the car’s miles that year must be a number'); all[y] = v; }
      st.o = all; return done(null);
    }
    if (action === 'home') {
      const y = String(o.year); need(/^20\d\d$/.test(y), 'pick the year');
      const all = Object.assign({}, st.h || {});
      if (o.feet == null || o.feet === '') delete all[y];
      else { const a = Math.round(Number(o.feet)), m = o.months == null || o.months === '' ? 12 : Math.round(Number(o.months)); need(a > 0 && a <= 5000, 'the square feet of the room must be a number'); need(m > 0 && m <= 12, 'a year has 1 to 12 months'); all[y] = { a, m }; }
      st.h = all; return done(null);
    }
    const setDate = (it, d) => { need(validDate(d) && d >= '2020-01-01', 'pick the day it was'); need(d <= addDays(today, it.e ? AHEAD : 1), it.e ? 'that is too far off' : 'that day hasn’t come yet'); if (d !== it.d) delete it.o; it.d = d; };   // one day of grace: a phone and its server can be in two time zones
    const setClient = it => { if (o.cid != null) { if (o.cid === '') delete it.c; else { need(CID_RE.test(String(o.cid)), 'pick the client'); it.c = String(o.cid); } } };
    const setFields = (it, creating) => {
      if (o.every != null && action !== 'drive' && !isDrive(it)) { if (o.every === '') { delete it.e; delete it.x; delete it.s; delete it.o; } else { need(EVERY_RE.test(String(o.every)), 'pick how often it repeats'); it.e = String(o.every); } }
      if (creating || o.date != null) setDate(it, o.date == null || o.date === '' ? today : o.date);
      if (isDrive(it) || action === 'drive') {
        if (creating || o.miles != null) { const m = tenth(o.miles); need(m > 0, 'how many miles was it'); need(m <= MAX_MILES, `at most ${MAX_MILES} miles a drive`); it.m = m; }
        if (creating || o.where != null) { need(typeof o.where === 'string' && clean(o.where), 'say where you went'); it.t = clean(o.where); }
        if (o.why != null) { const p = clean(o.why); if (p) it.p = p; else delete it.p; }
      } else {
        if (creating || o.amount != null) { const a = cents(o.amount); need(a > 0, 'how much was it'); need(a <= MAX_AMOUNT, 'that is more than it can hold'); it.a = a; }
        if (creating || o.kind != null) { need(KIND.has(o.kind), 'pick what kind of cost it is'); it.g = o.kind; }
        if (creating || o.text != null) it.t = clean(o.text) || KIND.get(it.g).label;
        if (o.photo != null) { if (o.photo === '') delete it.f; else { need(PHOTO_RE.test(String(o.photo)), 'that photo can’t be kept'); it.f = String(o.photo); } }
        if (o.source != null) { if (o.source === '') delete it.l; else { need(o.source === '-' || SRC_KEYS.has(o.source), 'pick where the clients come from'); it.l = o.source; } }
        if (o.receipt != null) { if (o.receipt) it.r = 1; else delete it.r; }
      }
      setClient(it);
    };
    if (action === 'drive' || action === 'cost') {
      need(Object.keys(st.items).length < MAX_ITEMS, `at most ${MAX_ITEMS} drives and costs`);
      const it = {}; setFields(it, true); const id = 'k' + st.n++; keep(id); st.items[id] = it; return done(id);
    }
    if (action === 'many') {
      const list = Array.isArray(o.items) ? o.items : []; need(list.length && list.length <= MAX_MANY, `up to ${MAX_MANY} costs at once`); need(Object.keys(st.items).length + list.length <= MAX_ITEMS, `at most ${MAX_ITEMS} drives and costs`);
      let id; for (const x of list) { need(isObj(x), 'nothing to log'); const one = applyAction(null, { action: 'cost', date: x.date, amount: x.amount, kind: x.kind, text: x.text }, today); id = 'k' + st.n++; had[id] = null; st.items[id] = one.state.items[one.id]; }
      return done(id);
    }
    if (action === 'source') {
      const ids = [...new Set((Array.isArray(o.ids) ? o.ids : []).map(k => String(k).split('@')[0]))]; need(ids.length && ids.length <= MAX_MANY && ids.every(k => ID_RE.test(k) && own(st.items, k) && !isDrive(st.items[k])), 'no such entry');
      need(o.source === '' || o.source === '-' || SRC_KEYS.has(o.source), 'pick where the clients come from');
      for (const k of ids) { keep(k); if (o.source === '') delete st.items[k].l; else st.items[k].l = o.source; }
      return done(ids[0]);
    }
    if (action === 'restore') {
      const all = isObj(o.items) ? o.items : { [String(o.id || '')]: o.item == null ? null : o.item }, ids = Object.keys(all); need(ids.length && ids.length <= MAX_MANY && ids.every(k => ID_RE.test(k)), 'no such entry');
      for (const k of ids) { keep(k); if (all[k] == null) { delete st.items[k]; continue; } const it = sanitizeItem(all[k]); need(it, 'nothing to put back'); st.items[k] = it; }
      return done(ids[0]);
    }
    const at = TIME_RE.exec(String(o.id || '')); need(at, 'no such entry');
    const id = at[1], it = st.items[id]; need(own(st.items, id), 'that entry is gone'); keep(id);
    const day = at[2] || it.d; need(!at[2] || (it.e && daysOf(it, day).includes(day)), 'that entry is gone');
    need(action === 'edit' || action === 'delete' || action === 'stop', 'unknown action');
    if (action === 'stop') { need(it.e, 'that one doesn’t repeat'); it.x = today; if (it.x < it.d || !daysOf(it, today).length) delete st.items[id]; return done(id); }
    // starts on a later one of its days: the 31st stays the 31st, also when it starts on February 28
    const begin = (to, d, from) => { const on = from.o || Number(from.d.slice(8)); delete to.o; if (on > Number(d.slice(8))) to.o = on; to.d = d; };
    const first = day === daysOf(it, addDays(today, AHEAD))[0];
    if (!it.e || (first && !o.only)) {
      if (action === 'delete') { delete st.items[id]; return done(id); }
      if (it.e) begin(it, day, it); setFields(it, false);
      if (it.x && it.x < it.d) delete it.x; return done(id);
    }
    // one time of several, or this one and the ones after it: what was before stays as it is
    const part = Object.assign({}, it); delete part.s;
    begin(part, day, it);
    if (o.only) { need(action === 'delete' || day <= today, 'that day hasn’t come yet'); delete part.e; delete part.x; delete part.o; it.s = (it.s || []).concat(day); } else { const cut = validDate(o.date) && o.date < day ? o.date : day; it.x = addDays(cut, -1); const later = (it.s || []).filter(d => d > day); if (later.length && (o.date == null || o.date === day)) part.s = later; }
    if (day !== it.d && part.f) { delete part.f; delete part.r; }
    if (it.x < it.d || !daysOf(it, addDays(today, AHEAD + 366 * 12)).length) delete st.items[id];
    if (action === 'delete') return done(id);
    const next = 'k' + st.n++; keep(next); setFields(part, false); if (part.x && part.x < part.d) delete part.x; st.items[next] = part; return done(next);
  }

  // ---- the year ----
  // One year of the log: miles and their worth, each kind's cost and what of it is deductible.
  // The room at home used only for work, by the IRS's simplified option: $5 a square foot, up to 300, for the months it was
  // used (irs.gov, Rev. Proc. 2013-13; Schedule C line 30). It's no money spent: it lowers the tax and not the profit he sees.
  const HOME_RATE = 5, HOME_MAX = 300;
  const homeWorth = h => (h ? cents(Math.min(HOME_MAX, h.a) * (h.m || 12) / 12 * HOME_RATE) : 0);
  function yearOf(items, year, odometer, home) {
    const y = { year, drives: 0, miles: 0, miles_worth: 0, costs: 0, spent: 0, total: 0, deductible: 0, gas: 0, no_receipt: 0, kinds: {}, odometer: odometer || null, share: null };
    const rates = new Map();
    for (const it of items) {
      if (Number(it.d.slice(0, 4)) !== year) continue;
      const w = worth(it);
      if (isDrive(it)) { y.drives++; y.miles += it.m; y.miles_worth += w; const c = rateFor(it.d).cents; rates.set(c, tenth((rates.get(c) || 0) + it.m)); continue; }
      y.costs++;
      if (it.g === 'gas') { y.gas += w; continue; }
      y.spent += w; y.kinds[it.g] = cents((y.kinds[it.g] || 0) + w); y.deductible += w * share(it);
      if (noReceipt(it)) y.no_receipt++;
    }
    y.miles = tenth(y.miles); y.miles_worth = cents(y.miles_worth); y.spent = cents(y.spent); y.gas = cents(y.gas);
    y.total = cents(y.spent + y.miles_worth); y.deductible = cents(y.deductible + y.miles_worth);
    y.rates = [...rates].map(([c, m]) => ({ cents: c, miles: m }));
    if (home) y.home = { feet: home.a, months: home.m || 12, worth: homeWorth(home) };
    if (y.odometer) y.share = y.miles <= y.odometer ? Math.round(y.miles / y.odometer * 1000) / 10 : null;
    return y;
  }
  // The year's costs: what was typed for the whole year on Expenses, and the log on top. rows: [{ k, label, typed, logged,
  // amount, deductible }], the biggest first; typed is { leads: 4000, ... }. home: the home office, in deductible and in no row.
  function together(typed, y) {
    const rows = [];
    for (const [k, label, part] of KINDS) {
      if (k === 'gas') continue;
      const t = Math.max(0, Number(isObj(typed) ? typed[k] : 0) || 0), l = y && y.kinds[k] || 0;
      if (t + l > 0) rows.push({ k, label, typed: t, logged: l, amount: cents(t + l), deductible: cents((t + l) * part) });
    }
    if (y && y.miles_worth > 0) rows.push({ k: 'miles', label: 'Driving', typed: 0, logged: y.miles_worth, amount: y.miles_worth, deductible: y.miles_worth });
    rows.sort((a, b) => b.amount - a.amount); const home = y && y.home ? y.home.worth : 0;
    return { rows, total: cents(rows.reduce((s, r) => s + r.amount, 0)), deductible: cents(rows.reduce((s, r) => s + r.deductible, 0) + home), home };
  }

  // ---- the same costs by the lines of the tax form ----
  // Schedule C (Form 1040), Part II, as on the 2026 form; where a kind goes by what the thing was, the words decide.
  const SCH_C = { 8: 'Advertising', 9: 'Car and truck expenses', 11: 'Contract labor', 15: 'Insurance (other than health)', 18: 'Office expense', '20b': 'Rent: other business property', 23: 'Taxes and licenses', '24a': 'Travel', '24b': 'Deductible meals', 25: 'Utilities', '27b': 'Other expenses (listed in Part V)' };
  const LINE_OF = { leads: '8', marketing: '8', eo: '15', crm: '27b', staff: '11', meals: '24b', parking: '9', travel: '24a', phone: '25', office: '18', other: '27b', miles: '9' };
  const LICENSE_RE = /\b(?:licen[sc]\w*|appointment fees?|ahip|nipr|ce|continuing ed\w*|certif\w*|renewal fee|exam)\b/i, RENT_RE = /\b(?:rent|co-?working|office space|suite)\b/i;
  const lineOf = (g, t) => (g === 'eo' && LICENSE_RE.test(t || '') && !/\b(?:e\s?&\s?o|insurance|errors)\b/i.test(t) ? '23' : g === 'office' && RENT_RE.test(t || '') ? '20b' : LINE_OF[g] || '27b');
  /**
   * What goes on which line. items: the log; typed: the year's own totals ({ leads: 4000 }); y: yearOf(). Returns { lines:
   * [{ line, label, amount, from: [[what, amount]] }] in the form's order, total (line 28), home (line 30); the two are together().deductible to the cent,
   * staff (what was paid to people), miles: { work, other (null: the car's miles aren't typed), drives, first, last }, no_receipt }.
   */
  function scheduleC(items, year, typed, y) {
    const by = new Map(), add = (line, what, amount) => { if (!(amount > 0)) return; if (!by.has(line)) by.set(line, new Map()); const m = by.get(line); m.set(what, (m.get(what) || 0) + amount); };
    const all = together(typed, y), mine = items.filter(x => Number(x.d.slice(0, 4)) === year && !isDrive(x) && x.g !== 'gas'), drives = items.filter(x => Number(x.d.slice(0, 4)) === year && isDrive(x)).map(x => x.d).sort();
    for (const r of all.rows) {
      if (r.k === 'miles') { add('9', `${fmtMiles(y.miles)} at the IRS rate`, r.deductible); continue; }
      const part = KIND.get(r.k).share, on = new Map(); if (r.typed) on.set(LINE_OF[r.k], r.typed);
      for (const x of mine) if (x.g === r.k) { const l = lineOf(x.g, x.t); on.set(l, (on.get(l) || 0) + x.a); }
      // a kind on two lines still adds up to its own cent
      let left = r.deductible; [...on].forEach(([l, a], i) => { const v = i === on.size - 1 ? cents(left) : cents(a * part); left -= v; add(l, r.k === 'meals' ? `half of $${r.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : r.label, v); });
    }
    const order = Object.keys(LINE_OF).map(k => LINE_OF[k]).concat('20b', '23'), n = l => parseInt(l, 10) + (/b$/.test(l) ? 0.5 : 0);
    const lines = [...new Set(order)].filter(l => by.has(l)).sort((a, b) => n(a) - n(b)).map(l => ({ line: l, label: SCH_C[l], amount: cents([...by.get(l).values()].reduce((s, v) => s + v, 0)), from: [...by.get(l)].map(([k, v]) => [k, cents(v)]) }));
    const staff = all.rows.find(r => r.k === 'staff');
    return { lines, total: cents(all.deductible - all.home), home: all.home, staff: staff ? staff.amount : 0, miles: { work: y ? y.miles : 0, other: y && y.odometer && y.miles <= y.odometer ? tenth(y.odometer - y.miles) : null, drives: drives.length, first: drives[0] || '', last: drives[drives.length - 1] || '' }, no_receipt: y ? y.no_receipt : 0 };
  }

  // ---- what each source of clients costs, and what it paid back ----
  /**
   * people: prospects.js's list (src, added, stage, made: what their policies paid so far). items: the log. opts: { year
   * (none: all of it), typed: { '2026': { leads: 4000, … } } }. The people who came in that year against the money spent that
   * year, and what they paid up to now: { rows: [{ src, label, spent, came, open, won, lost, waiting (won, not on a statement
   * yet), paid, each (what a sale cost), back (times the money came back), net }], loose: [{ ids, t, g, d, n, amount }] (spent on
   * leads or marketing and on no source, the biggest first), loose_total, typed (the year's own totals for the two), total }.
   */
  function perSource(people, items, opts) {
    opts = opts || {};
    const year = opts.year ? String(opts.year) : '', inIt = d => !!d && (!year || d.slice(0, 4) === year), by = new Map(), loose = new Map();
    const row = k => { if (!by.has(k)) by.set(k, { src: k, label: SOURCES.find(x => x[0] === k)[1], spent: 0, came: 0, open: 0, won: 0, lost: 0, waiting: 0, paid: 0 }); return by.get(k); };
    for (const x of items || []) {
      if (isDrive(x) || !inIt(x.d)) continue;
      const k = sourceOf(x);
      if (k) { row(k).spent += x.a; continue; }
      if (!FOR_SALES.has(x.g) || x.l) continue;   // picked as none: asked and answered
      const name = `${x.g}|${key(x.t)}`, l = loose.get(name) || { ids: [], t: x.t, g: x.g, c: x.c || null, d: x.d, n: 0, amount: 0 }, id = x.id.split('@')[0];
      if (!l.ids.includes(id)) l.ids.push(id); if (x.d > l.d) l.d = x.d; l.n++; l.amount += x.a; loose.set(name, l);
    }
    for (const p of people || []) {
      if (!SRC_KEYS.has(p.src) || !inIt(p.added)) continue;
      const w = row(p.src); w.came++;
      if (p.stage === 'won') { w.won++; if (p.client) w.paid += Number(p.made) || 0; else w.waiting++; } else if (p.stage === 'lost') w.lost++; else w.open++;
    }
    const end = w => Object.assign(w, { spent: cents(w.spent), paid: cents(w.paid), net: cents(w.paid - w.spent), each: w.spent > 0 && w.won ? Math.round(Math.round(w.spent * 100) / w.won) / 100 : null, back: w.spent > 0 ? w.paid / w.spent : null });
    const rows = [...by.values()].map(end).sort((a, b) => b.net - a.net || b.won - a.won || b.came - a.came || (a.label < b.label ? -1 : 1));
    const total = end(rows.reduce((t, w) => { for (const k of ['spent', 'came', 'open', 'won', 'lost', 'waiting', 'paid']) t[k] += w[k]; return t; }, { spent: 0, came: 0, open: 0, won: 0, lost: 0, waiting: 0, paid: 0 }));
    const list = [...loose.values()].map(l => Object.assign(l, { amount: cents(l.amount) })).sort((a, b) => b.amount - a.amount || (a.d < b.d ? 1 : -1));
    let typed = 0; for (const y of Object.keys(isObj(opts.typed) ? opts.typed : {})) if (!year || y === year) for (const k of FOR_SALES) typed += Math.max(0, Number((opts.typed[y] || {})[k]) || 0);
    return { rows, total, loose: list, loose_total: cents(list.reduce((s, l) => s + l.amount, 0)), typed: cents(typed) };
  }

  const byDay = (a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : numOf(b.id) - numOf(a.id));
  // names: every client's name on the statements. items: the latest first, each as saved with its id, worth and client.
  // repeats: the costs that go on by themselves, each as its next time, the soonest first.
  function buildCosts(state, names, opts) {
    const today = opts && validDate(opts.today) ? opts.today : todayISO(), st = sanitizeState(state), by = new Map();
    for (const n of names || []) if (n) by.set(Todos.clientId(n), n);
    const items = Object.keys(st.items).flatMap(id => (st.items[id].e ? daysOf(st.items[id], today).map(d => timeOf(id, st.items[id], d)) : [Object.assign({ id }, st.items[id])])).sort(byDay);
    const repeats = Object.keys(st.items).filter(id => st.items[id].e).map(id => ({ id, d: nextOf(st.items[id], today) })).filter(x => x.d)
      .map(x => timeOf(x.id, st.items[x.id], x.d)).sort((a, b) => -byDay(a, b));
    const years = [...new Set(items.map(x => Number(x.d.slice(0, 4))).concat(Object.keys(Object.assign({}, st.o, st.h)).map(Number)))].sort((a, b) => b - a);
    const clients = {}; for (const x of items.concat(repeats)) if (x.c && by.has(x.c)) clients[x.c] = by.get(x.c);
    const out = { today, items, clients, years: {}, mile: RATES.slice(-3).map(x => ({ from: x[0], cents: x[1] })), mile_to: RATES_TO }; if (repeats.length) out.repeats = repeats;
    for (const y of years) out.years[y] = yearOf(items, y, (st.o || {})[y], (st.h || {})[y]);
    return out;
  }

  // ---- how it reads ----
  const placeOf = (t, name) => String(t || '').split('{c}').join(name || 'a client');
  const fmtMiles = m => `${Number(m).toLocaleString('en-US', { maximumFractionDigits: 1 })} mile${Number(m) === 1 ? '' : 's'}`;
  function titleOf(it, name) { const t = placeOf(it.t, name); return !isDrive(it) && it.c && !it.t.includes('{c}') && name ? `${t}, ${name}` : t; }
  /** The one that already logs itself under this name, so it isn't logged twice by hand. */
  const repeating = (repeats, r) => (r && !r.drive && r.text ? (repeats || []).find(x => sameplace(x, { c: r.cid || '', t: r.text })) || null : null);
  // The drives made most in the last half year, each once, to log again with one tap: [{ m, t, p, c, times }].
  function often(items, today, max) {
    const from = addDays(today, -183), seen = [];
    for (const x of items) {
      if (!isDrive(x) || x.d < from) continue;
      const had = seen.find(y => sameplace(x, y)); if (had) had.times++; else seen.push({ m: x.m, t: x.t, p: x.p || '', c: x.c || null, times: 1, d: x.d });
    }
    return seen.sort((a, b) => b.times - a.times || (a.d < b.d ? 1 : -1)).slice(0, max || 3);
  }

  // What to offer instead of typing: the clients on today's to-dos (visited today, most likely) with the miles of the last
  // drive to them, then the drives made most. todos: { items, done } of todos.js. m is null for one never driven to.
  function offer(items, todos, today, max) {
    const out = [], add = x => { if (!out.some(y => sameplace(x, y))) out.push(x); };
    for (const t of [].concat(todos && todos.items || [], todos && todos.done || [])) {
      if (!t.cid || !(t.done ? t.done === today : t.date === today) || out.length >= 3) continue;
      const was = items.find(x => isDrive(x) && x.c === t.cid && x.t === '{c}'); add({ m: was ? was.m : null, t: '{c}', p: was && was.p || '', c: t.cid });
    }
    for (const x of often(items, today, max || 3)) add(x);
    return out.slice(0, max || 3);
  }

  // ---- a drive measured on the way ----
  // The miles, added up from where the phone says it is. Roost for Android does the same in DriveMeter.kt; both are held to
  // test/fixtures/drive-cases.json. s: { from, m: metres so far, moved: when it last moved, at: the last place counted from,
  // bad, gap: part of it was a straight line }. A place counts once the phone is clearly away from the last one, so standing
  // still adds nothing however much the reading wanders.
  const ROUGH = 60, STEP = 25, TOO_FAST = 70, GAP_MS = 3 * 60e3, GAP_M = 1000, PARKED = 20 * 60e3, OLD = 60e3;   // metres, metres, metres a second
  function metres(a, b) {
    const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lon - a.lon) * r / 2);
    return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y)));
  }
  const driveNew = t => ({ from: t, m: 0, moved: t, at: null, bad: 0, gap: false });
  function driveFix(s, f) {
    if (!(f.acc <= ROUGH) || !(Math.abs(f.lat) <= 90) || !(Math.abs(f.lon) <= 180) || (s.at && f.t <= s.at.t)) return s;
    if (!s.at || (s.at.t < s.from - OLD && f.t - s.at.t > OLD)) { s.at = f; return s; }   // a reading kept from before you set off is where the phone was, not the start
    const d = metres(s.at, f), ms = f.t - s.at.t;
    if (d < Math.max(STEP, 1.5 * Math.max(f.acc, s.at.acc))) { s.bad = 0; return s; }
    if (d / (ms / 1000) > TOO_FAST) { if (++s.bad >= 3) { s.at = f; s.bad = 0; } return s; }   // a wrong reading; three in a row and the one before them was wrong
    if (ms > GAP_MS && d > GAP_M) s.gap = true;   // no signal in between: the straight line is the least it can have been
    s.m += d; s.moved = f.t; s.at = f; s.bad = 0;
    return s;
  }
  const driveMiles = s => tenth(s.m / 1609.344), parked = (s, now) => now - s.moved >= PARKED;

  // ---- photos of receipts ----
  const photos = state => Object.values(sanitizeState(state).items).map(x => x.f).filter(Boolean);
  // One year's photos with the names they get in the ZIP, the oldest first: "2026-05-01 Facebook ads $120.00.jpg".
  function receiptFiles(items, year, nameOf) {
    const used = new Set();
    return items.filter(x => x.f && Number(x.d.slice(0, 4)) === year).sort((a, b) => -byDay(a, b)).map(x => {
      const base = `${x.d} ${titleOf(x, nameOf(x.c))} $${x.a.toFixed(2)}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim();
      let name = base, i = 2; while (used.has(name.toLowerCase())) name = `${base} (${i++})`;
      used.add(name.toLowerCase()); return { id: x.f, name: name + '.jpg' };
    });
  }

  // The same photos as entries for an export ZIP: Receipts/<year>/<name>.jpg. load(id) gives the photo, or nothing when it isn't on this device.
  function receiptEntries(C, nameOf, load) {
    const out = [];
    for (const y of Object.keys(C.years)) for (const f of receiptFiles(C.items, Number(y), c => (C.clients[c] ? nameOf(C.clients[c]) : ''))) {
      const data = load(f.id); if (data) out.push({ name: `Receipts/${y}/${f.name}`, data });
    }
    return out;
  }

  // The two lists a tax preparer asks for, one year, the oldest first, as rows of cells.
  function mileageRows(items, year, nameOf) {
    const mine = items.filter(x => isDrive(x) && Number(x.d.slice(0, 4)) === year).sort((a, b) => -byDay(a, b)), y = yearOf(items, year);
    return [['Date', 'Where to', 'Business purpose', 'Miles', 'IRS rate per mile', 'Deduction']]
      .concat(mine.map(x => [x.d, placeOf(x.t, nameOf(x.c)), placeOf(x.p, nameOf(x.c)), x.m, rateFor(x.d).cents / 100, worth(x)]))
      .concat([['Total', '', '', y.miles, '', y.miles_worth]]);
  }
  function costRows(items, year, nameOf) {
    const mine = items.filter(x => !isDrive(x) && Number(x.d.slice(0, 4)) === year).sort((a, b) => -byDay(a, b)), y = yearOf(items, year);
    return [['Date', 'What', 'Kind', 'Client', 'Amount', 'Deductible', 'Receipt', 'Note']]
      .concat(mine.map(x => [x.d, placeOf(x.t, nameOf(x.c)), KIND.get(x.g).label, x.c ? nameOf(x.c) : '', x.a, cents(x.a * share(x)), x.f ? 'Photo' : x.r ? 'Yes' : 'No', x.g === 'gas' ? 'Part of the IRS rate per mile' : x.g === 'meals' ? 'Meals: 50% deductible' : '']))
      .concat([['Total', '', '', '', cents(y.spent + y.gas), cents(y.deductible - y.miles_worth), '', '']]);
  }

  return { parse, buildCosts, applyAction, sanitizeState, isEmptyState, yearOf, together, rateFor, worth, isDrive, noReceipt, often, offer, driveNew, driveFix, driveMiles, parked, titleOf, placeOf, fmtMiles, mileageRows, costRows, scheduleC, lineOf, repeating, aMonth, daysOf, nextOf, photos, receiptFiles, receiptEntries,
    KINDS: KINDS.map(k => ({ k: k[0], label: k[1], share: k[2] })), SOURCES: SOURCES.map(x => ({ k: x[0], label: x[1] })), sourceOf, perSource, WHYS, RATES, RATES_TO, MAX_MILES, RECEIPT_FROM, TEXT_MAX };
});
