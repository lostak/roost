'use strict';
// ---- The most CMS allows on Medicare, against what each carrier pays you ------------------------
// The same file in Roost and HiStak. Medicare Advantage and Part D pay flat dollars per member, and every summer CMS
// sets the most a carrier may pay an agent for the next plan year: one amount for a new member, about half of it for
// each renewal year. Pay rates (rates.js) learns what a carrier pays you; this puts that beside the CMS amount:
//   rows    each carrier's new-member and renewal pay a year, as a share of the most allowed that year
//   raise   what your renewals should go up by when the next plan year's amounts start in January
//   old     once the year has turned: renewals still paid at last year's amount, and new members who were
// A carrier may pay less than the most allowed, and an agency may keep a part, so a low share isn't an error by
// itself. What stands out is a carrier whose share drops, or one that forgets January's raise.
//
// CMS_MAX: dollars a member a year, [new member, renewal]. From the CMS agent and broker compensation memos for each
// contract year. Add a year when CMS publishes it (May to July); nothing is guessed for a year that isn't here.
const CMS_MAX = {
  ma: {
    us:   { 2021: [539, 270], 2022: [573, 287], 2023: [601, 301], 2024: [611, 306], 2025: [626, 313], 2026: [694, 347], 2027: [725, 363] },
    ctpa: { 2021: [607, 304], 2022: [646, 323], 2023: [678, 339], 2024: [689, 345], 2025: [705, 353], 2026: [781, 391], 2027: [816, 408] },
    canj: { 2021: [672, 336], 2022: [715, 358], 2023: [750, 375], 2024: [762, 381], 2025: [780, 390], 2026: [864, 432], 2027: [902, 451] },
    prvi: { 2021: [370, 185], 2022: [394, 197], 2023: [411, 206], 2024: [418, 209], 2025: [428, 214], 2026: [474, 237], 2027: [495, 248] },
  },
  pdp: { 2021: [81, 41], 2022: [87, 44], 2023: [92, 46], 2024: [100, 50], 2025: [109, 55], 2026: [114, 57], 2027: [130, 65] },
};
const REGIONS = { us: 'most states', ctpa: 'Connecticut, Pennsylvania and DC', canj: 'California and New Jersey', prvi: 'Puerto Rico and the Virgin Islands' };
const LAST_YEAR = Math.max(...Object.keys(CMS_MAX.pdp).map(Number));
const LINE = { 'Medicare Advantage': 'ma', 'Part D (PDP)': 'pdp' };

const DAY = 864e5;
const ms = d => Date.parse(d + 'T00:00:00Z');
const round0 = n => { const f = n - Math.floor(n); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+n.toPrecision(15)) : Math.round(n)) + 0; };   // to a whole number: half rounds up (23 of 40 is 57.5%, which a double can hold as 57.4999...: 58), never -0
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const mid = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const near = (a, b, tol) => b > 0 && Math.abs(a - b) <= b * tol;
const perYear = cad => (cad <= 10 ? 52 : cad <= 20 ? 26 : cad <= 45 ? 12 : cad <= 120 ? 4 : cad <= 220 ? 2 : 1);

// The most a carrier may pay for a member that plan year, or null when CMS's amount for it isn't in the table.
function cmsMax(family, kind, year, region) {
  const line = LINE[family]; if (!line) return null;
  const t = line === 'pdp' ? CMS_MAX.pdp : CMS_MAX.ma[region || 'us'] || CMS_MAX.ma.us;
  const v = t[year]; return v ? v[kind === 'new' ? 0 : 1] : null;
}

// What a full year's new member pays: the middle of the upper group. A move between like plans pays about half (the
// renewal amount), so those are left out of the rate and counted on their own.
function fullRate(v) {
  const s = v.slice().sort((a, b) => a - b), top = s[Math.floor((s.length - 1) * 0.9)];
  const up = s.filter(x => x >= top * 0.8 && x <= top * 1.2), rate = mid(up);
  return { rate, n: up.length, half: s.filter(x => near(x, rate / 2, 0.08)).length };
}

