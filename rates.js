'use strict';
// ---- Pay rates: each carrier's commission schedule, learned from your statements ---------------
// The same file in Roost and HiStak. Carriers pay by a schedule (a percent of premium on Med Supp, life
// and annuities; a flat dollar amount per member on Medicare Advantage and Part D, set each plan year)
// and change it from year to year without much notice. This reads every statement and learns, for each
// carrier and line of business:
//   new      what a new policy pays on its first statement (the initial commission or advance)
//   renewal  what each residual payment pays
// as a rate: the commission percent when the statements show one (or the payment over the premium when
// they show the premium), else the dollars paid. Each is learned per rate year (Medicare Advantage and
// Part D new business sold from Oct 15 counts toward the next plan year, the year it takes effect), so
// the page can show the schedule, flag a year where it moved, and list new business (and early renewals)
// paid under it. Carrier Check compares each policy with its own history; this compares each policy with
// what the carrier pays you on its others. On Medicare Advantage and Part D, cmsmax.js then puts your pay beside the
// most CMS allows for the plan year (out.cms).

const { buildCms } = require('./cmsmax.js');
const DAY = 864e5;
const FLAT = new Set(['Medicare Advantage', 'Part D (PDP)']);   // flat dollars per member (CMS), by plan year
const MIN_N = 3;          // payments a year needs before it sets the rate
const MIN_YOY = 4;        // ...and before a change from the year before counts
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const round1 = n => { const x = n * 10, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 10 + 0; };   // to a tenth: half rounds up (24.35 too, which a double can hold as 24.34999...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const num = v => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const quant = (a, q) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), i = (s.length - 1) * q, lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const [y, m, dd] = String(d).split('-').map(Number); return `${MON[m - 1]} ${dd}, ${y}`; };
const usd = n => '$' + round2(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const pctTxt = p => round1(p) + '%';
// The change from one rate to the next, in percent to a tenth, the same size up or down (the page shows it with an
// arrow). The rates are to the cent, so it works in whole cents and one division, whose half tenths round1 sees as
// halves: $600 -> $420.90 is down 29.85%, 29.9% (b / a - 1 reads -0.298500...04, and a cut read 29.8%).
const pctChange = (a, b) => { const A = Math.round(a * 100), B = Math.round(b * 100), p = A ? round1(Math.abs(B - A) * 100 / A) : 0; return B < A && p ? -p : p; };
function rateText(basis, v) { return basis === 'usd' ? usd(v) : pctTxt(v); }

// The year a payment's rate belongs to. Medicare Advantage and Part D new business sold in the AEP
// (Oct 15 on) takes effect in January and is paid at the next plan year's rate.
function rateYear(date, family, kind) {
  const y = Number(String(date).slice(0, 4));
  if (kind === 'new' && FLAT.has(family) && String(date).slice(5) >= '10-15') return y + 1;
  return y;
}
// A full-year Medicare enrollment (sold Oct 15 - Jan 31, effective Jan 1 or Feb 1). Enrollments that
// start later in the year are usually paid a prorated initial commission, so they don't set or break
// the flat-dollar schedule.
const fullYear = d => { const md = String(d).slice(5); return md >= '10-15' || md <= '01-31'; };
// Residual payments a year, from the days between payments.
const perYear = cad => (cad <= 10 ? 52 : cad <= 20 ? 26 : cad <= 45 ? 12 : cad <= 120 ? 4 : cad <= 220 ? 2 : 1);
const every = cad => (cad <= 10 ? 'a week' : cad <= 20 ? 'every two weeks' : cad <= 45 ? 'a month' : cad <= 120 ? 'a quarter' : cad <= 220 ? 'every six months' : 'a year');

/** Every payment as a sample: what a policy was paid on a statement, with its percent or premium. { samples, first: policy -> its
 *  sale, res: policy -> its residual by date, cadOf: policy -> the days between its payments }. contract.js reads them too. */
function readSamples(records, asOf, famOf) {
  const T = ms(asOf);
  // One sample per policy per statement: the payments added up, the rate from the biggest line.
  const first = {};   // policy -> its first statement with an advance (new business)
  const res = {};     // policy -> { date -> sample } (residual)
  for (const r of records || []) {
    if (!r || !r.date || r.pending || ms(r.date) > T) continue;
    const per = {};
    for (const it of (r.items || [])) {
      if (!it || !it.policy || it.product === 'MISC') continue;
      const kind = it.section === 'advances' ? 'new' : it.section === 'commission' ? 'renewal' : null;
      const pay = num(it.payable);
      if (!kind || !(pay > 0)) continue;
      const s = (per[kind + '|' + it.policy] ||= { kind, policy: it.policy, date: r.date, amt: 0, big: -Infinity,
        pct: null, prem: null, client: '', carrier: '', product: '' });
      s.amt += pay;
      if (it.client) s.client = it.client; if (it.carrier) s.carrier = it.carrier; if (it.product) s.product = it.product;
      if (pay > s.big) { s.big = pay; s.pct = num(it.comm_pct) > 0 ? num(it.comm_pct) : null; s.prem = num(it.premium) > 0 ? num(it.premium) : null; }
    }
    for (const s of Object.values(per)) {
      if (s.kind === 'new') { const f = first[s.policy]; if (!f || s.date < f.date) first[s.policy] = s; }
      else (res[s.policy] ||= {})[s.date] = s;
    }
  }

  // The rate on a sample: the percent shown, else what was paid over the premium, else dollars.
  const pctOf = s => (s.pct ? s.pct : s.prem ? s.amt / s.prem * 100 : null);
  const samples = [];
  for (const s of Object.values(first)) samples.push(s);
  const cadOf = {};
  for (const [pol, byDate] of Object.entries(res)) {
    const pays = Object.values(byDate).sort((a, b) => (a.date < b.date ? -1 : 1));
    const gaps = [];
    for (let i = Math.max(1, pays.length - 6); i < pays.length; i++) gaps.push((ms(pays[i].date) - ms(pays[i - 1].date)) / DAY);
    cadOf[pol] = gaps.length ? Math.max(7, Math.round(median(gaps))) : null;
    for (const s of pays) samples.push(s);
  }
  for (const s of samples) {
    s.carrier = s.carrier || 'Other'; s.family = famOf(s.product);
    s.year = rateYear(s.date, s.family, s.kind);
    s.rate_pct = pctOf(s); s.shown = !!s.pct;
  }
  return { samples, first, res, cadOf };
}

// records: dated statements (pending left out); asOf: the newest statement's date.
// opts.family(product) -> line of business; opts.skip: Set of policies Carrier Check already flags;
// opts.days: how far back to look for payments under the schedule (default 120).
function buildRates(records, asOf, opts) {
  opts = opts || {};
  const famOf = typeof opts.family === 'function' ? opts.family : () => 'Other';
  const skip = opts.skip instanceof Set ? opts.skip : new Set(opts.skip || []);
  const DAYS = opts.days || 120;
  const out = { as_of: asOf || null, days: DAYS, years: [], lines: [], changes: [], under: [], cms: buildCms([], {}, null),
    total: { lines: 0, carriers: 0, under_count: 0, under_gap: 0, changes: 0, cuts: 0, raises: 0, new_checked: 0, new_on_rate: 0 } };
  if (!asOf || asOf === '0000-00-00') return out;
  const T = ms(asOf);

  const { samples, first, res, cadOf } = readSamples(records, asOf, famOf);

  // Medicare Advantage and Part D against the most CMS allows (cmsmax.js)
  out.cms = buildCms(samples.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), cadOf, asOf);

  // Group by carrier + line + kind; the basis is percent when most payments carry one.
  const groups = {};
  for (const s of samples) (groups[s.carrier + '|' + s.family + '|' + s.kind] ||= []).push(s);
  const sched = {};   // key -> { basis, by_year: {year: {...}}, ... }
  for (const [key, list] of Object.entries(groups)) {
    const [carrier, family, kind] = key.split('|');
    const withPct = list.filter(s => s.rate_pct != null);
    const basis = withPct.length >= list.length * 0.6 && withPct.length >= 1 ? 'pct' : 'usd';
    const shown = basis === 'pct' && withPct.filter(s => s.shown).length >= withPct.length * 0.6;
    const use = basis === 'pct' ? withPct : list;
    const val = s => (basis === 'pct' ? s.rate_pct : s.amt);
    const byYear = {};
    for (const s of use) (byYear[s.year] ||= []).push(s);
    const years = {};
    for (const [y, ys] of Object.entries(byYear)) {
      // flat-dollar new business: the full-year enrollments set the rate when there are enough of them
      let set = ys;
      if (kind === 'new' && basis === 'usd' && FLAT.has(family)) { const fy = ys.filter(s => fullYear(s.date)); if (fy.length >= MIN_N) set = fy; }
      const v = set.map(val);
      years[y] = { year: Number(y), n: ys.length, rate: round2(median(v)),
        lo: round2(quant(v, 0.25)), hi: round2(quant(v, 0.75)), policies: new Set(ys.map(s => s.policy)).size };
    }
    let cad = null;
    if (kind === 'renewal') { const c = [...new Set(use.map(s => s.policy))].map(p => cadOf[p]).filter(Boolean); cad = c.length ? Math.round(median(c)) : null; }
    sched[key] = { carrier, family, kind, basis, shown, years, cad, n: use.length, policies: new Set(use.map(s => s.policy)).size,
      last: use.reduce((m, s) => (s.date > m ? s.date : m), '') };
  }

  // The rate in force for a year: that year's when it has enough payments, else the closest year before.
  const rateFor = (sc, year) => {
    const ys = Object.values(sc.years).filter(y => y.n >= MIN_N && y.year <= year).sort((a, b) => b.year - a.year);
    return ys[0] || null;
  };
  const noun = (family, kind) => (kind === 'new' ? 'new ' : 'renewal ') + family;
  const yearLbl = (sc, y) => (sc.kind === 'new' && FLAT.has(sc.family) ? `the ${y} plan year` : String(y));

  // Lines: one row per carrier + line, with its new-business and renewal schedule.
  const lines = {}, allYears = new Set();
  for (const sc of Object.values(sched)) {
    const yrs = Object.values(sc.years).sort((a, b) => a.year - b.year);
    const cur = rateFor(sc, Infinity);
    if (!cur) continue;
    yrs.forEach(y => allYears.add(y.year));
    // the newest change from one year to the next, both with enough payments
    let change = null;
    const solid = yrs.filter(y => y.n >= MIN_YOY);
    for (let i = solid.length - 1; i > 0 && !change; i--) {
      const a = solid[i - 1], b = solid[i];
      if (b.year - a.year !== 1 || !(a.rate > 0)) continue;
      const d = b.rate - a.rate, rel = d / a.rate;
      // big enough, and the middle half of one year's payments clear of the other's (not just a different mix)
      const moved = sc.basis === 'pct' && sc.shown ? Math.abs(d) >= 0.5 && Math.abs(rel) >= 0.03
        : sc.basis === 'usd' && FLAT.has(sc.family) ? Math.abs(rel) >= 0.02 && Math.abs(d) >= 5
        : Math.abs(rel) >= 0.08 && (sc.basis === 'pct' || Math.abs(d) >= 5);
      if (!moved || !(b.lo > a.hi || b.hi < a.lo)) continue;
      const dir = d > 0 ? 'up' : 'down';
      const mix = sc.basis === 'usd' && !FLAT.has(sc.family);
      const what = sc.basis === 'pct' ? (sc.shown ? 'pays' : 'paid about') : FLAT.has(sc.family) ? 'paid' : 'paid a typical';
      const unit = sc.kind === 'new' ? (sc.basis === 'pct' ? ' of premium' : ' a policy') : (sc.basis === 'pct' ? ' of premium' : ' a payment');
      change = { carrier: sc.carrier, family: sc.family, kind: sc.kind, basis: sc.basis, from_year: a.year, to_year: b.year,
        from: a.rate, to: b.rate, delta: round2(d), pct: pctChange(a.rate, b.rate), dir, n: b.n,
        why: `${sc.carrier} ${what} ${rateText(sc.basis, b.rate)}${unit} on ${noun(sc.family, sc.kind)} for ${yearLbl(sc, b.year)}, `
          + `${dir === 'up' ? 'up' : 'down'} from ${rateText(sc.basis, a.rate)} for ${yearLbl(sc, a.year)}`
          + (mix ? ' (could be the premiums you wrote rather than a new schedule).' : '.') };
    }
    const row = (lines[sc.carrier + '|' + sc.family] ||= { key: sc.carrier + '|' + sc.family, carrier: sc.carrier, family: sc.family,
      flat: FLAT.has(sc.family), new: null, renewal: null, policies: 0, last: '' });
    const part = { basis: sc.basis, shown: sc.shown, rate: cur.rate, year: cur.year, lo: cur.lo, hi: cur.hi, n: cur.n, total: sc.n,
      by_year: yrs.map(y => ({ year: y.year, rate: y.rate, n: y.n, lo: y.lo, hi: y.hi })), change };
    if (sc.kind === 'renewal' && sc.cad) {
      part.cadence = sc.cad; part.every = every(sc.cad);
      if (sc.basis === 'usd') part.annual = round2(cur.rate * perYear(sc.cad));
    }
    row[sc.kind] = part;
    row.policies = Math.max(row.policies, sc.policies);
    if (sc.last > row.last) row.last = sc.last;
    if (change) out.changes.push(change);
  }
  out.lines = Object.values(lines).sort((a, b) => a.carrier.localeCompare(b.carrier) || a.family.localeCompare(b.family));
  out.years = [...allYears].sort((a, b) => a - b);
  out.changes.sort((a, b) => b.to_year - a.to_year || Math.abs(b.pct) - Math.abs(a.pct));

  // Paid under the schedule, in the last DAYS days:
  //  - new business: a new policy's first payment under what the carrier pays on its other new policies of
  //    that line in the same year (flat-dollar Medicare lines: full-year enrollments only);
  //  - renewal: a percent-of-premium residual on a policy written in the last two years paying under the
  //    carrier's renewal rate (older policies can be on a later, lower renewal year). Policies Carrier
  //    Check already flags are left to it.
  const from = T - DAYS * DAY;
  for (const s of samples) {
    if (ms(s.date) < from) continue;
    const sc = sched[s.carrier + '|' + s.family + '|' + s.kind]; if (!sc) continue;
    if (s.kind === 'renewal') {
      if (sc.basis !== 'pct' || skip.has(s.policy)) continue;
      const f = first[s.policy];
      if (!f || T - ms(f.date) > 730 * DAY) continue;
      const lastPay = Object.keys(res[s.policy] || {}).sort().pop();
      if (s.date !== lastPay) continue;                         // the policy's latest payment only
    } else if (sc.basis === 'usd' && FLAT.has(s.family) && !fullYear(s.date)) continue;
    else if (sc.basis === 'usd' && !FLAT.has(s.family)) continue;  // dollars on a premium line: the premium explains it
    const ref = rateFor(sc, s.year); if (!ref) continue;
    const own = sc.basis === 'pct' ? s.rate_pct : s.amt;
    if (own == null) continue;
    if (s.kind === 'new') out.total.new_checked++;
    const tight = sc.basis === 'pct' && s.shown ? 0.9 : 0.8;
    if (!(own < ref.rate * tight)) { if (s.kind === 'new') out.total.new_on_rate++; continue; }
    const expected = sc.basis === 'pct' ? (s.prem ? s.prem * ref.rate / 100 : s.amt * ref.rate / own) : ref.rate;
    const gap = expected - s.amt;
    if (!(gap >= 5)) { if (s.kind === 'new') out.total.new_on_rate++; continue; }
    const y = ref.year === s.year ? yearLbl(sc, s.year) : `${yearLbl(sc, ref.year)} (the latest with enough payments)`;
    const theirs = `${s.carrier} pays you ${rateText(sc.basis, ref.rate)}${sc.basis === 'pct' ? ' of premium' : ''} on ${noun(s.family, s.kind)} in ${y}, from ${ref.n} ${s.kind === 'new' ? (ref.n === 1 ? 'new policy' : 'new policies') : 'payments'}`;
    const paidTxt = sc.basis === 'pct'
      ? `Paid ${pctTxt(own)}${s.prem ? ' of the ' + usd(s.prem) + ' premium' : ''} (${usd(s.amt)}) on ${day(s.date)}`
      : `Paid ${usd(s.amt)} on ${day(s.date)}`;
    const ask = s.kind === 'new'
      ? (FLAT.has(s.family) ? ' Ask whether it was paid as a plan change or a prorated enrollment.' : ' Ask whether it was paid as a replacement, at a lower level, or for an older issue age.')
      : ' Ask whether it moved to a lower renewal year early.';
    out.under.push({ kind: s.kind, date: s.date, client: s.client, policy: s.policy, carrier: s.carrier, family: s.family, product: s.product,
      basis: sc.basis, rate_paid: sc.basis === 'pct' ? round2(own) : round2(s.amt), rate: ref.rate, premium: s.prem,
      paid: round2(s.amt), expected: round2(expected), gap: round2(gap), why: `${paidTxt}; ${theirs}.${ask}` });
  }
  out.under.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.gap - a.gap));
  out.total.lines = out.lines.length;
  out.total.carriers = new Set(out.lines.map(l => l.carrier)).size;
  out.total.under_count = out.under.length;
  out.total.under_gap = round2(out.under.reduce((s, u) => s + u.gap, 0));
  out.total.changes = out.changes.length;
  out.total.cuts = out.changes.filter(c => c.dir === 'down').length;
  out.total.raises = out.changes.filter(c => c.dir === 'up').length;
  return out;
}

module.exports = { buildRates, readSamples, rateYear, rateText, FLAT };
