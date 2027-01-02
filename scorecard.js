'use strict';
// ---- Carrier scorecard -------------------------------------------------------------------------
// Which carriers are good to you, from your own statements. The same file in Roost and HiStak.
//
// An independent agent can place most clients with more than one carrier. Commission rates are close; what
// differs is what happens after the sale: do the clients stay, does the carrier claw advances back, does it pay
// what it should, on its usual days, and does it answer when you ask about pay that didn't come in. Each carrier
// gets a mark on five things, from what the other pages already worked out:
//   stay      Clients stay: of its policies that kept paying or ended, the share still paying residual. A client
//             who moved to a new plan (Plan changes, a rewrite or a re-enrollment) moved; they're not counted lost.
//   keep      Advances kept: the share of the advances paid at least 90 days ago (or charged back) that the
//             carrier left alone. A chargeback on a policy the client moved from isn't counted.
//   right     Pays right: Carrier Check's residual to chase on this carrier (missed, short, cut, not started),
//             against the policies paying it now.
//   time      Pays on time: the Pay calendar's months over the last year it missed, paid a month late or paid
//             well under its usual, and whether it's late now.
//   disputes  Answers disputes: of the disputes the carrier answered (two or more), the share it paid, and how
//             long it took.
// A carrier with at least three policies and two of the five marked gets a grade: the weighted mark (clients
// stay 30, advances kept 20, pays right 20, on time 15, disputes 15, over the ones it has) as A (85+), B (70+),
// C (55+) or D. Strong is an A, Fine a B, Watch a C or D or any mark under 50. Each carrier also shows what it
// pays you (its residual a year and share of yours, new business in the last twelve months against the twelve
// before, the average advance) and what could still come back (Chargeback watch). These are your statements' numbers, not a rating of the carrier; the page says so.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const MIN_POLICIES = 3;     // policies with a carrier before it gets a grade
const MIN_DECIDED = 4;      // policies still paying or ended before "clients stay" is marked
const MIN_MATURED = 3;      // advances past 90 days before "advances kept" is marked
const MIN_ANSWERED = 2;     // disputes the carrier answered before "answers disputes" is marked
const MATURE_DAYS = 90;
const WEIGHTS = { stay: 30, keep: 20, right: 20, time: 15, disputes: 15 };
const DIMS = [['stay', 'Clients stay', 'Stay'], ['keep', 'Advances kept', 'Advances'], ['right', 'Pays right', 'Pays right'], ['time', 'Pays on time', 'On time'], ['disputes', 'Answers disputes', 'Disputes']];
const GRADES = [[85, 'A'], [70, 'B'], [55, 'C'], [-1, 'D']];
const VERDICTS = { strong: 'Strong', fine: 'Fine', watch: 'Watch', new: 'Too little to grade' };

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const round1 = n => { const x = n * 10, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 10 + 0; };   // to a tenth: half rounds up (24.35 too, which a double can hold as 24.34999...), never -0
const num = v => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
const ms = d => Date.parse(String(d) + 'T00:00:00Z');
const clamp = n => Math.max(0, Math.min(100, Math.round(n)));
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const pct = (a, b) => (b ? Math.round(100 * a / b) : 0);
const usd = n => '$' + Math.round(num(n)).toLocaleString('en-US');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// A policy's residual a year: its average payment times how often it paid (12 a year with one payment).
function annualResidual(p) {
  const n = num(p.residualPayments);
  if (!(num(p.residual) > 0) || !n) return 0;
  const span = (p.firstResidual && p.lastResidual) ? (ms(p.lastResidual) - ms(p.firstResidual)) / DAY : 0;
  const perYear = (n > 1 && span > 0) ? Math.min(52, Math.max(1, 365 / (span / (n - 1)))) : 12;
  return round2(num(p.residual) / n * perYear);
}

function gradeOf(score) { for (const [min, g] of GRADES) if (score >= min) return g; return 'D'; }

