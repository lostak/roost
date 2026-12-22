'use strict';
// ---- Turning 65: the people about to come onto Medicare, and each one's enrollment windows ----------------------
// The same file in Roost and HiStak; only where the list is saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings).
//
// Most Medicare business starts with someone turning 65: a client's spouse, a client's friend, a referral. Their
// windows are set by Medicare's rules, by the month they turn 65:
//   - Medicare can start on the 1st of the month they turn 65 (the month before, when the birthday is on the 1st);
//   - the Initial Enrollment Period runs seven months: the three months before that month, the month itself and the
//     three after. Signed up in the months before, cover starts on the 1st of that month; signed up in that month or
//     later, on the 1st of the month after signing up. Medicare Advantage and Part D are chosen in the same window;
//   - Medigap open enrollment: six months from the month Part B starts, any Medigap plan with no health questions;
//   - someone still working, on an employer's cover, can put Part B off: the windows then follow the month Part B
//     starts (a Special Enrollment Period: Medicare Advantage or Part D up to two months after the employer cover
//     ends; Medigap open enrollment from Part B);
//   - once those have passed, the next chance is the Annual Enrollment Period (Oct 15 to Dec 7), and a Medigap plan
//     usually means health questions (some states have their own rules; this doesn't know them).
// Each person gets where they are now (later / talk now / in their window / Medigap window / on employer cover /
// windows closed), the dates that matter, the next step in words, and whether they're due a call (in or near the
// window and no call logged for 30 days). Home lists who's in a window, and who to talk to now.
//
// Saved state: { n: next number, items: { p1: { name, born: 'YYYY-MM', first?, partb?: 'YYYY-MM', rel?, who?, stage,
//   plan?, called?, enrolled?, added?, phone?, again?, note? } } }
//   born      the month and year they were born (no day, no full date of birth); first: born on the 1st
//   partb     the month Part B starts, when it's put off past 65 (still working)
//   rel, who  how you know them: the spouse or partner, family of, or referred by `who` (a client, often)
//   stage     new | contacted | appt | enrolled | lost; plan: what they enrolled in; called: the last call logged
//   phone     their own number, 10 US digits; again: tried with no answer, not due a call again until this day
// No Medicare number, no full date of birth, no health details are asked for or kept; text is trimmed and capped.
// Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const { normPhone, fmtPhone, telHref, smsHref } = require('./touch.js');   // one rule for phone numbers in the whole app

const DAY = 864e5;
const TALK_MONTHS = 6;          // start the conversation six months before Medicare starts
const TRY_DAYS = 14;            // a call with no answer: try again in 1 to this many days
const CALL_DAYS = 30;           // in or near a window and no call logged for this long: due a call
const MAX_ITEMS = 500, NAME_MAX = 60, WHO_MAX = 60, NOTE_MAX = 200, HOME_MAX = 4, MONTHS_AHEAD = 12;
const ID_RE = /^p[0-9]{1,6}$/;
const YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STAGES = { new: 'Not contacted', contacted: 'Contacted', appt: 'Appointment set', enrolled: 'Enrolled', lost: 'Not going ahead' };
const PLANS = { ma: 'Medicare Advantage', ms: 'Medicare Supplement', mspd: 'Medicare Supplement + Part D', pdp: 'Part D only', other: 'Other' };
const RELS = { spouse: 'Spouse or partner of', family: 'Family of', referral: 'Referred by' };
const PHASES = { window: 'In their window', medigap: 'Medigap window', soon: 'Talk now', later: 'Later', working: 'On employer cover',
  missed: 'Windows closed', enrolled: 'Enrolled', lost: 'Not going ahead' };
const ACTIVE = ['window', 'medigap', 'soon'];   // the phases worth a call now
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const ms = d => Date.parse(d + 'T00:00:00Z');
const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const todayISO = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };   // the day here, not in UTC (which is already tomorrow on a US evening)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const validDate = s => DATE_RE.test(String(s || '')) && !isNaN(ms(s)) && new Date(ms(s)).toISOString().slice(0, 10) === s;
const validYm = s => { const m = YM_RE.exec(String(s || '')); return !!m && +m[1] >= 1900 && +m[1] <= 2100; };
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Months as a running count (year * 12 + month - 1), and back.
const mIdx = ym => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const mYm = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
const firstDay = i => mYm(i) + '-01';
const lastDay = i => new Date(Date.UTC(Math.floor(i / 12), i % 12 + 1, 0)).toISOString().slice(0, 10);
const monthName = i => `${MONTHS[i % 12]} ${Math.floor(i / 12)}`;
const short = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };

