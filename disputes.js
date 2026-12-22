'use strict';
// ---- Carrier disputes ------------------------------------------------------------------------
// The same file in Roost and HiStak; only where the log is saved differs (Roost: the profile in config.json /
// the phone's own store; HiStak: the account's settings).
//
// When a carrier pays you short, late or not at all and you ask about it, this keeps the case: who you asked,
// when, for how much, the carrier's case number, and what came of it. The statements do the rest:
//   - each dispute on a policy watches that policy's later statements: what it has paid since you raised it,
//     and whether that covers what you asked for ("looks paid"), and whether Carrier Check still flags it;
//   - a dispute nobody has chased in two weeks (or past the date a carrier promised) is due a chase;
//   - what you've recovered this year, how often each carrier pays up, and how long it takes;
//   - what Carrier Check flags that you haven't raised yet (a carrier that missed most of its policies at
//     once as one dispute for the carrier).
//
// Saved state: { n: next number, items: { d1: { carrier, policy (12-hex key of the policy number, or absent),
//   kind, amount, raised, ref, note, status, got, closed, next, log: [[date, event, note]] } } }.
// A policy is named by a short opaque key (a hash of its number), so no policy number or client name sits in
// the state; the agent's own text (carrier, case number, note) is kept as typed, trimmed and length-capped.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const CHASE_DAYS = 14;           // a dispute nobody has chased this long is due a chase
const WAIT_DAYS = 30;            // "the carrier said it will fix it": check back this long after, unless a date is given
const LOOKS_PAID = 0.95;         // paid since raising it covers this share of the amount asked: looks paid
const MAX_ITEMS = 400, MAX_LOG = 12, MAX_SUGGEST = 8;
const CARRIER_MAX = 60, REF_MAX = 40, NOTE_MAX = 280, POLICY_MAX = 40, AMOUNT_MAX = 1e6;
const ID_RE = /^d[0-9]{1,6}$/;
const KEY_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = {
  missed: 'Residual didn’t come in',
  short: 'Paid less than usual',
  rate: 'Wrong commission rate',
  not_started: 'Residual hasn’t started',
  advance: 'Advance not paid',
  chargeback: 'Chargeback to reverse',
  other: 'Something else',
};
const OPEN = ['open', 'waiting'];
const OUTCOMES = ['paid', 'partial', 'denied', 'dropped'];
const STATUSES = OPEN.concat(OUTCOMES);
const STATUS_LABEL = { open: 'Open', waiting: 'Carrier fixing it', paid: 'Paid', partial: 'Part paid', denied: 'Denied', dropped: 'Dropped' };
const EVENTS = ['raised', 'chased', 'waiting', 'paid', 'partial', 'denied', 'dropped', 'reopened', 'edited'];

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
// Text the agent typed: printable, spaces collapsed, at most max characters; '' if nothing is left.
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const normPolicy = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// 48-bit key from two 32-bit FNV-1a hashes, as 12 hex digits (as referrals.js names clients).
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const policyKey = policy => { const p = normPolicy(policy); return p ? hex6(fnv('policy|' + p, 2166136261)) + hex6(fnv('policy|' + p, 0x9e3779b9)) : ''; };
const amountOf = v => { if (v == null || v === '') return null; const n = Number(v); return isFinite(n) && n > 0 && n <= AMOUNT_MAX ? round2(n) : NaN; };

