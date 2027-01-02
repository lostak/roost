'use strict';
// ---- Agenda: every dated thing in the book, on one list --------------------------------------------------------------
// The same file in Roost and HiStak. Nothing is saved here: the agenda is read from what the other pages already know,
// and from the agent's own to-dos (todos.js), which live on this page.
//
// An agent's week is spread over a dozen pages: a review booked on Annual reviews, a prospect's next step, a birthday on
// Keep in touch, a carrier's residual due on the Pay calendar, an estimated tax payment, a license that runs out, a
// Turning 65 window that closes, an application whose commission is due, a dispute to chase. Agenda puts every one of
// them on one list by day, the things already late first, and as a calendar file (.ics) for the phone's own calendar.
//
// Two kinds of entry:
//   to do    something the agent has to do (a call back, a review, a prospect's step, a card, a dispute to chase, a
//            commission that should have come, tax to pay, a license to renew). Past its day and still open, it stays
//            on the list as Late (for up to LATE_DAYS; money owed and licenses for up to LATE_LONG_DAYS) until it is
//            done on its own page. The agent's own to-dos never drop off by themselves, however late.
//   dated    a day worth knowing (AEP opens, a Turning 65 window closes, advances stop being at risk, a residual is
//            expected). Gone once the day has passed.
// Every entry: { id, date, kind, kind_label, task, late, days, when, title, detail, view, tone, amount?, src? } (src: the
// thing's own id on its page, so a row can open the page at it). id is stable for
// the same thing on the same day (a short hash), so the calendar file updates the same events when it is imported again.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5;
const AHEAD_DAYS = 60;            // the list looks this far ahead by default
const MAX_AHEAD = 400;            // ... and never further than this
const LATE_DAYS = 30;             // an open to-do past its day stays on the list this long
const LATE_LONG_DAYS = 90;        // ... money owed (tax, a commission, a dispute, a late carrier) and licenses longer
const KEEP_KINDS = new Set(['todo', 'appt']);   // ... and the agent's own to-dos until they're done
const LONG_KINDS = new Set(['tax', 'form', 'ready', 'app', 'dispute', 'pay']);
const WEEK_DAYS = 7;
const HOME_MAX = 4;
const MAX_ITEMS = 1500;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = {
  todo: 'To-do', appt: 'Appointment', review: 'Annual review', newclient: 'New client', list: 'Call list', prospect: 'Prospect', touch: 'Keep in touch', followup: 'Follow-up', t65: 'Turning 65',
  app: 'Application', dispute: 'Dispute', pay: 'Pay', tax: 'Estimated tax', form: 'Tax forms', ready: 'Ready to sell', watch: 'Chargeback watch',
  season: 'Medicare calendar', annuity: 'Annuity',
};
const KIND_ORDER = ['appt', 'todo', 'tax', 'form', 'ready', 't65', 'review', 'newclient', 'list', 'prospect', 'followup', 'app', 'dispute', 'touch', 'annuity', 'pay', 'watch', 'season'];
const VIEW = { todo: 'agenda', appt: 'agenda', review: 'reviews', newclient: 'newclients', list: 'lists', prospect: 'prospects', touch: 'touch', followup: 'followups', t65: 't65', app: 'apps', dispute: 'disputes',
  pay: 'paycal', tax: 'taxes', form: 'yearend', ready: 'ready', watch: 'watch', season: 'season', annuity: 'retention' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// The Medicare year, the same every year (CMS): month-day, what happens, whether it is a day to act on.
const SEASON = [
  ['01-01', 'OEP opens: one Medicare Advantage switch until Mar 31', 'New plan year starts; AEP sales take effect.'],
  ['02-29', 'Last day for clients whose plan stopped on December 31', 'They can join another Medicare Advantage or Part D plan until today. Call Lists makes a list of everyone on a plan.'],
  ['03-31', 'OEP closes today', 'Last day a Medicare Advantage member can switch plans or go back to Original Medicare.'],
  ['09-30', 'ANOCs are in: members have their Annual Notice of Change', 'Plans for next year are known: good week to book annual reviews.'],
  ['10-01', 'Marketing for next year’s plans may start', 'Certifications and AHIP should be done by today.'],
  ['10-15', 'AEP opens', 'Annual Enrollment Period: Oct 15 to Dec 7. Changes take effect Jan 1.'],
  ['12-07', 'AEP closes today', 'Last day of the Annual Enrollment Period.'],
];

const ms = d => Date.parse(d + 'T00:00:00Z');
const addDays = (iso, d) => new Date(ms(iso) + d * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const validDate = s => typeof s === 'string' && DATE_RE.test(s) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };
const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtDate = d => { const t = new Date(ms(d)); return `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}, ${t.getUTCFullYear()}`; };
const arr = a => Array.isArray(a) ? a : [];
// A book name as it reads on a statement ("SAMPLE, ALICE M") turned the way people say it ("Alice M Sample").
function personName(s) {
  const t = String(s || '').trim();
  if (!t) return '';
  const cap = w => w.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\bMc([a-z])(?=[a-z]{2})/g, (m, b) => 'Mc' + b.toUpperCase());
  const i = t.indexOf(',');
  return i > 0 ? cap((t.slice(i + 1).trim() + ' ' + t.slice(0, i).trim()).trim()) : (t === t.toUpperCase() ? cap(t) : t);
}
// 48-bit id from two FNV-1a hashes, as 12 hex digits (the same scheme as followups.js).
function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const hex6 = n => (n & 0xffffff).toString(16).padStart(6, '0');
const itemId = (kind, ref, date) => { const s = kind + '|' + ref + '|' + date; return hex6(fnv(s, 2166136261)) + hex6(fnv(s, 0x9e3779b9)); };

