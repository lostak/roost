'use strict';
// ---- AEP / OEP season planner -------------------------------------------------------------
// Medicare's two selling seasons, read from your statements (the same file in Roost and HiStak; only
// where the targets are saved differs):
//   AEP  Annual Enrollment Period, Oct 15 - Dec 7. Plans take effect Jan 1.
//   OEP  Medicare Advantage Open Enrollment Period, Jan 1 - Mar 31. An MA member can switch MA plans once,
//        or go back to Original Medicare, so it's when last AEP's new members are most likely to leave.
// A policy counts toward the season its first initial commission lands in, up to two weeks past the
// deadline (applications written on the last days are paid on the statements after it). Medicare Advantage and
// Part D written in AEP start on January 1: first paid by December 31 they are AEP's, and by January 31 where the
// statements show that the carriers pay them when they start (opts.january, from plan.js fall_now).
// For each season: applications and initial commission (all lines, with the Medicare share), week by week
// so it can be paced against the same season a year earlier, by line and by carrier, how many were new
// clients, how many were charged back, and the members kept through it:
//   AEP: Medicare Advantage / Part D members paying residual going in whose residual is still coming in
//        February (known once mid-March's statements are in);
//   OEP: Medicare Advantage written in the AEP before it that wasn't charged back or dropped by the end
//        of April (known from May).
// Plus one call list for the season ahead: the Medicare Advantage and Part D members in force now
// (plans change every January, so each is due an annual review before AEP), marking the ones written in
// the latest AEP (the OEP check-in list).

const DAY = 864e5;
const GRACE_DAYS = 14;
const KINDS = ['AEP', 'OEP'];
const MEDICARE = new Set(['Medicare Advantage', 'Part D (PDP)']);
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const isoOf = t => new Date(t).toISOString().slice(0, 10);

function seasonWindow(kind, year, january) {
  kind = String(kind).toUpperCase(); year = Number(year);
  const start = kind === 'AEP' ? `${year}-10-15` : `${year}-01-01`;
  const end = kind === 'AEP' ? `${year}-12-07` : `${year}-03-31`;
  const countTo = isoOf(ms(end) + GRACE_DAYS * DAY);
  const days = Math.round((ms(countTo) - ms(start)) / DAY) + 1;
  // the Medicare plans' own last day to count, and the first one for the OEP after it
  const med = kind === 'AEP' ? (january ? `${year + 1}-01-31` : `${year}-12-31`) : countTo, medFrom = kind === 'OEP' && january ? `${year}-02-01` : start;
  const all = Math.max(days, Math.round((ms(med) - ms(start)) / DAY) + 1);
  return { key: kind.toLowerCase() + '-' + year, kind, year, label: kind + ' ' + year, start, end, count_to: countTo,
    medicare_from: medFrom, medicare_to: med, days: all, weeks: Math.ceil(all / 7) };
}
// Whether a policy is one of the season's.
const inSeason = (w, p) => { const d = p.firstAdvance, m = MEDICARE.has(p.family); return !!d && d >= (m ? w.medicare_from : w.start) && d <= (m ? w.medicare_to : w.count_to); };
// The season a policy was sold in, or null.
function seasonOfSale(p, january) {
  const y = Number(String((p && p.firstAdvance) || '').slice(0, 4));
  return y ? [seasonWindow('AEP', y - 1, january), seasonWindow('OEP', y, january), seasonWindow('AEP', y, january)].find(w => inSeason(w, p)) || null : null;
}
// The season a date falls in (its window plus the two weeks after), or null.
function seasonOf(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return null;
  const y = Number(date.slice(0, 4));
  for (const w of [seasonWindow('OEP', y), seasonWindow('AEP', y)]) if (date >= w.start && date <= w.count_to) return w;
  return null;
}

// Saved targets: { 'aep-2026': { apps: 40, commission: 15000 } }. Unknown keys, junk and zeros are dropped;
// at most 40 seasons are kept (the newest).
const KEY_RE = /^(aep|oep)-(\d{4})$/;
function sanitizeTarget(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
  const out = {};
  const apps = Number(t.apps), comm = Number(t.commission);
  if (t.apps != null && t.apps !== '' && isFinite(apps) && apps > 0 && apps <= 10000) out.apps = Math.round(apps);
  if (t.commission != null && t.commission !== '' && isFinite(comm) && comm > 0 && comm <= 1e7) out.commission = Math.round(comm);
  return Object.keys(out).length ? out : null;
}
function sanitizeTargets(o) {
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  const keys = Object.keys(o).filter(k => {
    const m = KEY_RE.exec(k); return m && Number(m[2]) >= 2000 && Number(m[2]) <= 2100;
  }).sort((a, b) => ms(seasonWindow(b.slice(0, 3), b.slice(4)).start) - ms(seasonWindow(a.slice(0, 3), a.slice(4)).start));
  for (const k of keys) {
    if (Object.keys(out).length >= 40) break;
    const t = sanitizeTarget(o[k]);
    if (t) out[k] = t;
  }
  return out;
}

