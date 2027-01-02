'use strict';
// ---- New clients: the first 90 days ------------------------------------------------------------------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Most clients who leave early leave in the first three months, over something one call would have sorted out: a card
// that never came, a doctor who said no, a refill at the wrong price. In Medicare Advantage and Part D it also takes the
// whole first-year commission back. This keeps every new client's check-ins, worked out from what the app already knows:
//   who      everyone with an application on Applications (not marked as not going ahead), and every new policy on the
//            statements that no application matches. One person is one line, however many policies they bought together.
//   when     by the line and the day the plan starts (LINES): a call is due over a stretch of days, not on one, because
//            a whole AEP starts on the same January 1.
//              Medicare Advantage     before it starts, the first weeks, a month in, the third month
//              Part D, Med Supp       before it starts, the first weeks, the third month
//              the rest               the first weeks, the third month
//   what     what to ask on that call for that line (ASK).
// Each call is logged: all good, needs help (with the day to look at it again), a voicemail, no answer, or skipped. A
// call or visit logged on Keep in touch counts too. A call nobody made is let go a week after its last day: one person is
// never due two calls, and calls from long ago don't pile up. The pace says how many a workday reach everyone in time.
// A person whose plan has already ended early (charged back, or its residual stopped) is off the list and counted.
//
// The day a plan starts: the application's, or one the agent sets here. With only a statement to go by it is a guess
// (about): Medicare plans start on the 1st, and one sold from Oct 15 starts on Jan 1; anything else, the first payment.
//
// Saved state: { c: { <id>: { t: [{ s: step, o: outcome, d: day, n?: note, on?: look again }], p?: phone (only for someone
//   not on the statements yet), st?: the start day the agent set, x?: set aside (the start of the plan it was for) } } }.
// A client on the statements is the same coded id as reviews.js and touch.js; someone not on them yet, a coded id of the
// words of their name, joined to the client once a statement has them. No names are saved.
// Pure functions, no I/O (Roost's phone builds run this file in the browser).

const { normPhone, fmtPhone, telHref, smsHref, clientId, plainName, firstName, fillTemplate, dayEs } = require('./touch.js');