/** When a day falls, in words: "Today", "Tomorrow", "In 3 days", "Yesterday", "5 days late". */
function whenText(days, task) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1) return `In ${days} days`;
  if (!task) return days === -1 ? 'Yesterday' : `${-days} days ago`;
  return days === -1 ? '1 day late' : `${-days} days late`;
}

// Estimated tax (Form 1040-ES): the four payments of a tax year, by the IRS calendar (the 15th, or the next business day:
// dueDate is the app's own irsDueDate). Q4 is due in January of the next year.
const EST_QUARTERS = [{ q: 1, md: '04-15', covers: 'Jan–Mar' }, { q: 2, md: '06-15', covers: 'Apr–May' }, { q: 3, md: '09-15', covers: 'Jun–Aug' },
  { q: 4, md: '01-15', covers: 'Sep–Dec', next: true }];
/** The payments due from last year's Q4 through next year's Q3, each with paid true/false from isPaid(year, q). */
function estTaxRows(today, isPaid, dueDate) {
  const y = Number(String(today).slice(0, 4)), out = [], due = typeof dueDate === 'function' ? dueDate : (d => d);
  for (let ty = y - 1; ty <= y + 1; ty++)
    for (const Q of EST_QUARTERS) out.push({ year: ty, q: Q.q, covers: Q.covers, due: due(`${Q.next ? ty + 1 : ty}-${Q.md}`), paid: !!(isPaid && isPaid(ty, Q.q)) });
  return out;
}
/**
 * The 1099s of last year: carriers send theirs by January 31 (or the next business day), and so does the agent to people paid
 * for help. A carrier has to send one from $600 on through 2025, from $2,000 for 2026. taxYears: buildTaxYears' result;
 * typed: the amounts put in on the Year-end report, { year: { carrier: amount, __all__: one for everything } }; staff: what
 * was paid to people that year.
 * @returns { year, due, from, owed, missing: [carriers], started, staff } or null when there's no pay to report.
 */
