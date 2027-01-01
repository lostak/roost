'use strict';
// ---- What your contract says you are paid ------------------------------------------------------------------------------
// Pay rates learns what a carrier pays from the statements, so a carrier that has paid under the contract from the first day
// looks right there: a wrong contract level, a plan set up at another rate, a renewal that drops a year early. Here the agent
// types the rates of their own contract once (they stand in the commission schedule each carrier sends), and every payment of
// the last two years is held against them.
//
// Kept in the settings as `contract`: [{ c: the carrier, f: the line (LINES), w?: only plans with these words, s?: only policies
// sold from this month on ('YYYY-MM'; Medicare dollars: what is paid from that month on, as they change each January), k: 'p'
// percent of premium | 'd' dollars | 'm' the most CMS allows that plan year (Medicare Advantage and Part D), n?: a new policy (the percent, or the dollars for
// a full year), r?: its renewals (the percent, or the dollars a year), y?: the last policy year at that renewal rate, t?: the
// renewals after it }]. Rates only, nothing of a client.
//
// It never guesses: a payment is judged only when the statement shows what is needed (a percent, or a premium, for a percent), a
// policy shared with another agent is left out, and where two rates could be right (the year a policy turns, a sale before the
// first statement) the lower one counts. So what it lists is under the contract whichever way it is read.
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const { cmsMax } = require('./cmsmax.js');
const DAY = 864e5, MAX = 80, CAR_MAX = 60, WORD_MAX = 40;
const BACK = 730;             // days of payments looked at
const EDGE = 45;              // days around a policy's anniversary in which either year's rate is right
const LINES = { ma: 'Medicare Advantage', pdp: 'Part D (PDP)', ms: 'Med Supp', dv: 'Dental / Vision', hosp: 'Hospital / Supplemental', life: 'Life / Final Expense', ann: 'Annuity' };
const LINE_KEY = Object.fromEntries(Object.entries(LINES).map(([k, v]) => [v, k]));
const FLAT = new Set(['ma', 'pdp']);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o), own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const words = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };
const ms = d => Date.parse(d + 'T00:00:00Z'), days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const MONTH_RE = /^20\d\d-(?:0[1-9]|1[0-2])$/;
const key = e => [norm(e.c), e.f, norm(e.w), e.s || ''].join('|');
const rate = (v, k) => { if (v == null || v === '') return null; const x = Number(v); return isFinite(x) && x >= 0 && x <= (k === 'p' ? 200 : 1e5) ? round2(x) : NaN; };

// One entry, tidied; null when something it needs is missing or can't be.
function tidy(e) {
  if (!isObj(e) || !own(LINES, String(e.f))) return null;
  const c = clean(e.c, CAR_MAX); if (!norm(c)) return null;
  const flat = FLAT.has(String(e.f)), k = flat ? (e.k === 'm' ? 'm' : 'd') : e.k === 'd' ? 'd' : 'p', o = { c, f: String(e.f) }, w = clean(e.w, WORD_MAX); if (norm(w)) o.w = w; if (MONTH_RE.test(String(e.s))) o.s = e.s; o.k = k;
  if (k === 'm') return o;
  for (const x of ['n', 'r', 't']) { const v = rate(e[x], k); if (Number.isNaN(v)) return null; if (v != null) o[x] = v; }
  const y = Number(e.y); if (!flat && o.r != null && Number.isInteger(y) && y >= 2 && y <= 30) o.y = y; else delete o.t;
  return o.n == null && o.r == null ? null : o;
}
function list(config) {
  const by = new Map(); for (const e of Array.isArray(config && config.contract) ? config.contract.slice(0, MAX * 2) : []) { const t = tidy(e); if (t) by.set(key(t), t); }
  return [...by.values()].slice(0, MAX);
}
/** One change: { do: 'set', was?: the key of the entry it takes the place of, ...entry } or { do: 'remove', was }. Changes cfg. */
function change(cfg, o) {
  o = isObj(o) ? o : {}; const act = String(o.do || ''), was = String(o.was || ''); let l = list(cfg);
  if (act === 'remove') { const n = l.length; l = l.filter(e => key(e) !== was); if (l.length === n) throw new Error('That rate is gone already.'); }
  else if (act === 'set') {
    if (!norm(clean(o.c, CAR_MAX))) throw new Error('Which carrier?');
    if (!own(LINES, String(o.f))) throw new Error('Which line of business?');
    if (o.k !== 'm' && [o.n, o.r, o.t].some(v => Number.isNaN(rate(v, o.k)))) throw new Error(o.k === 'd' ? 'A rate is an amount in dollars.' : 'A rate is a percent of the premium, up to 200.');
    const e = tidy(o); if (!e) throw new Error('Type at least one rate.');
    const k = key(e), at = l.findIndex(x => key(x) === was), rest = l.filter(x => key(x) !== was && key(x) !== k); if (at >= 0) rest.splice(Math.min(at, rest.length), 0, e); else rest.push(e); l = rest;
    if (l.length > MAX) throw new Error(`At most ${MAX} rates.`);
  } else throw new Error('unknown action');
  if (l.length) cfg.contract = l; else delete cfg.contract;
  return { contract: l.length };
}

