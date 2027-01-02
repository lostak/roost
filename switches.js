'use strict';
// ---- Plan changes: what a client's switch did to your pay --------------------------------------
// The same file in Roost and HiStak. A client who moves from one policy to another (a new Medicare Advantage
// plan at AEP, a new carrier, Medicare Advantage to a Med Supp, a rewritten annuity) changes your pay three
// ways: the new policy may pay a new initial commission (or only renewal), the old one may be charged back,
// and the residual a year moves from the old policy to the new one. This finds those changes on your
// statements and puts a number on each.
//
// A change is an old policy that ended (charged back, or its residual stopped) and a newer policy for the
// same client in the same line that started around then (from five months before the old one's last
// payment to six months after). Medicare Advantage and Med Supp count as one line here: moving between them
// is the common Medicare change. Policies come from the statements themselves, so a new plan that only ever
// paid renewal (no initial commission) is found too, and so is an old policy written before your first
// statement. A new number for the same plan with the same carrier and no new commission is a renumbering,
// not a change: counted, not listed.
//
// For each change: the new initial commission (advance), any chargeback on the old policy, the residual a
// year before (the old policy's) and after (the new one's, once it has paid), and what to check:
//   like_new   Medicare Advantage to Medicare Advantage, or Part D to Part D, paid as new business. Under
//              CMS rules a change to a like plan usually earns renewal, not a new initial commission, so the
//              carrier may take back the difference.
//   renewal    paid only renewal: the norm for a like-plan Medicare change; elsewhere, no new commission yet.
//   clawed     the old policy was charged back: the change cost that.
//   twice      the client's second change in the same line within a year: carriers watch for churn.
//   waiting    the new policy hasn't paid residual yet, so "after" isn't known.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const BEFORE_DAYS = 150;    // the new policy may start up to five months before the old one's last payment (AEP sales)
const AFTER_DAYS = 183;     // ... or up to six months after it (later than that, the client lapsed and came back)
const FIRST_ROUND = 45;     // every policy you already had shows its first payment within this long of your first statement
const STOP_DAYS = 75;       // residual with nothing for this long has stopped (as of the newest statement)
const CMS = new Set(['Medicare Advantage', 'Part D (PDP)']);
const GROUP = { 'Medicare Advantage': 'Medicare health', 'Med Supp': 'Medicare health' };
const FLAG_ORDER = ['like_new', 'clawed', 'twice', 'renewal', 'waiting'];