function taxForms(today, taxYears, typed, staff, dueDate) {
  const year = Number(String(today).slice(0, 4)) - 1, Y = arr((taxYears || {}).years).find(y => Number(y.year) === year); if (!Y) return null;
  const from = year < 2026 ? 600 : 2000, got = (typed || {})[year] || {}, has = k => got[k] != null && got[k] !== '';
  const owed = arr(Y.by_carrier).filter(c => c.carrier && c.carrier !== 'Other' && (Number(c.net) || 0) - Math.min(0, Number(c.chargebacks) || 0) >= from).map(c => c.carrier);
  const paid = Number(staff) || 0, iso = `${year + 1}-01-31`; if (!owed.length && paid < from) return null;
  return { year, from, due: typeof dueDate === 'function' ? dueDate(iso) : iso, owed: owed.length, missing: has('__all__') ? [] : owed.filter(c => !has(c)), started: Object.keys(got).some(has), staff: paid >= from ? round2(paid) : 0 };
}
/** Estimated tax rows as given (tidied): [{ year, q, due, paid, covers? }]. */
function taxRows(rows) {
  return arr(rows).filter(r => r && validDate(r.due) && Number(r.q) >= 1 && Number(r.q) <= 4)
    .map(r => ({ year: Number(r.year), q: Number(r.q), due: r.due, paid: !!r.paid, covers: r.covers || '' }));
}

/**
 * Build the agenda from a built summary (any section may be missing).
 * opts: { today, days (ahead, default 60), tax: [{ year, q, due, paid, covers? }], forms: taxForms' answer }
 */