// ---- saved state ----
function sanitizeItem(v) {
  if (!isObj(v)) return null;
  const name = cleanText(v.name, NAME_MAX);
  if (!name || !validYm(v.born)) return null;
  const out = { name, born: v.born };
  if (v.first === true) out.first = true;
  if (validYm(v.partb) && mIdx(v.partb) > mIdx(v.born) + 64 * 12) out.partb = v.partb;
  if (own(RELS, String(v.rel))) { const who = cleanText(v.who, WHO_MAX); if (who) { out.rel = String(v.rel); out.who = who; } }
  out.stage = own(STAGES, String(v.stage)) ? String(v.stage) : 'new';
  if (out.stage === 'enrolled') {
    if (own(PLANS, String(v.plan))) out.plan = String(v.plan);
    if (validDate(v.enrolled)) out.enrolled = v.enrolled;
  }
  if (validDate(v.called)) out.called = v.called;
  if (validDate(v.added)) out.added = v.added;
  const phone = normPhone(v.phone); if (phone) out.phone = phone;
  if (validDate(v.again) && out.stage !== 'enrolled' && out.stage !== 'lost') out.again = v.again;
  const note = cleanText(v.note, NOTE_MAX); if (note) out.note = note;
  return out;
}
function sanitizeState(state) {
  const out = { n: 1, items: {} };
  if (!isObj(state)) return out;
  let top = 0;
  const src = isObj(state.items) ? state.items : {};
  for (const k of Object.keys(src)) {
    if (Object.keys(out.items).length >= MAX_ITEMS) break;
    if (!ID_RE.test(k) || !own(src, k)) continue;
    const it = sanitizeItem(src[k]); if (!it) continue;
    out.items[k] = it; top = Math.max(top, Number(k.slice(1)));
  }
  const n = Math.floor(Number(state.n));
  out.n = Math.max(top + 1, isFinite(n) && n > 0 && n < 1e6 ? n : 1);
  return out;
}
const isEmptyState = st => !st || !isObj(st.items) || !Object.keys(st.items).length;
function need(cond, msg) { if (!cond) throw new Error(msg); }

// The fields a person is added or edited with (add: name and born needed; edit: only what's sent changes).
function applyFields(it, o, today, adding) {
  if (adding || own(o, 'name')) { const nm = cleanText(o.name, NAME_MAX); need(nm, 'put in their name'); it.name = nm; }
  if (adding || own(o, 'born')) {
    need(validYm(o.born), 'put in the month and year they were born');
    const t65 = mIdx(o.born) + 65 * 12, now = mIdx(today.slice(0, 7));
    need(t65 >= now - 5 * 12 && t65 <= now + 15 * 12, 'they turn 65 more than 5 years ago or 15 years from now: check the year they were born');
    it.born = o.born;
  }
  if (adding || own(o, 'first')) { if (o.first === true) it.first = true; else delete it.first; }
  if (adding || own(o, 'partb')) {
    if (o.partb == null || o.partb === '') delete it.partb;
    else {
      need(validYm(o.partb), 'Part B’s start must be a month and year');
      const eff = medicareMonth(it);
      need(mIdx(o.partb) > eff, 'Part B put off starts after the month they turn 65');
      need(mIdx(o.partb) <= eff + 10 * 12, 'Part B put off more than 10 years: check the year');
      it.partb = o.partb;
    }
  }
  if (adding || own(o, 'rel') || own(o, 'who')) {
    const rel = String(o.rel == null ? (it.rel || '') : o.rel), who = cleanText(own(o, 'who') ? o.who : it.who, WHO_MAX);
    need(rel === '' || own(RELS, rel), 'pick how you know them');
    if (rel && who) { it.rel = rel; it.who = who; } else { delete it.rel; delete it.who; }
  }
  if (own(o, 'phone')) {
    if (o.phone == null || o.phone === '') delete it.phone;
    else { const ph = normPhone(o.phone); need(ph, 'a phone number is 10 digits, with the area code'); it.phone = ph; }
  }
  if (own(o, 'note')) { const n = cleanText(o.note, NOTE_MAX); if (n) it.note = n; else delete it.note; }
}

