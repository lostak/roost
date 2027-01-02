'use strict';
// ---- Lines a carrier stopped paying on ---------------------------------------------------------------------------------
// Carriers have ended commissions on whole lines: the clients keep the plan, and from one month on no residual comes for any of
// them. Until Jan 1 2027 such a line read as all of its clients leaving: out of the book, off the client lists, persistency down,
// every one a call to make. Here the agent says "it pays nothing now": those policies stay with the client, marked as paying
// nothing, and nothing is expected, chased or counted as lost for them. The book itself shows when to ask: every policy of a
// carrier's line was paid, and all of them stopped at one time while the other statements went on.
//
// Kept in the settings as `no_pay`: [{ c: the carrier, f: the line (LINES), from: 'YYYY-MM' the first month without pay }], or
// { c, f, no: true }: not ended (the money is owed), don't ask again. Names of carriers only, nothing of a client.
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5, MAX = 60, CAR_MAX = 60;
const ENOUGH = 3;             // this many policies that stopped together before it asks
const TOGETHER = 45;          // days between the first and the last of their last payments
const SHARE = .6;             // and at least this part of the line's policies paid in the last year
const LINES = { ma: 'Medicare Advantage', pdp: 'Part D (PDP)', ms: 'Med Supp', dv: 'Dental / Vision', hosp: 'Hospital / Supplemental', life: 'Life / Final Expense', ann: 'Annuity' };
const LINE_KEY = Object.fromEntries(Object.entries(LINES).map(([k, v]) => [v, k]));
const MONTH_RE = /^20\d\d-(?:0[1-9]|1[0-2])$/;
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CAR_MAX).trim();
const ms = d => Date.parse(d + 'T00:00:00Z'), days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const nextMonth = d => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const key = (c, f) => norm(c) + '|' + f;

// What is saved, tidied: one entry for each carrier and line, the newest answer wins.
function list(config) {
  const by = new Map();
  for (const e of Array.isArray(config && config.no_pay) ? config.no_pay.slice(0, MAX * 4) : []) {
    if (!isObj(e) || !Object.prototype.hasOwnProperty.call(LINES, String(e.f))) continue; const c = clean(e.c); if (!norm(c)) continue;
    if (e.no) by.set(key(c, e.f), { c, f: e.f, no: true }); else if (MONTH_RE.test(String(e.from))) by.set(key(c, e.f), { c, f: e.f, from: e.from });
  }
  return [...by.values()].slice(-MAX);
}
/** (carrier, family) -> the first day without pay, 'YYYY-MM-01', or null. */
function endsFor(config) {
  const by = new Map(list(config).filter(e => !e.no).map(e => [key(e.c, e.f), e.from + '-01']));
  return by.size ? (carrier, family) => by.get(key(carrier, LINE_KEY[family])) || null : () => null;
}
/** Is this policy one that stays and pays nothing? end: endsFor's day; last: its last residual; due: the day its first was due
 *  (firstyear.js); wait: how long it is on time after a payment (rhythm.js). One that stopped well before the end had left. */
