// ---- Call lists: the agent's own, made from rules ("Medicare clients with no dental, not in touch for a year") ----------
// The same file in Roost and HiStak; only where the lists are saved differs (Roost: the profile in config.json / the
// phone's own store; HiStak: the account's settings). It runs on the server (the people, the saved lists, the call backs on
// the Agenda) and in the page (counting who fits while the rules are tapped), so it has no Node modules and no I/O.
//
// Every other call list in the app is one the app decides on (a follow-up, a review, a new client). This one is the
// agent's: say who, see how many that is, write the text to send, and work through them one tap at a time.
//
//   - A list is its rules, not a copy of names: a client who starts to fit joins it, one who no longer fits leaves it. A
//     client already worked stays, so a list of people not heard from in a year doesn't empty itself as they're reached.
//   - After a call or a text the client is done (reached, not interested), or back on the list later: the day picked for a
//     call back, 3 days after a voicemail, the next day after no answer, 5 days after a text nobody answered, 10 after a letter
//     (somebody who left a Medicare plan is done with it: the next step is theirs).
//   - Labels are the agent's own words on a client ("VIP", "Spanish speaker"), and a rule can use them. One is the app's:
//     a client labelled "Do not call" is left out of every list here and of Call mode.
//
// Medicare: a call to someone who left a Medicare Advantage or Part D plan counts as unsolicited contact unless they asked
// for it (42 CFR 422.2264 and 423.2264, (a)(2)(iv)). A list can hold them; the page says so, and no starter picks them.
//
// Saved state: { l: [ { id, n: name, r: rules, m?: text to send, t?: { <client id>: [ { d, o, n?, on? } ] } } ],
//   g?: { <client id>: ['VIP'] }, u?: the last list deleted or started again, so Undo can put it back }. A client is a short
// opaque id (the same hash of the name as touch.js), never a name. w?: { <kind>: text } the letters the agent has reworded.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Lists = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 864e5;
  const NAME_MAX = 60, MSG_MAX = 300, NOTE_MAX = 140, LABEL_MAX = 24;
  const LETTER_MAX = 1600, LETTER_LINES = 30;
  const MAX_LISTS = 30, MAX_LOG = 8, MAX_WORKED = 3000, MAX_LABELS = 6, MAX_LABELLED = 5000;
  const ID_RE = /^[a-f0-9]{12}$/, LIST_RE = /^l[a-z0-9]{6,12}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const NO_CALL = 'Do not call';
  // Left out of more than the calls: no birthday, no review, no list and no opening anywhere (passedAway below marks their policies).
  const PASSED = 'Passed away';
  // The lines a rule can name, and how they read in a sentence.
  const LINES = { ma: ['Medicare Advantage', 'Medicare Advantage'], pdp: ['Part D (PDP)', 'Part D'], ms: ['Med Supp', 'Medicare Supplement'], dv: ['Dental / Vision', 'dental or vision'],
    hosp: ['Hospital / Supplemental', 'hospital or supplemental'], life: ['Life / Final Expense', 'life or final expense'], ann: ['Annuity', 'an annuity'] };
  const LINE_KEYS = Object.keys(LINES), KEY_OF = Object.fromEntries(LINE_KEYS.map(k => [LINES[k][0], k]));
  const STATUS = { on: 'In force', off: 'Left you', all: 'Everyone' };
  const QUIET = [3, 6, 12, 24], YEARS = { new: 'Under a year', 1: 'A year or more', 3: '3 years or more', 5: '5 years or more', 10: '10 years or more' };
  const CHARGES = { over: 'Over now', half: 'Within 6 months', year: 'Within a year' };   // the withdrawal charges of an annuity (annuity.js); each holds the ones before it
  const LEAVING = { ten: 'The first 10', all: 'The first 25' };   // most likely to leave, by what that would cost (keep.js)
  const PRICED = { new: 'In the last 3 months', year: 'In the last year', big: '10% or more' };   // a premium that went up; each within a year
  const POLICIES = { one: 'Only one policy', more: 'Two or more policies' }, PHONE = { yes: 'Has a phone number', no: 'No phone number' };
  // How it went: what the page and the CSV call it, whether they're done with, and how many days until they're back.
  const OUTS = { ok: 'Reached', no: 'Not interested', cb: 'Call back', vm: 'Voicemail left', na: 'No answer', tx: 'Texted', lt: 'Letter sent' };
  const DONE = ['ok', 'no'], WAIT = { vm: 3, na: 1, tx: 5, lt: 10 };
  const DEFAULT_ES = 'Hola, {first}. Me gustaría conversar con usted y asegurarme de que su cobertura todavía le conviene. ¿Cuándo sería un buen momento para una llamada corta?';
  const DEFAULT_MSG = 'Hi {first}, I’d like to catch up and make sure your coverage still fits. When is a good time for a quick call?';

  // Letters to print. None names a plan, a price or a benefit, so none is marketing material (42 CFR 422.2260); the one to
  // somebody whose plan ended asks for nothing and offers a way out of more mail. {first}, {name}, {carrier}, {years}.
  const LETTERS = {
    checkin: { n: 'Checking in', t: 'Dear {first},\n\nIt has been a while since we last spoke, and I wanted to see how you are doing.\n\nIs your coverage still working well for you? If a bill doesn’t look right, a doctor has changed, or you simply have a question, please call me. Sorting those things out is my job, and it costs you nothing.\n\nIf anything has changed for you this year, a new address, a new prescription, a move closer to family, let me know that too, so that I can keep an eye on it.\n\nI look forward to hearing from you.',
      z: 'Estimado(a) {first}:\n\nHa pasado un tiempo desde la última vez que hablamos y quería saber cómo está.\n\n¿Su cobertura todavía le funciona bien? Si una factura no se ve correcta, si cambió de médico o si simplemente tiene una pregunta, por favor llámeme. Resolver esas cosas es mi trabajo, y a usted no le cuesta nada.\n\nSi algo ha cambiado este año, una nueva dirección, una nueva receta, una mudanza para estar más cerca de la familia, cuénteme también, para que yo pueda estar pendiente.\n\nEspero tener noticias suyas pronto.' },
    review: { n: 'Yearly review', t: 'Dear {first},\n\nOnce a year it is worth ten minutes to make sure your coverage still fits you: your doctors, your prescriptions and what you pay.\n\nI would like to go over it with you, by phone or in person, whichever you prefer. There is no cost, and nothing you have to change.\n\nPlease call me and we will pick a time that suits you. It helps to have your cards and a list of your prescriptions at hand.\n\nThank you for trusting me with this.',
      z: 'Estimado(a) {first}:\n\nUna vez al año vale la pena dedicar diez minutos a comprobar que su cobertura todavía le conviene: sus médicos, sus medicamentos recetados y lo que paga.\n\nMe gustaría repasarla con usted, por teléfono o en persona, como prefiera. No tiene costo, y no tiene que cambiar nada.\n\nPor favor llámeme y escogemos una hora que le convenga. Ayuda tener a la mano sus tarjetas y una lista de sus medicamentos.\n\nGracias por confiar en mí.' },
    thanks: { n: 'Thank you', t: 'Dear {first},\n\nI don’t say it often enough: thank you for trusting me with your coverage.\n\nLooking after you is the best part of my work. If there is ever anything I can do, or something in the mail you would like a second pair of eyes on, please call me. I am always glad to help.\n\nWith my best wishes to you and your family.',
      z: 'Estimado(a) {first}:\n\nNo lo digo lo suficiente: gracias por confiarme su cobertura.\n\nCuidar de usted es la mejor parte de mi trabajo. Si alguna vez puedo hacer algo por usted, o si recibe algo por correo que le gustaría revisar con alguien, por favor llámeme. Siempre es un gusto ayudarle.\n\nMis mejores deseos para usted y su familia.' },
    birthday: { n: 'Happy birthday', t: 'Dear {first},\n\nHappy birthday!\n\nI hope the day brings you good company, something sweet, and a year ahead with plenty to look forward to.\n\nThank you for letting me look after your coverage. If anything about it ever comes up, I am just a call away.',
      z: 'Estimado(a) {first}:\n\n¡Feliz cumpleaños!\n\nEspero que el día le traiga buena compañía, algo dulce y un año por delante lleno de cosas buenas.\n\nGracias por permitirme cuidar de su cobertura. Si alguna vez surge algo, estoy a una llamada de distancia.' },
    anniv: { n: 'Years with you', t: 'Dear {first},\n\nIt has been {years} since you became my client, and I wanted to mark it with a proper thank you.\n\nYour trust means a great deal to me. If anything has changed, or there is a question you have been meaning to ask, please call me any time.\n\nHere’s to the next one.',
      z: 'Estimado(a) {first}:\n\nYa hace {years} que usted es mi cliente, y quería celebrarlo dándole las gracias como es debido.\n\nSu confianza significa mucho para mí. Si algo ha cambiado, o si hay una pregunta que ha querido hacerme, por favor llámeme cuando guste.\n\n¡Que sean muchos más!' },
    left: { n: 'Their plan ended', t: 'Dear {first},\n\nI see that your {carrier} plan with me has ended. I hope your new coverage is working out well for you.\n\nIf something about it isn’t what you expected, or a question comes up, I’m glad to help. Call me any time; otherwise there is nothing you need to do.\n\nThank you for letting me look after your coverage.\n\nIf you would rather not hear from me again, let me know and I won’t write.',
      z: 'Estimado(a) {first}:\n\nVeo que su plan de {carrier} conmigo ha terminado. Espero que su nueva cobertura le esté funcionando bien.\n\nSi algo no es lo que esperaba, o si surge una pregunta, con gusto le ayudo. Llámeme cuando quiera; si no, no tiene que hacer nada.\n\nGracias por permitirme cuidar de su cobertura.\n\nSi prefiere que no le escriba más, dígamelo y no lo haré.' },
    stop: { n: 'Plan not offered again', t: 'Dear {first},\n\nThe plan you have through me isn’t being offered again, and I want to be sure you have coverage you are happy with.\n\nYou can still choose something new, but only until a certain date, and it takes a little time to go through your doctors and your prescriptions. So please don’t wait.\n\nCall me, and we will go over it together. There is no cost, and the choice is always yours.',
      z: 'Estimado(a) {first}:\n\nEl plan que usted tiene conmigo ya no se va a ofrecer, y quiero asegurarme de que tenga una cobertura con la que esté a gusto.\n\nTodavía puede elegir algo nuevo, pero solo hasta cierta fecha, y toma un poco de tiempo repasar sus médicos y sus medicamentos recetados. Por eso, por favor no espere.\n\nLlámeme y lo repasamos juntos. No tiene costo, y la decisión siempre es suya.' },
    own: { n: 'My own', t: 'Dear {first},\n\n',
      z: 'Estimado(a) {first}:\n\n' } };
  // z: the same in Spanish, for whoever has a label that says so ("Spanish", "Spanish speaker", "Habla español"). A letter reworded
  // in Spanish is kept beside the English one, under its key and "Es".
  const LETTER_KEYS = Object.keys(LETTERS).flatMap(k => [k, k + 'Es']);
  const letterOf = k => (/Es$/.test(k) ? LETTERS[k.slice(0, -2)].z : LETTERS[k].t);
  const spanish = g => Array.isArray(g) && g.some(x => /\b(spanish|espa[nñ]ol)/i.test(x));

  // ---- plans: a list of everybody on one a carrier doesn't offer again ----
  // A plan is 'Carrier: PRODUCT' as the statements write it; planName says it as people do.
  const PLAN_RE = /^[^:]{1,40}: .+$/, MEDICARE_ONE = ['Medicare Advantage', 'Part D (PDP)', 'Med Supp'];   // a person has one of each at a time
  const KEEP_CAPS = /^(AARP|HMO|PPO|PDP|SNP|DSNP|CSNP|ISNP|POS|PFFS|MSA|MA|MAPD|HD|GI|USA|II|III|IV|[A-Z]|\d\w*)$/;
  const planKey = (carrier, product) => (carrier && product ? cleanText(`${String(carrier).replace(/:/g, ' ')}: ${product}`, 80) : '');
  function planName(k) {
    const i = k.indexOf(': '), c = k.slice(0, i), head = c.split(' ')[0], said = k.slice(i + 2), line = /^(?:MED ADV|MED SUPP|PDP|DENTAL|VISION|HOSPITAL|LIFE|ANNUITY) +(?=\S)/i.exec(said);
    // a company's own list gives the line and the plan ("MED ADV HUMANA GOLD PLUS"): the plan says it all
    const plan = line ? said.slice(line[0].length) : said, up = plan.toUpperCase(), all = line && plan.length > 6 && (head.length > 3 && up.startsWith(head.toUpperCase()) || /^AARP\b/.test(up)) ? plan : said, rest = all.toUpperCase().startsWith(head.toUpperCase() + ' ') && all.length - head.length > 4 ? all.slice(head.length + 1) : all;
    return c + ' ' + (/[a-z]{2}/.test(rest) ? rest : rest.split(' ').map(w => (KEEP_CAPS.test(w.replace(/[()]/g, '')) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ')).replace(/\bMedadvantage\b/g, 'MedAdvantage');
  }
  // When a plan stops on December 31: from October the news is out, from December 8 to the end of February its members can
  // still join another (42 CFR 422.62(b)(1)), and a Medicare Advantage member can buy Medigap with no health questions until
  // 63 days after the end (section 1882(s)(3) of the Social Security Act). null the rest of the year.
  function planSeason(today) {
    const y = Number(today.slice(0, 4)), md = today.slice(5), before = md >= '10-01' && md <= '12-07', end = md >= '12-08' ? y : y - 1;
    if (!before && !(md >= '12-08' || md < '03-01')) return null;
    const last = before ? y : end;
    return { before, year: last + 1, ends: `${last}-12-31`, until: addDays(`${last + 1}-03-01`, -1), medigap: addDays(`${last}-12-31`, 63) };
  }
  const PLAN_MSG = { m: 'Hi {first}, the plan you have through me isn’t being offered again. You can still choose a new one, and I’d like to go over it with you before the date to do it passes. When is a good time for a call?',
    z: 'Hola, {first}. El plan que usted tiene conmigo ya no se va a ofrecer. Todavía puede elegir uno nuevo, y me gustaría repasarlo con usted antes de que pase la fecha. ¿Cuándo sería un buen momento para una llamada?' };

  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const arr = a => (Array.isArray(a) ? a : []);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const ms = d => Date.parse(d + 'T00:00:00Z');
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (d, n) => iso(ms(d) + n * DAY);
  const days = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
  const todayISO = () => { const d = new Date(); return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };   // the day here, not in UTC
  const validDate = s => typeof s === 'string' && DATE_RE.test(s) && !isNaN(ms(s)) && iso(ms(s)) === s;
  const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  // A letter keeps its paragraphs: lines tidied one by one, at most one empty line between them.
  const cleanLetter = s => String(s == null ? '' : s).replace(/\r\n?/g, '\n').split('\n').map(l => cleanText(l, LETTER_MAX)).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').split('\n').slice(0, LETTER_LINES).join('\n').slice(0, LETTER_MAX).trimEnd();
  const uniq = l => [...new Set(l)];
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  function need(cond, msg) { if (!cond) throw new Error(msg); }
  const joinOr = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' or ' + l[l.length - 1]);
  const short = d => MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3) + ' ' + Number(d.slice(8));
  const digits = p => (/^[2-9]\d{2}[2-9]\d{6}$/.test(p || '') ? p : '');
  // The day this many months before (the last day of a shorter month).
  function monthsBefore(d, n) {
    const m0 = Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 - n, y = Math.floor(m0 / 12), m = m0 % 12, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return iso(Date.UTC(y, m, Math.min(Number(d.slice(8)), last)));
  }

  // ---- the saved state, tidied ----
  // A label in the agent's words; the app's own is one spelling however it's typed.
  function cleanLabel(s) { const t = cleanText(s, LABEL_MAX).replace(/,/g, ''); return [NO_CALL, PASSED].find(x => x.toLowerCase() === t.toLowerCase()) || t; }
  const silent = p => !!p.x || p.g.includes(NO_CALL) || p.g.includes(PASSED);
  function labelList(l, max) {
    const out = [];
    for (const x of arr(l)) { const t = typeof x === 'string' ? cleanLabel(x) : ''; if (t && !out.some(y => y.toLowerCase() === t.toLowerCase())) out.push(t); }
    return out.slice(0, max);
  }
  // Rules: only what's set is kept. st: on | off | all; has / not: lines; car: carriers; q: months not in touch; yr: years
  // with you; pu: a premium that went up (premiums.js); lv: most likely to leave (keep.js); an: an annuity whose charges end (annuity.js); pl: the plans they are on ('Humana: HUMANA MEDADVANTAGE PPO'); tw: towns they live in ('Boulder, CO'); bm / pm: the month of the birthday / a plan's start; n: one | more policies; ph: yes | no; lab / nolab: labels.
  function sanitizeRules(r) {
    const o = {}; if (!isObj(r)) return o;
    const lines = l => LINE_KEYS.filter(k => arr(l).includes(k)), month = v => Number.isInteger(v) && v >= 1 && v <= 12;
    if (r.st === 'off' || r.st === 'all') o.st = r.st;
    const has = lines(r.has), not = lines(r.not).filter(k => !has.includes(k));
    if (has.length) o.has = has; if (not.length) o.not = not;
    const car = uniq(arr(r.car).filter(c => typeof c === 'string').map(c => cleanText(c, 60)).filter(Boolean)).slice(0, 12).sort(); if (car.length) o.car = car;
    const tw = uniq(arr(r.tw).filter(c => typeof c === 'string').map(c => cleanText(c, 60)).filter(c => /^.+, [A-Z]{2}$/.test(c))).slice(0, 12).sort(); if (tw.length) o.tw = tw;
    const pl = uniq(arr(r.pl).filter(c => typeof c === 'string').map(c => cleanText(c, 80)).filter(c => PLAN_RE.test(c))).slice(0, 40).sort(); if (pl.length) o.pl = pl;
    if (own(PRICED, String(r.pu))) o.pu = String(r.pu);
    if (own(LEAVING, String(r.lv))) o.lv = String(r.lv);
    if (own(CHARGES, String(r.an))) o.an = String(r.an);
    if (QUIET.includes(r.q)) o.q = r.q;
    if (own(YEARS, String(r.yr))) o.yr = String(r.yr);
    if (month(r.bm)) o.bm = r.bm; if (month(r.pm)) o.pm = r.pm;
    if (own(POLICIES, String(r.n))) o.n = r.n;
    if (own(PHONE, String(r.ph))) o.ph = r.ph;
    const lab = labelList(r.lab, 8).filter(x => x !== NO_CALL && x !== PASSED), nolab = labelList(r.nolab, 8).filter(x => x !== NO_CALL && x !== PASSED && !lab.includes(x));
    if (lab.length) o.lab = lab; if (nolab.length) o.nolab = nolab;
    return o;
  }
  function sanitizeEntry(e) {
    if (!isObj(e) || !own(OUTS, String(e.o)) || !validDate(e.d)) return null;
    const x = { d: e.d, o: e.o }, n = cleanText(e.n, NOTE_MAX); if (n) x.n = n;
    if (e.o === 'cb') x.on = validDate(e.on) && e.on >= e.d ? e.on : addDays(e.d, 7);
    return x;
  }
  function sanitizeWork(t) {
    const keep = []; if (!isObj(t)) return null;
    for (const k of Object.keys(t)) {
      if (!ID_RE.test(k)) continue;
      const l = arr(t[k]).map(sanitizeEntry).filter(Boolean); l.sort((a, b) => cmp(a.d, b.d));   // stable: same-day entries keep their order
      if (l.length) keep.push([k, l.slice(-MAX_LOG)]);
    }
    if (keep.length > MAX_WORKED) keep.sort((a, b) => cmp(b[1][b[1].length - 1].d, a[1][a[1].length - 1].d)).splice(MAX_WORKED);
    return keep.length ? Object.fromEntries(keep) : null;
  }
  function sanitizeList(l) {
    if (!isObj(l) || !LIST_RE.test(String(l.id))) return null;
    const o = { id: l.id, n: cleanText(l.n, NAME_MAX) || 'My list', r: sanitizeRules(l.r) }, m = cleanText(l.m, MSG_MAX), t = sanitizeWork(l.t), z = cleanText(l.z, MSG_MAX);
    if (m && m !== DEFAULT_MSG) o.m = m; if (z && z !== readyEs(m)) o.z = z; if (t) o.t = t;   // z: the text for a client labelled Spanish
    return o;
  }
  function sanitizeState(state) {
    const out = { l: [] }, seen = new Set(); if (!isObj(state)) return out;
    for (const x of arr(state.l)) { const l = sanitizeList(x); if (l && !seen.has(l.id) && out.l.length < MAX_LISTS) { seen.add(l.id); out.l.push(l); } }
    if (isObj(state.g)) {
      const g = {}; let n = 0;
      for (const k of Object.keys(state.g)) { if (!ID_RE.test(k) || n >= MAX_LABELLED) continue; const l = labelList(state.g[k], MAX_LABELS); if (l.length) { g[k] = l; n++; } }
      if (n) out.g = g;
    }
    if (isObj(state.w)) {
      const w = {}; for (const k of LETTER_KEYS) { const t = own(state.w, k) && typeof state.w[k] === 'string' ? cleanLetter(state.w[k]) : ''; if (t && t !== cleanLetter(letterOf(k))) w[k] = t; }
      if (Object.keys(w).length) out.w = w;
    }
    if (isObj(state.u)) {
      if (state.u.k === 'list') { const l = sanitizeList(state.u.l), i = Number(state.u.i); if (l && !seen.has(l.id)) out.u = { k: 'list', i: Number.isInteger(i) && i >= 0 ? i : 0, l }; }
      else if (state.u.k === 'work' && LIST_RE.test(String(state.u.id))) { const t = sanitizeWork(state.u.t); if (t) out.u = { k: 'work', id: state.u.id, t }; }
    }
    return out;
  }
  const isEmptyState = st => !isObj(st) || (!arr(st.l).length && !(isObj(st.g) && Object.keys(st.g).length) && !(isObj(st.w) && Object.keys(st.w).length) && !st.u);
  const freshId = taken => { let id; do { id = 'l' + Math.random().toString(36).slice(2, 10).padEnd(8, '0'); } while (taken.has(id)); return id; };

  /**
   * Apply one change from the agent (returns { state, id } with a new, tidied state; throws on bad input).
   *   save     {id?, n, r, m}        a new list, or one changed (its log stays)
   *   delete   {id}                  a list gone, with its log (kept until the next delete, for Undo)
   *   again    {id}                  the same list from the start: everyone to call again (the log is kept for Undo)
   *   undo     {}                    the last delete or start-again put back
   *   log      {id, c, o, n?, on?}   how it went with one client: o ok | no | cb (on: the day) | vm | na | tx; n: one short line
   *   person   {id, c, t}            Undo: one client's log on a list as it was (null: none)
   *   labels   {c, g}                a client's labels, all of them ([] for none)
   *   mailed   {id, cs, off?}        a letter sent today to these clients of a list; off takes today's back (Undo)
   *   letter   {k, m}                the words of a letter to print ('' puts the app's own back)
   */
  function applyAction(state, o, today) {
    today = validDate(today) ? today : todayISO();
    const st = sanitizeState(state);
    o = isObj(o) ? o : {};
    const action = String(o.action || ''), id = String(o.id || ''), at = st.l.findIndex(l => l.id === id), list = st.l[at], c = String(o.c || '');
    const person = () => need(ID_RE.test(c), 'pick a client on the list');
    if (action === 'save') {
      const n = cleanText(o.n, NAME_MAX); need(n, 'give the list a name');
      need(!st.l.some(l => l.id !== id && l.n.toLowerCase() === n.toLowerCase()), 'another list has that name');
      if (id) { need(list, 'that list is gone'); st.l[at] = sanitizeList({ id, n, r: o.r, m: o.m, z: o.z, t: list.t }); return { state: st, id }; }
      need(st.l.length < MAX_LISTS, `at most ${MAX_LISTS} lists`);
      const l = sanitizeList({ id: freshId(new Set(st.l.map(x => x.id))), n, r: o.r, m: o.m, z: o.z }); st.l.push(l);
      return { state: st, id: l.id };
    }
    if (action === 'labels') {
      person(); need(Array.isArray(o.g), 'labels are a list');
      const g = labelList(o.g, 99); need(g.length <= MAX_LABELS, `at most ${MAX_LABELS} labels on a client`);
      const all = st.g || {};
      // the same label in the same spelling, whichever client it was typed for first
      const known = uniq(Object.values(all).flat()), as = x => known.find(k => k.toLowerCase() === x.toLowerCase()) || x;
      if (g.length) { need(own(all, c) || Object.keys(all).length < MAX_LABELLED, 'too many clients with labels'); all[c] = g.map(as); } else delete all[c];
      if (Object.keys(all).length) st.g = all; else delete st.g;
      return { state: st, id: c };
    }
    if (action === 'letter') {
      const k = String(o.k || ''); need(LETTER_KEYS.includes(k), 'unknown letter');
      const w = Object.assign({}, st.w || {}), t = cleanLetter(o.m); if (t) w[k] = t; else delete w[k];
      st.w = w; return { state: sanitizeState(st), id: k };
    }
    if (action === 'undo') {
      need(st.u, 'nothing to undo');
      const u = st.u; delete st.u;
      if (u.k === 'list') { need(st.l.length < MAX_LISTS, `at most ${MAX_LISTS} lists`); st.l.splice(Math.min(u.i, st.l.length), 0, u.l); return { state: st, id: u.l.id }; }
      const l = st.l.find(x => x.id === u.id); need(l, 'that list is gone');
      l.t = Object.assign({}, u.t, l.t || {}); return { state: sanitizeState(st), id: l.id };
    }
    need(['delete', 'again', 'log', 'person', 'mailed'].includes(action), 'unknown action');
    need(list, 'that list is gone');
    if (action === 'delete') { st.l.splice(at, 1); st.u = { k: 'list', i: at, l: list }; return { state: st, id }; }
    if (action === 'again') { need(list.t, 'no one on it has been called yet'); st.u = { k: 'work', id, t: list.t }; delete list.t; return { state: st, id }; }
    if (action === 'mailed') {
      need(Array.isArray(o.cs) && o.cs.length && o.cs.length <= MAX_WORKED && o.cs.every(x => ID_RE.test(String(x))), 'pick who it went to');
      const t = list.t || {}, mine = e => e.o === 'lt' && e.d === today; let n = 0;
      for (const k of uniq(o.cs)) {
        const l = own(t, k) ? t[k] : [], at = l.map(mine).lastIndexOf(true);
        if (o.off) { if (at < 0) continue; l.splice(at, 1); if (l.length) t[k] = l; else delete t[k]; n++; }
        else if (at < 0) { need(own(t, k) || Object.keys(t).length < MAX_WORKED, `at most ${MAX_WORKED} clients on a list`); t[k] = l.concat({ d: today, o: 'lt' }); n++; }
      }
      list.t = t; return { state: sanitizeState(st), id, n };
    }
    person();
    const t = list.t || {};
    if (action === 'person') { const l = arr(o.t).map(sanitizeEntry).filter(Boolean); if (l.length) t[c] = l; else delete t[c]; }
    else {
      const how = String(o.o || ''); need(own(OUTS, how), 'pick how it went');
      const e = { d: today, o: how }, n = cleanText(o.n, NOTE_MAX); if (n) e.n = n;
      if (how === 'cb') { need(validDate(o.on) && o.on >= today && o.on <= addDays(today, 366), 'pick a day from today on'); e.on = o.on; }
      need(own(t, c) || Object.keys(t).length < MAX_WORKED, `at most ${MAX_WORKED} clients on a list`);
      t[c] = (own(t, c) ? t[c] : []).concat(e);
    }
    list.t = t;
    return { state: sanitizeState(st), id };
  }

  /** The last time each client was spoken to, texted or written to from any list: { <client id>: { d, v } } (touch.js counts it). */
  function contacts(state) {
    const out = {};
    for (const l of sanitizeState(state).l) for (const [c, t] of Object.entries(l.t || {})) for (const e of t) {
      const v = e.o === 'tx' ? 'text' : e.o === 'lt' ? 'letter' : DONE.includes(e.o) || e.o === 'cb' ? 'call' : ''; if (v && (!own(out, c) || e.d >= out[c].d)) out[c] = { d: e.d, v };
    }
    return out;
  }

  // ---- where they live ----
  /** A kept address ("12 Oak St, Boulder, CO 80301") as { town: 'Boulder, CO', st: 'CO', zip: '80301' }, or null. */
  function placeOf(a) { const m = /, ([^,]+), ([A-Z]{2}) (\d{5})(?:-\d{4})?$/.exec(String(a || '')); return m ? { town: `${m[1].trim()}, ${m[2]}`, st: m[2], zip: m[3] } : null; }
  /** The clients in force who live near this one: [{ p, zip: in the same ZIP code }], those first, the longest not in touch first. */
  function near(people, p) {
    const w = placeOf(p.a), out = []; if (!w) return out;
    for (const x of people) { if (x.id === p.id || !x.on || silent(x)) continue; const v = placeOf(x.a); if (v && (v.zip === w.zip || v.town.toLowerCase() === w.town.toLowerCase())) out.push({ p: x, zip: v.zip === w.zip }); }
    return out.sort((a, b) => b.zip - a.zip || cmp(a.p.u || '', b.p.u || '') || b.p.y - a.p.y || cmp(a.p.name, b.p.name));
  }

  /**
   * The states that matter to an agent: where the clients in force live (by the addresses kept) and where a license is held.
   * people: [{ on, a, name, client, y }]; dated: ready.js's licenses [{ kind: 'license', state, expires, status }].
   * { rows: [{ st, n, people, lic, ok, soon }], on, addr, held, missing }: lic is the license that runs longest, ok: it is good
   * today (no date kept counts as good). Those with clients and no good license first, then by how many live there.
   */
  function states(people, dated, today) {
    const M = new Map(), row = st => { if (!M.has(st)) M.set(st, { st, n: 0, people: [], lic: null, ok: false, soon: false }); return M.get(st); }, end = x => x.expires || '9999-12-31';
    const on = people.filter(p => p.on && !p.x && !(p.g || []).includes(PASSED)); let addr = 0;   // one who asked for no calls still lives somewhere
    for (const p of on) { const w = placeOf(p.a); if (w) { addr++; const r = row(w.st); r.n++; r.people.push(p); } }
    for (const x of dated || []) if (x.kind === 'license' && x.state) { const r = row(x.state); if (!r.lic || end(x) > end(r.lic)) r.lic = x; }
    for (const r of M.values()) { r.ok = !!r.lic && end(r.lic) >= today; r.soon = r.ok && r.lic.status === 'soon'; r.people.sort((a, b) => (b.y || 0) - (a.y || 0) || cmp(a.name, b.name)); }
    const rows = [...M.values()].sort((a, b) => (b.n > 0 && !b.ok) - (a.n > 0 && !a.ok) || b.n - a.n || cmp(a.st, b.st));
    return { rows, on: on.length, addr, held: rows.filter(r => r.ok).length, missing: rows.filter(r => r.n && !r.ok) };
  }

  // ---- who fits ----
  /**
   * Does this person fit these rules? p: { on (a policy in force), l: [line keys], c: [carriers], k: [plans], n: policies, s: since, u: last
   * in touch, pm: [months], b: 'MM-DD', p: phone, g: [labels] }. For someone who left, the lines and carriers are the ones
   * they had. What isn't known never fits: no birthday kept is not "a birthday in May".
   */
  function fits(p, r, today) {
    const st = r.st || 'on', any = (want, got) => want.some(x => got.includes(x));
    if (silent(p) || (st === 'on' && !p.on) || (st === 'off' && p.on)) return false;
    if (r.has && !any(r.has, p.l)) return false;
    if (r.not && any(r.not, p.l)) return false;
    if (r.car && !any(r.car, p.c)) return false;
    if (r.pl && !any(r.pl, p.k || [])) return false;
    if (r.tw) { const w = placeOf(p.a); if (!w || !r.tw.some(x => x.toLowerCase() === w.town.toLowerCase())) return false; }
    if (r.lv && !(p.lv <= (r.lv === 'ten' ? 10 : 25))) return false;
    if (r.an && !(p.an && ms(p.an) - ms(today) <= { over: 0, half: 183, year: 365 }[r.an] * 864e5)) return false;
    if (r.pu) { const x = p.pu; if (!x || x.d < monthsBefore(today, r.pu === 'new' ? 3 : 12) || r.pu === 'big' && x.p < 10) return false; }
    if (r.q && p.u && p.u > monthsBefore(today, r.q)) return false;
    if (r.yr) { if (!p.s) return false; if (r.yr === 'new' ? p.s <= monthsBefore(today, 12) : p.s > monthsBefore(today, 12 * Number(r.yr))) return false; }
    if (r.bm && (!p.b || Number(p.b.slice(0, 2)) !== r.bm)) return false;
    if (r.pm && !p.pm.includes(r.pm)) return false;
    if (r.n && (r.n === 'one' ? p.n !== 1 : p.n < 2)) return false;
    if (r.ph && (r.ph === 'yes') !== !!p.p) return false;
    const low = p.g.map(x => x.toLowerCase());
    if (r.lab && !any(r.lab.map(x => x.toLowerCase()), low)) return false;
    if (r.nolab && any(r.nolab.map(x => x.toLowerCase()), low)) return false;
    return true;
  }
  /** Left a Medicare Advantage or Part D plan: only a call they asked for. */
  const askedOnly = p => !p.on && (p.l.includes('ma') || p.l.includes('pdp'));

  /** The rules in words: "Have Medicare Advantage or Part D, no dental or vision, not in touch for 12 months". */
  function describe(r) {
    r = sanitizeRules(r);
    const off = r.st === 'off', w = k => LINES[k][1], out = [];
    if (r.has) out.push(`${off ? 'had' : 'have'} ${joinOr(r.has.map(w))}`);
    if (r.not) out.push(`${off ? 'never had' : 'no'} ${joinOr(r.not.map(w))}`);
    if (r.car) out.push(`with ${joinOr(r.car)}`);
    if (r.pl) out.push(`${off ? 'were on' : 'on'} ${joinOr(r.pl.map(planName))}`);
    if (r.tw) out.push(`living in ${joinOr(r.tw.map(x => x.split(',')[0]))}`);
    if (r.n) out.push(r.n === 'one' ? 'only one policy' : 'two or more policies');
    if (r.lv) out.push(`most likely to leave, the first ${r.lv === 'ten' ? 10 : 25}`);
    if (r.an) out.push(`annuity charges ${{ over: 'over', half: 'over or ending within 6 months', year: 'over or ending within a year' }[r.an]}`);
    if (r.pu) out.push(`premium up ${{ new: 'in the last 3 months', year: 'in the last year', big: '10% or more in the last year' }[r.pu]}`);
    if (r.q) out.push(`not in touch for ${r.q} months`);
    if (r.yr) out.push(r.yr === 'new' ? 'with you less than a year' : `with you ${r.yr === '1' ? 'a year' : r.yr + ' years'} or more`);
    if (r.bm) out.push(`birthday in ${MONTHS[r.bm - 1]}`);
    if (r.pm) out.push(`a plan that started in ${MONTHS[r.pm - 1]}`);
    if (r.lab) out.push(`labelled ${joinOr(r.lab)}`);
    if (r.nolab) out.push(`not labelled ${joinOr(r.nolab)}`);
    if (r.ph) out.push(r.ph === 'yes' ? 'with a phone number' : 'no phone number yet');
    const who = off ? 'Clients who left' : r.st === 'all' ? 'Clients, and those who left' : '';
    if (!out.length) return who || 'Every client with a policy in force';
    const s = (who ? who + ': ' : '') + out.join(', ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /**
   * Where everyone on a list stands. people: the page's people; returns { rows, call, wait, done, no_phone, asked } with rows in
   * the order to call: call backs due, then the ones to call again, then the rest by what they pay a year; then the ones
   * waiting for their day, then the ones done with, the latest first.
   */
  function work(list, people, today) {
    const t = list.t || {}, rows = [];
    for (const p of people) {
      const log = own(t, p.id) ? t[p.id] : [], e = log[log.length - 1] || null;
      if (!e && !fits(p, list.r, today)) continue;
      let status = 'call', due = null;
      if (e) {
        if (DONE.includes(e.o) || (e.o === 'lt' && askedOnly(p))) status = 'done';
        else if (silent(p)) continue;
        else { due = e.o === 'cb' ? e.on : addDays(e.d, WAIT[e.o]); status = due <= today ? 'call' : 'wait'; }
      }
      rows.push({ p, status, due, last: e, log, tries: log.filter(x => own(WAIT, x.o)).length, back: !!e && e.o === 'cb' });
    }
    const R = { call: 0, wait: 1, done: 2 }, k = r => (r.back ? 0 : r.last ? 1 : 2);
    rows.sort((a, b) => R[a.status] - R[b.status]
      || (a.status === 'done' ? cmp(b.last.d, a.last.d) : a.status === 'wait' ? cmp(a.due, b.due) : k(a) - k(b) || cmp(a.due || '', b.due || ''))
      || b.p.y - a.p.y || cmp(a.p.name, b.p.name));
    const n = s => rows.filter(r => r.status === s).length;
    return { rows, call: n('call'), wait: n('wait'), done: n('done'), no_phone: rows.filter(r => r.status === 'call' && !r.p.p).length, asked: rows.filter(r => r.status !== 'done' && askedOnly(r.p)).length };
  }
  /** One line on where a client stands on a list. */
  function say(r, today) {
    const e = r.last, note = e && e.n ? `: ${e.n}` : ''; if (!e) return '';
    if (e.o === 'cb') return `Call back ${r.due < today ? `was due ${short(r.due)}` : r.due === today ? 'today' : short(r.due)}${note}`;
    if (r.status === 'done') return `${OUTS[e.o]} ${short(e.d)}${note}`;
    return `${OUTS[e.o]} ${short(e.d)}, ${r.status === 'wait' ? `call again ${days(today, r.due) === 1 ? 'tomorrow' : short(r.due)}` : 'call again now'}${note}`;
  }

  // ---- the text to send ----
  // The words a list sends this person: for a client labelled Spanish the list's own Spanish text, else the ready-made one. Only
  // an agent's own words with no Spanish beside them stay as they are.
  const readyEs = m => { const s = !m || m === DEFAULT_MSG ? null : STARTERS.find(x => x.m === m); return !m || m === DEFAULT_MSG ? DEFAULT_ES : s ? s.z : ''; };
  const wordsOf = (l, p) => { const o = isObj(l) ? l : { m: l }; return (p.es && (o.z || readyEs(o.m))) || o.m || DEFAULT_MSG; };
  const fillMsg = (l, p) => wordsOf(l, p).replace(/\{first\}/gi, p.f || (p.es ? '' : 'there')).replace(/\{name\}/gi, p.name || '').replace(p.es ? /, (?=[.!])/g : /^$/, '').replace(/\s+/g, ' ').trim();
  /** A letter's words for one person: { f, name, c: [carriers], yrs: 'five years' }. What isn't known reads right without it. */
  const yearsEs = s => String(s || 'un tiempo').replace(/^a year$/, 'un año').replace(/^1 years?$/, 'un año').replace(/ years$/, ' años');
  const fillLetter = (text, p) => (p.es ? cleanLetter(text).replace(/\{years\}/gi, yearsEs(p.yrs)).replace(p.c && p.c[0] ? /^$/ : / de \{carrier\}/gi, '') : cleanLetter(text)).replace(/\{first\}/gi, p.f || (p.es ? 'cliente' : 'friend')).replace(/\{name\}/gi, p.name || p.f || 'friend').replace(/\{carrier\} ?/gi, p.c && p.c[0] ? p.c[0] + ' ' : '').replace(/\{years\}/gi, p.yrs || 'some time');
  const telOf = p => (digits(p.p) ? 'tel:+1' + p.p : '');
  const smsOf = (l, p) => (digits(p.p) ? `sms:+1${p.p}?&body=${encodeURIComponent(fillMsg(l, p))}` : '');
  const fmtPhone = p => (digits(p) ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : '');

  // ---- lists to start from: only the ones someone in this book fits are offered ----
  // w: only between these days of the year (month and day; it may run over New Year). A wish asks for nothing and names no
  // plan, so it isn't marketing; there is none for the January to March enrollment period, which can't be advertised
  // (42 CFR 422.2263).
  const inWindow = (w, today) => { const d = today.slice(5); return !w || (w[0] <= w[1] ? d >= w[0] && d <= w[1] : d >= w[0] || d <= w[1]); };
  const STARTERS = [
    { n: 'Happy New Year', w: ['12-26', '01-15'], r: { ph: 'yes' }, m: 'Happy New Year, {first}! I hope it’s a healthy and happy one. Thank you for letting me look after your coverage. If you ever need anything, just call.',
      z: '¡Feliz Año Nuevo, {first}! Le deseo un año lleno de salud y felicidad. Gracias por permitirme cuidar de su cobertura. Si alguna vez necesita algo, solo llámeme.' },
    { n: 'Happy holidays', w: ['12-10', '12-25'], r: { ph: 'yes' }, m: 'Happy holidays, {first}! Thank you for letting me look after your coverage this year. I hope you have a wonderful time with the people you love.',
      z: '¡Felices fiestas, {first}! Gracias por permitirme cuidar de su cobertura este año. Que pase días muy bonitos con sus seres queridos.' },
    { n: 'Happy Thanksgiving', w: ['11-18', '11-28'], r: { ph: 'yes' }, m: 'Happy Thanksgiving, {first}! I’m thankful for clients like you. I hope you have a wonderful day.',
      z: '¡Feliz Día de Acción de Gracias, {first}! Doy gracias por clientes como usted. Que tenga un día maravilloso.' },
    { n: 'Most likely to leave', r: { lv: 'all' }, m: 'Hi {first}, I’m checking in to see how your plan is working for you. Any trouble with a doctor, a pharmacy or a bill, call me first and I’ll help.',
      z: 'Hola, {first}. Le escribo para saber cómo le va con su plan. Si tiene algún problema con un médico, una farmacia o una factura, llámeme a mí primero y le ayudo.' },
    { n: 'Premium just went up', r: { pu: 'new' }, m: 'Hi {first}, I saw that the price of your plan went up. I’d like to check whether you could pay less for the same coverage. When is a good time for a quick call?',
      z: 'Hola, {first}. Vi que subió el precio de su plan. Me gustaría revisar si puede pagar menos por la misma cobertura. ¿Cuándo sería un buen momento para una llamada corta?' },
    { n: 'Annuity charges ending', r: { an: 'year' }, m: 'Hi {first}, the withdrawal charges on your annuity are ending. I’d like to go over your choices with you before then. When is a good time for a quick call?',
      z: 'Hola, {first}. Los cargos por retiro de su anualidad están por terminar. Me gustaría revisar con usted sus opciones antes de esa fecha. ¿Cuándo sería un buen momento para una llamada corta?' },
    { n: 'Medicare, no dental or vision', r: { has: ['ma', 'pdp', 'ms'], not: ['dv'] }, m: 'Hi {first}, I was looking over your coverage and wanted to ask you about dental and vision. When is a good time for a quick call?',
      z: 'Hola, {first}. Estaba revisando su cobertura y quería preguntarle sobre el seguro dental y de la vista. ¿Cuándo sería un buen momento para una llamada corta?' },
    { n: 'Not heard from in a year', r: { q: 12 }, m: 'Hi {first}, it’s been a while, so I wanted to check in. How are you doing? If anything has changed, I’m here to help.',
      z: 'Hola, {first}. Ha pasado un tiempo y quería saber cómo está. Si algo ha cambiado, estoy aquí para ayudarle.' },
    { n: 'Medicare, no life cover', r: { has: ['ma', 'pdp', 'ms'], not: ['life'] }, m: 'Hi {first}, I was looking over your coverage and had a question about final expenses. When is a good time for a quick call?',
      z: 'Hola, {first}. Estaba revisando su cobertura y tenía una pregunta sobre los gastos finales. ¿Cuándo sería un buen momento para una llamada corta?' },
    { n: 'Medicare Supplement, no Part D', r: { has: ['ms'], not: ['pdp', 'ma'] }, m: 'Hi {first}, I’d like to make sure your prescriptions are taken care of. When is a good time for a quick call?',
      z: 'Hola, {first}. Me gustaría asegurarme de que sus medicamentos recetados estén cubiertos. ¿Cuándo sería un buen momento para una llamada corta?' },
    { n: 'With you 5 years or more', r: { yr: '5' }, m: 'Hi {first}, thank you for trusting me with your coverage all these years. If I can ever help you or someone you know, just call.',
      z: 'Hola, {first}. Gracias por confiarme su cobertura todos estos años. Si alguna vez puedo ayudarle a usted o a alguien que conozca, solo llámeme.' },
    { n: 'One policy, room for more', r: { n: 'one' }, m: '' },
    { n: 'Phone number missing', r: { ph: 'no' }, m: '' },
  ];

  /**
   * The page's data. state: the saved lists. pols: the book's policies (aggregate's lifecycle rows). opts: { today, touch (the
   * built Keep in touch section: every client in force, their number, birthday and last touch), touchState (its saved log, for
   * the ones who left), clientId, plainName, firstName (touch.js) }.
   *   people    everyone on the statements: in force or not, coded id and what the rules need
   *   lists     the saved ones; agenda: rows for agenda.js (call backs); labels: each one and how many clients have it
   */
  function buildLists(state, pols, opts) {
    opts = opts || {};
    const today = validDate(opts.today) ? opts.today : todayISO(), st = sanitizeState(state), T = opts.touch || {}, G = st.g || {};
    const saved = isObj(opts.touchState) && isObj(opts.touchState.c) ? opts.touchState.c : {}, called = contacts(st), reach = T.reach || {}, risen = opts.risen || {}, leave = opts.leave || {}, charges = opts.charges || {};
    const by = new Map();
    for (const p of arr(pols)) {
      if (!p || !p.client) continue;
      const c = by.get(p.client) || { lines: new Set(), car: new Set(), n: 0, first: null, last: null, starts: [], all: [] }, start = p.zero ? p.begins : p.before ? '0000-01-01' : p.firstAdvance || p.firstResidual || null;
      if (KEY_OF[p.family]) c.lines.add(KEY_OF[p.family]); if (p.carrier) c.car.add(p.carrier); c.n++; c.all.push({ p, d: start || '' }); if (p.passed) c.x = true;
      if (p.firstAdvance) { c.starts.push(p); if (!c.first || p.firstAdvance < c.first) c.first = p.firstAdvance; if (!c.last || p.firstAdvance > c.last) c.last = p.firstAdvance; }
      if (start && (!c.any || start < c.any)) c.any = start;
      by.set(p.client, c);
    }
    const live = new Map(arr(T.clients).map(c => [c.client, c])), people = [];
    // the months this client's plans started in (an anniversary to talk before): the ones in force, or for someone who left, all
    const months = (c, on) => uniq(c.starts.filter(p => !on || !(p.hasChargeback || p.loss_type || p.status === 'No')).map(p => Number(p.firstAdvance.slice(5, 7)))).sort((a, b) => a - b);
    // the plans they are on, or for someone who left, were on last: of the Medicare plans only the newest of each kind, so a
    // client already on a new one isn't called about the old one while it is still being paid
    const plansOf = (c, on) => {
      const l = c.all.filter(x => !on || !(x.p.hasChargeback || x.p.loss_type || x.p.status === 'No')), top = {};
      for (const x of l) if (MEDICARE_ONE.includes(x.p.family) && (!top[x.p.family] || x.d >= top[x.p.family].d)) top[x.p.family] = x;
      return uniq(l.filter(x => !top[x.p.family] || top[x.p.family] === x).map(x => planKey(x.p.carrier, x.p.product)).filter(Boolean)).sort();
    };
    const lineOfPlan = {}; for (const c of by.values()) for (const x of c.all) lineOfPlan[planKey(x.p.carrier, x.p.product)] = KEY_OF[x.p.family] || '';
    for (const [client, c] of by) {
      const k = live.get(client), id = k ? k.id : opts.clientId(client), rec = isObj(saved[id]) ? saved[id] : {}, r = own(reach, client) ? reach[client] : null;
      let u = k ? k.last_touch : c.last;
      if (!k) {
        for (const e of arr(rec.t)) if (isObj(e) && e.v !== 'skip' && validDate(e.d) && e.d <= today && (!u || e.d > u)) u = e.d;
        if (own(called, id) && (!u || called[id].d > u)) u = called[id].d;
      }
      people.push({ ...(spanish(G[id]) ? { es: true } : {}), id, client, name: k ? k.name : opts.plainName(client), f: k ? k.first : (typeof rec.g === 'string' && rec.g) || opts.firstName(client), on: !!k,
        l: k ? LINE_KEYS.filter(x => k.lines.includes(LINES[x][0])) : LINE_KEYS.filter(x => c.lines.has(x)), c: k ? k.carriers : [...c.car].sort(), n: k ? k.policies : c.n, k: plansOf(c, !!k),
        y: k ? k.residual_year : 0, s: k ? k.since : c.first && c.first <= c.any ? c.first : null, u: u || null, pm: months(c, !!k),
        b: (k ? k.b : typeof rec.b === 'string' && /^\d\d-\d\d$/.test(rec.b) ? rec.b : null) || null, p: r ? r.phone : null, a: (k ? k.addr : typeof rec.a === 'string' ? rec.a : null) || null, g: own(G, id) ? G[id] : [], ...(c.x ? { x: 1 } : {}), ...(own(risen, client) ? { pu: risen[client] } : {}), ...(own(leave, client) ? { lv: leave[client] } : {}), ...(own(charges, client) ? { an: charges[client] } : {}) });
    }
    people.sort((a, b) => cmp(a.name, b.name));
    const count = {}; for (const p of people) for (const g of p.g) count[g] = (count[g] || 0) + 1;
    const labels = Object.keys(count).sort((a, b) => cmp(a.toLowerCase(), b.toLowerCase())).map(g => ({ g, n: count[g] }));
    // the towns the clients in force live in, the most first; one spelling each
    const tn = new Map(); for (const p of people) { const w = p.on && placeOf(p.a); if (!w) continue; const k = w.town.toLowerCase(), t = tn.get(k) || { t: w.town, n: 0 }; t.n++; tn.set(k, t); }
    const towns = [...tn.values()].sort((a, b) => b.n - a.n || cmp(a.t, b.t));
    // the plans, the most clients first: { k, n, l: the line }
    const pn = {}; for (const p of people) if (p.on && !silent(p)) for (const k of p.k) pn[k] = (pn[k] || 0) + 1;
    const plans = Object.keys(pn).map(k => ({ k, n: pn[k], l: lineOfPlan[k] || '' })).sort((a, b) => b.n - a.n || cmp(a.k, b.k));
    const agenda = [];
    for (const l of st.l) for (const r of work(l, people, today).rows)
      if (r.back && r.status !== 'done') agenda.push({ ref: `${l.id}${r.p.id}`, date: r.due, title: `Call ${r.p.name} back`, detail: r.last.n ? `${l.n}: ${r.last.n}` : l.n, src: `${l.id}:${r.p.id}` });
    return { today, people, lists: st.l, labels, towns, plans, agenda, letters: st.w || {}, no_call: people.filter(silent).map(p => p.client),
      starters: STARTERS.filter(s => inWindow(s.w, today)).map(s => Object.assign({ count: people.filter(p => fits(p, s.r, today)).length }, s)).filter(s => s.count > 0),
      carriers: uniq(people.flatMap(p => p.c)).sort() };
  }

  /**
   * The clients who have passed away: labelled so, or a policy of theirs marked so on Retention (lapses.js, its newest entry).
   * The money they paid and still pay stays everywhere; nobody is asked to call, write to or congratulate them.
   */
  function passedAway(state, lapses, pols, clientId, policyId) {
    const G = isObj(state) && isObj(state.g) ? state.g : {}, L = isObj(lapses) && isObj(lapses.p) ? lapses.p : {}, out = new Set(), seen = new Map();
    for (const p of pols || []) { if (!p || !p.client || out.has(p.client)) continue;
      if (!seen.has(p.client)) { const id = clientId(p.client); seen.set(p.client, own(G, id) && arr(G[id]).includes(PASSED)); }
      const id = p.policy ? policyId(p.client, p.policy) : '', log = id && own(L, id) ? arr(L[id]) : [], e = log[log.length - 1];
      if (seen.get(p.client) || (e && e.o === 'gone' && e.r === 'died')) out.add(p.client); }
    return out;
  }

  return { passedAway, silent, PASSED, buildLists, applyAction, sanitizeState, sanitizeRules, isEmptyState, contacts, fits, planKey, planName, planSeason, PLAN_MSG, placeOf, near, states, work, say, describe, askedOnly, fillMsg, readyEs, spanish, fillLetter, letterOf, cleanLetter, telOf, smsOf, fmtPhone, monthsBefore,
    LINES, LINE_KEYS, STATUS, QUIET, PRICED, LEAVING, CHARGES, YEARS, POLICIES, PHONE, OUTS, DONE, WAIT, STARTERS, DEFAULT_MSG, DEFAULT_ES, NO_CALL, MONTHS, LETTERS, LETTER_MAX, LETTER_LINES, NAME_MAX, MSG_MAX, NOTE_MAX, LABEL_MAX, MAX_LABELS, MAX_LISTS };
});
