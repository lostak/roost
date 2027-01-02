'use strict';
// ---- Pay calendar ------------------------------------------------------------------------------
// When each carrier pays your residual, learned from your statements, and what's still to come this month.
// The same file in Roost and HiStak.
//
// Carriers pay residual on their own rhythm: some show up on every weekly statement, some once a month (often
// on the same statement of the month), a few every quarter or once a year. From each carrier's residual lines
// this works out its rhythm, when in the month it usually lands and what a month of it usually comes to, then
// lays the last twelve months, this month and next month out as a calendar:
//   paid      residual came in that month
//   low       a finished month that paid well under the carrier's usual month (under 60%)
//   missed    a finished month the carrier usually pays in, with nothing from it
//   moved     the same, but the next month paid twice: the payment slipped into it
//   due       this month: not in yet, and not late (its usual days haven't gone by)
//   late      this month: its usual days (plus a statement's grace) went by with nothing
//   expected  next month, or this month for a carrier that pays every quarter or year and is due
//   off       after a carrier stopped paying altogether (every policy with it lapsed or moved)
// and, for the month in progress: what's in, what's still to come (about how much and by when), and which
// carriers are late, so you can ask the carrier (or your FMO) before you worry about clients. It also lays out
// the statements themselves: the ones on file each month, the ones the cadence says are missing (the same gaps
// the Review page lists, passed in as opts.missing) and the ones still to come this month.
// Everything is as of the newest statement (asOf); a payment that came in after it can't be known.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const PAST_MONTHS = 12;      // finished months shown before this one
const LOW_SHARE = 0.6;       // a finished month under this share of the usual month is "low"
const RECENT = 6;            // the usual month and the usual days come from the last six months it paid
const KINDS = ['every', 'twice', 'monthly', 'quarterly', 'yearly', 'new'];
const STATUS = ['late', 'low', 'due', 'paid', 'quiet', 'new', 'stopped'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const ms = d => Date.parse(d + 'T00:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const mkey = d => d.slice(0, 7);
const pad = n => String(n).padStart(2, '0');
function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number), t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad(t % 12 + 1)}`;
}
const daysIn = key => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).getUTCDate();
const monthLabel = key => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
const dayOf = d => Number(d.slice(8, 10));
function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const span = (a, b) => (a === b ? `the ${ord(a)}` : `the ${ord(a)}–${ord(b)}`);
const short = (d, asOf) => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}${String(y) === String(asOf).slice(0, 4) ? '' : ', ' + y}`; };

/**
 * The next `count` statement dates after the last of `dates` (sorted ISO dates), `cadence` days apart: statements
 * every week or two come a fixed number of days apart. Statements on fixed days of the month (twice a month on the
 * 1st and 15th, once a month on the 1st or on the last day) stay on those days however long the month is: a fixed
 * step of 15 or 31 days would drift off them (Sep 15 + 15 is Sep 30, not Oct 1). Aggregate's month summary and
 * Year-End use the first of these to tell whether the newest month (or year) is still filling in.
 */
function nextStatementDates(dates, cadence, count) {
  const last = dates[dates.length - 1], out = [];
  if (!last) return out;
  const lastDom = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m: 1-12
  // the recent statements' days of the month ('L' for a month's last day, so Jan 31, Feb 28 and Apr 30 agree)
  const tok = d => { const [y, m, dd] = d.split('-').map(Number); return dd === lastDom(y, m) ? 'L' : dd; };
  const recent = dates.slice(-6), doms = [...new Set(recent.map(tok))];
  const perMonth = cadence >= 13 && cadence <= 17 ? 2 : cadence >= 27 && cadence <= 32 ? 1 : 0;
  if (perMonth && recent.length >= 3 && doms.length === perMonth) {
    let [y, m] = last.split('-').map(Number);
    while (out.length < count) {
      const inMonth = doms.map(t => `${y}-${pad(m)}-${pad(t === 'L' ? lastDom(y, m) : Math.min(t, lastDom(y, m)))}`).sort();
      for (const d of inMonth) if (d > (out.length ? out[out.length - 1] : last) && out.length < count) out.push(d);
      if (++m > 12) { m = 1; y++; }
    }
    return out;
  }
  for (let t = ms(last) + cadence * DAY; out.length < count; t += cadence * DAY) out.push(iso(t));
  return out;
}

