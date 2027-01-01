'use strict';
// ---- Leads: the people in a mail, a message, a list or a photo of a card, for Prospects --------------------------
// The same file in Roost and HiStak, loaded when leads are first read. It works on this device: what's pasted or picked
// isn't sent anywhere; only the prospects the agent then adds are saved.
//
//   read(text) -> { leads: [{ name, phone, src, via, line, note, dnc }], private: true when something was left out }
//
// Three shapes, tried in this order:
//   a list    a header line naming its columns (CSV, tabs, semicolons), one person a line
//   a form    "Name: … Phone: …", as lead companies and web forms mail them, one person or several after each other
//   words     "Hi, this is Mary Sample, call me at …", a signature, a business card, or a name and number a line
// name: first name first, "" when none could be read (the agent types it); phone: 10 digits or "".
// Never kept: a date of birth or age, Medicare and Social Security numbers, anything about health or money.

(function (root) {
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, ' ').replace(/[\u00a0\u202f\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 200).trim();
const letters = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');

// ---- what a column or a label means ----
const FIELDS = {
  name: ['name', 'full name', 'contact name', 'lead name', 'client name', 'customer name', 'prospect name', 'your name', 'prospect', 'contact', 'lead', 'consumer name', 'insured name', 'name of insured', 'customer', 'client'],
  first: ['first name', 'first', 'fname', 'given name', 'firstname', 'name first'],
  last: ['last name', 'last', 'lname', 'surname', 'family name', 'lastname', 'name last'],
  phone: ['phone', 'phone number', 'cell', 'cell phone', 'mobile', 'mobile phone', 'mobile number', 'cell number', 'primary phone', 'telephone', 'telephone number', 'tel', 'contact number', 'contact phone', 'best phone',
    'best number', 'best phone number', 'your phone', 'phone 1', 'phone1', 'day phone', 'daytime phone', 'home phone', 'home', 'evening phone', 'phone 2', 'phone2', 'alternate phone', 'work phone', 'number', 'callback number', 'phone no', 'ph', 'm', 'c', 't', 'p'],
  email: ['email', 'e-mail', 'email address', 'your email', 'mail'],
  street: ['address', 'street', 'street address', 'address 1', 'mailing address', 'home address'],
  city: ['city', 'town'], state: ['state', 'st'], zip: ['zip', 'zip code', 'zipcode', 'postal code', 'postal'],
  line: ['interested in', 'interest', 'interests', 'product', 'products', 'coverage', 'coverage type', 'type of coverage', 'plan type', 'insurance type', 'type of insurance', 'looking for', 'product interest', 'line', 'line of business', 'service', 'subject', 'regarding', 're'],
  via: ['source', 'lead source', 'campaign', 'campaign name', 'vendor', 'lead type', 'event', 'event name', 'referred by', 'referral', 'how did you hear about us', 'how did you hear', 'came from', 'where from', 'website', 'page', 'form name', 'ad name'],
  when: ['best time to call', 'best time', 'best time to reach you', 'best time to contact', 'preferred time', 'time to call', 'call time', 'best day to call', 'when to call'],
  has: ['current carrier', 'current plan', 'current insurance', 'current coverage', 'current company', 'carrier', 'insurance company'],
  note: ['comments', 'comment', 'message', 'notes', 'note', 'question', 'questions', 'additional info', 'additional information', 'details', 'your message', 'remarks'],
  dnc: ['do not call', 'dnc', 'dnc status', 'on dnc', 'federal dnc', 'do not contact'],
  private: ['dob', 'date of birth', 'birth date', 'birthdate', 'birthday', 'born', 'age', 'medicare number', 'medicare no', 'medicare id', 'mbi', 'medicare claim number', 'ssn', 'social security', 'social security number', 'gender', 'sex',
    'health', 'health conditions', 'conditions', 'medical conditions', 'medications', 'medication', 'prescriptions', 'prescription drugs', 'drugs', 'doctors', 'doctor', 'height', 'weight', 'tobacco', 'smoker', 'tobacco use', 'income', 'household income',
    'marital status', 'medicaid', 'medicaid number', 'part a date', 'part b date', 'bank', 'account number', 'routing number', 'credit card'] };
const MEANS = new Map();
for (const f of Object.keys(FIELDS)) for (const w of FIELDS[f]) if (!MEANS.has(letters(w))) MEANS.set(letters(w), f);
// "Phone Number*", "Your Name (required)", "lead_phone", "Phone #"
function means(label) {
  const s = String(label).replace(/\((?:required|optional)[^)]*\)|[*#?]/gi, ' ').replace(/_/g, ' ');
  return MEANS.get(letters(s)) || MEANS.get(letters(s.replace(/^\s*(?:lead|contact|customer|client|prospect|your|the|applicant)\s+/i, ''))) || '';
}
const LOOSE = Object.values(FIELDS).flat().filter(w => letters(w).length > 2).sort((a, b) => b.length - a.length).map(w => w.replace(/[-\s]+/g, '[-\\s]*'));
// a label in the middle of a line: "First Name: Mary Last Name: Sample"
const INNER = new RegExp(`[\\s,;|]+(?=(?:${LOOSE.join('|')})\\s*(?:\\((?:required|optional)\\)|[*#])?\\s*:)`, 'gi');

// ---- phone numbers ----
const PHONE = /(?<![\d$#.\-])(?:\+?1[\s.\-]*)?(?:\(\s*[2-9]\d{2}\s*\)|[2-9]\d{2})[\s.\-\u2010-\u2013/]*[2-9]\d{2}[\s.\-\u2010-\u2013]*\d{4}(?![\d%]|[.\-]\d)/g;
const digits = s => { let d = String(s).replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : ''; };
const phones = s => (String(s).match(PHONE) || []).map(x => ({ raw: x, d: digits(x) })).filter(x => x.d);

// ---- names ----
const TITLES = /^(?:mr|mrs|ms|miss|dr|prof|rev|sir|madam)\.?\s+/i;
const NOT_NAME = new Set(('a an and are as at be best by call called calling can cell co company contact corp date day dear direct email fax for form friday from front get group have hello help hey hi home i in inc info insurance interested is it lead llc '
  + 'leads line mail medicare message mobile monday my name new number office on or page part phone plan please policy quote re regards request respectfully saturday sent service sincerely sunday supplement text thank thanks the this thursday to today '
  + 'tuesday us web website wednesday with work you your agency agent advantage associates broker center financial health life services solutions street ave avenue road drive lane suite blvd north south east west manager director president owner '
  + 'sales senior specialist licensed january february march april may june july august september october november december am pm list prospects clients customer customers event seminar new unknown none').split(' '));
const MAYBE = new Set(['may', 'april', 'june', 'august', 'west', 'north', 'lane', 'day', 'page', 'street', 'best']);   // a word like these can still be one of a name's words
const WORD = /^[A-Z\u00c0-\u00de][A-Za-z\u00c0-\u024f'\u2019-]*\.?$/;
function cap(w) {
  return w.toLowerCase().replace(/(^|[-'\u2019])([a-z\u00e0-\u00ff])/g, (m, a, b) => a + b.toUpperCase()).replace(/^Mc([a-z])/, (m, a) => 'Mc' + a.toUpperCase()).replace(/(['\u2019])S$/, '$1s');
}
// "SAMPLE, MARY A" and "mary sample" as "Mary A Sample"; one written with care stays as it is
function nameOf(s) {
  let t = clean(s, 90).replace(/["()\[\]*|]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.;:\u2013-]+|[\s,;:\u2013-]+$/g, '').trim();
  const c = t.match(/^([^,]+),\s*([^,]+)$/);
  if (c && !/^(?:jr|sr|ii|iii|iv|md|do|phd|rn|esq|cpa)\.?$/i.test(c[2])) t = `${c[2]} ${c[1]}`;
  t = t.replace(TITLES, '').replace(/[^A-Za-z\u00c0-\u024f'\u2019.\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/[A-Za-z\u00c0-\u024f]{2}/.test(t)) return '';
  if (t === t.toUpperCase() || t === t.toLowerCase()) t = t.split(' ').map(w => /^(?:ii|iii|iv)$/i.test(w) ? w.toUpperCase() : cap(w)).join(' ');
  return t.slice(0, 60).trim();
}
// two to four words that could be someone's name, and nothing else
function isName(s) {
  const t = clean(s, 90).replace(TITLES, '').replace(/[,.]+$/, ''), flip = /^[^,\s]+(?: [^,\s]+)?, [^,]+$/.test(t);
  const w = t.replace(',', '').split(' '); if (w.length < 2 || w.length > 4 || /\d|@|\//.test(t) || /,/.test(t) && !flip) return false;
  const bad = w.filter(x => NOT_NAME.has(x.toLowerCase().replace(/\.$/, '')));
  return w.every(x => WORD.test(x)) && w.filter(x => x.replace(/\W/g, '').length > 1).length > 1 && bad.every(x => MAYBE.has(x.toLowerCase())) && bad.length < 2;
}
// the name among other words: the longest run of two or three of a name's words
function nameIn(s) {
  const w = clean(s, 400).split(/\s+/); let best = '';
  for (let n = 3; n >= 2 && !best; n--) for (let i = 0; i + n <= w.length; i++) {
    const run = w.slice(i, i + n); if (run.slice(0, -1).some(x => /[.,;:!?]$/.test(x) && !/^[A-Z]\.$/.test(x) && !TITLES.test(x + ' ')) && !(n === 2 && /^[A-Z][\w'\u2019-]+,$/.test(run[0]))) continue;
    const t = run.join(' ').replace(/[.,;:!?]+$/, ''); if (isName(t)) { best = t; break; }
  }
  return best;
}
const SAYS = /\b(?:my name is|my name\u2019s|my name's|name is|this is|i am|i\u2019m|i'm|it\u2019s|it's|ask for|speak (?:to|with)|call|contact|reach)\s+((?:(?:mr|mrs|ms|dr)\.?\s+)?[a-z\u00c0-\u024f][\w\u00c0-\u024f'\u2019-]*(?:\s+[a-z]\.)?(?:\s+[a-z\u00c0-\u024f][\w\u00c0-\u024f'\u2019-]*){0,2})/gi;
function nameSaid(s) {
  let one = '';
  for (const m of String(s).matchAll(SAYS)) {
    const w = m[1].split(/\s+/), named = /name|this is|i am|i.m/i.test(m[0].slice(0, m[0].length - m[1].length)); let k = 0;
    while (k < w.length && (WORD.test(w[k]) || TITLES.test(w[k] + ' ')) && !(NOT_NAME.has(w[k].toLowerCase()) && !(k && MAYBE.has(w[k].toLowerCase())))) k++;
    const t = w.slice(0, k).join(' '); if (k > 1 && isName(t)) return t;
    if (named && !k) { const low = w.slice(0, 2).join(' '); if (/name/i.test(m[0]) && w.length > 1 && w.slice(0, 2).every(x => !NOT_NAME.has(x.toLowerCase()))) return low; }   // "my name is mary sample"
    if (k === 1 && !one) one = t;
  }
  return one;
}

// ---- what they want, and where they came from ----
const LINES = [['ms', /\b(?:supplement|supp|medigap|med\s*-?supp|plan [gn])\b/i], ['ma', /\b(?:medicare advantage|advantage|mapd|ma\s*-?pd?|part c)\b/i], ['pdp', /\b(?:part d|pdp|drug plan|prescription (?:drug )?(?:plan|coverage))\b/i],
  ['life', /\b(?:final expense|burial|funeral|life insurance|whole life|term life|life|fe)\b/i], ['dvh', /\b(?:dental|vision|hearing|dvh)\b/i], ['hosp', /\b(?:hospital|indemnity|critical illness|cancer (?:plan|policy|insurance))\b/i]];
const lineOf = s => (LINES.find(([, re]) => re.test(String(s || ''))) || [''])[0];
const SRC = [['referral', /\brefer/i], ['t65', /\b(?:t65|turning 65|new to medicare|aging in)\b/i], ['mail', /\b(?:mailer|direct mail|post\s?card|mailing|brc|reply card)\b/i], ['event', /\b(?:seminar|event|workshop|booth|fair|expo|luncheon|class)\b/i],
  ['inbound', /\b(?:inbound|live transfer|called in|phone call|call\s?in|missed call|voicemail)\b/i], ['online', /\b(?:face\s?book|fb|instagram|google|bing|web|website|online|internet|landing|site|form|ad|ads|https?|www|tiktok|youtube)\b/i]];
const srcOf = s => (SRC.find(([, re]) => re.test(String(s || ''))) || [''])[0];

// ---- what's never kept ----
const SECRET = /\b[1-9][A-Z][A-Z0-9]\d-?[A-Z][A-Z0-9]\d-?[A-Z]{2}\d{2}\b|\b\d{3}-\d{2}-\d{4}\b|\b(?:dob|d\.o\.b\.?|date of birth|birth\s?date|birthday|born)\b[^.;\n]*|\b(?:i am|i\u2019m|i'm|he is|she is|age|aged)\s*:?\s*\d{2,3}\b(?:\s*years? old)?|\b\d{2,3}\s*(?:years? old|yrs? old|y\/?o)\b/gi;
const HEALTH = /\b(?:diabet\w*|insulin|cancer|chemo\w*|copd|heart|stroke|kidney|dialysis|oxygen|asthma|arthritis|alzheimer\w*|dementia|parkinson\w*|hiv|aids|hepatitis|surger\w*|hospitali[sz]ed|illness|disease|disab\w*|medications?|meds|prescriptions?|pills?|takes? \d+|doctors?|dr\.? visits?|diagnos\w*|condition|blood pressure|smok\w*|tobacco|wheelchair|walker|income|medicaid|ssdi|ssi|bank|routing|credit card)\b/i;
// a comment without the sentences that say something about their health or money; [text, something was left out]
function kept(s) {
  let out = false; const t = clean(s, 600).replace(SECRET, () => { out = true; return ' \u0001 '; });
  const say = t.split(/(?<=[.!?;])\s+/).filter(x => { if (x.includes('\u0001') && x.split(/\s+/).filter(w => /[a-z]/i.test(w)).length < 4) return false; const bad = HEALTH.test(x) && !/^\W*(?:interested in|looking for|wants?|needs?)[^.]*\b(?:plan|coverage|insurance|policy)\W*$/i.test(x); if (bad) out = true; return !bad; }).join(' ');
  return [clean(say.replace(/\u0001/g, ' ').replace(/\s+([.,;])/g, '$1').replace(/^[\s.,;:-]+/, ''), 160), out];
}

// ---- one person, from the fields found ----
function person(f) {
  let priv = !!f.private;
  const name = nameOf(f.name || [f.first, f.last].filter(Boolean).join(' '));
  const nums = (f.phone || []).map(digits).filter(Boolean);
  const [note, out] = kept((f.note || []).join('. ')); priv = priv || out;
  const town = [clean(f.city, 40), [clean(f.state, 20), (String(f.zip || '').match(/\d{5}/) || [''])[0]].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const via = clean(f.via, 60).replace(/^https?:\/\/(?:www\.)?([^/?#]+).*$/i, '$1'), src = srcOf(f.via) || (via ? 'online' : '');
  const [want, out2] = kept(f.line), line = lineOf(f.line) || lineOf((f.note || []).join(' ')); priv = priv || out2;
  const notes = [f.when ? `Best time: ${clean(f.when, 40)}` : '', want && !line && !f.words ? want : '', note, f.has && !/^(?:none|no|n\/?a)$/i.test(clean(f.has)) ? `Has ${clean(f.has, 40)} now` : '',
    [clean(f.street, 60), town].filter(Boolean).join(', '), (String(f.email || '').match(/[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}/i) || [''])[0], nums[1] && nums[1] !== nums[0] ? `Also ${nums[1].slice(0, 3)}-${nums[1].slice(3, 6)}-${nums[1].slice(6)}` : ''].filter(Boolean);
  let all = ''; for (const n of notes) if ((all ? all.length + 3 : 0) + n.length <= 200) all += (all ? ' · ' : '') + n;   // whole pieces only
  const dnc = f.dnc != null && /^(?:y|yes|true|1|x|dnc|on|listed|do not call)\b/i.test(clean(f.dnc));
  return { lead: { name, phone: nums[0] || '', src, via: src === 'referral' ? nameOf(via.replace(/^(?:a\s+)?referr\w*(?:\s+(?:by|from))?\s*:?\s*/i, '')) || '' : via, line, note: all, dnc }, priv };
}
function put(f, k, v) {
  v = clean(v, 600); if (!v) return;
  if (k === 'private') { f.private = true; return; }
  if (k === 'phone') { const p = phones(v); (f.phone = f.phone || []).push(...(p.length ? p.map(x => x.d) : [v])); return; }
  if (k === 'note') { if (/^(?:none|no|n\/?a|-+)\.?$/i.test(v.trim())) return; (f.note = f.note || []).push(v); return; }
  if (!f[k]) f[k] = v;
}

// ---- a list with a header ----
function cells(text, sep) {
  const rows = []; let row = [], c = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; continue; }
    if (ch === '"' && !c.trim()) { q = true; c = ''; } else if (ch === sep) { row.push(c); c = ''; } else if (ch === '\n') { row.push(c); rows.push(row); row = []; c = ''; } else c += ch;
  }
  if (c || row.length) { row.push(c); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
}
function list(text) {
  for (const sep of ['\t', ',', ';', '|']) {
    const rows = cells(text, sep);
    for (let h = 0; h < Math.min(rows.length - 1, 6); h++) {
      const cols = rows[h].map(means), has = k => cols.includes(k);
      if (rows[h].length < 2 || !(has('name') || has('first') && has('last') || has('last')) || cols.filter(Boolean).length < 2 || rows[h].some(x => phones(x).length)) continue;
      return rows.slice(h + 1).map(r => { const f = {}; cols.forEach((k, i) => { if (k && r[i]) put(f, k, r[i]); }); return f; });
    }
  }
  return null;
}
// ---- a form ----
function form(lines) {
  const out = []; let f = {}, last = '';
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i]; let m = L.match(/^[\s*•>\-\u2013]*([A-Za-z][^:=\t]{0,44}?)\s*[:=\t]\s*(.*)$/), k = m ? means(m[1]) : '', v = m ? m[2] : '';
    if (!k) { const alone = L.length < 45 && !phones(L).length ? means(L) : ''; if (alone && lines[i + 1] && !means(lines[i + 1].split(':')[0])) { k = alone; v = ''; } }   // the label on a line, its answer on the next
    if (!k) { if (m && /^[A-Za-z][\w /&'\u2019?()-]{2,44}$/.test(m[1])) last = ''; else if (last === 'note' && L) put(f, 'note', L); continue; }
    if (!v && lines[i + 1] && !/^[\s*•>\-\u2013]*[A-Za-z][^:=\t]{0,44}?\s*[:=\t]/.test(lines[i + 1])) { v = lines[++i]; }
    if ((k === 'name' || k === 'first') && (seen.has('name') || seen.has('first')) && v) { out.push(f); f = {}; seen.clear(); }
    seen.add(k); put(f, k, v); last = k;
  }
  out.push(f);
  return out.filter(x => x.name || x.first || x.last || x.phone);
}
// ---- plain words ----
function words(lines, text) {
  const withPhone = lines.filter(l => phones(l).length);
  const near = l => { const at = l.search(PHONE); PHONE.lastIndex = 0; return [l.slice(0, at), l.slice(at).replace(PHONE, ' ')]; };
  // a name and a number a line
  const rows = withPhone.map(l => { const [a, b] = near(l), A = a.replace(/[\s,;:|\u2013-]+$/, ''), sp = A.replace(/[,;|]\s*(?=\S)/g, m => /\s/.test(m) ? m : ' ');
    return { l, name: isName(sp) ? sp : nameIn(sp) || (isName(b.trim()) ? b.trim() : nameIn(b)) }; });
  if (withPhone.length > 1 && rows.filter(r => r.name).length >= Math.max(2, withPhone.length * .6))
    return rows.map(r => { let rest = r.l.replace(PHONE, ' '); if (r.name) rest = rest.replace(r.name, ' ').replace(r.name.replace(' ', ','), ' '); return { name: r.name, phone: phones(r.l).map(x => x.d), note: [rest.replace(/^[\s,;:|()\u2013-]+|[\s,;:|()\u2013-]+$/g, '').replace(/\s*[,;|]\s*(?:[,;|]\s*)*/g, ', ')], line: rest, words: true }; });
  if (!withPhone.length) {   // only names, one a line
    const L = lines.filter(Boolean); if (L.length && L.every(l => isName(l))) return L.map(name => ({ name }));
  }
  if (!withPhone.length && !nameSaid(text)) return [];
  const alone = lines.filter(l => isName(l.replace(TITLES, '')));
  const name = nameSaid(text), pick = name.includes(' ') ? name : alone[0] || rows.map(r => r.name).find(Boolean) || name;
  const said = lines.filter(l => l && l !== pick && !phones(l.trim()).some(p => l.trim().length < p.raw.length + 14) && /[a-z]{2}.*\s/i.test(l)).join(' ').split(/(?<=[.!?])\s+/).filter(x => x.split(/\s+/).length > 9 || !phones(x).length && !nameSaid(x)).join(' ').replace(PHONE, ' ');
  const more = said.replace(SAYS, ' ').split(/\s+/).filter(w => /[a-z]{2}/i.test(w)).length > 2;   // more than who they are
  return [{ name: pick, phone: withPhone.flatMap(l => phones(l)).map(x => x.d), email: (text.match(/[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}/i) || [''])[0], line: text, note: more && (name || !alone.length) ? [said] : [], words: true }];
}

// Cards one under the other, a blank line between them: each starts with a name on a line of its own and has a number.
function cards(t) {
  const B = t.split(/\n[ \t]*\n\s*/).map(b => b.trim()).filter(Boolean), one = b => { const L = b.split('\n').map(l => clean(l, 600)); return phones(b).length && isName(L[0].replace(TITLES, '').trim()) ? words(L, b) : []; };
  const home = b => { const L = b.split('\n').map(l => l.trim()), i = L.findIndex(l => /^\d+[A-Z]? +[A-Z]/i.test(l) && !phones(l).length); return i < 0 ? '' : /\b\d{5}(?:-\d{4})?$/.test(L[i]) || !/\b\d{5}(?:-\d{4})?$/.test(L[i + 1] || '') ? L[i] : L[i].replace(/,$/, '') + ', ' + L[i + 1]; };
  const all = B.map(b => one(b).map(x => ({ ...x, street: home(b) }))).filter(l => l.length === 1 && l[0].name && l[0].phone.length).map(l => l[0]); return all.length > 1 && (all.length > 2 || all.length === B.length) && all.length >= B.filter(b => phones(b).length).length * .6 ? all : null;
}

function read(text) {
  const t = String(text == null ? '' : text).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').slice(0, 1e6); let found = list(t);
  if (!found) {
    const flat = t.replace(INNER, (m, at) => means((t.slice(0, at).match(/[^\s:,;|]+$/) || [''])[0] + ' ' + (t.slice(at + m.length).match(/^[^:]*/) || [''])[0]) ? m : '\n').split('\n').map(l => l.replace(/^\s+|\s+$/g, ''));
    const F = form(flat); found = F.some(f => (f.name || f.first || f.last) && (f.phone || F.length > 1 || f.email) || f.phone && Object.keys(f).length > 2) ? F : cards(t) || words(t.split('\n').map(l => clean(l, 600)), t);
  }
  let priv = false; const leads = [], had = new Set();
  for (const f of found) {
    const { lead, priv: p } = person(f); priv = priv || p; if (!lead.name && !lead.phone) continue;
    const key = lead.phone || lead.name.toUpperCase(); if (had.has(key)) continue; had.add(key); leads.push(lead);   // the same person twice in one list
  }
  return { leads, private: priv };
}
const LeadRead = { read, nameOf, phones, lineOf, srcOf };
if (typeof module !== 'undefined' && module.exports) module.exports = LeadRead; else root.LeadRead = LeadRead;
})(typeof window !== 'undefined' ? window : globalThis);
