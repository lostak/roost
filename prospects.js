'use strict';
// ---- Prospects: the people who aren't clients yet, from first call to a policy on the statements ----------------
// The same file in Roost and HiStak; only where the list is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Every client starts as a prospect: a referral from a client, someone turning 65, a name from a seminar, an inbound
// call. The agent keeps each one here with where it came from, where it stands (new, contacted, appointment,
// application sent, won, or lost with the reason) and the next step with its date. From that:
//   - the next steps that are due join Follow-ups and Home on their day, and an open prospect with no next step and
//     nothing logged for two weeks is flagged, so no one goes quiet by accident;
//   - a prospect marked won is matched to the client once their policy shows up on a statement (by name, the words of
//     it in any order, among the clients new since the prospect was added), or linked by hand; a win with no policy
//     after a month comes up on Follow-ups to check the application went through;
//   - conversion by source and by month: how many came in, won, lost, the win rate (won of those decided) and the
//     average days from added to won;
//   - a prospect who came from Turning 65 keeps that link (Turning 65 shows they're on Prospects), and a referral
//     won from a client can be credited to that client on Referrals;
//   - each has their own phone number, so Call mode calls them one after the other and one tap says how it went; one
//     who asks not to be called again is closed and stays on the list, so the same lead bought twice isn't called.
// Leads come in one at a time or many at once, read from a mail, a message or a list (leadread.js).
//
// Saved state: { n: next number, items: { q1: { name, src, via?, t65?, line?, stage, why?, next?, step?, called?,
//   added, moved?, closed?, note?, cid?, nl?, phone?, tries? } } }
//   src      referral | t65 | event | inbound | online | mail | other;  via: who referred them / which event (text)
//   t65      the Turning 65 entry they came from (its id);  line: what they're looking at (ma, ms, pdp, ...)
//   stage    new | contacted | appt | app | won | lost;  why: the reason a prospect was lost
//   next     the next step's day;  step: what it is ("Call back", "Send the quotes")
//   called   the last contact logged;  added: the day they came in;  moved: the last stage change;  closed: won / lost
//   cid      the client they became, linked by hand, as a coded id (a hash of the name, as reviews.js), never a name;
//   phone    10 US digits;  tries: calls in a row with no answer or a voicemail, since the last time they spoke
//   nl       "not linked": a won prospect the agent said isn't the client the name matched
// No date of birth, no Medicare number, no health details; text is trimmed and capped.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const { normPhone, fmtPhone, telHref, smsHref } = require('./touch.js');   // one rule for phone numbers in the whole app
const { personName } = require('./agenda.js');   // "SAMPLE, ALICE" said the way people say it

