'use strict';
// ---- aggregation: parsed statement records -> dashboard JSON payload ----
const aside = require('./aside.js');
const annuity = require('./annuity.js');
const growth = require('./growth.js');   // the book at each month end, what joined and what left
const paidtwice = require('./paidtwice.js');   // an up-front commission that looks paid twice
const nopay = require('./nopay.js');   // lines a carrier stopped paying on
const contract = require('./contract.js');   // the rates of the agent's own contracts
const sameperson = require('./sameperson.js');   // one client under two spellings
const { buildClientSummaries, clocks, STOPPED } = require('./clients.js');
const { assessQuality } = require('./parser.js');
const { buildFollowups, countFollowups, RECENT_STOP_DAYS, RECENT_CB_DAYS } = require('./followups.js');
const { buildSeasons } = require('./seasons.js');
const { buildRates, readSamples } = require('./rates.js');
const premiums = require('./premiums.js');
const mednum = require('./mednum.js');
const whoLeaves = require('./keep.js'), lapseDays = require('./lapses.js');
const { buildTrueups, withoutHalves } = require('./trueups.js');
const { buildReferrals } = require('./referrals.js');
const { buildCbWatch, partsBack, rapidEnd } = require('./cbwatch.js');
const { buildPayCalendar, nextStatementDates } = require('./paycal.js');
const { buildSwitches, applyMoves, movedList } = require('./switches.js');
const { rhythm, dueAfter } = require('./rhythm.js');
const { firstYear } = require('./firstyear.js');
const { linkCarrierCheck } = require('./fucheck.js');
const { buildDisputes, linkDisputes } = require('./disputes.js');
const { buildScorecard, priceNotes, residualShares } = require('./scorecard.js');
const { buildReady } = require('./ready.js');
const { buildT65 } = require('./t65.js');
const { buildReviews } = require('./reviews.js');
const { buildProspects } = require('./prospects.js');
const { buildTodos, apptDays } = require('./todos.js');
const { buildSoa } = require('./soa.js');
const { buildCosts, together } = require('./costs.js');
const { buildNewClients } = require('./newclients.js');
const { buildLists, passedAway } = require('./lists.js');
const { buildLapses, leftRule, policyId: lapseId } = require('./lapses.js');
const { buildTouch, clientId: touchId, plainName, firstName, annualResidual } = require('./touch.js');
const { buildAgenda, estTaxRows, taxForms } = require('./agenda.js');
const { buildApps } = require('./apps.js');
const { buildPlan, ownMultiple, lineYear, yearEnd: planYearEnd } = require('./plan.js');
// The day here, not in UTC (which is already tomorrow on a US evening).
const localToday = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const num = x => (x == null ? 0 : Number(x));
// Formatters made once (toLocaleString with options builds a new one per call); the same output.
const NF2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), NF0 = new Intl.NumberFormat('en-US');

// Classify a product string into a broad family so we can analyze economics by line
// of business (they behave very differently: upfront vs. trail, chargeback risk, etc.).
// Memoized: a big book asks this of the same few hundred product names tens of thousands of times.
const _famMemo = new Map();
function productFamily(product) {
  const key = product || '';
  let f = _famMemo.get(key);
  if (f === undefined) { f = productFamilyOf(key); if (_famMemo.size < 20000) _famMemo.set(key, f); }
  return f;
}
function productFamilyOf(product) {
  const p = (product || '').toUpperCase();
  // Checked first: GTL Advantage Plus lists states (".../KY/MA/ND/...") that would otherwise read as MA,
  // and these products' names don't carry the usual family keywords.
  if (/GTL\s?ADV\s?PLUS/.test(p)) return 'Hospital / Supplemental';
  if (/D\/V\s?SHIELD/.test(p)) return 'Dental / Vision';
  if (/ATHENE|PERF\s?(ANNE?\s?)?ELITE|ACCUMULA|SAFE\s?INCOME|ANICO\s?SMAR/.test(p)) return 'Annuity';
  if (/PATHSETTER|PERM\s?PRO|AIG\s?SAT\b|\bNWL\b/.test(p)) return 'Life / Final Expense';
  if (/MED\s?ADV|MEDICARE\s?ADV|MEDADVANTAGE|\bMAPD\b|\bMA\b/.test(p)) return 'Medicare Advantage';
  if (/MED\s?SUPP|MEDSUPP|MEDIGAP|SUPPLEMENT|SUPP\b/.test(p)) return 'Med Supp';
  if (/\bPDP\b|PART\s?D|PRESCRIPTION|\bRX\b/.test(p)) return 'Part D (PDP)';
  if (/HOSP|INDEMNITY|\bHIP\b|RECOVERY\s?CARE|CANC|\bCNC\b|HRT|STRK|STROKE|HEART|CRITICAL|ACCIDENT/.test(p)) return 'Hospital / Supplemental';
  if (/DENTAL|VISION|\bDVH\b|D\/V\/H|HEARING/.test(p)) return 'Dental / Vision';
  if (/ANNUIT|\bMYGA\b|\bFIA\b|\bSPIA\b|PERF\s?ELITE|ACCUMAX|ACCUMULATOR|TETON|PERFORM|RETIRE\s?PRO|AGILITY|EAGLE\s?SELECT|\bTARGET\b|\bASCENT\b/.test(p)) return 'Annuity';
  if (/LIFE|FINAL\s?EXP|FINALEXP|WHOLE\s?LIFE|\bWL\b|\bTERM\b|LIVING\s?PROMISE|\bIUL\b|EXPENSE|\bSIWL\b|\bGIWL\b|IMM\s?BEN|IMMEDIATE\s?SOLUTIONS|SIMPLINOW|GOLDSOLFE|GREAT\s?ASSURANCE|LEGACY|\bFE\b|\bFDC\b/.test(p)) return 'Life / Final Expense';
  return 'Other';
}

function dayOfYear(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const start = Date.UTC(y, 0, 0);
  const cur = Date.UTC(y, m - 1, d);
  return Math.floor((cur - start) / 86400000);
}
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONTHS_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];

// ---- Medicare Advantage reclassification ----------------------------------
// MA plans book BOTH the initial commission and the recurring residual in the
// statement's "Commission Earnings" (residual) section. The initial payment is
// really new business. We detect it by magnitude: an item whose payable is far
// larger than that policy's typical recurring residual (e.g. $15/mo shows up as
// $200) is the up-front commission, so we move it to new business. Works on the
// records in place (they are clones -- see buildSummary) and rebuilds the
// per-record advances/residual split from the item sections.
function median(a) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
function reclassifyMA(records, opts) {
  opts = opts || {};
  const byPol = {}, allComm = [];
  for (const r of records)
    for (const it of (r.items || []))
      if (it.section === 'commission' && it.payable > 0) {
        allComm.push(it.payable);
        if (it.policy) (byPol[it.policy] ||= []).push(it.payable);
      }
  if (!allComm.length) return { moved: 0, dollars: 0, global_median: 0, floor: 0, mult: 0 };
  const gMed = median(allComm);
  const polBase = {};
  for (const k in byPol) if (byPol[k].length >= 3) polBase[k] = median(byPol[k]);
  const MULT = opts.mult != null ? opts.mult : 3.5;   // an initial is ~12x a monthly residual
  const FLOOR = Math.max(opts.floor_min != null ? opts.floor_min : 80, round2(gMed * 3)); // never touch small recurring amounts
  // New business for an MA policy is the first-enrollment payout cluster: the initial
  // commission PLUS the initial-enrollment bonus, which land in the same enrollment
  // window (same day up to a few months apart). Large payouts in LATER years are
  // renewals -- a payout on an existing line of business -- and must stay residual.
  // We also never touch a policy that already booked a real advance elsewhere: its
  // commission lines are renewals/residual, not another new-business event.
  const ENROLL_WINDOW_DAYS = 150; // initial + enrollment bonus fall within this of the first payout
  const hasAdvance = new Set();
  for (const r of records) for (const it of (r.items || []))
    if (it.section === 'advances' && it.policy) hasAdvance.add(it.policy);

  const candByPol = {};   // policy -> [all qualifying commission lines]
  for (const r of records) {
    for (const it of (r.items || [])) {
      if (it.section !== 'commission' || !(it.payable > 0)) continue;
      // Only reclassify genuine policy commissions -- skip bonus/trip/adjustment/MISC
      // lines (1099-MISC trips, earnings adjustments, agency bonuses). These are not
      // MA initials; they just happen to be large and sit in the commission section.
      // (the size test runs first: it rules out nearly every line, so the text test runs on the few left)
      if (!it.policy || it.product === 'MISC') continue;
      if (hasAdvance.has(it.policy)) continue;   // policy already had its new-business event
      const base = polBase[it.policy] != null ? polBase[it.policy] : gMed;
      if (!(it.payable >= base * MULT && it.payable >= FLOOR)) continue;
      if (/BONUS|ADJUST|1099|TRIP|EXPENSE|EARNINGS/i.test(tellText(it))) continue;
      (candByPol[it.policy] ||= []).push({ it, date: r.date || '', payable: it.payable, r });
    }
  }
  let moved = 0, dollars = 0; const touched = new Set();
  for (const k in candByPol) {
    const list = candByPol[k].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const first = Date.parse(list[0].date + 'T00:00:00Z');
    for (const c of list) {                       // enrollment cluster = new business; later = renewal (residual)
      const d = Date.parse(c.date + 'T00:00:00Z');
      if (isFinite(first) && isFinite(d) && (d - first) / 86400000 > ENROLL_WINDOW_DAYS) break;
      c.it.section = 'advances'; c.it.ma_initial = true;
      moved++; dollars += c.payable; touched.add(c.r);
    }
  }
  for (const r of touched) {                      // rebuild affected records' section totals
    let adv = 0, res = 0;
    for (const it of (r.items || [])) {
      if (it.section === 'advances') adv += it.payable;
      else if (it.section === 'commission') res += it.payable;
    }
    r.advances_total = round2(adv);
    r.residual_total = round2(res);
  }
  return { moved, dollars: round2(dollars), global_median: round2(gMed), floor: FLOOR, mult: MULT };
}

// ---- bonus / override / adjustment reclassification -----------------------
// The statement's "Commission Earnings" section also carries comp that is NOT
// recurring policy residual: 1099-MISC trips, production bonuses, agency
// overrides, and earnings adjustments. These have no real policy number (or a
// sentinel like 99999) and carry tell-tale text (BONUS / TRIP / OVERRIDE / ...).
// Leaving them in residual produces large one-off spikes, so we move them to a
// separate 'bonus' section and recompute every record's section totals. Genuine
// residuals with alphanumeric policy IDs (e.g. Devoted's DAGJZU) are untouched.
// A line that names a client, a product and a carrier is pay on a policy, so only whole words in the client's name count
// there: a policy number with 1099 in it, a client called Tripp or an annuity with Bonus in its name is not a trip award.
const TELL_WORD_RE = /\b(?:BONUS(?:ES)?|ADJUST(?:MENTS?|ED)?|1099(?:-?MISC)?|TRIPS?|OVERRIDES?|COMPENSATION|EARNINGS|EXPENSES?)\b/gi;
function onPolicy(it) {
  return !!it.policy && it.policy !== '99999' && !!it.product && it.product !== 'MISC' && !!it.carrier && it.carrier !== 'Bonus / Adjustment' && it.carrier !== 'Fees'
    && /^[^,\d]+,\s*[^,\d]+$/.test(String(it.client || '').trim());
}
function tellText(it) {
  return onPolicy(it) ? (String(it.client).match(TELL_WORD_RE) || []).join(' ') : `${it.policy || ''} ${it.client || ''} ${it.product || ''}`;
}
const BONUS_RE = /BONUS|ADJUST|1099|TRIP|OVERRIDE|COMPENSATION|EARNINGS/i;
function bonusKind(it) {
  const hay = tellText(it);
  if (/1099|TRIP/i.test(hay)) return 'Trip / 1099 incentive';
  if (/OVERRIDE/i.test(hay)) return 'Override';
  if (/ADJUST|EARNINGS/i.test(hay)) return 'Earnings adjustment';
  if (/BONUS|COMPENSATION/i.test(hay)) return 'Production bonus';
  return 'Other comp';
}
function isBonusLine(it) {
  return it.carrier === 'Bonus / Adjustment' || it.product === 'MISC' || it.policy === '99999'
    || BONUS_RE.test(onPolicy(it) ? tellText(it) : `${tellText(it)} ${it.carrier || ''}`);
}
function classifyBonuses(records) {
  let count = 0, dollars = 0;
  const TRIP_RE = /1099|TRIP/i;
  const isTripText = it => TRIP_RE.test(tellText(it));
  let tripImputed = 0;
  for (const r of records) {
    for (const it of (r.items || [])) {
      // ASB 1099 trips are booked as an imputed-value income line AND an offsetting reversal in
      // the chargebacks section the same week (net $0 cash). It's a reward you're taxed on, not
      // cash commission — and the reversal isn't a real policy clawback. Carve BOTH legs into a
      // 'trip' bucket so trips don't inflate bonus income and the reversal doesn't dirty your
      // chargebacks. Net is untouched (the legs cancel); the imputed value surfaces in
      // Convention and the tax base.
      if (it.section === 'commission' && it.payable > 0 && isBonusLine(it)) {
        if (isTripText(it)) { it.section = 'trip'; it.bonus_kind = 'Trip / 1099 incentive'; }
        else { it.section = 'bonus'; it.bonus_kind = bonusKind(it); }
        count++; dollars += it.payable;
      } else if (it.section === 'chargebacks' && isTripText(it)) {
        it.section = 'trip'; it.bonus_kind = 'Trip / 1099 incentive';  // the offsetting reversal
      }
    }
    // recompute all section totals from items so downstream stays consistent
    let adv = 0, res = 0, cbk = 0, bon = 0, trip = 0, tripPos = 0;
    for (const it of (r.items || [])) {
      if (it.section === 'advances') adv += it.payable;
      else if (it.section === 'commission') res += it.payable;
      else if (it.section === 'chargebacks') cbk += it.payable;
      else if (it.section === 'bonus') bon += it.payable;
      else if (it.section === 'trip') { trip += it.payable; if (it.payable > 0) tripPos += it.payable; }
    }
    r.advances_total = round2(adv); r.residual_total = round2(res);
    r.chargebacks_total = round2(cbk); r.bonus_total = round2(bon);
    r.trip_total = round2(trip);           // net trip effect (~0 when offset) — identity preserved
    r.trip_imputed = round2(tripPos);      // imputed 1099 value you won (for Convention + tax)
    tripImputed += tripPos;
    // Any residual (non-offset) trip cash is still carved out of reported net, per "not income".
    if (Math.abs(trip) > 0.005) {
      if (r.pay_period_net_raw == null) r.pay_period_net_raw = r.pay_period_net;
      r.pay_period_net = round2((r.pay_period_net || 0) - trip);
    }
  }
  return { count, dollars: round2(dollars), tripImputed: round2(tripImputed) };
}

// Combine statements that share a pay-period date into one record. Agents who run an LLC
// receive two statements per period (one to their name, one to the LLC); this sums their
// line items, section totals, and YTD figures so the book is seen as a single business.
function sumN(a, b) { return (a == null && b == null) ? null : round2((a || 0) + (b || 0)); }
function mergeByPeriod(recs) {
  const byDate = new Map(); const undated = [];
  for (const r of recs) {
    if (!r.date) { undated.push(r); continue; }
    if (r.sheet) for (const it of (r.items || [])) it.src = r.sheet;   // a company's own list (sheetread.js): its lines keep saying so
    const ex = byDate.get(r.date);
    if (!ex) {
      byDate.set(r.date, { ...r, items: [...(r.items || [])], holders: r.holder ? [r.holder] : [], lists: !!r.sheet, listed: r.sheet ? r.pay_period_net || 0 : 0 });
    } else {
      ex.items = ex.items.concat(r.items || []);
      if (r.sheet) { if (ex.sheet && !ex.sheet.split(' + ').includes(r.sheet)) ex.sheet += ' + ' + r.sheet; ex.lists = true; ex.listed = round2(ex.listed + (r.pay_period_net || 0)); } else ex.sheet = null;
      ex.pay_period_net = round2((ex.pay_period_net || 0) + (r.pay_period_net || 0));
      ex.advances_total = round2((ex.advances_total || 0) + (r.advances_total || 0));
      ex.residual_total = round2((ex.residual_total || 0) + (r.residual_total || 0));
      ex.chargebacks_total = round2((ex.chargebacks_total || 0) + (r.chargebacks_total || 0));
      ex.pending_total = round2((ex.pending_total || 0) + (r.pending_total || 0));
      ex.bonus_total = sumN(ex.bonus_total, r.bonus_total);
      ex.trip_total = sumN(ex.trip_total, r.trip_total);
      if (r.pay_period_net_raw != null || ex.pay_period_net_raw != null)
        ex.pay_period_net_raw = round2((ex.pay_period_net_raw != null ? ex.pay_period_net_raw : ex.pay_period_net) + (r.pay_period_net_raw != null ? r.pay_period_net_raw : r.pay_period_net));
      ex.ytd_advances = sumN(ex.ytd_advances, r.ytd_advances);
      ex.ytd_commission = sumN(ex.ytd_commission, r.ytd_commission);
      ex.ytd_chargebacks = sumN(ex.ytd_chargebacks, r.ytd_chargebacks);
      ex.ytd_total = sumN(ex.ytd_total, r.ytd_total);
      if (r.holder && !ex.holders.includes(r.holder)) ex.holders.push(r.holder);
    }
  }
  const out = [...byDate.values()].map(m => {
    if (m.holders.length) m.holder = m.holders.join(' + ');
    m.merged = m.holders.length > 1;
    return m;
  });
  return out.concat(undated);
}

// ---- "What changed" — month over month ---------------------------------------
// Explains why one month's pay differs from the month before: how much of the move is new
// business, residual, chargebacks and bonuses, and which policies are behind it (residual that
// started, residual that didn't come in, clawbacks, new business by carrier). A month that is
// still filling in (another statement is due before it ends) is compared like-for-like against
// the same number of statements from the month before, so a half month never looks like a crash.
const CHANGE_PARTS = [['advances', 'New business'], ['residual', 'Residual'],
  ['chargebacks', 'Chargebacks'], ['bonus', 'Bonuses'], ['other', 'Fees & other']];
// The agency's own statements set the rhythm (which are due, which are missing); a company's own list comes when it's
// fetched. With nothing but lists, or once they have stopped for good, the lists do.
const newestOf = recs => recs.reduce((a, r) => (r.date > a ? r.date : a), '');
function ownStatements(recs) { const own = recs.filter(r => !r.sheet); return own.some(r => r.date) && Date.parse(newestOf(recs)) - Date.parse(newestOf(own)) <= STOPPED * 864e5 ? own : recs; }
// The months those statements have reached: a list alone in a later month can't be held against a whole one.
function reached(recs) { const to = newestOf(ownStatements(recs)).slice(0, 7); return recs.filter(r => r.date.slice(0, 7) <= to); }

// Each record's money by where it came from: the agency's own part, and each company's list. A list fetched a month after
// (or before) the newest statement says nothing about the others, so what counts back "from now" counts from each one's own newest day.
function bySource(records) {
  const out = [], SUM = { advances_total: 'advances', residual_total: 'commission' };
  for (const r of records) {
    if (!r.lists) { out.push({ src: '', date: r.date, advances_total: num(r.advances_total), residual_total: num(r.residual_total), pay_period_net: num(r.pay_period_net) }); continue; }
    const own = { src: '', date: r.date, advances_total: num(r.advances_total), residual_total: num(r.residual_total), pay_period_net: num(r.pay_period_net) }, parts = new Map();
    for (const it of (r.items || [])) if (it.src) {
      if (!parts.has(it.src)) parts.set(it.src, { src: it.src, date: r.date, advances_total: 0, residual_total: 0, pay_period_net: 0 });
      const p = parts.get(it.src), v = num(it.payable); p.pay_period_net += v; own.pay_period_net -= v; for (const k in SUM) if (it.section === SUM[k]) { p[k] += v; own[k] -= v; }
    }
    if (!r.sheet) out.push(own); out.push(...parts.values());
  }
  return out;
}

// Statement cadence (median gap between the last few statements) decides whether the latest
// month is complete: if the next statement is due inside the same month, it's still filling in.
// `sorted` is dated records, oldest first.
function nextStatementDue(sorted) {
  const ms = d => Date.parse(d + 'T00:00:00Z');
  if (!sorted.length) return { cadence: null, next_due: null, partial: false };
  const newest = sorted[sorted.length - 1].date; sorted = ownStatements(sorted);
  const tail = sorted.slice(-9), gaps = [];
  for (let i = 1; i < tail.length; i++) gaps.push((ms(tail[i].date) - ms(tail[i - 1].date)) / 864e5);
  const cadence = gaps.length ? Math.max(1, Math.round(median(gaps))) : 7;
  // (twice-a-month and monthly statements stay on their days of the month: paycal.js nextStatementDates)
  const nextDue = nextStatementDates(sorted.map(r => r.date), cadence, 1)[0];
  return { cadence, next_due: nextDue, partial: nextDue.slice(0, 7) <= newest.slice(0, 7) };
}

function buildMonthChanges(records, opts) {
  opts = opts || {};
  const KEEP = opts.months || 13, LIST = opts.list || 25, off = new Set(opts.ended || []);   // policies whose carrier ended commissions on the line
  const sorted = reached(records.filter(r => r && r.date)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out = { latest_key: null, default_key: null, months: [] };
  if (!sorted.length) return out;
  const byMonth = new Map();
  for (const r of sorted) { const k = r.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(r); }
  const keys = [...byMonth.keys()];
  const ms = d => Date.parse(d + 'T00:00:00Z');
  const label = k => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;

  // Book-wide lookups: first advance per policy (= an application), residual per policy per month,
  // chargeback dates per policy, and the latest client/carrier/product seen for each policy.
  const firstAdv = {}, resByPolMonth = {}, cbDates = {}, info = {}, pace = opts.rhythm || rhythm(records);
  for (const r of sorted) for (const it of (r.items || [])) {
    if (!it.policy) continue;
    const inf = (info[it.policy] ||= { client: '', carrier: '', product: '' });
    if (it.client) inf.client = it.client; if (it.carrier) inf.carrier = it.carrier; if (it.product) inf.product = it.product;
    if (it.section === 'advances' && !firstAdv[it.policy]) firstAdv[it.policy] = r.date;
    else if (it.section === 'commission') {
      const m = (resByPolMonth[it.policy] ||= {}); const k = r.date.slice(0, 7);
      m[k] = (m[k] || 0) + num(it.payable);
    } else if (it.section === 'chargebacks' && num(it.payable) < 0 && !(opts.parts && opts.parts.has(it.policy))) (cbDates[it.policy] ||= []).push(r.date);
  }
  const latestPartial = nextStatementDue(sorted).partial;

  const totals = recs => {
    const t = { advances: 0, residual: 0, chargebacks: 0, bonus: 0, net: 0 };
    for (const r of recs) { t.advances += num(r.advances_total); t.residual += num(r.residual_total);
      t.chargebacks += num(r.chargebacks_total); t.bonus += num(r.bonus_total); t.net += num(r.pay_period_net); }
    t.other = t.net - t.advances - t.residual - t.chargebacks - t.bonus;
    return t;
  };
  const residualByPolicy = recs => {
    const m = {};
    for (const r of recs) for (const it of (r.items || [])) if (it.section === 'commission' && it.policy)
      m[it.policy] = (m[it.policy] || 0) + num(it.payable);
    return m;
  };
  const nbByCarrier = recs => {
    const m = {};
    for (const r of recs) for (const it of (r.items || [])) if (it.section === 'advances')
      m[it.carrier || 'Other'] = (m[it.carrier || 'Other'] || 0) + num(it.payable);
    return m;
  };
  // New applications by statement date and line of business, counted once (not once per month asked about).
  const appsOn = {};
  for (const [p, dt] of Object.entries(firstAdv)) { const f = productFamily(info[p] && info[p].product), m = (appsOn[dt] ||= {}); m[f] = (m[f] || 0) + 1; }
  const appsIn = recs => { let n = 0; for (const d of new Set(recs.map(r => r.date))) for (const c of Object.values(appsOn[d] || {})) n += c; return n; };
  // New applications by line of business, biggest first ("3 MA, 1 Med Supp"), for the one-line headline.
  const appsByFamily = recs => {
    const m = {};
    for (const d of new Set(recs.map(r => r.date))) for (const [f, c] of Object.entries(appsOn[d] || {})) m[f] = (m[f] || 0) + c;
    return Object.entries(m).map(([family, count]) => ({ family, count })).sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
  };
  const pol = (p, extra) => ({ policy: p, client: info[p] ? info[p].client : '', carrier: info[p] ? info[p].carrier : '',
    product: info[p] ? info[p].product : '', ...extra });

  for (let i = Math.max(1, keys.length - KEEP); i < keys.length; i++) {
    const k = keys[i], pk = keys[i - 1];
    const partial = i === keys.length - 1 && latestPartial;
    const cur = byMonth.get(k), prevAll = byMonth.get(pk);
    // as many of the agency's own statements as this month has so far, and the lists that came by then
    const own = recs => recs.filter(r => !r.sheet), was = own(prevAll), is = own(cur).length, cut = is && was.length > is ? was[is - 1].date : null;
    const prev = !partial ? prevAll : cut ? prevAll.filter(r => r.date <= cut) : !is && prevAll.length > cur.length ? prevAll.slice(0, cur.length) : prevAll;
    const T = totals(cur), P = totals(prev);
    const parts = CHANGE_PARTS.map(([key, name]) => ({ key, label: name, cur: round2(T[key]), prev: round2(P[key]), delta: round2(T[key] - P[key]) }))
      .filter(p => p.key !== 'other' || Math.abs(p.cur) >= 0.5 || Math.abs(p.prev) >= 0.5);

    // Residual, policy by policy.
    const rc = residualByPolicy(cur), rp = residualByPolicy(prev);
    const curStart = cur[0].date, prevStart = prev[0].date;
    const started = [], stopped = [], moved = [];
    let startedTotal = 0, stoppedTotal = 0, changedTotal = 0;
    // A carrier that pays by the quarter or the year (rhythm.js) is in one month and not in the next: that is its rhythm, nobody
    // started or stopped. Counted apart, and a stop only once its next payment is past due.
    const slow = { in: 0, in_total: 0, out: 0, out_total: 0 }, monthEnd = new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const onTime = p => { const e = pace.known(p), l = e && pace.pays(p).filter(x => x.d < curStart).pop(); return !!l && (ms(monthEnd) - ms(l.d)) / 864e5 <= pace.wait(p); };
    for (const p of Object.keys(rc)) {
      if (rc[p] <= 0) continue;
      if (!(rp[p] > 0)) {
        const before = Object.keys(resByPolMonth[p] || {}).some(m => m < k && resByPolMonth[p][m] > 0);
        if (before && pace.known(p)) { slow.in++; slow.in_total += rc[p]; continue; }
        started.push(pol(p, { amount: round2(rc[p]), first_ever: !before })); startedTotal += rc[p];
      } else if (Math.abs(rc[p] - rp[p]) >= 0.005) { moved.push(pol(p, { cur: round2(rc[p]), prev: round2(rp[p]), delta: round2(rc[p] - rp[p]) })); changedTotal += rc[p] - rp[p]; }
    }
    for (const p of Object.keys(rp)) {
      if (!(rp[p] > 0) || rc[p] > 0) continue;
      const later = Object.keys(resByPolMonth[p] || {}).filter(m => m > k && resByPolMonth[p][m] > 0).sort()[0] || null;
      const cb = (cbDates[p] || []).some(d => d >= prevStart);
      if (!cb && onTime(p)) { slow.out++; slow.out_total += rp[p]; continue; }
      const status = later ? 'resumed' : cb ? 'charged_back' : off.has(p) ? 'no_pay' : partial ? 'not_yet' : 'missing';
      stopped.push(pol(p, { amount: round2(-rp[p]), status, resumed_key: later, resumed_label: later ? label(later) : null }));
      stoppedTotal += rp[p];
    }
    // In the newest month, most of a carrier's policies going quiet at once is that carrier's payment running late, not so
    // many clients leaving (the same measure as Carrier Check): named as the carrier, not as policies that stopped.
    const lateCarriers = [];
    if (i === keys.length - 1 && !partial) {
      const of = {}; for (const p of Object.keys(rp)) if (rp[p] > 0) { const c = (info[p] && info[p].carrier) || ''; of[c] = (of[c] || 0) + 1; }
      for (const c of Object.keys(of)) {
        const gone = c ? stopped.filter(s => s.carrier === c && s.status === 'missing') : [];
        if (gone.length < 3 || gone.length / of[c] < 0.5) continue;
        gone.forEach(s => { s.status = 'carrier_late'; }); lateCarriers.push({ carrier: c, count: gone.length, paid_before: of[c], total: round2(-gone.reduce((t, s) => t + s.amount, 0)) });
      }
      lateCarriers.sort((a, b) => b.total - a.total);
    }
    started.sort((a, b) => b.amount - a.amount);
    stopped.sort((a, b) => a.amount - b.amount);
    moved.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const resDelta = T.residual - P.residual;

    const cbs = [];
    for (const r of cur) for (const it of (r.items || [])) if (it.section === 'chargebacks' && num(it.payable) < 0)
      cbs.push({ date: r.date, policy: it.policy || '', client: it.client || '', carrier: it.carrier || '', product: it.product || '', amount: round2(num(it.payable)) });
    cbs.sort((a, b) => a.amount - b.amount);

    const nc = nbByCarrier(cur), np = nbByCarrier(prev);
    const nb = [...new Set([...Object.keys(nc), ...Object.keys(np)])]
      .map(c => ({ carrier: c, cur: round2(nc[c] || 0), prev: round2(np[c] || 0), delta: round2((nc[c] || 0) - (np[c] || 0)) }))
      .filter(x => Math.abs(x.delta) >= 0.5 || x.cur)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.cur - a.cur);

    out.months.push({
      key: k, label: label(k), prev_key: pk, prev_label: label(pk), partial,
      statements: cur.length, prev_statements: prev.length, prev_statements_all: prevAll.length,
      first_date: curStart, last_date: cur[cur.length - 1].date, prev_first_date: prevStart, prev_last_date: prev[prev.length - 1].date,
      net: round2(T.net), prev_net: round2(P.net), delta: round2(T.net - P.net),
      pct: Math.abs(P.net) >= 1 ? round2((T.net - P.net) / Math.abs(P.net)) : null,
      parts,
      apps: appsIn(cur), prev_apps: appsIn(prev), apps_by_family: appsByFamily(cur),
      residual: {
        started: started.slice(0, LIST), started_count: started.length, started_total: round2(startedTotal),
        stopped: stopped.slice(0, LIST), stopped_count: stopped.length, stopped_total: round2(-stoppedTotal),
        missing_count: stopped.filter(s => s.status === 'missing').length, late_carriers: lateCarriers,
        changed: moved.slice(0, 5), changed_count: moved.length, changed_total: round2(changedTotal),
        ...(slow.in || slow.out ? { slow: { in: slow.in, in_total: round2(slow.in_total), out: slow.out, out_total: round2(-slow.out_total) } } : {}),
        unattributed: round2(resDelta - (startedTotal - stoppedTotal + changedTotal + slow.in_total - slow.out_total)),
      },
      chargebacks: cbs.slice(0, LIST), chargeback_count: cbs.length,
      new_business: nb.slice(0, 8),
    });
  }
  out.latest_key = keys[keys.length - 1];
  const done = out.months.filter(m => !m.partial);
  out.default_key = (done.length ? done[done.length - 1] : out.months[out.months.length - 1] || {}).key || null;
  return out;
}