const DAY = 864e5;
const AHEAD_DAYS = 120;           // plans starting this far ahead are on the list
const YEAR_DAYS = 365;            // ... and how far back the "stayed" count looks
const WAIT = { vm: 3, na: 1 };    // days until the next try
const HELP_DAYS = 3;              // "needs help" is looked at again after this long, unless a day is picked
const AFTER_SALE = 3;             // no call in the first days after the application was written
const CHECKED_DAYS = 30;          // a good call this recent answers the Follow-ups list's own 90-day call (followups.js)
const LATE_DAYS = 7;              // a call nobody made is let go this long after its last day
const GROUP_MAX = 5;              // more calls than this due by one day are one line on the Agenda
const MAX_PEOPLE = 5000, MAX_LOG = 40, NOTE_MAX = 140, HOME_MAX = 4;
const ID_RE = /^[a-f0-9]{12}$/, PHONE_RE = /^\d{10}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STEPS = { card: 'Before it starts', first: 'First weeks', month: 'A month in', ninety: 'Third month' };
const STEP_KEYS = Object.keys(STEPS);
const OUTS = { ok: 'All good', help: 'Needs help', vm: 'Left a voicemail', na: 'No answer', skip: 'Skipped' };
const REACHED = ['ok', 'help'];
const LINES = { ma: 'Medicare Advantage', pdp: 'Part D (PDP)', ms: 'Med Supp', dv: 'Dental / Vision', hosp: 'Hospital / Supplemental', life: 'Life / Final Expense', ann: 'Annuity' };
const LINE_ORDER = [...Object.keys(LINES), 'oth'];        // whose schedule a person with several policies follows
const LINE_KEY = Object.fromEntries(Object.entries(LINES).map(([k, v]) => [v, k]));
const LINE_STEPS = { ma: STEP_KEYS, pdp: ['card', 'first', 'ninety'], ms: ['card', 'first', 'ninety'] };
const stepsOf = f => LINE_STEPS[f] || ['first', 'ninety'];
// What to ask, call by call. {start}: the day the plan starts.
const PREMIUM = 'The premium is still going through each month';
const ASK = {
  ma: {
    card: ['The plan’s letter says they’re enrolled from {start}', 'The new ID card came; it’s the one to show from {start}', 'The old Medicare plan ends by itself. A Medicare Supplement doesn’t: they cancel that one once this starts', 'A visit or a refill in the first week: is it with a doctor and a pharmacy in the plan?'],
    first: ['Their doctors have the new card', 'Prescriptions filled, at the price they expected', 'Any letter, bill or call they didn’t understand', 'They know the member services number on the card'],
    month: ['A visit, a referral or a bill that surprised them', 'Prescriptions still filled without trouble', 'Benefits they haven’t used yet: dental, vision, over the counter'],
    ninety: ['How it’s working: doctors, prescriptions, costs', 'Anything still open with the plan: call member services together', 'You’ll be in touch before fall, when next year’s plans come out'],
  },
  pdp: {
    card: ['The plan’s letter says they’re enrolled from {start}', 'The new ID card came; the pharmacy needs it from {start}', 'Their pharmacy is in the plan'],
    first: ['The pharmacy has the new card', 'Prescriptions filled, at the price they expected', 'Any drug that needed an approval first'],
    ninety: ['Prescriptions still filled without trouble', 'A new prescription since they signed up: check it’s covered'],
  },
  ms: {
    card: ['The policy is approved and in their hands', 'Nothing else was cancelled before this one starts on {start}'],
    first: ['They show both cards: Medicare and the Supplement', 'The first premium went through', 'They have 30 days from the day the policy came to look it over'],
    ninety: [PREMIUM, 'Any bill that wasn’t paid in full'],
  },
  dv: { first: ['The policy and the card came', 'The first premium went through', 'Their dentist or eye doctor takes the plan', 'What’s covered now, and what has a waiting period'], ninety: [PREMIUM, 'Used it yet? Any claim to sort out'] },
  hosp: { first: ['The policy came', 'The first premium went through', 'They know how to file a claim after a hospital stay'], ninety: [PREMIUM, 'A hospital stay since it started: help them claim'] },
  life: { first: ['The policy came, with the right beneficiary', 'The first premium went through', 'Someone in the family knows where it is'], ninety: [PREMIUM, 'A new address, bank or beneficiary'] },
  ann: { first: ['The contract came, and the delivery receipt is signed', 'The money arrived in full', 'The beneficiaries are right'], ninety: ['The first statement came, and it makes sense to them'] },
  oth: { first: ['The policy came', 'The first premium went through'], ninety: [PREMIUM] },
};
// The text for each call, ready to send ({first}, {start}).
const TEXT = {
  card: 'Hi {first}, your new coverage starts {start}. Has your ID card come in the mail? If anything is missing or unclear, call or text me.',
  first: 'Hi {first}, how are the first weeks with your new coverage going? If a doctor, a pharmacy or a bill gave you any trouble, call or text me and we’ll sort it out.',
  month: 'Hi {first}, you’ve had your new coverage about a month. Is everything working the way you expected? I’m here if anything came up.',
  ninety: 'Hi {first}, checking in on your coverage: are your doctors and prescriptions all working out? If anything is still open, call or text me.',
};
// For a client labelled Spanish (lists.js).
const TEXT_ES = {
  card: 'Hola, {first}. Su nueva cobertura comienza el {start}. ¿Ya le llegó por correo su tarjeta de identificación? Si falta algo o algo no está claro, llámeme o envíeme un mensaje de texto.',
  first: 'Hola, {first}. ¿Cómo le ha ido en las primeras semanas con su nueva cobertura? Si tuvo algún problema con un médico, una farmacia o una factura, llámeme o envíeme un mensaje y lo resolvemos.',
  month: 'Hola, {first}. Ya lleva alrededor de un mes con su nueva cobertura. ¿Todo funciona como esperaba? Estoy aquí si surgió algo.',
  ninety: 'Hola, {first}. Quería saber cómo va su cobertura: ¿todo bien con sus médicos y sus medicamentos? Si queda algo pendiente, llámeme o envíeme un mensaje.',
};