const DAY = 864e5;
const STALE_DAYS = 14;          // open, no next step, nothing logged for this long: flagged
const MATCH_BEFORE = 45;        // a won prospect matches a client first seen up to this many days before they were added
const CHECK_FROM = 30;          // won with no policy on a statement: check the application from 30 days after
const CHECK_UNTIL = 120;        // ... until four months
const NEXT_MAX = 366;           // a next step at most a year out
const MANY_MAX = 200;           // the most added at once
const MAX_ITEMS = 2000, NAME_MAX = 60, VIA_MAX = 60, STEP_MAX = 60, NOTE_MAX = 200, HOME_MAX = 4, MONTHS_BACK = 12;
const ID_RE = /^q[0-9]{1,6}$/;
const CID_RE = /^[a-f0-9]{12}$/;
const T65_RE = /^p[0-9]{1,6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STAGES = { new: 'New', contacted: 'Contacted', appt: 'Appointment', app: 'Application sent', won: 'Won', lost: 'Lost' };
const OPEN = ['new', 'contacted', 'appt', 'app'];
const SOURCES = { referral: 'Referral', t65: 'Turning 65', event: 'Event or seminar', inbound: 'Inbound call', online: 'Website or online',
  mail: 'Mailer', other: 'Other' };
const LOST = { price: 'Price or benefits', stayed: 'Kept their current plan', agent: 'Went with another agent', noreach: 'Couldn’t reach them',
  timing: 'Not ready yet', ineligible: 'Not eligible', no: 'Not interested', dnc: 'Asked not to be called', other: 'Other' };
const LINES = { ma: 'Medicare Advantage', ms: 'Medicare Supplement', pdp: 'Part D', dvh: 'Dental / Vision', hosp: 'Hospital / Supplemental',
  life: 'Life / Final Expense', other: 'Other' };
// A line as the statements name it (aggregate's families), to pick the policy a won prospect bought.
const FAMILY = { ma: 'Medicare Advantage', ms: 'Med Supp', pdp: 'Part D (PDP)', dvh: 'Dental / Vision', hosp: 'Hospital / Supplemental', life: 'Life / Final Expense' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const ms = d => Date.parse(d + 'T00:00:00Z');
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const normName = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const short = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };
const round1 = n => { const x = n * 10, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 10 + 0; };   // to a tenth: half rounds up (24.35 too, which a double can hold as 24.34999...), never -0
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent, half up
const round0 = n => { const f = n - Math.floor(n); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+n.toPrecision(15)) : Math.round(n)) + 0; };   // to a whole number: half rounds up (23 of 40 is 57.5%, which a double can hold as 57.4999...: 58), never -0
// 48-bit id from two 32-bit FNV-1a hashes, as 12 hex digits (the same scheme as referrals.js and reviews.js), so a
// linked client's id here is the id Referrals and Annual reviews know them by.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const hash12 = s => hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
const clientId = name => hash12('client|' + normName(name));
// A name as the words in it, for matching "Iris Placeholder" to the statements' "PLACEHOLDER, IRIS M": letters only,
// any order, initials left out. Two names match when their words are the same.
const nameKey = s => [...new Set(String(s || '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim().split(' ').filter(w => w.length > 1))].sort().join(' ');

// ---- saved state ----
function sanitizeItem(v) {
  if (!isObj(v)) return null;
  const name = cleanText(v.name, NAME_MAX);
  if (!name || !validDate(v.added)) return null;
  const out = { name, src: own(SOURCES, String(v.src)) ? String(v.src) : 'other' };
  const via = cleanText(v.via, VIA_MAX); if (via) out.via = via;
  if (T65_RE.test(String(v.t65 || ''))) out.t65 = String(v.t65);
  if (own(LINES, String(v.line))) out.line = String(v.line);
  out.stage = own(STAGES, String(v.stage)) ? String(v.stage) : 'new';
  if (out.stage === 'lost') out.why = own(LOST, String(v.why)) ? String(v.why) : 'other';
  if (OPEN.includes(out.stage) && validDate(v.next)) {
    out.next = v.next;
    const step = cleanText(v.step, STEP_MAX); if (step) out.step = step;
  }
  if (validDate(v.called)) out.called = v.called;
  out.added = v.added;
  if (validDate(v.moved)) out.moved = v.moved;
  if ((out.stage === 'won' || out.stage === 'lost') && validDate(v.closed)) out.closed = v.closed < out.added ? out.added : v.closed;
  const note = cleanText(v.note, NOTE_MAX); if (note) out.note = note;
  const phone = normPhone(v.phone); if (phone) out.phone = phone;
  const tries = Math.floor(Number(v.tries)); if (OPEN.includes(out.stage) && tries > 0) out.tries = Math.min(99, tries);
  if (out.stage === 'won') {
    if (CID_RE.test(String(v.cid || ''))) out.cid = String(v.cid);
    else if (v.nl === true) out.nl = true;
  }
  return out;
}
function sanitizeState(state) {
  const out = { n: 1, items: {} };
  if (!isObj(state)) return out;
  let top = 0;
  const src = isObj(state.items) ? state.items : {};
  for (const k of Object.keys(src)) {
    if (Object.keys(out.items).length >= MAX_ITEMS) break;
    if (!ID_RE.test(k) || !own(src, k)) continue;
    const it = sanitizeItem(src[k]); if (!it) continue;
    out.items[k] = it; top = Math.max(top, Number(k.slice(1)));
  }
  const n = Math.floor(Number(state.n));
  out.n = Math.max(top + 1, isFinite(n) && n > 0 && n < 1e6 ? n : 1);
  return out;
}
const isEmptyState = st => !st || !isObj(st.items) || !Object.keys(st.items).length;
function need(cond, msg) { if (!cond) throw new Error(msg); }

// The fields a prospect is added or edited with (add: the name needed; edit: only what's sent changes).
function applyFields(it, o, today, adding) {
  const past = (v, what) => { need(validDate(v) && v >= '2000-01-01', `${what} must be a date`); need(v <= today, `${what} can’t be in the future`); return v; };
  if (adding || own(o, 'name')) { const nm = cleanText(o.name, NAME_MAX); need(nm, 'put in their name'); it.name = nm; }
  if (adding || own(o, 'src')) {
    const s = o.src == null || o.src === '' ? 'other' : String(o.src);
    need(own(SOURCES, s), 'pick where they came from'); it.src = s;
  }
  if (adding || own(o, 'via')) { const v = cleanText(o.via, VIA_MAX); if (v) it.via = v; else delete it.via; }
  if (adding || own(o, 'line')) {
    if (o.line == null || o.line === '') delete it.line;
    else { need(own(LINES, String(o.line)), 'pick what they’re looking at'); it.line = String(o.line); }
  }
  if (adding && o.t65 != null && o.t65 !== '') { need(T65_RE.test(String(o.t65)), 'invalid Turning 65 id'); it.t65 = String(o.t65); }
  if (adding ? (o.date != null && o.date !== '') : own(o, 'date')) {
    it.added = past(o.date, 'the day they came in');
    if (it.closed && it.closed < it.added) it.closed = it.added;
  }
  if (adding || own(o, 'next') || own(o, 'step'))
    setNext(it, own(o, 'next') ? o.next : it.next, own(o, 'step') ? o.step : it.step, today, !adding && (!own(o, 'next') || o.next === it.next));
  if (own(o, 'note')) { const n = cleanText(o.note, NOTE_MAX); if (n) it.note = n; else delete it.note; }
  if (own(o, 'phone')) {
    if (o.phone == null || o.phone === '') delete it.phone;
    else { const ph = normPhone(o.phone); need(ph, 'a phone number is 10 digits, with the area code'); it.phone = ph; }
  }
}
// How a call went, all of it in one change. on: the day of the appointment or to call back.
const CALLS = { ok: 1, meet: 1, cb: 1, vm: 3, na: 1, no: 1, dnc: 1 };   // vm, na: back in this many days
function applyCall(it, o, today) {
  const out = String(o.out || ''); need(own(CALLS, out), 'say how the call went'); need(OPEN.includes(it.stage), 'they’re already won or lost');
  const said = cleanText(o.note, NOTE_MAX);
  if (said) it.note = cleanText(`${said}${it.note ? ' · ' + it.note : ''}`, NOTE_MAX);   // what was said last comes first
  if (out === 'vm' || out === 'na') {
    it.tries = (it.tries || 0) + 1;
    setNext(it, addDays(today, CALLS[out]), it.step || 'Call again', today, false);
    return;
  }
  delete it.tries; it.called = today;
  if (out === 'no' || out === 'dnc') { it.stage = 'lost'; it.why = out; it.moved = it.closed = today; delete it.next; delete it.step; return; }
  const stage = out === 'meet' ? 'appt' : it.stage === 'new' ? 'contacted' : it.stage;
  if (stage !== it.stage) { it.stage = stage; it.moved = today; }
  if (out === 'ok') { delete it.next; delete it.step; return; }
  need(o.on, 'pick the day'); setNext(it, o.on, out === 'meet' ? 'Appointment' : 'Call back', today, false);
}
// The next step: a day (today or later, at most a year out) and what it is. An empty day clears it.
function setNext(it, next, step, today, unchanged) {
  if (next == null || next === '') { delete it.next; delete it.step; return; }
  need(OPEN.includes(it.stage), 'a won or lost prospect has no next step');
  need(validDate(next), 'the next step’s day must be a date');
  if (!unchanged) { need(next >= today, 'that day has gone by'); need(next <= addDays(today, NEXT_MAX), 'that’s more than a year away'); }
  it.next = next;
  const s = cleanText(step, STEP_MAX); if (s) it.step = s; else delete it.step;
}

/**
 * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
 *   add      {name, src, via?, t65?, line?, next?, step?, note?, date?, phone?}   a prospect (date: the day they came in)
 *   many     {items: [add's fields]}       up to 200 at once, all or none (returns ids too)
 *   edit     {id, name?, src?, via?, line?, next?, step?, note?, date?, phone?}
 *   call     {id, out, on?, note?}         how a call went: ok (spoke), meet (an appointment on a day), cb (call back on
 *                                          a day), vm (a voicemail: again in 3 days), na (no answer: tomorrow), no (not
 *                                          interested), dnc (asked not to be called)
 *   stage    {id, stage, reason?, date?}   where they are now; won / lost close them (lost needs the reason), on the
 *                                          date (today if none); moving back to an open stage reopens them
 *   next     {id, next, step?}             the next step and its day ('' clears it)
 *   called   {id, date?}                   a contact logged (today if none); a new prospect is now contacted
 *   link     {id, client | cid}            a won prospect is this client (by name, or its coded id); client '': not the
 *                                          client the name matched
 *   delete   {id}   or {ids: [...]}, as many as were added at once
 *   restore  {id, item}                    Undo: put a prospect back as they were
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  const dateField = (v, after) => {
    if (v == null || v === '') return today < after ? after : today;
    need(validDate(v) && v >= '2000-01-01', 'the date must be a date'); need(v <= today, 'the date can’t be in the future');
    need(!after || v >= after, 'that’s before they came in');
    return v;
  };
  if (action === 'many') {
    need(Array.isArray(o.items) && o.items.length, 'no one to add'); need(o.items.length <= MANY_MAX, `at most ${MANY_MAX} at once`);
    need(Object.keys(st.items).length + o.items.length <= MAX_ITEMS, `at most ${MAX_ITEMS} prospects: delete some old ones first`);
    const ids = o.items.map(x => {
      const it = { stage: 'new', added: today }; applyFields(it, Object.assign({}, isObj(x) ? x : {}, { t65: null }), today, true);
      const id = 'q' + st.n; st.items[id] = it; st.n++; return id;
    });
    return { state: sanitizeState(st), id: ids[0], ids };
  }
  if (action === 'delete' && Array.isArray(o.ids)) {
    const ids = o.ids.map(String); need(ids.length && ids.length <= MANY_MAX && ids.every(x => ID_RE.test(x)), 'invalid prospect id');
    for (const x of ids) delete st.items[x];
    return { state: sanitizeState(st), id: ids[0] };
  }
  if (action === 'add') {
    need(Object.keys(st.items).length < MAX_ITEMS, `at most ${MAX_ITEMS} prospects: delete some old ones first`);
    if (o.t65 != null && o.t65 !== '') need(!Object.values(st.items).some(x => x.t65 === String(o.t65)), 'they’re already on your prospects');
    const it = { stage: 'new', added: today };
    applyFields(it, o, today, true);
    const id = 'q' + st.n; st.items[id] = it; st.n++;
    return { state: sanitizeState(st), id };
  }
  const id = String(o.id || '');
  need(ID_RE.test(id), 'invalid prospect id');
  if (action === 'restore') {
    need(Number(id.slice(1)) < st.n, 'no prospect by that id');
    const it = sanitizeItem(o.item); need(it, 'nothing to restore');
    st.items[id] = it;
    return { state: sanitizeState(st), id };
  }
  const it = st.items[id];
  need(it, 'no prospect by that id');
  if (action === 'delete') { delete st.items[id]; return { state: sanitizeState(st), id }; }
  if (action === 'edit') { applyFields(it, o, today, false); return { state: sanitizeState(st), id }; }
  if (action === 'next') { setNext(it, o.next, o.step, today, false); return { state: sanitizeState(st), id }; }
  if (action === 'call') { applyCall(it, o, today); return { state: sanitizeState(st), id }; }
  if (action === 'called') {
    it.called = dateField(o.date, it.added); delete it.tries;
    if (it.stage === 'new') { it.stage = 'contacted'; it.moved = it.called; }
    return { state: sanitizeState(st), id };
  }
  if (action === 'link') {
    need(it.stage === 'won', 'only a won prospect links to a client');
    const nm = cleanText(o.client, 120);
    if (o.cid != null && o.cid !== '') { need(CID_RE.test(String(o.cid)), 'invalid client id'); it.cid = String(o.cid); delete it.nl; }
    else if (nm) { it.cid = clientId(nm); delete it.nl; }
    else { delete it.cid; it.nl = true; }
    return { state: sanitizeState(st), id };
  }
  need(action === 'stage', 'unknown action');
  const stage = String(o.stage || ''); need(own(STAGES, stage), 'pick a stage');
  const d = dateField(o.date, it.added);
  if (stage === 'lost') { const r = String(o.reason || ''); need(own(LOST, r), 'pick why it was lost'); it.why = r; } else delete it.why;
  if (stage !== it.stage) it.moved = d;
  if (stage === 'won' || stage === 'lost') {
    if (stage !== it.stage || own(o, 'date')) it.closed = d;
    delete it.next; delete it.step;
  } else delete it.closed;
  if (stage !== 'won') { delete it.cid; delete it.nl; }
  if ((stage === 'contacted' || stage === 'appt') && it.stage === 'new' && !it.called) it.called = d;
  it.stage = stage;
  return { state: sanitizeState(st), id };
}

// The clients on the statements: when each was first seen and their first policy (to show what a won prospect bought).
function clientsFrom(pols) {
  const by = new Map();
  for (const p of (pols || [])) {
    if (!p || !p.client) continue;
    const first = [p.firstAdvance, p.firstResidual, p.zero ? p.begins : null].filter(validDate).sort()[0] || null, old = p.before && !p.zero, since = old ? null : first;   // sold before the first statement: since when isn't known
    const c = by.get(p.client) || { client: p.client, key: nameKey(p.client), since: null, policies: [] }, from = old ? '0000-01-01' : since;   // and it isn't a new client
    if (from && (!c.since || from < c.since)) c.since = from;
    c.policies.push({ family: p.family || '', carrier: p.carrier || '', product: p.product || '', since, net: Number(p.net) || 0 });
    by.set(p.client, c);
  }
  return by;
}
// The policy to show for a won prospect: the line they were looking at if the client has it, else their first.
function policyFor(c, line) {
  const pol = c.policies.filter(p => p.since).sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
  const want = line && FAMILY[line];
  const p = (want && pol.find(x => x.family === want)) || pol[0] || c.policies[0];
  return p ? { family: p.family, carrier: p.carrier, product: p.product, since: p.since } : null;
}

/**
 * state: the saved list. pols: the book's policies (aggregate's lifecycle rows: client, family, carrier, product,
 * firstAdvance, firstResidual), to find the client a won prospect became. opts: { today, asOf (the newest statement),
 * t65 (Turning 65's built list, for the people who came from it), referred (Referrals' saved `by`: the clients whose
 * referrer is noted already), fu (the Follow-ups marks) }.
 */
function buildProspects(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const asOf = validDate(opts.asOf) ? opts.asOf : null;
  const st = sanitizeState(state);
  const clients = clientsFrom(pols), byId = new Map(), byKey = new Map();
  for (const c of clients.values()) {
    byId.set(clientId(c.client), c);
    if (c.key) { const l = byKey.get(c.key) || []; l.push(c); byKey.set(c.key, l); }
  }
  const byNorm = new Map(); for (const c of clients.values()) byNorm.set(normName(c.client), c.client);
  const t65 = new Map(); for (const p of ((opts.t65 && opts.t65.people) || [])) if (p && p.id) t65.set(p.id, p);
  const referred = isObj(opts.referred) ? opts.referred : {};
  const taken = new Set();   // a client linked to one prospect isn't matched to another
  for (const it of Object.values(st.items)) if (it.cid) taken.add(it.cid);

  const out = { today, as_of: asOf, stages: STAGES, sources: SOURCES, lost_reasons: LOST, lines: LINES, stale_days: STALE_DAYS,
    people: [], by_source: [], months: [], by_t65: {}, totals: null, followups: [], home: null };
  // Won prospects are matched oldest win first, so two with the same name take the clients in the order they came.
  const order = Object.entries(st.items).sort((a, b) => ((a[1].closed || '') < (b[1].closed || '') ? -1 : (a[1].closed || '') > (b[1].closed || '') ? 1 : 0));
  const appts = isObj(opts.appts) ? opts.appts : {};
  for (const [id, saved] of order) {
    const open = OPEN.includes(saved.stage);
    // an appointment made with them (todos.js) is their next step, on its own day; it is asked about where it is listed
    const appt = open && own(appts, id) ? appts[id] : null, it = appt ? Object.assign({}, saved, { next: appt.date, step: 'Appointment' }) : saved;
    const touched = [it.added, it.called, it.moved].filter(Boolean).sort().pop();
    const idle = days(touched, today);
    const due = open && !appt && !!it.next && it.next <= today;
    const stale = open && !it.next && idle >= STALE_DAYS;
    const viaClient = it.via ? (byNorm.get(normName(it.via)) || null) : null;
    const T = it.t65 ? t65.get(it.t65) : null;
    let client = null, match = null, policy = null, candidates = [];
    if (it.stage === 'won') {
      if (it.cid) {
        const c = byId.get(it.cid);
        if (c) { client = c.client; match = 'linked'; policy = policyFor(c, it.line); } else match = 'waiting';
      } else {
        const cut = addDays(it.added, -MATCH_BEFORE);
        const fresh = c => !c.since || c.since >= cut;
        const same = (byKey.get(nameKey(it.name)) || []).filter(c => fresh(c) && !taken.has(clientId(c.client)));
        if (!it.nl && same.length === 1) { const c = same[0]; client = c.client; match = 'auto'; policy = policyFor(c, it.line); taken.add(clientId(c.client)); }
        else {
          match = !it.nl && same.length > 1 ? 'ambiguous' : 'waiting';
          // who it might be: the clients new since they were added who share a word of the name (a last name, often)
          const words = new Set(nameKey(it.name).split(' ').filter(Boolean));
          candidates = (same.length > 1 ? same : [...clients.values()].filter(c => fresh(c) && c.since && !taken.has(clientId(c.client)) && c.key.split(' ').some(w => words.has(w))))
            .sort((a, b) => ((a.since || '') < (b.since || '') ? 1 : -1)).slice(0, 3).map(c => c.client);
        }
      }
    }
    const cid = client ? clientId(client) : null;
    const p = { id, name: it.name, src: it.src, src_label: SOURCES[it.src], via: it.via || '', via_client: viaClient,
      t65: it.t65 || '', t65_person: T ? { id: T.id, name: T.name, turns65: T.turns65, phase: T.phase, phase_label: T.phase_label } : null,
      line: it.line || '', line_label: it.line ? LINES[it.line] : '', stage: it.stage, stage_label: STAGES[it.stage], open,
      reason: it.why || '', reason_label: it.why ? LOST[it.why] : '', next: it.next || null, step: it.step || '', due,
      overdue: due ? days(it.next, today) : 0, in_days: open && it.next && !due ? Math.max(0, days(today, it.next)) : null, stale, idle,
      called: it.called || null, added: it.added, moved: it.moved || null, closed: it.closed || null,
      days_open: open ? days(it.added, today) : null, days_to_close: it.closed ? days(it.added, it.closed) : null, note: it.note || '',
      client, client_id: cid, match, policy, candidates, made: null, credit: null, check: false, cid: it.cid || '', nl: !!it.nl,
      phone: it.phone || '', phone_fmt: fmtPhone(it.phone), tel: telHref(it.phone), sms: smsHref(it.phone), tries: it.tries || 0, no_call: it.why === 'dnc', appt };
    // what the policies they bought have paid so far (a client's older ones aren't this sale's)
    if (client) { const from = addDays(it.added, -MATCH_BEFORE); p.made = round2(byId.get(cid).policies.reduce((t, x) => t + (x.since && x.since >= from ? x.net : 0), 0)); }
    p.to_call = open && (due || !it.next && (stale || it.stage === 'new' && !it.called));   // Call mode's list
    // a referral from a client (or a source) won and on the statements: offer to note it on Referrals
    if (client && it.src === 'referral' && it.via && !own(referred, cid)) {
      const by = viaClient ? clientId(viaClient) : null;
      if (by !== cid) p.credit = by ? { id: cid, by_id: by, by: viaClient } : { id: cid, by_name: it.via, by: it.via };
    }
    // won, and still no policy on a statement a month on: check the application went through
    p.check = it.stage === 'won' && !client && !!it.closed && days(it.closed, today) >= CHECK_FROM && days(it.closed, today) <= CHECK_UNTIL;
    p.next_text = nextText(p, today);
    if (it.t65) out.by_t65[it.t65] = { id, stage: it.stage, stage_label: STAGES[it.stage] };
    out.people.push(p);
  }
  // the order to work through: due (longest overdue first), then the next steps coming (soonest first), then open with
  // none (quiet longest first), then won (newest first), then lost
  const rank = p => p.due ? 0 : p.open && p.next ? 1 : p.open ? 2 : p.stage === 'won' ? 3 : 4;
  const key = p => rank(p) === 0 || rank(p) === 1 ? p.next : rank(p) === 2 ? String(1e5 - p.idle).padStart(6, '0') : p.closed || '';
  out.people.sort((a, b) => rank(a) - rank(b) || (rank(a) >= 3 ? (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0) : (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
    || (a.name.toUpperCase() < b.name.toUpperCase() ? -1 : a.name.toUpperCase() > b.name.toUpperCase() ? 1 : 0));

  // the numbers
  const P = out.people, year = today.slice(0, 4);
  const T = { people: P.length, to_call: P.filter(p => p.to_call).length, open: 0, new: 0, contacted: 0, appt: 0, app: 0, won: 0, lost: 0, due: 0, stale: 0, upcoming: 0,
    won_year: 0, lost_year: 0, added_year: 0, rate: null, avg_days: null, rate_year: null, avg_days_year: null, waiting: 0, linked: 0, check: 0, credit: 0 };
  const rateOf = (won, lost) => won + lost ? round0(won / (won + lost) * 100) : null;
  const avgOf = l => l.length ? round1(l.reduce((s, x) => s + x, 0) / l.length) : null;
  const wonDays = [], wonDaysYear = [];
  for (const p of P) {
    T[p.stage]++;
    if (p.open) { T.open++; if (p.due) T.due++; if (p.stale) T.stale++; if (p.next && !p.due && p.in_days <= 7) T.upcoming++; }
    if (p.added.slice(0, 4) === year) T.added_year++;
    if (p.stage === 'won') {
      if (p.days_to_close != null) wonDays.push(p.days_to_close);
      if (p.closed && p.closed.slice(0, 4) === year) { T.won_year++; if (p.days_to_close != null) wonDaysYear.push(p.days_to_close); }
      if (p.client) T.linked++; else T.waiting++;
      if (p.check) T.check++;
      if (p.credit) T.credit++;
    }
    if (p.stage === 'lost' && p.closed && p.closed.slice(0, 4) === year) T.lost_year++;
  }
  T.rate = rateOf(T.won, T.lost); T.avg_days = avgOf(wonDays);
  T.rate_year = rateOf(T.won_year, T.lost_year); T.avg_days_year = avgOf(wonDaysYear);
  out.totals = T;
  // by source: every source used, most prospects first
  for (const s of Object.keys(SOURCES)) {
    const L = P.filter(p => p.src === s); if (!L.length) continue;
    const won = L.filter(p => p.stage === 'won'), lost = L.filter(p => p.stage === 'lost');
    out.by_source.push({ src: s, label: SOURCES[s], total: L.length, open: L.filter(p => p.open).length, won: won.length, lost: lost.length,
      rate: rateOf(won.length, lost.length), avg_days: avgOf(won.filter(p => p.days_to_close != null).map(p => p.days_to_close)),
      lost_why: Object.entries(lost.reduce((m, p) => { m[p.reason] = (m[p.reason] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ why: k, label: LOST[k], n })) });
  }
  out.by_source.sort((a, b) => b.total - a.total || b.won - a.won || (a.label < b.label ? -1 : 1));
  // by month, the last twelve: added that month, won and lost that month (by the day they closed), the win rate of
  // those decided and the average days to close of those won
  const m0 = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  for (let i = MONTHS_BACK - 1; i >= 0; i--) {
    const k = m0 - i, ym = `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`;
    const won = P.filter(p => p.stage === 'won' && p.closed && p.closed.slice(0, 7) === ym), lost = P.filter(p => p.stage === 'lost' && p.closed && p.closed.slice(0, 7) === ym);
    out.months.push({ month: ym, label: MONTHS[k % 12], year: Math.floor(k / 12), added: P.filter(p => p.added.slice(0, 7) === ym).length,
      won: won.length, lost: lost.length, rate: rateOf(won.length, lost.length), avg_days: avgOf(won.map(p => p.days_to_close).filter(x => x != null)), now: i === 0 });
  }
  out.followups = prospectFollowups(out, opts.fu, today);
  out.home = prospectsHome(out);
  return out;
}

// The next step, in words.
const clock = h => { const n = Number(h.slice(0, 2)); return `${n % 12 || 12}:${h.slice(3)} ${n < 12 ? 'AM' : 'PM'}`; };
function nextText(p, today) {
  if (p.stage === 'won') {
    const won = p.closed ? `Won ${short(p.closed)}${p.days_to_close != null ? `, ${plural(p.days_to_close, 'day', 'days')} after they came in` : ''}.` : 'Won.';
    if (p.client) return `${won} On your statements${p.policy && p.policy.family ? `: ${p.policy.family}${p.policy.carrier ? ' with ' + p.policy.carrier : ''}${p.policy.since ? ' from ' + short(p.policy.since) : ''}` : ''}.`;
    if (p.match === 'ambiguous') return `${won} More than one client by that name on your statements: pick which.`;
    if (p.check) return `${won} No policy for them on your statements yet: check the application went through.`;
    return `${won} Waiting for their first policy on a statement.`;
  }
  if (p.stage === 'lost') return `Lost${p.closed ? ' ' + short(p.closed) : ''}: ${(p.reason_label || 'no reason').toLowerCase()}.`;
  const step = p.step || 'Next step';
  if (p.due) return p.overdue ? `${step}: was due ${short(p.next)} (${plural(p.overdue, 'day', 'days')} ago).` : `${step}: today.`;
  if (p.appt) return `Appointment: ${p.in_days === 0 && p.next >= today ? 'today' : short(p.next)}${p.appt.time ? ` at ${clock(p.appt.time)}` : ''}${p.in_days === 1 ? ' (tomorrow)' : ''}.`;
  if (p.next) return `${step}: ${short(p.next)}${p.in_days === 1 ? ' (tomorrow)' : ''}.`;
  if (p.to_call && !p.stale) return 'New: not called yet.';
  if (p.stale) return `No next step, and nothing logged for ${plural(p.idle, 'day', 'days')}. Set one, or mark them lost.`;
  return 'No next step yet: set the day of your next call.';
}

// Follow-ups items: a next step whose day has come, and a win with no policy on a statement a month on. Each id is
// new for each day, so a next step moved to a later day is a new call; marks (done, snoozed) come from the
// Follow-ups state as for every other item.
function prospectFollowups(R, fu, today) {
  const items = [];
  for (const p of R.people) {
    const base = { kind: 'prospect', pid: p.id, client: p.name, policy: '', carrier: '', product: '', family: p.line_label || '', amount: null };
    const from = p.src === 'referral' && p.via ? `a referral from ${personName(p.via)}` : p.src === 't65' ? 'Turning 65' : p.src_label.toLowerCase();
    if (p.due) items.push({ ...base, id: hash12(`prospect|${p.id}|${p.next}`), prospect: 'next', date: p.next, due: p.next,
      why: `${p.step || 'Your next step'}${p.overdue ? `, due ${short(p.next)}` : ''}. A prospect (${p.stage_label.toLowerCase()}), from ${from}.` });
    if (p.check) items.push({ ...base, id: hash12(`prospect|check|${p.id}|${p.closed}`), prospect: 'check', date: p.closed, due: addDays(p.closed, CHECK_FROM),
      why: `Won ${short(p.closed)} and no policy for them on your statements yet. Check the application went through with the carrier.` });
  }
  const marks = isObj(fu) ? fu : {};
  return items.map(it => {
    const e = own(marks, it.id) && isObj(marks[it.id]) ? marks[it.id] : null;
    const status = !e ? 'open' : e.s === 'done' ? 'done' : e.s === 'snooze' && e.until && e.until > today ? 'snoozed' : 'open';
    return { ...it, status, done_at: status === 'done' ? (e.at || null) : null, until: status === 'snoozed' ? e.until : null };
  }).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.client < b.client ? -1 : 1));
}

// Home: the pipeline in a line, and the next steps due (then the prospects gone quiet). Null with no open prospects
// and nothing due.
function prospectsHome(R) {
  const T = R.totals;
  if (!T.open && !T.check) return null;
  const rows = [];
  for (const p of R.people) {
    if (rows.length >= HOME_MAX) break;
    if (p.due) rows.push({ id: p.id, name: p.name, tag: p.overdue ? 'Overdue' : 'Today', state: 'due', text: `${p.step || 'Next step'} · ${p.stage_label} · ${p.src_label}` });
  }
  for (const p of R.people) {
    if (rows.length >= HOME_MAX) break;
    if (p.check) rows.push({ id: p.id, name: p.name, tag: 'Check', state: 'check', text: `Won ${short(p.closed)}, no policy on a statement yet` });
  }
  for (const p of R.people) {
    if (rows.length >= HOME_MAX) break;
    if (p.stale) rows.push({ id: p.id, name: p.name, tag: 'No next step', state: 'stale', text: `${p.stage_label} · nothing logged for ${plural(p.idle, 'day', 'days')}` });
  }
  const funnel = OPEN.filter(s => T[s]).map(s => `${T[s]} ${s === 'new' ? 'new' : s === 'contacted' ? 'contacted' : s === 'appt' ? (T[s] === 1 ? 'appointment' : 'appointments') : (T[s] === 1 ? 'application sent' : 'applications sent')}`).join(' · ');
  const all = T.due + T.check + T.stale;
  return { title: `${plural(T.open, 'open prospect', 'open prospects')}`, funnel, due: T.due, stale: T.stale, won_year: T.won_year, rate_year: T.rate_year,
    rows, more: Math.max(0, all - rows.length) };
}

module.exports = { buildProspects, prospectFollowups, prospectsHome, applyAction, sanitizeState, isEmptyState, clientId, nameKey,
  STAGES, OPEN, SOURCES, LOST, LINES, MAX_ITEMS, MANY_MAX, STALE_DAYS, CHECK_FROM, MATCH_BEFORE };