const perYear = cad => (cad <= 10 ? 52 : cad <= 20 ? 26 : cad <= 45 ? 12 : cad <= 120 ? 4 : cad <= 220 ? 2 : 1);
const fullYear = d => { const md = String(d).slice(5); return md >= '10-15' || md <= '01-31'; };   // a Medicare plan paid for a whole first year
const close = (a, b) => Math.abs(a - b) <= Math.max(0.02, b * 0.02);

// The entry a policy falls under: the one with the most words that fit, and of those the newest that had begun when it was sold.
// 'unsure' when its sale is before the first statement and it matters. paid: the month that counts for Medicare dollars.
function entryFor(L, carrier, f, product, sold, paid) {
  const p = words(product), c = norm(carrier), fit = L.filter(e => norm(e.c) === c && e.f === f && (!e.w || words(e.w).trim().split(' ').every(w => p.includes(' ' + w + ' '))));
  if (!fit.length) return null;
  const long = Math.max(...fit.map(e => norm(e.w).length)), best = fit.filter(e => norm(e.w).length === long);
  if (best.every(e => !e.s)) return best[0];
  const on = FLAT.has(f) ? paid : sold && sold.slice(0, 7); if (!on) return 'unsure';
  return best.filter(e => !e.s || e.s <= on).sort((a, b) => ((a.s || '') < (b.s || '') ? 1 : -1))[0] || null;
}
// What the contract allows for one payment, the lowest when two could be right (`most`: the highest, before a payment is called
// too much); null when it says nothing of it.
function due(e, kind, date, sold, region, most) {
  const pick = most ? Math.max : Math.min;
  if (e.k === 'm') { const y = +date.slice(0, 4), at = v => cmsMax(LINES[e.f], kind, v, region); if (kind === 'new') return at(date.slice(5) >= '10-15' ? y + 1 : y);
    const a = at(y), b = at(y - 1); return date.slice(5) < '03-01' ? (a && b ? pick(a, b) : null) : a; }   // January's payment is often still for December
  if (kind === 'new') return e.n == null ? null : e.n;
  if (e.r == null) return null; if (FLAT.has(e.f)) return e.r; const low = l => pick(...l.filter(v => v != null));
  if (!sold) return e.y ? (e.t == null ? null : low([e.r, e.t])) : low([e.r, e.n]);
  const at = d => { const y = Math.floor(d / 365.25) + 1; return y < 2 ? low([e.r, e.n]) : !e.y || y <= e.y ? e.r : e.t == null ? null : e.t; }, d = days(sold, date), a = at(d - EDGE), b = at(d + EDGE);
  return a == null || b == null ? null : pick(a, b);
}

/**
 * samples: every payment as rates.js reads them ({ kind: 'new' | 'renewal', policy, client, carrier, product, family, date, amt,
 * rate_pct, prem }), cad: policy -> the days between its payments, sold: policy -> the day it was first paid as a sale.
 * opts.region: where you sell, as cmsmax.js found it. opts.skip: policies that are shared or another agent's; opts.asOf: the newest statement.
 */