function unpaid(end, last, due, wait) {
  if (!end) return false;
  if (!last) return !!due && due >= end;
  const d = days(last, end); return d <= wait && d >= -62;
}
/** What to ask about: pols are the book's policies (aggregate.js), asOf the newest statement. */
function ask(pols, config, asOf) {
  const said = new Set(list(config).map(e => key(e.c, e.f))), by = new Map();
  for (const p of pols || []) { const f = LINE_KEY[p.family]; if (!f || f === 'ann' || !p.carrier || !p.lastResidual || p.hasChargeback || p.reenrolled || p.loss_type === 'rewrite') continue; const k = key(p.carrier, f); if (!by.has(k)) by.set(k, { carrier: p.carrier, f, l: [] }); by.get(k).l.push(p); }
  const out = [];
  for (const [k, g] of by) {
    if (said.has(k) || g.l.some(p => p.status !== 'No')) continue;   // answered, or one of them still pays
    const last = g.l.reduce((m, p) => (p.lastResidual > m ? p.lastResidual : m), ''), year = g.l.filter(p => days(p.lastResidual, last) <= 365), all = year.filter(p => days(p.lastResidual, last) <= TOGETHER);
    if (all.length < ENOUGH || all.length < year.length * SHARE || !asOf || days(last, asOf) <= 62) continue;
    out.push({ carrier: g.carrier, f: g.f, line: LINES[g.f], n: all.length, last, from: nextMonth(last), clients: new Set(all.map(p => p.client)).size });
  }
  return out.sort((a, b) => b.n - a.n || (a.carrier < b.carrier ? -1 : 1));
}
/** For the page: what is asked and what is said, with how many policies each is about. */
function build(pols, config, asOf) {
  const on = list(config).filter(e => !e.no).map(e => { const l = (pols || []).filter(p => p.unpaid && key(p.carrier, LINE_KEY[p.family]) === key(e.c, e.f)); return { carrier: e.c, f: e.f, line: LINES[e.f], from: e.from, n: l.length, clients: new Set(l.map(p => p.client)).size }; });
  return { ask: ask(pols, config, asOf), on, lines: LINES };
}
/** One answer: { carrier, f, do: 'end' (with from), 'no' (the money is owed), or 'ask' (take the answer back) }. Changes cfg. */
function change(cfg, o) {
  o = isObj(o) ? o : {}; const c = clean(o.carrier), f = String(o.f || ''), act = String(o.do || '');
  if (!norm(c)) throw new Error('Which carrier?');
  if (!Object.prototype.hasOwnProperty.call(LINES, f)) throw new Error('Which line of business?');
  const l = list(cfg).filter(e => key(e.c, e.f) !== key(c, f));
  if (act === 'end') { if (!MONTH_RE.test(String(o.from))) throw new Error('From which month on?'); l.push({ c, f, from: o.from }); }
  else if (act === 'no') l.push({ c, f, no: true });
  else if (act !== 'ask') throw new Error('unknown action');
  if (l.length > MAX) throw new Error(`At most ${MAX} lines.`);
  if (l.length) cfg.no_pay = l; else delete cfg.no_pay;
  return { no_pay: l.length };
}
// ---- Plans that never pay: for 2027 carriers ended first-year commissions on hundreds of Medicare Advantage plans, one plan at a time, and a
// statement never shows a sale that pays nothing. The client would read as gone: their old plan stops, and nothing comes in its place. But the
// agent logged the application as one that pays none (apps.js), so from the day it takes effect that is a plan of theirs, and the old one moved.
const MED = { ma: 'mapd', ms: 'orig', pdp: 'orig' };   // a Medicare Advantage plan, or a Supplement and a drug plan: not both
const NEAR = 150;             // days between the old plan's last payment and the new plan's first day
const nameFor = t => { const w = clean(t).replace(/[.,]+/g, ' ').trim().split(/\s+/), jr = w.length > 2 && /^(?:jr|sr|ii|iii|iv)$/i.test(w[w.length - 1]) ? ' ' + w.pop() : ''; return (w.length > 1 ? `${w[w.length - 1]}${jr}, ${w.slice(0, -1).join(' ')}` : w[0] || '').toUpperCase(); };
/** items: the applications (apps.js buildApps); pols: every policy of the book; today. Returns policies shaped like aggregate.js's own, `zero: true`. */
function sold(items, pols, today) {
  const by = new Map(), live = new Map();
  for (const p of pols || []) if (p.status === 'Yes' && LINE_KEY[p.family]) { const k = p.client + '|' + LINE_KEY[p.family], d = p.firstAdvance || p.firstResidual || ''; if (!live.has(k) || live.get(k) < d) live.set(k, d); }
  for (const it of items || []) {
    if (it.status !== 'none' || it.f === 'ann' || !it.effective || it.effective > today) continue;
    const client = it.client || nameFor(it.name); if (!client) continue;
    const was = by.get(client) || []; by.set(client, was.concat({ it, client })); }
  const out = [];
  for (const [client, l] of by) {
    l.sort((a, b) => (a.it.effective < b.it.effective ? 1 : a.it.effective > b.it.effective ? -1 : 0)); const has = new Set(), med = l.find(x => MED[x.it.f]);
    for (const { it } of l) {
      if (has.has(it.f) || MED[it.f] && MED[it.f] !== MED[med.it.f]) continue; has.add(it.f);   // the newest of each line; the plan before it is over
      const later = Object.keys(LINES).some(f => (f === it.f || MED[it.f] && MED[f]) && (live.get(client + '|' + f) || '') > it.effective && (f === it.f || MED[f] !== MED[it.f])); if (later) continue;   // a plan sold since then that pays
      const line = LINES[it.f]; out.push({ client, policy: `App ${it.id.slice(1)}`, carrier: it.carrier, product: line, family: line, advances: 0, residual: 0, chargebacks: 0, net: 0, status: 'No Residual', unpaid: true, zero: true, before: true, begins: it.effective, written: it.written || null,
        hasChargeback: false, firstAdvance: null, lastResidual: null, payments: 0, firstResidual: null, residualPayments: 0, lastChargeback: null, lastDate: null, lastAmt: 0, agents: '' });
    }
  }
  return out;
}
/** The old plans those took the place of, shaped like Plan changes' own items (switches.js applyMoves). */
function moves(zero, pols) {
  const items = [];
  for (const z of zero) for (const p of pols || []) {
    if (p.zero || p.client !== z.client || (p.loss_type !== 'lapse' && p.loss_type !== 'chargeback')) continue;
    const a = LINE_KEY[p.family], b = LINE_KEY[z.family], end = p.lastResidual || p.lastChargeback; if (!end || !(a === b || MED[a] && MED[b] && MED[a] !== MED[b]) || Math.abs(days(end, z.begins)) > NEAR) continue;
    items.push({ date: z.begins, ended: end, carrier_changed: norm(p.carrier) !== norm(z.carrier), from: { policy: p.policy, carrier: p.carrier, product: p.product, family: p.family }, to: { policy: z.policy, carrier: z.carrier, product: z.product, family: z.family } });
  }
  return { items };
}
const NoPay = { list, endsFor, unpaid, sold, moves, ask, build, change, LINES, LINE_KEY };
if (typeof module !== 'undefined' && module.exports) module.exports = NoPay; else globalThis.NoPay = NoPay;