// samples: one per policy per statement, from rates.js: { policy, client, carrier, family, kind: 'new'|'renewal', date, year, amt }
// cadOf:   policy -> days between its renewal payments. asOf: the newest statement's date.
// CMS-4214-P2 (Nov 25, 2026) proposes to end the limits from 2028. Comments until January 19, 2027; the final rule usually comes in
// spring: put its outcome here and in askbook.js (P28). Statements newer than `until` say nothing about it anymore.
const ENDING = { year: 2028, since: '2026-11-25', until: '2027-07-01' };
function buildCms(samples, cadOf, asOf) {
  const out = { as_of: asOf || null, plan_year: null, last_year: LAST_YEAR, region: 'us', region_label: REGIONS.us, caps: null, next: null,
    rows: [], raise: null, old: { count: 0, gap: 0, items: [] }, total: { rows: 0, full: 0, part: 0 } };
  if (!asOf || asOf === '0000-00-00') return out;
  const Y = Number(asOf.slice(0, 4)), md = asOf.slice(5);
  const mine = (samples || []).filter(s => s && LINE[s.family] && s.amt > 0 && s.date);
  // A year's renewals are read from February on: January's payment is often still for December.
  const G = {};
  const group = s => (G[s.carrier + '|' + s.family] ||= { carrier: s.carrier, family: s.family, new: {}, renewal: {}, last: {} });
  for (const s of mine) {
    const g = group(s);
    if (s.kind === 'new') { if (s.date.slice(5) >= '10-15' || s.date.slice(5) <= '01-31') (g.new[s.year] ||= []).push(s.amt); continue; }
    const cad = (cadOf || {})[s.policy]; if (!cad) continue;
    const a = { ...s, annual: s.amt * perYear(cad), cad };
    if (s.date.slice(5) >= '02-01') (g.renewal[s.year] ||= {})[s.policy] = a;      // samples come in date order: the year's newest stays
    if (!g.last[s.policy] || g.last[s.policy].date <= s.date) g.last[s.policy] = a;
  }
  const learned = {};   // key -> { new: {year: {rate, n, half}}, renewal: {year: {rate, n}} }
  for (const [key, g] of Object.entries(G)) {
    const L = (learned[key] = { new: {}, renewal: {} });
    for (const [y, v] of Object.entries(g.new)) { const f = fullRate(v); if (f.n >= 2) L.new[y] = f; }
    for (const [y, by] of Object.entries(g.renewal)) { const v = Object.values(by).map(a => a.annual); if (v.length >= 2) L.renewal[y] = { rate: mid(v), n: v.length }; }
  }
  // Where you sell: the region whose amounts your pay matches to the dollar; most states unless another matches more,
  // and twice or more (one match can be a share of the usual amount that happens to land there).
  const votes = Object.fromEntries(Object.keys(REGIONS).map(r => [r, 0]));
  for (const [key, L] of Object.entries(learned)) if (LINE[G[key].family] === 'ma')
    for (const kind of ['new', 'renewal']) for (const [y, f] of Object.entries(L[kind]))
      for (const r of Object.keys(REGIONS)) if (near(f.rate, cmsMax('Medicare Advantage', kind, y, r), 0.006)) votes[r]++;
  for (const r of Object.keys(REGIONS)) if (votes[r] >= 2 && votes[r] > votes[out.region]) out.region = r;
  out.region_label = REGIONS[out.region];
  const cap = (family, kind, y) => cmsMax(family, kind, y, out.region);
  const both = y => (y <= LAST_YEAR && CMS_MAX.pdp[y] ? { year: y, ma: CMS_MAX.ma[out.region][y], pdp: CMS_MAX.pdp[y] } : null);
  out.plan_year = md >= '10-15' ? Y + 1 : Y;
  out.caps = both(Y); out.next = md >= '07-01' ? both(Y + 1) : null;

  const T = ms(asOf);
  const raise = { from: null, year: null, count: 0, annual: 0, rows: [] };
  for (const key of Object.keys(G).sort()) {
    const g = G[key], L = learned[key];
    const part = kind => {
      const ys = Object.keys(L[kind]).map(Number).filter(y => cap(g.family, kind, y)).sort((a, b) => a - b);
      if (!ys.length) return null;
      const by = ys.map(y => { const m = cap(g.family, kind, y), f = L[kind][y];
        return { year: y, paid: round2(f.rate), max: m, share: round0(f.rate * 100 / m), n: f.n, ...(f.half ? { half: f.half } : {}) }; });
      return { ...by[by.length - 1], by_year: by };
    };
    const row = { carrier: g.carrier, family: g.family, new: part('new'), renewal: part('renewal') };
    // still paying: a renewal within two and a half of its own cycles
    const live = Object.values(g.last).filter(a => T - ms(a.date) <= Math.max(45, a.cad * 2.5) * DAY);
    row.members = live.length;
    if (row.new || row.renewal) out.rows.push(row);

    // January's raise: from the newest year learned to the next one, at the share this carrier pays you.
    const r = row.renewal;
    if (r && live.length) {
      const to = r.year + 1, m = cap(g.family, 'renewal', to), due = m && (to === Y || (to === Y + 1 && md >= '07-01'));
      if (due) {
        const each = (m - r.max) * Math.min(r.share, 100) / 100;
        const annual = round2(each * live.length);
        raise.rows.push({ carrier: g.carrier, family: g.family, count: live.length, each: round2(each), annual, from: r.max, to: m });
        raise.year = Math.max(raise.year || 0, to); raise.count += live.length; raise.annual = round2(raise.annual + annual);
      }
    }
    // Renewals this year still at last year's amount (from mid February, when January's is behind).
    const now = L.renewal[Y], was = L.renewal[Y - 1], c1 = cap(g.family, 'renewal', Y), c0 = cap(g.family, 'renewal', Y - 1);
    if (now && was && c1 && c0 && c1 > c0 && md >= '02-10' && near(now.rate, was.rate, 0.005)) {
      const share = Math.min(1, was.rate / c0), each = round2((c1 - c0) * share);
      const at = Object.values(g.renewal[Y]).filter(a => near(a.annual, was.rate, 0.005) && T - ms(a.date) <= Math.max(45, a.cad * 2.5) * DAY);
      if (at.length >= 2) out.old.items.push({ kind: 'renewal', carrier: g.carrier, family: g.family, year: Y, count: at.length, paid: round2(was.rate),
        expected: round2(was.rate + each), each, gap: round2(each * at.length), policies: at.map(a => a.policy).sort() });
    }
    // New members paid since January 1 at exactly last year's amount.
    const p0 = L.new[Y - 1], n1 = cap(g.family, 'new', Y), n0 = cap(g.family, 'new', Y - 1);
    if (p0 && n1 && n0 && n1 > n0) {
      const each = round2((n1 - n0) * Math.min(1, p0.rate / n0));
      const at = mine.filter(s => s.kind === 'new' && s.carrier === g.carrier && s.family === g.family && s.date >= Y + '-01-01' && s.date <= Y + '-03-31' && near(s.amt, p0.rate, 0.005));
      for (const s of at) out.old.items.push({ kind: 'new', carrier: g.carrier, family: g.family, year: Y, count: 1, client: s.client, policy: s.policy, date: s.date,
        paid: round2(s.amt), expected: round2(s.amt + each), each, gap: each, policies: [s.policy] });
    }
  }
  // A carrier already caught paying last year's amount is a check, not a raise still to come.
  const stuck = new Set(out.old.items.filter(i => i.kind === 'renewal').map(i => i.carrier + '|' + i.family));
  raise.rows = raise.rows.filter(r => !stuck.has(r.carrier + '|' + r.family)).sort((a, b) => b.annual - a.annual || a.carrier.localeCompare(b.carrier));
  raise.count = raise.rows.reduce((s, r) => s + r.count, 0); raise.annual = round2(raise.rows.reduce((s, r) => s + r.annual, 0));
  if (raise.rows.length && raise.annual > 0) { delete raise.from; out.raise = raise; }
  out.old.items.sort((a, b) => b.gap - a.gap || a.carrier.localeCompare(b.carrier));
  out.old.count = out.old.items.reduce((s, i) => s + i.count, 0);
  out.old.gap = round2(out.old.items.reduce((s, i) => s + i.gap, 0));
  out.rows.sort((a, b) => b.members - a.members || a.carrier.localeCompare(b.carrier) || a.family.localeCompare(b.family));
  // what rides on the limits CMS proposes to end: a year of renewals of the members paying now
  if (asOf >= ENDING.since && asOf < ENDING.until) { const live = out.rows.filter(r => r.members && r.renewal), sum = f => live.reduce((s, r) => s + f(r), 0);
    if (live.length) out.ending = { year: ENDING.year, members: sum(r => r.members), annual: round2(sum(r => r.members * r.renewal.paid)) }; }
  const parts = out.rows.flatMap(r => [r.new, r.renewal]).filter(Boolean);
  out.total = { rows: out.rows.length, full: parts.filter(p => p.share >= 98).length, part: parts.filter(p => p.share < 98).length };
  return out;
}

module.exports = { ENDING, buildCms, cmsMax, CMS_MAX, REGIONS, LAST_YEAR };
