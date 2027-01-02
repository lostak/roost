'use strict';
// Follow-ups: the agent's call list, built from what the statements already say.
//
//   ma_window   New Medicare Advantage or Part D in the plan's first three months (cbwatch.js). A drop here
//               reverses the whole initial commission, so a check-in call protects real money.
//   chargeback  A recent chargeback with no replacement policy found (a true loss, not a rewrite).
//               Worth finding out what happened; a rewrite earns a fresh commission.
//   lapse       Residual that stopped recently with no replacement policy. Save it or replace it.
//   cross_sell  A client with an active policy and an obvious missing line (e.g. Medicare, no dental).
//
// Each item gets a short opaque id (a hash of kind + client + policy, so no name or policy number sits in
// the saved state). The agent marks items done or snoozes them; that state lives in Roost's own settings
// (config.json profile.followups on the desktop, the phone's saved settings in Roost Mobile / Android) and
// is applied here. Same rules as HiStak's follow-ups. Pure functions, no I/O, no Node modules (the phone
// builds run this file in the browser).

const { checkedIn } = require('./newclients.js');
const { rapidEnd } = require('./cbwatch.js');

const RECENT_CB_DAYS = 120;     // chargebacks newer than this are still worth a call
const RECENT_STOP_DAYS = 180;   // residual that stopped within ~6 months of the latest statement
const MAX_ITEMS = 400;
const MAX_STATE = 1500;
const ID_RE = /^[a-f0-9]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KIND_ORDER = { ma_window: 0, chargeback: 1, lapse: 2, cross_sell: 3 };

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const dayMs = 86400000;
const gap = (from, to) => (from && to) ? Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / dayMs) : null;
const addDays = (iso, d) => new Date(Date.parse(iso + 'T00:00:00Z') + d * dayMs).toISOString().slice(0, 10);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
// 48-bit id from two independent 32-bit FNV-1a hashes (24 + 24 bits), as 12 hex digits. The same on the
// desktop and the phone, so a call marked done on one stays done on the other after a sync.
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const fuId = (kind, client, policy) => {
  const s = kind + '|' + (client || '') + '|' + (policy || '');
  return hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9));
};

// Rough yearly value of a residual stream: average payment x how often it paid (weekly or monthly
// statements both work); a single payment is assumed monthly.
function annualResidual(p) {
  const n = p.residualPayments || 0;
  if (!(p.residual > 0) || !n) return 0;
  const avg = p.residual / n;
  const span = gap(p.firstResidual, p.lastResidual);
  const perYear = (n > 1 && span > 0) ? Math.min(52, Math.max(1, 365 / (span / (n - 1)))) : p.every ? 365 / p.every : 12;
  return round2(avg * perYear);
}

/** Status of one item given the saved state: 'done' | 'snoozed' | 'open'. */
function statusOf(entry, today) {
  if (!entry || typeof entry !== 'object') return 'open';
  if (entry.s === 'done') return 'done';
  if (entry.s === 'snooze' && entry.until && entry.until > today) return 'snoozed';
  return 'open';
}

/**
 * pols: policy lifecycle rows from aggregate.buildSummary (client, policy, carrier, product, family,
 *   advances, residual, chargebacks, status, loss_type, reenrolled, firstAdvance, firstResidual,
 *   lastResidual, residualPayments, lastChargeback).
 * clientList: aggregate's client rows (client, net, active, families, cross_sell).
 * checkins: the New clients log (newclients.js). latestDate: newest statement date (ISO). state: config.followups. today: ISO date (defaults to now).
 */