// The marks, each { score (0-100, or null when there's too little to go on), value (short), text (a sentence) }.
function markStay(c) {
  const held = c.active + c.unpaid, decided = held + c.lost;
  const moved = c.moved ? ` ${plural(c.moved, 'client', 'clients')} moved to a new plan (not counted as lost).` : '';
  if (decided < MIN_DECIDED) return { score: null, value: '—', text: `Too few policies to tell yet (${decided} paying or ended).${moved}`.trim() };
  const p = held / decided;
  return { score: clamp((p - 0.5) / 0.4 * 100), value: pct(held, decided) + '%',
    text: c.unpaid ? `${held} of ${plural(decided, 'policy', 'policies')} stayed; ${c.lost} lost. ${c.unpaid === held ? 'They pay' : `${c.unpaid} of them ${c.unpaid === 1 ? 'pays' : 'pay'}`} you nothing any more: the carrier ended commissions.${moved}`
      : `${c.active} of ${plural(decided, 'policy', 'policies')} still paying residual; ${c.lost} lost.${moved}` };
}
function markKeep(c) {
  if (c.matured < MIN_MATURED) return { score: null, value: '—', text: `Too few advances past ${MATURE_DAYS} days to tell yet (${c.matured}).` };
  const r = c.advanced > 0 ? c.clawed / c.advanced : 0;
  const back = c.moved_back > 0 ? ` ${usd(c.moved_back)} ${c.clawed > 0 ? 'more ' : ''}came back when clients moved to a new plan (not counted).` : '';
  // The label says "kept", so the figure is what was kept: 0% there read as the worst mark beside a full bar.
  return { score: clamp(100 - r * 400), value: Math.max(0, round1(100 - round1(r * 100))) + '%',
    text: c.charged_back
      ? `${plural(c.charged_back, 'advance', 'advances')} charged back: ${usd(c.clawed)} of the ${usd(c.advanced)} advanced on ${plural(c.matured, 'policy', 'policies')}.${back}`
      : `None of the ${usd(c.advanced)} advanced on ${plural(c.matured, 'policy', 'policies')} was lost to a chargeback.${back}` };
}
function markRight(c, chk) {
  const paying = Math.max(c.active, num(chk && chk.paying));
  if (!paying) return { score: null, value: '—', text: 'No policies paying residual now.' };
  const n = num(chk && chk.count);
  if (!n) return { score: 100, value: 'All in', text: `Every residual due on ${plural(paying, 'policy', 'policies')} came in as usual.` };
  const kinds = (chk && chk.kinds) || {};
  const what = [['missed', 'missed'], ['short', 'short'], ['rate', 'rate cut'], ['not_started', 'not started']]
    .filter(([k]) => kinds[k]).map(([k, l]) => `${kinds[k]} ${l}`).join(', ');
  return { score: clamp(100 - (n / paying) * 250), value: plural(n, 'to chase', 'to chase'),
    text: `${plural(n, 'payment', 'payments')} to chase on Carrier Check (${what}), ${usd(chk.gap)} short${chk.batch ? ': most of its residual missed at once, more likely a late carrier payment' : ''}.` };
}
function markTime(pc) {
  if (!pc || pc.kind === 'new' || pc.status === 'stopped') return { score: null, value: '—', text: pc && pc.status === 'stopped' ? pc.ended ? 'Stopped paying residual: it ended commissions.' : 'Stopped paying residual: every policy with it ended or moved.' : 'Not enough residual history to learn its rhythm yet.' };
  const cells = Array.isArray(pc.cells) ? pc.cells : [];
  const count = s => cells.filter(x => x && x.status === s).length;
  const missed = count('missed'), moved = count('moved'), low = count('low'), late = pc.status === 'late';
  const months = cells.filter(x => x && ['paid', 'low', 'missed', 'moved', 'late', 'due'].includes(x.status)).length;
  const bad = [missed && `missed ${plural(missed, 'month', 'months')}`, moved && `paid ${plural(moved, 'month', 'months')} late`, low && `${low} well under its usual`].filter(Boolean);
  const score = clamp(100 - missed * 20 - moved * 8 - low * 8 - (late ? 25 : 0));
  const when = pc.when ? ` Pays ${pc.when.charAt(0).toLowerCase() + pc.when.slice(1)}.` : '';
  return { score, value: late ? 'Late now' : bad.length ? plural(missed + moved + low, 'slip', 'slips') : 'On time',
    text: (late ? `Late this month${pc.late_for ? ` (${pc.late_for})` : ''}. ` : '')
      + (bad.length ? `Over the last ${plural(months, 'month', 'months')}: ${bad.join(', ')}.` : `Paid on its usual days over the last ${plural(months, 'month', 'months')}.`) + when };
}
function markDisputes(dc) {
  const decided = num(dc && dc.won) + num(dc && dc.denied);
  const open = num(dc && dc.open);
  const openTxt = open ? ` ${plural(open, 'dispute', 'disputes')} open, ${usd(dc.open_amount)} asked.` : '';
  if (!decided) return { score: null, value: '—', text: (open ? `No answers yet.${openTxt}` : 'No disputes answered yet.').trim() };
  const win = dc.win_rate != null ? dc.win_rate : pct(num(dc.won), decided), days = dc.avg_days;
  return { score: decided < MIN_ANSWERED ? null : clamp(win - Math.max(0, num(days) - 30) * 0.5), value: decided < MIN_ANSWERED ? `${decided} answered` : win + '%',
    text: `Paid ${dc.won} of ${plural(decided, 'dispute', 'disputes')} it answered${days != null ? `, in about ${plural(days, 'day', 'days')}` : ''}${num(dc.recovered) ? `; ${usd(dc.recovered)} recovered` : ''}.${openTxt}` };
}