const ms = d => Date.parse(d + 'T00:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);
const addDays = (d, n) => iso(ms(d) + n * DAY);
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const todayISO = () => { const d = new Date(); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };   // the day here, not in UTC
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const arr = a => (Array.isArray(a) ? a : []);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && iso(ms(s)) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const short = d => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
function need(cond, msg) { if (!cond) throw new Error(msg); }
// The words of a name in any order, initials left out: "Alice M Sample" is the statements' "SAMPLE, ALICE".
const nameKey = s => [...new Set(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter(w => w.length > 1))].sort().join(' ');
const nameId = name => { const k = nameKey(name); return k ? clientId('newclient ' + k) : ''; };

/** The last day of a plan's first three months: three calendar months, less a day (Jan 1: Mar 31. Nov 30: Feb 27). */
function threeMonths(d) {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 + 3, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m, Math.min(Number(d.slice(8)), last)) - DAY);
}
/** When a plan on a statement most likely started, from its first payment. */
function startGuess(f, paid) {
  if (f !== 'ma' && f !== 'pdp') return paid;
  return paid.slice(5) >= '10-15' ? `${Number(paid.slice(0, 4)) + 1}-01-01` : paid.slice(0, 8) + '01';
}
/** The calls for one plan: [{ key, from, by }], by line and start day; none due in the first days after it was written. */
function schedule(f, start, written) {
  const end = threeMonths(start), W = { card: [addDays(start, -10), addDays(start, -1)], first: [addDays(start, 5), addDays(start, 20)],
    month: [addDays(start, 28), addDays(start, 45)], ninety: [addDays(end, -25), addDays(end, -7)] };
  const early = validDate(written) ? addDays(written, AFTER_SALE) : '';
  return stepsOf(f).map(key => ({ key, from: W[key][0] > early ? W[key][0] : early, by: W[key][1] })).filter(s => s.from <= s.by);
}
// Mondays to Fridays from a to b, both counted, without the holidays that never move. At least 1.
function workdays(a, b) {
  let n = 0;
  for (let t = ms(a); t <= ms(b); t += DAY) { const w = new Date(t).getUTCDay(), md = iso(t).slice(5); if (w && w < 6 && !['01-01', '07-04', '12-25'].includes(md)) n++; }
  return Math.max(1, n);
}
/** Calls a workday that reach everyone by their own last day. rows: [{ by }]. */
function pace(rows, today) {
  const by = {}; let n = 0, per = 0, until = null;
  for (const r of rows) { const d = r.by > today ? r.by : today; by[d] = (by[d] || 0) + 1; }
  for (const d of Object.keys(by).sort()) { n += by[d]; const p = n / workdays(today, d); if (p > per) { per = p; until = d; } }
  return { calls: n, per_day: per > 0 ? Math.ceil(per - 1e-9) : 0, until };
}

// ---- saved state ----
function sanitizeEntry(v) {
  if (!isObj(v) || !own(STEPS, String(v.s)) || !own(OUTS, String(v.o)) || !validDate(v.d)) return null;
  const e = { s: String(v.s), o: String(v.o), d: v.d }, n = typeof v.n === 'string' ? cleanText(v.n, NOTE_MAX) : '';
  if (n) e.n = n;
  if (e.o === 'help' && validDate(v.on)) e.on = v.on;
  return e;
}
function sanitizeRecord(r) {
  if (!isObj(r)) return null;
  const o = {}, t = arr(r.t).map(sanitizeEntry).filter(Boolean).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(-MAX_LOG);
  if (t.length) o.t = t;
  if (typeof r.p === 'string' && PHONE_RE.test(r.p)) o.p = r.p;
  if (validDate(r.st)) o.st = r.st;
  if (validDate(r.x)) o.x = r.x;
  return Object.keys(o).length ? o : null;
}
function sanitizeState(state) {
  const out = { c: {} };
  if (!isObj(state) || !isObj(state.c)) return out;
  const keep = [];
  for (const k of Object.keys(state.c)) { if (!ID_RE.test(k)) continue; const r = sanitizeRecord(state.c[k]); if (r) keep.push([k, r]); }
  const last = r => (r.t ? r.t[r.t.length - 1].d : r.st || r.x || '');
  if (keep.length > MAX_PEOPLE) keep.sort((a, b) => (last(a[1]) < last(b[1]) ? 1 : -1)).splice(MAX_PEOPLE);
  for (const [k, r] of keep) out.c[k] = r;
  return out;
}
const isEmptyState = st => !isObj(st) || !isObj(st.c) || !Object.keys(st.c).length;

