// Say it in Search: a line that is something to add, not something to look for ("call Alice Friday at 2", "lunch 24.50",
// "34 miles to Bo and back", "new lead Jane Doe 303-555-0142", "note Alice: prefers mornings"). It says what the line would
// add; the page then opens that form with it filled in, so nothing is saved before it has been seen. No AI, nothing leaves
// the device. The words themselves are read by todos.js and costs.js, as their own boxes read them. The same file in Roost
// and HiStak (test/parity.test.js holds the two copies to it; test/quickadd.test.js checks it).
//
//   QuickAdd.read(text, { today, now, clients, log }) returns null, or
//     { kind, text, head, line, sure, client, lead }
//         kind    todo | appt | cost | drive | note | lead
//         text    what its form is opened with
//         head    what would be added ("Call Alice Example")
//         line    the rest of it ("To-do for Friday, Jan 8 at 2:00 PM")
//         sure    it was said outright, or can be read no other way: it stands first in the list
//         client  a note's client (the name as the book has it); lead: { name, phone, note }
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

  function read(input, opts) {
    const o = Object.assign({ clients: [] }, opts), s = String(input == null ? '' : input).replace(/\s+/g, ' ').trim();
    if (s.length < 5 || s.length > 300 || !/\p{L}/u.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(o.today || '') || /\?$/.test(s)) return null;
    const of = re => { const m = re.exec(s); return m ? s.slice(m[0].length).trim() : null; }; let t;
    if ((t = of(TODO))) return todo(t, o, true);
    if (REMIND.test(s)) return /^remember\s/i.test(s) && !/^remember to\s/i.test(s) ? null : todo(s.replace(/^(?:please\s+)?(?:remember|don['\u2019]?t (?:let me )?forget|make sure i)\s+(?:to\s+|about\s+)?/i, ''), o, true);
    if ((t = of(APPT))) return todo(/^(?:with|at|on)\s/i.test(t) ? 'appointment ' + t : 'appointment with ' + t, o, true, true);
    if ((t = of(LEAD))) return lead(t, true);
    if ((t = of(COST))) return cost(/^(?:\S+\s+)*?(?:drive|trip|miles|mileage)\b/i.test(s.slice(0, s.length - t.length)) && !/\bmi(?:les?)?\b/i.test(t) ? t.replace(/(\d+(?:\.\d+)?)(?!.*\d)/, '$1 miles') : t, o, true);
    if ((t = of(NOTE))) return note(t, o);
    if (ASKS.test(s + ' ')) return null;
    if (PAID.test(s)) return cost(s.replace(PAID, '').replace(/^(\$?[\d.,]+(?:\s*(?:dollars|bucks))?)\s+(?:on|for)\s+/i, '$1 '), o, true);
    if (DROVE.test(s)) return cost(s, o, true);
    if (TEL.test(s) && !VERB.test(s)) { const l = lead(s, false); return l && l.lead.name.includes(' ') ? l : null; }
    if (VERB.test(s) || MEET.test(s)) { const r = todo(s, o, true); if (r && (r.r.dated || r.r.time || r.r.repeat) && (r.r.cid || r.r.pid || r.r.choices.length || /\s/.test(r.r.text)) && !(MEET.test(s) && !VERB.test(s) && /\$/.test(s))) return r; if (r && !MEET.test(s)) return null; }
    const c = cost(s, o, false); if (!c) return null;
    if (c.kind === 'drive') return /\bmi(?:les?)?\b/i.test(s) && c.r.where ? Object.assign(c, { sure: true }) : null;
    const dollar = /\$\s?\d/.test(s), bare = /(?:^|\s)(\d[\d,]*)$/.exec(s) || /^(\d[\d,]*)\s/.exec(s), n = bare && !dollar ? Number(bare[1].replace(/,/g, '')) : 0;
    if (!c.r.sure || /\b(?:over|under|than|only|top|last|first|past|next|plan|policy|polic(?:y|ies)|clients?)\b/i.test(s) || n > 999 || (c.r.kind === 'phone' && !dollar && /^phone\b/i.test(s)) || (c.r.kind === 'leads' && !dollar && /^\d/.test(s))) return null;
    return c;
  }
  // three to try, with a client of the book in the first
  function examples(client) { const n = client ? Todos.plainName(client).split(' ')[0] : 'Alice'; return [`Call ${n} Friday at 2`, 'Lunch 24.50', '34 miles to the office and back']; }

  return { read, examples };
});