// ---- Monthly pay summary (for bookkeeping) ----
// One entry per month, oldest first: every statement in it (what it paid, and the weeks a statement
// came but no check did), the month's totals by kind, the same split by carrier, and the year to date
// through that month. Pending / no-pay statements are listed but don't count toward the totals,
// the same as everywhere else in Roost. A month still filling in is marked partial.
const LEDGER_PARTS = ['advances', 'residual', 'bonus', 'chargebacks', 'other', 'net'];
const ledgerRound = t => { const o = {}; for (const k of LEDGER_PARTS) o[k] = round2(t[k]); return o; };
// A statement's pay by kind; whatever the sections don't carry (fees, adjustments) is "other".
function ledgerParts(r) {
  const t = { advances: num(r.advances_total), residual: num(r.residual_total), bonus: num(r.bonus_total),
    chargebacks: num(r.chargebacks_total), net: num(r.pay_period_net) };
  t.other = t.net - t.advances - t.residual - t.bonus - t.chargebacks;   // fees, adjustments
  if (Math.abs(t.other) < 0.005) t.other = 0;
  return t;
}
// The kind a statement line counts toward (trip legs and anything else: none).
const ledgerPart = it => ({ advances: 'advances', commission: 'residual', bonus: 'bonus', chargebacks: 'chargebacks' })[it.section] || null;
function buildMonthLedger(records, pendingRecs) {
  const sorted = records.filter(r => r && r.date).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out = { months: [], latest_key: null };
  if (!sorted.length) return out;
  const due = nextStatementDue(sorted);
  const zero = () => ({ advances: 0, residual: 0, bonus: 0, chargebacks: 0, other: 0, net: 0 });
  const r2 = ledgerRound, parts = ledgerParts;
  const byMonth = new Map();
  const month = k => { if (!byMonth.has(k)) byMonth.set(k, { stmts: [], tot: zero(), car: {}, paid: 0, paid_n: 0, counted: 0 }); return byMonth.get(k); };
  for (const r of sorted) {
    const M = month(r.date.slice(0, 7)), t = parts(r), paid = r.paid !== false && t.net > 0;
    M.stmts.push({ date: r.date, holder: r.holder || '', counted: true, paid, no_pay_reason: paid ? null : (r.no_pay_reason || (t.net < 0 ? 'chargebacks' : 'nothing')), ...(r.sheet ? { sheet: r.sheet } : {}), ...r2(t) });
    for (const k of LEDGER_PARTS) M.tot[k] += t[k];
    M.counted++; if (paid) { M.paid += t.net; M.paid_n++; }
    for (const it of (r.items || [])) {
      const k = ledgerPart(it);
      if (!k) continue;
      const c = (M.car[it.carrier || 'Other'] ||= zero());
      c[k] += num(it.payable); c.net += num(it.payable);
    }
  }
  // Statements issued with nothing paid (Pending Commission Statements): listed, not counted.
  for (const r of (pendingRecs || [])) {
    if (!r || !r.date || !byMonth.has(r.date.slice(0, 7))) continue;
    byMonth.get(r.date.slice(0, 7)).stmts.push({ date: r.date, holder: r.holder || '', counted: false, paid: false,
      no_pay_reason: r.no_pay_reason || 'pending', ...r2(zero()), net: round2(num(r.pay_period_net)) });
  }
  const keys = [...byMonth.keys()].sort();
  let ytd = zero(), ytdYear = null, ytdN = 0;
  for (const k of keys) {
    const M = byMonth.get(k), y = Number(k.slice(0, 4));
    if (y !== ytdYear) { ytd = zero(); ytdYear = y; ytdN = 0; }
    for (const p of LEDGER_PARTS) ytd[p] += M.tot[p];
    ytdN += M.counted;
    const partial = due.partial && (k === keys[keys.length - 1] || k >= due.next_due.slice(0, 7));
    out.months.push({
      key: k, year: y, label: `${MONTHS_LONG[Number(k.slice(5, 7)) - 1]} ${y}`, partial,
      next_due: partial ? due.next_due : null,
      statements: M.stmts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
      statement_count: M.counted,
      totals: r2(M.tot),
      paid: { checks: M.paid_n, amount: round2(M.paid) },
      by_carrier: Object.entries(M.car).map(([carrier, c]) => ({ carrier, ...r2(c) }))
        .filter(c => LEDGER_PARTS.some(p => Math.abs(c[p]) >= 0.005))
        .sort((a, b) => b.net - a.net || a.carrier.localeCompare(b.carrier)),
      ytd: { ...r2(ytd), statements: ytdN, from_key: `${y}-01` },
    });
  }
  out.latest_key = keys[keys.length - 1];
  return out;
}

// ---- Year-end report (for taxes) ----
// One entry per calendar year, oldest first: the year's pay by kind (the same split as the Month summary),
// by quarter, and by carrier with each carrier's quarters. What the statements carry that isn't on a
// carrier's lines (fees, adjustments) is its own row, so carriers plus that row always add up to the year.
// For checking a 1099 against the statements, each year also carries:
//  - the statement at each edge of the year (on or after Dec 15, on or before Jan 15 of the next year) and
//    what each carrier was paid on it: a check dated at the turn of the year can land on either year's 1099;
//  - the imputed value of trip awards won that year, which a 1099 includes but your cash pay doesn't.
// Statements issued with nothing paid aren't counted, the same as everywhere else in Roost. The latest
// year is incomplete until its next statement is due in the new year.
const QUARTER_MONTHS = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
// IRS estimated-tax periods (Form 1040-ES), which aren't calendar quarters: [first month, last month,
// months into the year (to annualize), month and day the payment is due]. The last is due the next January.
const EST_PERIODS = [[1, 3, 3, '04-15'], [4, 5, 5, '06-15'], [6, 8, 8, '09-15'], [9, 12, 12, '01-15']];
const EST_NAMES = ['1st', '2nd', '3rd', '4th'];
// The day a payment is actually due: a due date on a weekend or a legal holiday in Washington, DC moves to
// the next business day. The ones that can land near the 15th: Martin Luther King Jr. Day (third Monday of
// January) and DC Emancipation Day (April 16; on a weekend it's observed the Friday before or Monday after).
function irsDueDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const day = (mm, dd) => new Date(Date.UTC(y, mm - 1, dd));
  const holidays = new Set();
  const jan1 = day(1, 1).getUTCDay();
  holidays.add(day(1, 1 + ((8 - jan1) % 7) + 14).toISOString().slice(0, 10));   // third Monday of January
  const em = day(4, 16), ew = em.getUTCDay();
  holidays.add(day(4, ew === 6 ? 15 : ew === 0 ? 17 : 16).toISOString().slice(0, 10));
  let t = day(m, d);
  for (;;) {
    const w = t.getUTCDay(), s = t.toISOString().slice(0, 10);
    if (w !== 0 && w !== 6 && !holidays.has(s)) return s;
    t = new Date(t.getTime() + 864e5);
  }
}
function buildTaxYears(records) {
  const sorted = records.filter(r => r && r.date && !r.pending).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out = { years: [], latest_year: null, default_year: null };
  if (!sorted.length) return out;
  const zero = () => ({ advances: 0, residual: 0, bonus: 0, chargebacks: 0, other: 0, net: 0 });
  const add = (a, b) => { for (const k of LEDGER_PARTS) a[k] += b[k]; };
  const byYear = new Map();
  for (const r of sorted) {
    const y = Number(r.date.slice(0, 4));
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(r);
  }
  // What each carrier was paid on one statement (net of its chargebacks), and the statement's net.
  const edge = r => {
    if (!r) return null;
    const car = {};
    for (const it of (r.items || [])) if (ledgerPart(it)) car[it.carrier || 'Other'] = (car[it.carrier || 'Other'] || 0) + num(it.payable);
    return { date: r.date, net: round2(num(r.pay_period_net)), by_carrier: Object.fromEntries(Object.entries(car).map(([c, v]) => [c, round2(v)])) };
  };
  const due = nextStatementDue(sorted);
  // The year's estimated-tax periods: what was earned in each (net pay plus trip awards, which are taxable
  // though not paid in cash), the running total to the end of each, and when its payment is due.
  // status: 'closed' once the next statement falls after the period (or a later year has begun), 'open'
  // while statements are still coming in for it, 'ahead' before it starts. An open period's income is
  // annualized over the months so far (to the latest statement), not the whole period's.
  const latest = sorted[sorted.length - 1].date, latestYear = Number(latest.slice(0, 4));
  const est = (y, es) => {
    let cum = 0;
    const pad = n => String(n).padStart(2, '0');
    return EST_PERIODS.map(([a, b, months, md], i) => {
      const e = es[i], income = e.t.net + e.trip;
      cum += income;
      const from = `${y}-${pad(a)}-01`, to = `${y}-${pad(b)}-${pad(new Date(Date.UTC(y, b, 0)).getUTCDate())}`;
      const status = y < latestYear || (due.next_due && due.next_due > to) ? 'closed' : from <= latest ? 'open' : 'ahead';
      const soFar = (Date.parse(latest + 'T00:00:00Z') - Date.UTC(y, 0, 1) + 864e5) / (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) * 12;
      return { n: i + 1, label: `${EST_NAMES[i]} payment`, from, to, months, status,
        months_so_far: status === 'open' ? Math.min(months, round2(soFar)) : status === 'closed' ? months : 0,
        due: irsDueDate(`${i === 3 ? y + 1 : y}-${md}`), statements: e.n, last: e.last,
        net: round2(e.t.net), trip_imputed: round2(e.trip), income: round2(income), income_to_date: round2(cum) };
    });
  };
  const years = [...byYear.keys()].sort((a, b) => a - b), lastYear = years[years.length - 1];
  for (const y of years) {
    const rs = byYear.get(y), tot = zero(), qs = [0, 1, 2, 3].map(() => ({ t: zero(), n: 0 })), car = {};
    let trip = 0;
    const es = EST_PERIODS.map(() => ({ t: zero(), n: 0, trip: 0, last: null }));
    for (const r of rs) {
      const t = ledgerParts(r), mo = Number(r.date.slice(5, 7)), q = Math.floor((mo - 1) / 3);
      add(tot, t); add(qs[q].t, t); qs[q].n++;
      trip += num(r.trip_imputed);
      const e = es[EST_PERIODS.findIndex(p => mo >= p[0] && mo <= p[1])];
      add(e.t, t); e.n++; e.trip += num(r.trip_imputed); e.last = r.date;
      for (const it of (r.items || [])) {
        const k = ledgerPart(it);
        if (!k) continue;
        const c = (car[it.carrier || 'Other'] ||= { t: zero(), q: [0, 0, 0, 0] });
        c.t[k] += num(it.payable); c.t.net += num(it.payable); c.q[q] += num(it.payable);
      }
    }
    const carriers = Object.entries(car).map(([carrier, c]) => ({ carrier, ...ledgerRound(c.t), quarters: c.q.map(round2) }))
      .filter(c => LEDGER_PARTS.some(p => Math.abs(c[p]) >= 0.005))
      .sort((a, b) => b.net - a.net || a.carrier.localeCompare(b.carrier));
    // Not on a carrier's lines: the year less what the carriers add up to, kind by kind.
    const rest = zero();
    for (const k of LEDGER_PARTS) rest[k] = tot[k] - carriers.reduce((s, c) => s + c[k], 0);
    const restQ = qs.map((q, i) => q.t.net - carriers.reduce((s, c) => s + c.quarters[i], 0));
    const last = rs[rs.length - 1], next = (byYear.get(y + 1) || [])[0];
    out.years.push({
      year: y, statements: rs.length, first: rs[0].date, last: last.date,
      complete: y < lastYear || Number(String(due.next_due).slice(0, 4)) > y,
      next_due: y === lastYear ? due.next_due : null,
      totals: ledgerRound(tot),
      quarters: qs.map((q, i) => ({ q: i + 1, label: `Q${i + 1}`, months: QUARTER_MONTHS[i], statements: q.n, ...ledgerRound(q.t) })),
      by_carrier: carriers,
      unassigned: LEDGER_PARTS.some(k => Math.abs(rest[k]) >= 0.005) ? { ...ledgerRound(rest), quarters: restQ.map(round2) } : null,
      trip_imputed: round2(trip),
      est_periods: est(y, es),
      edges: {
        last: last.date.slice(5) >= '12-15' ? edge(last) : null,
        next_first: next && next.date.slice(5) <= '01-15' ? edge(next) : null,
      },
    });
  }
  out.latest_year = lastYear;
  // Filing season (January to April): the year to file is the one that just ended.
  const lastMonth = Number(sorted[sorted.length - 1].date.slice(5, 7));
  out.default_year = lastMonth <= 4 && byYear.has(lastYear - 1) ? lastYear - 1 : lastYear;
  return out;
}

// ---- Policy anniversaries: a call list ----
// A policy's anniversary is when Med Supp premiums usually go up (a re-shop or reassurance call),
// an annuity's rate renews and its free-withdrawal window opens, and life coverage is due an annual
// review. The start date is the policy's first initial commission; policies with none on file (written
// before your earliest statement) have no known start and aren't listed.
// Medicare Advantage and Part D renew every January (AEP), not on an anniversary, so they're left out.
const ANNIV_WHY = {
  'Med Supp': ['Rate increase: re-shop or reassure', 'Premium increases usually land on the anniversary. Call before the new rate does; re-shop if it jumps.'],
  'Annuity': ['Rate renewal, free withdrawal', 'The crediting rate renews and the free-withdrawal window opens. Review the rate and any income plans.'],
  'Life / Final Expense': ['Annual review, beneficiaries', 'Annual review: beneficiaries, coverage amount, anyone else in the household.'],
  'Hospital / Supplemental': ['Annual check-in', 'Annual check-in: claims, whether the coverage still fits, room for another plan.'],
  'Dental / Vision': ['Use the benefits, plan fit', 'Benefits renew: remind them to use them, and check the plan still fits.'],
};
// The list runs 150 days past the latest statement. When the statements are older than today
// (opts.today), it runs further, to 100 days past today (up to a year), so the page can still show
// the next 90 days and the anniversaries that went by since the latest statement.
function buildAnniversaries(pols, records, asOf, opts) {
  opts = opts || {};
  const DAY = 864e5, ms = d => Date.parse(d + 'T00:00:00Z');
  let DAYS = opts.days || 150;
  if (!opts.days && opts.today && asOf && opts.today > asOf)
    DAYS = Math.min(366, Math.max(DAYS, Math.round((ms(opts.today) - ms(asOf)) / DAY) + 100));
  const out = { as_of: asOf, days: DAYS, list: [], count: 0 };
  if (!asOf || asOf === '0000-00-00' || !pols.length) return out;
  const t0 = ms(asOf), res12 = {};
  for (const r of records) if (r && r.date && !r.pending && t0 - ms(r.date) < 365 * DAY && ms(r.date) <= t0)
    for (const it of (r.items || [])) if (it.policy && it.section === 'commission') res12[it.policy] = (res12[it.policy] || 0) + num(it.payable);
  for (const p of pols) {
    if (!ANNIV_WHY[p.family] || p.passed || p.hasChargeback || p.reenrolled || !p.policy) continue;
    const own = p.family === 'Annuity' && (opts.annuities || {})[p.policy] || {}, start = own.d || p.firstAdvance;   // an annuity: the contract's own date, when typed in
    if (!start || own.g) continue;
    // in force: still paying residual, or an up-front-only policy still inside its first two years; an annuity stays for many
    // years without a trail, until the agent says the client left it (annuity.js)
    const inForce = p.status === 'Yes' || p.unpaid || (p.status === 'No Residual' && (p.family === 'Annuity' || t0 - ms(start) <= 730 * DAY));
    if (!inForce) continue;
    const [y, m, d] = start.split('-').map(Number);
    let yr = Number(asOf.slice(0, 4)) - y, next;
    for (;;) { if (yr < 1) yr = 1; next = new Date(Date.UTC(y + yr, m - 1, Math.min(d, new Date(Date.UTC(y + yr, m, 0)).getUTCDate()))); if (next.getTime() >= t0) break; yr++; }
    const inDays = Math.round((next.getTime() - t0) / DAY);
    if (inDays > DAYS) continue;
    out.list.push({ client: p.client, policy: p.policy, carrier: p.carrier, product: p.product, family: p.family,
      start, date: next.toISOString().slice(0, 10), year: yr, in_days: inDays,
      residual_12m: round2(res12[p.policy] || 0), topic: ANNIV_WHY[p.family][0], why: ANNIV_WHY[p.family][1] });
  }
  out.list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.residual_12m - a.residual_12m));
  out.count = out.list.length;
  out.list = out.list.slice(0, opts.list || 400);
  return out;
}

