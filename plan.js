// ---- Income planner: what next year pays if you write this many policies a month -------------------------------
// The same file in Roost and HiStak; only where the saved scenarios live differs (Roost: the profile in config.json /
// the phone's own store; HiStak: the account's settings). It runs on the server (the book's figures, in the summary
// as DATA.plan) and in the page (the projection, redrawn as the agent types), so it has no Node modules and no I/O.
//
// From the statements, for each line of business (Medicare Advantage, Part D, Medicare Supplement, dental / vision,
// hospital, life, annuity):
//   first    what a new policy pays in its first year (the advance or initial commission), and how many get one
//   monthly  what an in-force policy pays in residual a month, and how many months after the first pay it starts
//   keep     how many of the policies paying residual are still paying a year on (your own persistency)
//   cb       how many new policies are charged back, how much of the first-year pay goes back and when
//   pace     how many new policies a month you wrote in the last 12 months (Medicare Advantage and Part D: off, in a month
//            outside AEP, and base.aep, how many times as many in October to December)
//   extra    what comes without a policy (bonuses, less fees) a month, over the last 12 months
//   book     the residual your book in force pays a month now, and policies sold but not yet paying residual
// A figure with too few of your own policies behind it falls back to a typical one, and says so; the agent can put in
// their own pay for a line. project() then lays out the next 12 or 24 months: the book's residual (falling at your
// own persistency), the first-year pay on what you write (Medicare Advantage and Part D sold Oct-Dec pays in January,
// when it takes effect, or at once where your statements show that: base.fall_now), the residual it starts, and the chargebacks to expect; the year's total, and how far that
// gets you toward the year's goal (with how many more a month of each line would close the gap).
//
// Saved state: { s: [ { id: 's1', name, n: { ma: 4, ms: 2, ... }, aep: 1-12, months: 12|24,
//   pay?: { ma: { first?, monthly? } }, goal? } ] }. No client data in it.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IncomePlan = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 864e5, MONTH_DAYS = 30.4375;
  const MIN_N = 3;                 // policies a figure needs before it comes from the book
  const MIN_EXPOSURE = 24;         // policy-months of residual before persistency comes from the book
  const NEW_AFTER_DAYS = 60;       // a policy first seen this long after the first statement counts as new business
  const ACTIVE_DAYS = 100;         // residual paid this recently: in force (longer for policies paid less often)
  const MATURE_DAYS = 180;         // a new policy this old has had its chance to be charged back
  const MAX_SCEN = 12, NAME_MAX = 40, MAX_N = 500, MAX_FIRST = 100000, MAX_MONTHLY = 10000, MAX_GOAL = 1e7;
  const MAX_AEP = 12;              // times as many Medicare Advantage and Part D in October to December
  const HORIZONS = [12, 24], FURTHEST = 120;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const FAMS = [
    { k: 'ma', family: 'Medicare Advantage', label: 'Medicare Advantage', short: 'MA', flat: true },
    { k: 'pdp', family: 'Part D (PDP)', label: 'Part D', short: 'PDP', flat: true },
    { k: 'ms', family: 'Med Supp', label: 'Medicare Supplement', short: 'Med Supp' },
    { k: 'dv', family: 'Dental / Vision', label: 'Dental / vision', short: 'DVH' },
    { k: 'hs', family: 'Hospital / Supplemental', label: 'Hospital / supplemental', short: 'Hospital' },
    { k: 'life', family: 'Life / Final Expense', label: 'Life / final expense', short: 'Life' },
    { k: 'ann', family: 'Annuity', label: 'Annuity', short: 'Annuity' },
  ];
  // Policies of a line the plans' names don't tell: their residual is in the book, but nobody plans to write "other".
  const REST = { k: 'other', family: 'Other', label: 'Other lines', short: 'Other' };
  const BY_FAMILY = {}; for (const f of FAMS) BY_FAMILY[f.family] = f;
  const KEYS = FAMS.map(f => f.k);
  // Typical figures for a line the book can't speak for yet (a new agent, a line not sold before). Round numbers in
  // the range carriers pay; the page says which figures are these and asks for the agent's own schedule.
  //   adv: share of new policies with first-year pay; first: $ a policy; monthly: residual $ a month;
  //   lag: months from first pay to residual; keep: share still paying a year on;
  //   cb: share charged back; cbFrac: share of the first-year pay clawed back; cbLag: months after first pay.
  const TYPICAL = {
    ma: { adv: 1, first: 600, monthly: 26, lag: 12, keep: 0.85, cb: 0.12, cbFrac: 1, cbLag: 4 },
    pdp: { adv: 1, first: 100, monthly: 4, lag: 12, keep: 0.85, cb: 0.1, cbFrac: 1, cbLag: 4 },
    ms: { adv: 0, first: 0, monthly: 28, lag: 0, keep: 0.88, cb: 0.03, cbFrac: 1, cbLag: 3 },
    dv: { adv: 0, first: 0, monthly: 5, lag: 0, keep: 0.75, cb: 0.05, cbFrac: 1, cbLag: 3 },
    hs: { adv: 0, first: 0, monthly: 8, lag: 0, keep: 0.8, cb: 0.05, cbFrac: 1, cbLag: 3 },
    life: { adv: 1, first: 500, monthly: 3, lag: 9, keep: 0.85, cb: 0.15, cbFrac: 0.8, cbLag: 5 },
    ann: { adv: 1, first: 2500, monthly: 0, lag: 12, keep: 0.95, cb: 0.02, cbFrac: 1, cbLag: 6 },
    other: { adv: 0, first: 0, monthly: 0, lag: 0, keep: 0.85, cb: 0, cbFrac: 1, cbLag: 3 },
  };

  const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
  const round1 = n => { const x = n * 10, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 10 + 0; };   // to a tenth: half rounds up (24.35 too, which a double can hold as 24.34999...), never -0
  const round0 = n => { const f = n - Math.floor(n); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+n.toPrecision(15)) : Math.round(n)) + 0; };   // to a whole number: half rounds up (23 of 40 is 57.5%, which a double can hold as 57.4999...: 58), never -0
  const num = v => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
  const ms = d => Date.parse(d + 'T00:00:00Z');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const monthsBetween = (a, b) => (ms(b) - ms(a)) / DAY / MONTH_DAYS;
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s));
  const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
  const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  // Months as 'YYYY-MM' and an index (months since year 0) for arithmetic.
  const ymIdx = ym => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
  const idxYm = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
  const ymLabel = ym => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  const usd0 = n => (n < 0 ? '-' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
  const pct0 = p => round0(p * 100) + '%';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // ---- the book's figures ----------------------------------------------------------------------------------------
  // records: dated statements (pending ones left out); asOf: the newest statement's date.
  // opts.family(product) -> line of business; opts.today; opts.moved: policies that moved to a new plan or were
  // rewritten (aggregate's loss_type 'rewrite'), so their stop or chargeback isn't a loss; opts.state: saved scenarios;
  // opts.residualFrom(carrier, product, first pay) -> the January a Medicare Advantage or Part D plan starts to renew (firstyear.js).
  function buildPlan(records, asOf, opts) {
    opts = opts || {};
    const famOf = typeof opts.family === 'function' ? opts.family : () => 'Other';
    const moved = opts.moved instanceof Set ? opts.moved : new Set(opts.moved || []);
    const today = validDate(opts.today) ? opts.today : todayISO();
    const startIdx = ymIdx(today.slice(0, 7)) + 1;                  // the plan starts next month
    const out = { as_of: asOf && asOf !== '0000-00-00' ? asOf : null, today, start: idxYm(startIdx), book_start: null,
      fams: [], rest: null, book: { monthly: 0, in_force: 0, pipeline: 0 }, pace: { n: {}, months: 0, total: 0 }, has_book: false,
      scenarios: sanitizeState(opts.state).s, typical: TYPICAL, max_scenarios: MAX_SCEN };

    // One row per policy: its line, what it was paid and when.
    const pol = {}, odd = [];
    let first = null;
    for (const r of records || []) {
      if (!r || !r.date || r.pending || !validDate(r.date)) continue;
      if (out.as_of && r.date > out.as_of) continue;
      if (!first || r.date < first) first = r.date;
      for (const it of (r.items || [])) {
        if (it && (!it.policy || it.product === 'MISC') && num(it.payable)) odd.push([r.date, num(it.payable)]);
        if (!it || !it.policy || it.product === 'MISC') continue;
        const pay = num(it.payable);
        if (!pay) continue;
        const p = (pol[it.policy] ||= { policy: it.policy, product: '', adv: 0, firstAdv: null, cb: 0, firstCb: null, res: {}, start: r.date });
        if (it.product) p.product = it.product;
        if (it.carrier) p.carrier = it.carrier;
        if (r.date < p.start) p.start = r.date;
        if (it.section === 'advances' && pay > 0) { p.adv += pay; if (!p.firstAdv || r.date < p.firstAdv) p.firstAdv = r.date; }
        else if (it.section === 'commission' && pay > 0) p.res[r.date] = (p.res[r.date] || 0) + pay;
        else if (it.section === 'chargebacks' && pay < 0) { p.cb += pay; if (!p.firstCb || r.date < p.firstCb) p.firstCb = r.date; }
      }
    }
    out.book_start = first;
    const fams = { [REST.k]: { pols: [] } };
    for (const f of FAMS) fams[f.k] = { pols: [] };
    for (const p of Object.values(pol)) {
      if (p.cb < 0 && opts.parts && opts.parts.has(p.policy)) { p.adv = Math.max(0, p.adv + p.cb); p.cb = 0; }   // only a part went back (cbwatch.js): a smaller first payment, not a client lost
      const f = BY_FAMILY[famOf(p.product)] || REST;
      const dates = Object.keys(p.res).sort();
      p.resDates = dates; p.firstRes = dates[0] || null; p.lastRes = dates[dates.length - 1] || null;
      p.moved = moved.has(p.policy);
      p.renews = f.flat && p.firstAdv && opts.residualFrom ? opts.residualFrom(p.carrier, p.product, p.firstAdv) : null;
      if (opts.ended && !p.firstRes && p.renews && opts.ended(p.carrier, famOf(p.product)) && p.renews >= opts.ended(p.carrier, famOf(p.product))) p.never = true;   // the carrier ended commissions on that line
      const end = opts.ended && p.lastRes ? opts.ended(p.carrier, famOf(p.product)) : null; if (end && Math.abs(ms(end) - ms(p.lastRes)) <= 62 * DAY) p.off = true;   // no one left
      fams[f.k].pols.push(p);
    }
    if (!out.as_of || !first) { out.fams = FAMS.map(f => famFigures(f, [], null, null, startIdx)); return out; }
    out.has_book = true;
    const newFrom = ms(first) + NEW_AFTER_DAYS * DAY;
    const T = ms(out.as_of);
    // the 12 months of pace: new business first seen in the last year (or since the book's first two months)
    const paceFrom = Math.max(T - 364 * DAY, newFrom);               // 52 weeks: a year of weekly statements, not 53 of them
    const paceMonths = T - paceFrom >= 364 * DAY ? 12 : Math.max(1, (T - paceFrom) / DAY / MONTH_DAYS);
    out.pace.months = Math.round(paceMonths);
    const oddFrom = Math.max(T - 364 * DAY, ms(first) - DAY), oddMonths = (T - oddFrom) / DAY / MONTH_DAYS;
    out.extra = oddMonths >= 5 ? round2(odd.reduce((s, x) => s + (ms(x[0]) > oddFrom ? x[1] : 0), 0) / oddMonths) : 0;
    for (const f of FAMS) {
      const F = famFigures(f, fams[f.k].pols, out.as_of, { newFrom, paceFrom, paceMonths }, startIdx);
      out.fams.push(F);
      out.pace.n[f.k] = F.pace; out.pace.total += F.recent;
      out.book.monthly += F.book_monthly; out.book.in_force += F.in_force; out.book.pipeline += F.pipeline.reduce((s, x) => s + x.n, 0);
    }
    if (fams[REST.k].pols.length) {
      const F = out.rest = famFigures(REST, fams[REST.k].pols, out.as_of, { newFrom, paceFrom, paceMonths }, startIdx);
      out.book.monthly += F.book_monthly; out.book.in_force += F.in_force; out.book.pipeline += F.pipeline.reduce((s, x) => s + x.n, 0);
    }
    out.book.monthly = round2(out.book.monthly);
    out.ahead = bookAhead(out.fams.concat(out.rest || []), ymIdx(out.as_of.slice(0, 7)));
    fallPace(out, fams, newFrom, paceFrom, T);
    out.pace.total_month = round1(out.pace.total / paceMonths);
    return out;
  }

  // Medicare Advantage and Part D are sold in the fall: how many times as many a month in October to December as in the
  // other months (the last 12 months, the two lines together), and whether your carriers pay those in the fall itself or in
  // January, when they start. Nothing is assumed from less than most of a fall and five other months.
  function fallPace(out, fams, newFrom, paceFrom, T) {
    const flat = FAMS.filter(f => f.flat), all = flat.flatMap(f => fams[f.k].pols.filter(p => ms(p.start) >= newFrom)), paid = p => p.firstAdv || p.start, md = d => d.slice(5);
    // January has its usual sales besides what the fall brings: those are taken off first (the year's rate from February 15 to September)
    const inYear = all.filter(p => ms(p.start) > paceFrom), quiet = p => { const m = md(paid(p)); return m > '02-14' && m < '10'; };
    let fm = 0, qm = 0, jm = 0;
    for (let t = paceFrom + DAY; t <= T; t += DAY) { const m = new Date(t).toISOString().slice(5, 10); if (m >= '10') fm++; else if (m > '02-14') qm++; else jm++; }
    fm /= MONTH_DAYS; qm /= MONTH_DAYS; jm /= MONTH_DAYS;
    const usual = qm >= 1 ? inYear.filter(quiet).length / qm : 0;
    // the last fall whose January and February are in, or else the one still going on
    const Y = Number(out.as_of.slice(0, 4)), last = out.as_of >= `${Y}-02-15` ? Y - 1 : Y - 2;
    const share = (y, whole) => {
      const n = (a, b) => all.filter(p => paid(p) >= a && paid(p) <= b).length;
      const early = n(`${y}-10-15`, `${y}-12-31`), late = whole ? Math.max(0, n(`${y + 1}-01-01`, `${y + 1}-02-14`) - usual * 1.5) : 0;
      return early + late >= MIN_N ? early / (early + late) : null;
    };
    let now = ms(`${last}-10-15`) >= newFrom ? share(last, true) : null;
    if (now == null) now = share(last + 1, false) || 0;
    out.fall_now = now >= 0.8 ? 1 : now <= 0.2 ? 0 : round2(now);
    const jan = inYear.filter(p => md(paid(p)) <= '02-14').length, late = out.fall_now < 1 ? Math.max(0, jan - usual * jm) : 0;
    const fall = inYear.filter(p => md(paid(p)) >= '10').length + late, other = inYear.length - fall, om = qm + jm;
    const times = fm >= 2.5 && qm >= 4 && inYear.length >= 12 ? clamp(Math.round(fall / fm / Math.max(0.5, other) * om), 1, MAX_AEP) : 1;
    out.aep = times;
    for (const f of flat) { const F = out.fams.find(x => x.k === f.k); F.off = times > 1 ? round2(F.recent / (om + fm * times)) : F.pace; }
  }

  // The residual of the policies in the book over the 12 months after the newest statement, as project() has it with nothing sold:
  // what pays now, fewer each month as clients leave at the line's own rate (paying), and the ones sold whose residual has yet to
  // start (starting, n so far). carriers: the first of those months, by carrier. aggregate.js puts it on Cash Flow, Book Value and the Pay calendar.
  function bookAhead(fams, from) {
    const months = Array.from({ length: 12 }, (_, i) => ({ ym: idxYm(from + 1 + i), paying: 0, starting: 0, n: 0 })), carriers = {};
    for (const F of fams) { const keepM = Math.pow(clamp(F.keep, 0.01, 1), 1 / 12);
      for (const p of F.who || []) months.forEach((m, i) => {
        const on = from + 1 + i, c = i ? null : (carriers[p.carrier] ||= { paying: 0, starting: 0, n: 0 });
        if (p.at == null) { const v = p.pay * Math.pow(keepM, i + 1); m.paying += v; if (c) c.paying += v; }
        else if (on >= p.at) { const v = F.monthly * (1 - F.cb) * p.share * Math.pow(keepM, on - p.sold); m.starting += v; m.n++; if (c) { c.starting += v; c.n++; } }
      });
      delete F.who; }
    for (const x of months.concat(Object.values(carriers))) { x.paying = round2(x.paying); x.starting = round2(x.starting); }
    return { months, carriers };
  }

  // One line's figures. ctx is null for an empty book (every figure typical).
  function famFigures(f, pols, asOf, ctx, startIdx) {
    const ty = TYPICAL[f.k];
    const F = { k: f.k, family: f.family, label: f.label, short: f.short, flat: !!f.flat, jan: !!f.flat, policies: pols.length,
      recent: 0, pace: 0, adv: ty.adv, first: ty.first, monthly: ty.monthly, lag: ty.lag, keep: ty.keep,
      cb: ty.cb, cb_frac: ty.cbFrac, cb_lag: ty.cbLag, n: {}, src: {}, aep_paid: 0, book_monthly: 0, in_force: 0, pipeline: [] };
    for (const k of ['first', 'monthly', 'lag', 'keep', 'cb']) F.src[k] = 'typical';
    if (!ctx) return F;
    const T = ms(asOf);
    const isNew = p => ms(p.start) >= ctx.newFrom;
    const fresh = pols.filter(isNew);

    // pace: new policies first seen in the last 12 months, a month
    F.recent = fresh.filter(p => ms(p.start) > ctx.paceFrom).length;
    F.pace = round2(F.recent / ctx.paceMonths);
    // new ones paid since the last October 1: in January, what AEP still has to pay is the rest
    const tm = startIdx - 1, oct = `${Math.floor(tm / 12) - (tm % 12 >= 9 ? 0 : 1)}-10-01`;
    F.aep_paid = F.flat ? fresh.filter(p => (p.firstAdv || p.start) >= oct).length : 0;

    // first-year pay: the share of new policies with an advance, and the median advance (the last two years first)
    const withAdv = pols.filter(p => p.adv > 0);
    if (fresh.length >= MIN_N) F.adv = round2(fresh.filter(p => p.adv > 0).length / fresh.length);
    else if (pols.length >= MIN_N) F.adv = round2(withAdv.length / pols.length);
    let advSet = withAdv.filter(p => T - ms(p.firstAdv) <= 730 * DAY);
    if (advSet.length < MIN_N) advSet = withAdv;
    if (advSet.length >= MIN_N) { F.first = round2(median(advSet.map(p => p.adv))); F.src.first = 'book'; F.n.first = advSet.length; }
    else if (pols.length >= MIN_N && !withAdv.length) { F.adv = 0; F.first = 0; F.src.first = 'book'; F.n.first = pols.length; }

    // residual a month per policy: what its payments after the first add up to, over the months they cover (so a
    // policy paid every month, a quarter or a year comes out a month's worth); the last 13 payments.
    const rate = p => {
      const d = p.resDates.slice(-13);
      if (d.length < 2) return null;
      const gaps = []; for (let i = 1; i < d.length; i++) gaps.push((ms(d[i]) - ms(d[i - 1])) / DAY);
      const g = median(gaps), per = g >= 25 && g <= 35 ? 1 : g >= 80 && g <= 100 ? 3 : g >= 170 && g <= 200 ? 6 : g >= 330 && g <= 400 ? 12 : 0;
      const span = per ? per * (d.length - 1) : monthsBetween(d[0], d[d.length - 1]);   // whole months when paid by the month, quarter...
      if (!(span >= 0.75)) return null;
      let s = 0; for (let i = 1; i < d.length; i++) s += p.res[d[i]];
      return s / span;
    };
    const cadence = p => { const d = p.resDates.slice(-7); if (d.length < 2) return 30; const g = []; for (let i = 1; i < d.length; i++) g.push((ms(d[i]) - ms(d[i - 1])) / DAY); return median(g); };
    const recentRes = pols.filter(p => p.lastRes && T - ms(p.lastRes) <= 400 * DAY);
    const rates = recentRes.map(rate).filter(v => v != null && v > 0);
    if (rates.length >= MIN_N) { F.monthly = round2(median(rates)); F.src.monthly = 'book'; F.n.monthly = rates.length; }
    else if (pols.length >= MIN_N && !pols.some(p => p.firstRes) && pols.filter(p => T - ms(p.start) > 400 * DAY).length >= MIN_N) {
      F.monthly = 0; F.src.monthly = 'book'; F.n.monthly = pols.length;          // a line that pays no residual (an annuity)
    }

    // months from the first pay to the first residual (new business only: an older policy's start isn't its sale)
    const lags = fresh.filter(p => p.firstAdv && p.firstRes && p.firstRes >= p.firstAdv).map(p => monthsBetween(p.firstAdv, p.firstRes));
    // Medicare Advantage and Part D renew from the January after the plan's first year, unless the statements show another way
    if (F.jan && lags.length >= MIN_N) F.jan = fresh.filter(p => p.firstAdv && p.firstRes && p.firstRes >= p.firstAdv && p.firstRes.slice(5, 7) <= '02').length > lags.length / 2;
    if (lags.length >= MIN_N) { F.lag = clamp(Math.round(median(lags)), 0, 15); F.src.lag = 'book'; F.n.lag = lags.length; }
    else if (fresh.length >= MIN_N && !fresh.some(p => p.adv > 0)) { F.lag = 0; F.src.lag = 'book'; F.n.lag = fresh.length; }

    // persistency: residual stops (not a move to a new plan) over the policy-months of residual
    let exposure = 0, stops = 0;
    const inForce = p => { const allow = Math.max(ACTIVE_DAYS, cadence(p) + 45); return T - ms(p.lastRes) <= allow * DAY; };
    for (const p of pols) {
      if (!p.firstRes) continue;
      const live = inForce(p);
      exposure += Math.max(0.5, monthsBetween(p.firstRes, live ? asOf : p.lastRes));
      if (!live && !p.moved && !p.off) stops++;
    }
    if (exposure >= MIN_EXPOSURE && pols.filter(p => p.firstRes).length >= MIN_N) {
      const h = stops / exposure;
      F.keep = round2(clamp(Math.pow(1 - Math.min(h, 0.99), 12), 0.3, 1)); F.src.keep = 'book'; F.n.keep = pols.filter(p => p.firstRes).length;
    }

    // chargebacks: of the new policies with first-year pay old enough to have had the chance
    const mature = withAdv.filter(p => T - ms(p.firstAdv) >= MATURE_DAYS * DAY && ms(p.start) >= ctx.newFrom);
    const matureSet = mature.length >= MIN_N ? mature : withAdv.filter(p => T - ms(p.firstAdv) >= MATURE_DAYS * DAY);
    if (matureSet.length >= MIN_N) {
      const hit = matureSet.filter(p => p.cb < 0 && !p.moved);
      F.cb = round2(hit.length / matureSet.length); F.src.cb = 'book'; F.n.cb = matureSet.length;
      if (hit.length) {
        F.cb_frac = round2(clamp(median(hit.map(p => Math.min(1, -p.cb / p.adv))), 0.05, 1));
        F.cb_lag = clamp(Math.round(median(hit.map(p => monthsBetween(p.firstAdv, p.firstCb)))), 0, 12);
      }
    }

    // the book in force: each policy's residual a month (its own rate, else the line's), and the policies sold
    // but not paying residual yet (they start at the line's lag after their first pay, or when their plan renews)
    const who = F.who = [], asOfIdx = ymIdx(asOf.slice(0, 7)), began = new Map(), dueKey = p => p.carrier + (p.renews || p.firstAdv.slice(0, 7));   // a carrier's plans due to start at one time that have begun to pay: one of them still silent weeks later has left
    for (const p of pols) if (p.firstRes && p.firstAdv) began.set(dueKey(p), (began.get(dueKey(p)) || 0) + 1);
    const waits = new Map(), keepM = Math.pow(clamp(F.keep, 0.01, 1), 1 / 12);
    for (const p of pols) {
      if (p.firstRes && inForce(p)) {
        const r = rate(p);
        const pay = r != null && r > 0 ? r : (p.resDates.length === 1 && cadence(p) <= 45 ? p.res[p.firstRes] : F.monthly);
        F.book_monthly += pay; who.push({ carrier: String(p.carrier || '').trim(), pay, at: null });
        F.in_force++;
      } else if (!p.firstRes && !p.never && p.adv > 0 && !(p.cb < 0) && F.monthly > 0) {
        const at = p.renews ? ymIdx(p.renews.slice(0, 7)) : ymIdx(p.firstAdv.slice(0, 7)) + F.lag;
        if (at < asOfIdx - 2 || (began.has(dueKey(p)) && T - ms(idxYm(at) + '-01') > 50 * DAY)) continue;   // overdue: not counted on
        const when = Math.max(at, startIdx); const w = { carrier: String(p.carrier || '').trim(), at: Math.max(at, asOfIdx + 1), sold: ymIdx(p.firstAdv.slice(0, 7)), share: 1 }; who.push(w);
        if (at <= asOfIdx && began.has(dueKey(p))) { const k = dueKey(p); if (!waits.has(k)) waits.set(k, []); waits.get(k).push(w); }
        const row = F.pipeline.find(x => x.at === idxYm(when));
        const wait = Math.max(0, when - ymIdx(p.firstAdv.slice(0, 7)));   // months in which one may leave and nothing shows it
        if (row) { row.n++; row.w = round1(row.w + wait); } else F.pipeline.push({ at: idxYm(when), n: 1, w: wait });
      }
    }
    // most of them have begun: the clients who left are among the silent ones, so fewer of those will start than of a whole group
    for (const [k, l] of waits) { const B = began.get(k), stay = l.reduce((s, w) => s + Math.pow(keepM, asOfIdx - w.sold), 0) / l.length * (1 - F.cb), share = clamp(((B + l.length) * stay - B) / (l.length * stay), 0, 1); for (const w of l) w.share = share; F.gone = round1((F.gone || 0) + l.length * stay * (1 - share)); }
    F.pipeline.sort((a, b) => (a.at < b.at ? -1 : 1));
    F.book_monthly = round2(F.book_monthly);
    return F;
  }

  // ---- the projection ------------------------------------------------------------------------------------------
  // base: buildPlan's output; scen: a scenario (sanitized here); opts.goal: { year, net, ytd } (ytd: what the
  // statements already show for that year, when it's this year); opts.bookless: leave out the book in force (used
  // for "one more a month"); opts.before: false leaves out what is written this month; opts.months: more months than a saved plan has.
  function project(base, scen, opts) {
    opts = opts || {};
    const S = sanitizeScenario(scen || {});
    const H = opts.months || S.months;
    const start = ymIdx((base && base.start) || idxYm(ymIdx(todayISO().slice(0, 7)) + 1));
    const asOfIdx = base && base.as_of ? ymIdx(base.as_of.slice(0, 7)) : start - 1;
    const rows = [];
    for (let j = 0; j < H; j++) { const ym = idxYm(start + j);
      rows.push({ ym, label: ymLabel(ym), year: Number(ym.slice(0, 4)), book: 0, first: 0, renew: 0, cb: 0, written: 0, total: 0, cum: 0 }); }
    const byFam = [], before = { n: 0, total: 0 }, fallNow = clamp(num(base && base.fall_now), 0, 1);   // the share of Medicare Advantage and Part D your carriers pay in the month it is sold
    for (const F of ((base && base.fams) || []).concat((base && base.rest) || [])) {
      const fig = figuresFor(F, S);
      const n = S.n[F.k] || 0;
      const keepM = Math.pow(clamp(fig.keep, 0.01, 1), 1 / 12);
      const fam = { k: F.k, label: F.label, short: F.short, n, written: 0, first: 0, renew: 0, cb: 0, book: 0, total: 0 };
      // the book in force, falling at the line's persistency from the newest statement on
      if (!opts.bookless) {
        for (let j = 0; j < H; j++) {
          let v = F.book_monthly * Math.pow(keepM, start + j - asOfIdx);
          for (const pp of F.pipeline || []) { const at = ymIdx(pp.at); if (start + j >= at) v += pp.n * fig.monthly * (1 - fig.cb) * Math.pow(keepM, start + j - at + (pp.w || 0) / pp.n); }
          if (F.gone && j >= 0) v -= Math.min(v, F.gone * fig.monthly * Math.pow(keepM, start + j - asOfIdx));
          rows[j].book += v; fam.book += v;
        }
      }
      // what's written each month: first-year pay the month after (Medicare Advantage and Part D sold Oct-Dec in
      // January, when it takes effect), chargebacks some months on, residual from the line's lag on
      if (n > 0) {
        for (let w = 0; w < H; w++) {
          const cm = (start + w) % 12;
          const aepMonth = F.flat && cm >= 9;
          const cnt = n * (aepMonth ? S.aep : 1);
          const early = F.flat ? fallNow : 0, later = aepMonth ? w + 12 - cm : w + 1, payAt = early < 0.5 ? later : w;
          fam.written += cnt;
          rows[w].written += cnt;
          for (const [at, share] of early ? [[w, early], [later, 1 - early]] : [[later, 1]]) {
            const firstPay = cnt * share * fig.adv * fig.first;
            if (at < H) { rows[at].first += firstPay; fam.first += firstPay; }
            const cbAt = at + fig.cbLag;
            if (cbAt < H) { const c = firstPay * fig.cb * fig.cbFrac; rows[cbAt].cb -= c; fam.cb -= c; }
          }
          const from = F.jan ? w + (12 - cm) + (aepMonth ? 12 : 0) : payAt + fig.lag;   // the January after the plan's first year
          for (let j = from; j < H; j++) {
            const v = cnt * (1 - fig.cb) * fig.monthly * Math.pow(keepM, j - payAt);
            rows[j].renew += v; fam.renew += v;
          }
        }
      }
      // what is written this month, at your own pace, whatever the plan says: it pays from the plan's first month on, and
      // neither a month of the plan nor the rest of this month counts it. In October to December that is what AEP has still to pay in January.
      const own = opts.bookless || opts.before === false || !(base && base.as_of) ? 0 : offPace(F), cmNow = ((start - 1) % 12 + 12) % 12;
      if (own > 0) {
        const early = F.flat ? fallNow : 0, aepNow = !!F.flat && cmNow >= 9, sold = own * (base.aep || 1) * (cmNow - 8), cnt = aepNow ? Math.max(0, Math.min((1 - early) * sold, sold - (F.aep_paid || 0))) : own * (1 - early), payAt = aepNow ? 11 - cmNow : 0, firstPay = cnt * fig.adv * fig.first;
        const put = (j, k, v) => { if (j < H && v) { rows[j][k] += v; fam[k] += v; before.total += v; } };
        before.n += cnt; put(payAt, 'first', firstPay); put(payAt + fig.cbLag, 'cb', -firstPay * fig.cb * fig.cbFrac);
        for (let j = F.jan ? 11 - cmNow + (aepNow ? 12 : 0) : payAt + fig.lag; j < H; j++) put(j, 'renew', cnt * (1 - fig.cb) * fig.monthly * Math.pow(keepM, j - payAt));
      }
      fam.total = fam.book + fam.first + fam.renew + fam.cb;
      for (const k of ['written', 'first', 'renew', 'cb', 'book', 'total']) fam[k] = round2(fam[k]);
      if (fam.n || fam.book || fam.total) byFam.push(fam);
    }
    // bonuses and fees, as they came in the last 12 months
    const extra = opts.bookless ? 0 : num(base && base.extra);
    if (extra) {
      for (const r of rows) r.book += extra;
      byFam.push({ k: 'extra', label: 'Bonuses and fees', short: 'Bonuses', n: 0, written: 0, first: 0, renew: 0, cb: 0, book: round2(extra * H), total: round2(extra * H) });
    }
    let cum = 0;
    for (const r of rows) {
      for (const k of ['book', 'first', 'renew', 'cb']) r[k] = round2(r[k]);
      r.total = round2(r.book + r.first + r.renew + r.cb); cum += r.total; r.cum = round2(cum);
      r.written = round1(r.written);
    }
    const years = [];
    for (const r of rows) {
      let y = years.find(x => x.year === r.year);
      if (!y) years.push(y = { year: r.year, months: 0, total: 0, book: 0, new: 0, full: false });
      y.months++; y.total += r.total; y.book += r.book; y.new += r.first + r.renew + r.cb;
    }
    for (const y of years) { y.full = y.months === 12; y.total = round2(y.total); y.book = round2(y.book); y.new = round2(y.new); }
    const sum = (a, k) => round2(a.reduce((s, r) => s + r[k], 0));
    const first12 = rows.slice(0, 12);
    const out = { scenario: S, start: idxYm(start), months: rows, years, by_family: byFam,
      total: sum(rows, 'total'), first12: sum(first12, 'total'),
      parts: { book: sum(rows, 'book'), first: sum(rows, 'first'), renew: sum(rows, 'renew'), cb: sum(rows, 'cb') },
      written: round1(rows.reduce((s, r) => s + r.written, 0)), before: { n: round1(before.n), total: round2(before.total) },
      run_rate_end: rows.length ? round2(rows[rows.length - 1].book - extra + rows[rows.length - 1].renew) : 0,
      goal: null, notes: notes(base, S) };
    if (!opts.bookless) out.goal = goalFor(base, S, out, opts.goal);
    return out;
  }

  // What is still to come before the plan starts next month: the days after the newest statement to the end of this month
  // (in January that is all of January, when AEP pays; with a December statement still due, its days too). From the book and
  // your own pace, not from the plan's numbers: what is paid now was written before today. Only the months of `year`, when given.
  function restOfMonth(base, year) {
    const start = base && base.start ? ymIdx(base.start) : null;
    if (!start || !base.as_of) return { ym: start ? idxYm(start - 1) : null, left: 0, total: 0, first: 0, book: 0 };
    const last = start - 1, asOfIdx = ymIdx(base.as_of.slice(0, 7)), aep1 = base.aep || 1, early = clamp(num(base.fall_now), 0, 1);
    let total = 0, first = 0, left = 0, book = 0;
    for (let at = Math.min(asOfIdx, last); at <= last; at++) {
      if (year && Math.floor(at / 12) !== year) continue;
      const cm = at % 12, days = new Date(Date.UTC(Math.floor(at / 12), cm + 1, 0)).getUTCDate();
      const part = at > asOfIdx ? 1 : asOfIdx > last ? 0 : (days - Number(base.as_of.slice(8, 10))) / days;
      let t = num(base.extra), f = 0, b = 0;
      for (const F of (base.fams || []).concat(base.rest || [])) {
        const pace = F === base.rest ? 0 : F.pace || 0, off = F === base.rest ? 0 : offPace(F), aep = off * aep1;
        const pays = !F.flat ? pace : cm === 0 ? Math.max(0, Math.min((1 - early) * 3 * aep, 3 * aep - (F.aep_paid || 0))) + early * off : cm >= 9 ? (cm === 9 ? (1 - early) * off : 0) + early * aep : off;
        f += pays * F.adv * F.first;
        const res = F.book_monthly * Math.pow(clamp(F.keep, 0.01, 1), (at - asOfIdx) / 12); b += res;
        t += res + pays * F.adv * F.first - pace * F.adv * F.first * F.cb * F.cb_frac;
      }
      total += Math.max(0, t * part); first += f * part; book += b * part; left = part;
    }
    return { ym: idxYm(last), left: Math.round(left * 1000) / 1000, total: round2(total), first: round2(first), book: round2(book) };
  }

  // A year that has begun, to its end at your own pace: what the statements show (have: { net, first }), the rest of this
  // month and the months after it. The same sum as the planner's own for the year; in December there is no plan month left.
  function yearEnd(base, year, have) {
    if (!base || !base.has_book || !base.as_of) return null;
    const S = paceScenario(base); if (!base.fams.some(F => F.pace > 0)) S.n = {};
    const P = project(base, S), m = restOfMonth(base, year), ahead = P.months.filter(r => r.year === year);
    const sum = k => ahead.reduce((s, r) => s + r[k], 0), end = ahead.length ? ahead[ahead.length - 1] : null, extra = num(base.extra);
    return { net: round2(num(have.net) + m.total + sum('total')), first: round2(num(have.first) + m.first + sum('first')),
      renewals: round2(num(have.res) + m.book + sum('book') + sum('renew') - extra * ahead.length),
      residual: end ? round2((end.book - extra + end.renew) * 12) : round2(base.book.monthly * 12) };
  }

  // New policies a month at your own pace: of a line sold in the fall, in a month outside it.
  const offPace = F => (F.flat && F.off != null ? num(F.off) : num(F.pace));

  // A line's figures with the scenario's own pay put in.
  function figuresFor(F, S) {
    const p = (S.pay || {})[F.k] || {};
    const firstSet = p.first != null, monthlySet = p.monthly != null;
    return { adv: firstSet ? (p.first > 0 ? 1 : 0) : F.adv, first: firstSet ? p.first : F.first,
      monthly: monthlySet ? p.monthly : F.monthly, lag: F.lag, keep: F.keep, cb: F.cb, cbFrac: F.cb_frac, cbLag: F.cb_lag,
      own: firstSet || monthlySet };
  }

  // How far the plan gets toward the goal year's target: the first planned month's year. With a gap, how many more
  // a month of each line (with first-year or residual pay) would close it.
  function goalFor(base, S, P, g) {
    const year = Number(P.start.slice(0, 4));
    const target = S.goal != null ? S.goal : (g && Number(g.year) === year && num(g.net) > 0 ? num(g.net) : 0);
    const y = P.years.find(x => x.year === year) || { total: 0, months: 0 };
    const ytd = g && Number(g.year) === year ? num(g.ytd) : 0;
    const now = restOfMonth(base, year).total;   // in December the plan's year is the next one: nothing of this month is in it
    const projected = round2(ytd + now + y.total);
    if (!(target > 0)) return { year, target: 0, ytd: round2(ytd), now, projected };
    const gap = round2(target - projected);
    const out = { year, target, ytd: round2(ytd), now, planned: y.total, months: y.months, projected,
      pct: round0(projected / target * 100), gap: gap > 0 ? gap : 0, ahead: gap < 0 ? -gap : 0, close: [] };
    if (gap > 0) {
      for (const F of base.fams || []) {
        const one = Object.assign({}, S, { n: { [F.k]: 1 }, aep: 1 });
        const P1 = project(base, one, { bookless: true });
        const v = (P1.years.find(x => x.year === year) || { total: 0 }).total;
        if (v > 1) out.close.push({ k: F.k, label: F.label, short: F.short, per: round2(v), more: Math.ceil(gap / v * 10) / 10 });
      }
      out.close.sort((a, b) => a.more - b.more);
    }
    return out;
  }

  // The assumptions, in words, for the page and the print.
  function notes(base, S) {
    const out = [];
    const fams = (base && base.fams) || [];
    for (const F of fams) {
      const n = S.n[F.k] || 0;
      if (!n) continue;                                            // the book's lines are in its own note
      const fig = figuresFor(F, S), p = (S.pay || {})[F.k] || {};
      const from = (k, mine) => (mine ? ' (your figure)' : F.src[k] === 'book' ? '' : ' (typical; not enough of your own yet)');
      const bits = [];
      bits.push(fig.adv > 0 ? `${usd0(fig.first)} first-year pay a policy${fig.adv < 1 ? ` on ${pct0(fig.adv)} of them` : ''}${from('first', p.first != null)}` : `no first-year pay${from('first', p.first != null)}`);
      if (fig.monthly > 0) bits.push(`${usd0(fig.monthly)} a month residual${F.jan ? ', starting the January after its first year' : fig.lag ? `, starting ${plural(fig.lag, 'month', 'months')} after the first pay` : ' from the first month'}${from('monthly', p.monthly != null)}`);
      if (fig.monthly > 0) bits.push(`${pct0(fig.keep)} still paying a year on${from('keep')}`);
      if (fig.adv > 0) bits.push(`${pct0(fig.cb)} charged back${fig.cb > 0 ? `, ${fig.cbFrac < 1 ? pct0(fig.cbFrac) + ' of the first-year pay' : 'the first-year pay'} about ${plural(Math.max(1, fig.cbLag), 'month', 'months')} on` : ''}${from('cb')}`);
      out.push({ k: F.k, label: F.label, text: bits.join('; ') + '.' });
    }
    return out;
  }

  // ---- saved scenarios -------------------------------------------------------------------------------------------
  const ID_RE = /^s\d{1,4}$/;
  function sanitizeScenario(o) {
    o = isObj(o) ? o : {};
    const n = {};
    if (isObj(o.n)) for (const k of KEYS) { const v = num(o.n[k]); if (v > 0) n[k] = round2(Math.min(MAX_N, v)); }
    const aep = clamp(Math.round(num(o.aep) || 1), 1, MAX_AEP);
    const months = HORIZONS.includes(Number(o.months)) ? Number(o.months) : 12;
    const pay = {};
    if (isObj(o.pay)) for (const k of KEYS) {
      const p = o.pay[k]; if (!isObj(p)) continue;
      const q = {};
      if (p.first != null && p.first !== '' && isFinite(Number(p.first)) && Number(p.first) >= 0) q.first = round2(Math.min(MAX_FIRST, Number(p.first)));
      if (p.monthly != null && p.monthly !== '' && isFinite(Number(p.monthly)) && Number(p.monthly) >= 0) q.monthly = round2(Math.min(MAX_MONTHLY, Number(p.monthly)));
      if (Object.keys(q).length) pay[k] = q;
    }
    const g = o.goal == null || o.goal === '' ? null : Number(o.goal);
    const out = { name: cleanText(o.name, NAME_MAX), n, aep, months };
    if (typeof o.id === 'string' && ID_RE.test(o.id)) out.id = o.id;
    if (Object.keys(pay).length) out.pay = pay;
    if (g != null && isFinite(g) && g > 0) out.goal = Math.round(Math.min(MAX_GOAL, g));
    return out;
  }
  function sanitizeState(state) {
    const s = [];
    if (isObj(state) && Array.isArray(state.s)) for (const x of state.s) {
      if (s.length >= MAX_SCEN) break;
      const v = sanitizeScenario(x);
      if (!v.id || s.some(y => y.id === v.id)) continue;
      if (!v.name) v.name = 'Plan';
      s.push(v);
    }
    return { s };
  }
  const isEmptyState = st => !st || !Array.isArray(st.s) || !st.s.length;
  function need(cond, msg) { if (!cond) throw new Error(msg); }
  const nextId = s => { let i = 1; while (s.some(x => x.id === 's' + i)) i++; return 's' + i; };
  // { action: 'save', scenario } adds one (or replaces the one with its id); { action: 'delete', id };
  // { action: 'restore', scenario } puts a deleted one back with its id (Undo). Returns { state, id }.
  function applyAction(state, o) {
    need(isObj(o), 'expected an object');
    const st = sanitizeState(state), s = st.s;
    if (o.action === 'save' || o.action === 'restore') {
      need(isObj(o.scenario), 'no plan to save');
      const v = sanitizeScenario(o.scenario);
      need(v.name, 'give the plan a name');
      need(Object.keys(v.n).length, 'put in at least one policy a month');
      const i = v.id ? s.findIndex(x => x.id === v.id) : -1;
      if (o.action === 'restore') need(v.id, 'no plan to restore');
      if (i >= 0) { s[i] = v; return { state: st, id: v.id }; }
      need(s.length < MAX_SCEN, `${MAX_SCEN} plans are saved already; delete one first`);
      need(!s.some(x => x.name.toLowerCase() === v.name.toLowerCase()), 'a plan with that name is saved already');
      if (!v.id || o.action === 'save') v.id = nextId(s);
      s.push(v);
      return { state: st, id: v.id };
    }
    if (o.action === 'delete') {
      need(typeof o.id === 'string' && ID_RE.test(o.id), 'no such plan');
      const i = s.findIndex(x => x.id === o.id);
      need(i >= 0, 'no such plan');
      s.splice(i, 1);
      return { state: st, id: o.id };
    }
    throw new Error('unknown action');
  }

  // The plan the page opens with: your own last 12 months, or a small start for a new book.
  function paceScenario(base) {
    const n = {};
    for (const F of (base && base.fams) || []) if (F.pace > 0) n[F.k] = offPace(F);
    if (!Object.keys(n).length) { n.ma = 2; n.ms = 1; }
    return { name: 'Your last 12 months', n, aep: (base && base.aep) || 1, months: 12 };
  }

  // What the book pays a year, month by month from the plan's start: with nothing more written (none), and going on at your own
  // pace (pace). n: how many policies a month that pace is, the fall included. Book Value's target and its sandbox stand on it.
  function runRates(base, months) {
    if (!base || !base.has_book || !(months >= 1) || months > FURTHEST) return null;
    const S = paceScenario(base), O = { before: false, months }, extra = num(base.extra), rate = P => P.months.map(r => round2((r.book - extra + r.renew) * 12));
    const P = project(base, S, O), none = rate(project(base, { ...S, n: {} }, O)), pace = rate(P);
    return { own: base.fams.some(F => F.pace > 0), n: round2(P.months.reduce((s, r) => s + r.written, 0) / months), rows: pace.map((v, j) => ({ ym: P.months[j].ym, none: none[j], pace: v })) };
  }
  // What one line's policies, sold up to now, still pay in a calendar year: with the line's usual losses, and if nobody left.
  function lineYear(base, k, year) {
    const F = base && (base.fams || []).find(f => f.k === k), months = base && base.start ? (year + 1) * 12 - ymIdx(base.start) : 0; if (!F || !(months >= 1) || months > FURTHEST) return null;
    const run = f => round2(project({ ...base, fams: [f], rest: [], extra: 0 }, { n: {} }, { before: false, months }).months.filter(r => r.year === year).reduce((s, r) => s + r.book, 0));
    return { paid: run(F), full: run({ ...F, keep: 1, cb: 0, gone: 0 }) };
  }
  // How many policies a month it takes until the book pays `target` a year, `months` from the plan's start, in your own mix.
  function reach(base, target, months) {
    const R = runRates(base, months); if (!R) return null; const e = R.rows[R.rows.length - 1], each = (e.pace - e.none) / (R.n || 1), at = R.rows.find(r => r.pace >= target);
    return { n: R.n, own: R.own, none: e.none, pace: e.pace, need: target <= e.none ? 0 : each > 0 ? round2((target - e.none) / each) : null, when: at ? at.ym : null, by: e.ym };
  }

  // What the book could sell for at a multiple of the agent's own (an offer they had): one figure for every line, in place of the usual
  // ranges, which are kept beside it. Nothing typed gives the usual ranges back.
  function ownMultiple(value, annual, times) {
    const base = (value && value.usual) || value, x = round2(Number(times) || 0); if (!base || !(x > 0) || !(annual > 0)) return base;
    const at = a => { const v = round2(a * x); return { low: v, mid: v, high: v, mult_low: x, mult_mid: x, mult_high: x }; };
    return Object.assign({}, base, at(annual), { by_type: (base.by_type || []).map(t => Object.assign({}, t, at(t.residual_annual))), blended_mult: x, own: x, usual: base });
  }

  return { ownMultiple, buildPlan, project, paceScenario, yearEnd, runRates, reach, lineYear, sanitizeScenario, sanitizeState, isEmptyState, applyAction,
    FAMS, KEYS, TYPICAL, HORIZONS, MAX_SCEN, ymLabel };
});