function build(samples, config, opts) {
  opts = opts || {}; const L = list(config), asOf = opts.asOf || '', skip = opts.skip || new Set(), cad = opts.cad || {}, sold = opts.sold || {};
  const rows = L.map(e => ({ key: key(e), ...e, line: LINES[e.f], checked: 0, short: 0, gap: 0, over: 0, over_amount: 0, blind: 0, paid: { n: [], r: [] } })), at = new Map(rows.map(r => [r.key, r])), by = new Map();
  let shared = 0, unsure = 0;
  if (L.length) for (const s of samples || []) {
    if (!s || !(s.amt > 0) || !asOf || s.date > asOf || days(s.date, asOf) > BACK) continue;
    const f = LINE_KEY[s.family]; if (!f) continue; const e = entryFor(L, s.carrier, f, s.product, sold[s.policy], s.kind === 'new' ? (s.date.slice(5) >= '10-15' ? `${+s.date.slice(0, 4) + 1}-01` : s.date.slice(0, 7)) : s.date.slice(5) < '03-01' ? `${+s.date.slice(0, 4) - 1}-12` : s.date.slice(0, 7)); if (!e) continue;
    if (skip.has(s.policy)) { shared++; continue; } if (e === 'unsure') { unsure++; continue; }
    const row = at.get(key(e)); const lo = due(e, s.kind, s.date, sold[s.policy], opts.region), hi = due(e, s.kind, s.date, sold[s.policy], opts.region, true); if (lo == null) continue;
    let want = lo, got, gap;
    if (e.k === 'p') { got = s.rate_pct; if (got == null) { row.blind++; continue; } want = Math.max(lo, Math.min(got, hi)); gap = s.prem ? s.prem * (want - got) / 100 : got > 0 ? s.amt * (want / got - 1) : 0; if (Math.abs(want - got) < 0.15 || close(got, want) && Math.abs(want - got) < 0.5) gap = 0; }
    else if (s.kind === 'new') {
      if (FLAT.has(f) && !fullYear(s.date)) continue;   // a plan that starts in the year is paid for the months left
      got = s.amt; gap = close(got, want) ? 0 : want - got;
      if (FLAT.has(f) && gap > 0 && (close(got, want / 2) || e.r != null && close(got, e.r) || e.k === 'm' && close(got, Math.ceil(want / 2)))) gap = 0;   // a change from a plan they had is paid the renewal rate
    } else { const n = perYear(cad[s.policy] || 30); got = round2(s.amt * n); want = Math.max(lo, Math.min(got, hi)); gap = Math.abs(got - want) <= Math.max(0.02 * n, want * 0.02) ? 0 : (want - got) / n; }
    row.checked++; row.paid[s.kind === 'new' ? 'n' : 'r'].push(got);
    if (!gap) continue; if (gap < 0) { row.over++; row.over_amount -= gap; continue; }
    const k = s.policy + '|' + s.kind, i = by.get(k) || { policy: s.policy, client: s.client, carrier: s.carrier, family: s.family, product: s.product, kind: s.kind, basis: e.k, key: row.key, n: 0, gap: 0, from: s.date, to: s.date, got, want };
    i.n++; i.gap += gap; if (s.date < i.from) i.from = s.date; if (s.date >= i.to) { i.to = s.date; i.got = got; i.want = want; } by.set(k, i);
  }
  const items = [...by.values()].map(i => ({ ...i, gap: round2(i.gap), got: round2(i.got) })).filter(i => i.gap >= 1).sort((a, b) => b.gap - a.gap || (a.policy < b.policy ? -1 : 1));
  for (const i of items) { const r = at.get(i.key); r.short++; r.gap += i.gap; }
  for (const r of rows) { r.gap = round2(r.gap); r.over_amount = round2(r.over_amount); r.paid = { n: r.paid.n.length ? round2(median(r.paid.n)) : null, r: r.paid.r.length ? round2(median(r.paid.r)) : null }; }
  return { as_of: asOf || null, days: BACK, lines: LINES, rows, items: items.slice(0, 200), shared, unsure, total: { rows: rows.length, checked: rows.reduce((s, r) => s + r.checked, 0), short: items.length, gap: round2(items.reduce((s, i) => s + i.gap, 0)), over: rows.reduce((s, r) => s + r.over, 0), over_amount: round2(rows.reduce((s, r) => s + r.over_amount, 0)) } };
}
const Contract = { list, change, build, entryFor, due, key, LINES, LINE_KEY };
if (typeof module !== 'undefined' && module.exports) module.exports = Contract; else globalThis.Contract = Contract;