/**
 * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
 *   add      {name, born, first?, partb?, rel?, who?, phone?, note?}  a person turning 65
 *   edit     {id, name?, born?, first?, partb?, rel?, who?, phone?, note?}
 *   stage    {id, stage, plan?, date?}     where they are: contacted / appointment (a call on the date) / enrolled
 *                                          (in a plan, on the date) / not going ahead / back to not contacted
 *   called   {id, date?}                   a call logged (today if no date); a person not contacted yet is now contacted
 *   tried    {id, days}                    no answer or a voicemail: due a call again in that many days (1 to 14)
 *   delete   {id}
 *   restore  {id, item}                    Undo: put a person back as they were
 */
function applyAction(state, o, today) {
  today = validDate(today) ? today : todayISO();
  const st = sanitizeState(state);
  o = isObj(o) ? o : {};
  const action = String(o.action || '');
  const dateField = v => { if (v == null || v === '') return today; need(validDate(v) && v >= '2000-01-01', 'the date must be a date'); need(v <= today, 'the date can’t be in the future'); return v; };
  if (action === 'add') {
    need(Object.keys(st.items).length < MAX_ITEMS, `at most ${MAX_ITEMS} people: delete some old ones first`);
    const it = { stage: 'new', added: today };
    applyFields(it, o, today, true);
    const id = 'p' + st.n; st.items[id] = it; st.n++;
    return { state: sanitizeState(st), id };
  }
  const id = String(o.id || '');
  need(ID_RE.test(id), 'invalid person id');
  if (action === 'restore') {
    need(Number(id.slice(1)) < st.n, 'no one by that id');
    const it = sanitizeItem(o.item); need(it, 'nothing to restore');
    st.items[id] = it;
    return { state: sanitizeState(st), id };
  }
  const it = st.items[id];
  need(it, 'no one by that id');
  if (action === 'delete') { delete st.items[id]; return { state: sanitizeState(st), id }; }
  if (action === 'edit') { applyFields(it, o, today, false); return { state: sanitizeState(st), id }; }
  if (action === 'called') {
    it.called = dateField(o.date);
    if (it.stage === 'new') it.stage = 'contacted';
    delete it.again;
    return { state: sanitizeState(st), id };
  }
  if (action === 'tried') {
    const k = Number(o.days);
    need(Number.isInteger(k) && k >= 1 && k <= TRY_DAYS, `try again in 1 to ${TRY_DAYS} days`);
    it.again = new Date(ms(today) + k * DAY).toISOString().slice(0, 10);
    return { state: sanitizeState(st), id };
  }
  need(action === 'stage', 'unknown action');
  const stage = String(o.stage || ''); need(own(STAGES, stage), 'pick a stage');
  it.stage = stage; delete it.again;
  if (stage === 'enrolled') {
    if (o.plan != null && o.plan !== '') { need(own(PLANS, String(o.plan)), 'pick the plan'); it.plan = String(o.plan); }
    if (!it.enrolled || own(o, 'date')) it.enrolled = dateField(o.date);
  } else { delete it.plan; delete it.enrolled; }
  if (stage === 'contacted' || stage === 'appt') it.called = dateField(o.date);
  return { state: sanitizeState(st), id };
}

// The month Medicare can start (as a month count): the month they turn 65, or the month before when born on the 1st.
function medicareMonth(it) { return mIdx(it.born) + 65 * 12 - (it.first ? 1 : 0); }

// Everything about one person's windows, as month counts: t65 (the month they turn 65), eff (Medicare can start),
// the enrollment window, Medigap open enrollment, and the month to start talking.
function windowsFor(it) {
  const t65 = mIdx(it.born) + 65 * 12, eff = medicareMonth(it);
  const delayed = !!(it.partb && mIdx(it.partb) > eff), b = delayed ? mIdx(it.partb) : eff;
  return { t65, eff, delayed, partb: b,
    win: delayed ? [b - 2, b + 2] : [eff - 3, eff + 3],     // Special Enrollment Period, or the Initial Enrollment Period
    medigap: [b, b + 5], talk: (delayed ? b : eff) - TALK_MONTHS };
}
function phaseOf(W, now) {
  if (now < W.talk) return W.delayed && now >= W.eff - 3 ? 'working' : 'later';
  if (now < W.win[0]) return 'soon';
  if (now <= W.win[1]) return 'window';
  if (now <= W.medigap[1]) return 'medigap';
  return 'missed';
}
// The next Annual Enrollment Period (Oct 15 - Dec 7) from a day.
function nextAep(today) {
  const y = Number(today.slice(0, 4));
  return today <= `${y}-12-07` ? { start: `${y}-10-15`, end: `${y}-12-07` } : { start: `${y + 1}-10-15`, end: `${y + 1}-12-07` };
}