function inForce(p, t0) {
  if (!MEDICARE.has(p.family) || p.hasChargeback || p.loss_type || p.passed) return false;
  if (p.status === 'Yes' || p.unpaid) return true;
  // Medicare Advantage written lately waits for January before its residual starts
  return p.status === 'No Residual' && !!p.firstAdvance && t0 - ms(p.firstAdvance) <= 456 * DAY;
}

function buildSeasons(pols, records, asOf, opts) {
  opts = opts || {};
  pols = pols || []; records = records || [];
  const dates = records.filter(r => r && r.date && !r.pending).map(r => r.date).sort();
  const out = { as_of: asOf || null, first_date: dates[0] || null, grace_days: GRACE_DAYS,
    list: [], members: [], targets: sanitizeTargets(opts.targets) };
  if (!dates.length || !asOf || asOf === '0000-00-00') return out;
  const first = dates[0], t0 = ms(asOf), january = !!opts.january;

  // the date each client first shows on your statements (to tell new clients from plan changes)
  const clientFirst = {};
  for (const p of pols) {
    const d = [p.firstAdvance, p.firstResidual].filter(Boolean).sort()[0];
    if (d && p.client && (!clientFirst[p.client] || d < clientFirst[p.client])) clientFirst[p.client] = d;
  }

  const y0 = Number(first.slice(0, 4)), y1 = Number(asOf.slice(0, 4)) + 1;
  for (let y = y1; y >= y0; y--) for (const kind of ['AEP', 'OEP']) {
    const w = seasonWindow(kind, y, january);
    if (w.medicare_to < first) continue;                       // before your first statement
    if (w.start > asOf && ms(w.start) - t0 > 300 * DAY) continue;   // only the next one of each kind
    const sold = pols.filter(p => inSeason(w, p))
      .sort((a, b) => (a.firstAdvance < b.firstAdvance ? -1 : a.firstAdvance > b.firstAdvance ? 1 : (a.client || '').localeCompare(b.client || '')));
    const wk = p => Math.min(w.weeks - 1, Math.floor((ms(p.firstAdvance) - ms(w.start)) / (7 * DAY)));
    const weekly = [], weeklyComm = [];
    for (let i = 0; i < w.weeks; i++) {
      if (ms(w.start) + i * 7 * DAY > t0) { weekly.push(null); weeklyComm.push(null); continue; }
      const upTo = sold.filter(p => wk(p) <= i);
      weekly.push(upTo.length);
      weeklyComm.push(round2(upTo.reduce((s, p) => s + (p.advances || 0), 0)));
    }
    const group = key => {
      const m = {};
      for (const p of sold) { const e = (m[p[key]] ||= { [key]: p[key], apps: 0, commission: 0 }); e.apps++; e.commission += p.advances || 0; }
      return Object.values(m).map(e => ({ ...e, commission: round2(e.commission) }))
        .sort((a, b) => b.apps - a.apps || b.commission - a.commission || String(a[key]).localeCompare(String(b[key])));
    };
    const clients = new Set(sold.map(p => p.client));
    const newClients = [...clients].filter(c => clientFirst[c] && clientFirst[c] >= w.start).length;
    const cb = sold.filter(p => p.hasChargeback);
    const s = {
      ...w,
      coverage: w.start > asOf ? 'none' : first > w.start ? 'partial' : 'full',
      through: asOf < w.medicare_to ? asOf : w.medicare_to,
      apps: sold.length,
      commission: round2(sold.reduce((t, p) => t + (p.advances || 0), 0)),
      medicare: sold.filter(p => MEDICARE.has(p.family)).length,
      clients: clients.size, new_clients: newClients,
      charged_back: cb.length, charged_back_dollars: round2(cb.reduce((t, p) => t + (p.chargebacks || 0), 0)),
      weekly, weekly_commission: weeklyComm,
      by_family: group('family'), by_carrier: group('carrier'),
      kept: keptThrough(w, pols, asOf, january),
      policies: sold.map(p => ({ client: p.client, policy: p.policy, carrier: p.carrier, product: p.product, family: p.family,
        written: p.firstAdvance, commission: round2(p.advances || 0), charged_back: !!p.hasChargeback,
        paying: p.status === 'Yes', new_client: !!(clientFirst[p.client] && clientFirst[p.client] >= w.start) })),
    };
    out.list.push(s);
  }

  // The Medicare members in force now: who to review before AEP (and, written in the latest AEP, check in with at OEP).
  const res12 = {};
  for (const r of records) if (r && r.date && !r.pending && ms(r.date) <= t0 && t0 - ms(r.date) < 365 * DAY)
    for (const it of (r.items || [])) if (it.policy && it.section === 'commission') res12[it.policy] = (res12[it.policy] || 0) + Number(it.payable || 0);
  const byClient = {};
  for (const p of pols) {
    if (!inForce(p, t0)) continue;
    const c = (byClient[p.client] ||= { client: p.client, policies: [], residual_12m: 0, since: null, aep: null });
    const ws = seasonOfSale(p, january);
    c.policies.push({ policy: p.policy, carrier: p.carrier, product: p.product, family: p.family, written: p.firstAdvance || null,
      season: ws ? ws.key : null });
    c.residual_12m += res12[p.policy] || 0;
    const since = [p.firstAdvance, p.firstResidual].filter(Boolean).sort()[0];
    if (since && (!c.since || since < c.since)) c.since = since;
    if (ws && ws.kind === 'AEP' && (!c.aep || ws.key > c.aep)) c.aep = ws.key;
  }
  out.members = Object.values(byClient).map(c => ({ ...c, residual_12m: round2(c.residual_12m),
    policies: c.policies.sort((a, b) => String(b.written || '').localeCompare(String(a.written || ''))) }))
    .sort((a, b) => b.residual_12m - a.residual_12m || String(a.client).localeCompare(String(b.client)));
  return out;
}