// ---- saved state ----
function sanitizeItem(v, today) {
  if (!isObj(v)) return null;
  const carrier = cleanText(v.carrier, CARRIER_MAX);
  const raised = validDate(v.raised) && v.raised >= '2000-01-01' ? v.raised : null;
  if (!carrier || !raised || !own(KINDS, String(v.kind))) return null;
  const out = { carrier, kind: String(v.kind), raised };
  if (KEY_RE.test(String(v.policy || ''))) out.policy = String(v.policy);
  const a = amountOf(v.amount); if (a) out.amount = a;
  const ref = cleanText(v.ref, REF_MAX); if (ref) out.ref = ref;
  const note = cleanText(v.note, NOTE_MAX); if (note) out.note = note;
  out.status = STATUSES.includes(v.status) ? v.status : 'open';
  if (OUTCOMES.includes(out.status)) {
    out.closed = validDate(v.closed) && v.closed >= raised ? v.closed : (today && today >= raised ? today : raised);
    const g = amountOf(v.got); if (g && (out.status === 'paid' || out.status === 'partial')) out.got = g;
  } else out.next = validDate(v.next) ? v.next : addDays(raised, CHASE_DAYS);
  const log = Array.isArray(v.log) ? v.log : [];
  out.log = log.filter(e => Array.isArray(e) && validDate(e[0]) && EVENTS.includes(e[1])).slice(-MAX_LOG)
    .map(e => { const t = cleanText(e[2], NOTE_MAX); return t ? [e[0], e[1], t] : [e[0], e[1]]; });
  return out;
}
function sanitizeState(state, today) {
  const out = { n: 1, items: {} };
  if (!isObj(state)) return out;
  let top = 0;
  const src = isObj(state.items) ? state.items : {};
  for (const k of Object.keys(src)) {
    if (Object.keys(out.items).length >= MAX_ITEMS) break;
    if (!ID_RE.test(k) || !own(src, k)) continue;
    const it = sanitizeItem(src[k], today); if (!it) continue;
    out.items[k] = it; top = Math.max(top, Number(k.slice(1)));
  }
  const n = Math.floor(Number(state.n));
  out.n = Math.max(top + 1, isFinite(n) && n > 0 && n < 1e6 ? n : 1);
  return out;
}
const isEmptyState = st => !st || !isObj(st.items) || !Object.keys(st.items).length;

function need(cond, msg) { if (!cond) throw new Error(msg); }
const logPush = (it, d, ev, note) => { const t = cleanText(note, NOTE_MAX); it.log = (it.log || []).concat([t ? [d, ev, t] : [d, ev]]).slice(-MAX_LOG); };
// The fields add and edit take, checked; only those present in o are returned.
function fields(o, today) {
  const f = {};
  if (own(o, 'carrier')) { f.carrier = cleanText(o.carrier, CARRIER_MAX); need(f.carrier, 'say which carrier'); }
  if (own(o, 'kind')) { need(own(KINDS, String(o.kind)), 'pick what went wrong'); f.kind = String(o.kind); }
  if (own(o, 'amount')) { const a = amountOf(o.amount); need(!Number.isNaN(a), 'the amount must be more than $0 and at most $1,000,000'); f.amount = a; }
  if (own(o, 'raised')) {
    need(validDate(o.raised) && o.raised >= '2000-01-01', 'the date raised must be a date');
    need(o.raised <= today, 'the date raised can’t be in the future'); f.raised = o.raised;
  }
  if (own(o, 'ref')) f.ref = cleanText(o.ref, REF_MAX);
  if (own(o, 'note')) f.note = cleanText(o.note, NOTE_MAX);
  if (own(o, 'policy')) {
    const p = o.policy == null ? '' : String(o.policy);
    need(p.length <= POLICY_MAX, 'the policy number is too long');
    f.policy = KEY_RE.test(p) ? p : policyKey(p);
  }
  return f;
}
const setOpt = (it, k, v) => { if (v == null || v === '') delete it[k]; else it[k] = v; };