/**
 * pols: the book's policies (carrier, family, status, loss_type, moved / reenrolled, firstAdvance, advances,
 * chargebacks, hasChargeback, residual, residualPayments, firstResidual, lastResidual).
 * asOf: the newest statement's date.
 * opts: { check: Carrier Check, paycal: Pay calendar, cbwatch: Chargeback watch, disputes: Carrier disputes,
 *   earlier: policies paying residual that were sold before the first statement (carrier, residual, residualPayments,
 *   firstResidual, lastResidual): they count in what a carrier pays you, never in a mark (the ones that left can't be seen) }.
 */
function buildScorecard(pols, asOf, opts) {
  opts = opts || {};
  const out = { as_of: asOf && asOf !== '0000-00-00' ? asOf : null, dims: DIMS.map(([key, label, short]) => ({ key, label, short, weight: WEIGHTS[key] })),
    verdicts: VERDICTS, carriers: [], home: null,
    totals: { carriers: 0, graded: 0, strong: 0, fine: 0, watch: 0, new: 0, residual_year: 0, at_risk: 0, written_12: 0, best: null, top: null } };
  if (!out.as_of) return out;
  const T = ms(out.as_of);
  const index = (list, key) => { const m = new Map(); for (const x of (list || [])) if (x && x[key]) m.set(norm(x[key]), x); return m; };
  const chk = index(opts.check && opts.check.carriers, 'carrier');
  const pc = index(opts.paycal && opts.paycal.carriers, 'carrier');
  const cw = index(opts.cbwatch && opts.cbwatch.by_carrier, 'carrier');
  const dp = index(opts.disputes && opts.disputes.carriers, 'carrier');

  const C = new Map();
  for (const p of (pols || [])) {
    if (!p) continue;
    const name = String(p.carrier || '').trim() || 'Other', k = norm(name) || 'OTHER';
    const c = C.get(k) || { carrier: name, key: k, policies: 0, active: 0, unpaid: 0, lost: 0, moved: 0, fam: {}, residual_year: 0,
      matured: 0, advanced: 0, clawed: 0, charged_back: 0, moved_back: 0, written_12: 0, written_prev: 0, adv_12: 0 };
    C.set(k, c);
    c.policies++;
    const f = p.family || 'Other'; c.fam[f] = (c.fam[f] || 0) + 1;
    const moved = !!(p.moved || p.reenrolled || p.loss_type === 'rewrite');
    if (p.status === 'Yes') { c.active++; c.residual_year += annualResidual(p); }
    else if (p.unpaid) c.unpaid++;   // the carrier ended commissions on that line: the client stayed
    else if (moved) c.moved++;
    else if (p.loss_type === 'lapse' || p.loss_type === 'chargeback' || p.status === 'No') c.lost++;
    const adv = num(p.advances);
    if (adv > 0 && p.firstAdvance && ms(p.firstAdvance) <= T) {
      const age = (T - ms(p.firstAdvance)) / DAY;
      if (age <= 365) { c.written_12++; c.adv_12 += adv; } else if (age <= 730) c.written_prev++;
      if (age >= MATURE_DAYS || p.hasChargeback) {
        c.matured++; c.advanced += adv;
        if (p.hasChargeback && moved && num(p.chargebacks) < 0) c.moved_back += Math.min(adv, -num(p.chargebacks));   // said beside the mark, never counted in it
        if (p.hasChargeback && !moved && num(p.chargebacks) < 0) { c.charged_back++; c.clawed += Math.min(adv, -num(p.chargebacks)); }
      }
    }
  }

  let resElsewhere = 0;   // paid by a carrier with nothing sold on these statements: it has no card, but it's part of the whole
  for (const p of (opts.earlier || [])) { const c = C.get(norm(String(p.carrier || '').trim() || 'Other') || 'OTHER'), a = annualResidual(p); if (c) c.residual_year += a; else resElsewhere += a; }
  const resTotal = [...C.values()].reduce((s, c) => s + c.residual_year, resElsewhere);
  for (const c of C.values()) {
    const K = chk.get(c.key), P = pc.get(c.key), W = cw.get(c.key), D = dp.get(c.key);
    const marks = { stay: markStay(c), keep: markKeep(c), right: markRight(c, K), time: markTime(P), disputes: markDisputes(D) };
    const scored = DIMS.map(([k]) => k).filter(k => marks[k].score != null);
    const wsum = scored.reduce((s, k) => s + WEIGHTS[k], 0);
    const score = wsum ? Math.round(scored.reduce((s, k) => s + marks[k].score * WEIGHTS[k], 0) / wsum) : null;
    const none = c.unpaid > 0 && !c.active;   // it pays nothing on any policy any more: no grade for what it was
    const graded = !none && c.policies >= MIN_POLICIES && scored.length >= 2 && (marks.stay.score != null || marks.keep.score != null);
    const grade = graded ? gradeOf(score) : null;
    const low = scored.filter(k => marks[k].score < 50);
    const verdict = none ? 'watch' : !graded ? 'new' : (grade === 'C' || grade === 'D' || low.length) ? 'watch' : grade === 'A' ? 'strong' : 'fine';
    const share = resTotal > 0 ? c.residual_year / resTotal : 0;
    // The two best and two worst marks, in words; concentration and trouble on top.
    const notes = [];
    if (c.unpaid) notes.unshift({ tone: 'bad', text: `Ended commissions: ${plural(c.unpaid, 'policy pays', 'policies pay')} you nothing any more. The ${c.unpaid === 1 ? 'client' : 'clients'} stayed.` });
    if (share >= 0.5 && (C.size > 1 || resElsewhere > 0)) notes.push({ tone: 'warn', text: `${Math.round(share * 100)}% of your residual comes from ${c.carrier}: a rate cut or a bad year there moves your whole income.` });
    if (W && W.likely) notes.push({ tone: 'bad', text: `${plural(W.likely, 'advance', 'advances')} likely to be charged back (Chargeback watch).` });
    if (P && P.status === 'late') notes.push({ tone: 'bad', text: `Residual late this month${P.late_for ? `: ${P.late_for}` : ''}.` });
    const byScore = scored.slice().sort((a, b) => marks[b].score - marks[a].score);
    for (const k of byScore.slice(0, 2)) if (marks[k].score >= 80) notes.push({ tone: 'good', text: marks[k].text });
    for (const k of byScore.slice().reverse().slice(0, 2)) if (marks[k].score < 60 && !notes.some(n => n.text === marks[k].text)) notes.push({ tone: 'bad', text: marks[k].text });
    if (c.written_12 && c.written_prev && c.written_12 >= c.written_prev * 1.5) notes.push({ tone: 'info', text: `${c.written_12} new policies in the last 12 months, up from ${c.written_prev}.` });
    else if (c.written_prev >= 3 && c.written_12 <= c.written_prev * 0.5) notes.push({ tone: 'info', text: `${c.written_12} new ${c.written_12 === 1 ? 'policy' : 'policies'} in the last 12 months, down from ${c.written_prev}.` });
    // A carrier to watch: the main reason is its weakest mark (the one that put it on the list); on a tie, the one
    // that weighs more, then the first in the list.
    const weakest = scored.reduce((w, k) => (w == null || marks[k].score < marks[w].score || (marks[k].score === marks[w].score && WEIGHTS[k] > WEIGHTS[w]) ? k : w), null);
    const reason = none ? { key: 'pays', label: 'Pays', value: 'nothing now', score: 0, text: notes[0].text } : verdict === 'watch' && weakest ? { key: weakest, label: DIMS.find(d => d[0] === weakest)[1], value: marks[weakest].value, score: marks[weakest].score, text: marks[weakest].text } : null;
    out.carriers.push({
      carrier: c.carrier, grade, score: graded ? score : null, verdict, verdict_label: VERDICTS[verdict], reason,
      policies: c.policies, active: c.active, lost: c.lost, moved: c.moved,
      families: Object.entries(c.fam).map(([family, n]) => ({ family, n })).sort((a, b) => b.n - a.n || (a.family < b.family ? -1 : 1)),
      residual_year: round2(c.residual_year), share: round2(share * 100),
      written_12: c.written_12, written_prev: c.written_prev, avg_advance: c.written_12 ? round2(c.adv_12 / c.written_12) : null,
      at_risk: round2(num(W && W.at_risk)), expected_cb: round2(num(W && W.expected)), likely: num(W && W.likely),
      check: { count: num(K && K.count), gap: round2(num(K && K.gap)) },
      disputes: { open: num(D && D.open), open_amount: round2(num(D && D.open_amount)), recovered: round2(num(D && D.recovered)) },
      pays: P ? { when: P.when || '', status: P.status || '', usual: round2(num(P.usual)) } : null,
      marks, notes: notes.slice(0, 4),
    });
  }
  const vrank = { strong: 0, fine: 1, watch: 2, new: 3 };
  out.carriers.sort((a, b) => (a.grade ? 0 : 1) - (b.grade ? 0 : 1) || num(b.score) - num(a.score)
    || b.residual_year - a.residual_year || vrank[a.verdict] - vrank[b.verdict] || (a.carrier < b.carrier ? -1 : a.carrier > b.carrier ? 1 : 0));

  const t = out.totals;
  for (const c of out.carriers) {
    t.carriers++; t[c.verdict]++; if (c.grade) t.graded++;
    t.residual_year += c.residual_year; t.at_risk += c.at_risk; t.written_12 += c.written_12;
  }
  t.residual_year = round2(t.residual_year); t.at_risk = round2(t.at_risk);
  const best = out.carriers.find(c => c.grade);
  if (best) t.best = { carrier: best.carrier, grade: best.grade, score: best.score };
  const top = out.carriers.slice().sort((a, b) => b.residual_year - a.residual_year)[0];
  if (top && top.residual_year > 0) t.top = { carrier: top.carrier, share: top.share, residual_year: top.residual_year };
  out.home = scorecardHome(out);
  return out;
}

