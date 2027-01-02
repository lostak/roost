'use strict';
// ---- Annuities: when the charges end -------------------------------------------------------------------------------------
// An annuity has withdrawal charges for its first years. The day they end is the day to sit down with the client: the money can
// move without a cost, and a fixed-rate one often renews by itself into new charges about a month later. Statements never say when
// that is, and an annuity without a trail is gone from every list after its first commission. The product's name usually does say
// it: a Performance Elite 10 or a Teton 7 has charges for that many years. Where the name says nothing, or the contract says
// something else, the agent types it in.
//
// Kept in the settings as `annuities`: { policy: { y: years of charges (0: none), d: the contract's own date, g: the day the client
// left it } }, each of them only when typed. Policy numbers only, no names.
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5, MAX = 2000, MOST_YEARS = 20;
const SOON = 365;             // "within a year" on the card
const CALL = 60;              // the call to make: two months before the charges end, in time for the forms of a transfer
const DATE_RE = /^(?:19|20)\d\d-\d\d-\d\d$/;
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ms = d => Date.parse(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10), days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const validDate = s => typeof s === 'string' && DATE_RE.test(s) && !isNaN(ms(s)) && iso(ms(s)) === s;
const validYears = y => Number.isInteger(y) && y >= 0 && y <= MOST_YEARS;
const round2 = v => Math.round(v * 100) / 100;
/** The same day so many years later; Feb 29 becomes Feb 28. */
function plusYears(d, n) { const y = +d.slice(0, 4) + n, m = +d.slice(5, 7), last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return `${y}-${d.slice(5, 7)}-${String(Math.min(+d.slice(8, 10), last)).padStart(2, '0')}`; }

/** Years of charges by the product's name: its one number from 2 to 20 that stands alone. null: the name doesn't say. */
function yearsIn(product) {
  const found = new Set();
  for (const w of String(product || '').toUpperCase().split(/[^A-Z0-9%.]+/)) { const m = /^(\d{1,2})(?:YRS?|YEARS?)?$/.exec(w); if (m && +m[1] >= 2 && +m[1] <= MOST_YEARS) found.add(+m[1]); }
  return found.size === 1 ? [...found][0] : null;   // two numbers: one may be a bonus
}
/** What is saved, tidied. */
function saved(config) {
  const out = {}, S = config && config.annuities; if (!isObj(S)) return out;
  for (const k of Object.keys(S).slice(0, MAX)) { const e = S[k], x = {}; if (!isObj(e) || !k || k.length > 40 || k === '__proto__') continue;
    if (validYears(e.y)) x.y = e.y; if (validDate(e.d)) x.d = e.d; if (validDate(e.g)) x.g = e.g; if (Object.keys(x).length) out[k] = x; }
  return out;
}
/**
 * pols: the book's policies (aggregate.js). opts.today; opts.paid: policy -> what the client paid in, where a statement says it.
 * Gives { today, items, gone, totals, years }. items, the first to end first and the ones without a date last: { policy, client,
 * carrier, product, start, typed (the contract's date was typed), years, by: 'name' | 'you' | null, ends, left (days until), next
 * (the next contract anniversary), stage: 'ask' (years or start not known) | 'in' | 'soon' (within a year) | 'over', paid }.
 * by: client -> the first day charges of theirs end. gone: the ones the client left, for a way back. years: what ends in each calendar year: [{ y, n, paid }].
 */