function buildFollowups({ pols = [], clientList = [], latestDate, state, today, checkins } = {}) {
  today = DATE_RE.test(today || '') ? today : todayISO();
  const st = sanitizeState(state);
  const since = d => gap(d, latestDate);
  // the 90-day window runs on today's date: counted from the newest statement it would show days that are already gone
  const asOfNow = latestDate && latestDate > today ? latestDate : today;
  const items = [];
  const base = (kind, p) => ({ id: fuId(kind, p.client, p.policy), kind, client: p.client, policy: p.policy || '',
    carrier: p.carrier || '', product: p.product || '', family: p.family || '' });

  for (const p of pols) {
    if (!p.client) continue;
    const until = p.advances > 0 && !p.hasChargeback ? rapidEnd(p.family, p.firstAdvance) : null;   // three months from the plan's start: for a fall sale, from January 1
    if (until) {
      const left = gap(asOfNow, until);
      if (left != null && left >= 0 && p.firstAdvance <= asOfNow && !checkedIn(checkins, p.client, today))   // reached lately on New clients: not twice
        items.push({ ...base('ma_window', p), amount: round2(p.advances + (p.part ? p.chargebacks : 0)), date: p.firstAdvance,
          due: until, days_left: left });
    }
    if (p.loss_type === 'chargeback') {
      const when = p.lastChargeback || p.firstAdvance;
      const d = since(when);
      if (d != null && d <= RECENT_CB_DAYS)
        items.push({ ...base('chargeback', p), amount: round2(Math.abs(Math.min(0, p.chargebacks))), date: when });
    }
    if (p.loss_type === 'lapse' && !p.reenrolled && p.lastResidual) {
      const d = since(p.missedOn || p.lastResidual);   // a carrier that pays by the quarter or the year: from the day the next one was due
      if (d != null && d <= RECENT_STOP_DAYS)
        items.push({ ...base('lapse', p), amount: annualResidual(p), date: p.lastResidual });
    }
  }
  for (const c of clientList) {
    if (!c.cross_sell || !(c.active > 0)) continue;
    items.push({ id: fuId('cross_sell', c.client, ''), kind: 'cross_sell', client: c.client, policy: '', carrier: '',
      product: '', family: (c.families || []).join(', '), amount: null, missing: c.cross_sell, client_net: round2(c.net || 0) });
  }

  items.sort((a, b) => (KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    || (a.kind === 'ma_window' ? a.days_left - b.days_left : 0)
    || (a.kind === 'chargeback' ? (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) : 0)
    || (a.kind === 'cross_sell' ? b.client_net - a.client_net : (b.amount || 0) - (a.amount || 0))
    || (a.client < b.client ? -1 : a.client > b.client ? 1 : 0));

  const list = items.slice(0, MAX_ITEMS).map(it => {
    const e = st[it.id], status = statusOf(e, today);
    return { ...it, status, done_at: status === 'done' ? (e.at || null) : null, until: status === 'snoozed' ? e.until : null };
  });
  // state: the saved marks, so the page can merge in what this browser marked since
  return { as_of: latestDate || null, today, items: list, counts: countFollowups(list, today), state: st };
}

function countFollowups(items, today) {
  const weekAgo = addDays(today, -7);
  const c = { open: 0, urgent: 0, at_stake: 0, done: 0, done_week: 0, snoozed: 0, by_kind: { ma_window: 0, chargeback: 0, lapse: 0, cross_sell: 0 } };
  for (const it of items) {
    if (it.status === 'done') { c.done++; if (it.done_at && it.done_at >= weekAgo) c.done_week++; continue; }
    if (it.status === 'snoozed') { c.snoozed++; continue; }
    c.open++; c.by_kind[it.kind] = (c.by_kind[it.kind] || 0) + 1;
    if (it.kind !== 'cross_sell') { c.urgent++; c.at_stake += it.amount || 0; }
  }
  c.at_stake = round2(c.at_stake);
  return c;
}

/**
 * Apply one action from the agent to the saved state (returns a new object; throws on bad input).
 * action: 'done' | 'snooze' (days 1..90, default 14) | 'reopen'.
 */
function applyAction(state, o, today) {
  today = DATE_RE.test(today || '') ? today : todayISO();
  const next = {};
  if (state && typeof state === 'object')
    for (const [k, v] of Object.entries(state)) if (ID_RE.test(k) && v && typeof v === 'object') next[k] = v;
  const id = String((o && o.id) || '');
  if (!ID_RE.test(id)) throw new Error('invalid follow-up id');
  const action = String((o && o.action) || '');
  if (action === 'done') next[id] = { s: 'done', at: today };
  else if (action === 'snooze') {
    const days = o.days == null ? 14 : Number(o.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error('snooze days must be 1-90');
    next[id] = { s: 'snooze', until: addDays(today, days), at: today };
  } else if (action === 'reopen') next[id] = { s: 'open', at: today };   // explicit, so merged copies agree
  else throw new Error('unknown action');
  // keep the newest entries if an account piles up thousands over the years
  const keys = Object.keys(next);
  if (keys.length > MAX_STATE)
    keys.sort((a, b) => String(next[a].at || '').localeCompare(String(next[b].at || '')))
      .slice(0, keys.length - MAX_STATE).forEach(k => { if (k !== id) delete next[k]; });
  return { state: next, entry: next[id] || null, status: statusOf(next[id], today) };
}

// Keep only well-formed marks (12-hex ids; done / snooze / open with ISO dates), the newest MAX_STATE of them.
// What /api/profile saves, on the desktop and in the phone builds.
function sanitizeState(state) {
  const out = {};
  if (!state || typeof state !== 'object' || Array.isArray(state)) return out;
  for (const [k, v] of Object.entries(state)) {
    if (!ID_RE.test(k) || !v || typeof v !== 'object') continue;
    const s = v.s === 'done' || v.s === 'snooze' || v.s === 'open' ? v.s : null;
    if (!s) continue;
    const e = { s };
    if (DATE_RE.test(String(v.at || ''))) e.at = String(v.at);
    if (s === 'snooze') { if (!DATE_RE.test(String(v.until || ''))) continue; e.until = String(v.until); }
    out[k] = e;
  }
  const keys = Object.keys(out);
  if (keys.length > MAX_STATE)
    keys.sort((a, b) => String(out[a].at || '').localeCompare(String(out[b].at || '')))
      .slice(0, keys.length - MAX_STATE).forEach(k => delete out[k]);
  return out;
}

module.exports = { buildFollowups, applyAction, countFollowups, statusOf, annualResidual, fuId, sanitizeState,
  RECENT_CB_DAYS, RECENT_STOP_DAYS, KIND_ORDER };