/**
 * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
 *   add      {carrier, kind, policy?, amount?, raised?, ref?, note?}   a new dispute (raised defaults to today)
 *   edit     {id, carrier?, kind?, policy?, amount?, raised?, ref?, note?}
 *   chase    {id, note?}                  you followed up: the next chase is two weeks out
 *   wait     {id, until?, note?}          the carrier said it will fix it: check back on until (or in 30 days)
 *   close    {id, outcome, got?, note?}   paid (got defaults to the amount) | partial (got needed) | denied | dropped
 *   reopen   {id}
 *   delete   {id}
 *   restore  {id, item}                  Undo: put a dispute back as it was (deleted, or before a change)
 * policy: the policy number as on the statements (kept only as its key), or a key already made.
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state, today);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  if (action === 'add') {
    need(Object.keys(st.items).length < MAX_ITEMS, `at most ${MAX_ITEMS} disputes: delete some old ones first`);
    const f = fields(o, today);
    need(f.carrier, 'say which carrier');
    need(f.kind, 'pick what went wrong');
    const id = 'd' + st.n;
    const it = { carrier: f.carrier, kind: f.kind, raised: f.raised || today, status: 'open' };
    for (const k of ['policy', 'amount', 'ref', 'note']) setOpt(it, k, f[k]);
    it.next = addDays(it.raised, CHASE_DAYS);
    if (it.next < today) it.next = today;
    it.log = [[it.raised, 'raised']];
    st.items[id] = it; st.n++;
    return { state: sanitizeState(st, today), id };
  }
  const id = String(o.id || '');
  need(ID_RE.test(id), 'invalid dispute id');
  if (action === 'restore') {
    need(Number(id.slice(1)) < st.n, 'no dispute by that id');
    const it = sanitizeItem(o.item, today); need(it, 'nothing to restore');
    st.items[id] = it;
    return { state: sanitizeState(st, today), id };
  }
  const it = st.items[id];
  need(it, 'no dispute by that id');
  const isOpen = OPEN.includes(it.status);
  switch (action) {
    case 'edit': {
      const f = fields(o, today);
      if (f.carrier) it.carrier = f.carrier;
      if (f.kind) it.kind = f.kind;
      if (f.raised) { need(!it.closed || f.raised <= it.closed, 'the date raised can’t be after it was closed'); it.raised = f.raised; }
      for (const k of ['policy', 'amount', 'ref', 'note']) if (own(f, k)) setOpt(it, k, f[k]);
      break;
    }
    case 'chase':
      need(isOpen, 'that dispute is closed');
      it.next = addDays(today, CHASE_DAYS); logPush(it, today, 'chased', o.note);
      break;
    case 'wait': {
      need(isOpen, 'that dispute is closed');
      let until = addDays(today, WAIT_DAYS);
      if (o.until != null && o.until !== '') {
        need(validDate(o.until) && o.until >= today && o.until <= addDays(today, 365), 'pick a date in the next year');
        until = o.until;
      }
      it.status = 'waiting'; it.next = until; logPush(it, today, 'waiting', o.note);
      break;
    }
    case 'close': {
      need(isOpen, 'that dispute is already closed');
      const out = String(o.outcome || '');
      need(OUTCOMES.includes(out), 'say how it ended');
      let got = null;
      if (out === 'paid' || out === 'partial') {
        got = amountOf(o.got);
        need(!Number.isNaN(got), 'the amount paid must be more than $0 and at most $1,000,000');
        if (got == null && out === 'paid') got = it.amount || null;
        need(got != null || out === 'paid', 'say how much the carrier paid');
      }
      it.status = out; it.closed = today; delete it.next; setOpt(it, 'got', got);
      logPush(it, today, out, o.note);
      break;
    }
    case 'reopen':
      need(!isOpen, 'that dispute is open');
      it.status = 'open'; delete it.closed; delete it.got; it.next = addDays(today, CHASE_DAYS);
      logPush(it, today, 'reopened', o.note);
      break;
    case 'delete': delete st.items[id]; break;
    default: throw new Error('unknown action');
  }
  return { state: sanitizeState(st, today), id };
}

/**
 * records: statement records (date, pending, items: section, policy, client, carrier, product, payable).
 * asOf: newest statement date. opts.state: the saved disputes. opts.today: ISO date. opts.pols: policy rows
 * (client, policy, carrier, product, family). opts.check: Carrier Check (aggregate.buildCarrierCheck).
 */