function build(pols, config, opts) {
  const S = saved(config), today = opts.today, paid = opts.paid || {}, items = [], gone = [];
  for (const p of pols || []) {
    if (p.family !== 'Annuity' || !p.policy || p.passed || p.hasChargeback || p.reenrolled || p.moved || p.loss_type) continue;
    const s = own(S, p.policy) ? S[p.policy] : {}, base = { policy: p.policy, client: p.client, carrier: p.carrier, product: p.product };
    if (s.g) { gone.push({ ...base, on: s.g }); continue; }
    const first = validDate(p.firstAdvance) ? p.firstAdvance : null, start = s.d || first, y = s.y != null ? s.y : yearsIn(p.product), ends = start && y != null ? plusYears(start, y) : null, left = ends ? days(today, ends) : null;
    let next = null; if (start) { let n = Math.max(1, +today.slice(0, 4) - +start.slice(0, 4)); next = plusYears(start, n); if (next < today) next = plusYears(start, n + 1); }
    items.push({ ...base, start, typed: !!s.d, years: y, by: s.y != null ? 'you' : y != null ? 'name' : null, ends, left, next, stage: !ends ? 'ask' : left <= 0 ? 'over' : left <= SOON ? 'soon' : 'in', paid: paid[p.policy] > 0 ? round2(paid[p.policy]) : null });
  }
  const at = x => x.ends || '9999';
  items.sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : a.policy < b.policy ? -1 : 1)); gone.sort((a, b) => (a.on > b.on ? -1 : a.on < b.on ? 1 : a.policy < b.policy ? -1 : 1));
  const by = new Map(), count = k => items.filter(x => x.stage === k).length, sum = l => round2(l.reduce((t, x) => t + (x.paid || 0), 0));
  for (const x of items) if (x.ends && x.left > 0) { const y = +x.ends.slice(0, 4); if (!by.has(y)) by.set(y, []); by.get(y).push(x); }
  const first = {}; for (const x of items) if (x.ends && !own(first, x.client)) first[x.client] = x.ends;   // the first to end, for call lists
  return { today, items, gone, by: first, years: [...by].sort((a, b) => a[0] - b[0]).map(([y, l]) => ({ y, n: l.length, paid: sum(l) })),
    totals: { n: items.length, clients: new Set(items.map(x => x.client)).size, paid: sum(items), unpriced: items.filter(x => x.paid == null).length, ask: count('ask'), soon: count('soon'), over: count('over'), soon_paid: sum(items.filter(x => x.stage === 'soon' || x.stage === 'over')) } };
}
/** The day to call about one whose charges end: two months ahead. null: none ends. */
const callOn = x => (x.ends && x.years > 0 ? iso(ms(x.ends) - CALL * DAY) : null);

/**
 * One change: { policy, years: 0 to 20 or '' (go by the name), start: a date or '' (go by the first commission) }, or { policy,
 * gone: true } (the client left it; `on`: the day) or { policy, gone: false }. Changes cfg, gives { entry: what was there before }.
 */
function change(cfg, o) {
  o = isObj(o) ? o : {}; const k = typeof o.policy === 'string' ? o.policy.trim() : '';
  if (!k || k.length > 40 || /[\u0000-\u001f<>]/.test(k) || k === '__proto__') throw new Error('Which annuity?');
  const S = saved(cfg), x = own(S, k) ? { ...S[k] } : {};
  if (own(o, 'years')) { if (o.years === '' || o.years === null) delete x.y; else { const y = Number(o.years); if (!validYears(y) || String(o.years).trim() === '') throw new Error(`Years of charges: 0 to ${MOST_YEARS}.`); x.y = y; } }
  if (own(o, 'start')) { if (o.start === '' || o.start === null) delete x.d; else { if (!validDate(o.start)) throw new Error('The contract date isn’t a date.'); x.d = o.start; } }
  if (own(o, 'gone')) { if (o.gone === false) delete x.g; else { if (o.gone !== true || !validDate(o.on)) throw new Error('The day they left it isn’t a date.'); x.g = o.on; } }
  if (Object.keys(x).length) S[k] = x; else delete S[k];
  if (Object.keys(S).length > MAX) throw new Error(`At most ${MAX} annuities.`);
  if (Object.keys(S).length) cfg.annuities = S; else delete cfg.annuities;
  return { kept: own(S, k) };
}
const Annuity = { build, change, yearsIn, callOn, plusYears, saved, SOON, CALL };
if (typeof module !== 'undefined' && module.exports) module.exports = Annuity; else globalThis.Annuity = Annuity;