/**
 * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
 *   log      {id, s, o, n?, on?}   how a call went: s the check-in (card | first | month | ninety), o ok | help | vm | na | skip;
 *            n: one short line; on: for "needs help", the day to look at it again (3 days on when left out)
 *   phone    {id, p}               a number for someone not on the statements yet ('' clears)
 *   start    {id, d}               the day their plan starts ('' goes back to the app's own)
 *   aside    {id, start}           no calls for the plan that starts that day
 *   back     {id}                  on the list again
 *   remove   {id, i}               take one entry off the log (by its place in it)
 *   restore  {id, rec}             Undo: the record as it was (none removes it)
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || ''), id = String(o.id || '');
  need(ID_RE.test(id), 'pick a client on the list');
  let r = st.c[id] || {};
  need(st.c[id] || Object.keys(st.c).length < MAX_PEOPLE, `at most ${MAX_PEOPLE} clients`);
  if (action === 'log') {
    const s = String(o.s || ''), out = String(o.o || '');
    need(own(STEPS, s), 'pick the check-in'); need(own(OUTS, out), 'pick how it went');
    const e = { s, o: out, d: today }, n = cleanText(o.n, NOTE_MAX); if (n) e.n = n;
    if (out === 'help') {
      if (o.on != null && o.on !== '') { need(validDate(o.on) && o.on >= today && o.on <= addDays(today, 366), 'pick a day from today on'); e.on = o.on; }
      else e.on = addDays(today, HELP_DAYS);
    }
    r.t = (r.t || []).concat(e);
  } else if (action === 'phone') {
    const v = String(o.p == null ? '' : o.p).trim(), p = v ? normPhone(v) : '';
    need(p !== null, 'a phone number is 10 digits, with the area code');
    if (p) r.p = p; else delete r.p;
  } else if (action === 'start') {
    if (o.d == null || o.d === '') delete r.st;
    else { need(validDate(o.d) && Math.abs(days(today, o.d)) <= 400, 'pick the day the plan starts'); r.st = o.d; }
  } else if (action === 'aside') { need(validDate(o.start), 'pick a client on the list'); r.x = o.start; }
  else if (action === 'back') delete r.x;
  else if (action === 'remove') { const i = Number(o.i); need(r.t && Number.isInteger(i) && i >= 0 && i < r.t.length, 'nothing to remove'); r.t.splice(i, 1); }
  else if (action === 'restore') r = sanitizeRecord(o.rec) || {};
  else need(false, 'unknown action');
  r = sanitizeRecord(r);
  if (r) st.c[id] = r; else delete st.c[id];
  return { state: st, id };
}

/** Was this client reached, all good, lately enough that no other list needs to ask for the same call? (followups.js) */
function checkedIn(state, client, today) {
  const c = isObj(state) && isObj(state.c) ? state.c : {};
  const t = [clientId(client), nameId(client)].flatMap(k => (own(c, k) && isObj(c[k]) ? arr(c[k].t) : [])).map(sanitizeEntry).filter(Boolean)
    .filter(e => REACHED.includes(e.o)).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).pop();
  return !!t && t.o === 'ok' && t.d <= today && days(t.d, today) <= CHECKED_DAYS;
}