function buildDisputes(records, asOf, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const st = sanitizeState(opts.state, today);
  const asOfOk = validDate(asOf) ? asOf : null;
  const year = today.slice(0, 4);
  // policy key -> the policy (client, number, carrier, product, line)
  const byKey = new Map();
  for (const p of (opts.pols || [])) if (p && p.policy) { const k = policyKey(p.policy); if (k && !byKey.has(k)) byKey.set(k, p); }
  // Carrier Check, by policy key; and carriers that missed most of their policies at once
  const flagged = new Map(), batch = [];
  for (const c of ((opts.check && opts.check.carriers) || [])) {
    for (const i of (c.items || [])) if (i && i.policy) flagged.set(policyKey(i.policy), Object.assign({ carrier_batch: !!c.batch }, i, { carrier: i.carrier || c.carrier }));
    if (c.batch) batch.push(c);
  }
  // What each disputed policy was paid after the dispute was raised (open ones only)
  const watch = new Map();
  for (const [id, it] of Object.entries(st.items)) if (it.policy && OPEN.includes(it.status) && byKey.has(it.policy)) watch.set(id, { key: it.policy, from: it.raised, amount: 0, count: 0, last: null, dates: new Set() });
  if (watch.size) {
    const keys = new Map();
    for (const w of watch.values()) (keys.get(w.key) || keys.set(w.key, []).get(w.key)).push(w);
    for (const r of (records || [])) {
      if (!r || !r.date || r.pending || (asOfOk && r.date > asOfOk)) continue;
      for (const li of (r.items || [])) {
        const pay = Number(li && li.payable) || 0;
        if (!(pay > 0) || !li.policy) continue;
        const ws = keys.get(policyKey(li.policy)); if (!ws) continue;
        for (const w of ws) if (r.date > w.from) { w.amount += pay; w.dates.add(r.date); if (!w.last || r.date > w.last) w.last = r.date; }
      }
    }
  }

  const items = [];
  for (const [id, it] of Object.entries(st.items)) {
    const p = it.policy ? byKey.get(it.policy) : null, open = OPEN.includes(it.status);
    const end = it.closed || today;
    const o = { id, carrier: it.carrier, kind: it.kind, kind_label: KINDS[it.kind], status: it.status, status_label: STATUS_LABEL[it.status], open,
      raised: it.raised, amount: it.amount || null, ref: it.ref || '', note: it.note || '',
      got: it.got || null, closed: it.closed || null, next: it.next || null,
      days: Math.max(0, Math.round((ms(end) - ms(it.raised)) / DAY)),
      has_policy: !!it.policy, policy_key: it.policy || null, linked: !!p,
      client: p ? p.client : null, policy: p ? p.policy : null, product: p ? (p.product || '') : null, family: p ? (p.family || '') : null,
      chase: open && !!it.next && it.next <= today,
      log: (it.log || []).map(e => ({ date: e[0], event: e[1], note: e[2] || '' })) };
    const w = watch.get(id);
    o.since = w && w.amount > 0.005 ? { amount: round2(w.amount), count: w.dates.size, last: w.last } : null;
    o.looks_paid = !!(open && o.since && (o.amount ? o.since.amount >= o.amount * LOOKS_PAID : true));
    if (o.looks_paid) o.chase = false;   // mark it paid, rather than chase it
    const f = open && it.policy ? flagged.get(it.policy) : null;
    o.flagged = f ? { kind: f.kind, gap: round2(Number(f.gap) || 0), why: String(f.why || '') } : null;
    items.push(o);
  }
  // Looks paid first (one tap closes it), then due a chase (longest overdue first), then open by next date, then
  // the closed, newest first
  const rank = i => (i.looks_paid ? 0 : i.chase ? 1 : i.open ? 2 : 3);
  items.sort((a, b) => rank(a) - rank(b) || (a.open ? (a.next || '').localeCompare(b.next || '') : (b.closed || '').localeCompare(a.closed || ''))
    || b.raised.localeCompare(a.raised) || Number(b.id.slice(1)) - Number(a.id.slice(1)));

  // Totals and each carrier's record
  const T = { count: items.length, open: 0, open_amount: 0, chase: 0, waiting: 0, looks_paid: 0, closed: 0,
    paid: 0, partial: 0, denied: 0, dropped: 0, recovered_year: 0, recovered: 0, asked_closed: 0, win_rate: null, avg_days: null, year: Number(year) };
  const C = {};
  let daysSum = 0, decided = 0;
  for (const i of items) {
    const c = (C[i.carrier] ||= { carrier: i.carrier, open: 0, open_amount: 0, closed: 0, won: 0, denied: 0, recovered: 0, days: 0, decided: 0, last: null });
    if (!c.last || i.raised > c.last) c.last = i.raised;
    if (i.open) {
      T.open++; c.open++; T.open_amount += i.amount || 0; c.open_amount += i.amount || 0;
      if (i.chase) T.chase++; if (i.status === 'waiting') T.waiting++; if (i.looks_paid) T.looks_paid++;
      continue;
    }
    T.closed++; c.closed++; T[i.status]++;
    T.recovered += i.got || 0; c.recovered += i.got || 0;
    if ((i.closed || '').slice(0, 4) === year) T.recovered_year += i.got || 0;
    if (i.status !== 'dropped') {
      decided++; c.decided++; daysSum += i.days; c.days += i.days;
      if (i.status === 'denied') c.denied++; else c.won++;
      T.asked_closed += i.amount || 0;
    }
  }
  const won = T.paid + T.partial;
  T.win_rate = decided ? Math.round(100 * won / decided) : null;
  T.avg_days = decided ? Math.round(daysSum / decided) : null;
  for (const k of ['open_amount', 'recovered_year', 'recovered', 'asked_closed']) T[k] = round2(T[k]);
  const carriers = Object.values(C).map(c => ({ carrier: c.carrier, open: c.open, open_amount: round2(c.open_amount), closed: c.closed, won: c.won, denied: c.denied,
    recovered: round2(c.recovered), win_rate: c.decided ? Math.round(100 * c.won / c.decided) : null, avg_days: c.decided ? Math.round(c.days / c.decided) : null, last: c.last }))
    .sort((a, b) => b.open_amount - a.open_amount || b.open - a.open || b.recovered - a.recovered || a.carrier.localeCompare(b.carrier));

  // Not raised yet: Carrier Check's policies with no open dispute (and no carrier-wide one for a batch miss)
  const disputedKey = new Set(items.filter(i => i.open && i.policy_key).map(i => i.policy_key));
  const carrierWide = new Set(items.filter(i => i.open && !i.has_policy).map(i => i.carrier.toUpperCase()));
  const suggest = [];
  for (const c of batch) {
    if (carrierWide.has(String(c.carrier).toUpperCase())) continue;
    const miss = (c.items || []).filter(i => i.kind === 'missed' && !disputedKey.has(policyKey(i.policy)));
    if (miss.length < 3) continue;
    suggest.push({ carrier: c.carrier, policy: null, client: null, product: null, family: null, kind: 'missed', batch: true,
      gap: round2(miss.reduce((s, i) => s + (Number(i.gap) || 0), 0)), count: miss.length,
      why: `${miss.length} residuals from ${c.carrier} didn’t come in at once: more likely a late or missing carrier payment than ${miss.length} clients leaving.` });
  }
  const loose = [];
  for (const [k, f] of flagged) if (!disputedKey.has(k) && !(f.carrier_batch && f.kind === 'missed' && carrierWide.has(String(f.carrier).toUpperCase()))) loose.push(f);
  loose.sort((a, b) => (Number(b.gap) || 0) - (Number(a.gap) || 0) || String(a.client).localeCompare(String(b.client)));
  const suggestTotal = { count: loose.length, gap: round2(loose.reduce((s, f) => s + (Number(f.gap) || 0), 0)) };
  for (const f of loose) {
    if (suggest.length >= MAX_SUGGEST) break;
    if (f.carrier_batch && f.kind === 'missed' && suggest.some(s => s.batch && s.carrier === f.carrier)) continue;   // in the carrier-wide one
    suggest.push({ carrier: f.carrier, policy: f.policy, client: f.client || '', product: f.product || '', family: f.family || '',
      kind: KINDS[f.kind] ? f.kind : 'other', batch: false, gap: round2(Number(f.gap) || 0), count: 1, why: String(f.why || '') });
  }

  return { as_of: asOfOk, today, items, totals: T, carriers, suggest, suggest_total: suggestTotal, by_year: byYear(items, today),
    kinds: KINDS, statuses: STATUS_LABEL, chase_days: CHASE_DAYS, wait_days: WAIT_DAYS };
}

