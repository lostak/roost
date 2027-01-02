// Say it in Search: a line that is something to add, not something to look for ("call Alice Friday at 2", "lunch 24.50",
// "34 miles to Bo and back", "new lead Jane Doe 303-555-0142", "note Alice: prefers mornings"). It says what the line would
// add; the page then opens that form with it filled in, so nothing is saved before it has been seen. No AI, nothing leaves
// the device. The words themselves are read by todos.js and costs.js, as their own boxes read them. The same file in Roost
// and HiStak (test/parity.test.js holds the two copies to it; test/quickadd.test.js checks it).
//
//   QuickAdd.read(text, { today, now, clients, log, carriers }) returns null, or
//     { kind, text, head, line, sure, client, lead }
//         kind    todo | appt | cost | drive | note | lead | detail | scope | app | goal | dispute
//         text    what its form is opened with
//         head    what would be added ("Call Alice Example")
//         line    the rest of it ("To-do for Friday, Jan 8 at 2:00 PM")
//         sure    it was said outright, or can be read no other way: it stands first in the list
//         client  a note's client (the name as the book has it); lead: { name, phone, note }
//         set     what the form is filled in with: detail { cid, p | e | b | a | g } (phone, email, birthday, address, the name
//                 they go by), scope { cid, name, d }, app { who, car, f, w }, goal { net, year }, dispute { carrier, amount, kind }
//
// The rule: a search or a question is never taken for something to add. Without the words "add", "new" or "remind me", a
// to-do needs a verb and a day, a cost needs an amount for a thing it knows, a lead needs a name and a whole phone number.
(function (factory) {
  const api = typeof module === 'object' && module.exports ? factory(require('./todos.js'), require('./costs.js')) : factory(window.Todos, window.Costs);
  if (typeof module === 'object' && module.exports) module.exports = api; else window.QuickAdd = api;
})(function (Todos, Costs) {
  'use strict';

  const WDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ms = iso => Date.parse(iso + 'T00:00:00Z');
  const money = n => '$' + (n % 1 ? n.toFixed(2) : String(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const clock = t => { const p = t.split(':').map(Number); return `${p[0] % 12 || 12}:${String(p[1]).padStart(2, '0')} ${p[0] < 12 ? 'AM' : 'PM'}`; };
  // "today", "Friday, Jan 8", "Jan 15, 2028"
  function day(d, today) {
    const off = Math.round((ms(d) - ms(today)) / 864e5); if (off === 0) return 'today'; if (off === 1) return 'tomorrow'; if (off === -1) return 'yesterday';
    const t = new Date(ms(d)), md = `${MON[t.getUTCMonth()]} ${t.getUTCDate()}`;
    return Math.abs(off) < 14 ? `${WDAY[t.getUTCDay()]}, ${md}` : d.slice(0, 4) === today.slice(0, 4) ? md : `${md}, ${d.slice(0, 4)}`;
  }

  const ASKS = /^(?:how|what|who|whom|whose|when|which|where|why|did|do|does|am|is|are|was|were|can|could|should|would|will|has|have|show|list|find|search|compare|count|total|top|best|average|my)(?:['\u2019]s)?\s/i;
  const ADD = "(?:(?:please\\s+)?(?:add|new|create|make|log|set|put in|enter|record)\\s+)", ART = '(?:(?:an?|another|the|my)\\s+)?', SEP = '(?:\\s*[:\\-\u2013]\\s*|\\s+(?:to|for|about|that says|of)\\s+|\\s+)';
  const rx = (body, flags) => new RegExp('^' + body, flags || 'i');
  const TODO = rx(`(?:${ADD}${ART}(?:to-?\\s?do|task|reminder)|to-?\\s?do|reminder)${SEP}(?=\\S)(?!lists?$|s$)`);
  const REMIND = /^(?:please\s+)?(?:remind me|remember|don['\u2019]?t (?:let me )?forget|i (?:need|have) to|make sure i)\s+\S/i;
  const APPT = rx(`(?:(?:please\\s+)?(?:add|new|create|make|log|set up|set|book|schedule)\\s+)${ART}(?:appointment|appt\\.?|meeting)(?:\\s*[:\\-\u2013]\\s*|\\s+)(?=\\S)`);
  const NOTE = rx(`(?:${ADD}${ART})?(?:note|memo)(?:\\s*[:\\-\u2013]\\s*|\\s+(?:to|for|on|about)\\s+|\\s+)(?=\\S)`);
  const LEAD = rx(`(?:${ADD}${ART}(?:new\\s+)?|a\\s+)(?:lead|prospect)(?:\\s*[:\\-\u2013]\\s*|\\s+(?:named|called|for)\\s+|\\s+)(?=\\S)`);
  const COST = rx(`(?:${ADD}${ART}(?:cost|expense|receipt|purchase|drive|trip|miles|mileage)|expense)(?:\\s*[:\\-\u2013]\\s*|\\s+(?:for|of)\\s+|\\s+)(?=\\S)`);
  const PAID = /^(?:i\s+)?(?:just\s+)?(?:spent|paid|bought|purchased)\s+/i, DROVE = /^(?:i\s+)?(?:just\s+)?drove\s/i;
  // what an agent does for someone, said as an order
  const VERB = /^(?:call(?! lists?\b| mode\b)|phone|ring|text|e-?mail|mail|send|write|meet|see|visit|follow[ -]?up|check|ask|tell|bring|pick up|drop off|order|renew|finish|prepare|schedule|book|set up|review|get(?! paid)|buy|sign|submit|fax|print|thank|stop by|confirm|wish|invite|talk|reach out|go over|help|pay(?! calendar| rates?\b)|file|update|fill out|take|quote|enroll|remind)\s+\S/i;
  const MEET = /^(?:lunch|coffee|breakfast|dinner|meeting|appointment|appt\.?|zoom|facetime|visit|meet)\s+(?:with\s+)?\S/i;
  const TEL = /(?:^|[\s,:(])((?:\+?1[\s.-]?)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[\s.-]?[2-9]\d{2}[\s.-]?\d{4})(?=$|[\s,.;)])/;
  const upper = s => s.replace(/(^|[\s'\u2019-])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  const first = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

  function todo(text, o, sure, meet) {
    const r = Todos.parseQuick(text, { today: o.today, now: o.now, clients: o.clients, meet }); if (!r.text) return null;
    const when = `${day(r.date, o.today)}${r.time ? ' at ' + clock(r.time) : ''}`, who = r.choices.length ? `. Which one: ${r.choices.slice(0, 3).map(c => c.name).join(', ')}${r.choices.length > 3 ? '\u2026' : ''}?` : '';
    return { kind: r.how ? 'appt' : 'todo', text, head: r.title, line: `${r.how ? 'Appointment' : 'To-do'} for ${when}${r.repeat ? ', again and again' : ''}${who}`, sure: !!sure, client: null, lead: null, r };
  }
  function cost(text, o, sure) {
    const r = Costs.parse(text, { today: o.today, clients: o.clients, log: o.log || [] }), c = r.cid && (o.clients || []).find(x => x.id === r.cid), name = c ? Todos.plainName(c.name) : '', on = r.dated ? `, ${day(r.date, o.today)}` : '';
    if (r.drive) return !r.miles ? null : { kind: 'drive', text, head: `${r.miles} miles${r.where ? ' to ' + r.where.replace('{c}', name) : ''}`, line: `Drive${r.back ? ', there and back' : ''}${on}`, sure: !!sure, client: null, lead: null, r };
    return !r.amount || !r.text ? null : { kind: 'cost', text, head: `${r.text.replace('{c}', name)}, ${money(r.amount)}`, line: `Business cost${r.every ? ' that repeats' : ''}${on}`, sure: !!sure, client: null, lead: null, r };
  }
  function lead(text, sure) {
    const t = TEL.exec(text), digits = t ? t[1].replace(/\D/g, '').slice(-10) : ''; let rest = (t ? text.slice(0, t.index) + ' | ' + text.slice(t.index + t[0].length) : text).replace(/\s+/g, ' ').trim(), note = '';
    const cut = /\s*(?:\||,|;|\s-\s|\u2013)\s*/.exec(rest.replace(/^[\s|,]+/, '')); rest = rest.replace(/^[\s|,]+/, '');
    if (cut) { note = rest.slice(cut.index + cut[0].length).replace(/\|/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:.-]+/, '').trim(); rest = rest.slice(0, cut.index); }
    const name = rest.replace(/\s+(?:at|on|phone|cell|tel|number|is)$/i, '').trim(), w = name.split(' ').filter(Boolean);
    if (!w.length || w.length > 4 || !w.every(x => /^\p{L}[\p{L}.'\u2019-]*$/u.test(x))) return null;
    const tel = digits && `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    return { kind: 'lead', text, head: upper(name), line: `New prospect${tel ? ', ' + tel : ''}`, sure: !!sure, client: null, lead: { name: upper(name), phone: digits, note: first(note).slice(0, 200) } };
  }
  // the client first, by both names or by the first alone when only one has it; then what to know
  function note(text, o) {
    const w = text.split(' '), list = o.clients || [];
    for (let k = Math.min(4, w.length - 1); k > 0; k--) {
      const who = w.slice(0, k).join(' ').replace(/[,;:]+$/, ''), f = Todos.findClient(` for ${who} `, list, null, true); if (f.ids.length !== 1 || f.s.trim() !== 'for {c}') continue;
      const say = w.slice(k).join(' ').replace(/^[\s,;:.\-\u2013]+/, '').replace(/^(?:that|says)\s+/i, '').trim(), c = list.find(x => x.id === f.ids[0]);
      return /\p{L}/u.test(say) ? { kind: 'note', text: first(say).slice(0, 300), head: first(say), line: `Good to know about ${Todos.plainName(c.name)}`, sure: true, client: c.name, lead: null } : null;
    }
    return null;
  }

  // ---- what to know about a client: "Kate Demo's email is …", "phone for Kate Demo 303-555-0144", "Kate Demo moved to …" ----
  const MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }, FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function birthday(v) {
    const w = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?', th = '(?:st|nd|rd|th)?', m = new RegExp(`^(?:${w} (\\d{1,2})${th}|(\\d{1,2})[/-](\\d{1,2})|(\\d{1,2})${th} (?:of )?${w})(?:,? ?[/-]? ?(?:\\d{4}|'?\\d{2}))?[.!]?$`, 'i').exec(v); if (!m) return null;
    const mo = m[1] ? MONTH[m[1].toLowerCase()] : m[3] ? Number(m[3]) : MONTH[m[6].toLowerCase()], d = Number(m[2] || m[4] || m[5]), t = new Date(Date.UTC(2024, mo - 1, d));
    return mo >= 1 && mo <= 12 && d >= 1 && t.getUTCMonth() === mo - 1 ? `${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  }
  // the client a line names, by both names, or by one alone where the line starts with it
  function named(s, o) {
    const x = s.replace(/\u2019/g, "'"), f = Todos.findClient(` ${x} `, o.clients, null, true); if (f.ids.length) return { s: f.s.trim(), ids: f.ids };
    const g = Todos.findClient(` for ${x} `, o.clients, null, true); return g.ids.length && /^ for \{c\}/.test(g.s) ? { s: g.s.trim().slice(4), ids: g.ids } : { s: x, ids: [] };
  }
  function detail(s, o) {
    const f = named(s, o); if (f.ids.length !== 1) return null;
    const c = o.clients.find(x => x.id === f.ids[0]), name = Todos.plainName(c.name), r = f.s.trim().replace(/\{c\}'s?(?=\s|$)/i, '{c}').replace(/^(?:please\s+)?(?:(?:add|new|save|set|change|update|put|enter)\s+)+(?:the\s+|an?\s+)?(?:new\s+)?/i, '');
    const at = (word, must) => { const m = new RegExp(`^(?:\\{c\\}(?: (?:has|now|an?|the|his|her|their|new|current))*${must ? ` (?:${word})` : `(?: (?:${word}))?`}|(?:${word}) (?:for|of|to) \\{c\\})(?: (?:is|to|at|on|now|changed|new))*\\s*[:=]?\\s+(\\S.*)$`, 'i').exec(r); return m ? m[1].trim() : ''; };
    const out = (head, what, set) => ({ kind: 'detail', text: s, head, line: `${name}\u2019s ${what}`, sure: true, client: c.name, lead: null, set: Object.assign({ cid: c.id }, set) });
    let v = at('(?:(?:cell|mobile|home|work|new) )?(?:phone|cell|mobile|telephone|tel|number)(?: number| phone)?'), m = TEL.exec(v);
    if (m && v.replace(m[0], '').replace(/[\s.,()]/g, '') === '') { const d = m[1].replace(/\D/g, '').slice(-10); return out(`(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`, 'phone number', { p: d }); }
    if ((v = at('e-?mail(?: address)?')) && /^[^\s@<>,;:"()\\]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(v)) return out(v, 'email', { e: v });
    if ((v = at("birthday|bday|b-day|birth ?date|date of birth|dob|(?:was |is )?born", true)) && (m = birthday(v))) return out(`${FULL[Number(m.slice(0, 2)) - 1]} ${Number(m.slice(3))}`, 'birthday', { b: m });
    if ((v = at('(?:(?:mailing|home|street|new) )?address|(?:has |just )?moved|lives|living|is moving')) && /^\d+\S* [^,]+,.*[, ][a-z]{2}\.?,? \d{5}(?:-\d{4})?$/i.test(v)) return out(v, 'address', { a: v });
    if ((v = at('goes by|likes to be called|wants to be called|nickname', true)) && /^\p{L}[\p{L}'-]*(?: \p{L}[\p{L}'-]*)?$/u.test(v)) return out(upper(v), 'nickname', { g: upper(v) });
    return null;
  }
  // ---- a signed scope, an application, a goal, a dispute ----
  const DATED = /\s+(?:on\s+|dated\s+)?(?:today|yesterday|this morning|last (?:week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)$/i;
  function past(s, o) { const m = DATED.exec(s); if (!m) return { s, d: o.today }; const r = Costs.parse('x' + m[0], { today: o.today, clients: [], log: [] }); return { s: s.slice(0, m.index).trim(), d: r.dated && r.date <= o.today ? r.date : o.today }; }
  const onDay = (d, o) => (d === o.today ? 'today' : day(d, o.today));
  function person(text, o) { const f = named(text, o); if (f.ids.length === 1 && f.s.trim() === '{c}') { const c = o.clients.find(x => x.id === f.ids[0]); return { cid: c.id, name: Todos.plainName(c.name) }; }
    return !f.ids.length && /^\p{L}[\p{L}.'\u2019-]+(?: \p{L}[\p{L}.'\u2019-]*){1,2}$/u.test(text) ? { cid: null, name: upper(text) } : null; }
  const SOA = '(?:soa|scope(?: of (?:an? )?appointment)?)(?! of\\b)';
  function scope(s, o) {
    const p = past(s, o), m = rx(`(?:(?:log|add|record|new|save)\\s+(?:an?\\s+|the\\s+)?(?:new\\s+)?(?:signed\\s+)?${SOA}|${SOA}\\s+signed)(?:\\s+(?:for|by|from|with))?\\s+(\\S.*)$`).exec(p.s) || rx(`(.+?)\\s+(?:just\\s+|has\\s+)?signed\\s+(?:(?:an?|the|his|her|their|my)\\s+)?(?:new\\s+)?${SOA}$`).exec(p.s), w = m && person(m[1], o);
    return w ? { kind: 'scope', text: s, head: `Scope signed by ${w.name}`, line: `Scope of Appointment, signed ${onDay(p.d, o)}`, sure: true, client: null, lead: null, set: { cid: w.cid, name: w.name, d: p.d } } : null;
  }
  const PROD = [['ma', /\b(?:medicare advantage|mapd|ma(?= )|ma$|advantage)(?: plans?| policy)?\b/i, 'Medicare Advantage'], ['pdp', /\b(?:pdp|part d|drug plan)(?: plans?| policy)?\b/i, 'Part D'], ['ms', /\b(?:med(?:icare)? ?supp(?:lement)?|medigap|supplement|plan [gn])(?: plans?| policy)?\b/i, 'Med Supp'], ['dv', /\b(?:dental(?: and vision)?|vision)(?: plans?| policy)?\b/i, 'Dental / Vision'], ['hosp', /\bhospital(?: indemnity)?(?: plans?| policy)?\b/i, 'Hospital'], ['ann', /\bannuit(?:y|ies)\b/i, 'Annuity'], ['life', /\b(?:final expense|life(?: insurance)?)(?: plans?| policy)?\b/i, 'Life']];
  const ALSO = { unitedhealthcare: 'united ?healthcare|uhc|united', 'mutual of omaha': 'mutual of omaha|mutual|omaha' };
  function carrier(text, o) { for (const c of o.carriers || []) { const k = c.toLowerCase(), w = k.split(/[^a-z0-9]+/)[0], m = new RegExp(`\\b(?:${ALSO[k] || (k.replace(/[^a-z0-9 ]/g, '.') + (w.length > 4 && !/^(?:american|united|national|first|blue)$/.test(w) ? '|' + w : ''))})\\b`, 'i').exec(text); if (m) return { name: c, s: m[0] }; } return null; }
  function app(s, o) {
    const p = past(s, o), m = /^(?:i\s+)?(?:just\s+)?(?:(sold|wrote|enrolled|signed up)|(?:add|log|new|record)\s+(?:an?\s+)?(?:new\s+)?(?:application|app|sale|enrollment)(?:\s*:|\s+(?:for|to|with))?)\s+(\S.*)$/i.exec(p.s); if (!m) return null;
    let t = m[2]; const car = carrier(t, o); if (car) t = t.replace(car.s, ' '); const pr = PROD.find(x => x[1].test(t)); if (pr) t = t.replace(pr[1], ' '); if (!car && !pr && m[1]) return null;
    t = t.replace(/\s+/g, ' ').trim().replace(/\b(?:plans?|polic(?:y|ies)|application|app)\b/gi, ' ').replace(/^(?:\s*(?:an?|the|one|new|another)\b)+/i, ' ').replace(/(?:\s+(?:an?|the|one|new|another|in|on|for|to|with|from|into|and))+\s*$/i, '').replace(/^\s*(?:for|to|with)\s+/i, '').replace(/\s+/g, ' ').trim();
    const w = person(t, o); if (!w || m[1] && !w.cid && !/^\p{Lu}/u.test(t)) return null;
    return { kind: 'app', text: s, head: `Application for ${w.name}`, line: `${[car && car.name, pr && pr[2]].filter(Boolean).join(', ') || 'Application'}, written ${onDay(p.d, o)}`, sure: true, client: null, lead: null, set: { who: w.name, car: car ? car.name : '', f: pr ? pr[0] : '', w: p.d } };
  }
  function goal(s, o) {
    const m = /^(?:(?:set|make|change|new|update|raise)\s+)?(?:(?:my|the|an?)\s+)?(?:(?:income|yearly|annual|take-home(?: pay)?)\s+)?(?:(20\d\d|this year|next year)\s+)?goal(?:\s+for\s+(20\d\d|this year|next year|the year))?(?:\s+(?:to|is|of|at))*\s*[:=]?\s+\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|thousand)?(?:\s+(?:dollars|a year|this year))?$/i.exec(s); if (!m) return null;
    const net = Math.round(Number(m[3].replace(/,/g, '')) * (m[4] ? 1000 : 1)), y = (m[1] || m[2] || '').toLowerCase(), now = Number(o.today.slice(0, 4)), year = /^20/.test(y) ? Number(y) : y === 'next year' ? now + 1 : now; if (!(net >= 1000 && net <= 1e8) || net >= 2000 && net <= 2100 && !/[$k]/i.test(s)) return null;
    return { kind: 'goal', text: s, head: `${money(net)} in ${year}`, line: 'Goal for your take-home pay', sure: true, client: null, lead: null, set: { net, year } };
  }
  function dispute(s, o) {
    const m = /^(?:(new|add|log|open|start|file)\s+(?:an?\s+)?(?:new\s+)?)?dispute(?:\s+(?:with|for|against|about))?(?:\s*:)?\s+(\S.*)$/i.exec(s), car = m && carrier(m[2], o); if (!car) return null;
    const t = m[2].replace(car.s, ' '), a = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)|\b(\d+\.\d{2}|\d{2,4})(?=$|\s)/.exec(t), amount = a ? Number((a[1] || a[2]).replace(/,/g, '')) : 0, kind = /\b(?:short|less|low|under)/i.test(t) ? 'short' : /\b(?:charge ?back|clawback)/i.test(t) ? 'chargeback' : /\brate\b/i.test(t) ? 'rate' : /\badvance\b/i.test(t) ? 'advance' : /\b(?:missing|missed|unpaid|not paid|didn|never)/i.test(t) ? 'missed' : '';
    if (!m[1] && !amount && !kind) return null; return { kind: 'dispute', text: s, head: `Dispute with ${car.name}`, line: `${{ short: 'Paid less than usual', chargeback: 'A chargeback to reverse', rate: 'Wrong commission rate', advance: 'Advance not paid', missed: 'Residual didn\u2019t come in' }[kind] || 'New dispute'}${amount ? ', ' + money(amount) : ''}`, sure: true, client: null, lead: null, set: { carrier: car.name, amount, kind } };
  }
  // "in 3 days call Leo", "every month check the statements": the day said first goes last, where a to-do has it
  const FIRST = /^((?:in (?:an?|\d+|two|three|four|five|six) (?:days?|weeks?|months?)|tomorrow(?: (?:morning|afternoon))?|today|(?:on |next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|next (?:week|month)|every (?:day|week|month|quarter|year|(?:mon|tues|wednes|thurs|fri|satur|sun)day))(?: at \d{1,2}(?::\d\d)?(?: ?[ap]m)?)?),?\s+(?:i (?:need|have) to\s+|please\s+)?(\S.*)$/i;

  function read(input, opts) {
    const o = Object.assign({ clients: [] }, opts); let s = String(input == null ? '' : input).replace(/\s+/g, ' ').trim();
    if (s.length < 5 || s.length > 300 || !/\p{L}/u.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(o.today || '') || /\?$/.test(s)) return null;
    { const m = FIRST.exec(s); if (m && VERB.test(m[2])) s = `${m[2]} ${m[1]}`; }
    const of = re => { const m = re.exec(s); return m ? s.slice(m[0].length).trim() : null; }; let t;
    if ((t = of(TODO))) return todo(t, o, true);
    if (REMIND.test(s)) return /^remember\s/i.test(s) && !/^remember to\s/i.test(s) ? null : todo(s.replace(/^(?:please\s+)?(?:remember|don['\u2019]?t (?:let me )?forget|make sure i)\s+(?:to\s+|about\s+)?/i, ''), o, true);
    if ((t = of(APPT))) return todo(/^(?:with|at|on)\s/i.test(t) ? 'appointment ' + t : 'appointment with ' + t, o, true, true);
    if ((t = of(LEAD))) return lead(t, true);
    if ((t = of(COST))) return cost(/^(?:\S+\s+)*?(?:drive|trip|miles|mileage)\b/i.test(s.slice(0, s.length - t.length)) && !/\bmi(?:les?)?\b/i.test(t) ? t.replace(/(\d+(?:\.\d+)?)(?!.*\d)/, '$1 miles') : t, o, true);
    if ((t = of(NOTE))) return note(t, o);
    if ((t = goal(s, o))) return t;
    if (ASKS.test(s + ' ')) return null;
    if ((t = detail(s, o) || scope(s, o) || app(s, o) || dispute(s, o))) return t;
    if (PAID.test(s)) return cost(s.replace(PAID, '').replace(/^(\$?[\d.,]+(?:\s*(?:dollars|bucks))?)\s+(?:on|for)\s+/i, '$1 '), o, true);
    if (DROVE.test(s)) return cost(s, o, true);
    if (TEL.test(s) && !VERB.test(s)) { const l = lead(s, false); return l && l.lead.name.includes(' ') ? l : null; }
    if (VERB.test(s) || MEET.test(s)) { const r = todo(s, o, true); if (r && (r.r.dated || r.r.time || r.r.repeat) && (r.r.cid || r.r.pid || r.r.choices.length || /\s/.test(r.r.text)) && !(MEET.test(s) && !VERB.test(s) && /\$/.test(s))) return r;
      // no day said: for today, and after what Search finds. It names a client and says what to do for them ("send Alice a birthday card")
      if (r && !MEET.test(s) && r.r.cid && !r.r.dated && !r.r.time && String(r.r.text).replace('{c}', ' ').trim().split(/\s+/).length > 2) return Object.assign(r, { sure: false });
      if (r && !MEET.test(s)) return null; }
    const c = cost(s, o, false); if (!c) return null;
    if (c.kind === 'drive') return /\bmi(?:les?)?\b/i.test(s) && c.r.where ? Object.assign(c, { sure: true }) : null;
    const dollar = /\$\s?\d/.test(s), bare = /(?:^|\s)(\d[\d,]*)$/.exec(s) || /^(\d[\d,]*)\s/.exec(s), n = bare && !dollar ? Number(bare[1].replace(/,/g, '')) : 0;
    if (!c.r.sure || /\b(?:over|under|than|only|top|last|first|past|next|plan|policy|polic(?:y|ies))\b/i.test(s) || (!dollar && /\bclients?\b/i.test(s)) || n > 999 || (c.r.kind === 'phone' && !dollar && /^phone\b/i.test(s)) || (c.r.kind === 'leads' && !dollar && /^\d/.test(s))) return null;
    return c;
  }
  // three to try, with a client of the book in the first
  function examples(client) { const n = client ? Todos.plainName(client).split(' ')[0] : 'Alice'; return [`Call ${n} Friday at 2`, 'Lunch 24.50', '34 miles to the office and back', `${client ? Todos.plainName(client) : 'Alice'} phone 303-555-0144`, 'Goal 150,000']; }

  return { read, examples };
});