// ---- who is on the list ----
// One plan each: { f, line, carrier, product, start, about, written, amount, risk, policy, paid, left, left_on }.
function plansOf(pols, apps, risk) {
  const people = new Map(), byKey = new Map();
  for (const p of pols) if (p && p.client) { const k = nameKey(p.client); if (k) byKey.set(k, byKey.has(k) && byKey.get(k) !== p.client ? null : p.client); }   // two clients with the same words: neither
  const person = (client, name) => {
    const id = client ? clientId(client) : nameId(name); if (!id) return null;
    if (!people.has(id)) people.set(id, { id, client: client || null, name: client ? plainName(client) : name, ids: new Set([id]), plans: [], older: false });
    return people.get(id);
  };
  const seen = new Set();
  for (const a of apps) {
    if (!a || a.status === 'out' || !validDate(a.effective)) continue;
    const typed = a.name || '', client = a.client || (a.new_client ? byKey.get(nameKey(typed)) || null : null);
    const P = client || typed ? person(client, typed) : null; if (!P) continue;
    if (a.raw && a.raw.nm) P.ids.add(nameId(a.raw.nm));
    if (a.policy) seen.add(a.policy);
    P.plans.push({ f: own(LINES, a.f) ? a.f : 'oth', line: a.line || 'Policy', carrier: a.carrier || '', product: a.product || '', start: a.effective, about: false, written: a.written || null,
      amount: round2(a.paid > 0 ? a.paid : a.expected || 0), risk: a.policy && risk.has(a.policy) ? risk.get(a.policy) : a.paid > 0 ? 0 : round2(a.expected || 0),
      policy: a.policy || null, paid: a.paid > 0, left: a.status === 'cb', left_on: null });
  }
  const info = new Map();
  for (const p of pols) {
    if (!p || !p.client) continue;
    const gone = p.hasChargeback && p.loss_type !== 'rewrite' || p.loss_type === 'chargeback' || p.loss_type === 'lapse';
    if (p.policy) info.set(p.policy, { gone, replaced: p.loss_type === 'rewrite' || !!p.moved, on: gone ? p.lastChargeback || p.lastResidual || null : null, first: p.firstAdvance || p.firstResidual || null });
    if (seen.has(p.policy) || !validDate(p.firstAdvance) || !(p.advances > 0) || p.loss_type === 'rewrite' || p.moved) continue;
    const f = LINE_KEY[p.family] || 'oth', P = person(p.client);
    P.plans.push({ f, line: p.family || 'Policy', carrier: p.carrier || '', product: p.product || '', start: startGuess(f, p.firstAdvance), about: true, written: null,
      amount: round2(p.advances), risk: risk.has(p.policy) ? risk.get(p.policy) : 0, policy: p.policy || null, paid: true, left: false, left_on: null });
  }
  for (const P of people.values()) {
    P.plans = P.plans.filter(x => !(x.policy && (info.get(x.policy) || {}).replaced));   // the plan that replaced it is the one to call about
    for (const x of P.plans) { const i = x.policy ? info.get(x.policy) : null; if (i && i.gone) { x.left = true; x.left_on = i.on; } }
  }
  // a client from before: any policy of theirs that had paid well before the first of these plans was written
  const first = new Map();
  for (const p of pols) { const d = p && p.client && (p.zero ? p.begins : p.before ? '0000-01-01' : p.firstAdvance || p.firstResidual); if (d && (!first.has(p.client) || d < first.get(p.client))) first.set(p.client, d); }
  return { people, first };
}

/**
 * The list. state: the saved log. pols: the book's policies (aggregate's lifecycle rows). opts: { today, asOf, apps (the
 * built Applications section), cbwatch (what's still at risk, by policy), touch (the built Keep in touch section: numbers),
 * touchState (its saved log: a call or a visit counts as a check-in) }.
 *   people  everyone in their first three months or about to start, the calls to make first
 *   ended   whose plan ended early, or whose three months ended, in the last year
 *   agenda  rows for agenda.js; home: the Home card (null with no call to make)
 */