// For the Year-End / 1099 report: each tax year's disputes, keyed by year.
//   recovered: what carriers paid back on disputes closed in the year (paid / part paid), in all and by carrier.
//     Recovered pay is income in the year it was paid, so it's counted in the year the dispute was closed.
//   open: disputes open at the end of the year (raised by Dec 31 and not closed by then). For the year still under
//     way that's what's open today. Of those, later: the ones closed in a later year with what came in then
//     (income for that year, not this one), and still: the ones open today.
// Years with nothing recovered and nothing open at the end are left out.
function byYear(items, today) {
  const thisYear = Number(String(today).slice(0, 4)), out = {};
  const first = items.reduce((m, i) => Math.min(m, Number(i.raised.slice(0, 4))), thisYear);
  for (let y = first; y <= thisYear; y++) {
    const end = y === thisYear ? today : `${y}-12-31`;
    const rec = {}, open = {};
    let recovered = 0, recN = 0, asked = 0, openN = 0, laterN = 0, laterGot = 0, stillN = 0;
    for (const i of items) {
      if (!i.open && i.got && Number((i.closed || '').slice(0, 4)) === y) {
        const c = (rec[i.carrier] ||= { carrier: i.carrier, recovered: 0, count: 0, partial: 0 });
        c.recovered += i.got; c.count++; if (i.status === 'partial') c.partial++;
        recovered += i.got; recN++;
      }
      if (i.raised <= end && (i.open || (i.closed || '') > end)) {
        const c = (open[i.carrier] ||= { carrier: i.carrier, count: 0, asked: 0 });
        c.count++; c.asked += i.amount || 0; openN++; asked += i.amount || 0;
        if (i.open) stillN++; else { laterN++; laterGot += i.got || 0; }
      }
    }
    if (!recN && !openN) continue;
    out[y] = { year: y, complete: y < thisYear,
      recovered: round2(recovered), recovered_count: recN,
      carriers: Object.values(rec).map(c => Object.assign(c, { recovered: round2(c.recovered) }))
        .sort((a, b) => b.recovered - a.recovered || a.carrier.localeCompare(b.carrier)),
      open: { count: openN, asked: round2(asked), still: stillN, later: laterN, later_got: round2(laterGot),
        carriers: Object.values(open).map(c => Object.assign(c, { asked: round2(c.asked) }))
          .sort((a, b) => b.asked - a.asked || b.count - a.count || a.carrier.localeCompare(b.carrier)) } };
  }
  return out;
}