// Members kept through a season, once the statements show it (null until then).
function keptThrough(w, pols, asOf, january) {
  if (w.kind === 'AEP') {
    const knownAfter = `${w.year + 1}-03-15`, cutoff = `${w.year + 1}-02-01`;
    const base = pols.filter(p => MEDICARE.has(p.family) && p.firstResidual && p.firstResidual < w.start
      && p.lastResidual && ms(p.lastResidual) >= ms(w.start) - 120 * DAY);
    if (!base.length) return null;
    const known = asOf >= knownAfter;
    const lost = known ? base.filter(p => p.lastResidual < cutoff && !p.reenrolled && p.loss_type !== 'rewrite') : [];
    return { base: base.length, known, known_after: knownAfter, lost: known ? lost.length : null,
      kept: known ? base.length - lost.length : null, pct: known ? round2((base.length - lost.length) / base.length) : null,
      lost_list: lost.slice(0, 200).map(p => ({ client: p.client, policy: p.policy, carrier: p.carrier, family: p.family, last_residual: p.lastResidual })) };
  }
  const aep = seasonWindow('AEP', w.year - 1, january), knownAfter = `${w.year}-05-01`, end = `${w.year}-04-30`;
  const base = pols.filter(p => p.family === 'Medicare Advantage' && inSeason(aep, p));
  if (!base.length) return null;
  const known = asOf >= knownAfter;
  const gone = p => (p.hasChargeback && (!p.lastChargeback || p.lastChargeback <= `${w.year}-06-30`))
    || (p.status === 'No' && !p.reenrolled && p.loss_type !== 'rewrite' && (!p.lastResidual || p.lastResidual <= end));
  const lost = known ? base.filter(gone) : [];
  return { base: base.length, known, known_after: knownAfter, lost: known ? lost.length : null,
    kept: known ? base.length - lost.length : null, pct: known ? round2((base.length - lost.length) / base.length) : null,
    lost_list: lost.slice(0, 200).map(p => ({ client: p.client, policy: p.policy, carrier: p.carrier, family: p.family, last_residual: p.lastResidual || null })) };
}

module.exports = { buildSeasons, seasonWindow, seasonOf, seasonOfSale, sanitizeTargets, sanitizeTarget, GRACE_DAYS, KINDS };