/** A carrier's rhythm from the dates its residual came in (sorted ISO dates) and the statements per month. */
function rhythmOf(dates, perMonth, asOf) {
  if (dates.length < 3) return { kind: 'new' };
  const recent = dates.slice(-13), gaps = [];
  for (let i = 1; i < recent.length; i++) gaps.push((ms(recent[i]) - ms(recent[i - 1])) / DAY);
  const gap = median(gaps);
  // payments per month, over the recent finished months it paid in
  const cur = mkey(asOf), byMonth = {};
  for (const d of dates) if (mkey(d) < cur) byMonth[mkey(d)] = (byMonth[mkey(d)] || 0) + 1;
  const paidMonths = Object.keys(byMonth).sort().slice(-RECENT);
  const k = paidMonths.length ? Math.round(median(paidMonths.map(m => byMonth[m]))) : 0;
  if (gap <= 45 && (k >= 3 || (perMonth && k >= Math.max(2, perMonth * 0.7)))) return { kind: 'every', gap };
  if (gap <= 45 && k === 2) return { kind: 'twice', gap };
  if (gap <= 45) return { kind: 'monthly', gap };
  if (gap <= 120) return { kind: 'quarterly', gap };
  return { kind: 'yearly', gap };
}

/** The days of the month a monthly (or twice-monthly) carrier usually pays on: one window per payment. */
function windowsOf(dates, kind, asOf) {
  const cur = mkey(asOf), by = {};
  for (const d of dates) if (mkey(d) < cur) (by[mkey(d)] ||= []).push(dayOf(d));
  const months = Object.keys(by).sort().slice(-RECENT), n = kind === 'twice' ? 2 : 1, out = [];
  for (let j = 0; j < n; j++) {
    const days = months.map(m => by[m].sort((a, b) => a - b)).filter(ds => ds.length === n || (n === 1 && ds.length)).map(ds => ds[j]);
    if (!days.length) continue;
    out.push({ from: Math.min(...days), to: Math.max(...days) });
  }
  return out;
}

function whenText(kind, wins, cadence) {
  if (kind === 'every') return cadence && cadence > 10 ? 'Every statement' : 'Every week';
  if (kind === 'twice') return wins.length === 2 ? `Twice a month, around ${span(wins[0].from, wins[0].to)} and ${span(wins[1].from, wins[1].to)}` : 'Twice a month';
  if (kind === 'monthly') return wins.length && wins[0].to - wins[0].from <= 20 ? `Once a month, usually ${span(wins[0].from, wins[0].to)}` : 'Once a month, any time in the month';
  if (kind === 'quarterly') return 'Every three months or so';
  if (kind === 'yearly') return 'About once a year';
  return 'Not enough history yet';
}

/**
 * records: parsed statements (dated, non-pending ones are used; MA initials already moved to new business).
 * asOf: the newest statement's date. opts.statements: every statement date on file (including no-pay ones);
 * opts.missing: dates the statement cadence says are missing (the Review page's gaps, minus dismissed ones);
 * opts.ended: policy numbers whose carrier ended commissions on the line (nopay.js): no longer in what is usual.
 * opts.starting: plans that haven't renewed yet, [{ carrier, from: the January theirs begins, amount: a month's usual pay }].
 */