// Carrier Check rows on a policy with an open dispute say so (it.dispute: id, status, raised, next, chase), and so
// does a carrier with an open dispute for the whole carrier (c.dispute). Returns how many rows it linked.
function linkDisputes(carrierCheck, D) {
  const open = new Map(), wide = new Map();
  for (const i of ((D && D.items) || [])) {
    if (i.open && i.policy) open.set(policyKey(i.policy), i);
    if (i.open && !i.has_policy && !wide.has(i.carrier.toUpperCase())) wide.set(i.carrier.toUpperCase(), i);
  }
  const mark = d => ({ id: d.id, status: d.status, raised: d.raised, next: d.next, chase: d.chase });
  let n = 0;
  for (const c of ((carrierCheck && carrierCheck.carriers) || [])) {
    const w = wide.get(String(c.carrier || '').toUpperCase());
    if (w) c.dispute = mark(w);
    for (const it of (c.items || [])) {
      const d = it && it.policy ? open.get(policyKey(it.policy)) : null;
      if (d) { it.dispute = mark(d); n++; }
    }
  }
  return n;
}

// Home: disputes due a chase, and the ones the statements say look paid.
function buildHome(D) {
  const T = (D && D.totals) || {};
  if (!T.chase && !T.looks_paid) return null;
  const items = ((D && D.items) || []).filter(i => i.chase || i.looks_paid);
  return { chase: T.chase || 0, looks_paid: T.looks_paid || 0, open: T.open || 0, open_amount: T.open_amount || 0,
    top: items[0] ? { id: items[0].id, carrier: items[0].carrier, amount: items[0].amount, raised: items[0].raised, chase: items[0].chase, looks_paid: items[0].looks_paid } : null };
}

module.exports = { buildDisputes, buildHome, linkDisputes, applyAction, byYear, sanitizeState, isEmptyState, policyKey, cleanText,
  KINDS, STATUS_LABEL, OUTCOMES, CHASE_DAYS, WAIT_DAYS, MAX_ITEMS, MAX_LOG, LOOKS_PAID };