function buildNewClients(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO(), st = sanitizeState(state);
  const risk = new Map(arr((opts.cbwatch || {}).items).filter(i => i && i.policy).map(i => [i.policy, round2(i.at_risk || 0)]));
  // what usually goes back of it: Chargeback watch's figure, and for a plan not paid yet the share of the plans that are
  const back = new Map(arr((opts.cbwatch || {}).items).filter(i => i && i.policy).map(i => [i.policy, i.expected || 0])), W = (opts.cbwatch || {}).totals || {}, usual = W.at_risk > 0 ? (W.expected || 0) / W.at_risk : 0;
  const reach = (opts.touch || {}).reach || {}, goes = (opts.touch || {}).goes || {}, tc = isObj(opts.touchState) && isObj(opts.touchState.c) ? opts.touchState.c : {};
  const { people: P, first } = plansOf(arr(pols), arr((opts.apps || {}).items), risk);
  const people = [], ended = [];
  const passed = new Set(arr(pols).filter(p => p && p.passed).map(p => p.client));
  for (const p of P.values()) {
    if (passed.has(p.client)) continue;   // passed away: nobody to check in with
    if (p.client) p.ids.add(nameId(p.client));
    const recs = [...p.ids].filter(k => k && own(st.c, k)).map(k => [k, st.c[k]]);
    const pick = k => { const r = recs.find(x => x[1][k]); return r ? r[1][k] : null; };
    const set = pick('st'), aside = pick('x');
    const plans = p.plans.map(x => Object.assign({}, x));
    // the day the agent set is for the plan it's nearest to
    if (set) { const near = plans.slice().sort((a, b) => Math.abs(days(a.start, set)) - Math.abs(days(b.start, set)))[0]; if (Math.abs(days(near.start, set)) <= 120) { near.start = set; near.about = false; near.set = true; } }
    for (const x of plans) x.end = threeMonths(x.start);
    const rank = x => LINE_ORDER.indexOf(x.f), order = (a, b) => rank(a) - rank(b) || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    const now = plans.filter(x => !x.left && x.end >= today && x.start <= addDays(today, AHEAD_DAYS)).sort(order);
    const log = recs.flatMap(([rid, r]) => arr(r.t).map((e, i) => Object.assign({ rid, i }, e))).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    if (!now.length) {
      const old = plans.filter(x => (x.left || x.end < today) && x.paid && days(x.start, today) <= YEAR_DAYS && days(x.start, today) >= 0).sort((a, b) => (a.start < b.start ? 1 : -1));
      if (!old.length) continue;
      const main = old[0], stayed = old.some(x => !x.left), from = addDays(main.start, -45);
      ended.push({ id: p.id, name: p.name, client: p.client, line: main.line, carrier: main.carrier, start: main.start, about: main.about, end: main.end, stayed,
        left_on: stayed ? null : main.left_on, calls: log.filter(e => e.d >= from && REACHED.includes(e.o)).length });
      continue;
    }
    const main = now[0], start = main.start, before = p.client && first.has(p.client) ? first.get(p.client) : null;
    const sched = schedule(main.f, start, main.written), from = addDays(start, -45);
    // what's been logged for these plans; a call or a visit on Keep in touch counts for the check-in open that day
    const mine = log.filter(e => e.d >= from && e.d <= today), touches = p.client && own(tc, p.id) ? arr((tc[p.id] || {}).t).filter(e => isObj(e) && validDate(e.d) && e.d >= from && e.d <= today && (e.v === 'call' || e.v === 'visit')) : [];
    const openOn = d => sched.filter(s => s.from <= d).pop() || null;
    const done = {};
    for (const e of touches) { const s = openOn(e.d); if (s && (!done[s.key] || done[s.key].d < e.d)) done[s.key] = { o: 'ok', d: e.d, touch: true }; }
    for (const e of mine) {
      if (e.o === 'vm' || e.o === 'na') continue;
      done[e.s] = { o: e.o, d: e.d };
      const s = REACHED.includes(e.o) ? openOn(e.d) : null; if (s && !done[s.key]) done[s.key] = { o: e.o, d: e.d };   // one call is enough, whichever check-in it was logged for
    }
    const answered = mine.filter(e => REACHED.includes(e.o)).pop() || null;
    const helped = answered && answered.o === 'help' && touches.some(e => e.d > answered.d);
    const open = openOn(today), cur = open && open.by >= addDays(today, -LATE_DAYS) ? open : null, next = sched.find(s => s.from > today) || null;
    const steps = sched.map(s => ({ key: s.key, label: STEPS[s.key], from: s.from, by: s.by,
      st: done[s.key] ? (done[s.key].o === 'skip' ? 'skip' : 'done') : s === cur ? 'now' : s.from > today ? 'next' : 'passed', on: done[s.key] ? done[s.key].d : null }));
    let status, step = null, due = null, by = null, tries = 0, note = '';
    if (aside && aside === start) status = 'aside';
    else if (answered && answered.o === 'help' && !helped) { status = 'help'; step = answered.s; due = answered.on || addDays(answered.d, HELP_DAYS); by = due; note = answered.n || ''; }
    else if (cur && !done[cur.key]) {
      const t = mine.filter(e => e.s === cur.key && (e.o === 'vm' || e.o === 'na')), last = t[t.length - 1];
      tries = t.length; step = cur.key; by = cur.by; due = last ? addDays(last.d, WAIT[last.o]) : cur.from;
      status = due > today ? 'tried' : 'due';
    } else if (next) { status = 'next'; step = next.key; due = next.from; by = next.by; }
    else status = 'done';
    const call = status === 'due' || (status === 'help' && due <= today), late = call && by < today ? days(by, today) : 0;
    const fill = s => s.replace(/\{start\}/g, short(start)), lines = [main, ...now.slice(1).filter((x, i, l) => x.f !== main.f && l.findIndex(y => y.f === x.f) === i)];
    const askFor = step || (cur ? cur.key : sched.length ? sched[0].key : 'first');
    const ask = []; for (const x of lines) for (const q of (ASK[x.f] || ASK.oth)[askFor] || (x === main ? [] : ASK[x.f].first || [])) if (!ask.includes(fill(q)) && ask.length < 7) ask.push(fill(q));
    const phone = p.client && own(reach, p.client) ? null : pick('p'), known = p.client && own(reach, p.client) ? reach[p.client] : null;
    const digits = known ? known.phone : phone, es = !!p.client && own((opts.touch || {}).es || {}, p.client), msg = fillTemplate(es ? TEXT_ES[askFor].replace('{start}', dayEs(start)) : fill(TEXT[askFor]), { es, first: (p.client && own(goes, p.client) && goes[p.client]) || firstName(p.client || p.name), name: p.name });
    const row = { id: p.id, name: p.name, client: p.client, is_new: !(before && before < addDays(main.written || start, -120)),
      plans: now.map(x => ({ line: x.line, carrier: x.carrier, start: x.start, about: x.about, paid: x.paid, amount: x.amount })),
      line: main.line, carrier: main.carrier, start, about: main.about, set: !!main.set, written: main.written, end: main.end, in_days: days(today, start),
      day: today < start ? 0 : days(start, today) + 1, status, step, step_label: step ? STEPS[step] : '', due, by, call, late, tries, note, steps, ask,
      amount: round2(now.reduce((s, x) => s + x.amount, 0)), risk: round2(now.reduce((s, x) => s + x.risk, 0)), expected: round2(now.reduce((s, x) => s + (x.policy && back.has(x.policy) ? back.get(x.policy) : x.risk * usual), 0)),
      phone: digits || null, phone_fmt: digits ? fmtPhone(digits) : '', tel: digits ? telHref(digits) : '', sms: digits ? smsHref(digits, msg) : '', msg,
      last: answered ? { d: answered.d, o: answered.o, n: answered.n || '' } : null,
      history: mine.slice().reverse().map(e => ({ rid: e.rid, i: e.i, d: e.d, s: e.s, o: e.o, n: e.n || '', label: `${STEPS[e.s]}: ${OUTS[e.o].toLowerCase()}` })), raw: st.c[p.id] || null };
    row.text = say(row, today);
    people.push(row);
  }
  const R = { due: 0, tried: 1, next: 2, done: 3, aside: 4 }, rank = r => (r.call ? (r.status === 'help' ? -1 : 0) : r.status === 'help' ? 1 : R[r.status]);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  people.sort((a, b) => rank(a) - rank(b) || cmp(a.by || a.end, b.by || b.end) || b.risk - a.risk || cmp(a.name, b.name));
  ended.sort((a, b) => cmp(b.start, a.start) || cmp(a.name, b.name));
  const live = people.filter(r => r.status !== 'aside'), calls = live.filter(r => r.call), pc = pace(live.filter(r => r.call || r.status === 'tried'), today);
  const totals = { people: live.length, started: live.filter(r => r.start <= today).length, starting: live.filter(r => r.start > today).length, call: calls.length,
    help: live.filter(r => r.status === 'help').length, late: calls.filter(r => r.late).length, tried: live.filter(r => r.status === 'tried').length, no_phone: calls.filter(r => !r.phone).length,
    risk: round2(live.reduce((s, r) => s + r.risk, 0)), expected: round2(live.reduce((s, r) => s + r.expected, 0)), reached: live.filter(r => r.last).length, aside: people.length - live.length,
    past: ended.length, stayed: ended.filter(e => e.stayed).length, left: ended.filter(e => !e.stayed).length, per_day: pc.per_day, pace_calls: pc.calls, until: pc.until };
  const out = { today, steps: STEPS, outs: OUTS, people, ended, totals, agenda: agendaRows(live, today), home: null };
  out.home = homeCard(out);
  return out;
}