// What to do next, in words.
function nextStep(p, W, now, today) {
  const cover = short(firstDay(W.partb)), closes = short(lastDay(W.win[1])), mg = short(lastDay(W.medigap[1]));
  if (p.stage === 'enrolled') {
    const s = `Enrolled${p.enrolled ? ' ' + short(p.enrolled) : ''}${p.plan ? ' in ' + PLANS[p.plan] : ''}.`;
    // joined Medicare Advantage when first on Medicare: a year's trial right to a Medigap plan with no health questions
    if (p.plan === 'ma' && now <= W.partb + 11) return `${s} Trial right: if they leave the plan by ${short(lastDay(W.partb + 11))}, a Medigap plan with no health questions.`;
    if (p.plan !== 'ms' && p.plan !== 'mspd' && now <= W.medigap[1]) return `${s} Medigap with no health questions until ${mg}.`;
    return s;
  }
  if (p.stage === 'lost') return 'Not going ahead. Their windows are kept here in case they come back.';
  switch (p.phase) {
    case 'later': return `Medicare from ${short(firstDay(W.eff))}. Start the conversation in ${monthName(W.talk)}.`;
    case 'working': return `On an employer’s cover, Part B from ${short(firstDay(W.partb))}. Start the conversation in ${monthName(W.talk)}.`;
    case 'soon': return `Their window opens ${short(firstDay(W.win[0]))}. Talk now: Medicare Advantage or a Supplement, and Part D, before it does.`;
    case 'window': return now < W.partb
      ? `Sign up by ${short(lastDay(W.partb - 1))} for cover from ${cover}. The window closes ${closes}.`
      : `Cover starts the 1st of the month after they sign up. Medicare Advantage or Part D until ${closes}; Medigap with no health questions until ${mg}.`;
    case 'medigap': return `Medicare Advantage and Part D have closed until the fall. A Medigap plan with no health questions until ${mg}.`;
    default: { const A = nextAep(today); return `Their first windows have closed. Next: the Annual Enrollment Period, ${short(A.start)} to ${short(A.end)}; a Medigap plan may ask health questions.`; }
  }
}

/**
 * state: the saved list. pols: the book's policies (client), to link a person to the client they came through.
 * opts: { today }.
 */