function buildAgenda(summary, opts) {
  const o = opts || {}, S = summary || {};
  const today = validDate(o.today) ? o.today : todayISO();
  const ahead = Math.max(1, Math.min(MAX_AHEAD, Math.round(Number(o.days) || AHEAD_DAYS)));
  const to = addDays(today, ahead);
  const items = [], seen = new Set();
  const add = (kind, ref, date, task, title, detail, extra) => {
    if (!validDate(date)) return;
    const days = daysBetween(today, date);
    const lateMax = LONG_KINDS.has(kind) ? LATE_LONG_DAYS : LATE_DAYS;
    if (date > to) return;
    if (days < 0 && (!task || (-days > lateMax && !KEEP_KINDS.has(kind)))) return;
    const id = itemId(kind, ref, date);
    if (seen.has(id)) return;
    seen.add(id);
    const late = task && days < 0;
    const it = { id, date, kind, kind_label: KINDS[kind], task: !!task, late, days, when: whenText(days, task), title, detail: detail || '',
      view: VIEW[kind], tone: late ? 'bad' : (task && days <= 1) ? 'warn' : 'ok' };
    if (extra) Object.assign(it, extra);
    items.push(it);
  };

  // A review or a prospect's next step with no Scope of Appointment good for that day says so (soa.js; once the agent
  // logs them).
  const scope = (src, id, text) => (((S.soa || {}).missing || {})[`${src}|${id}`] ? ['Needs a Scope of Appointment', text].filter(Boolean).join(' · ') : text);
  // The agent's own to-dos (todos.js): the time first, then how often it repeats. An appointment says where, and whether
  // they've confirmed; it stands for the booked review or the prospect's next step of that day.
  const met = new Set();
  for (const t of arr((S.todos || {}).items)) if (t.appt) {
    const A = t.appt, id = t.pid || t.cid, rv = t.cid && arr((S.reviews || {}).clients).find(c => c.client === t.client && c.status === 'booked' && c.on === t.date);
    if (t.pid) met.add(t.pid); if (rv) met.add(rv.id);
    add('appt', 'd' + t.id, t.date, true, t.title, scope(t.pid ? 'prospect' : 'review', rv ? rv.id : id, [t.time_fmt, A.where || (A.how === 'open' ? '' : A.how_label), t.days >= 0 ? A.said : '', t.repeat_label].filter(Boolean).join(' · ')),
      Object.assign({ src: t.id }, t.time ? { time: t.time } : null, A.where && A.how !== 'video' ? { where: A.where } : null));
  } else if (t.offer) {   // times offered, no answer yet: it stands for the prospect's next step until there is one
    if (t.pid) met.add(t.pid); add('todo', 'd' + t.id, t.date, true, t.title, `Waiting for an answer · You offered ${t.offer.times.map(x => x.label).join('; ')}`, { src: t.id });
  } else add('todo', 'd' + t.id, t.date, true, t.title, [t.time_fmt, t.repeat_label].filter(Boolean).join(' · '), Object.assign({ src: t.id }, t.time ? { time: t.time } : null));
  // Annual reviews: a booked review or a call back on its day; a client who didn't answer, again on the retry day.
  for (const c of arr((S.reviews || {}).clients)) {
    const who = personName(c.client);
    if (met.has(c.id)) continue;
    if ((c.status === 'booked' || c.status === 'callback') && c.on)
      add('review', 'r' + c.id, c.on, true, c.status === 'booked' ? `Annual review with ${who}` : `Call ${who} back about their review`, scope('review', c.id, c.next || ''), { src: c.id });
    else if (c.status === 'tried' && c.retry_on)
      add('review', 'r' + c.id, c.retry_on, true, `Try ${who} again for their review`, c.next || '', { src: c.id });
  }
  // New clients (newclients.js): the check-in calls of their first 90 days, and the days new plans start.
  for (const r of arr((S.newclients || {}).agenda)) add('newclient', r.ref, r.date, r.task, r.title, r.detail, r.src ? { src: r.src, ...(r.who ? { who: r.who } : {}) } : null);
  // Call lists (lists.js): someone who asked to be called back, on their day.
  for (const r of arr((S.lists || {}).agenda)) add('list', r.ref, r.date, true, r.title, r.detail, { src: r.src });
  // Prospects: the next step on its day.
  for (const p of arr((S.prospects || {}).people)) {
    if (!p.open || !p.next || met.has(p.id)) continue;
    add('prospect', 'p' + p.id, p.next, true, `${p.name}: ${p.step || 'next step'}`, scope('prospect', p.id, [p.stage_label, p.line_label].filter(Boolean).join(' · ')), { src: p.id });
  }
  // Keep in touch: a birthday or the day they became your client, not yet marked done (a missed one stays a while).
  for (const u of arr((S.touch || {}).upcoming)) {
    if (u.status !== 'open') continue;
    const who = u.name || personName(u.client);
    const title = u.kind === 'birthday' ? `${who}’s birthday` : `${who}: ${u.years === 1 ? 'a year' : (u.years || 0) + ' years'} with you`;
    add('touch', 't' + u.id, u.date, true, title, u.kind === 'birthday' ? 'Send a card or call.' + (u.win ? ` ${u.win.state} lets them change their Med Supp until ${fmtDate(u.win.closes)}.` : '') : 'A thank-you note keeps clients and brings referrals.', { src: u.id, who, bday: u.kind === 'birthday' });
  }
  // Follow-ups with a day of their own: the end of a new Medicare Advantage plan's rapid-disenrollment window (a dated
  // day: after it the advance is safe), a save call, a plan change to confirm. Reviews and prospects come from their own
  // pages above, so they aren't listed twice.
  for (const f of arr((S.followups || {}).items)) {
    if (f.status !== 'open' || !f.due) continue;
    const who = personName(f.client), fid = `f${f.kind}|${f.client || ''}|${f.policy || ''}|${f.review || ''}`;   // not f.id: the apps hash it differently
    if (f.kind === 'ma_window')
      add('followup', fid, f.due, false, `${who}’s ${/^Part D/.test(f.family || '') ? 'Part D plan' : 'Medicare Advantage'} passes 90 days`, `${f.carrier || ''}${f.amount ? ': the ' + money(f.amount) + ' advance is past rapid disenrollment' : ''}`.replace(/^: /, ''));
    else if (f.kind === 'review' && f.review === 'confirm')
      add('followup', fid, f.due, true, `Check ${who}’s plan change went through`, f.why || '');
    else if (f.kind === 'save')
      add('followup', fid, f.due, true, `Save call: ${who}`, f.why || '');
  }
  // Turning 65: a window that opens or closes (people not enrolled and still going ahead), and the day to sign up by.
  for (const p of arr((S.t65 || {}).people)) {
    if (p.stage === 'enrolled' || p.stage === 'lost' || p.phase === 'missed' || p.phase === 'enrolled' || p.phase === 'lost') continue;
    const w = p.window || {}, g = p.medigap || {}, kind = w.kind === 'sep' ? 'Special Enrollment Period' : 'Initial Enrollment Period';
    if (w.start) add('t65', 'o' + p.id, w.start, false, `${p.name}’s ${kind} opens`, `Runs to ${w.end ? fmtDate(w.end) : 'its end'}.`);
    if (p.signup_by) add('t65', 's' + p.id, p.signup_by, true, `${p.name}: sign up by today for cover from the 1st`, 'Their cover starts the first of the month after they sign up.');
    if (w.end) add('t65', 'c' + p.id, w.end, false, `${p.name}’s ${kind} closes`, 'Last day to choose Medicare Advantage or Part D without waiting for AEP.');
    if (g.end) add('t65', 'g' + p.id, g.end, false, `${p.name}’s Medigap open enrollment ends`, 'After today a Medicare Supplement can ask health questions.');
  }
  // Applications: the day a commission is due; one not paid by then is a to-do (ask the carrier).
  for (const a of arr((S.apps || {}).items)) {
    if (!a.due || (a.status !== 'waiting' && a.status !== 'late')) continue;
    const who = a.name || personName(a.client);
    add('app', 'a' + a.id, a.due, a.status === 'late', a.status === 'late' ? `Not paid: ${who}’s ${a.carrier} ${a.line || 'application'}` : `${a.carrier} commission due for ${who}`,
      a.expected ? `Expected ${money(a.expected)}.` : '', Object.assign({ src: a.id }, a.expected ? { amount: round2(a.expected) } : null));
  }
  // Carrier disputes still open: the day to chase the carrier again.
  for (const d of arr((S.disputes || {}).items)) {
    if (!d.open || !d.next) continue;
    add('dispute', 'd' + d.id, d.next, true, `Chase ${d.carrier}${d.ref ? ' (' + d.ref + ')' : ''}`, [d.kind_label, d.amount ? money(d.amount) : '', d.client ? personName(d.client) : ''].filter(Boolean).join(' · '),
      Object.assign({ src: d.id }, d.amount ? { amount: round2(d.amount) } : null));
  }
  // Pay calendar: when each carrier's residual should come; one late is a to-do (on Carrier check / Disputes).
  const pc = S.paycal || {};
  for (const c of arr(pc.carriers)) {
    if (c.status === 'stopped') continue;
    if (c.status === 'late' || c.status === 'due') {
      const day = c.due_by || (c.next && c.next.to) || null;
      if (c.status === 'late') add('pay', 'L' + c.carrier, validDate(day) && day < today ? day : (pc.as_of || today), true, `${c.carrier} residual is late`, `Usually ${money(c.usual)}${c.late_for ? '; ' + c.late_for : ''}.`, { amount: round2(c.usual || 0) });
      else if (day) add('pay', 'D' + c.carrier, day, false, `${c.carrier} residual due`, `Usually ${money(c.usual)}, ${String(c.when || '').toLowerCase()}.`, { amount: round2(c.usual || 0) });
    } else if (c.next && c.next.from && c.next.from >= today) {
      add('pay', 'N' + c.carrier, c.next.from, false, `${c.carrier} residual expected`, `Usually ${money(c.usual)}, ${String(c.when || '').toLowerCase()}.`, { amount: round2(c.usual || 0) });
    }
  }
  // Estimated tax: a payment not marked paid. One already past shows as Late only for an agent who marks payments paid
  // here (any payment marked): otherwise the app can't know it wasn't paid elsewhere.
  const tax = taxRows(o.tax), tracks = tax.some(r => r.paid);
  for (const r of tax) {
    if (r.paid || (!tracks && r.due < today)) continue;
    add('tax', `q${r.q}-${r.year}`, r.due, true, `Q${r.q} ${r.year} estimated tax due`, `Form 1040-ES${r.covers ? ' for ' + r.covers + ' income' : ''}, and your state’s. Mark it paid on Taxes.`);
  }
  // 1099s: the day they're due, then the ones still to come, for an agent who puts them in here (the app can't know of others).
  const F = o.forms;
  if (F && validDate(F.due)) {
    const m = arr(F.missing), some = m.length < F.owed, names = m.slice(0, m.length > 3 ? 2 : 3).join(', ') + (m.length > 3 ? ` and ${m.length - 2} more` : '');
    if (m.length && (F.due >= today || F.started)) add('form', `in-${F.year}`, F.due, true, some ? `Still to come: the ${F.year} 1099${m.length === 1 ? '' : 's'} from ${names}` : `Your ${F.year} 1099s should be here`,
      some ? 'Check each on the Year-end report when it comes, or ask the carrier for it.' : `One from each carrier that paid you ${money(F.from)} or more, or one from your agency or FMO. Check them on the Year-end report.`);
    if (F.staff) add('form', `out-${F.year}`, F.due, false, `Last day to send your own ${F.year} 1099s`, `You paid people ${money(F.staff)} for help. Anyone in the U.S. paid ${money(F.from)} or more by check, cash or transfer gets one from you.`);
  }
  // Ready to sell: a license or E&O that runs out (a to-do: renew it); the certifications still to do before Oct 1.
  const rd = S.ready || {};
  for (const d of arr(rd.dated)) {
    if (!d.expires) continue;
    add('ready', 'x' + d.id, d.expires, true, `${d.name} expires`, `Renew it.${d.ce && !d.ce.met ? ` ${d.ce.left} CE ${d.ce.left === 1 ? 'hour' : 'hours'} to go.` : ''}${d.note ? ` ${d.note}` : ''}`);
  }
  if (rd.ready_by && rd.totals) {
    const left = Number(rd.totals.todo || 0) + Number(rd.totals.due || 0) + Number(rd.totals.late || 0);
    if (left > 0 && rd.ready_by >= today) add('ready', 'by' + rd.plan_year, rd.ready_by, true, `${left} certification${left === 1 ? '' : 's'} to finish for ${rd.plan_year} plans`, 'AHIP and each carrier’s certification before marketing starts.');
  }
  // Chargeback watch: the days advances stop being at risk, summed per day.
  const safe = new Map();
  for (const w of arr((S.cbwatch || {}).items)) {
    if (!(w.at_risk > 0) || !validDate(w.safe_on) || w.safe_on < today || w.safe_on > to) continue;
    const s = safe.get(w.safe_on) || { n: 0, amt: 0 };
    s.n++; s.amt += w.at_risk; safe.set(w.safe_on, s);
  }
  for (const [day, s] of safe) add('watch', 'safe', day, false, `${money(s.amt)} of advances stop being at risk`, `${s.n} polic${s.n === 1 ? 'y' : 'ies'} pass the day a carrier could take an advance back.`, { amount: round2(s.amt) });
  // Annuities: two months before the charges end, and the day itself.
  for (const x of arr((S.annuities || {}).items)) {
    if (!(x.years > 0) || !validDate(x.ends)) continue;
    const who = personName(x.client), what = `${who}’s annuity`;
    add('annuity', 'c' + x.policy, addDays(x.ends, -60), false, `Call ${who} about their annuity`, 'The withdrawal charges end in two months. Time to go over the choices and the forms.');
    add('annuity', 'e' + x.policy, x.ends, false, `The charges on ${what} end`, 'From today the money can move at no cost. A fixed-rate one may renew into new charges within about a month.');
  }
  // The Medicare calendar.
  for (let y = Number(today.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
    for (const [md, title, detail] of SEASON) add('season', md, validDate(`${y}-${md}`) ? `${y}-${md}` : `${y}-02-28`, false, title, detail);

  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  items.sort((a, b) => (a.late !== b.late) ? (a.late ? -1 : 1) : cmp(a.date, b.date) ||
    ((a.task !== b.task) ? (a.task ? -1 : 1) : 0) || (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)) || cmp(a.time || '99', b.time || '99') || cmp(a.title, b.title));
  if (items.length > MAX_ITEMS) items.length = MAX_ITEMS;
  return summarize(items, today, ahead);
}

function summarize(items, today, ahead) {
  const weekEnd = addDays(today, WEEK_DAYS - 1);
  const late = items.filter(i => i.late), todays = items.filter(i => !i.late && i.date === today);
  const week = items.filter(i => !i.late && i.date <= weekEnd);
  const by_kind = {};
  for (const i of items) by_kind[i.kind] = (by_kind[i.kind] || 0) + 1;
  const days = [];
  for (const i of items) {
    if (i.late) continue;
    let d = days[days.length - 1];
    if (!d || d.date !== i.date) {
      const t = new Date(ms(i.date));
      d = { date: i.date, label: i.days === 0 ? 'Today' : i.days === 1 ? 'Tomorrow' : `${WEEKDAYS[t.getUTCDay()]}, ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`, days: i.days, count: 0, tasks: 0 };
      days.push(d);
    }
    d.count++; if (i.task) d.tasks++;
  }
  const totals = { count: items.length, late: late.length, today: todays.length, week: week.length, tasks: items.filter(i => i.task).length,
    week_tasks: week.filter(i => i.task).length };
  return { today, ahead, to: addDays(today, ahead), kinds: KINDS, order: KIND_ORDER, items, days, by_kind, totals, home: agendaHome(items, today) };
}

/** Home card: what's late, then today's and tomorrow's to-dos, then the rest of the week; at most HOME_MAX rows. */
function agendaHome(items, today) {
  const weekEnd = addDays(today, WEEK_DAYS - 1);
  const pool = items.filter(i => i.late || (i.date <= weekEnd && (i.task || i.kind === 'season' || i.kind === 't65')));
  const rows = pool.slice(0, HOME_MAX).map(i => ({ id: i.id, kind: i.kind, title: i.title, when: i.when, date: i.date, days: i.days, late: i.late, task: i.task, tone: i.tone, view: i.view }));
  const late = items.filter(i => i.late).length, week = items.filter(i => !i.late && i.date <= weekEnd && i.task).length;
  return { count: pool.length, late, week, rows, more: Math.max(0, pool.length - rows.length) };
}

// ---- The calendar file (.ics, RFC 5545) --------------------------------------------------------------------------
// All-day events. A to-do gets a reminder at 9 AM the day before (15 hours before its midnight); a dated day none. The
// agent's own to-do with a time is half an hour at that time (wherever the phone is), with a reminder 30 minutes before; an appointment an hour, an hour before.
// UIDs are the item ids, so importing a newer file updates the same events instead of adding copies.
const icsText = t => String(t).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
function icsFold(line) {
  // Fold at 75 octets (UTF-8), never inside a character.
  const out = []; let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = utf8Len(ch);
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}
function utf8Len(ch) { const c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }

/** The agenda as a calendar file. opts: { app: 'Roost' | 'HiStak', stamp (ms), kinds (list to include) }. */
function toIcs(agenda, opts) {
  const o = opts || {}, app = o.app || 'Roost', dom = app.toLowerCase();
  const when = new Date(o.stamp || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const only = Array.isArray(o.kinds) && o.kinds.length ? new Set(o.kinds) : null;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${app}//Agenda//EN`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(app + ' agenda')}`];
  for (const i of arr((agenda || {}).items)) {
    if (only && !only.has(i.kind)) continue;
    if (i.late) continue;                                     // a late to-do has no day of its own left to put in a calendar
    const dt = i.date.replace(/-/g, ''), end = addDays(i.date, 1).replace(/-/g, '');
    L.push('BEGIN:VEVENT', `UID:${i.id}@${dom}`, `DTSTAMP:${when}`,
      ...(i.time ? [`DTSTART:${dt}T${i.time.replace(':', '')}00`, i.kind === 'appt' ? 'DURATION:PT1H' : 'DURATION:PT30M'] : [`DTSTART;VALUE=DATE:${dt}`, `DTEND;VALUE=DATE:${end}`]),
      `SUMMARY:${icsText(i.title)}`, `DESCRIPTION:${icsText([i.detail, `${i.kind_label} in ${app}.`].filter(Boolean).join('\n'))}`,
      i.time ? 'TRANSP:OPAQUE' : 'TRANSP:TRANSPARENT', `CATEGORIES:${icsText(i.kind_label)}`, ...(i.where ? [`LOCATION:${icsText(i.where)}`] : []));
    if (i.task) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(i.title)}`, i.time ? i.kind === 'appt' ? 'TRIGGER:-PT1H' : 'TRIGGER:-PT30M' : 'TRIGGER:-PT15H', 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(icsFold).join('\r\n') + '\r\n';
}

module.exports = { buildAgenda, agendaHome, toIcs, taxRows, estTaxRows, taxForms, EST_QUARTERS, whenText, personName, itemId, KINDS, KIND_ORDER, VIEW, SEASON,
  AHEAD_DAYS, MAX_AHEAD, LATE_DAYS, LATE_LONG_DAYS, HOME_MAX };