// One line on where a person stands.
function say(r, today) {
  const what = r.step_label.toLowerCase();
  if (r.status === 'aside') return 'No check-in calls for this one';
  if (r.status === 'help') return r.call ? `Needs help${r.note ? ': ' + r.note : ''}` : `Needs help, look again ${short(r.due)}${r.note ? ': ' + r.note : ''}`;
  if (r.status === 'due') return r.late ? `Was due by ${short(r.by)}: ${what}` : `Call by ${short(r.by)}: ${what}${r.tries ? `, ${plural(r.tries, 'try', 'tries')} so far` : ''}`;
  if (r.status === 'tried') return `Call again ${days(today, r.due) === 1 ? 'tomorrow' : short(r.due)}: ${what}`;
  if (r.status === 'next') return `From ${short(r.due)}: ${what}`;
  return `No more calls planned. Three months are up ${short(r.end)}`;
}

// For the Agenda: each call on its last day, a try again and someone who needs help on theirs; many calls due by one day
// are one line. The days new plans start are dated days.
function agendaRows(live, today) {
  const rows = [], groups = new Map(), starts = new Map();
  for (const r of live) {
    if (r.start >= today) { if (!starts.has(r.start)) starts.set(r.start, []); starts.get(r.start).push(r); }
    if (r.status === 'help') rows.push({ ref: 'h' + r.id, date: r.due, task: true, title: `Help ${r.name}`, detail: r.note || 'They needed help on the last call.', src: r.id });
    else if (r.status === 'tried') rows.push({ ref: 't' + r.id, date: r.due, task: true, title: `Try ${r.name} again`, detail: `New client: ${r.step_label.toLowerCase()}.`, src: r.id });
    else if (r.status === 'due' || r.status === 'next') { const k = `${r.by}|${r.step}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  }
  for (const [k, g] of groups) {
    const [by, step] = k.split('|');
    if (g.length > GROUP_MAX) rows.push({ ref: `g${step}`, date: by, task: true, title: `Last day for ${g.length} new-client calls: ${STEPS[step].toLowerCase()}`, detail: `Start ${short(g.reduce((m, r) => (r.due < m ? r.due : m), g[0].due))}.` });
    else for (const r of g) rows.push({ ref: `${step}${r.id}`, date: by, task: true, title: `Check in with ${r.name}`, detail: `New client: ${STEPS[step].toLowerCase()}. ${r.carrier} ${r.line}.`.replace('  ', ' '), src: r.id, who: r.name });
  }
  for (const [d, g] of starts) rows.push({ ref: 's', date: d, task: false, title: g.length === 1 ? `${g[0].name}’s new plan starts` : `${g.length} new clients’ plans start`,
    detail: g.length === 1 ? `${g[0].carrier} ${g[0].line}.`.trim() : g.slice(0, 3).map(r => r.name).join(', ') + (g.length > 3 ? ` and ${g.length - 3} more.` : '.') });
  return rows;
}

function homeCard(D) {
  const T = D.totals, rows = D.people.filter(r => r.call);
  if (!rows.length) return null;
  return { title: `${plural(T.call, 'new client', 'new clients')} to call`, top: (T.per_day > 0 ? `Make ${T.per_day} a workday to reach everyone in time` : '') + (T.risk > 0 ? ` · $${Math.round(T.risk).toLocaleString('en-US')} of commission still at risk` : ''),
    rows: rows.slice(0, HOME_MAX).map(r => ({ id: r.id, name: r.name, text: r.text, help: r.status === 'help', late: !!r.late, step_label: r.step_label, tel: r.tel })), more: Math.max(0, rows.length - HOME_MAX) };
}

module.exports = { buildNewClients, applyAction, sanitizeState, isEmptyState, checkedIn, schedule, threeMonths, startGuess, workdays, pace, nameKey, nameId, clientId,
  STEPS, OUTS, LINES, ASK, TEXT, HELP_DAYS, CHECKED_DAYS, NOTE_MAX };