// A carrier's note on its prices (premiums.js, lapses.js), on the line where most went up: no mark, since a price is no fault of the pay.
function priceNotes(S, premiums, lapses) {
  const left = ((lapses && lapses.lapses) || []).filter(x => x.recent && x.reason === 'price');
  for (const c of (S && S.carriers) || []) {
    const L = ((premiums && premiums.lines) || []).filter(l => l.seen >= MIN_POLICIES && norm(l.carrier) === norm(c.carrier)), l = L.sort((a, b) => b.up / b.seen - a.up / a.seen || b.seen - a.seen)[0]; if (!l) continue;
    const gone = left.filter(x => norm(x.carrier) === norm(c.carrier) && x.family === l.family).length, ten = l.up * 2 >= l.seen && num(l.pct) >= 10;
    c.notes.push({ tone: !l.up && !gone ? 'good' : ten || gone ? 'warn' : 'info', text: (l.up ? `${l.family}: the price went up for ${l.up} of ${l.seen} in the last year, by ${l.up > 1 ? 'about ' : ''}${l.pct}%.` : `${l.family}: no price went up in the last year, on ${plural(l.seen, 'policy', 'policies')}.`) + (gone ? ` ${gone}${l.up ? ' more' : ''} left after an increase.` : '') });
  }
  return S;
}