function buildT65(state, pols, opts) {
  opts = opts || {};
  const today = validDate(opts.today) ? opts.today : todayISO();
  const now = mIdx(today.slice(0, 7));
  const st = sanitizeState(state);
  const clients = new Map();
  for (const p of (pols || [])) if (p && p.client) { const k = norm(p.client); if (k && !clients.has(k)) clients.set(k, p.client); }
  const out = { today, month: today.slice(0, 7), call_days: CALL_DAYS, talk_months: TALK_MONTHS, stages: STAGES, plans: PLANS, rels: RELS,
    phases: PHASES, people: [], months: [], aep: nextAep(today),
    totals: { people: 0, open: 0, window: 0, medigap: 0, soon: 0, later: 0, missed: 0, enrolled: 0, lost: 0, due: 0, enrolled_year: 0, by_plan: {}, signup_month: 0 },
    home: null };
  for (const [id, it] of Object.entries(st.items)) {
    const W = windowsFor(it);
    const phase = it.stage === 'enrolled' ? 'enrolled' : it.stage === 'lost' ? 'lost' : phaseOf(W, now);
    const since = it.called ? days(it.called, today) : null;
    const waiting = !!it.again && it.again > today;   // tried with no answer: back on its day
    const due = ACTIVE.includes(phase) && !waiting && (since == null || since >= CALL_DAYS);
    const p = { id, name: it.name, born: it.born, first: !!it.first, partb: it.partb || '', delayed: W.delayed,
      rel: it.rel || '', who: it.who || '', client: it.who ? (clients.get(norm(it.who)) || null) : null,
      stage: it.stage, stage_label: STAGES[it.stage], plan: it.plan || '', plan_label: it.plan ? PLANS[it.plan] : '',
      enrolled: it.enrolled || null, called: it.called || null, since_call: since, added: it.added || null, note: it.note || '',
      phone: it.phone || '', phone_fmt: fmtPhone(it.phone), tel: telHref(it.phone), sms: smsHref(it.phone), again: it.again || null,
      phase, phase_label: PHASES[phase], due,
      turns65: mYm(W.t65), medicare_from: firstDay(W.eff), cover_from: firstDay(W.partb),
      signup_by: now < W.partb ? lastDay(W.partb - 1) : null,
      window: { start: firstDay(W.win[0]), end: lastDay(W.win[1]), kind: W.delayed ? 'sep' : 'iep' },
      medigap: { start: firstDay(W.medigap[0]), end: lastDay(W.medigap[1]) }, talk_from: firstDay(W.talk),
      // the strip of months on the page: from the month to start talking to the end of Medigap open enrollment
      strip: { from: mYm(W.talk), to: mYm(W.medigap[1]), win: [mYm(W.win[0]), mYm(W.win[1])], medigap: [mYm(W.medigap[0]), mYm(W.medigap[1])], cover: mYm(W.partb), now: mYm(now) },
      closes_in: ACTIVE.includes(phase) ? days(today, phase === 'medigap' ? lastDay(W.medigap[1]) : phase === 'soon' ? firstDay(W.win[0]) : lastDay(W.win[1])) : null };
    p.next = nextStep(p, W, now, today);
    p.sort = ACTIVE.includes(phase) ? (phase === 'soon' ? W.win[0] : phase === 'medigap' ? W.medigap[1] : W.win[1]) : W.eff;
    out.people.push(p);
  }
  const rank = { window: 0, medigap: 1, soon: 2, later: 3, working: 3, missed: 4, enrolled: 5, lost: 6 };
  out.people.sort((a, b) => rank[a.phase] - rank[b.phase] || a.sort - b.sort || (a.name.toUpperCase() < b.name.toUpperCase() ? -1 : 1));
  for (const p of out.people) delete p.sort;

  const t = out.totals, year = today.slice(0, 4);
  t.people = out.people.length;
  for (const p of out.people) {
    if (p.phase === 'working') t.later++; else t[p.phase]++;
    if (p.due) t.due++;
    if (p.phase === 'enrolled' && p.enrolled && p.enrolled.slice(0, 4) === year) {
      t.enrolled_year++; const k = p.plan || 'other'; t.by_plan[k] = (t.by_plan[k] || 0) + 1;
    }
    if (p.phase === 'window' && p.signup_by && p.signup_by.slice(0, 7) === out.month) t.signup_month++;
  }
  t.open = t.window + t.medigap + t.soon;
  // The year ahead: how many people's Medicare starts each month (cover from), and how many windows open.
  for (let i = 0; i < MONTHS_AHEAD; i++) {
    const ym = mYm(now + i), live = out.people.filter(p => p.phase !== 'lost');
    out.months.push({ month: ym, label: MONTHS[(now + i) % 12], year: Math.floor((now + i) / 12),
      starting: live.filter(p => p.cover_from.slice(0, 7) === ym).length, opening: live.filter(p => p.window.start.slice(0, 7) === ym).length });
  }
  out.home = t65Home(out);
  return out;
}

// Home: who's in a window (closing soonest first), then who to talk to before their window opens. Null when no one.
function t65Home(T) {
  const rows = [];
  for (const p of T.people) {
    if (!ACTIVE.includes(p.phase)) continue;
    const text = p.phase === 'window' ? (p.signup_by ? `Sign up by ${short(p.signup_by)} for cover from ${short(p.cover_from)}.` : `In their window until ${short(p.window.end)}.`)
      : p.phase === 'medigap' ? `Medigap with no health questions until ${short(p.medigap.end)}.`
      : `Window opens ${short(p.window.start)}: talk now.`;
    rows.push({ id: p.id, name: p.name, phase: p.phase, tag: PHASES[p.phase], text: text + (p.due ? (p.called ? ` Last call ${plural(p.since_call, 'day', 'days')} ago.` : ' Not called yet.') : ''), due: p.due });
  }
  if (!rows.length) return null;
  return { count: rows.length, due: rows.filter(r => r.due).length, window: T.totals.window + T.totals.medigap, rows: rows.slice(0, HOME_MAX), more: Math.max(0, rows.length - HOME_MAX) };
}

module.exports = { buildT65, t65Home, applyAction, sanitizeState, isEmptyState, windowsFor, nextAep, cleanText,
  STAGES, PLANS, RELS, PHASES, MAX_ITEMS, CALL_DAYS, TRY_DAYS, TALK_MONTHS };