const ms = iso => Date.parse(String(iso) + 'T00:00:00Z');
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const r2 = n => { const x = (Number(n) || 0) * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent, as round2 elsewhere: half a cent rounds up, never -0
const num = n => (typeof n === 'number' && Number.isFinite(n)) ? n : (Number(n) || 0);
const normName = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const normPol = s => String(s || '').toUpperCase().replace(/\s+/g, '');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Rough yearly residual from a policy's payments: the average payment times how often it pays.
function perYear(p) {
  const n = p.resN;
  if (!n || !(p.residual > 0)) return null;
  const span = n > 1 ? days(p.firstResidual, p.lastResidual) : 0;
  const often = n > 1 && span > 0 ? Math.min(52, Math.max(1, 365 / (span / (n - 1)))) : 12;
  return r2(p.residual / n * often);
}

// Every policy on the statements: client, carrier, product, line, and its payments by kind.
function policiesFrom(records, family) {
  const P = new Map();
  for (const r of records || []) {
    if (!r || r.pending || !DATE_RE.test(String(r.date || ''))) continue;
    for (const it of (r.items || [])) {
      if (!it || !it.policy) continue;
      const s = it.section;
      if (s !== 'advances' && s !== 'commission' && s !== 'chargebacks') continue;
      const k = normPol(it.policy);
      const p = P.get(k) || { policy: String(it.policy).trim(), client: '', carrier: '', product: '', first: null, last: null,
        advances: 0, firstAdvance: null, residual: 0, resN: 0, firstResidual: null, lastResidual: null, chargebacks: 0, lastChargeback: null };
      if (!P.has(k)) P.set(k, p);
      const d = r.date, amt = num(it.payable);
      if (it.client) p.client = String(it.client);
      if (it.carrier) p.carrier = String(it.carrier);
      if (it.product) p.product = String(it.product);
      if (!p.first || d < p.first) p.first = d;
      if (!p.last || d > p.last) p.last = d;
      if (s === 'advances' && amt > 0) { p.advances += amt; if (!p.firstAdvance || d < p.firstAdvance) p.firstAdvance = d; }
      else if (s === 'commission' && amt > 0) {
        p.residual += amt; p.resN++;
        if (!p.firstResidual || d < p.firstResidual) p.firstResidual = d;
        if (!p.lastResidual || d > p.lastResidual) p.lastResidual = d;
      } else if (s === 'chargebacks' && amt) {
        p.chargebacks -= Math.abs(amt);
        if (!p.lastChargeback || d > p.lastChargeback) p.lastChargeback = d;
      }
    }
  }
  const out = [];
  for (const p of P.values()) {
    if (!p.client) continue;
    p.family = family ? family(p.product) : 'Other';
    p.group = GROUP[p.family] || p.family;
    p.who = normName(p.client);
    p.start = [p.firstAdvance, p.firstResidual].filter(Boolean).sort()[0] || p.first;
    p.advances = r2(p.advances); p.residual = r2(p.residual); p.chargebacks = r2(p.chargebacks);
    out.push(p);
  }
  return out;
}

// When a policy ended, as of the newest statement: charged back, or residual that stopped (for a carrier that pays by the
// quarter or the year, once its next payment is well past due: rhythm.js). null = still on.
function endOf(p, asOf, R, parts) {
  if (p.chargebacks < 0 && !(parts && parts.has(p.policy))) return p.lastChargeback;
  if (p.lastResidual && days(p.lastResidual, asOf) > Math.max(STOP_DAYS, R ? R.wait(p.policy, p.carrier, p.product) : 0)) return p.lastResidual;
  return null;
}

function side(p) {
  return { policy: p.policy, carrier: p.carrier, product: p.product, family: p.family, start: p.start };
}

/**
 * records: parsed statements (MA initial payments already moved to advances, as buildSummary does).
 * latestDate: newest statement date (ISO). opts.family: product -> line of business (aggregate's productFamily).
 */
function buildSwitches(records, latestDate, opts = {}) {
  const asOf = DATE_RE.test(String(latestDate || '')) ? latestDate : null;
  const out = { as_of: asOf, items: [], years: [], by_year: {}, flows: [], carriers: [], renumbered: 0,
    totals: summarize([]) };
  if (!asOf) return out;
  const pols = policiesFrom(records, opts.family);
  const firstStmt = (records || []).reduce((a, r) => (r && !r.pending && DATE_RE.test(String(r.date || '')) && (!a || r.date < a) ? r.date : a), null);
  const byWho = new Map();
  for (const p of pols) { const k = p.who + '|' + p.group; if (!byWho.has(k)) byWho.set(k, []); byWho.get(k).push(p); }

  const used = new Set(), items = [];
  const olds = pols.map(p => ({ p, end: endOf(p, asOf, opts.rhythm, opts.parts), slow: opts.rhythm ? opts.rhythm.every(p.policy, p.carrier, p.product) : 0 })).filter(x => x.end).sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  for (const { p, end, slow } of olds) {
    let best = null, bestGap = Infinity;
    for (const q of byWho.get(p.who + '|' + p.group) || []) {
      if (q === p || used.has(q) || !(q.start > p.start)) continue;
      // no sale here and first seen within a payment's time of your first statement: you had it before, not a new plan
      if (!q.firstAdvance && days(firstStmt, q.start) <= Math.max(FIRST_ROUND, opts.rhythm ? opts.rhythm.every(q.policy, q.carrier, q.product) : 0)) continue;
      const g = days(end, q.start);
      if (g < -BEFORE_DAYS || g > AFTER_DAYS + slow / 2) continue;     // paid by the quarter or the year: it ended somewhere before the next payment
      if (Math.abs(g) < bestGap) { best = q; bestGap = Math.abs(g); }
    }
    if (!best) continue;
    const q = best;
    const sameCarrier = normName(p.carrier) === normName(q.carrier);
    if (sameCarrier && normName(p.product) === normName(q.product) && !(q.advances > 0)) { used.add(q); out.renumbered++; continue; }
    used.add(q);
    const like = CMS.has(p.family) && p.family === q.family;
    const pay = q.advances > 0 ? 'new' : 'renewal';
    const before = perYear(p) || 0, after = perYear(q);
    const clawed = p.chargebacks < 0 ? p.chargebacks : 0;
    const it = {
      client: q.client || p.client, line: p.family === q.family ? p.family : p.group, date: q.start, year: Number(q.start.slice(0, 4)), ended: end,
      from: side(p), to: side(q), carrier_changed: !sameCarrier,
      change: like ? 'like' : p.family === q.family ? 'same' : 'unlike', pay,
      advance: r2(q.advances), clawed: r2(clawed), upfront: r2(q.advances + clawed),
      before: r2(before), after: after == null ? null : r2(after), yearly: after == null ? null : r2(after - before),
      flags: [],
    };
    if (like && pay === 'new') it.flags.push('like_new');
    if (clawed < 0) it.flags.push('clawed');
    if (pay === 'renewal') it.flags.push('renewal');
    if (after == null) it.flags.push('waiting');
    items.push(it);
  }
  // A second change in the same line within a year
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const lastBy = new Map();
  for (const it of items) {
    const k = normName(it.client) + '|' + (GROUP[it.from.family] || it.from.family), prev = lastBy.get(k);
    if (prev && days(prev, it.date) <= 365) it.flags.push('twice');
    lastBy.set(k, it.date);
  }
  for (const it of items) it.flags.sort((a, b) => FLAG_ORDER.indexOf(a) - FLAG_ORDER.indexOf(b));
  items.reverse();     // newest first
  out.items = items;
  out.totals = summarize(items);
  out.years = [...new Set(items.map(i => i.year))].sort((a, b) => b - a);
  for (const y of out.years) {
    const sub = items.filter(i => i.year === y);
    out.by_year[y] = Object.assign(summarize(sub), { flows: flows(sub), carriers: carriers(sub) });
  }
  out.flows = flows(items);
  out.carriers = carriers(items);
  return out;
}

// Counts and dollars for a set of changes.
function summarize(items) {
  const t = { count: items.length, carrier_changed: 0, advance: 0, clawed: 0, upfront: 0, before: 0, after: 0, yearly: 0,
    known: 0, waiting: 0, flags: { like_new: 0, renewal: 0, clawed: 0, twice: 0, waiting: 0 }, like_new_advance: 0 };
  for (const i of items) {
    if (i.carrier_changed) t.carrier_changed++;
    t.advance += i.advance; t.clawed += i.clawed; t.upfront += i.upfront;
    if (i.yearly != null) { t.known++; t.before += i.before; t.after += i.after; t.yearly += i.yearly; }
    for (const f of i.flags) t.flags[f] = (t.flags[f] || 0) + 1;
    if (i.flags.includes('like_new')) t.like_new_advance += i.advance;
  }
  for (const k of ['advance', 'clawed', 'upfront', 'before', 'after', 'yearly', 'like_new_advance']) t[k] = r2(t[k]);
  t.waiting = t.flags.waiting;
  return t;
}

// Carrier to carrier: how many clients moved, and what it did to your pay.
function flows(items) {
  const F = new Map();
  for (const i of items) {
    const k = i.from.carrier + '\u0000' + i.to.carrier;
    const f = F.get(k) || { from: i.from.carrier, to: i.to.carrier, count: 0, upfront: 0, yearly: 0, known: 0 };
    F.set(k, f);
    f.count++; f.upfront += i.upfront; if (i.yearly != null) { f.yearly += i.yearly; f.known++; }
  }
  return [...F.values()].map(f => ({ ...f, upfront: r2(f.upfront), yearly: r2(f.yearly) }))
    .sort((a, b) => b.count - a.count || b.upfront - a.upfront || (a.from + a.to).localeCompare(b.from + b.to));
}

// Per carrier: clients that moved to it and away from it, and the residual a year that went with them.
function carriers(items) {
  const C = new Map();
  const get = c => { if (!C.has(c)) C.set(c, { carrier: c, in: 0, out: 0, stayed: 0, gained: 0, lost: 0, advance: 0 }); return C.get(c); };
  for (const i of items) {
    if (!i.carrier_changed) { const s = get(i.to.carrier); s.stayed++; s.advance += i.advance; continue; }
    const a = get(i.from.carrier), b = get(i.to.carrier);
    a.out++; a.lost += i.before;
    b.in++; b.advance += i.advance; if (i.after != null) b.gained += i.after;
  }
  return [...C.values()].map(c => ({ ...c, gained: r2(c.gained), lost: r2(c.lost), advance: r2(c.advance), net: r2(c.gained - c.lost) }))
    .sort((a, b) => (b.in + b.out + b.stayed) - (a.in + a.out + a.stayed) || a.carrier.localeCompare(b.carrier));
}

// ---- Moved, not lost ----------------------------------------------------------------------------
// A policy whose residual stopped, or that was charged back, reads as a lost client unless something replaced it.
// The apps' own rewrite check (aggregate.js) only looks for new business in the same product line, so a client who
// went from Medicare Advantage to a Med Supp, or to a like plan that paid only renewal, still read as "residual
// stopped, nothing has replaced it" on Follow-ups and Chargeback watch even though Plan changes showed the move.
// applyMoves(pols, switches) lets the changes found here count as the replacement:
//   p.moved          { policy, carrier, product, family, date, ended, line_changed, carrier_changed, note } (the new policy)
//   p.loss_type      'rewrite' (was 'lapse' or 'chargeback'), p.rewritten_into = the new policy
//   p.reenrolled     true when the old policy's residual stopped, so it counts as neither active nor lapsed
// movedList(pols, asOf, opts) lists the moves recent enough that they would have been a follow-up call, each with
// its note ("Moved to Med Supp with Aetna — not lost"). Same rules in Roost and HiStak; the apps only render them.

function moveNote(from, to) {
  const fam = to && to.family && to.family !== 'Other' ? to.family : '', who = to && to.carrier ? ' with ' + to.carrier : '';
  const lineChanged = !!(from && to && from.family && to.family && from.family !== to.family);
  return (lineChanged && fam ? `Moved to ${fam}${who}` : `Moved to a new ${fam ? fam + ' ' : ''}plan${who}`) + ' \u2014 not lost';
}

function applyMoves(pols, switches) {
  const by = new Map();
  for (const it of ((switches && switches.items) || [])) if (it && it.from && it.to && it.from.policy) by.set(normPol(it.from.policy), it);
  let n = 0;
  if (!by.size) return n;
  for (const p of (pols || [])) {
    if (!p || !p.policy || (p.loss_type !== 'lapse' && p.loss_type !== 'chargeback')) continue;
    const it = by.get(normPol(p.policy));
    if (!it) continue;
    const to = it.to;
    p.moved = { policy: to.policy, carrier: to.carrier || '', product: to.product || '', family: to.family || '', date: it.date,
      ended: it.ended, line_changed: it.from.family !== to.family, carrier_changed: !!it.carrier_changed, note: moveNote(it.from, to) };
    p.moved_from = p.loss_type;
    p.loss_type = 'rewrite';
    p.rewritten_into = to.policy;
    if (p.status === 'No') p.reenrolled = true;
    n++;
  }
  return n;
}

// The moves that would have been a follow-up: residual that stopped within stopDays of the newest statement, or a
// chargeback within cbDays (Follow-ups' own windows). Newest first.
function movedList(pols, asOf, opts) {
  opts = opts || {};
  const stopDays = opts.stopDays == null ? 180 : opts.stopDays, cbDays = opts.cbDays == null ? 120 : opts.cbDays;
  if (!DATE_RE.test(String(asOf || ''))) return [];
  const out = [];
  for (const p of (pols || [])) {
    if (!p || !p.moved || !p.client) continue;
    const cb = p.moved_from === 'chargeback', when = cb ? (p.lastChargeback || p.firstAdvance) : p.lastResidual;
    if (!DATE_RE.test(String(when || ''))) continue;
    const d = days(when, asOf);
    if (d > (cb ? cbDays : stopDays)) continue;
    out.push({ client: p.client, policy: p.policy || '', carrier: p.carrier || '', product: p.product || '', family: p.family || '',
      was: cb ? 'chargeback' : 'lapse', date: when, to: { policy: p.moved.policy, carrier: p.moved.carrier, product: p.moved.product,
        family: p.moved.family, start: p.moved.date }, line_changed: p.moved.line_changed, note: p.moved.note });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.client < b.client ? -1 : a.client > b.client ? 1 : 0));
}

module.exports = { buildSwitches, summarize, policiesFrom, perYear, applyMoves, movedList, moveNote,
  BEFORE_DAYS, AFTER_DAYS, STOP_DAYS, FLAG_ORDER };