// ---- Carrier check: what each carrier should have paid vs what it paid ----
// Each policy is checked against its own history on your statements, as of the newest statement,
// and the results are rolled up by carrier into a "check these" list:
//  - missed:      a residual that was paying on a steady rhythm didn't come in when due (up to three
//                 payments; past that it reads as a lapse, which Retention lists)
//  - short:       the latest residual came in well under the policy's own usual payment
//  - rate:        ...and the commission rate on it fell, on about the same premium
//  - not_started: a policy paid its up-front commission, but its residual hasn't started after the
//                 wait this carrier and line of business usually takes in your book (Medicare Advantage and
//                 Part D start the January after the plan's first year: firstyear.js)
// Left out: policies that were charged back (Chargebacks has them), policies replaced by a newer one
// for the same client and line (a rewrite or re-enrollment, not missing money), drops that land on a
// policy anniversary (renewal rates step down), a drop the premium explains (the client's premium
// went down), and, for `short`, Medicare Advantage and life / final expense, whose first-year
// payouts naturally step down (the same rule as the Audit page's underpayment watch).
const DIP_SKIP = new Set(['Medicare Advantage', 'Life / Final Expense']);
const CHECK_KINDS = ['missed', 'short', 'rate', 'not_started'];
function buildCarrierCheck(records, pols, asOf, opts) {
  opts = opts || {};
  const DAY = 864e5, ms = d => Date.parse(d + 'T00:00:00Z');
  const MAXC = 3;                                   // payments missed before it's a lapse, not a check
  const out = { as_of: asOf || null, total: { expected: 0, paid: 0, gap: 0, count: 0 }, by_kind: {}, carriers: [] };
  for (const k of CHECK_KINDS) out.by_kind[k] = { count: 0, gap: 0 };
  if (!asOf || asOf === '0000-00-00') return out;
  const END = ms(asOf), Y = asOf.slice(0, 4), own = clocks(records), clock = src => (own(src) < asOf ? own(src) : asOf);   // each source to its own newest day
  const normC = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const day = d => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}${String(y) === Y ? '' : ', ' + y}`; };
  const usd = n => '$' + NF2.format(round2(n));
  const pctTxt = p => round2(p) + '%';
  const every = c => (c <= 10 ? 'every week' : c <= 20 ? 'every two weeks' : c <= 45 ? 'every month' : c <= 120 ? 'every quarter' : c <= 220 ? 'every six months' : 'every year');

  // Residual payments per policy (summed per statement), first advance, chargebacks.
  const hist = {}, firstAdv = {}, cbDates = {}, advByCF = {};
  for (const r of records) {
    if (!r || !r.date || r.pending || ms(r.date) > END) continue;
    for (const it of (r.items || [])) {
      if (!it.policy || it.product === 'MISC') continue;
      const pay = num(it.payable), src = it.src || r.sheet || '';
      if (it.section === 'commission') {
        const h = (hist[it.policy] ||= { client: '', carrier: '', product: '', byDate: {}, src: '' });
        h.src = src; if (it.client) h.client = it.client; if (it.carrier) h.carrier = it.carrier; if (it.product) h.product = it.product;
        const e = (h.byDate[r.date] ||= { date: r.date, amt: 0, pct: null, prem: null, big: -Infinity });
        e.amt += pay;
        if (pay > e.big) { e.big = pay; e.pct = num(it.comm_pct) || null; e.prem = num(it.premium) || null; }
      } else if (it.section === 'advances' && pay > 0) {
        const a = firstAdv[it.policy];
        if (!a || r.date < a.date) firstAdv[it.policy] = { date: r.date, src, client: it.client || (a && a.client) || '',
          carrier: it.carrier || (a && a.carrier) || '', product: it.product || (a && a.product) || '', amt: pay };
        else if (r.date === a.date) a.amt += pay;
        (advByCF[normC(it.client) + '|' + productFamily(it.product)] ||= []).push({ policy: it.policy, date: r.date });
      } else if (it.section === 'chargebacks' && pay < 0 && !(opts.parts && opts.parts.has(it.policy))) (cbDates[it.policy] ||= []).push(r.date);
    }
  }
  const P = {};   // policy -> { pays (oldest first), cad (days between payments), ... }
  const resStartByCF = {};
  for (const [pol, h] of Object.entries(hist)) {
    const pays = Object.values(h.byDate).filter(e => e.amt > 0.005).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!pays.length) continue;
    const gaps = [];
    for (let i = Math.max(1, pays.length - 6); i < pays.length; i++) gaps.push((ms(pays[i].date) - ms(pays[i - 1].date)) / DAY);
    const cad = gaps.length ? Math.max(7, Math.round(median(gaps))) : null;
    const fam = productFamily(h.product);
    P[pol] = { ...h, family: fam, pays, cad };
    (resStartByCF[normC(h.client) + '|' + fam] ||= []).push({ policy: pol, date: pays[0].date });
  }
  const polInfo = {};
  for (const p of (pols || [])) if (p.policy) polInfo[p.policy] = p;
  // Replaced by a newer policy for the same client and line (a rewrite or an annual re-enrollment).
  const replaced = (pol, client, fam, after) => {
    const p = polInfo[pol];
    if (p && (p.reenrolled || p.loss_type === 'rewrite')) return true;
    const k = normC(client) + '|' + fam, from = ms(after) - 150 * DAY, own = firstAdv[pol] && firstAdv[pol].date;
    return (advByCF[k] || []).some(a => a.policy !== pol && ms(a.date) >= from && (!own || a.date > own))
      || (resStartByCF[k] || []).some(a => a.policy !== pol && ms(a.date) >= ms(after) - 60 * DAY);
  };
  const chargedBack = (pol, since) => (cbDates[pol] || []).some(d => !since || ms(d) >= ms(since));
  // Policy year a date falls in, when the start (first advance) is known.
  const polYear = (pol, d) => { const a = firstAdv[pol]; if (!a) return null;
    const [y, m, dd] = a.date.split('-').map(Number), [y2, m2, d2] = d.split('-').map(Number);
    return y2 - y - ((m2 < m || (m2 === m && d2 < dd)) ? 1 : 0); };

  // What a new policy's residual usually looks like in this book: how long after the advance it
  // starts, how often it pays, and how big it is next to the advance. By carrier + line, else by line.
  const lag = {};
  for (const [pol, a] of Object.entries(firstAdv)) {
    const p = P[pol]; if (!p) continue;
    const d = (ms(p.pays[0].date) - ms(a.date)) / DAY;
    if (!(d > 0 && d <= 450) || !(a.amt > 0)) continue;
    const fam = productFamily(a.product || p.product);
    const typical = median(p.pays.slice(0, 3).map(x => x.amt));
    for (const k of [(a.carrier || p.carrier) + '|' + fam, '*|' + fam])
      (lag[k] ||= []).push({ days: d, cad: p.cad || 30, ratio: typical / a.amt });
  }
  const lagSeen = new Map(), lagOf = L => { let m = lagSeen.get(L); if (!m) { const days = L.map(x => x.days).sort((x, y) => x - y); m = { days, typ: Math.round(median(days)), cad: Math.round(median(L.map(x => x.cad))), ratio: median(L.map(x => x.ratio)) }; lagSeen.set(L, m); } return m; };   // worked out once for each carrier and line
  const lagFor = (carrier, fam) => [carrier + '|' + fam, '*|' + fam].map(k => lag[k]).find(s => s && s.length >= 3) || null;

  const items = [];
  const add = (kind, pol, o) => items.push({ kind, policy: pol, ...o,
    expected: round2(o.expected), paid: round2(o.paid), gap: round2(o.expected - o.paid) });

  // missed: was paying on a rhythm, then didn't come in when due
  const payingNow = {};   // carrier -> policies paying on a rhythm lately (current or just missed)
  for (const [pol, p] of Object.entries(P)) {
    if (p.pays.length < 2 || !p.cad) continue;
    const to = clock(p.src), T = ms(to);
    const last = p.pays[p.pays.length - 1], grace = Math.max(10, Math.round(p.cad * 0.35));
    const due = ms(last.date) + p.cad * DAY;
    const missed = T > due + grace * DAY ? Math.floor((T - due) / (p.cad * DAY)) + 1 : 0;
    if (missed <= MAXC) (payingNow[p.carrier || 'Other'] ||= new Set()).add(pol);
    if (!missed || missed > MAXC) continue;
    if (chargedBack(pol, new Date(ms(last.date) - 45 * DAY).toISOString().slice(0, 10)) || replaced(pol, p.client, p.family, last.date)) continue;
    if (opts.ended && nopay.unpaid(opts.ended(p.carrier, p.family), last.date, null, 62)) continue;   // the carrier pays nothing on this line any more
    const per = median(p.pays.slice(-3).map(x => x.amt));
    add('missed', pol, { client: p.client, carrier: p.carrier || 'Other', product: p.product, family: p.family,
      last_paid: last.date, due: new Date(due).toISOString().slice(0, 10), missed, usual: round2(per),
      expected: per * missed, paid: 0,
      why: `Paid about ${usd(per)} ${every(p.cad)} through ${day(last.date)}; nothing since. ${missed === 1 ? 'One payment' : missed === 2 ? 'Two payments' : 'Three payments'} due by ${day(to)}.` });
  }

  // short / rate: the latest payment came in well under the policy's own usual
  for (const [pol, p] of Object.entries(P)) {
    if (p.pays.length < 4 || !p.cad || DIP_SKIP.has(p.family)) continue;
    const T = ms(clock(p.src)), last = p.pays[p.pays.length - 1], prev = p.pays.slice(-7, -1);
    if ((T - ms(last.date)) / DAY > p.cad + Math.max(10, Math.round(p.cad * 0.35))) continue;   // not paying now: see missed
    const usual = median(prev.map(x => x.amt)), paid = last.amt;
    if (!(paid < usual * 0.8 && usual - paid >= 5)) continue;
    if (chargedBack(pol, new Date(T - 60 * DAY).toISOString().slice(0, 10))) continue;
    const py = polYear(pol, last.date), pyPrev = polYear(pol, prev[prev.length - 1].date);
    if (py != null && pyPrev != null && py > pyPrev) continue;                                 // renewal step-down on the anniversary
    const prems = prev.map(x => x.prem).filter(Boolean), pcts = prev.map(x => x.pct).filter(Boolean);
    const premB = prems.length ? median(prems) : null, pctB = pcts.length ? median(pcts) : null;
    if (premB && last.prem && last.prem < premB * 0.9 && paid / usual >= (last.prem / premB) * 0.9) continue;   // the premium went down
    const rateCut = pctB && last.pct && last.pct < pctB * 0.9;
    add(rateCut ? 'rate' : 'short', pol, { client: p.client, carrier: p.carrier || 'Other', product: p.product, family: p.family,
      last_paid: last.date, usual: round2(usual), expected: usual, paid,
      rate_now: rateCut ? last.pct : null, rate_before: rateCut ? pctB : null,
      why: rateCut
        ? `Commission rate fell to ${pctTxt(last.pct)} from ${pctTxt(pctB)}${premB && last.prem && Math.abs(last.prem - premB) <= premB * 0.1 ? ' on the same premium' : ''}: paid ${usd(paid)} on ${day(last.date)}, usually ${usd(usual)}.`
        : `Paid ${usd(paid)} on ${day(last.date)}; it usually pays ${usd(usual)}.` });
  }

  // not_started: up-front commission paid, residual hasn't started after the usual wait
  const F = opts.firstYear || firstYear(records, productFamily);
  for (const [pol, a] of Object.entries(firstAdv)) {
    if (P[pol]) continue;
    const to = clock(a.src), T = ms(to), fam = productFamily(a.product), carrier = a.carrier || 'Other';
    if (chargedBack(pol) || replaced(pol, a.client, fam, a.date)) continue;
    const L = lagFor(carrier, fam), M = L && lagOf(L);
    let due, cad, why;
    const from = F.due(carrier, a.product, a.date), end = opts.ended && opts.ended(carrier, fam);
    if (end && (from || to) >= end) continue;                // the carrier pays nothing on this line any more
    if (from && !(fam !== 'Medicare Advantage' && L && F.early(carrier, fam))) {
      if ((lag['*|' + fam] || []).length < 3) continue;   // this book doesn't get residual on that line (or too little to know)
      due = ms(from);
      cad = L ? M.cad : 30;
      const y = Number(from.slice(0, 4)), line = fam === 'Medicare Advantage' ? fam : 'Part D';
      why = `Written ${day(a.date)}. ${y - Number(a.date.slice(0, 4)) > 1 ? `The plan's first year is ${y - 1}, so ${line} residual starts in January ${y}` : `${line} residual starts the January after it's written`}; none by ${day(to)}.`;
    } else {
      if (!L) continue;                           // no history of this line paying residual: nothing to expect
      const days = M.days, typ = M.typ;
      const p75 = Math.round(days[Math.min(days.length - 1, Math.floor(days.length * 0.75))]);
      due = ms(a.date) + p75 * DAY;
      cad = M.cad;
      why = `Written ${day(a.date)}. ${carrier} ${fam} residual usually starts about ${typ} days after the advance; none after ${Math.round((T - ms(a.date)) / DAY)} days.`;
    }
    const grace = Math.max(14, Math.round(cad * 0.35));
    if (T <= due + grace * DAY) continue;
    const missed = Math.floor((T - due) / (cad * DAY)) + 1;
    if (missed > MAXC) continue;
    const ratio = L ? M.ratio : 0, per = ratio * a.amt;
    if (!(per >= 1)) continue;
    add('not_started', pol, { client: a.client, carrier, product: a.product, family: fam, written: a.date,
      due: new Date(due).toISOString().slice(0, 10), missed, usual: round2(per), expected: per * missed, paid: 0, why });
  }

  // Roll up by carrier. When most of a carrier's paying policies all missed at once, it's more
  // likely a late or missing carrier payment than that many clients leaving at once.
  const C = {};
  for (const it of items) {
    const c = (C[it.carrier] ||= { carrier: it.carrier, count: 0, expected: 0, paid: 0, gap: 0, kinds: {}, items: [] });
    c.count++; c.expected += it.expected; c.paid += it.paid; c.gap += it.gap; c.items.push(it);
    c.kinds[it.kind] = (c.kinds[it.kind] || 0) + 1;
    out.by_kind[it.kind].count++; out.by_kind[it.kind].gap += it.gap;
    out.total.expected += it.expected; out.total.paid += it.paid; out.total.gap += it.gap; out.total.count++;
  }
  const res30 = {};
  for (const r of records) if (r && r.date && !r.pending && ms(r.date) <= END)
    for (const it of (r.items || [])) if (it.section === 'commission' && ms(clock(it.src || r.sheet)) - ms(r.date) < 30 * DAY) res30[it.carrier || 'Other'] = (res30[it.carrier || 'Other'] || 0) + num(it.payable);
  const LIST = opts.list || 200;
  out.carriers = Object.values(C).map(c => {
    const paying = (payingNow[c.carrier] || new Set()).size, missed = c.kinds.missed || 0;
    return { carrier: c.carrier, count: c.count, expected: round2(c.expected), paid: round2(c.paid), gap: round2(c.gap),
      kinds: c.kinds, paying, batch: missed >= 3 && paying > 0 && missed / paying >= 0.5,
      residual_30d: round2(res30[c.carrier] || 0),
      items: c.items.sort((a, b) => b.gap - a.gap || (a.client < b.client ? -1 : 1)).slice(0, LIST) };
  }).sort((a, b) => b.gap - a.gap || a.carrier.localeCompare(b.carrier));
  for (const k of ['expected', 'paid', 'gap']) out.total[k] = round2(out.total[k]);
  for (const k of CHECK_KINDS) out.by_kind[k].gap = round2(out.by_kind[k].gap);
  return out;
}

// ---- Client history: every payment and status change, policy by policy ----
// What a client's policies did over time, for the client's page: when each was written, residual
// runs (a run of payments at the same amount collapses to one row: "11 payments of $27.30"),
// amount changes, gaps where residual didn't come, chargebacks, and how it ended (stopped,
// rewritten into another policy, or MA residual still to start in January). Lines are matched to
// a client's policy by number and client name; a chargeback filed under another spelling of the
// name still finds the policy when only one client has that number. Events are oldest first;
// each has k (kind), p (policy), d (date), and where it applies e (end date), a (amount),
// n (payments), u (usual payment), w (the usual payment before an amount change), days, missed, to.
const HISTORY_RANK = { written: 0, advance: 1, residual: 2, gap: 3, chargeback: 4, waiting: 5, stopped: 6, rewritten: 7 };
const HISTORY_MAX = 150;   // per client, newest kept
function buildClientHistory(records, pols) {
  const byNum = {};
  for (const p of pols) if (p.policy) (byNum[p.policy] ||= []).push(p);
  const lines = new Map();   // pol object -> { advances: Map(date->sum), residual: Map, chargebacks: Map }
  for (const r of records) {
    if (r.pending || !r.date) continue;
    for (const it of (r.items || [])) {
      const cands = it.policy && byNum[it.policy];
      if (!cands) continue;
      const name = (it.client || '').trim();
      const p = cands.find(q => q.client === name) || (cands.length === 1 ? cands[0] : null);
      if (!p) continue;
      const kind = it.section === 'advances' ? 'advances' : it.section === 'commission' ? 'residual' : it.section === 'chargebacks' ? 'chargebacks' : null;
      if (!kind) continue;
      if (!lines.has(p)) lines.set(p, { advances: new Map(), residual: new Map(), chargebacks: new Map() });
      const m = lines.get(p)[kind];
      m.set(r.date, (m.get(r.date) || 0) + num(it.payable));
    }
  }
  const dayGap = (a, b) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5;
  const sortedEntries = m => [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const out = {};
  for (const p of pols) {
    const L = lines.get(p) || { advances: new Map(), residual: new Map(), chargebacks: new Map() };
    const ev = [];
    sortedEntries(L.advances).forEach(([d, a], i) => { if (Math.abs(a) >= 0.005) ev.push({ k: i ? 'advance' : 'written', p: p.policy, d, a: round2(a) }); });
    // Residual: collapse runs of payments at the same amount; a gap well past the policy's own
    // rhythm (one or more payments that didn't come) or an amount change starts a new run.
    const pays = sortedEntries(L.residual).filter(([, a]) => Math.abs(a) >= 0.005);
    const gaps = []; for (let i = 1; i < pays.length; i++) gaps.push(dayGap(pays[i - 1][0], pays[i][0]));
    const cadence = gaps.length ? Math.max(7, median(gaps)) : 30;
    // run.sorted keeps the run's amounts in order, so its median is a lookup, not a sort per payment
    let run = null;
    const runMedian = s => { const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
    const close = () => { if (run) { ev.push({ k: 'residual', p: p.policy, d: run.d, e: run.e, n: run.amts.length,
      a: round2(run.amts.reduce((s, x) => s + x, 0)), u: round2(runMedian(run.sorted)), ...(run.w != null ? { w: run.w } : {}), ...(run.resumed ? { resumed: true } : {}) }); } };
    for (let i = 0; i < pays.length; i++) {
      const [d, a] = pays[i];
      const g = i ? gaps[i - 1] : 0;
      const isGap = i > 0 && g > cadence * 1.6 && g - cadence >= 20;
      const usual = run ? runMedian(run.sorted) : null;
      const changed = run && Math.abs(a - usual) > Math.max(1, Math.abs(usual) * 0.1);
      if (!run || isGap || changed) {
        close();
        if (isGap) ev.push({ k: 'gap', p: p.policy, d: pays[i - 1][0], e: d, days: Math.round(g), missed: Math.max(1, Math.round(g / cadence) - 1) });
        run = { d, e: d, amts: [a], sorted: [a], w: changed && !isGap ? round2(usual) : null, resumed: isGap };
      } else {
        run.e = d; run.amts.push(a);
        let j = run.sorted.length; while (j > 0 && run.sorted[j - 1] > a) j--;
        run.sorted.splice(j, 0, a);
      }
    }
    close();
    for (const [d, a] of sortedEntries(L.chargebacks)) if (Math.abs(a) >= 0.005) ev.push({ k: 'chargeback', p: p.policy, d, a: round2(a), ...(p.part ? { part: p.part.kind } : {}) });
    // How it ends (or what it's waiting for).
    const lastLine = [L.advances, L.residual, L.chargebacks].reduce((m, x) => { for (const d of x.keys()) if (d > m) m = d; return m; }, '');
    if (p.loss_type === 'rewrite' && p.rewritten_into) ev.push({ k: 'rewritten', p: p.policy, d: p.lastResidual || lastLine || p.firstAdvance, to: p.rewritten_into,
      ...(p.moved ? { moved: p.moved.note } : {}) });
    else if (!p.hasChargeback && p.status === 'No' && p.lastResidual) ev.push({ k: 'stopped', p: p.policy, d: p.lastResidual });
    else if (p.status === 'Yes' && !pays.length && p.residualFrom)
      ev.push({ k: 'waiting', p: p.policy, d: p.firstAdvance, from: p.residualFrom.slice(0, 7) });
    (out[p.client] ||= []).push(...ev);
  }
  for (const c of Object.keys(out)) {
    out[c].sort((x, y) => { const a = x.e || x.d, b = y.e || y.d;
      return a < b ? -1 : a > b ? 1 : (HISTORY_RANK[x.k] - HISTORY_RANK[y.k]) || (x.p < y.p ? -1 : x.p > y.p ? 1 : 0); });
    if (out[c].length > HISTORY_MAX) out[c] = out[c].slice(-HISTORY_MAX);
  }
  return out;
}

// The first and last statement, and the calendar months from one to the other (both counted).
function historyOf(records) {
  const d = records.map(r => r.date).filter(Boolean).sort(), first = d[0] || null, last = d[d.length - 1] || null, m = x => +x.slice(0, 4) * 12 + +x.slice(5, 7);
  return { first, last, months: first ? m(last) - m(first) + 1 : 0 };
}
const isEarly = records => historyOf(records).months < 3 || records.length < 5;

function buildSummary(allRecords, config) {
  config = config || {};
  // Work on deep-ish clones so this module never mutates the server's parse cache.
  const { kept: countedRecords, out: takenOut } = aside.split(allRecords, config);   // taken out by hand on the Review page: in no figure
  const { records: oneName, joined: joinedNames } = sameperson.apply(countedRecords, config);
  const cloned = oneName.map(r => ({ ...r, items: (r.items || []).map(it => ({ ...it })) }));

  // "Teach the carrier": the user can map a keyword to a carrier name for lines that fell to
  // "Other". Applied here, before anything downstream, so every view uses the corrected carrier.
  const carrierMap = Array.isArray(config.carrier_map) ? config.carrier_map.filter(m => m && m.kw && m.name) : [];
  if (carrierMap.length) for (const r of cloned) for (const it of (r.items || [])) if (it.carrier === 'Other') {
    const hay = `${it.policy || ''} ${it.product || ''} ${it.client || ''}`.toUpperCase();
    const hit = carrierMap.find(m => hay.includes(String(m.kw).toUpperCase()));
    if (hit) it.carrier = hit.name;
  }
  // Unresolved "Other" lines, grouped so the UI can offer a mapping for each.
  const otherGroups = {};
  for (const r of cloned) for (const it of (r.items || [])) if (it.carrier === 'Other' && (it.section === 'advances' || it.section === 'commission' || it.section === 'chargebacks')) {
    const key = ((String(it.product || it.policy || '').toUpperCase().match(/[A-Z][A-Z0-9&-]{2,}/) || ['OTHER'])[0]);
    const e = (otherGroups[key] ||= { key, count: 0, dollars: 0, sample: `${it.product || it.policy || ''}`.trim().slice(0, 40) });
    e.count++; e.dollars += Math.abs(it.payable || 0);
  }
  const unknownCarriers = Object.values(otherGroups).map(e => ({ ...e, dollars: round2(e.dollars) }))
    .sort((a, b) => b.dollars - a.dollars).slice(0, 20);

  // Distinct statement holders (name + any LLC) across the whole book — used to offer a
  // "view" selector when an agent runs both a personal and an LLC statement each period.
  const holdersAvailable = [...new Set(cloned.filter(r => r.holder).map(r => r.holder))].sort();
  // "holder" view: '__all__' (combined, the default) merges the personal + LLC books; a
  // specific holder name narrows every figure to just that book.
  const holderView = (config.holder && config.holder !== '__all__' && holdersAvailable.includes(config.holder))
    ? config.holder : '__all__';
  const keep = r => holderView === '__all__' || r.holder === holderView;

  // Merge same-period statements, then keep undated records OUT of the time-based rollups below
  // (a statement whose date couldn't be read can't be placed on a timeline). They're still caught
  // by the Review page's "no date" flag, so the user can fix them.
  const mergedRecs = mergeByPeriod(cloned.filter(r => !r.pending && keep(r)));
  const records = mergedRecs.filter(r => r.date);
  const undatedRecs = mergedRecs.filter(r => !r.date);
  const pendingRecs = cloned.filter(r => r.pending && keep(r));

  // ---- shared cadence-gap analysis (one source of truth for Review AND Audit) ----
  // Covered weeks = EVERY uploaded statement date — non-pending AND pending/no-pay, which
  // are still issued statements. A flat, sorted, cross-year list, so a gap that straddles a
  // year boundary (e.g. Dec 28 -> Jan 11) is detected too. Gaps use a cadence-derived
  // threshold (not a hardcoded day count), and carry whether the user dismissed them.
  const _gapDates = [...new Set([
    ...ownStatements(records).filter(r => r.date).map(r => r.date),
    ...pendingRecs.filter(r => r.date).map(r => r.date),
  ])].sort();
  const _gapDaily = [];
  for (let i = 1; i < _gapDates.length; i++) _gapDaily.push((Date.parse(_gapDates[i]) - Date.parse(_gapDates[i - 1])) / 864e5);
  const gapCadence = median(_gapDaily);
  const dismissedGaps = new Set((Array.isArray(config.dismissed_gaps) ? config.dismissed_gaps : []).map(String));
  const cadenceGapList = [];
  if (_gapDates.length >= 4 && gapCadence > 0 && gapCadence <= 45) {
    const stepMs = Math.round(gapCadence) * 864e5;
    for (let i = 1; i < _gapDates.length; i++) {
      const g = (Date.parse(_gapDates[i]) - Date.parse(_gapDates[i - 1])) / 864e5;
      if (g <= gapCadence * 1.7) continue;
      const key = _gapDates[i - 1] + '|' + _gapDates[i];
      const expected = [];
      const start = Date.parse(_gapDates[i - 1] + 'T00:00:00Z'), end = Date.parse(_gapDates[i] + 'T00:00:00Z');
      for (let t = start + stepMs; t < end - stepMs * 0.4 && expected.length < 24; t += stepMs)
        expected.push(new Date(t).toISOString().slice(0, 10));
      cadenceGapList.push({ after: _gapDates[i - 1], before: _gapDates[i], days: Math.round(g),
        missing_est: Math.max(1, expected.length || Math.round(g / gapCadence) - 1), key, expected,
        dismissed: dismissedGaps.has(key) });
    }
  }
  const activeGaps = cadenceGapList.filter(g => !g.dismissed);

  const reclass = reclassifyMA(records, config.ma_reclass);
  const bonusInfo = classifyBonuses(records);

  const byYear = {};
  // Only records with a real year go into the per-year rollups; an undated/yearless record
  // (e.g. a statement whose date couldn't be read) would otherwise create a NaN year bucket
  // and crash the rollup below.
  for (const r of records) if (r.year != null && isFinite(r.year)) (byYear[r.year] ||= []).push(r);
  const allYears = Object.keys(byYear).map(Number).sort((a, b) => a - b);

  // ---- bonuses & overrides (separated out of residual) ----
  const bonusItems = [];
  for (const r of records) for (const it of (r.items || [])) if (it.section === 'bonus')
    bonusItems.push({ date: r.date, year: r.year, kind: it.bonus_kind || 'Other comp',
      carrier: it.carrier, client: it.client, product: it.product, amount: round2(it.payable) });
  const bKind = {}, bYear = {}, bSeries = {};
  for (const b of bonusItems) {
    (bKind[b.kind] ||= { kind: b.kind, total: 0, count: 0 });
    bKind[b.kind].total += b.amount; bKind[b.kind].count++;
    bYear[b.year] = (bYear[b.year] || 0) + b.amount;
    bSeries[b.date] = (bSeries[b.date] || 0) + b.amount;
  }
  const bonuses = {
    total: round2(bonusItems.reduce((s, b) => s + b.amount, 0)),
    count: bonusItems.length,
    by_kind: Object.values(bKind).map(k => ({ ...k, total: round2(k.total) })).sort((a, b) => b.total - a.total),
    by_year: Object.fromEntries(allYears.map(y => [y, round2(bYear[y] || 0)])),
    series: Object.entries(bSeries).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, amount]) => ({ date, amount: round2(amount) })),
    top: bonusItems.slice().sort((a, b) => b.amount - a.amount).slice(0, 30),
    items: bonusItems.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
  };

  // ---- trips / 1099 incentives ----
  // The imputed value you won (positive legs only; the offsetting reversal is excluded).
  // Carved out of income/chargebacks; surfaced here and added back into the tax base, since
  // the imputed value IS taxable 1099 income.
  const tripItems = [];
  for (const r of records) for (const it of (r.items || [])) if (it.section === 'trip' && it.payable > 0)
    tripItems.push({ date: r.date, year: r.year, carrier: it.carrier, client: it.client,
      product: it.product, amount: round2(it.payable) });
  const tByYear = {};
  for (const t of tripItems) tByYear[t.year] = (tByYear[t.year] || 0) + t.amount;
  const trips = {
    total: round2(tripItems.reduce((s, t) => s + t.amount, 0)),   // imputed value won
    count: tripItems.length,
    by_year: Object.fromEntries(allYears.map(y => [y, round2(tByYear[y] || 0)])),
    items: tripItems.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
  };

  // ---- per-year rollups (with authoritative YTD from latest statement) ----
  const years = [];
  for (const year of allYears) {
    const recs = byYear[year];
    const adv = recs.reduce((s, r) => s + num(r.advances_total), 0);
    const res = recs.reduce((s, r) => s + num(r.residual_total), 0);
    const cbk = recs.reduce((s, r) => s + num(r.chargebacks_total), 0);
    const bon = recs.reduce((s, r) => s + num(r.bonus_total), 0);
    const net = recs.reduce((s, r) => s + num(r.pay_period_net), 0);
    const latest = recs.reduce((a, b) => (a.date > b.date ? a : b)), printed = ownStatements(recs).reduce((a, b) => (a.date > b.date ? a : b));   // only the agency's statements print the year so far
    years.push({
      year, statements: recs.length,
      advances: round2(adv), residual: round2(res), chargebacks: round2(cbk), bonus: round2(bon),
      net: round2(net), gross: round2(adv + res),
      avg_per_statement: recs.length ? round2(net / recs.length) : 0,
      ytd_advances: printed.ytd_advances, ytd_commission: printed.ytd_commission,
      ytd_chargebacks: printed.ytd_chargebacks, ytd_total: printed.ytd_total,
      last_statement: latest.date,
    });
  }

  // ---- enrollments: count a new policy once, on the date of its first advance ----
  const enrollFirst = {};
  for (const r of records) for (const it of (r.items || []))
    if (it.section === 'advances' && it.policy && (!enrollFirst[it.policy] || r.date < enrollFirst[it.policy]))
      enrollFirst[it.policy] = r.date;
  const enrollByDate = {};
  for (const p in enrollFirst) { const d = enrollFirst[p]; enrollByDate[d] = (enrollByDate[d] || 0) + 1; }

  // ---- per-statement time series ----
  const series = records.map(r => ({
    date: r.date, year: r.year, holder: r.holder || '', holders: r.holders || null, merged: !!r.merged, ...(r.sheet ? { sheet: r.sheet } : {}),
    net: num(r.pay_period_net), advances: num(r.advances_total),
    residual: num(r.residual_total), chargebacks: num(r.chargebacks_total),
    bonus: num(r.bonus_total), enrollments: enrollByDate[r.date] || 0,
  }));

  // ---- residual & new-business by carrier ----
  const carrierResidual = {}, carrierNew = {};
  for (const r of records) {
    for (const it of r.items) {
      if (it.section === 'commission') {
        (carrierResidual[it.carrier] ||= {});
        carrierResidual[it.carrier][r.year] = (carrierResidual[it.carrier][r.year] || 0) + it.payable;
      } else if (it.section === 'advances') {
        (carrierNew[it.carrier] ||= {});
        carrierNew[it.carrier][r.year] = (carrierNew[it.carrier][r.year] || 0) + it.payable;
      }
    }
  }
  function carrierTable(src) {
    const rows = [];
    for (const [carrier, ymap] of Object.entries(src)) {
      const row = { carrier, total: round2(Object.values(ymap).reduce((a, b) => a + b, 0)) };
      for (const y of allYears) row[y] = round2(ymap[y] || 0);
      rows.push(row);
    }
    rows.sort((a, b) => b.total - a.total);
    return rows;
  }

  // ---- per-(date, carrier) income so the UI can bucket carrier charts by any timeframe ----
  const csMap = {};
  for (const r of records) {
    for (const it of r.items) {
      if (it.section !== 'advances' && it.section !== 'commission') continue;
      const k = r.date + '|' + it.carrier;
      const e = (csMap[k] ||= { date: r.date, carrier: it.carrier, nb: 0, res: 0 });
      if (it.section === 'advances') e.nb += it.payable; else e.res += it.payable;
    }
  }
  const carrierSeries = Object.values(csMap)
    .map(e => ({ date: e.date, carrier: e.carrier, nb: round2(e.nb), res: round2(e.res) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  // ---- per-policy residual tracker ----
  const polMap = {};
  for (const r of records) {
    for (const it of r.items) {
      if (it.section === 'commission' && it.policy) {
        const p = (polMap[it.policy] ||= { client: '', carrier: '', product: '', years: {}, count: 0, first: r.date, last: r.date });
        if (r.date < p.first) p.first = r.date; if (r.date > p.last) p.last = r.date;
        p.client = it.client || p.client;
        p.carrier = it.carrier;
        p.product = it.product || p.product;
        p.years[r.year] = (p.years[r.year] || 0) + it.payable;
        p.count += 1; p.src = it.src || '';
      }
    }
  }
  const policies = [];
  for (const [policy, d] of Object.entries(polMap)) {
    const row = { policy, client: d.client, carrier: d.carrier, product: d.product,
      type: productFamily(d.product), ...(d.src ? { src: d.src } : {}),
      payments: d.count, total: round2(Object.values(d.years).reduce((a, b) => a + b, 0)) };
    for (const y of allYears) row[y] = round2(d.years[y] || 0);
    policies.push(row);
  }
  policies.sort((a, b) => b.total - a.total);

  // ---- downline: agents you earn an override on -------------------------------
  // Simple, data-driven rule: a writing agent is YOUR downline if they ever appear
  // at level (100) on your statements (they took the full writing comp beneath you).
  // We then roll up ALL of that agent's production as your downline production, and
  // track when they first appeared (when they joined your downline).
  // (memoized per name: the downline pass asks for the same agent names on every line of every statement)
  const memo1 = f => { const m = new Map(); return s => { let v = m.get(s); if (v === undefined) { v = f(s); m.set(s, v); } return v; }; };
  const normName = memo1(s => (s || '').toUpperCase().replace(/[^A-Z]/g, ''));
  const prettyName = memo1(s => (s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())
    .replace(/\bLlc\b/g, 'LLC').replace(/\s+/g, ' ').trim());
  const secKey = s => (s === 'advances' ? 'advances' : s === 'commission' ? 'residual'
    : s === 'chargebacks' ? 'chargebacks' : null);
  // Only actual client policies written by a person count for downline — not house /
  // accounting lines (interest on chargebacks, production bonuses, overrides, earnings
  // adjustments). Those name the "client" after the accounting entry, e.g.
  // "INTEREST, ACC", "BONUS-MCA HUMANA, OVERRIDE", "ADJ ADJUSTMENT, EARNINGS".
  const HOUSE_RE = /\b(INTEREST|BONUS|OVERRIDE|ADJUSTMENT|EARNINGS|COMPENSATION|1099|TRIP|AWARD|CONTEST|EAPP|VBE)\b/i;
  const isRealPolicy = it => !!it.policy && it.product !== 'MISC' && !HOUSE_RE.test(it.client || '');
  // pass 1 — collect every real-policy writing agent, and who ever hits level 100 (auto).
  // Manual overrides from config (downline_include / downline_exclude) then force agents
  // in or out, so you can correct the automatic result.
  const INC = (config.downline_include || []).map(normName).filter(Boolean);
  const EXC = (config.downline_exclude || []).map(normName).filter(Boolean);
  // Agencies / IMOs carry the top (100%) contract level on the statement — they sit ABOVE
  // you in the hierarchy (your upline), not below. The "ever wrote at level 100" rule would
  // otherwise flag them as your downline, so they're hardcoded out no matter the level.
  const HOUSE_AGENTS = new Set(['AMERICANSENIORBENEFITS']);
  const allAgents = {}, autoDL = {}, agentSeen = {};
  for (const r of records) for (const it of (r.items || [])) {
    if (!secKey(it.section) || !isRealPolicy(it)) continue;
    for (const a of (it.agents || [])) {
      const k = normName(a.name); if (!k) continue;
      allAgents[k] = prettyName(a.name);
      if ((a.level || 0) >= 100) autoDL[k] = true;
      const t = (agentSeen[k] ||= { first: r.date, last: r.date, since100: null });
      if (r.date < t.first) t.first = r.date;
      if (r.date > t.last) t.last = r.date;
      if ((a.level || 0) >= 100 && (!t.since100 || r.date < t.since100)) t.since100 = r.date;
    }
  }
  const ME = new Set(records.map(r => normName(r.holder)).filter(Boolean));   // the statements' own name: listed as a writer, you're still not your own downline
  const isDL = {};
  for (const k of Object.keys(allAgents)) {
    let dl = !!autoDL[k] && !ME.has(k);
    if (INC.includes(k)) dl = true;
    if (EXC.includes(k)) dl = false;
    if (HOUSE_AGENTS.has(k)) dl = false;   // the IMO/agency is your upline, never downline
    if (dl) isDL[k] = true;
  }
  // pass 2 — attribute ONLY pure-override production to the downline.
  // When you personally co-write a policy WITH a downline agent, your payable lumps your
  // own split cut together with the override on their cut — the statement never separates
  // the two. So a line only counts as downline-produced when YOU are not on the split.
  // You are off the split when the listed writing-agent levels already sum to >= 100 (you
  // hold no writing share of your own). Lines that sum to < 100 mean you hold the remaining
  // share (you co-wrote it), so they are excluded from downline production.
  const agentMap = {}, dlSeriesMap = {}, dlCarriers = {};
  const dlTotals = { advances: 0, residual: 0, chargebacks: 0, count: 0 };
  const excluded = { advances: 0, residual: 0, chargebacks: 0, count: 0 }; // co-written with you (lumped)
  const dlPolicies = [];
  const mkAgent = name => ({ name, total: 0, advances: 0, residual: 0, chargebacks: 0, count: 0,
    years: {}, carriers: {},
    cw_total: 0, cw_advances: 0, cw_residual: 0, cw_chargebacks: 0, cw_count: 0 }); // cw = co-written w/ you
  for (const r of records) {
    for (const it of (r.items || [])) {
      const sk = secKey(it.section); if (!sk || !isRealPolicy(it) || !it.agents || !it.agents.length) continue;
      const onLine = it.agents.filter(a => isDL[normName(a.name)]);
      if (!onLine.length) continue;                        // no downline agent on this line
      const lvlSum = it.agents.reduce((s, a) => s + (a.level || 0), 0);
      // Two downline agents on one line share it by their listed levels (equally when none is listed), so the
      // agents add up to the line rather than each taking all of it.
      const dlLv = new Map(), dlName = {};
      for (const a of onLine) { const key = normName(a.name); dlLv.set(key, (dlLv.get(key) || 0) + (a.level || 0)); dlName[key] ||= a.name; }
      const lvTot = [...dlLv.values()].reduce((s, v) => s + v, 0);
      const partOf = key => it.payable * (lvTot > 0 ? dlLv.get(key) / lvTot : 1 / dlLv.size);
      if (lvlSum < 100) {                                  // you hold the remainder -> lumped, exclude
        excluded[sk] += it.payable; excluded.count += 1;
        for (const key of dlLv.keys()) {                   // still break the excluded amount out per agent
          const m = (agentMap[key] ||= mkAgent(prettyName(dlName[key]))), part = partOf(key);
          m['cw_' + sk] += part; m.cw_total += part; m.cw_count += 1;
        }
        continue;
      }
      for (const key of dlLv.keys()) {
        const m = (agentMap[key] ||= mkAgent(prettyName(dlName[key]))), part = partOf(key);
        m[sk] += part; m.total += part; m.count += 1;
        m.years[r.year] = (m.years[r.year] || 0) + part;
        m.carriers[it.carrier] = (m.carriers[it.carrier] || 0) + part;
      }
      dlTotals[sk] += it.payable; dlTotals.count += 1;
      (dlSeriesMap[r.date] ||= { advances: 0, residual: 0, chargebacks: 0 })[sk] += it.payable;
      dlCarriers[it.carrier] = (dlCarriers[it.carrier] || 0) + it.payable;
      dlPolicies.push({ date: r.date, year: r.year, policy: it.policy, client: it.client,
        carrier: it.carrier, product: it.product, section: sk, amount: round2(it.payable),
        agents: it.agents.map(a => prettyName(a.name) + ' (' + (a.level || 0) + ')').join(', ') });
    }
  }
  // Roster keeps every flagged downline agent (even one with no pure-override yet), so the
  // hierarchy / drag-and-drop config stays stable. Income comes from qualifying lines only;
  // first/last-seen timing comes from all of their appearances (agentSeen, pass 1).
  const agentList = Object.keys(isDL).map(k => {
    const m = agentMap[k] || mkAgent(allAgents[k]);
    const t = agentSeen[k] || { first: null, last: null, since100: null };
    const row = { name: m.name || allAgents[k], since: t.first, since_100: t.since100, last_seen: t.last,
      manual: !autoDL[k],   // in the downline but never auto-flagged = manually added
      count: m.count, total: round2(m.total), advances: round2(m.advances),
      residual: round2(m.residual), chargebacks: round2(m.chargebacks),
      // co-written with you (excluded from override income above), broken out per agent
      cw_count: m.cw_count, cw_total: round2(m.cw_total), cw_advances: round2(m.cw_advances),
      cw_residual: round2(m.cw_residual), cw_chargebacks: round2(m.cw_chargebacks),
      top_carrier: (Object.entries(m.carriers).sort((a, b) => b[1] - a[1])[0] || ['', 0])[0] };
    for (const y of allYears) row[y] = round2(m.years[y] || 0);
    return row;
  }).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const downlineSeries = Object.entries(dlSeriesMap).sort((a, b) => a[0] < b[0] ? -1 : 1)
    .map(([date, v]) => ({ date, year: Number(date.slice(0, 4)),
      advances: round2(v.advances), residual: round2(v.residual), chargebacks: round2(v.chargebacks),
      net: round2(v.advances + v.residual + v.chargebacks) }));
  dlPolicies.sort((a, b) => (a.date < b.date ? 1 : -1));

  // ---- downline hierarchy ----
  // Every downline agent sits directly under You by default (same level). The user can
  // nest an agent under another via drag-and-drop; those choices persist in config as
  // downline_parents { childName: parentName } and are applied here (with cycle safety).
  const byKey = {}; for (const a of agentList) byKey[normName(a.name)] = a;
  const rawParents = (config.downline_parents && typeof config.downline_parents === 'object') ? config.downline_parents : {};
  const parentOf = {};
  for (const a of agentList) {
    const k = normName(a.name);
    const pk = rawParents[a.name] ? normName(rawParents[a.name]) : null;
    parentOf[k] = (pk && byKey[pk] && pk !== k) ? pk : 'YOU'; // parent must be another downline agent
  }
  for (const c of Object.keys(parentOf)) {      // break any cycles -> attach to You
    let x = parentOf[c]; const chain = new Set([c]);
    while (x && x !== 'YOU') { if (chain.has(x)) { parentOf[c] = 'YOU'; break; } chain.add(x); x = parentOf[x]; }
  }
  function buildNode(key) {
    const a = byKey[key];
    const children = Object.keys(parentOf).filter(k => parentOf[k] === key).map(buildNode)
      .sort((x, y) => Math.abs(y.total) - Math.abs(x.total));
    const descendants = children.reduce((s, c) => s + 1 + c.descendants, 0);
    return { name: a.name, total: a.total, count: a.count, since: a.since, since_100: a.since_100,
      advances: a.advances, residual: a.residual, chargebacks: a.chargebacks, children, descendants };
  }
  const roots = Object.keys(parentOf).filter(k => parentOf[k] === 'YOU').map(buildNode)
    .sort((x, y) => Math.abs(y.total) - Math.abs(x.total));
  const hierarchy = { name: 'You', children: roots,
    descendants: roots.reduce((s, c) => s + 1 + c.descendants, 0) };

  const downline = {
    rule: 'Flagged as downline when an agent ever writes at level (100). Income counts only ' +
      'pure-override policies — those where you are NOT on the split (listed writing-agent ' +
      'levels sum to 100), because a policy you co-wrote lumps your own cut in with the override.',
    totals: { advances: round2(dlTotals.advances), residual: round2(dlTotals.residual),
      chargebacks: round2(dlTotals.chargebacks),
      net: round2(dlTotals.advances + dlTotals.residual + dlTotals.chargebacks), count: dlTotals.count },
    // Production you co-wrote with a downline agent (levels < 100): the override can't be
    // separated from your own split cut, so it's excluded above and reported here for context.
    co_written: { advances: round2(excluded.advances), residual: round2(excluded.residual),
      chargebacks: round2(excluded.chargebacks),
      net: round2(excluded.advances + excluded.residual + excluded.chargebacks), count: excluded.count },
    by_carrier: Object.entries(dlCarriers).map(([carrier, v]) => ({ carrier, total: round2(v) }))
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total)),
    agents: agentList,
    agent_count: agentList.length,
    hierarchy,
    candidates: Object.entries(allAgents).filter(([k]) => !isDL[k]).map(([, v]) => v)
      .sort((a, b) => (a < b ? -1 : 1)),
    manual_include: config.downline_include || [],
    manual_exclude: config.downline_exclude || [],
    manual_parents: config.downline_parents || {},
    series: downlineSeries,
    policies: dlPolicies.slice(0, 500),
  };

  // ---- monthly breakdown (year-month buckets) ----
  const mMap = {};
  for (const r of records) {
    const key = r.date.slice(0, 7); // YYYY-MM
    const m = (mMap[key] ||= { year: r.year, month: Number(r.date.slice(5, 7)),
      advances: 0, residual: 0, chargebacks: 0, bonus: 0, net: 0, statements: 0 });
    m.advances += num(r.advances_total); m.residual += num(r.residual_total);
    m.chargebacks += num(r.chargebacks_total); m.bonus += num(r.bonus_total); m.net += num(r.pay_period_net);
    m.statements += 1;
  }
  const monthly = Object.entries(mMap).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([key, m]) => ({
    key, year: m.year, month: m.month, label: `${MONTHS[m.month - 1]} ${m.year}`,
    month_name: MONTHS[m.month - 1],
    advances: round2(m.advances), residual: round2(m.residual),
    chargebacks: round2(m.chargebacks), bonus: round2(m.bonus), net: round2(m.net),
    gross: round2(m.advances + m.residual), statements: m.statements,
  }));

  // ---- cumulative-by-year (day-of-year keyed for overlay) ----
  const cumulativeByYear = {};
  for (const year of allYears) {
    const recs = byYear[year].slice().sort((a, b) => a.date < b.date ? -1 : 1);
    let cNet = 0, cRes = 0, cAdv = 0;
    cumulativeByYear[year] = recs.map(r => {
      cNet += num(r.pay_period_net); cRes += num(r.residual_total); cAdv += num(r.advances_total);
      return { date: r.date, doy: dayOfYear(r.date),
        net: round2(cNet), residual: round2(cRes), advances: round2(cAdv) };
    });
  }

  // ---- residual run-rate projection ----
  const slices = bySource(records), clockOf = clocks(records);
  // Carriers that pay every quarter or once a year (rhythm.js): their policies count at a year's worth of their own payments for
  // as long as they are on time; 90 days of statements hold one such payment, or none.
  const ended = nopay.endsFor(config);
  const starts = firstYear(records, productFamily);   // when a Medicare Advantage or Part D plan starts to pay residual
  const pace = rhythm(records), slowLines = [];
  for (const r of records) for (const it of (r.items || [])) if (it.section === 'commission' && it.policy && pace.every(it.policy, it.carrier, it.product)) {
    const src = r.sheet || it.src || ''; slowLines.push({ src, date: r.date, v: num(it.payable), policy: it.policy });
  }
  // What the book pays a year by the statements up to a day, or up to the newest: the same sum for both (growth.js draws the days before)
  const rateAt = upto => {
    const runrate = { window_days: 0, residual_in_window: 0, monthly: 0, annual: 0, recent_monthly: [], last_date: null }, SL = upto ? slices.filter(x => x.date <= upto) : slices, slow = upto ? slowLines.filter(x => x.date <= upto) : slowLines;
    const lastDate = SL.reduce((a, r) => (r.date > a ? r.date : a), ''), newest = new Map(), slowLast = new Map(); if (!lastDate) return runrate;
    if (upto) for (const x of SL) if (!(newest.get(x.src) >= x.date)) newest.set(x.src, x.date); const clockAt = src => (upto ? newest.get(src) || lastDate : clockOf(src));
    for (const x of slow) if (!slowLast.has(x.policy) || slowLast.get(x.policy).d < x.date) slowLast.set(x.policy, { d: x.date, src: x.src });
    const dayMs = d => Date.parse(d + 'T00:00:00Z');
    runrate.last_date = lastDate;
    const windowDays = 90, MONTH_DAYS = 365 / 12;
    // each source over its own last 90 days; one that stopped long before the newest of all has ended
    let perDay = 0, resAll = 0, most = -1;
    for (const src of new Set(SL.map(x => x.src))) {
      const lastMs = dayMs(clockAt(src)), cutoff = lastMs - windowDays * 86400000;
      if (dayMs(lastDate) - lastMs > STOPPED * 86400000) continue;
      const inWin = SL.filter(x => x.src === src && dayMs(x.date) >= cutoff);
      const resWin = inWin.reduce((s, r) => s + r.residual_total, 0) - slow.reduce((s, x) => s + (x.src === src && dayMs(x.date) >= cutoff ? x.v : 0), 0);
      const firstMs = inWin.length ? Math.min(...inWin.map(x => dayMs(x.date))) : lastMs;
      // N statements pay for N pay periods, but first-to-last spans only N-1 of them: add one average period, or
      // weekly statements read ~8% high (13 weeks of pay over 12 weeks of days).
      const rawSpan = Math.round((lastMs - firstMs) / 86400000);
      // One statement alone: a month of residual, as most carriers pay it. A single list somebody added says nothing about
      // how often it comes, so it counts as a whole window. Two that came days apart are never less than two weeks of pay.
      const spanDays = inWin.length > 1 && rawSpan > 0 ? Math.max(14, rawSpan * inWin.length / (inWin.length - 1)) : src === '' ? MONTH_DAYS : windowDays;
      perDay += resWin / spanDays; resAll += resWin;
      if (resWin > most || src === '') { most = src === '' ? Infinity : resWin; runrate.window_days = Math.round(spanDays); }
    }
    for (const [pol, x] of slowLast) {
      const last = pace.pays(pol).filter(y => !upto || y.d <= upto).slice(-4), every = pace.every(pol);
      if (last.length && dayMs(clockAt(x.src)) - dayMs(x.d) <= pace.wait(pol) * 86400000) perDay += last.reduce((s, y) => s + y.v, 0) / last.length / every;
    }
    runrate.residual_in_window = round2(resAll);
    runrate.monthly = round2(perDay * 30.437);
    runrate.annual = round2(perDay * 365);
    return runrate;
  };
  const runrate = rateAt();
  if (records.length) runrate.recent_monthly = monthly.slice(-6).map(m => ({ label: m.label, residual: m.residual }));

  const latestPending = pendingRecs.length
    ? pendingRecs.reduce((a, b) => (a.date > b.date ? a : b)) : null;

  // ---------------- PROJECTIONS & INSIGHTS ----------------
  const clamp = (x, lo, hi) => (x == null ? null : Math.min(hi, Math.max(lo, x)));
  const curYear = allYears.length ? allYears[allYears.length - 1] : new Date().getFullYear();
  const curRecs = byYear[curYear] || [];
  const lastStmtMonth = curRecs.length ? Math.max(...curRecs.map(r => Number(r.date.slice(5, 7)))) : 12;
  // the newest day: the agency's own statements say how far the year is in, unless a list has started a new one
  const newestISO = records.reduce((a, r) => (r.date > a ? r.date : a), ''), ownISO = clockOf('');
  const lastISO = ownISO.slice(0, 4) === newestISO.slice(0, 4) ? ownISO : newestISO;
  const firstISO = ownStatements(records).reduce((a, r) => (!a || r.date < a ? r.date : a), '');
  const isoMs = d => Date.parse(d + 'T00:00:00Z'), DAYMS = 86400000, iso = t => new Date(t).toISOString().slice(0, 10);
  const dayNo = d => Math.round((isoMs(d) - Date.UTC(Number(d.slice(0, 4)), 0, 1)) / DAYMS) + 1;
  const curThrough = lastISO ? dayNo(lastISO) : 365;
  // Statements still to come this year: weekly ones run to its last week, and a monthly one that came on December 15 was the
  // year's last. The agency's own statements and each company's lists by the days theirs usually come; one that has stopped
  // isn't waited for, and with fewer than four of them nobody can say.
  const moreDue = () => { const by = new Map(); const see = (k, d) => (by.get(k) || by.set(k, new Set()).get(k)).add(d);
    for (const r of records) { if (!r.sheet) see('', r.date); if (r.sheet || r.lists) for (const it of r.items || []) if (it.src || r.sheet) see(it.src || r.sheet, r.date); }   // lists of one day are one record (clocks in clients.js)
    return [...by.values()].some(s => { const l = [...s].sort(), gaps = l.slice(-9).map((d, i, a) => i ? (isoMs(d) - isoMs(a[i - 1])) / DAYMS : 0).slice(1); if (l.length < 4) return true;
      const every = Math.max(1, Math.round(median(gaps))), last = l[l.length - 1]; return (isoMs(newestISO) - isoMs(last)) / DAYMS <= 2 * every + 15 && nextStatementDates(l, every, 1)[0].slice(0, 4) === String(curYear); }); };
  const curPartial = curThrough < 359 && moreDue();
  // Everything below that compares "now" with "a year ago" uses the same span of days a year apart (52 weeks, so weekly
  // statements line up), never the calendar year: on the first statement of January a calendar year is one week long.
  const histDays = lastISO ? Math.round((isoMs(lastISO) - isoMs(firstISO)) / DAYMS) + 1 : 0;
  const ago = (d, src) => Math.round((isoMs(clockOf(src)) - isoMs(d)) / DAYMS);          // 0 = the newest statement (of that source)
  const inSpan = (d, from, len, src) => { const n = ago(d, src); return n >= from && n < from + len; };
  const spanSum = (field, from, len, of) => (of || slices).reduce((s, r) => s + (inSpan(r.date, from, len, r.src) ? r[field] : 0), 0);
  const refYear = (allYears.includes(curYear - 1) && (byYear[curYear - 1] || []).length >= 15) ? curYear - 1 : null;

  function monthShares(recs, field) {
    const m = Array(12).fill(0); let tot = 0;
    for (const r of recs) { const v = Math.max(0, num(r[field])); m[Number(r.date.slice(5, 7)) - 1] += v; tot += v; }
    return tot > 0 ? m.map(x => round2(x / tot)) : Array(12).fill(round2(1 / 12));
  }
  const seasonSrc = refYear ? byYear[refYear] : records.filter(r => !(r.year === curYear && curPartial));
  const seasonNew = monthShares(seasonSrc.length ? seasonSrc : records, 'advances_total');
  const seasonNet = monthShares(seasonSrc.length ? seasonSrc : records, 'pay_period_net');
  // How much of a usual year is in by the newest statement's day: last year's own share by that day (3 days' slack, as
  // statement days move), or the months' shares with the current month counted by its days.
  const shareThrough = (months, field) => {
    let got = 0, tot = 0;
    if (refYear) for (const r of byYear[refYear]) { const v = Math.max(0, num(r[field])); tot += v; if (dayNo(r.date) <= curThrough + 3) got += v; }
    let sh = tot > 0 ? got / tot : null;
    if (sh == null) {
      const Y = Number((lastISO || '2000-12-31').slice(0, 4)), dd = Number((lastISO || '2000-12-31').slice(8, 10));
      sh = 0; for (let i = 0; i < lastStmtMonth; i++) sh += months[i] * (i === lastStmtMonth - 1 ? dd / new Date(Date.UTC(Y, lastStmtMonth, 0)).getUTCDate() : 1);
    }
    return Math.min(1, Math.max(0.05, sh));
  };
  const cumNewThrough = shareThrough(seasonNew, 'advances_total');
  const cumNetThrough = shareThrough(seasonNet, 'pay_period_net');
  // A year's figure from the part of it that's in. Early in the year a few statements say little, so the last twelve
  // months count for most of it and fade out over the first quarter.
  const annualFrom = (ytd, share, field) => {
    if (!curPartial) return round2(ytd);
    const pace = ytd / share, w = Math.min(1, curThrough / 90);
    return round2(histDays >= 330 && w < 1 ? Math.max(ytd, w * pace + (1 - w) * spanSum(field, 0, 364)) : pace);
  };

  const newbizYtd = round2(curRecs.reduce((s, r) => s + num(r.advances_total), 0));
  const netYtd = round2(curRecs.reduce((s, r) => s + num(r.pay_period_net), 0));
  const newbizAnnual = annualFrom(newbizYtd, cumNewThrough, 'advances_total');
  const netAnnual = annualFrom(netYtd, cumNetThrough, 'pay_period_net');
  const residualAnnual = round2(runrate.annual || 0);

  // policy-level persistence / retention: the policies paying residual in the same three months a year ago, how many still
  // pay in the last three, and at what payment (the usual payment, not the sum: a month's payment can fall either side of
  // the window's edge)
  const RET_DAYS = 91;
  const usualPay = (from, len) => {      // policy -> its average residual payment in those days
    const by = {};
    for (const r of records) for (const it of (r.items || [])) if (it.section === 'commission' && it.policy && inSpan(r.date, from, pace.every(it.policy) ? Math.max(len, pace.wait(it.policy)) : len, it.src)) {
      const p = (by[it.policy] ||= { sum: 0, dates: new Set() }); p.sum += it.payable; p.dates.add(r.date);
    }
    const out = {}; for (const k in by) { const e = pace.every(k), v = by[k].sum / by[k].dates.size * (e ? 365 / 12 / e : 1); if (v > 0) out[k] = v; }   // what it comes to a month
    return out;
  };
  const payingNow = usualPay(0, RET_DAYS);
  let retCount = null, retDollar = null;
  if (histDays >= 364 + RET_DAYS) {
    const then = usualPay(364, RET_DAYS), at = {};   // a line its carrier stopped paying on says nothing of how the rest holds
    for (const r of records) for (const it of (r.items || [])) if (then[it.policy]) at[it.policy] = it;
    const ks = Object.keys(then).filter(k => payingNow[k] || !ended(at[k].carrier, productFamily(at[k].product)));
    if (ks.length) {
      retCount = round2(ks.filter(k => payingNow[k]).length / ks.length);
      retDollar = round2(ks.reduce((a, k) => a + (payingNow[k] || 0), 0) / ks.reduce((a, k) => a + then[k], 0));
    }
  }
  const retentionDefault = clamp(retDollar, 0.45, 0.97) ?? 0.82;
  const conversionDefault = clamp(retCount, 0.55, 0.95) ?? 0.75;

  // observed growth, like for like: the last twelve months against the twelve before (or as many weeks as both years
  // have, from 13 up), so a part year, a ramp-up first year or the turn of the year doesn't distort it.
  let growthObs = null, growthYoy = null, netGrowth = null;
  const growDays = Math.min(364, Math.floor((histDays - 364) / 7) * 7);
  if (growDays >= 91) {
    // a list that has no two years behind it isn't growth
    const began = {}; for (const x of slices) if (!began[x.src] || x.date < began[x.src]) began[x.src] = x.date;
    const both = slices.filter(x => !x.src || ago(began[x.src], x.src) >= 364 + growDays - 31);
    const was = spanSum('advances_total', 364, growDays, both), is = spanSum('advances_total', 0, growDays, both);
    if (was > 0) { growthObs = (is - was) / was; growthYoy = { weeks: growDays / 7, from: round2(was), to: round2(is) }; }
    const nWas = spanSum('pay_period_net', 364, growDays, both), nIs = spanSum('pay_period_net', 0, growDays, both);
    if (nWas > 0) netGrowth = round2((nIs - nWas) / nWas);
  }
  const growthDefault = clamp(growthObs, -0.25, 0.25) ?? 0.05;  // cap for multi-year sanity

  // chargeback drag on new business — policy clawbacks only (office-expense fees and
  // bonus/trip reversals share the chargeback section but aren't clawbacks, so they're
  // excluded here just like in the Chargebacks view, keeping every chargeback figure in sync).
  let totCbk = 0;
  for (const r of records) for (const it of (r.items || [])) {
    if (it.section === 'chargebacks' && it.policy && it.product !== 'MISC'
      && it.carrier !== 'Fees' && it.carrier !== 'Bonus / Adjustment') totCbk += it.payable;
  }
  const totAdv = records.reduce((s, r) => s + num(r.advances_total), 0);
  const chargebackRate = totAdv > 0 ? round2(Math.min(0.6, -totCbk / totAdv)) : 0;

  // observed renewal-to-initial ratio: for policies that have BOTH an up-front
  // initial (advance) and recurring residual, how much a year of residual is worth
  // relative to the initial that created it. Median across matched policies.
  const initByPol = {}, residByPol = {}, famOf = {}, soldAs = {}, wrote = {}, famNew = {}, carNew = {};
  for (const r of records) {
    for (const it of r.items) {
      if (!it.policy) continue;
      if (it.section === 'advances') {
        initByPol[it.policy] = (initByPol[it.policy] || 0) + it.payable;
        const fam = famOf[it.policy] = productFamily(it.product); soldAs[it.policy] = it;
        if (!wrote[it.policy] || r.date < wrote[it.policy]) wrote[it.policy] = r.date;
        if (inSpan(r.date, 0, 364, it.src)) {
          famNew[fam] = (famNew[fam] || 0) + it.payable;
          const c = (carNew[it.carrier] ||= {}); c[fam] = (c[fam] || 0) + it.payable;
        }
      } else if (it.section === 'commission') {
        const p = (residByPol[it.policy] ||= { sum: 0, count: 0 });
        p.sum += it.payable; p.count += 1;
      }
    }
  }
  // Each line's ratio is weighed by its share of the last year's new business, and a line whose policies never pay a
  // renewal (an annuity's one-time commission) counts as none, so its up-front pay doesn't turn into residual.
  const renewalRatios = [], famRatios = {}, famNever = {};
  for (const pol in initByPol) {
    const I = initByPol[pol], rp = residByPol[pol], fam = famOf[pol];
    const from = starts.due(soldAs[pol].carrier, soldAs[pol].product, wrote[pol]);
    if (I > 0 && !rp && (from ? ago(from) > 65 : ago(wrote[pol]) > 270)) famNever[fam] = (famNever[fam] || 0) + 1;
    if (!rp || I <= 0 || rp.count < 1) continue;
    const annualResid = (rp.sum / rp.count) * 12;   // avg monthly residual annualized
    const ratio = annualResid / I;
    if (ratio > 0.02 && ratio < 3) { renewalRatios.push(ratio); (famRatios[fam] ||= []).push(ratio); }
  }
  const ratioOf = {}, lineRatio = fam => (fam in ratioOf ? ratioOf[fam] : (ratioOf[fam] = ratioNow(fam))), ratioNow = fam => famRatios[fam] ? median(famRatios[fam]) : (fam === 'Annuity' || famNever[fam] >= 3) ? 0 : median(renewalRatios);
  let renewalObs = null;
  if (renewalRatios.length >= 3) {
    let w = 0, sum = 0; for (const fam in famNew) if (famNew[fam] > 0) { w += famNew[fam]; sum += famNew[fam] * lineRatio(fam); }
    renewalObs = round2(w > 0 ? sum / w : median(renewalRatios));
  }
  // a book of nothing but lines that pay once (an annuity agent's) has no renewals ahead: none, not the usual half
  if (renewalObs == null) { const sold = Object.keys(famNew).filter(f => famNew[f] > 0); if (sold.length && sold.every(f => f === 'Annuity' || famNever[f] >= 3)) renewalObs = 0; }
  const renewalDefault = renewalObs === 0 ? 0 : clamp(renewalObs, 0.1, 1.0) ?? 0.5;
  // Of the residual a year's new policies bring, the share that starts all at once in January (Medicare Advantage and
  // Part D sold in the fall); the rest starts through the year. The projection's years are worked out from it.
  let janNew = 0, allNew = 0;
  for (const pol in initByPol) if (initByPol[pol] > 0 && wrote[pol] && ago(wrote[pol]) < 364) {
    const v = initByPol[pol] * (lineRatio(famOf[pol]) || 0); allNew += v;
    if (starts.due(soldAs[pol].carrier, soldAs[pol].product, wrote[pol])) janNew += v;
  }

  const projections = {
    current_year: curYear, last_stmt_month: lastStmtMonth, current_partial: curPartial,
    ref_year: refYear,
    year_left: curPartial ? Math.round(Math.max(0, 1 - curThrough / 365) * 1e4) / 1e4 : 0, jan_share: round2(allNew > 0 ? janNew / allNew : 0),
    residual_annual: residualAnnual,
    newbiz_ytd: newbizYtd, newbiz_annual: newbizAnnual,
    net_ytd: netYtd, net_annual: netAnnual,
    elapsed_new: round2(cumNewThrough), elapsed_net: round2(cumNetThrough),
    seasonality_new: seasonNew, seasonality_net: seasonNet,
    hist: years.map(y => {
      // Annualize the current partial year so the trajectory compares like-for-like
      // with completed prior years (7 months of 2026 vs 12 months of 2025).
      const isCur = y.year === curYear && curPartial;
      return { year: y.year, residual: y.residual, advances: y.advances, net: y.net, partial: isCur,
        residual_annualized: isCur ? residualAnnual : y.residual,
        advances_annualized: isCur ? newbizAnnual : y.advances,
        net_annualized: isCur ? netAnnual : y.net };
    }),
    growth_yoy: growthYoy,
    observed: { retention_dollar: retDollar, retention_count: retCount,
      growth: growthObs == null ? null : round2(growthObs), net_growth: netGrowth, renewal_ratio: renewalObs,
      chargeback_rate: chargebackRate },
    defaults: { retention: round2(retentionDefault), growth: round2(growthDefault),
      conversion: round2(conversionDefault), renewal_ratio: round2(renewalDefault),
      chargeback_rate: chargebackRate },
  };

  // ---------------- INSIGHTS ----------------
  const residualByCarrier = carrierTable(carrierResidual);
  const newByCarrier = carrierTable(carrierNew);
  const top3Resid = residualByCarrier.slice(0, 3);
  const byCarrierPol = {};
  for (const p of policies) { const c = (byCarrierPol[p.carrier] ||= { resid: 0, count: 0, pmts: 0 });
    c.resid += p.total; c.count++; c.pmts += p.payments; }
  let bestYield = null;
  for (const [carrier, c] of Object.entries(byCarrierPol)) {
    if (c.count >= 3) { const y = c.resid / c.count; if (!bestYield || y > bestYield.yield) bestYield = { carrier, yield: round2(y), count: c.count }; }
  }
  const multiYear = policies.filter(p => p.payments >= 12).length;
  const persistPct = policies.length ? round2(multiYear / policies.length) : 0;
  const avgPmts = policies.length ? round2(policies.reduce((s, p) => s + p.payments, 0) / policies.length) : 0;
  const aepShare = round2([9, 10, 11, 0].reduce((s, i) => s + seasonNew[i], 0)); // Oct,Nov,Dec,Jan
  // Whole months only: the month still filling in would read as a drop.
  const monthOpen = lastISO && iso(isoMs(lastISO) + 7 * DAYMS).slice(0, 7) === lastISO.slice(0, 7);
  const whole = monthly.slice(0, monthOpen ? -1 : undefined).map(m => m.residual), sum3 = back => whole.slice(whole.length - back - 3, whole.length - back).reduce((x, y) => x + y, 0);
  let momentum = null;
  if (whole.length >= 6) { const b = sum3(3); if (b > 0) momentum = round2((sum3(0) - b) / b); }
  const residualShareNow = round2(residualAnnual / ((residualAnnual + newbizAnnual) || 1));
  let bookGrowth = null;
  if (whole.length >= 15) { const was = sum3(12); if (was > 0) bookGrowth = round2((sum3(0) - was) / was); }

  const pct = x => (x == null ? 'n/a' : (x >= 0 ? '+' : '') + Math.round(x * 100) + '%');
  const money0 = x => '$' + NF0.format(Math.round(x));
  const working = [], watch = [], focus = [];

  // a book that was just starting a year ago has no yearly rate: "growing +2195%/yr" says nothing
  working.push({ title: `Recurring book ${bookGrowth == null || bookGrowth >= 9 ? 'is building' : (bookGrowth >= 1 ? `pays ${(1 + bookGrowth).toFixed(1).replace(/\.0$/, '')} times what it did a year ago` : bookGrowth >= 0 ? 'growing ' + pct(bookGrowth) + '/yr' : 'down ' + pct(bookGrowth))}`,
    body: `Annualized residual pace is ${money0(residualAnnual)} — ${Math.round(residualShareNow * 100)}% of your current earning pace. This is the passive income that keeps paying even without new sales.` });
  // what each carrier pays a year is known once every policy's standing is: these two are written then (anchorSaid)
  const anchorAt = working.length;
  if (bestYield) working.push({ title: `Best residual yield: ${bestYield.carrier}`,
    body: `${money0(bestYield.yield)} of residual per policy across ${bestYield.count} policies — your highest recurring value per enrollment.` });
  if (momentum != null && momentum >= 0) working.push({ title: `Residual momentum ${pct(momentum)} last quarter`,
    body: `Most recent 3 months of residual vs the prior 3 — ${momentum >= 0.03 ? 'the book is accelerating' : 'the book is holding steady'}.` });
  if (persistPct > 0) working.push({ title: `${Math.round(persistPct * 100)}% of policies are multi-year`,
    body: `${multiYear} of ${policies.length} polic${policies.length === 1 ? "y has" : "ies have"} 12+ residual payments, averaging ${avgPmts} payments each — a sticky base.` });

  if (chargebackRate >= 0.15) watch.push({ title: `Chargeback drag ${Math.round(chargebackRate * 100)}% of new business`,
    body: `Clawbacks are eroding roughly ${Math.round(chargebackRate * 100)}% of advance commissions — early lapses and rapid disenrollments. Improving first-90-day retention lifts net pay directly.` });
  if (retCount != null && retCount < 0.8) watch.push({ title: `Residual persistence ~${Math.round(retCount * 100)}%`,
    body: `About ${Math.round((1 - retCount) * 100)}% of the policies paying a year ago have stopped producing residual (members who left or switched). Each retained member compounds — see the retention slider.` });
  if (momentum != null && momentum < 0) watch.push({ title: `Residual momentum ${pct(momentum)} last quarter`,
    body: `The most recent quarter of residual came in below the prior quarter — worth watching for drop-off.` });

  focus.push({ title: `Retention is your highest-leverage lever`,
    body: `Every retained enrollment renews as residual, and every new enrollment converts to next year's residual. Small retention gains compound across years — try the retention slider to see the multi-year swing.` });
  if (aepShare >= 0.4) focus.push({ title: `AEP drives ${Math.round(aepShare * 100)}% of new business`,
    body: `New enrollments concentrate in Oct–Jan. Front-loading effort and follow-up into AEP has outsized payoff for both this year's advances and next year's residual base.` });
  // The carrier whose new policies build the most residual, not the one that paid the most up front: an annuity pays once.
  const builds = Object.entries(carNew).map(([carrier, by]) => ({ carrier, yr: Object.entries(by).reduce((s, [fam, v]) => s + Math.max(0, v) * (lineRatio(fam) || 0), 0) }))
    .sort((a, b) => b.yr - a.yr)[0];
  if (builds && builds.yr >= 1) focus.push({ title: `Scale enrollments with ${builds.carrier}`,
    body: `What you wrote with ${builds.carrier} in the last year is on course to pay about ${money0(builds.yr)} a year in residual, the most of any carrier. More enrollments there build the recurring book fastest.` });
  if (bestYield && (!top3Resid[0] || bestYield.carrier !== top3Resid[0].carrier)) focus.push({ title: `Lean into ${bestYield.carrier} for value per policy`,
    body: `It pays the most residual per policy (${money0(bestYield.yield)}). Each enrollment here is worth more over time than an average one.` });

  // a few weeks of statements say nothing yet about what works: the page says so instead
  const early = isEarly(records);
  if (early) working.length = watch.length = focus.length = 0;
  const insights = { working, watch, focus,
    stats: { residual_annual: residualAnnual, residual_share: residualShareNow, book_growth: bookGrowth,
      concentration: 0, persistence_pct: persistPct, avg_payments: avgPmts, aep_share: aepShare,
      chargeback_rate: chargebackRate, retention_count: retCount, momentum } };

  // ================= retention, chargebacks & product profitability =================
  // Reuse the per-policy lifecycle logic (advance -> residual -> lapse/chargeback) so the
  // "where am I losing money" views agree with the client spreadsheets.
  const parts = partsBack(records, productFamily);
  const clientSummaries = buildClientSummaries(records, { parts, rhythm: pace, firstYear: starts, ended });
  const polsOf = summaries => { const pols = [];
  for (const client of Object.keys(summaries)) {
    for (const pol of Object.keys(summaries[client])) {
      const p = summaries[client][pol];
      pols.push({ client, policy: p.policy, carrier: p.carrier, product: p.product,
        family: productFamily(p.product),
        advances: round2(p.advances), residual: round2(p.residual), chargebacks: round2(p.chargebacks),
        net: round2(p.advances + p.residual + p.chargebacks),
        status: p.residual_status, hasChargeback: p.hasChargeback,
        firstAdvance: p.firstAdvance, lastResidual: p.lastResidual, payments: p.payments,
        firstResidual: p.firstResidual, residualPayments: p.residualPayments, lastChargeback: p.lastChargeback,
        lastDate: p.last, lastAmt: round2(p.lastAmt || 0),
        agents: [...(p.agents || [])].join(', ') });
      const every = pace.every(p.policy, p.carrier, p.product), row = pols[pols.length - 1];
      if (p.unpaid) row.unpaid = true;   // the carrier ended commissions on this line: still the client's plan
      else if (p.residual_from) row.residualFrom = p.residual_from;   // a Medicare Advantage or Part D plan: the January its residual is due
      if (p.part) row.part = p.part;   // only a part of the commission went back, or it was paid again: still the client's plan
      if (every) { row.every = every; if (p.lastResidual) row.missedOn = dueAfter(p.lastResidual, every); }   // a slow payer: days between payments, and the day the next was due
    }
  }
  return pols; };
  const pols = polsOf(clientSummaries);
  // Policies sold before the first statement here: no statement shows the sale, so they are in no figure about sales, losses or
  // persistency. But whoever pays you residual is your client: on Clients, in Annual reviews, Keep in touch, Call lists, Search.
  // A downline agent's policy isn't yours to count. One number under two spellings of a name is one policy, the newer spelling's.
  const everybody = (() => {
    const sold = new Set(pols.map(p => p.policy)), theirs = new Set(dlPolicies.map(p => p.policy)), by = new Map();
    for (const p of polsOf(buildClientSummaries(records, { parts, before: true, rhythm: pace, firstYear: starts, ended }))) {
      if (sold.has(p.policy) || theirs.has(p.policy) || !isRealPolicy(p) || !(p.residual > 0 || p.chargebacks < 0)) continue; p.before = true;
      const q = by.get(p.policy); if (!q) { by.set(p.policy, p); continue; }
      const [a, b] = q.lastResidual > p.lastResidual ? [q, p] : [p, q]; by.set(p.policy, { ...a, residual: round2(a.residual + b.residual), chargebacks: round2(a.chargebacks + b.chargebacks), net: round2(a.net + b.net), payments: a.payments + b.payments,
        residualPayments: a.residualPayments + b.residualPayments, firstResidual: a.firstResidual < b.firstResidual ? a.firstResidual : b.firstResidual });
    }
    const paid = [...pols, ...by.values()], apps = buildApps((config.profile || {}).apps, pols, { today: config.today, asOf: clocks(records)(''), ended });
    return [...paid, ...nopay.sold(apps.items, paid, config.today || localToday())];   // plans that never pay, from the applications
  })();
  // Whose client has passed away: in the money as ever, and out of every call, birthday, review, list and opening below.
  const passed = passedAway((config.profile || {}).lists, (config.profile || {}).lapses, everybody, touchId, lapseId);
  for (const p of everybody) if (passed.has(p.client)) p.passed = true;
  // "Now" for the book is the agency's own newest statement: a list from one company, fetched later, doesn't make everything
  // else weeks old. Only when those statements have stopped coming is it the newest of all.
  const latestDate = clocks(records)('');
  const daysAgo = d => d ? Math.round((Date.parse(latestDate + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000) : null;

  // Re-enrollment awareness: Medicare Advantage (and Med Supp) members who stay with the agent
  // but re-enroll each year get a NEW policy number, so the old number reads as lapsed. A lapsed
  // policy whose client has another policy in the same carrier+family that is still active, or was
  // written later, is a switch — not a true lapse — so it shouldn't count against persistency.
  const polsByClientCF = {};
  for (const p of pols) { const k = (p.client || '') + '|' + p.carrier + '|' + p.family; (polsByClientCF[k] ||= []).push(p); }
  for (const p of pols) {
    if (p.status !== 'No') continue;
    const peers = polsByClientCF[(p.client || '') + '|' + p.carrier + '|' + p.family] || [];
    p.reenrolled = peers.some(q => q !== p && (q.status === 'Yes' || q.unpaid ||
      (q.firstAdvance && p.firstAdvance && q.firstAdvance > p.firstAdvance)));
  }

  // ---- rewrite vs. lapse classification ------------------------------------
  // A policy can leave the book two ways that look the same in the raw data but mean
  // opposite things:
  //   • LAPSE  — the client is gone (early chargeback with no replacement, or a
  //              residual-paying line that simply stops) — a real loss.
  //   • REWRITE — the client stays but the policy is reissued as a comparable product
  //              of the same line of business (e.g. a 10-yr annuity reissued as a 15-yr),
  //              so a fresh initial commission replaces the old one. Not a loss.
  // We detect a rewrite as a NEWER policy for the same client in the same product family
  // that booked its own initial commission (advance) around or after the old one ended.
  const normCF = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const DAY_MS = 86400000;
  const INITIAL_WINDOW_DAYS = 400;   // ~first policy year: the initial-commission / rapid-disenroll window
  const REWRITE_SLACK_DAYS = 150;    // the replacement's initial commission may post a bit before the old clawback
  const isoGap = (a, b) => (a && b) ? Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY_MS) : null;
  const polsByClientFam = {};
  for (const p of pols) (polsByClientFam[normCF(p.client) + '|' + p.family] ||= []).push(p);
  const findReplacement = (p, afterISO) => {
    const peers = polsByClientFam[normCF(p.client) + '|' + p.family] || [];
    let best = null;
    for (const q of peers) {
      if (q === p || !q.firstAdvance || !(q.advances > 0)) continue;
      if (p.firstAdvance && q.firstAdvance <= p.firstAdvance) continue;        // the replacement must be newer business
      if (afterISO && isoGap(afterISO, q.firstAdvance) < -REWRITE_SLACK_DAYS) continue; // its initial commission lands around/after the old one ended
      if (!best || q.firstAdvance < best.firstAdvance) best = q;               // earliest qualifying replacement
    }
    return best;
  };
  const rewriteEvents = [];
  const polLoss = {};          // policy# -> 'rewrite' | 'chargeback' | 'lapse'
  for (const p of pols) {
    p.loss_type = null; p.rewritten_into = null; p.initial_window = false;
    const cb = p.hasChargeback;
    const residualStop = (!cb && p.status === 'No' && !!p.lastResidual);
    if (!cb && !residualStop) continue;                 // active / never-paid aren't losses
    const endISO = cb ? (p.firstAdvance || p.lastResidual) : p.lastResidual;
    const repl = findReplacement(p, endISO);
    if (cb) {
      // "Initial commission window" = clawed back before the policy got meaningfully past year one.
      const span = isoGap(p.firstAdvance, p.lastResidual);
      p.initial_window = !p.lastResidual || (span != null && span <= INITIAL_WINDOW_DAYS);
      p.loss_type = repl ? 'rewrite' : 'chargeback';
    } else {
      p.loss_type = repl ? 'rewrite' : 'lapse';         // residual stopped: rewrite if replaced, else a lapse
    }
    if (p.policy) polLoss[p.policy] = p.loss_type;
    if (repl) {
      p.rewritten_into = repl.policy;
      rewriteEvents.push({
        client: p.client, family: p.family,
        from_policy: p.policy, from_product: p.product, from_carrier: p.carrier,
        to_policy: repl.policy, to_product: repl.product, to_carrier: repl.carrier,
        carrier_changed: normCF(p.carrier) !== normCF(repl.carrier),
        origin: cb ? 'initial_window' : 'post_residual',
        old_end: endISO, new_start: repl.firstAdvance,
        clawed: round2(Math.min(0, p.chargebacks)), new_advance: round2(repl.advances),
      });
    }
  }
  // Plan changes (switches.js) count as the replacement too: a client who went from Medicare Advantage to a Med Supp,
  // or to a like plan that paid only renewal, moved; they didn't leave. Applied before the counts below, so
  // persistency, the rewrite split, Follow-ups, Chargeback watch, the season planner and client history all agree
  // with Plan changes (applyMoves, the same file in Roost and HiStak).
  const switches = buildSwitches(records, latestDate, { parts, family: productFamily, rhythm: pace });
  applyMoves(pols, switches);
  for (const p of pols) if (p.moved && p.policy) polLoss[p.policy] = p.loss_type;
  // Policies sold before the first statement leave too: charged back, or the residual stopped with nothing in its place. No
  // sale of theirs is here, so they are in no persistency figure, but they are on the list of lapses to work and on Follow-ups.
  const older = everybody.filter(p => p.before && !p.zero), heirs = {}, firstDay = records.reduce((a, r) => (!a || r.date < a ? r.date : a), null);
  for (const p of everybody) if (p.status === 'Yes' || p.unpaid) (heirs[normCF(p.client) + '|' + p.carrier + '|' + p.family] ||= []).push(p);
  for (const p of older) {
    p.loss_type = null; if (p.status !== 'No') continue;
    const end = p.lastResidual || p.lastChargeback, repl = findReplacement(p, end)
      || (heirs[normCF(p.client) + '|' + p.carrier + '|' + p.family] || []).find(q => q !== p && Math.abs(isoGap(end, q.firstResidual) ?? 999) <= REWRITE_SLACK_DAYS && q.firstResidual > p.firstResidual && isoGap(firstDay, q.firstResidual) > Math.max(45, q.every || 0));   // the same plan under a new number, not one you had all along
    p.loss_type = repl ? 'rewrite' : p.hasChargeback ? 'chargeback' : 'lapse'; if (repl) { p.rewritten_into = repl.policy; p.reenrolled = true; }
  }
  applyMoves(older, switches);
  { const z = nopay.moves(everybody.filter(p => p.zero), everybody); applyMoves(pols, z); applyMoves(older, z); const Z = new Set(z.items.map(i => i.from.policy)); for (const p of pols) if (p.moved && p.policy) { polLoss[p.policy] = p.loss_type; if (Z.has(p.policy)) p.to_zero = true; } }   // to_zero: the client stayed, the pay did not, so what the book will pay counts it as gone
  for (const p of older) if (p.policy && p.loss_type) polLoss[p.policy] = p.loss_type;
  // Income planner (plan.js, the same file as HiStak's): each line's first-year pay, residual, persistency and
  // chargebacks from the statements, the book in force and the last 12 months' pace; the page projects the months
  // ahead from it as the agent types. Saved plans are in the profile. A policy that moved to a new plan or was
  // rewritten isn't a loss.
  const plan = buildPlan(records, latestDate, { parts, family: productFamily, residualFrom: starts.due, ended, today: config.today, state: (config.profile || {}).plan,
    moved: new Set(pols.filter(p => p.loss_type === 'rewrite' && p.policy && !p.to_zero).map(p => p.policy)) });
  // The year that has begun, at its end: as the planner has it, from the book and your own pace, so that Forecast, Goals,
  // Taxes and the planner say one thing. A book of a few weeks says too little for that and goes by the statements so far.
  const yearPlan = curPartial && histDays >= 120 ? planYearEnd(plan, curYear, { net: netYtd, first: newbizYtd, res: curRecs.reduce((s, r) => s + num(r.residual_total), 0) }) : null;
  if (yearPlan && yearPlan.net > 0) {
    Object.assign(projections, { net_annual: yearPlan.net, newbiz_annual: yearPlan.first, residual_end: yearPlan.residual });
    for (const h of projections.hist) if (h.partial) { h.net_annualized = yearPlan.net; h.advances_annualized = yearPlan.first; h.residual_annualized = yearPlan.renewals; }
  }
  rewriteEvents.sort((a, b) => (a.new_start < b.new_start ? 1 : -1));
  const rwFam = {};
  for (const e of rewriteEvents) {
    const f = (rwFam[e.family] ||= { family: e.family, count: 0, from_chargeback: 0, from_residual_stop: 0, new_advance: 0, clawed: 0 });
    f.count++; f[e.origin === 'initial_window' ? 'from_chargeback' : 'from_residual_stop']++;
    f.new_advance += e.new_advance; f.clawed += e.clawed;
  }
  const residualStopPols = pols.filter(p => !p.hasChargeback && p.status === 'No' && !!p.lastResidual);
  const rewrites = {
    count: rewriteEvents.length,
    from_chargeback: rewriteEvents.filter(e => e.origin === 'initial_window').length,
    from_residual_stop: rewriteEvents.filter(e => e.origin === 'post_residual').length,
    carrier_switches: rewriteEvents.filter(e => e.carrier_changed).length,
    new_advance: round2(rewriteEvents.reduce((s, e) => s + e.new_advance, 0)),
    clawed_offset: round2(rewriteEvents.reduce((s, e) => s + e.clawed, 0)),
    residual_stops: residualStopPols.length,
    residual_stops_rewritten: residualStopPols.filter(p => p.loss_type === 'rewrite').length,
    residual_stops_lapsed: residualStopPols.filter(p => p.loss_type === 'lapse').length,
    by_family: Object.values(rwFam).map(f => ({ ...f, new_advance: round2(f.new_advance), clawed: round2(f.clawed) }))
      .sort((a, b) => b.count - a.count),
    events: rewriteEvents.slice(0, 200),
  };

  // An annuity that pays once and was charged back is a loss, but no measure of who keeps paying: the ones that were kept pay nothing either,
  // so counting only those charged back made an annuity agent's persistency 0%.
  const payOnce = p => p.family === 'Annuity' && !(p.residual > 0);
  const retGroup = keyFn => {
    const g = {};
    for (const p of pols) {
      const k = keyFn(p) || 'Unknown';
      const e = (g[k] ||= { key: k, policies: 0, active: 0, lapsed: 0, no_residual: 0, unpaid: 0,
        advances: 0, residual: 0, chargebacks: 0, net: 0, cb_policies: 0, once: 0 });
      e.policies++; e.advances += p.advances; e.residual += p.residual; e.chargebacks += p.chargebacks; e.net += p.net;
      // A re-enrolled (superseded) old policy number counts toward neither active nor lapsed.
      if (p.reenrolled) { /* switch, not a lapse */ }
      else if (p.status === 'Yes') e.active++; else if (p.status === 'No') { e.lapsed++; if (payOnce(p)) e.once++; } else { e.no_residual++; if (p.unpaid) e.unpaid++; }
      if (p.hasChargeback) e.cb_policies++;
    }
    return Object.values(g).map(e => ({ ...e,
      advances: round2(e.advances), residual: round2(e.residual), chargebacks: round2(e.chargebacks), net: round2(e.net),
      // a carrier or a line that pays no renewals here (annuities) has nothing to keep paying: no figure, not 0%
      persistency: (e.active + e.unpaid + e.lapsed - e.once) && !(e.no_residual && Math.abs(e.residual) < 0.01) ? round2((e.active + e.unpaid) / (e.active + e.unpaid + e.lapsed - e.once)) : null,
      avg_net: e.policies ? round2(e.net / e.policies) : 0 })).sort((a, b) => b.net - a.net);
  };
  const byCarrierRet = retGroup(p => p.carrier);
  const byFamily = retGroup(p => p.family);
  const offLine = [...pols, ...older].filter(p => p.unpaid || (p.status !== 'Yes' && p.lastResidual && ended(p.carrier, p.family))).map(p => p.policy);   // on a line its carrier pays nothing on
  const active = pols.filter(p => p.status === 'Yes').length, unpaidN = pols.filter(p => p.unpaid).length, held = active + unpaidN;   // the ones whose carrier ended commissions stayed
  const lapsed = pols.filter(p => p.status === 'No' && !p.reenrolled).length, lapsedOnce = pols.filter(p => p.status === 'No' && !p.reenrolled && payOnce(p)).length, ended1 = lapsed - lapsedOnce;   // ended1: those that could have gone on paying
  // Raw persistency counts EVERY stopped policy number as lapsed (including MA/Med Supp
  // members who re-enrolled under a new number). The adjusted figure excludes those
  // re-enrollments. Showing both tells the user how much of a "low" number is churn vs. a
  // bookkeeping artifact of annual re-enrollment.
  const lapsedRaw = pols.filter(p => p.status === 'No' && !payOnce(p)).length;
  const persistencyRaw = (held + lapsedRaw) ? round2(held / (held + lapsedRaw)) : null;
  const noRes = pols.filter(p => p.status === 'No Residual').length;
  const clawback = round2(pols.reduce((s, p) => s + Math.min(0, p.chargebacks), 0)); // total money clawed back
  const cbPolicies = pols.filter(p => p.hasChargeback).length;
  // At-risk: Medicare Advantage written inside the ~90-day rapid-disenrollment window, where a
  // disenrollment claws back the entire initial commission. The window runs on today's date, not the newest statement's.
  const nowISO = (config.today || localToday()) > latestDate ? (config.today || localToday()) : latestDate;
  const nowYear = Number(nowISO.slice(0, 4));
  const pickYears = more => [...new Set([...allYears, ...more])].sort((x, y) => x - y);
  const sinceToday = d => d ? Math.round((Date.parse(nowISO + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000) : null;
  const rapid = p => rapidEnd(p.family, p.firstAdvance);
  const atRisk = pols.filter(p => !p.passed && p.advances > 0 && !p.hasChargeback && p.firstAdvance && rapid(p) && rapid(p) >= nowISO)
    .map(p => ({ client: p.client, policy: p.policy, carrier: p.carrier, product: p.product,
      at_risk: round2(p.advances + (p.part ? p.chargebacks : 0)), written: p.firstAdvance, days_ago: sinceToday(p.firstAdvance), safe_on: rapid(p), days_left: -sinceToday(rapid(p)) }))
    .sort((a, b) => b.at_risk - a.at_risk);
  const lapses = pols.filter(p => p.hasChargeback || p.status === 'No')
    .map(p => ({ client: p.client, policy: p.policy, carrier: p.carrier, product: p.product, family: p.family,
      chargebacks: p.chargebacks, net: p.net, last_residual: p.lastResidual,
      // 'rewrite' = reissued as a comparable product (not a true loss); 'chargeback' = early
      // clawback with no replacement; 'lapse' = residual stopped with no replacement.
      loss_type: p.loss_type || (p.reenrolled ? 'rewrite' : (p.hasChargeback ? 'chargeback' : 'lapse')),
      rewritten_into: p.rewritten_into || null }))
    .sort((a, b) => a.chargebacks - b.chargebacks);
  const trueLapses = pols.filter(p => p.loss_type === 'lapse').length;
  const kept = older.filter(p => p.status === 'Yes' || p.unpaid).length, left = older.filter(p => p.loss_type === 'lapse' || p.loss_type === 'chargeback').length;
  const retention = {
    latest_date: latestDate,
    totals: { policies: pols.length, active, lapsed, no_residual: noRes, ...(lapsedOnce ? { once: lapsedOnce } : {}), ...(unpaidN ? { unpaid: unpaidN } : {}),
      persistency: (held + ended1) ? round2(held / (held + ended1)) : null,
      persistency_raw: persistencyRaw,
      clawback, cb_policies: cbPolicies,
      rewrites: rewrites.count, true_lapses: trueLapses,
      earlier: { policies: kept + left, active: kept, lapsed: left, persistency: kept + left ? round2(kept / (kept + left)) : null, clawback: round2(older.reduce((s, p) => s + Math.min(0, p.chargebacks), 0)) },   // sold before the first statement
      at_risk_count: atRisk.length, at_risk_dollars: round2(atRisk.reduce((s, x) => s + x.at_risk, 0)) },
    by_carrier: byCarrierRet, by_family: byFamily,
    at_risk: atRisk.slice(0, 200), lapses: lapses.slice(0, 200),
    anniversaries: buildAnniversaries(pols, records, latestDate, { today: config.today || localToday(), annuities: annuity.saved(config) }),
  };
  // per-(date, family) series for By Product time charts
  const psMap = {};
  for (const r of records) for (const it of r.items) {
    if (it.section !== 'advances' && it.section !== 'commission') continue;
    const fam = productFamily(it.product), k = r.date + '|' + fam;
    const e = (psMap[k] ||= { date: r.date, family: fam, nb: 0, res: 0 });
    if (it.section === 'advances') e.nb += it.payable; else e.res += it.payable;
  }
  const productSeries = Object.values(psMap)
    .map(e => ({ date: e.date, family: e.family, nb: round2(e.nb), res: round2(e.res) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const products = { by_family: byFamily, series: productSeries };

  // ================= clients & households =================
  // Roll policies up to the client, compute what each is worth, and flag cross-sell gaps
  // (e.g. a Medicare client with no dental/vision or hospital-indemnity plan).
  const clientMap = {};
  for (const p of everybody) {
    const c = (clientMap[p.client] ||= { client: p.client, surname: (p.client.split(',')[0] || p.client).trim().toUpperCase(),
      policies: 0, advances: 0, residual: 0, chargebacks: 0, net: 0, active: 0, lapsed: 0, fams: new Set(), carriers: new Set() });
    c.policies++; c.advances += p.advances; c.residual += p.residual; c.chargebacks += p.chargebacks; c.net += p.net;
    if (p.status === 'Yes' || p.unpaid) c.active++; else if (p.status === 'No') { if (p.loss_type === 'rewrite') c.replaced = (c.replaced || 0) + 1; else c.lapsed++; }   // another plan took its place: the client isn't lost
    c.fams.add(p.family); if (p.carrier) c.carriers.add(p.carrier);
  }
  const polsByClient = {};
  for (const p of everybody) (polsByClient[p.client] ||= []).push(p);
  const clientHistory = buildClientHistory(records, everybody);
  const akaOf = new Map(); for (const j of joinedNames) { if (!akaOf.has(j.to)) akaOf.set(j.to, []); akaOf.get(j.to).push({ id: j.a, name: j.from }); }   // other spellings joined into this one
  const clientList = Object.values(clientMap).map(c => {
    const medicare = c.fams.has('Medicare Advantage') || c.fams.has('Med Supp') || c.fams.has('Part D (PDP)');
    const sug = [];
    if (medicare && !c.fams.has('Dental / Vision')) sug.push('Dental/Vision');
    if (medicare && !c.fams.has('Hospital / Supplemental')) sug.push('Hospital/cancer');
    if (c.fams.has('Med Supp') && !c.fams.has('Part D (PDP)')) sug.push('Part D');
    if (passed.has(c.client)) sug.length = 0;
    const detail = (polsByClient[c.client] || []).map(p => ({ policy: p.policy, carrier: p.carrier, product: p.product,
      family: p.family, advances: p.advances, residual: p.residual, chargebacks: p.chargebacks, net: p.net,
      status: p.status, first_written: p.firstAdvance, last_residual: p.lastResidual, payments: p.payments, agents: p.agents,
      last_date: p.lastDate, last_amount: p.lastAmt, ...(p.part ? { part: p.part } : {}), ...(p.before && !p.zero ? { before: true } : {}), ...(p.unpaid ? { unpaid: true } : {}), ...(p.zero ? { zero: true, begins: p.begins, written: p.written } : {}), ...(p.status === 'No' && p.loss_type === 'rewrite' ? { replaced: true } : {}), ...(p.every ? { every: p.every } : {}) }))
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    // Latest payment: the newest statement the client is on, and what all their policies came to there.
    const lastDate = detail.reduce((d, p) => (p.last_date && p.last_date > d ? p.last_date : d), '');
    const last_paid = lastDate ? { date: lastDate,
      amount: round2(detail.reduce((s, p) => s + (p.last_date === lastDate ? p.last_amount : 0), 0)) } : null;
    return { client: c.client, id: touchId(c.client), surname: c.surname, policies: c.policies, families: [...c.fams], carriers: [...c.carriers],
      advances: round2(c.advances), residual: round2(c.residual), chargebacks: round2(c.chargebacks), net: round2(c.net),
      active: c.active, lapsed: c.lapsed, ...(c.replaced ? { replaced: c.replaced } : {}), cross_sell: sug.join(', '), ...(passed.has(c.client) ? { passed: true } : {}), last_paid, detail,
      history: clientHistory[c.client] || [], ...(akaOf.has(c.client) ? { aka: akaOf.get(c.client) } : {}) };
  }).sort((a, b) => b.net - a.net);
  const hh = {};
  for (const c of clientList) { const h = (hh[c.surname] ||= { surname: c.surname, members: [], net: 0, policies: 0 });
    h.members.push(c.client); h.net += c.net; h.policies += c.policies; }
  const households = Object.values(hh).filter(h => h.members.length > 1)
    .map(h => ({ surname: h.surname, clients: h.members.length, members: h.members, policies: h.policies, net: round2(h.net) }))
    .sort((a, b) => b.net - a.net);
  const clients = {
    count: clientList.length,
    avg_net: clientList.length ? round2(clientList.reduce((s, c) => s + c.net, 0) / clientList.length) : 0,
    cross_sell_count: clientList.filter(c => c.cross_sell).length,
    household_count: households.length,
    list: clientList.slice(0, 3000),   // every one of them, short of an agency's: a client who isn't on it has no page and isn't found
    households: households.slice(0, 300),
  };
  // Follow-ups: who to call (MA still in its 90-day window, fresh chargebacks, residual that stopped, cross-sell),
  // with the done / snoozed marks saved in the profile (followups.js; the same list HiStak builds).
  const followups = buildFollowups({ pols: everybody.filter(p => !p.passed), clientList, latestDate, state: (config.profile || {}).followups, checkins: (config.profile || {}).newclients, today: config.today });
  // Clients whose residual stopped (or who were charged back) because they moved to a new plan: not on the call list,
  // shown under it with a note so the agent sees why (switches.js movedList).
  followups.moved = movedList(everybody, latestDate, { stopDays: RECENT_STOP_DAYS, cbDays: RECENT_CB_DAYS });
  // Annual reviews (reviews.js, the same file as HiStak's): every client with a Medicare plan in force, reviewed once a
  // season before AEP, from the log saved in the profile. The review calls that are due (a booking or a call back on
  // its day, a retry after no answer, a plan change to confirm) join the call list, after the 90-day window.
  const reviews = buildReviews((config.profile || {}).reviews, everybody, { today: config.today, asOf: latestDate, clients: clientList,
    fu: (config.profile || {}).followups });
  if (reviews.followups.length) {
    const cut = followups.items.findIndex(it => it.kind !== 'ma_window');
    followups.items.splice(cut < 0 ? followups.items.length : cut, 0, ...reviews.followups);
    followups.counts = countFollowups(followups.items, followups.today);
  }

  // ================= audit & reconciliation =================
  // Trust checks: does the summed net match the printed year-to-date? Are there
  // impossible YTD reversals (off-sequence statements), missing weeks, or residual
  // payments that dropped well below a policy's own norm (possible carrier error)?
  const nonPending = records.filter(r => !r.pending).sort((a, b) => (a.date < b.date ? -1 : 1));
  const byYr = {}; for (const r of nonPending) (byYr[r.year] ||= []).push(r);
  const ytdDrops = [];
  for (const y of Object.keys(byYr)) {
    const rs = byYr[y];
    for (let i = 1; i < rs.length; i++) {
      if (rs[i].ytd_total != null && rs[i - 1].ytd_total != null && rs[i].ytd_total < rs[i - 1].ytd_total - 1)
        ytdDrops.push({ date: rs[i].date, ytd: round2(rs[i].ytd_total),
          prev_date: rs[i - 1].date, prev_ytd: round2(rs[i - 1].ytd_total),
          drop: round2(rs[i - 1].ytd_total - rs[i].ytd_total) });
    }
  }
  // Same cadence gaps the Review page uses — one source of truth, pending weeks counted,
  // cross-year gaps included, user-dismissed gaps excluded.
  const cadenceGaps = activeGaps.map(g => ({ from: g.after, to: g.before, days: g.days }));
  const reconciliation = allYears.map(y => {
    const rs = byYr[y] || [];
    const summed = round2(rs.reduce((s, r) => s + num(r.pay_period_net), 0));
    const listed = round2(rs.reduce((s, r) => s + num(r.listed), 0));   // from companies' own lists, which the printed year doesn't count
    const printed = round2(rs.reduce((m, r) => (r.ytd_total != null && r.ytd_total > m ? r.ytd_total : m), 0));
    const components = {
      advances: round2(rs.reduce((s, r) => s + num(r.advances_total), 0)),
      residual: round2(rs.reduce((s, r) => s + num(r.residual_total), 0)),
      chargebacks: round2(rs.reduce((s, r) => s + num(r.chargebacks_total), 0)),
      bonus: round2(rs.reduce((s, r) => s + num(r.bonus_total), 0)),
      // imputed 1099 trip value: in the printed YTD, but carved out of cash net — explains that gap
      trip: round2(rs.reduce((s, r) => s + num(r.trip_total), 0)),
    };
    const withYtd = rs.filter(r => r.ytd_total != null);
    const latest = withYtd.length ? withYtd[withYtd.length - 1] : null;  // rs is date-sorted
    const drops = ytdDrops.filter(d => String(d.date).slice(0, 4) === String(y));
    return { year: y, summed_net: summed, printed_ytd: printed, ...(listed ? { listed } : {}), diff: !printed && listed ? 0 : round2(summed - listed - printed),
      pct: printed ? round2((summed - listed - printed) / printed) : null,
      components, drops,
      printed_latest: latest ? round2(latest.ytd_total) : null, printed_latest_date: latest ? latest.date : null };
  });
  // residual "dip" watch: a policy whose latest residual is well under its own median.
  // Exclude families whose payout structure naturally steps down and would false-positive:
  //  - Medicare Advantage (large initial -> small monthly renewal), and
  //  - Life / Final Expense (first year is ~9 months advanced, then months 10-12 paid
  //    "as earned", so those trailing payments are legitimately smaller).
  const payByPol = {};
  for (const r of nonPending) for (const it of (r.items || [])) {
    if (it.section === 'commission' && it.policy && it.payable > 0 && !DIP_SKIP.has(productFamily(it.product)))
      (payByPol[it.policy] ||= { client: it.client, carrier: it.carrier, product: it.product, pays: [] })
        .pays.push({ date: r.date, amt: it.payable });
  }
  const underpaid = [];
  for (const [policy, d] of Object.entries(payByPol)) {
    if (d.pays.length < 4) continue;
    const amts = d.pays.map(p => p.amt).sort((a, b) => a - b);
    const med = amts[Math.floor(amts.length / 2)];
    const last = d.pays[d.pays.length - 1];
    if (med > 5 && last.amt < med * 0.5)
      underpaid.push({ policy, client: d.client, carrier: d.carrier, product: d.product,
        median: round2(med), latest: round2(last.amt), latest_date: last.date, shortfall: round2(med - last.amt) });
  }
  underpaid.sort((a, b) => b.shortfall - a.shortfall);
  const audit = {
    ytd_drops: ytdDrops, cadence_gaps: cadenceGaps, reconciliation, underpaid: underpaid.slice(0, 100),
    counts: { ytd_drops: ytdDrops.length, cadence_gaps: cadenceGaps.length, underpaid: underpaid.length },
  };

  // ================= book value & forward residual cash-flow =================
  // In-force valuation: annualized residual times an industry multiple range. Forward
  // cash-flow: what the policies in the book pay over the next 12 months, clients leaving at their usual rate.
  const monthlyResidual = round2(residualAnnual / 12);
  const famMA = byFamily.find(f => f.key === 'Medicare Advantage');
  // What one Medicare Advantage member pays a month: the usual payment of the ones paying in the last three months.
  // Policies sold before the earliest statement here: their residual comes in, but no statement shows the sale, so they
  // are in no persistency figure. The book's own figures count the ones in force (in force, value, renewals): with only
  // this year's statements in, they can be most of the book. In force as on the client's page (everybody, above).
  const beforeOn = new Set(everybody.filter(p => p.before && p.status === 'Yes').map(p => p.policy));
  const earlier = policies.filter(p => beforeOn.has(p.policy));
  for (const p of earlier) p.before = true;   // Ask your book counts these with the rest
  const earlierPaid = earlier.map(p => ({ carrier: p.carrier, family: p.type, residual: p.total, residualPayments: p.payments, firstResidual: polMap[p.policy].first, lastResidual: polMap[p.policy].last }));
  const inforce = active + earlier.length, earlierMA = earlier.filter(p => p.type === 'Medicare Advantage');
  const paysOf = fam => { const l = pols.filter(p => p.family === fam).concat(earlier.filter(p => p.type === fam)).filter(p => payingNow[p.policy]).map(p => payingNow[p.policy]); return l.length ? l.reduce((x, y) => x + y, 0) / l.length : 0; };
  const matureMAMonthly = paysOf('Medicare Advantage');
  // New members whose residual hasn't started (one already paying is in the run-rate), by the January theirs is due: the last
  // sales' are due now, this year's start next January, and this fall's the January after that (firstyear.js).
  const notYet = pols.filter(p => p.status === 'Yes' && p.advances > 0 && !p.residualPayments && p.residualFrom);
  const waiting = ['Medicare Advantage', 'Part D (PDP)'].map(fam => ({ fam, pay: paysOf(fam), l: notYet.filter(p => p.family === fam).map(p => p.residualFrom), who: notYet.filter(p => p.family === fam) })).filter(w => w.l.length && (w.pay > 0 || w.fam === 'Medicare Advantage'));
  const nextJan = `${curYear + 1}-01-01`, count = (ws, f) => ws.reduce((s, w) => s + w.l.filter(f).length, 0), MAw = waiting.filter(w => w.fam === 'Medicare Advantage');
  const isNext = d => d === nextJan, isDue = d => d < nextJan, isLater = d => d > nextJan;
  const stepBy = d => waiting.reduce((s, w) => s + w.pay * w.l.filter(x => x <= d).length, 0);
  const maStepUp = round2(stepBy(nextJan));
  const [ly, lm] = (latestDate || (curYear + '-01-01')).split('-').map(Number);
  const cashflow = [];
  const next12 = plan.ahead; delete plan.ahead;   // month by month, policy by policy (plan.js bookAhead): the same book as on the Income planner
  for (let i = 1; i <= 12; i++) {
    const mIdx = (lm - 1) + i, y = ly + Math.floor(mIdx / 12), mo = ((mIdx % 12) + 12) % 12, m = (next12 && next12.months[i - 1]) || { paying: 0, starting: 0 };
    cashflow.push({ label: MONTHS[mo] + " '" + String(y).slice(2), year: y, month: mo + 1,
      base: m.paying, stepup: m.starting, amount: round2(m.paying + m.starting) });
  }
  // Book value by line of business: the annual residual split by each family's share of what the book pays a year, times what
  // that line sells for. Hardly anybody publishes multiples, so these are what could be found (looked up January 2027; the page says so too):
  //  - Medicare Advantage: "generally between 1.75-2.5x+ of the annualized renewal commissions" (New Horizons, which values books; June 2022)
  //  - Med Supp: 1x, 1.25x and about 1.8x, from agents who bought or sold (Insurance Forums, 2018 to 2024): its commission drops after the 6th to 10th year
  //  - Part D: at most 1x (the same)
  //  - everything else has no figure of its own: 1.5 to 2.5, what the same agents call the usual for a whole book
  const FAMILY_MULT = {
    'Medicare Advantage': [1.75, 2.1, 2.5],
    'Med Supp':           [1, 1.5, 2],
    'Part D (PDP)':       [0.5, 0.75, 1],
  };
  const DEF_MULT = [1.5, 2, 2.5];
  const valueByType = residualShares(pols, earlierPaid, 'family').map(f => {   // by what each line pays a year, not by what it has paid since the beginning
    const annual = round2(residualAnnual * f.share);
    const m = FAMILY_MULT[f.family] || DEF_MULT;
    return { type: f.family, residual_annual: annual, mult_low: m[0], mult_mid: m[1], mult_high: m[2],
      low: round2(annual * m[0]), mid: round2(annual * m[1]), high: round2(annual * m[2]) };
  }).filter(t => t.residual_annual > 0).sort((a, b) => b.mid - a.mid);
  const sumV = k => round2(valueByType.reduce((s, t) => s + t[k], 0));
  const vLow = sumV('low'), vMid = sumV('mid'), vHigh = sumV('high');
  const blend = v => residualAnnual > 0 ? round2(v / residualAnnual) : 0;
  const value = {
    residual_annual: residualAnnual,
    inforce_policies: inforce,
    earlier: { policies: earlier.length, clients: new Set(earlier.map(p => p.client).filter(c => !clientSummaries[c])).size },   // sold before the first statement
    monthly_residual: monthlyResidual,
    new_ma_this_year: count(waiting, isNext),            // start next January
    new_ma_due: count(waiting, isDue),                   // first payment due any day
    new_ma_later: count(waiting, isLater),               // sold this fall for next year: they start the January after it
    new_ma_lines: waiting.map(w => w.fam === 'Medicare Advantage' ? w.fam : 'Part D').join(' and ') || 'Medicare Advantage',
    ma_step_up_monthly: maStepUp,
    // Grounding figures for the what-if sliders and goal advisor:
    avg_residual_per_policy: inforce ? round2(residualAnnual / inforce) : 0,  // annual residual a typical active policy adds
    base_retention: held + ended1 ? round2(held / (held + ended1 + pols.filter(p => p.to_zero).length)) : null,   // observed persistency (null if unknown); a plan left for one that pays nothing counts as gone: this is about the money
    book_value: ownMultiple({ mult_low: blend(vLow) || DEF_MULT[0], mult_mid: blend(vMid) || DEF_MULT[1], mult_high: blend(vHigh) || DEF_MULT[2],
      low: vLow, mid: vMid, high: vHigh, by_type: valueByType, blended_mult: blend(vMid) || DEF_MULT[1] }, residualAnnual, ((config.profile || {}).tax || {}).bookx),
    cashflow,
    cashflow_total: round2(cashflow.reduce((s, m) => s + m.amount, 0)),
  };
  // AEP re-enrollment forecast: next year's Medicare Advantage renewal income. Every active
  // MA member (including this year's new enrollments, who begin paying in January) renews at
  // roughly their per-member annual residual, discounted by the retention rate.
  const activeMA = (famMA ? famMA.active : 0) + earlierMA.length, laterMA = count(MAw, isLater), renewing = Math.max(0, activeMA - laterMA);   // a member still in the first year then has nothing to renew
  const perMemberAnnual = round2(matureMAMonthly * 12);
  const toZero = pols.filter(p => p.to_zero && p.family === 'Medicare Advantage').length, maKept = famMA ? famMA.active + famMA.unpaid : 0;   // moved to a plan without commission: stayed, and pays no more
  const maRetention = (famMA && famMA.persistency != null) ? (toZero ? round2(maKept / (maKept + famMA.lapsed + toZero)) : famMA.persistency) : 0.85;
  const maNext = lineYear(plan, 'ma', Number(latestDate.slice(0, 4)) + 1);   // month by month: each member from the January theirs begins, with the line's usual losses
  value.ma_renewal = {
    active_members: activeMA,
    new_this_year: count(MAw, isNext),
    new_due: count(MAw, isDue),
    new_later: laterMA,
    per_member_annual: perMemberAnnual,
    retention: maRetention,
    next_year_income: maNext && maNext.paid > 0 ? maNext.paid : round2(renewing * perMemberAnnual * maRetention),
    next_year_income_full: maNext && maNext.paid > 0 ? maNext.full : round2(renewing * perMemberAnnual),  // if every member renews
  };

  // ================= convention (ASB incentive-trip) qualification =================
  // Points on new, ISSUED annualized premium over the qualification window, per the
  // official rules. Product credit: MedSupp 125% of annualized premium (AARP/UHC flat
  // 1,500); Medicare Advantage flat 2,000/policy; annuities 15% of premium; life and
  // LTC/other supplemental health 250% of annualized premium. Part D and <65 medical
  // don't count. Also tracked: >=25 issued apps and >=50% of credit from non-MA lines.
  // The newest window whose rules are known here, by the year of its trip. When it is over the next one opens the day after
  // (ASB's run from February to January) and is counted by the same rules until the new ones are in: rules says which.
  // NEW RULES: change CONV_KNOWN, the levels and the points below.
  const CONV_KNOWN = { trip: 2027, start: '02-01', end: '01-31' };
  const convWindow = trip => ({ trip, start: `${trip - 1}-${CONV_KNOWN.start}`, end: `${trip}-${CONV_KNOWN.end}` });
  const CONV_ELIGIBLE = new Set(['Medicare Advantage', 'Med Supp', 'Annuity',
    'Life / Final Expense', 'Hospital / Supplemental', 'Dental / Vision']);
  // ASB credits a policy when it's issued AND paid through one check, so the window applies to
  // the date the policy first pays on a statement (no lag). profile.convention_pay_lag_days can
  // still shift it if ASB ever changes how it dates credit.
  const CONV_LAG = (config.profile && Number(config.profile.convention_pay_lag_days) >= 0)
    ? Number(config.profile.convention_pay_lag_days) : 0;
  const shiftDate = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  // A policy's credit date is its first payment, whether that's an advance or an as-earned
  // commission line (many hospital/supplemental and MA plans never pay an advance). Premium,
  // product and split come from its first advance when it has one, since as-earned lines often
  // carry no premium.
  // Guard: a policy already on the books before your earliest statement also first "appears"
  // as a commission line, so as-earned policies only count when they first pay at least 45
  // days after your earliest statement (anything older would have shown up by then). Annuity
  // commission lines are trails on old contracts, never new business.
  const histStart = records.reduce((m, r) => (r.date && (!m || r.date < m) ? r.date : m), null);
  const asEarnedFrom = histStart ? shiftDate(histStart, 45) : null;
  const convFirst = {};
  for (const r of records) for (const it of (r.items || [])) {
    if (it.src || !it.policy || !(it.section === 'advances' || (it.section === 'commission' && it.payable > 0))) continue;   // a company's own list isn't business through the agency
    const cur = convFirst[it.policy];
    const info = { premium: it.premium, product: it.product, carrier: it.carrier, client: it.client, agents: it.agents };
    if (!cur) { convFirst[it.policy] = { date: r.date, fromAdv: it.section === 'advances', ...info }; continue; }
    if (r.date < cur.date) cur.date = r.date;
    if (it.section === 'advances' && !cur.fromAdv) Object.assign(cur, info, { fromAdv: true });
    else if (!cur.fromAdv && !num(cur.premium) && num(it.premium)) cur.premium = it.premium;
  }
  const convPointsFor = (fam, premium, carrier, product) => {
    const pm = num(premium);
    const tag = `${carrier || ''} ${product || ''}`;
    if (fam === 'Medicare Advantage') return { pts: 2000, ma: true, basis: '2,000 / policy' };
    if (fam === 'Med Supp') {
      if (/UNITEDHEALTH|\bUHC\b|AARP/i.test(tag)) return { pts: 1500, ma: false, basis: 'AARP/UHC flat 1,500' };
      return { pts: round2(pm * 12 * 1.25), ma: false, basis: '125% of annualized premium' };
    }
    if (fam === 'Annuity') return { pts: round2(pm * 0.15), ma: false, basis: '15% of premium' };
    if (fam === 'Life / Final Expense') return { pts: round2(pm * 12 * 2.5), ma: false, basis: '250% of annualized premium' };
    if (fam === 'Hospital / Supplemental') return { pts: round2(pm * 12 * 2.5), ma: false, basis: '250% of annualized premium' };
    if (fam === 'Dental / Vision') return { pts: round2(pm * 12 * 2.5), ma: false, basis: '250% (supplemental health)' };
    return { pts: 0, ma: false, basis: 'does not count' };
  };
  // Level -> qualifying production (in convention points). Each level qualifies on downline
  // OR personal production (per the corrected reading). Levels 7+ list only a downline
  // number; levels above 9 aren't published (shown as >= level 9).
  const CONV_LEVELS = [
    { level: 1, personal: 275000, downline: null },
    { level: 2, personal: 310000, downline: 1670000 },
    { level: 2.5, personal: 310000, downline: 1700000 },
    { level: 3, personal: 360000, downline: 1700000 },
    { level: 3.5, personal: 360000, downline: 1750000 },
    { level: 4, personal: 410000, downline: 1800000 },
    { level: 4.5, personal: 410000, downline: 1900000 },
    { level: 5, personal: 525000, downline: 2100000 },
    { level: 5.5, personal: 525000, downline: 2500000 },
    { level: 6, personal: 650000, downline: 2800000 },
    { level: 6.5, personal: 650000, downline: 3000000 },
    { level: 7, personal: null, downline: 3300000 },
    { level: 7.5, personal: null, downline: 3300000 },
    { level: 8, personal: null, downline: 3300000 },
    { level: 8.5, personal: null, downline: 3300000 },
    { level: 9, personal: null, downline: 5800000 },
    { level: 9.5, personal: null, downline: 5800000 },
    { level: 10, personal: null, downline: 5800000 },
  ];
  // Only the statement holder's SHARE counts, not the whole policy premium. Your share is
  // the percentage paid to you = 100 minus the other writing agents' listed cuts. Names/LLCs
  // that are you (config.profile.self_names) count toward you, not against. Downline share is
  // the downline agents' listed cuts; combined = your share + downline share.
  const selfSet = new Set((((config.profile || {}).self_names) || []).map(normName).filter(Boolean));
  const convExclude = new Set((((config.profile || {}).convention_exclude) || []).map(String)); // you force-excluded
  const convInclude = new Set((((config.profile || {}).convention_include) || []).map(String)); // you force-counted (override auto)
  // Auto-detect replacements: a new policy in the SAME product family for the SAME client, when
  // that client already had an earlier policy of that family, is a replacement (e.g. MA plan A
  // 2025 -> MA plan B 2026). Build a client+family index of every policy's earliest date.
  const normClient = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const polHist = {};
  for (const r of records) for (const it of (r.items || [])) {
    if (!it.policy) continue;
    const h = (polHist[it.policy] ||= { client: normClient(it.client), family: productFamily(it.product), first: r.date });
    if (r.date < h.first) h.first = r.date;
    if (!h.last || r.date > h.last) h.last = r.date;
    if (!h.client && it.client) h.client = normClient(it.client);
  }
  const cfIndex = {};
  for (const [pol, h] of Object.entries(polHist)) { if (!h.client) continue; (cfIndex[h.client + '|' + h.family] ||= []).push({ policy: pol, first: h.first, last: h.last }); }
  // one window: what counts in it, and how far it is
  const conventionFor = W => {
  const PAY_START = shiftDate(W.start, CONV_LAG), PAY_END = shiftDate(W.end, CONV_LAG);
  const effExcludedSet = new Set();
  const convPols = [], convFamMap = {};
  const convPSeries = {}, convCSeries = {};       // personal series, combined (personal + downline) series
  let convPts = 0, convMA = 0, convApps = 0, convFyc = 0, convDPts = 0, convPApps = 0;
  for (const [policy, d] of Object.entries(convFirst)) {
    if (d.date < PAY_START || d.date > PAY_END) continue;   // payment date shifted to match the issue window
    const fam = productFamily(d.product);
    if (!d.fromAdv && (fam === 'Annuity' || !asEarnedFrom || d.date < asEarnedFrom)) continue; // see guard above
    if (!CONV_ELIGIBLE.has(fam)) continue;              // Part D, unclassified -> not eligible
    const cp = convPointsFor(fam, d.premium, d.carrier, d.product);
    const ags = d.agents || [];
    const otherListed = ags.reduce((s, a) => s + (selfSet.has(normName(a.name)) ? 0 : (a.level || 0)), 0);
    // A policy a DOWNLINE agent wrote is override income (their production, not yours) — it
    // counts toward downline/combined, NOT personal. Peer splits (co-agents who aren't your
    // downline) still count your share as personal.
    // Your share = 100 minus everyone else's listed cut. A split with a downline agent still gives
    // you your half; a policy your downline wrote outright (listed at 100) leaves you 0.
    const selfShare = Math.max(0, Math.min(100, 100 - otherListed)) / 100;
    // The downline's listed cuts, never more than what's left after yours: shares can't add up past 100%.
    const dlShare = Math.min(1 - selfShare, ags.reduce((s, a) => s + ((isDL[normName(a.name)] && !selfSet.has(normName(a.name))) ? (a.level || 0) : 0), 0) / 100);
    const pPts = cp.pts * selfShare, dPts = cp.pts * dlShare;
    // auto-detect replacement: earlier policy, same client + family
    const autoReplacement = (cfIndex[normClient(d.client) + '|' + fam] || [])
      .some(x => x.policy !== policy && x.first < d.date && x.last <= shiftDate(d.date, 60));
    // effective exclusion: force-excluded, or auto-replacement unless you force-counted it
    const excluded = convExclude.has(String(policy)) || (autoReplacement && !convInclude.has(String(policy)));
    if (excluded) effExcludedSet.add(String(policy));
    if (!excluded) {
      convApps++; if (selfShare > 0) convPApps++;
      convPts += pPts; if (cp.ma) convMA += pPts; convDPts += dPts;
      if (pPts > 0) (convPSeries[d.date] ||= { date: d.date, points: 0 }).points += pPts;
      const combined = pPts + dPts;
      if (combined > 0) (convCSeries[d.date] ||= { date: d.date, points: 0 }).points += combined;
      const fm = (convFamMap[fam] ||= { family: fam, policies: 0, points: 0, ma: cp.ma });
      if (selfShare > 0) fm.policies++;   // yours: a policy your downline wrote outright counts toward the combined total only
      fm.points += pPts;
    }
    const annualized = fam === 'Annuity' ? round2(num(d.premium)) : round2(num(d.premium) * 12);
    convPols.push({ date: d.date, policy, client: d.client, carrier: d.carrier, product: d.product, family: fam,
      premium: round2(num(d.premium)), annualized, basis: cp.basis, self_share: Math.round(selfShare * 100),
      points: round2(pPts), ma: cp.ma, excluded, auto_replacement: autoReplacement });
  }
  convPols.sort((a, b) => b.points - a.points);
  // first-year commission (dollars) actually paid to YOU on eligible business in the window —
  // excludes overrides on policies your downline wrote (that's not your first-year commission).
  for (const r of records) {
    if (r.date < PAY_START || r.date > PAY_END) continue;
    for (const it of (r.items || [])) {
      if (it.section !== 'advances' || !it.policy || !CONV_ELIGIBLE.has(productFamily(it.product))) continue;
      if (effExcludedSet.has(String(it.policy))) continue;
      const other = (it.agents || []).reduce((s, a) => s + (selfSet.has(normName(a.name)) ? 0 : (a.level || 0)), 0);
      if (other < 100) convFyc += it.payable;
    }
  }
  const convNonMA = round2(convPts - convMA);
  const winDays = Math.round((Date.parse(W.end + 'T00:00:00Z') - Date.parse(W.start + 'T00:00:00Z')) / 86400000) + 1;
  const convAsOf = (latestDate > W.start ? latestDate : W.start);
  // the days left run on today's date; points and apps are as of the newest statement
  const convNow = nowISO > convAsOf ? nowISO : convAsOf;
  const convElapsed = Math.min(Math.max(Math.round((Date.parse(convNow + 'T00:00:00Z') - Date.parse(W.start + 'T00:00:00Z')) / 86400000) + 1, 0), winDays);
  return {
    trip: W.trip, rules: CONV_KNOWN.trip,
    window: { start: W.start, end: W.end },
    pay_lag_days: CONV_LAG, pay_window: { start: PAY_START, end: PAY_END },
    as_of: latestDate,
    points: round2(convPts), points_ma: round2(convMA), points_nonma: convNonMA,
    apps: convPApps, apps_needed: 25,
    nonma_share: convPts ? round2(convNonMA / convPts) : null,
    nonma_rule_met: convNonMA >= convPts * 0.5,
    by_family: Object.values(convFamMap).map(f => ({ ...f, points: round2(f.points) })).sort((a, b) => b.points - a.points),
    policies: convPols.slice(0, 500),
    elapsed_frac: round2(convElapsed / winDays), days_left: Math.max(0, winDays - convElapsed),
    fyc: round2(convFyc),
    auto_replacements: convPols.filter(p => p.auto_replacement).length,
    personal_points: round2(convPts), personal_apps: convPApps,
    personal_series: Object.values(convPSeries).sort((a, b) => (a.date < b.date ? -1 : 1)),
    downline_points: round2(convDPts),
    combined_points: round2(convPts + convDPts),
    combined_series: Object.values(convCSeries).sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
  };
  // ---- per-product baseline for the "what will it take" sliders ----
  // Your average convention points per app in each line, from EVERY policy you personally
  // wrote (all history, not just the window — more data, steadier average), under the same
  // rules: your share only, replacements/exclusions out, downline-written business out.
  // Lines you've never written fall back to a rule-based assumption (flagged default:true).
  // Also the average ANNUALIZED premium per app (annuity: total premium) so the planner can
  // work in premium dollars and translate back to an app count.
  // rate = points per $1 of annualized premium (MA is flat per policy, so it has none).
  const CONV_DEFAULT_AVG = {
    'Medicare Advantage': { pts: 2000, prem: 0, note: 'flat 2,000 / policy' },
    'Med Supp': { pts: 2250, prem: 1800, note: 'assumes ~$150/mo at 125%' },
    'Annuity': { pts: 7500, prem: 50000, note: 'assumes ~$50k premium at 15%' },
    'Life / Final Expense': { pts: 1500, prem: 600, note: 'assumes ~$50/mo at 250%' },
    'Hospital / Supplemental': { pts: 1200, prem: 480, note: 'assumes ~$40/mo at 250%' },
    'Dental / Vision': { pts: 1050, prem: 420, note: 'assumes ~$35/mo at 250%' },
  };
  const avgAcc = {};
  for (const [policy, d] of Object.entries(convFirst)) {
    const fam = productFamily(d.product);
    if (!CONV_ELIGIBLE.has(fam)) continue;
    if (!d.fromAdv && (fam === 'Annuity' || !asEarnedFrom || d.date < asEarnedFrom)) continue;
    const ags = d.agents || [];
    if (ags.some(a => isDL[normName(a.name)] && !selfSet.has(normName(a.name)))) continue;   // downline wrote it
    const share = Math.max(0, Math.min(100, 100 - ags.reduce((s, a) => s + (selfSet.has(normName(a.name)) ? 0 : (a.level || 0)), 0))) / 100;
    if (share <= 0) continue;
    const autoRepl = (cfIndex[normClient(d.client) + '|' + fam] || []).some(x => x.policy !== policy && x.first < d.date && x.last <= shiftDate(d.date, 60));
    if (convExclude.has(String(policy)) || (autoRepl && !convInclude.has(String(policy)))) continue;
    const pts = convPointsFor(fam, d.premium, d.carrier, d.product).pts * share;
    if (!(pts > 0)) continue;
    const a = (avgAcc[fam] ||= { n: 0, pts: 0, prem: 0 });
    a.n++; a.pts += pts;
    a.prem += (fam === 'Annuity' ? num(d.premium) : num(d.premium) * 12) * share;
  }
  const CONV_RATE = { 'Medicare Advantage': null, 'Med Supp': 1.25, 'Annuity': 0.15,
    'Life / Final Expense': 2.5, 'Hospital / Supplemental': 2.5, 'Dental / Vision': 2.5 };
  const convAvgByFamily = [...CONV_ELIGIBLE].map(fam => {
    const a = avgAcc[fam], dflt = CONV_DEFAULT_AVG[fam];
    const base = { family: fam, ma: fam === 'Medicare Advantage', rate: CONV_RATE[fam] };
    return a && a.n
      ? { ...base, avg_points: round2(a.pts / a.n), avg_premium: round2(a.prem / a.n), sample: a.n, default: false }
      : { ...base, avg_points: dflt.pts, avg_premium: dflt.prem, sample: 0, default: true, note: dflt.note };
  });
  const convLevel = (config.profile && config.profile.convention_level != null) ? Number(config.profile.convention_level) : null;
  // candidate self-identities: only LLCs/entities that have been paid SOLO at 100% (the sole
  // writing agent at level 100) on at least one line. That's the only case an LLC could be
  // your own payee identity (an individual paid through their LLC) or a downline's LLC. An
  // LLC that only ever appears at a partial split is someone you override, not you.
  const CAND_LLC = /\b(LLC|INC|BROKERAGE|FINANCIAL|RETIREMENT|INSURANCE|AGENCY|GROUP|SOLUTIONS|SERVICES|ADVISORS|LTD|CORP|ENTERPRISES)\b/i;
  const CAND_HOUSE = /AMERICAN SENIOR BENEFITS|\bASB\b|INTEREST|BONUS|OVERRIDE|ADJUSTMENT|EARNINGS|COMPENSATION/i;
  const soloStats = {};
  let policyLineTotal = 0;
  for (const r of records) for (const it of (r.items || [])) {
    if (it.section !== 'advances' || !it.policy) continue;
    policyLineTotal++;
    const ags = it.agents || []; if (ags.length !== 1) continue;   // solo = single writing agent
    const a = ags[0], nm = (a.name || '').trim();
    if (!nm || CAND_HOUSE.test(nm) || !CAND_LLC.test(nm)) continue;
    const st = (soloStats[nm] ||= { name: nm, solo100: 0 });
    if ((a.level || 0) >= 100) st.solo100++;
  }
  // An LLC paid 100% solo is either a downline's LLC or your own. If it were YOURS, essentially
  // all your business would run through it -> high coverage marks it "likely you"; occasional
  // 100%-solo marks it "likely a downline's LLC".
  const convCandidates = Object.values(soloStats).filter(s => s.solo100 > 0)
    .map(s => { const cov = policyLineTotal ? s.solo100 / policyLineTotal : 0;
      return { name: s.name, count: s.solo100, coverage: round2(cov),
        note: cov >= 0.4 ? 'likely your own LLC — most business runs through it' : 'likely a downline\'s LLC' }; })
    .sort((a, b) => b.count - a.count).slice(0, 20);
  // today's window, and the one before it once a new one has opened (its last result, for ASB's own list to be held against)
  const convTrip = Math.max(CONV_KNOWN.trip, +nowISO.slice(0, 4) + (nowISO > convWindow(+nowISO.slice(0, 4)).end ? 1 : 0));
  const convention = Object.assign(conventionFor(convWindow(convTrip)), {
    avg_by_family: convAvgByFamily,
    persistency: (retention && retention.totals) ? retention.totals.persistency : null,
    level: convLevel, levels: CONV_LEVELS,
    alt: { new_contract_personal: 260000, fyc_levels_1_7: 150000 },
    self_names: (((config.profile || {}).self_names) || []),
    candidates: convCandidates,
    force_exclude: [...convExclude], force_include: [...convInclude],
  }, convTrip > CONV_KNOWN.trip ? { last: conventionFor(convWindow(convTrip - 1)) } : {});

  // ================= premium placed =================
  // What clients pay for what you sold, by the day each policy first paid: monthly premiums times twelve, an annuity its whole
  // deposit. Your share of a split policy, as on Convention. Medicare Advantage and Part D pay by the policy, so they are not in it.
  const PLACED = new Set(['Med Supp', 'Annuity', 'Life / Final Expense', 'Hospital / Supplemental', 'Dental / Vision']);
  const placedBy = {}, placedNo = {};   // date|line|carrier; the policies whose statements show no premium, by year
  for (const d of Object.values(convFirst)) {
    const fam = productFamily(d.product); if (!PLACED.has(fam) || (!d.fromAdv && (fam === 'Annuity' || !asEarnedFrom || d.date < asEarnedFrom))) continue;
    const share = Math.max(0, 100 - (d.agents || []).reduce((s, a) => s + (selfSet.has(normName(a.name)) ? 0 : (a.level || 0)), 0)) / 100; if (!(share > 0)) continue;
    const pm = num(d.premium) * (fam === 'Annuity' ? 1 : 12) * Math.min(1, share); if (!(pm > 0)) { placedNo[d.date.slice(0, 4)] = (placedNo[d.date.slice(0, 4)] || 0) + 1; continue; }
    const x = (placedBy[`${d.date}|${fam}|${d.carrier}`] ||= { date: d.date, line: fam, carrier: d.carrier, premium: 0, policies: 0 }); x.premium += pm; x.policies++;
  }
  const placed = { rows: Object.values(placedBy).map(x => ({ ...x, premium: round2(x.premium) })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.line < b.line ? -1 : 1)), unknown: placedNo };

  // ---- chargebacks (clawbacks) breakdown ----------------------------------
  // Advances get clawed back when a policy lapses early. This pulls every chargeback
  // line out on its own so the agent can see where the money is going back, and at what
  // rate relative to what each carrier advanced.
  const money2 = v => '$' + NF2.format(round2(v));
  const cbItems = [];
  const advByCarrier = {};
  // Count-based view (per application / policy, not premium dollars): a dollar rate is skewed by a
  // few high-premium cases, so we also track how many distinct policies were written vs. clawed back.
  const writtenByCarrier = {}, cbPolByCarrier = {}, allWritten = new Set(), allCbPol = new Set();
  // A chargeback is a policy clawback. The statement's chargeback section also carries
  // non-policy deductions — office-expense fees and production-bonus/trip reversals —
  // which have no policy number and a non-carrier bucket. Those are real deductions but
  // not clawbacks, so they'd badly inflate the chargeback total and rate; keep them out
  // of this view (they still count in each record's chargebacks_total for net reconciliation).
  const isPolicyClawback = it => it.policy && it.product !== 'MISC'
    && it.carrier !== 'Fees' && it.carrier !== 'Bonus / Adjustment';
  for (const r of records) for (const it of (r.items || [])) {
    if (it.section === 'chargebacks') {
      if (!isPolicyClawback(it)) continue;
      cbItems.push({ date: r.date, year: r.year, carrier: it.carrier, family: productFamily(it.product),
        client: it.client, product: it.product, policy: it.policy, amount: round2(it.payable) });
      if (!parts.has(it.policy)) { (cbPolByCarrier[it.carrier] ||= new Set()).add(it.policy); allCbPol.add(it.policy); }
    } else if (it.section === 'advances') {
      advByCarrier[it.carrier] = (advByCarrier[it.carrier] || 0) + it.payable;
      if (it.policy) { (writtenByCarrier[it.carrier] ||= new Set()).add(it.policy); allWritten.add(it.policy); }
    }
  }
  const setN = (m, k) => (m[k] ? m[k].size : 0);
  const policiesWritten = allWritten.size, policiesChargedBack = allCbPol.size;
  const cbCar = {}, cbFam = {}, cbYr = {}, cbSer = {};
  for (const c of cbItems) {
    (cbCar[c.carrier] ||= { amount: 0, count: 0 }); cbCar[c.carrier].amount += c.amount; cbCar[c.carrier].count++;
    (cbFam[c.family] ||= { amount: 0, count: 0 }); cbFam[c.family].amount += c.amount; cbFam[c.family].count++;
    cbYr[c.year] = (cbYr[c.year] || 0) + c.amount;
    cbSer[c.date] = (cbSer[c.date] || 0) + c.amount;
  }
  const totalCb = round2(cbItems.reduce((s, c) => s + c.amount, 0));
  const totalAdvAll = round2(records.reduce((s, r) => s + num(r.advances_total), 0));
  // Split the clawback into true chargebacks (the client is gone) vs. rewrites (the
  // policy was reissued as a comparable product, so a fresh initial commission offsets
  // the clawback). Classification is per policy — see the rewrite block above.
  const rewrittenPolSet = new Set(Object.keys(polLoss).filter(k => polLoss[k] === 'rewrite'));
  let cbTrueAmt = 0, cbRewriteAmt = 0, cbPartAmt = 0; const cbPartPols = new Set();   // part: the client stayed (cbwatch.js partsBack)
  const cbTruePols = new Set(), cbRewritePols = new Set();
  for (const c of cbItems) {
    const isRw = c.policy && rewrittenPolSet.has(c.policy);
    if (parts.has(c.policy)) { cbPartAmt += c.amount; cbPartPols.add(c.policy); }
    else if (isRw) { cbRewriteAmt += c.amount; if (c.policy) cbRewritePols.add(c.policy); }
    else { cbTrueAmt += c.amount; if (c.policy) cbTruePols.add(c.policy); }
  }
  const chargebacks = {
    total: totalCb, count: cbItems.length,
    rate_vs_advances: totalAdvAll ? round2(Math.abs(totalCb) / totalAdvAll * 100) : null,
    total_advances: totalAdvAll,
    // Subdivision of the clawback for the initial-commission window.
    true_chargebacks: { amount: round2(cbTrueAmt), policies: cbTruePols.size },
    rewrites: { amount: round2(cbRewriteAmt), policies: cbRewritePols.size },
    parts: { amount: round2(cbPartAmt), policies: cbPartPols.size },
    // count-based (per application): how many of the policies you wrote came back
    policies_written: policiesWritten,
    policies_charged_back: policiesChargedBack,
    policies_true_chargeback: cbTruePols.size,
    policies_rewritten: cbRewritePols.size,
    count_rate: policiesWritten ? round2(policiesChargedBack / policiesWritten * 100) : null,
    true_count_rate: policiesWritten ? round2(cbTruePols.size / policiesWritten * 100) : null,
    by_year: Object.fromEntries(allYears.map(y => [y, round2(cbYr[y] || 0)])),
    by_carrier: Object.entries(cbCar).map(([carrier, v]) => ({
      carrier, amount: round2(v.amount), count: v.count, advanced: round2(advByCarrier[carrier] || 0),
      rate: advByCarrier[carrier] ? round2(Math.abs(v.amount) / advByCarrier[carrier] * 100) : null,
      written: setN(writtenByCarrier, carrier), cb_policies: setN(cbPolByCarrier, carrier),
      count_rate: setN(writtenByCarrier, carrier) ? round2(setN(cbPolByCarrier, carrier) / setN(writtenByCarrier, carrier) * 100) : null,
    })).sort((a, b) => a.amount - b.amount),
    by_family: Object.entries(cbFam).map(([family, v]) => ({ family, amount: round2(v.amount), count: v.count }))
      .sort((a, b) => a.amount - b.amount),
    series: Object.entries(cbSer).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, amount]) => ({ date, amount: round2(amount) })),
    top: cbItems.slice().sort((a, b) => a.amount - b.amount).slice(0, 30)
      .map(c => ({ ...c, loss_type: parts.has(c.policy) ? 'part' : (c.policy && polLoss[c.policy]) || 'chargeback' })),
    // every one of them, newest first (top is only the 30 biggest)
    items: cbItems.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.amount - b.amount))
      .map(({ date, carrier, family, client, amount }) => ({ date, carrier, family, client, amount })),
  };

  // ---- pay by statement, carrier and product line together -----------------
  // What askbook.js answers "Aetna Med Supp residuals in June" from. One row per statement, carrier and line:
  // [date no., carrier no., family no., new business, residual, chargebacks]; the names are listed once.
  const splitMap = new Map(), splitNo = { dates: new Map(), carriers: new Map(), families: new Map() };
  const splitIdx = (k, v) => { const m = splitNo[k]; if (!m.has(v)) m.set(v, m.size); return m.get(v); };
  for (const r of records) for (const it of (r.items || [])) {
    const col = it.section === 'advances' ? 3 : it.section === 'commission' ? 4 : it.section === 'chargebacks' && isPolicyClawback(it) ? 5 : 0;
    if (!col) continue;
    const family = productFamily(it.product), k = r.date + '|' + it.carrier + '|' + family;
    if (!splitMap.has(k)) splitMap.set(k, [splitIdx('dates', r.date), splitIdx('carriers', it.carrier), splitIdx('families', family), 0, 0, 0]);
    splitMap.get(k)[col] += it.payable;
  }
  const bookSplit = { dates: [...splitNo.dates.keys()], carriers: [...splitNo.carriers.keys()], families: [...splitNo.families.keys()],
    rows: [...splitMap.values()].map(x => [x[0], x[1], x[2], round2(x[3]), round2(x[4]), round2(x[5])]) };

  // ---- forward-looking forecast: persistency, predicted chargebacks, projection band ----
  // Everything here is an estimate from the agent's own history — labelled as such in the UI.
  const monthsAgo = d => { const g = daysAgo(d); return g == null ? null : g / 30.44; };
  const aged = pols.filter(p => p.firstAdvance && !payOnce(p) && (!p.reenrolled || p.to_zero) && (p.status === 'Yes' || p.status === 'No' || p.unpaid)), holds = p => p.status === 'Yes' || !!p.unpaid;
  // Survival curve: of policies now at each age, how many are still paying.
  const ageDefs = [['0–3 mo', 0, 3], ['3–6 mo', 3, 6], ['6–12 mo', 6, 12], ['1–2 yr', 12, 24], ['2 yr +', 24, 1e4]];
  const persistCurve = ageDefs.map(([label, lo, hi]) => {
    const g = aged.filter(p => { const m = monthsAgo(p.firstAdvance); return m != null && m >= lo && m < hi; });
    const act = g.filter(holds).length;
    return { label, policies: g.length, persistency: g.length ? round2(act / g.length) : null };
  });
  const old13 = aged.filter(p => { const m = monthsAgo(p.firstAdvance); return m != null && m >= 13 && (p.lastResidual || p.status === 'No' || p.unpaid); });   // a plan whose first residual is still to come has shown nothing yet
  // 13-month persistency, as carriers count it: of the policies that are 13 months old or more, how many lasted those 13 months. One that
  // paid on past its first year and left later did; counting who still pays today marked an older book down for its age.
  const lasted = p => holds(p) || !!p.lastResidual && isoGap(p.firstAdvance, p.lastResidual) >= 355;
  const m13 = old13.length ? round2(old13.filter(lasted).length / old13.length) : null;
  const weakCarriers = retention.by_carrier.filter(c => (c.active + c.lapsed) >= 4 && c.persistency != null)
    .sort((a, b) => a.persistency - b.persistency).slice(0, 5)
    .map(c => ({ carrier: c.key, persistency: c.persistency, policies: c.active + c.lapsed, lapsed: c.lapsed, residual: c.residual }));
  // Predicted chargebacks: Chargeback watch's own figure (cbwatch.js), so there is one answer to what may still go back.
  const carrierCheck = buildCarrierCheck(records, pols, latestDate, { parts, firstYear: starts, ended });
  const cbwatch = buildCbWatch(pols, latestDate, { check: carrierCheck }), predictedCb = cbwatch.totals.expected, windowAdv = cbwatch.totals.at_risk;
  // Projection band: the year at today's pace ± how much the agent's per-period net actually varies.
  const curYearNet = series.filter(s => inSpan(s.date, 0, 364)).map(s => s.net).filter(n => isFinite(n));   // the last year's statements
  const base = round2(projections.net_annual || 0);
  let low = base, high = base, spreadFrac = 0;
  if (curYearNet.length) {
    const mean = curYearNet.reduce((a, b) => a + b, 0) / curYearNet.length;
    const sd = Math.sqrt(curYearNet.reduce((a, b) => a + (b - mean) ** 2, 0) / curYearNet.length);
    spreadFrac = curYearNet.length < 3 ? 0.4 : mean ? Math.min(0.4, Math.max(0.05, sd / Math.abs(mean))) : 0.12;   // one or two statements say little: the widest range
    // What's been paid is certain: only the rest of the year can still differ, so the range closes as the year goes by.
    const rest = Math.abs(base - (projections.net_ytd || 0)) * spreadFrac;
    low = round2(base - rest); high = round2(base + rest);
  }
  // A couple of grounded, actionable prompts tied to these forecasts.
  const fcSuggest = [];
  if (m13 != null && m13 < 0.85 && residualAnnual > 0) {
    const lift = Math.min(0.95, m13 + 0.05);
    fcSuggest.push({ title: `Lift 13-month persistency from ${Math.round(m13 * 100)}% toward ${Math.round(lift * 100)}%`,
      body: `Each point of persistency protects recurring residual. Closing this gap could retain roughly ${money0(residualAnnual * (lift - m13))}/yr in renewals — focus retention calls on the carriers below.` });
  }
  if (weakCarriers.length && weakCarriers[0].persistency < 0.75) {
    const w = weakCarriers[0];
    fcSuggest.push({ title: `${w.carrier} is your weakest book at ${Math.round(w.persistency * 100)}% persistency`,
      body: `${w.lapsed} of ${w.policies} ${w.carrier} policies have lapsed. A retention touch on this block protects more residual per call than anywhere else.` });
  }
  if (predictedCb > 0) {
    fcSuggest.push({ title: `About ${money0(predictedCb)} of recent advances may be clawed back`,
      body: `That is how your own sales went at the same age, on the ${money0(windowAdv)} of advances a carrier could still take back. A call to a new client in the first months is the cheapest way to cut it.` });
  }
  const forecast = {
    persistency: { overall: retention.totals.persistency, m13, curve: persistCurve, weak_carriers: weakCarriers },
    predicted_chargebacks: { next_window: predictedCb, window_advances: windowAdv, next_window_policies: cbwatch.totals.learned ? Math.max(Math.round(cbwatch.totals.count), predictedCb > 0 ? 1 : 0) : null, next_window_part: cbwatch.totals.learned && predictedCb > 0 && cbwatch.totals.count < 0.5, window_policies: cbwatch.totals.policies },
    projection_band: { base, low, high, spread_pct: base ? Math.round((high - low) / 2 / Math.abs(base) * 100) : 0, year: projections.current_year },
    suggestions: fcSuggest,
  };

  // ---- review inbox: statements that need a human look, and gaps in the cadence --------
  // Per-statement flags are computed on the raw parsed records (before the same-period merge)
  // so a specific bad statement can be pointed at. Gap detection works off the merged pay-period
  // dates and the typical cadence, to surface a pay period that looks missing.
  // The checks live in parser.assessQuality (shared with the upload response and the dashboard banner).
  const reviewFlags = r => assessQuality(r).issues;
  const reviewItems = [];
  for (const r of cloned.filter(x => !x.pending && keep(x))) {
    const issues = reviewFlags(r);
    if (issues.length) reviewItems.push({ file: r.file, holder: r.holder || null, sheet: r.sheet || null, date: r.date, net: num(r.pay_period_net), issues });
  }
  // Missing-week gaps come from the one shared cadence analysis above (also used by the
  // Audit tab) — pending/no-pay weeks count as coverage, cross-year gaps are caught, and
  // gaps the user marked "not missing" are excluded.
  const cadence = gapCadence;
  const dismissed = dismissedGaps;
  const gaps = activeGaps.map(g => ({ after: g.after, before: g.before, days: g.days,
    missing_est: g.missing_est, key: g.key, expected: g.expected }));
  // Weeks a statement was issued but nothing was paid (negative net after
  // chargebacks, or a positive net below the weekly payout minimum). These are
  // uploaded and accounted for — surfaced so the user can see the period is
  // covered and why it was $0, rather than wondering about a missing check.
  const noPay = cloned.filter(r => keep(r) && r.date && r.paid === false)
    .map(r => ({ file: r.file, holder: r.holder || null, sheet: r.sheet || null, date: r.date,
      net: num(r.pay_period_net), reason: r.no_pay_reason || 'pending' }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const review = {
    cadence_days: cadence ? Math.round(cadence) : null,
    gaps,
    dismissed_gaps: [...dismissed],
    statements: reviewItems.sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1)),
    no_pay: noPay,
    all: cloned.map(aside.say).sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1)),
    set_aside: takenOut.map(aside.say),
    counts: {
      flagged: reviewItems.length,
      high: reviewItems.filter(s => s.issues.some(i => i.sev === 'high')).length,
      gaps: gaps.length,
      missing_est: gaps.reduce((s, g) => s + g.missing_est, 0),
      no_pay: noPay.length,
      attention: reviewItems.length + gaps.length,
    },
  };

  // ---- book health score: one glanceable 0–100 from the drivers that make a book valuable ----
  const clampS = n => isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
  // Each carrier's share of what the book pays a year, as the scorecard has it (not of all it ever paid).
  const shares = residualShares(pols, earlierPaid), totRes = shares.reduce((s, c) => s + c.year, 0);
  const topShare = shares.length ? shares[0].share : 0, topCarrier = shares.length ? shares[0].carrier : null;
  anchorSaid: {
    const top3 = insights.stats.concentration = round2(shares.slice(0, 3).reduce((s, c) => s + c.share, 0));
    if (!shares.length || early) break anchorSaid;
    insights.working.splice(anchorAt, 0, { title: `${topCarrier} is your residual anchor`,
      body: `${topCarrier} is ${Math.round(topShare * 100)}% of the residual your book pays (${money0(shares[0].year)} a year). Retention here has the biggest dollar impact on your book.` });
    if (shares.length > 3 && top3 >= 0.6) insights.watch.unshift({ title: `Concentration: top 3 carriers = ${Math.round(top3 * 100)}% of residual`,
      body: `A large share of recurring income rides on a few carriers. Losing one book would hit hard — spreading new enrollments reduces the risk.` });
  }
  const persistForScore = (forecast.persistency.m13 != null) ? forecast.persistency.m13 : (retention.totals.persistency != null ? retention.totals.persistency : null);
  // First FINITE growth figure (guard against NaN, which passes a != null check and renders "NaN%").
  const yoy = [projections.observed && projections.observed.net_growth, bookGrowth]
    .find(v => typeof v === 'number' && isFinite(v));
  const attention = review.counts.attention;
  // Chargeback control uses TRUE chargebacks only — office-expense fees and bonus
  // reversals are already out, and rewrites (policies reissued as a comparable product)
  // are excluded too, because the client stayed so it isn't a real loss. Blends the
  // dollar rate with the per-application rate so a book can't look healthy on one alone.
  const cbTrueRate = chargebacks.total_advances
    ? Math.abs((chargebacks.true_chargebacks || {}).amount || 0) / chargebacks.total_advances : 0;
  const cbCountRate = (chargebacks.true_count_rate != null) ? chargebacks.true_count_rate / 100 : null;
  // Weight the dollar rate (actual financial exposure) more than the application count rate:
  // a book can have many tiny lapsed apps without much money at risk, so the count rate alone
  // shouldn't tank the score. Dollar 65% / count 35%.
  const cbBlendedRate = (cbCountRate != null) ? (cbTrueRate * 0.65 + cbCountRate * 0.35) : cbTrueRate;
  // Scores are gradients, not cliffs. Curves are calibrated against real agent books so a solid
  // book lands in the B range and an excellent one reaches A — they reward good practice rather
  // than demanding perfection. The data penalty is proportional to how many statements you have.
  const dataPenalty = Math.min(100, (attention / Math.max(records.length, 1)) * 150);
  const persistAdjPct = (retention.totals.persistency != null) ? Math.round(retention.totals.persistency * 100) : null;
  const comps = [
    { key: 'persistency', label: 'Persistency', weight: 0.30,
      score: persistForScore == null ? null : clampS((persistForScore - 0.30) / 0.55 * 100),
      benchmark: 'Full marks from 85%. How your clients compare with the country is on Retention.',
      detail: persistForScore == null ? 'Not enough policy history yet.' : (forecast.persistency.m13 != null ? `${Math.round(persistForScore * 100)}% of policies lasted 13 months` : `${Math.round(persistForScore * 100)}% of policies are still paying`)
        + ((persistAdjPct != null && forecast.persistency.m13 != null) ? `; across the whole book ${persistAdjPct}% still pay, a client who only got a new policy number counted as kept.` : '.') + ' The biggest driver of book value.' },
    { key: 'chargebacks', label: 'Chargeback control', weight: 0.20,
      score: clampS((0.20 - cbBlendedRate) / 0.17 * 100),
      benchmark: 'Full marks at 3% or less, none from 20%.',
      detail: `Carriers took back ${round2(cbTrueRate * 100)}% of your up-front pay` + (cbCountRate != null ? `, on ${round2(cbCountRate * 100)}% of your applications` : '') + '. Policies rewritten for the same client and fees aren’t counted.' },
    { key: 'residual', label: 'Residual stability', weight: 0.15,
      score: clampS(residualShareNow / 0.45 * 100),
      benchmark: 'Full marks from 45%. A book that grows fast runs lower, and that’s fine.',
      detail: `${Math.round(residualShareNow * 100)}% of your earnings are recurring residual — income that pays without new writing. (A fast-growing book leans toward new business, which is healthy too.)` },
    { key: 'diversification', label: 'Carrier diversification', weight: 0.15,
      score: totRes > 0 ? clampS((0.75 - topShare) / 0.5 * 100) : null,
      benchmark: 'Full marks at 25% or less, none from 75%.',
      detail: totRes > 0 ? `Your top carrier${topCarrier ? ` (${topCarrier})` : ''} is ${Math.round(topShare * 100)}% of residual. Spreading it lowers risk and lifts the sale multiple.` : 'Not enough residual yet to assess.' },
    { key: 'growth', label: 'Growth', weight: 0.10,
      score: yoy == null ? null : clampS((yoy + 0.25) / 0.5 * 100),
      benchmark: 'Full marks from 25% growth, half of them for a year like the last.',
      detail: yoy == null ? 'Need a prior year to measure growth.' : `Net income is ${yoy >= 0 ? 'up' : 'down'} ${Math.round(Math.abs(yoy) * 100)}% year over year.` },
    { key: 'data', label: 'Data completeness', weight: 0.10,
      score: clampS(100 - dataPenalty),
      benchmark: 'Clear the Review page to reach 100%.',
      detail: attention === 0 ? 'Every statement parsed cleanly, no gaps.' : `${attention} item${attention === 1 ? '' : 's'} on the Review page out of ${records.length} statements — clearing them sharpens every number.` },
  ];
  // Under three months (or five statements) every policy is new: nobody can have left yet, and a grade would flatter.
  if (early) comps.forEach(c => { c.score = null; });
  const scored = comps.filter(c => c.score != null);
  const totalW = scored.reduce((s, c) => s + c.weight, 0) || 1;
  const score = scored.length ? Math.round(scored.reduce((s, c) => s + c.score * c.weight, 0) / totalW) : null;
  const grade = score == null ? null : score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : 'F';
  comps.forEach(c => { c.status = c.score == null ? 'na' : c.score >= 75 ? 'good' : c.score >= 50 ? 'ok' : 'weak'; });
  const lever = scored.filter(c => c.score < 75).sort((a, b) => (a.score * a.weight) - (b.score * b.weight))[0] || null;
  const health = { score, grade, components: comps, concentration: { top_carrier: topCarrier, top_share: round2(topShare) },
    top_lever: lever ? lever.key : null };

  // Book maturity: how much history this account actually has, so the UI can adapt rather than
  // show a two-month-old agent a $0 "book value" or an overconfident projection. Span is in
  // inclusive calendar months between the first and last statement; tiers:
  //   new        — < 3 months of history OR < 5 statements (residual/retention not yet meaningful)
  //   building   — in between (show most things, hedge the year-dependent ones)
  //   established— >= 12 months AND >= 10 statements (full narrative)
  const { first: _matFirst, last: _matLast, months: _matMonths } = historyOf(records);
  const _matN = records.length;
  const maturity = {
    statements: _matN, months_span: _matMonths, first_date: _matFirst, last_date: _matLast,
    tier: (_matMonths >= 12 && _matN >= 10) ? 'established' : early ? 'new' : 'building',
  };
  const ownRecs = ownStatements(records).map(r => (r.lists && !r.sheet ? { ...r, items: r.items.filter(it => !it.src) } : r));
  // A follow-up on a policy Carrier Check also flags says so (fucheck.js): the residual may be the carrier's late
  // payment, not the client leaving.
  linkCarrierCheck(followups.items, carrierCheck);
  // Carrier disputes (disputes.js): what you've raised with a carrier, watched on the later statements; the log is
  // saved in the profile. Carrier Check rows on a policy with an open dispute say so.
  const disputes = buildDisputes(records, latestDate, { state: (config.profile || {}).disputes, today: config.today, pols, check: carrierCheck });
  linkDisputes(carrierCheck, disputes);
  const summary = {
    generated: new Date().toISOString().slice(0, 19),
    all_years: allYears,
    maturity,
    holders_available: holdersAvailable,
    holder_view: holderView,
    chargebacks, book_split: bookSplit, review, forecast, health, rewrites,
    carrier_check: carrierCheck,
    disputes,
    // Chargeback watch (cbwatch.js): advances still inside the chargeback window, and the policies showing trouble
    cbwatch,
    // Pay calendar (paycal.js): when each carrier pays residual, what's in this month, what's still to come, what's late
    paycal: buildPayCalendar(ownRecs, ownRecs.reduce((a, r) => (r.date > a ? r.date : a), '0000-00-00'), { statements: _gapDates, missing: activeGaps.flatMap(g => g.expected || []),
      next: next12 && { ym: next12.months[0].ym, carriers: next12.carriers },
      ended: offLine, starting: waiting.filter(w => w.pay > 0).flatMap(w => w.who.map(p => ({ carrier: p.carrier, from: p.residualFrom, amount: w.pay }))) }),
    // Plan changes (switches.js): a client's move to a new policy, and what it did to your pay
    switches,
    // Pay rates (rates.js): each carrier's schedule learned from the statements, changes, payments under it
    rates: buildRates(records, latestDate, { family: productFamily,
      skip: new Set(carrierCheck.carriers.flatMap(c => c.items.map(i => i.policy))) }),
    // AEP / OEP season planner (seasons.js); targets are saved in the profile
    seasons: buildSeasons(pols, records, latestDate, { january: plan.fall_now < 0.5, targets: (config.profile || {}).season_targets }),
    // Referrals & households (referrals.js); who referred whom and the households are saved marks
    referrals: buildReferrals(everybody, latestDate, { state: (config.profile || {}).referrals, today: config.today }),
    carriers_unknown: unknownCarriers, carrier_map: carrierMap,
    retention, products, value, clients, followups, audit, convention, placed,
    statement_count: records.length,
    years, series,
    residual_by_carrier: residualByCarrier,
    new_by_carrier: newByCarrier,
    carrier_series: carrierSeries,
    policies, monthly,
    changes: buildMonthChanges(records, { parts, ended: offLine }),
    ledger: buildMonthLedger(records, pendingRecs),
    tax_years: buildTaxYears(records),
    cumulative_by_year: cumulativeByYear,
    runrate,
    reclass,
    bonuses,
    trips,
    downline,
    projections, plan,
    insights,
    // current_year: the newest year with statements. now_year: the year it is today, which has none in its first days.
    // years: the ones to choose from: those, this year, and next year from November, to set its goal before it starts.
    goals: {
      config: (config.goals && typeof config.goals === 'object') ? config.goals : {},
      current_year: allYears[allYears.length - 1] || new Date().getFullYear(),
      now_year: nowYear,
      years: pickYears(nowISO.slice(5, 7) >= '11' ? [nowYear, nowYear + 1] : [nowYear]),
    },
    expenses: {
      config: (config.expenses && typeof config.expenses === 'object') ? config.expenses : {},
      current_year: allYears[allYears.length - 1] || new Date().getFullYear(),
      years: pickYears([nowYear]),
    },
    tax: { config: (config.profile && config.profile.tax) || {} },
    // The Getting started checklist's saved state (hidden, skipped steps); the page works out the steps.
    onboarding: onboardingState((config.profile || {}).onboarding),
    pending: {
      count: pendingRecs.length,
      latest_date: latestPending ? latestPending.date : null,
      latest_total: latestPending ? latestPending.pending_total : 0,
    },
  };
  // Carrier scorecard (scorecard.js): each carrier marked on whether clients stay, advances are kept, it pays right,
  // on time, and answers disputes, from what the pages above worked out.
  summary.scorecard = buildScorecard(pols, latestDate, { check: carrierCheck, paycal: summary.paycal, cbwatch: summary.cbwatch, disputes, earlier: earlierPaid });
  // Ready to sell (ready.js): the plan year's AHIP and carrier certifications (the carriers from the book's Medicare
  // Advantage and Part D), state licenses and E&O, from the list the agent keeps.
  summary.ready = buildReady((config.profile || {}).ready, pols, { today: config.today, monthly: value.monthly_residual, annual: annualResidual });
  // Turning 65 (t65.js): the people about to come onto Medicare the agent keeps, each one's enrollment windows and
  // where they are now, linked to the client they came through.
  summary.t65 = buildT65((config.profile || {}).t65, everybody, { today: config.today });
  summary.reviews = reviews;
  // Prospects (prospects.js, the same file as HiStak's): the people who aren't clients yet, from the list the agent
  // keeps; a won prospect is matched to the client once their policy is on a statement. The next steps due (and a win
  // with no policy a month on) join the call list after the 90-day window and the review calls.
  summary.prospects = buildProspects((config.profile || {}).prospects, everybody, { today: config.today, asOf: latestDate, t65: summary.t65, appts: apptDays((config.profile || {}).todos, config.today),
    referred: ((config.profile || {}).referrals || {}).by, fu: (config.profile || {}).followups });
  if (summary.prospects.followups.length) {
    const cut = followups.items.findIndex(it => it.kind !== 'ma_window' && it.kind !== 'review');
    followups.items.splice(cut < 0 ? followups.items.length : cut, 0, ...summary.prospects.followups);
    followups.counts = countFollowups(followups.items, followups.today);
  }
  // Lapses (lapses.js, the same file as HiStak's): persistency by the month written, by carrier and by line; the policies
  // clients really left in the last year, with the likely reason and what it cost; the agent's save log. A save call due
  // joins the call list after the review and prospect calls, and a lapse the agent has logged leaves Follow-ups' own
  // "Residual stopped" / "Chargeback" call, so it isn't there twice.
  const paid = readSamples(records, latestDate, productFamily);   // every payment, once for lapses, contracts and premiums
  summary.lapses = buildLapses((config.profile || {}).lapses, everybody, { today: config.today, asOf: latestDate, fu: (config.profile || {}).followups, risen: premiums.before(paid.samples, new Set(everybody.filter(p => p.loss_type).map(p => p.policy)), paid.cadOf) });
  {
    const logged = new Set(summary.lapses.logged), listed = new Set(summary.lapses.lapses.map(x => x.id));
    followups.items = followups.items.filter(it => !((it.kind === 'lapse' || it.kind === 'chargeback') && logged.has(lapseId(it.client, it.policy))));
    // the rest link to the lapse on Retention, to book a save call
    for (const it of followups.items) if ((it.kind === 'lapse' || it.kind === 'chargeback') && listed.has(lapseId(it.client, it.policy))) it.lid = lapseId(it.client, it.policy);
    // somebody who left a Medicare plan may not be called about it: written to, or left alone until April 1 (then they are
    // not on the list at all). A residual the carrier may only be late with is no sign that anyone left.
    for (const it of followups.items) if ((it.kind === 'lapse' || it.kind === 'chargeback') && !(it.check && it.check.ask === 'carrier')) { const rule = leftRule(it.family, it.date, followups.today); if (rule) it.rule = rule; }
    followups.items = followups.items.filter(it => it.rule !== 'wait');
    const cut = followups.items.findIndex(it => it.kind !== 'ma_window' && it.kind !== 'review' && it.kind !== 'prospect');
    followups.items.splice(cut < 0 ? followups.items.length : cut, 0, ...summary.lapses.followups);
    followups.counts = countFollowups(followups.items, followups.today);
  }
  // Keep in touch (touch.js, the same file as HiStak's): the birthdays the agent keeps, each client's years with you from
  // the statements, and the clients not in touch for a year (an annual review that reached them counts as a touch).
  summary.touch = buildTouch((config.profile || {}).touch, everybody, { today: config.today, asOf: latestDate, reviews: (config.profile || {}).reviews, checkins: (config.profile || {}).newclients, lists: (config.profile || {}).lists });
  // Lines a carrier stopped paying on: what the agent said, and what the statements look like (nopay.js)
  summary.no_pay = nopay.build(everybody, config, latestDate);
  // The rates of the agent's own contracts, and every payment against them (contract.js). A policy shared with another agent, or
  // written by one below, is paid at another rate than the contract's: left out.
  { const on = contract.list(config).length, S = paid, below = new Set(((downline && downline.agents) || []).map(a => normName(a.name))), skip = new Set();
    if (on) for (const r of records) for (const it of (r.items || [])) if (it.policy && it.agents && (it.agents.length > 1 || it.agents.some(a => below.has(normName(a.name))))) skip.add(it.policy);
    summary.contract = contract.build(on ? S.samples : [], config, { asOf: latestDate, skip, region: summary.rates.cms.region, cad: on ? S.cadOf : {}, sold: on ? Object.fromEntries(Object.values(S.first).map(s => [s.policy, s.date])) : {} });
    summary.premiums = premiums.build(S.samples, { asOf: latestDate, active: new Set(everybody.filter(p => p.status === 'Yes' && !p.passed).map(p => p.policy)), cad: S.cadOf }); priceNotes(summary.scorecard, summary.premiums, summary.lapses); }
  summary.mednum = mednum.numbers(+(config.today || localToday()).slice(0, 4));   // what clients ask: the deductibles and limits of the year
  // Who to call first so they stay (keep.js): learned from how long this book's own policies lasted.
  summary.keep = whoLeaves.build(everybody.filter(p => !p.zero).map(p => { const held = p.status !== 'No' && !p.moved && !p.loss_type, gone = lapseDays.isLoss(p); return { client: p.client, policy: p.policy, carrier: p.carrier, family: p.family, product: p.product, on: lapseDays.writtenOn(p), ...(held ? {} : { off: (gone ? lapseDays.lostOn(p) : lapseDays.paidUntil(p)) || p.lastDate, left: gone }), ...(p.before ? { before: true } : {}), ...(p.passed ? { passed: true } : {}), year: held ? lapseDays.annualResidual(p) : 0 }; }), { asOf: latestDate, rises: premiums.rises(paid.samples, paid.cadOf) });
  { const into = new Map(everybody.map(p => [p.policy, p.carrier])), all = everybody.filter(p => !p.zero).map(p => ({ client: p.client, carrier: p.carrier, family: p.family, status: p.status, unpaid: p.unpaid, first_written: p.firstAdvance, last_residual: p.lastResidual, gone: p.status === 'No' ? p.lastChargeback : null, moved: p.loss_type === 'rewrite', into: p.rewritten_into ? into.get(p.rewritten_into) : undefined, passed: p.passed, from: p.firstResidual, year: lapseDays.annualResidual(p) })),
      o = { pays: d => (d >= latestDate ? summary.value.residual_annual : rateAt(d).annual), first: records.map(r => r.date).sort()[0], last: latestDate, lag: Object.fromEntries((plan.fams || []).map(x => [x.family, Math.round((x.lag || 0) * 30.44)])) };
    summary.growth = growth.build(all, o); summary.usual = growth.usual(all, o); }   // month by month, and next to the country
  summary.paidtwice = paidtwice.build(records, { asOf: latestDate, family: productFamily });
  // When each annuity's withdrawal charges end (annuity.js), with what the client paid in where a statement says it.
  { const sole = it => num(it.premium); summary.annuities = annuity.build(everybody, config, { today: config.today || localToday(), paid: Object.fromEntries(Object.entries(convFirst).map(([k, d]) => [k, sole(d)])) }); }
  // Two spellings that may be one person, to ask about on Clients (sameperson.js)
  summary.same = { ask: sameperson.suggest(everybody, config, (config.profile || {}).touch, records), joined: joinedNames };
  // Applications (apps.js, the same file as HiStak's): the applications the agent logs, each matched to its first
  // commission on the statements (by the client's coded id, or a new client's name), what's waiting, what wasn't paid
  // when due or was paid short, and expected against paid by month and carrier.
  summary.apps = buildApps((config.profile || {}).apps, pols, { today: config.today, asOf: latestDate, ended });
  // True-ups (trueups.js, the same file as HiStak's): new Medicare Advantage plans paid at half the first-year amount, whose
  // first plan it was (the agent's answer), and whether the other half came.
  const begun = {}; for (const i of summary.apps.items) if (i.policy && i.effective_typed) begun[i.policy] = i.effective;
  summary.trueups = buildTrueups((config.profile || {}).trueups, records, pols, { asOf: latestDate, cms: summary.rates.cms, starts: begun });
  summary.rates = withoutHalves(summary.rates, summary.trueups);
  // To-dos (todos.js, the same file as HiStak's): the agent's own list, each for a client by a coded id or for no one, and
  // the note to know before calling a client.
  const today = config.today || localToday();
  // An appointment can be with a prospect or someone turning 65 too: their names and numbers, by their own ids.
  const people = {}; for (const p of [...summary.prospects.people, ...summary.t65.people]) people[p.id] = { name: p.name, phone: p.phone || '' };
  summary.todos = buildTodos((config.profile || {}).todos, new Set(everybody.map(p => p.client)), { today, people, goes: summary.touch.goes, es: summary.touch.es });
  // Drives and costs (costs.js, the same file as HiStak's): the log of what the work costs, with each year's miles, their
  // worth at the IRS rate of their day, and what of it is deductible. A year with a log can be picked on Expenses.
  summary.costs = buildCosts((config.profile || {}).costs, new Set(everybody.map(p => p.client)), { today });
  summary.expenses.years = pickYears([nowYear, ...Object.keys(summary.costs.years).map(Number)]);
  // Scope of Appointment (soa.js, the same file as HiStak's): the scopes clients and prospects signed, until when each is
  // good, and the reviews, prospects and Turning 65 appointments coming up without one.
  summary.soa = buildSoa((config.profile || {}).soa, new Set(everybody.map(p => p.client)), { today, reviews: summary.reviews, prospects: summary.prospects, t65: summary.t65 });
  // New clients (newclients.js, the same file as HiStak's): everyone in the first three months of a plan or about to start
  // one (the applications logged, and new policies on the statements), the check-in calls due and how each one went.
  summary.newclients = buildNewClients((config.profile || {}).newclients, everybody, { today, asOf: latestDate, apps: summary.apps, cbwatch: summary.cbwatch,
    touch: summary.touch, touchState: (config.profile || {}).touch });
  // Call lists (lists.js, the same file as HiStak's): every client with what a rule can ask about, the agent's own lists and
  // labels, and the call backs they've promised.
  summary.lists = buildLists((config.profile || {}).lists, everybody, { today, risen: summary.premiums.by, leave: summary.keep.by, charges: summary.annuities.by, touch: summary.touch, touchState: (config.profile || {}).touch, clientId: touchId, plainName, firstName });
  // Agenda (agenda.js, the same file as HiStak's): every dated thing the pages above know (reviews, new clients, call lists, prospects, birthdays,
  // windows, commissions due, disputes, carrier pay, estimated tax, licenses, advances turning safe, the Medicare
  // calendar) on one list by day, the late ones first. Built last: it reads the sections above.
  const estPaid = (((config.profile || {}).tax || {}).est_paid) || {};
  const isPaid = (y, q) => { const v = (estPaid[y] || {})[q]; return v != null && v !== '' && isFinite(Number(v)); };   // a payment typed in, $0 too (nothing owed), as Taxes reads it
  const lastYear = Number(today.slice(0, 4)) - 1, helpers = (together((summary.expenses.config || {})[lastYear] || {}, summary.costs.years[lastYear]).rows.find(x => x.k === 'staff') || {}).amount;
  summary.agenda = buildAgenda(summary, { today, tax: estTaxRows(today, isPaid, irsDueDate), forms: taxForms(today, summary.tax_years, (((config.profile || {}).tax || {}).form1099), helpers, irsDueDate) });
  return summary;
}
// profile.onboarding, tidied: { hidden, skipped: [the optional steps skipped] }. What /api/profile saves too.
const ONB_SKIPPABLE = ['history', 'prefs', 'goal'];
function onboardingState(s) {
  s = (s && typeof s === 'object' && !Array.isArray(s)) ? s : {};
  const skipped = Array.isArray(s.skipped) ? [...new Set(s.skipped.map(String).filter(id => ONB_SKIPPABLE.includes(id)))] : [];
  return { hidden: s.hidden === true, skipped };
}
// Clone + reclassify records the same way buildSummary does (MA initials -> new
// business, bonuses -> their own bucket), for consumers like the client-folder export
// that need "new business" to include Medicare Advantage initials.
function prepareRecords(allRecords, config) {
  config = config || {};
  const cloned = sameperson.apply(aside.split(allRecords, config).kept, config).records.map(r => ({ ...r, items: (r.items || []).map(it => ({ ...it })) }));
  const records = mergeByPeriod(cloned.filter(r => !r.pending));
  reclassifyMA(records, config.ma_reclass);
  classifyBonuses(records);
  return records;
}

module.exports = { buildSummary, prepareRecords, onboardingState, buildMonthChanges, buildAnniversaries, buildMonthLedger, buildTaxYears, buildCarrierCheck, buildClientHistory, irsDueDate, productFamily };