function buildPayCalendar(records, asOf, opts) {
  opts = opts || {};
  const empty = { as_of: asOf && DATE_RE.test(asOf) ? asOf : null, current: null, cadence: null, weekday: null, months: [],
    next_statements: [], carriers: [], totals: { paid: 0, expected: 0, to_come: 0, late: { count: 0, usual: 0 },
      due: { count: 0, usual: 0 }, stopped: 0, next_month: { key: null, expected: 0, count: 0, starting: { n: 0, amount: 0 } } } };
  if (!empty.as_of) return empty;
  const T = ms(asOf), cur = mkey(asOf), recs = (records || []).filter(r => r && r.date && DATE_RE.test(r.date) && !r.pending && r.date <= asOf);
  if (!recs.length) return empty;

  // ---- statements: cadence, the usual weekday, what's on file / missing / still to come each month
  const sd = [...new Set([...(opts.statements || []).filter(d => DATE_RE.test(d) && d <= asOf), ...recs.map(r => r.date)])].sort();
  const tail = sd.slice(-9), sgaps = [];
  for (let i = 1; i < tail.length; i++) sgaps.push((ms(tail[i]) - ms(tail[i - 1])) / DAY);
  const cadence = sgaps.length ? Math.max(1, Math.round(median(sgaps))) : 7;
  const wd = {}; for (const d of sd.slice(-8)) { const w = new Date(ms(d)).getUTCDay(); wd[w] = (wd[w] || 0) + 1; }
  const weekday = cadence % 7 === 0 && sd.length >= 3 ? WEEKDAYS[Object.keys(wd).sort((a, b) => wd[b] - wd[a])[0]] : null;
  const nextStatements = nextStatementDates(sd, cadence, 8);
  const perMonth = 30.44 / cadence;
  const missing = (opts.missing || []).filter(d => DATE_RE.test(d) && d <= asOf);
  const keys = []; for (let i = -PAST_MONTHS; i <= 1; i++) keys.push(addMonths(cur, i));
  const first = mkey(sd[0]);
  // this month is finished once the next statement falls in the next month
  const curDone = mkey(nextStatements[0]) !== cur;
  const months = keys.map(key => ({ key, label: monthLabel(key), complete: key < cur || (key === cur && curDone), future: key > cur,
    statements: sd.filter(d => mkey(d) === key), missing: missing.filter(d => mkey(d) === key),
    to_come: nextStatements.filter(d => mkey(d) === key), before: key < first }));

  // ---- residual by carrier: per statement date, the dates it paid on, the policies
  const byC = {}, off = new Set(opts.ended || []);
  for (const r of recs) for (const it of (r.items || [])) {
    if (it.section !== 'commission' || it.product === 'MISC') continue;
    const amt = Number(it.payable) || 0; if (!amt) continue;
    const name = String(it.carrier || '').trim() || 'Unrecognized carrier';
    const c = (byC[name] ||= { byDate: {}, pols: {}, off: {} });
    c.byDate[r.date] = (c.byDate[r.date] || 0) + amt;
    if (off.has(it.policy)) c.off[mkey(r.date)] = (c.off[mkey(r.date)] || 0) + amt;
    if (it.policy && amt > 0 && !(c.pols[it.policy] > r.date)) c.pols[it.policy] = r.date;
  }
  // Plans whose first year is over pay from January on: what a carrier usually pays says nothing of them yet. The ones that
  // begin with the month asked about, or the month before it and still not in.
  const begin = (key, carrier) => { const l = (opts.starting || []).filter(x => x && x.amount > 0 && DATE_RE.test(x.from) && mkey(x.from) <= key && mkey(x.from) >= addMonths(key, -1) && (carrier == null || (String(x.carrier || '').trim() || 'Unrecognized carrier') === carrier));
    return { n: l.length, amount: round2(l.reduce((s, x) => s + x.amount, 0)) }; };
  const stmtAfter = d => sd.filter(x => x > d).length;
  const carriers = [];
  for (const [carrier, c] of Object.entries(byC)) {
    const dates = Object.keys(c.byDate).filter(d => c.byDate[d] > 0.005).sort();
    if (!dates.length) continue;
    const rh = rhythmOf(dates, perMonth, asOf), kind = rh.kind, wins = (kind === 'monthly' || kind === 'twice') ? windowsOf(dates, kind, asOf) : [];
    const monthAmt = {}, monthN = {};
    for (const d of dates) { const k = mkey(d); monthAmt[k] = (monthAmt[k] || 0) + c.byDate[d]; monthN[k] = (monthN[k] || 0) + 1; }
    // a month's negative adjustments still count against it
    for (const [d, a] of Object.entries(c.byDate)) if (a <= 0.005) { const k = mkey(d); monthAmt[k] = (monthAmt[k] || 0) + a; }
    const finished = Object.keys(monthN).filter(k => k < cur && k > mkey(dates[0])).sort().slice(-RECENT);
    const usual = round2(median((finished.length ? finished : Object.keys(monthN).filter(k => k < cur).slice(-RECENT)).map(k => monthAmt[k] - (c.off[k] || 0)).filter((v, i, l) => v > 0.005 || l.every(x => x <= 0.005))) || 0);
    const last = dates[dates.length - 1], firstKey = mkey(dates[0]);
    const sinceLast = (T - ms(last)) / DAY;
    const regular = kind === 'every' || kind === 'twice' || kind === 'monthly';
    // stopped: nothing for three of its usual cycles (at least 75 days), so every policy with it has ended or moved
    // it ended commissions on all it last paid you on: nothing is late, nothing more comes
    const lately = Object.keys(c.pols).filter(p => ms(last) - ms(c.pols[p]) <= 45 * DAY), ended = off.size > 0 && lately.length > 0 && lately.every(p => off.has(p));
    const stopped = ended || (kind !== 'new' && sinceLast > Math.max(75, (rh.gap || 30) * 3));
    let status = 'paid', dueBy = null, next = null, lateFor = null;
    const paidNow = round2(monthAmt[cur] || 0), nNow = monthN[cur] || 0;
    if (stopped) status = 'stopped';
    else if (kind === 'every') {
      const missedStmts = stmtAfter(last);
      status = missedStmts >= 2 ? 'late' : nNow ? 'paid' : 'due';
      if (status === 'late') lateFor = `nothing on the last ${missedStmts} statements`;
      next = { from: nextStatements[0], to: nextStatements[0] };
    } else if (kind === 'monthly' || kind === 'twice') {
      const need = Math.max(1, wins.length), grace = cadence;
      const byDay = w => Math.min(daysIn(cur), w.to + grace);
      const shouldHave = wins.filter(w => byDay(w) < dayOf(asOf)).length;
      const lastWin = wins[wins.length - 1] || { from: 1, to: daysIn(cur) - grace };
      if (nNow >= need) status = 'paid';
      else if (nNow < shouldHave) { status = 'late'; lateFor = `usually in by ${short(`${cur}-${pad(byDay(wins[nNow] || lastWin))}`, asOf)}`; }
      else status = 'due';
      dueBy = status === 'paid' ? null : `${cur}-${pad(byDay(wins[nNow] || lastWin))}`;
      const nk = status === 'paid' ? addMonths(cur, 1) : cur, w0 = status === 'paid' ? (wins[0] || lastWin) : (wins[nNow] || lastWin);
      next = { from: `${nk}-${pad(Math.min(daysIn(nk), w0.from))}`, to: `${nk}-${pad(Math.min(daysIn(nk), w0.to))}` };
      // the month's last statement is in without it: the next one is the soonest it can show up
      if (status === 'due' && curDone && nextStatements[0]) { dueBy = nextStatements[0]; next = { from: dueBy, to: dueBy }; }
    } else if (kind === 'quarterly' || kind === 'yearly') {
      const nt = ms(last) + rh.gap * DAY, by = nt + Math.max(21, rh.gap * 0.25) * DAY;
      next = { from: iso(nt - 10 * DAY), to: iso(nt + 10 * DAY) };
      status = T > by ? 'late' : mkey(iso(nt)) <= cur && !nNow ? 'due' : nNow ? 'paid' : 'quiet';
      if (status === 'late') lateFor = `usually by ${short(iso(by), asOf)}`;
      if (status === 'due' || status === 'late') dueBy = iso(by);
    } else status = nNow ? 'paid' : 'new';
    // low: this month is in but well under its usual (only once the month is finished, or a monthly carrier paid it all)
    if (status === 'paid' && regular && usual > 0 && (curDone || kind !== 'every') && paidNow < usual * LOW_SHARE) status = 'low';
    const perM = kind === 'twice' ? 2 : 1;
    // a finished month is judged against the months just before it (a growing book's early months aren't "low")
    const baseline = i => { const prev = months.slice(0, i).map(m => m.key).filter(k => k > firstKey && monthN[k]);
      const extra = Object.keys(monthN).filter(k => k > firstKey && k < months[0].key).sort();
      const L = extra.concat(prev).slice(-RECENT); return L.length >= 3 ? median(L.map(k => monthAmt[k])) : 0; };
    // next month policy by policy (plan.js bookAhead): a usual month lags behind a growing book, and a carrier that has only begun to pay has none
    const own = ((opts.next && opts.next.ym === addMonths(cur, 1) && opts.next.carriers) || {})[carrier], ahead = own && (regular || kind === 'new') ? round2(own.paying + own.starting) : 0;
    const cells = months.map((m, i) => {
      const amount = round2(monthAmt[m.key] || 0), n = monthN[m.key] || 0;
      let st;
      if (m.key < firstKey) st = 'none';
      else if (m.future) st = stopped ? 'off' : (regular || ahead > 0 || ((kind === 'quarterly' || kind === 'yearly') && next && (mkey(next.from) === m.key || mkey(next.to) === m.key))) ? 'expected' : 'none';
      else if (m.key === cur) st = n ? (status === 'low' ? 'low' : 'paid') : stopped ? 'off' : status === 'late' ? 'late' : status === 'due' ? 'due' : 'none';
      else if (n) { const b = baseline(i); st = regular && b > 0 && amount < b * LOW_SHARE ? 'low' : 'paid'; }
      else if (stopped && m.key > mkey(last)) st = 'off';
      else if (regular && m.key > firstKey) st = kind !== 'every' && (monthN[(months[i + 1] || {}).key] || 0) > perM ? 'moved' : 'missed';
      else st = 'none';
      return { key: m.key, amount, n, status: st };
    });
    const recentPols = Object.values(c.pols).filter(d => ms(d) >= T - 120 * DAY).length;
    // what's still to come this month: the rest of a usual month (a carrier on every statement keeps paying until the
    // month is over; a monthly one once its payment is in is done); a quarterly or yearly one that's due, all of it
    const startNow = nNow && kind !== 'every' ? { n: 0, amount: 0 } : begin(cur, carrier), startNext = begin(addMonths(cur, 1), carrier);
    const toCome = stopped || kind === 'new' ? 0
      : kind === 'every' ? (curDone ? 0 : round2(Math.max(0, usual + startNow.amount - paidNow)))
      : regular ? (status === 'due' || status === 'late' ? round2(Math.max(0, usual + startNow.amount - paidNow)) : 0)
      : (status === 'due' || status === 'late' ? usual : 0);
    carriers.push({ carrier, kind, when: whenText(kind, wins, cadence), windows: wins, usual, gap: rh.gap ? Math.round(rh.gap) : null,
      ...(ended ? { ended: true } : {}), policies: recentPols, first_paid: dates[0], last_paid: { date: last, amount: round2(c.byDate[last]) },
      status, due_by: dueBy, late_for: lateFor, next, this_month: { amount: paidNow, count: nNow }, to_come: toCome,
      starting: startNow.n && toCome > 0 ? { ...startNow, key: cur } : startNext.n ? { ...startNext, key: addMonths(cur, 1) } : null,
      next_month: stopped ? 0 : (cells[cells.length - 1].status === 'expected' ? ahead > 0 ? ahead : round2(usual + startNext.amount) : 0), cells });
  }
  const rank = s => STATUS.indexOf(s);
  carriers.sort((a, b) => rank(a.status) - rank(b.status) || b.usual - a.usual || a.carrier.localeCompare(b.carrier));

  const act = carriers.filter(c => c.status !== 'stopped');
  const sum = (L, f) => round2(L.reduce((s, c) => s + f(c), 0));
  const late = act.filter(c => c.status === 'late'), due = act.filter(c => c.status === 'due');
  const nextKey = addMonths(cur, 1), fresh = begin(nextKey), known = new Set(act.filter(c => c.next_month > 0).map(c => c.carrier));
  const fromNew = (opts.starting || []).filter(x => x && !known.has(String(x.carrier || '').trim())), alone = round2(fromNew.filter(x => x.amount > 0 && mkey(x.from) <= nextKey && mkey(x.from) >= cur).reduce((s, x) => s + x.amount, 0));   // a carrier that has paid no residual yet
  return {
    as_of: asOf, current: cur, current_label: monthLabel(cur), current_done: curDone, cadence, weekday,
    months, next_statements: nextStatements,
    carriers,
    totals: {
      paid: sum(carriers, c => Math.max(0, c.this_month.amount)),
      expected: round2(sum(carriers, c => Math.max(0, c.this_month.amount)) + sum(act, c => c.to_come)),
      to_come: sum(act, c => c.to_come),
      late: { count: late.length, usual: sum(late, c => c.usual) },
      due: { count: due.length, usual: sum(due, c => c.usual) },
      paid_count: act.filter(c => c.this_month.count > 0).length,
      stopped: carriers.length - act.length,
      next_month: { key: nextKey, label: monthLabel(nextKey), expected: round2(sum(act, c => c.next_month) + alone), count: act.filter(c => c.next_month > 0).length, starting: fresh },
    },
  };
}

module.exports = { buildPayCalendar, nextStatementDates, rhythmOf, windowsOf, addMonths, KINDS, STATUS };