// Home's "Carriers to watch" card: the carriers marked Watch, weakest grade first (the one most of your residual
// rides on first when two are level), each with its main reason; null when none is marked Watch.
const HOME_MAX = 4;
function scorecardHome(S) {
  const watch = ((S && S.carriers) || []).filter(c => c && c.verdict === 'watch' && !(c.reason && c.reason.key === 'pays'));   // you know a carrier pays nothing now
  if (!watch.length) return null;
  const rows = watch.slice().sort((a, b) => num(a.score) - num(b.score) || b.residual_year - a.residual_year || (a.carrier < b.carrier ? -1 : 1))
    .map(c => ({ carrier: c.carrier, grade: c.grade, score: c.score, reason: c.reason, residual_year: c.residual_year, share: c.share, at_risk: c.at_risk, likely: c.likely }));
  return { count: rows.length, carriers: rows.slice(0, HOME_MAX), more: Math.max(0, rows.length - HOME_MAX),
    residual_year: round2(rows.reduce((s, c) => s + c.residual_year, 0)), share: round2(rows.reduce((s, c) => s + c.share, 0)),
    graded: num(S.totals && S.totals.graded) };
}

// What each carrier's clients (or each line of business: key 'family') pay you a year and its share of all of it, biggest first: one
// figure for every page that says how much of your residual rides on one carrier, or what a line of it is worth.
function residualShares(policies, earlier, key) {
  const of = key || 'carrier';
  const by = new Map();
  const add = (p, a) => { if (!(a > 0)) return; const name = String(p[of] || '').trim() || 'Other', k = norm(name) || 'OTHER', c = by.get(k) || { [of]: name, year: 0 }; c.year += a; by.set(k, c); };
  for (const p of (policies || [])) if (p.status === 'Yes') add(p, annualResidual(p));
  for (const p of (earlier || [])) add(p, annualResidual(p));
  const all = [...by.values()].reduce((s, c) => s + c.year, 0);
  return [...by.values()].map(c => ({ [of]: c[of], year: round2(c.year), share: all > 0 ? c.year / all : 0 })).sort((a, b) => b.year - a.year);
}

module.exports = { buildScorecard, residualShares, priceNotes, scorecardHome, annualResidual, gradeOf, WEIGHTS, DIMS, VERDICTS, MIN_POLICIES };
