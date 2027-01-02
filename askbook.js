// Ask your book: a question typed in plain words ("how much did Aetna pay me in June?") answered from the numbers
// already on the page. No AI, no key, nothing leaves the device. The same file in Roost and HiStak
// (test/parity.test.js holds the two copies to it; test/askbook.test.js, also the same file in both, checks it).
//
//   AskBook.ask(text, data, { today }) returns
//     null                                      nothing typed, or no book yet
//     { kind: 'unsure', words, asks }           something in it isn't understood: say so, never guess
//     { kind, head, line, rows, note, view, client, asks, value }
//         head    the answer in a few characters ("$1,204.11", "12 policies", "Jan 13")
//         line    what it is ("Paid by Aetna in June 2026")
//         rows    [{ l, v, client }] the numbers behind it
//         note    what it was read from, and what is missing
//         view    the page that shows more; client: the client it is about
//         asks    true when the words read as a question (the Search box answers only those)
//   AskBook.examples(data) returns a few questions that book can answer.
//
// The rule that keeps it honest: every word has to be understood. A word it doesn't know, or a carrier, date or
// product the answer would have to leave out, makes the answer 'unsure' instead of a number for another question.
//
// Money is counted by statement date, up to the newest statement. "This year against last year" compares the same
// weeks a year apart (364 days back), never a part of a year with a whole one.
(function (factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AskBook = api;
})(function () {
  'use strict';

  // ---- dates (yyyy-mm-dd text, counted in UTC so no clock change moves a day) ----
  const DAY = 86400000;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const p2 = n => String(n).padStart(2, '0');
  const mk = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`;
  const ms = iso => { const p = iso.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); };
  const isoOf = t => { const d = new Date(t); return mk(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const onDay = iso => `on ${WEEK[new Date(ms(iso)).getUTCDay()]}, ${short(iso)}`;
  const daysApart = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
  const addDays = (iso, n) => isoOf(ms(iso) + n * DAY);
  const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const addMonths = (iso, n) => { const p = iso.split('-').map(Number), k = p[0] * 12 + p[1] - 1 + n, y = Math.floor(k / 12), m = k - y * 12 + 1; return mk(y, m, Math.min(p[2], daysIn(y, m))); };
  const long = iso => { const p = iso.split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}, ${p[0]}`; };
  const short = iso => { const p = iso.split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}`; };
  const span = (a, b) => (a === b ? long(a) : a.slice(0, 4) === b.slice(0, 4) ? `${short(a)} to ${long(b)}` : `${long(a)} to ${long(b)}`);

  // ---- numbers ----
  const N2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), N0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const round0 = n => { const f = n - Math.floor(n); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+n.toPrecision(15)) : Math.round(n)) + 0; };   // to a whole number: half rounds up (23 of 40 is 57.5%, which a double can hold as 57.4999...: 58), never -0
  const round1 = n => { const x = n * 10, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 10 + 0; };   // to a tenth: half rounds up (24.35 too, which a double can hold as 24.34999...), never -0
  const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
  const money = n => { const v = round2(Number(n) || 0); return (v < 0 ? '-' : '') + '$' + N2.format(Math.abs(v)); };
  const about = n => 'About ' + (n < 0 ? '-' : '') + '$' + N0.format(Math.abs(Number(n) || 0));
  const count = (n, one, many) => `${N0.format(n)} ${n === 1 ? one : many || one + 's'}`;
  const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const nameOf = client => { const p = String(client || '').split(','); return (p.length > 1 ? p.slice(1).join(' ').trim() + ' ' + p[0].trim() : String(client || '').trim()).toLowerCase().replace(/\s+/g, ' ').replace(/(^|[\s-]|'(?=[a-z]{2}))([a-z])/g, (m, a, b) => a + b.toUpperCase()); };   // O'Neil, but Dr. Lee's

  // ---- words ----
  function norm(text) {
    return ' ' + String(text == null ? '' : text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019`]/g, "'")
      .replace(/\bw\/ ?o\b/g, 'without').replace(/\bw\/ ?(?=[a-z])/g, 'with ').replace(/\$(?!\s?[\d.])/g, ' money ')
      .replace(/\b(what|who|how|when|where|that|it|he|she)'s\b/g, '$1 is').replace(/\be ?& ?o\b/g, 'e and o').replace(/\bwhats\b/g, 'what is').replace(/\bhows\b/g, 'how is').replace(/\b(whos|who is)\b/g, 'who is')
      .replace(/\bi'm\b/g, 'i am').replace(/\bi've\b/g, 'i have').replace(/\bwon't\b/g, 'will not').replace(/\bcan't\b/g, 'can not')
      .replace(/\b(did|has|have|is|does|are|do|was)n'?t\b/g, '$1 not').replace(/'s\b/g, '').replace(/'/g, '')
      .replace(/(\d),(\d{3})\b/g, '$1$2').replace(/\s[-\u2013\u2014]\s/g, ' to ').replace(/[^a-z0-9/]+/g, ' ').replace(/\/(?!\d)|(^|[^\d])\//g, '$1 ').replace(/\s+/g, ' ').trim() + ' ';
  }
  // the way people write a text ("humana $ this yr", "cb last mo"): read as the whole word, unless it is somebody's name
  const TEXTED = { yr: 'year', yrs: 'years', mo: 'month', mos: 'months', mth: 'month', mths: 'months', mnth: 'month', wk: 'week', wks: 'weeks', qtr: 'quarter', rn: 'right now', r: 'are', u: 'you', ur: 'your', bday: 'birthday', bdays: 'birthdays', cb: 'chargeback', cbs: 'chargebacks',
    comm: 'commission', comms: 'commissions', comish: 'commission', pmt: 'payment', pmts: 'payments', pymt: 'payment', est: 'estimated', wat: 'what', wats: 'what is', wut: 'what', whos: 'who is', whens: 'when is', wheres: 'where is', tmrw: 'tomorrow', tmw: 'tomorrow', tmr: 'tomorrow', tomorow: 'tomorrow', yday: 'yesterday', ppl: 'people', biz: 'business',
    soa: 'scope of appointment', soas: 'scopes of appointment', yoy: 'versus last year', mom: 'versus last month', thru: 'through', til: 'until', abt: 'about', pls: 'please', plz: 'please', pol: 'policy', pols: 'policies', appts: 'appointments', stmt: 'statement', stmts: 'statements', acct: 'client', accts: 'clients', b4: 'before', gonna: 'going to', gotta: 'have to', whats: 'what is', hows: 'how is' };
  const spelled = (s, names) => ' ' + s.trim().split(' ').map(w => (Object.prototype.hasOwnProperty.call(TEXTED, w) && !names.has(w) ? TEXTED[w] : w)).join(' ') + ' ';
  // the same question said another way: read as the way below understands
  const LINE = '((?:dental|vision|med supps?|medigap|medicare advantage|ma|mapd|pdp|part d|drug plans?|annuit(?:y|ies)|life insurance|hospital(?: indemnity)?|cancer|final expense)(?: (?:plan|policy))?)';
  const SAID = [
    [/ six figures /, ' 100000 '], [/^ (?:what is )?(?:my )?(?:churn|attrition|cancell?ation)(?: rate)? /, ' what is my lapse rate '], [/^ (?:is there )?anything (?:important|urgent|due|i (?:have|need) to do) (?=today|tomorrow|this week)/, ' what should i do '], [/^ (?:can|could|may|should) i (?:take|have) (tomorrow|(?:next |this |on )?(?:monday|tuesday|wednesday|thursday|friday)|(?:next|this) week) off /, ' what do i have to do $1 '], [/ who has not had (?:a|an|their)(?: annual)? review(?: yet)?(?: this year| lately)? /, ' who needs a review '], [/ what is my growth(?: rate)? /, ' how fast am i growing '], [/^ who (?:is|was) the last (?:client|person|one) (?:that )?i (called|texted|emailed|visited|contacted|talked to|saw) /, ' who did i $1 last '], [/ what should i do first /, ' what should i do today '], [/ what (?:did|have) i (?:write|wrote|written) (?=(?:on|this|last|in|today|yesterday|since) )/, ' what did i sell '], [/ which clients? (?:had (?:a )?|got |was |were |has been |have been )?(?:charge ?backs?|charged back) /, ' who charged back '],
    [/ carriers (?:am i|i am) (?:appointed|contracted) (?:with|by) /, ' carriers do i have '], [/ how many annuities do i have /, ' how many annuity policies do i have '],
    [/^ how much (?:(?:should|must) i|do i (?:need|have) to|(?:should|must) i (?:need|have) to) (?:sell|write|make) (?:each|every|a|per) (week|month|day) /, ' what do i need to sell a $1 to reach my goal '],
    [/ (?:both|together|combined) /, ' '], [/ (?:not counting|not including|excluding|except(?: for)?|other than|apart from|leaving out|minus) /, ' without '], [/^ (?:everything|all|total|income) without /, ' how much did i make without '],
    [/ did (my (?:\w+ ){1,3})(?:go|went) (?:up|down) /, ' $1up or down '], [/ why was ((?:\w+ ){1,2})(good|bad|low|high|slow) /, (m, a, b) => (/so $/.test(a) ? m : ` why was ${a}so ${b} `)], [/ why did i make (?:less|more|so little|so much) /, ' why was my pay so low '],
    [/ (best|worst) day (?!of|to|for)/, ' $1 check '], [/ how (?:long|many years) have i been (?:an? (?:insurance )?agent|selling(?: insurance)?|in (?:the )?(?:insurance )?business|in insurance|doing this) | how old is my (?:book|business) /, ' when was my first statement '],
    [/ what do i have (?=(?:on )?(?:today|tomorrow|this week|next week|(?:next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day) )(?:on )?/, ' what do i have to do '], [/ follow ?ups (?:that are |are )?due (?=today|tomorrow|this|next|by)/, ' follow ups '], [/ (?:late|past due) follow ?ups /, ' overdue follow ups '],
    [/ (?:saved|put away|put back) (?=(?:up )?for (?:my )?(?:taxes|tax) )/, ' set aside '], [/ tax bill /, ' tax '],
    // putting money away for later: which plan and which year is all that matters of it
    [/^(?!.* (?:who|clients?|did|have i) ).* (sep ira|sep plan|(?:solo |individual )?401 ?k|retirement (?:plan|account|savings|contribution)s?) .*$/, (m, k) => `${/ (?:when|deadline|until|too late|still) /.test(m) ? ' when' : ' how much'} ${/401/.test(k) ? 'solo 401k' : /sep/.test(k) ? 'sepira' : 'retirement plan'}${(/ (?:20\d\d|last year|this year) /.exec(m) || [''])[0].trimEnd()} `],
    [new RegExp(` who (?:needs|could use|might need|might want|would want|still needs) (?:an? )?${LINE} $`), ' clients without $1 '], [new RegExp(` who (?:can|could|should) i (?:sell|offer|pitch|cross sell) (?:an? )?${LINE}(?: to)? $`), ' clients without $1 '],
    [/^ (?:who (?:can|could|should) i cross ?sell(?: to)?|cross ?sell(?:ing)?(?: opportunit(?:y|ies)| list| ideas)?) $/, ' clients with only one policy '],
    [/ (?:what (?:is )?(?:my |the )?)?(?:average )?(?:cost|price) (?:per|of (?:a|each)) (?:new )?(?:client|customer) | (?:how much|what) (?:does|do|did) (?:a|an|each|every|one) (?:new )?(?:client|customer) cost(?: me)?(?: to get)? | (?:customer |client )acquisition costs? | (?:what (?:is|does) )?(?:the |it )?costs? (?:me )?to get (?:a|one) (?:new )?(?:client|customer) /, ' cost per sale '],
    [/ (how many (?:\w+ ){0,3}(?:sales|policies|apps|applications|plans|annuities|enrollments)) did i (?:make|do|get|close|have|land|book) /, ' $1 did i write '], [/ how much of my (income|pay|money|earnings) (?:comes|came|is coming) from /, ' how much of my $1 is from '], [/ (?:max|maximum) commissions? /, ' most commission '], [/ (?:what (?:is|are) )?(?:the )?cms (?:max(?:imum)?s?|cap|caps|limits?)(?: commissions?| pay| rates?)? $/, ' what is the most commission on medicare advantage '], [/ (most|max|maximum)(?: that| amount)? (?:a |the |any )?(?:carriers?|compan(?:y|ies)|they) (?:may|can|could|is allowed to|are allowed to) pay(?: me)? (?:for|on) /, ' most commission on '], [/ how many (?:policies|applications|apps|sales) do i need for (?=my goal )/, ' how many policies do i need to hit '], [/ what do i (?:need|have) to (?:sell|write) to (?=(?:hit|make|reach) my goal )/, ' how many policies do i need to '],
    [/^ (?:so )?(?:what is|what|whats|who is) (?:next|now|up next|first)(?: up| today| to do)? /, ' what should i do today '], [/ (?:my |the )?(?:next )?(?:quarterly|estimated) (?:tax )?(?:payments?|taxes|estimates?|tax) /, ' my next tax payment '], [/^ how much (?:do|should|must|can) i (?:set|put|keep|save) (?:aside |away |back )?(?:for taxes )?(?:from|of|out of|on|for) (?:each|every|my|a) (?:\w+ )?(?:check|paycheck|deposit|statement|commission|week)s? /, ' how much should i set aside for taxes '],
    [/ when (?:will|do|am|should) i (?:get|be|getting) paid (?:again|next)(?: time)? /, ' when is my next check '], [/^ who (?:should|can|could|do) i (?:call|ask|talk to) about (?:an? |their )?(dental|vision|dental and vision|life|life insurance|final expense|hospital|hospital indemnity|part d|drug plans?|annuit(?:y|ies))(?: coverage| insurance| plans?)? /, ' clients without $1 '],
    [/^ (?:which|what|whose) (?:policies|plans|clients|policy|client|ones) (?:are|is) (?:about to|going to|likely to|probably going to) (?:lapse|cancel|leave|end|quit) /, ' who is at risk of leaving '], [/^ (am i (?:free|busy|available|open) (?:\w+ )?\w+) at \d{1,2}(?: \d\d)?(?: ?[ap]m)? $/, ' $1 '],
    [/^ (?:text|dial|ring|phone) (?!me |them |back |every|all |my |clients? |number )(\w+ \w+)(?: now| today)? $/, ' phone number $1 '],
    [/ am i missing (?:any |a |some )?(?:pay|payments?|money|commissions?|residuals?) | (?:who|which carriers?|did (?:anyone|anybody|any carrier|someone|somebody)) miss(?:ed)? (?:a |any |my )?payments? /, ' missing payments '], [/ (?:how much|what) (?:did|do|will) i (?:keep|have left|clear|take home) after (?:my )?tax(?:es)?(?= )/, ' what is my net after taxes '], [/ sells? (?:the )?(?:least|fewest) /, ' worst product for policies written '], [/ (?:pending|outstanding) (app(?:lication)?s) /, ' unpaid $1 '], [/ did i miss (?:a|any) (statements?) /, ' are any statements missing '],
    [/^ (?:what is new|what is going on|what did i miss|anything (?:new|i need to know|i should know)) $/, ' what changed '], [/ (?:about to|likely to|going to) lapse | at risk of lapsing /, ' at risk '],
    [/ (?:which|what|list my|my) carriers (?:do i (?:work with|have|sell|sell for|write for) )?$/, ' list my carriers '], [/ how many (carriers|companies) (?:do i (?:work with|have|sell for|write for|sell)|pay me|paid me) /, ' how many carriers '],
    [/ in my (?:whole |entire )?(?:life|lifetime|career) /, ' of all time '], [/ how (?:long|many (?:days|weeks|months)) (?:has it been |is it )?since (?=(?:my|the|i) )(?:my |the )?last /, ' when was my last '], [/ what was (?=my last (?:chargeback|sale) $)/, ' when was '],
    [/ what (?:percent|percentage|share) of my (book|policies|business) /, ' how much of my $1 '], [/ (?:what )?(?:percent|percentage|share) of my (income|pay|money|earnings|commissions?)((?: (?:this year|last year|so far|in 20\d\d))?) (?:is|are|was|comes|come|came)(?: from)? /, ' how much of my $1$2 is '], [/ (?:most|least) profitable /, m => (/most/.test(m) ? ' best ' : ' worst ')],
    [/^ (?:how much|what) do i (?:make|earn|get)(?: paid)? (?:on|for|from|per) (?:an? |each |every |one )?((?:\w+ ){0,3}?)(?:policy|sale|app|application|plan) $/, ' average $1commission per application '], [new RegExp(`^ (?:how much|what) (?:do|will|would) i (?:make|earn|get)(?: paid)? (?:on|for|from|per|off) (?:an? |each |every |one )${LINE} $`), ' average $1 commission per application '], [/^ how much is (?:an? |one |each )((?:\w+ ){1,3})worth to me $/, ' average $1commission per application '],
    [/ how is (january|february|march|april|may|june|july|august|september|october|november|december) look(?:s|ing)? /, ' what does $1 look like '], [/ how is (?=(?:\w+ ){1,3}look(?:s|ing)? )(.*?) look(?:s|ing)? /, ' how was $1 '], [/ how is (?=(?:january|february|march|april|may|june|july|august|september|october|november|december) )/, ' how was '],
    [/ (?:has|have) (?:i |we )?not (?:been |i been )?(called|texted|contacted|talked to|spoken to|spoken with|heard from) /, ' have not i $1 '], [/ have (i|we) not (called|texted|contacted|talked to|spoken to|spoken with|heard from) /, ' have not $1 $2 '],
    [/ (tax(?:es)?) (?:i )?owe[ds]? /, ' $1 due '], [/ with (two|three|four|five|2|3|4|5) (?=polic)/, ' with $1 or more '], [/ do i have (?:in total|total|altogether|all together|overall) /, ' do i have '], [/ (?:clients|people) (?:who )?have not paid /, ' clients stopped paying '],
    [/ am i having a (?:good|bad|great|slow) (year|month|week) /, ' how is this $1 going '], [/ should i work on /, ' should i do '], [/ (aep|oep) (?:numbers|results) /, ' how did $1 go '], [/ needed (?=(?:for|to) )/, ' do i need '], [/ (call) first /, ' $1 '], [/ if i (?:sold|sell)(?= (?:today|now|right now|out|it) | $)/, ' if i sold my book'],
    [/ (?:pay|paid|paying) (?:me )?(?:right|correctly|short|in full|enough|what (?:they|it) (?:owe|should)(?: me)?) /, ' shorted me '], [/ cost me (?:the )?most (?:in |with )?(?:chargebacks|clawbacks) /, ' had the biggest chargebacks '], [/^ how big is my (?:book|business)(?: of business)? /, ' how many clients do i have '],
    [/^ how (?:are|is) (my (?:\w+ ){1,3})(?:trending|doing|looking|coming along) /, ' are $1up or down '], [/ who (?:should|can|could|do|shall) i (?:visit|see|call on|meet|drop in on|stop by)(?: with)? (?=(?:in|near|around) )/, ' who lives '], [/ how many statements (?:are there|do i have|have i (?:added|uploaded|loaded)|did i (?:add|upload|load)) /, ' how many statements of all time '],
    [/ did i (?:beat|top|pass|do better than) /, ' am i up or down from '], [/ (?:become|became) (?:a |my )?(?:client|customer) /, ' start '], [/^ (?:what )?(?:percent|percentage|share) of (?:my )?(?:clients|people|customers) (?:left|have left|i lost|have i lost|did i lose|leave|i lose) /, ' what is my lapse rate '],
    [/^ (?:what )?(?:percent|percentage|share) of (?:my )?(?:clients|people|customers) (?:stay|stayed|stay with me|stick around|i keep|do i keep|did i keep) /, ' what is my retention rate '], [/ (?:what is )?my effective tax rate /, ' what is my tax percent of profit '],
    [/^((?: (?:what|is|my|the|an?))*) average ((?:\w+ ){0,3}?)(?:commission|advance)(?: (?:size|amount))? $/, ' what is my average $2commission per application '], [/^ (?:what|how much) (?:would|will|could|might) (?:someone|somebody|a buyer|anyone|people|another agent) (?:pay|give)(?: me)? for my (?:book|business|agency|clients)(?: of business)? $/, ' how much is my book worth '], [/^((?: (?:what|is|my|the|an?))*) average commission (?:for|on|of|from|per) (?:an? |each |every |one )?((?:\w+ ){1,3})$/, ' what is my average $2commission per application '], [/^ how many (?:of my )?(?:prospects|leads) (?:turned into|became|become|turn into|were turned into) (?:clients|customers) /, ' what is my close rate '], [/^ (?:how many (?:new )?(clients|customers) did i (?:gain|add|pick up)) /, ' how many new clients did i get '], [/ what (?:has )?changed since (?:last (?:month|time|week|statement|check)|the last (?:statement|check|time)) /, ' what changed '], [/ how much true ?ups? (?:am i owed|is owed|are owed|do they owe me|is due|are due) /, ' true ups '], [/ who (?:should|do|must) i (?:need to |have to )?review(?: (?:before|by|for) aep| next| first)? /, ' who needs a review '], [/^ how much (?:is|do i have) pending $/, ' pending pay '],
    [/ who (?:started|joined|signed up)(?: with me)? (?=(?:this|last|in) )/, ' new clients '], [/ am i (?:free|busy|available|open) (?=(?:today|tomorrow|this|next|on|mon|tues|wednes|thurs|fri|satur|sun))/, ' what are my appointments '],
    [/ (?:biggest|largest|highest) commission (?:check |statement )?/, ' biggest check '], [/^ (?:my |the )?next (?=(?:\w+ ){0,3}(?:payday|pay ?check|check|statement|deposit|payment) $)/, ' when is my next '],
  ];
  // "what is a chargeback", "what does persistency mean": the word itself, not his own figure for it
  const MEANS = [
    [/^(?:residuals?|renewals?|residual income)$/, 'Residual', 'What a carrier keeps paying you, usually every month, for as long as the client keeps the policy.', 'residuals'],
    [/^(?:chargebacks?|charge backs?|clawbacks?)$/, 'Chargeback', 'Commission a carrier takes back because a client left too soon after it paid you up front.', 'chargebacks'],
    [/^(?:advances?|commission advances?|new business|first year commissions?)$/, 'New business', 'Commission paid up front when a policy starts. If the client leaves too soon, some of it can be charged back.', 'newbusiness'],
    [/^(?:persistency|retention|persistency rate|retention rate)$/, 'Persistency', 'How many of your policies are still paying after a while. The higher, the better.', 'retention'],
    [/^(?:lapses?|lapsed policy|lapse rate)$/, 'Lapse', 'A policy that ended, so it stopped paying you residuals.', 'retention'],
    [/^(?:run ?rate|residual run ?rate)$/, 'Run rate', 'What a whole year would come to if things stayed the way they are now.', 'projections'],
    [/^(?:book of business|book value|book)$/, 'Book of business', 'All your clients and the residuals they pay you. Its value is what another agent might pay to take it over.', 'value'],
    [/^(?:net|net pay|take ?home|take ?home pay)$/, 'Take-home pay', 'What reached you: new business, residuals and bonuses, less chargebacks.', 'month'],
    [/^(?:overrides?|downlines?)$/, 'Downline and override', 'Your downline is the agents under you. An override is what you earn on what they sell.', 'downline'],
    [/^(?:aep|annual enrollment(?: period)?)$/, 'AEP', 'The Annual Enrollment Period, October 15 to December 7, when anyone with Medicare can change plans for January 1.', 'season'],
    [/^(?:oep|open enrollment(?: period)?)$/, 'OEP', 'January 1 to March 31, when somebody already in a Medicare Advantage plan can change once.', 'season'],
    [/^(?:sep|special enrollment(?: period)?)$/, 'SEP', 'A Special Enrollment Period: a chance to change plans at another time of year, after a move or losing other coverage, for example.', 'season'],
    [/^(?:med supp?s?|medigap|medicare supplements?|medicare supplement plans?)$/, 'Med Supp', 'A policy that pays costs Original Medicare leaves to the client, such as deductibles and coinsurance. Also called Medigap.', 'products'],
    [/^(?:ma|mapd|medicare advantage(?: plans?)?|part c)$/, 'Medicare Advantage', 'A private plan that covers what Medicare Parts A and B cover, often with drug coverage and extras.', 'products'],
    [/^(?:pdp|part d|part d plans?|drug plans?)$/, 'Part D', 'Prescription drug coverage for people with Medicare, sold by private companies.', 'products'],
    [/^(?:scopes?(?: of appointments?)?(?: rules?| law)?|48 hours? (?:rule|wait))$/, 'Scope of Appointment', 'A form a person signs before you talk about Medicare Advantage or Part D plans. It says which kinds you may discuss. The 48 hour wait after signing is gone.', 'soa'],
    [/^true ?ups?$/, 'True-up', 'The second part of a first Medicare Advantage plan’s commission. The carrier pays the renewal amount first, about half, and the rest once Medicare’s report shows it was their first plan.', 'rates'],
    [/^ahip$/, 'AHIP', 'Yearly Medicare training that most carriers ask for before you can sell their Medicare plans.', 'ready'],
    [/^(?:e and o|errors and omissions(?: insurance)?|e and o insurance)$/, 'E&O', 'Errors and omissions insurance. It protects you if a client says a mistake of yours cost them money.', 'ready'],
    [/^1099(?: ?necs?| forms?|s)?$/, '1099-NEC', 'The tax form a company sends you early in the year, with what it paid you the year before.', 'yearend'],
    [/^(?:guaranteed issue|birthday rules?)$/, 'Guaranteed issue', 'A time when a company has to sell somebody a Med Supp policy without health questions. In some states there is one around their birthday every year.', 'touch'],
    [/^(?:annuity|annuities)$/, 'Annuity', 'A contract with an insurance company: money is paid in now, and it grows or pays an income later.', 'products'],
    [/^(?:final expense|final expense (?:insurance|policy|plan)|burial insurance)$/, 'Final expense', 'A small whole life policy, usually enough for a funeral and last bills, with few or no health questions.', 'products'],
    [/^(?:hospital indemnity|hospital indemnity (?:plan|policy|insurance)|hip)$/, 'Hospital indemnity', 'A policy that pays the client a set amount for a day or a stay in the hospital. Often sold beside a Medicare Advantage plan.', 'products'],
    [/^(?:irmaa|income related monthly adjustment(?: amount)?)$/, 'IRMAA', 'What people with a higher income pay on top of the usual Part B and Part D premiums. Medicare goes by the tax return of two years before.', 'periods'],
    [/^(?:npn|national producer number)$/, 'NPN', 'National Producer Number: the one number that stands for you with every state and carrier. nipr.com looks it up by name.', 'ready'],
    [/^(?:fmo|imo|nmo|upline|field marketing organization)$/, 'FMO', 'The agency between you and the carriers. It gets you contracts and help, and is paid an override on what you sell.', 'rates'],
    [/^(?:extra help|lis|low income subsidy)$/, 'Extra Help', 'A Medicare program that lowers Part D premiums and drug costs for people with a low income. Also called LIS.', 'periods'],
    [/^(?:d ?snps?|dual (?:special needs )?plans?|dual eligible(?: special needs plan)?)$/, 'D-SNP', 'A Medicare Advantage plan for people who have both Medicare and Medicaid.', 'products'],
    [/^(?:donut hole|doughnut hole|coverage gap|part d (?:donut hole|coverage gap))$/, 'Donut hole', 'A gap in Part D coverage that ended in 2025. Now there is a yearly limit on what a client pays for covered drugs.', 'periods'],
    [/^(?:t65|turning 65)$/, 'Turning 65', 'The seven months around a 65th birthday when most people can first sign up for Medicare.', 't65'],
  ];
  function meaning(s) {
    const m = /^ (what is|what are|what does|what do|define|explain|(?:what is )?(?:the )?(?:meaning|definition) of) (an? |the |the word |the term )?(.+?)( means?| stands? for)?(?: exactly)? $/.exec(s); if (!m) return null;
    const e = MEANS.find(x => x[0].test(m[3])); if (!e) return null;
    return { sure: !!m[4] || /^an? $|word|term/.test(m[2] || '') || !/^what is$/.test(m[1]) || /^(?:sep|ahip|aep|oep|e and o|true ?ups?|scope of appointment(?: rules?| law)?|48 hours? (?:rule|wait)|guaranteed issue|birthday rules?)$/.test(m[3]), r: { kind: 'word', value: null, head: e[1], line: e[2], rows: [], note: '', view: e[3], client: null, asks: true } };
  }
  // Medicare's own numbers (mednum.js): "what is the part b deductible", "hospital deductible in 2026". Only said with a word no pay has.
  const NUMBERS = [
    ['b_ded', /\b(?:part b|medicare|doctors?) deductibles?\b|\bdeductible (?:for|of|on) (?:part b|medicare|doctors?)\b/], ['a_ded', /\b(?:part a|hospital(?: stay)?|inpatient) deductibles?\b|\bdeductible (?:for|of|on) (?:part a|(?:an? |the )?hospital)\b/],
    ['a_snf', /\bskilled nursing|\bsnf\b|\bnursing home (?:cost|coinsurance|a day)/], ['a_61', /\bhospital (?:coinsurance|copay|a day)|\bday 61\b|\bcoinsurance (?:for|in) (?:the |a )?hospital\b/], ['a_prem', /\bpart a (?:premium|cost|price)|\b(?:cost|price|premium) (?:of|for) part a\b|\bhow much is part a\b/],
    ['b_prem', /\bpart b (?:premium|cost|price)|\b(?:cost|price|premium) (?:of|for) part b\b|\bhow much (?:is|does) part b\b/],
    ['d_cap', /\b(?:part d|drugs?|prescriptions?|rx) (?:out of pocket|cap|maximum|max|limit)|\b(?:out of pocket|cap|maximum|max|limit|the most they pay) (?:\w+ ){0,2}(?:part d|drugs?|prescriptions?)\b/], ['d_ded', /\b(?:part d|drug(?: plan)?|prescription|rx) deductibles?\b|\bdeductible (?:for|of|on) (?:part d|drugs?|prescriptions?)\b/],
    ['g_hd', /\bhigh deductible(?: plan)?(?: (?:f|g))?\b|\bhdg\b|\bdeductible (?:for|of|on) (?:high deductible )?(?:plan )?(?:f|g)\b/], ['g_k', /\bplan k\b/], ['g_l', /\bplan l\b/],
    ['c_in', /\bmoop\b|\b(?:max(?:imum)?|limit|cap) out of pocket\b|\bout of pocket (?:max(?:imum)?|limit|cap)\b/],
  ];
  function mednumber(s, D, today) {
    const M = D.mednum; if (!M || / my (?:pay|income|commissions?|residuals?) /.test(s)) return null; const hit = NUMBERS.find(x => x[1].test(s)); if (!hit) return null; const r = M.rows.find(x => x.k === hit[0]), y = / (20\d\d) /.exec(s), at = y ? +y[1] : / last year /.test(s) ? +today.slice(0, 4) - 1 : / next year /.test(s) ? +today.slice(0, 4) + 1 : M.year;
    if (at !== M.year && !(at === M.year - 1 && r.was)) return null; const usd = v => '$' + (v % 1 ? N2 : N0).format(v), old = at !== M.year, pick = x => (old ? x.was : x.v), per = x => (x.per ? ' ' + x.per : '');
    return { kind: 'mednum', value: pick(r), head: usd(pick(r)) + per(r), line: `${r.g === 'g' ? 'Medigap ' + (r.k === 'g_hd' ? 'h' + r.l.slice(1) : r.l) : r.g === 'c' ? 'Medicare Advantage: t' + r.l.slice(1) : r.l}, ${at}`, rows: M.rows.filter(x => x.g === r.g && x !== r).map(x => ({ l: x.l, v: usd(pick(x)) + per(x) })), note: old ? `It is ${usd(r.v)} in ${M.year}.` : r.was ? `It was ${usd(r.was)} in ${M.year - 1}.` : '', view: 'periods', client: null };
  }
  const resaid = s => SAID.reduce((t, [re, to]) => t.replace(re, to), s);
  const words = s => norm(s).trim().split(' ').filter(Boolean);
  // one letter wrong, missing, extra or two swapped
  function near(a, b) {
    if (a === b) return true;
    const la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    let i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    let j = 0; while (j < la - i && j < lb - i && a[la - 1 - j] === b[lb - 1 - j]) j++;
    const ra = la - i - j, rb = lb - i - j;
    return (ra <= 1 && rb <= 1) || (ra === 2 && rb === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
  }

  const FAMILIES = [
    ['Medicare Advantage', 'Medicare Advantage', /\b(?:medicare advantage|advantage plans?|advantage|mapd|part c|ma plans?|ma)\b/],
    ['Med Supp', 'Med Supp', /\b(?:medicare supplements?|med ?supps?|medigap|supplements?|supps?)\b/],
    ['Part D (PDP)', 'Part D', /\b(?:part d|pdps?|drug plans?|prescription plans?)\b/],
    ['Dental / Vision', 'Dental and Vision', /\b(?:dental(?: (?:and |or )?vision)?|vision|dvh)\b/],
    ['Hospital / Supplemental', 'Hospital', /\b(?:hospital(?: indemnity)?|indemnity|cancer|supplemental)\b/],
    ['Life / Final Expense', 'Life', /\b(?:life insurance|whole life|final expense|life|fe)\b/],
    ['Annuity', 'Annuity', /\b(?:annuity|annuities)\b/],
  ];
  const SHORT = { 'Medicare Advantage': 'MA', 'Part D (PDP)': 'Part D', 'Dental / Vision': 'Dental', 'Hospital / Supplemental': 'Hospital', 'Life / Final Expense': 'Life' };
  const MEDICARE = ['Medicare Advantage', 'Med Supp', 'Part D (PDP)'];
  // other names for a carrier: [what people type, how its name starts on the statements]
  const ALSO = [[/\b(?:uhc|united ?health ?care|united|aarp)\b/, /^(united|uhc|aarp)/], [/\b(?:mutual of omaha|mutual|omaha|moo)\b/, /^(mutual of omaha|united of omaha)/],
    [/\b(?:blue cross|bcbs|anthem|blue shield)\b/, /^(anthem|blue|bcbs)/], [/\b(?:wellcare|well care|centene)\b/, /^(wellcare|centene)/], [/\b(?:silver ?script|aetna)\b/, /^(aetna|silver ?script)/]];
  // words of a carrier's name that don't say which carrier it is
  const COMMON = /^(the|of|and|american|national|life|health|healthcare|insurance|company|co|inc|group|mutual|united|financial|senior|first|new|care|plans?|assurance|general|standard|security|western|states?|one)$/;

  // kinds of cost, by the words for them, where they mean nothing else (Expenses' own names and the everyday ones)
  const KINDS = [['marketing', /\b(?:marketing|advertising|ads?|mailers?|postcards?|seminars?|events?)\b/], ['eo', /\b(?:e and o|e&o|licen[sc](?:e|es|ing)|ahip)\b/], ['crm', /\b(?:crm|software|subscriptions?)\b/], ['staff', /\b(?:staff|assistant|va)\b/],
    ['meals', /\b(?:meals?|lunch(?:es)?|dinners?|food)\b/], ['parking', /\b(?:parking|tolls?)\b/], ['travel', /\b(?:travel|hotels?|flights?)\b/], ['office', /\b(?:office|postage|stamps?|printing)\b/], ['gas', /\b(?:gas|fuel|repairs?)\b/]];
  // what the words ask about; a word is taken once, so the longer, clearer phrases come first
  const CONCEPTS = [
['window', /\b(?:birthday|switch(?:ing)?) (?:rules?|windows?)\b(?: (?:is |are )?(?:now )?open\b)?|(?<!back |backs |days? |\d )\bwindows?\b(?: (?:is |are )?(?:now )?open\b)?|\bguaranteed issue\b|\b(?:can|could|may|able to|allowed to) (?:switch|change)\b(?: (?:their|his|her|a)\b)?|\b(?:with no|without)(?: any)? (?:health questions?|underwriting)\b|\b(?:can|could|may) (?:i|we) still (?:enroll|sign up|sign|move|switch|write|sell)\b/],
    ['doing', /\bhow (?:am i|are we) doing\b|\bhow (?:is|are) (?:my |the )?(?:business|things|book)(?: (?:going|doing|looking))?\b|\bhow is (?:it|everything) going\b|\bhow (?:was|were)\b|\bhow did (?:i|we) do\b|\bhow did (?=.* go\b)|\b(?:summary|overview|recap)\b|\bhow is (?=(?:my |the |this )?(?:year|month) )/],
    ['t65', /\b(?:turn(?:s|ing|ed)? 65|t65|(?:is|be|are) 65|new to medicare|age(?:s|ing)? in(?:to medicare)?)\b/],
    ['quiet', /\b(?:who|which clients|which people|clients|people)? ?(?:have|has|did|do) not (?:i |we )?(?:heard? from (?:me|us)|talk(?:ed)? to|spoken (?:to|with)|call(?:ed)?|text(?:ed)?|contact(?:ed)?|reach(?:ed)? out to|been in touch(?: with)?)(?: me| us)?(?: (?:in|for)(?: (?:over|more than|the last|at least))? (?:a|an|\d{1,3}|two|three|four|six|nine|twelve|couple of) (?:days?|weeks?|months?|years?)| (?:in|for) (?:a while|a long time|ages|too long|forever)| lately| recently)?(?= )/],
    // when I last talked to somebody, and what was said (their name is in the question: aboutClient)
    ['talk', /\b(?:did|have|had|was|were) (?:i|we) (?:last |ever |even )?(?:talk(?:ed)?|sp(?:eak|oke|oken)|call(?:ed)?|text(?:ed)?|email(?:ed)?|see|seen|visit(?:ed)?|meet|met|hear|heard|contact(?:ed)?|reach(?:ed)?(?: out)?|check(?:ed)? in|been in touch|in touch)(?: (?:to|with|from|on))?(?= #)(?: # last\b)?|\blast (?:talk(?:ed)?|spoke|call(?:ed)?|contact(?:ed)?|touch|conversation|chat|visit|time (?:i|we) (?:talked|spoke|called|texted|saw|met|visited|heard))(?: (?:to|with|from|was))?(?= #)|(?<=# )(?:last (?:call|contact|touch|talk|conversation|visit))\b/],
    ['seen', /\b(?:who|which (?:clients|people)|how many (?:clients|people)) (?:did|have|had) (?:i|we) (?:talk(?:ed)?|sp(?:eak|oke|oken)|call(?:ed)?|text(?:ed)?|see|seen|visit(?:ed)?|meet|met|contact(?:ed)?|reach(?:ed)?(?: out)?|check(?:ed)? in)(?: (?:to|with|on))?\b/],
    ['mydid', /\bwhat (?:did|have) (?:i|we) (?:do|done|get done|got done)\b/],
    ['notes', /\b(?:notes?|what (?:did|does|do) # (?:say|said|want|wants|need|ask|tell)(?: (?:about|for))?\b|what (?:did|do) i (?:write|note|know)(?: down)?(?= (?:about|on|for) #))\b/],
    ['whatif', /\bwhat (?:happens|would happen|if)(?: if)?\b(?=.*\b(?:leaves?|left|lose|lost|drops?|goes|quits?|pulls? out)\b)|\b(?:would|could|will|do) i lose if\b/],
    ['aftertax', /\bafter (?:my |all |the )?tax(?:es)?\b/],
    ['rival', /\b(?:went|gone|go|goes|moved?|moving|switched|left)(?: me)? (?:to|with|for) (?:another|a different|a new|an other|other|new) (?:agents?|brokers?|agency|agencies)\b|\b(?:lost|lose|losing) (?:\w+ )?to (?:another|other|a different) (?:agents?|brokers?|agency|agencies)\b/],
    ['mayleave', /\b(?:(?:most |more )?likely to|might|may|could|about to|going to|at risk (?:of|to)) (?:leave|leaving|cancel(?:l?ing)?|lapse|lapsing|quit(?:ting)?|drop(?:ping)?|lose|losing)(?: (?:me|us|soon|next|their (?:plan|policy|policies)|a policy))*\b|\b(?:clients?|people|customers?) at risk\b/],
    ['whyleft', /\b(?:why|(?:what (?:is|are) )?(?:the |my )?(?:main |top |biggest |most common |usual )?reasons?(?: that| why| for)?)(?: (?:do|did|have|are|is|my|i|we|the|they|people|clients?|customers?|policies|#))* (?:leave|leaving|left|lapses?|lapsed|lapsing|cancel(?:l?ed|l?ing)?|lose|losing|lost|quit|drop(?:ped|ping)?)\b(?: (?:clients?|customers?|people|policies|them|me))?/],
    ['priceleft', /\b(?:leave|leaving|left|lapsed?|cancel(?:l?ed)?|lost?|quit|dropped)(?: (?:me|clients?|people|policies))? (?:because of|due to|over|after|for) (?:an? |the |their )?(?:higher |increased |rising )?(?:prices?|costs?|premiums?|rates?)(?: (?:increases?|hikes?|raises?|went up))?\b/],
    ['ratechg', /\b(?:cuts?|cutting|raised?|raises|raising|lower(?:ed|ing)?|reduced?|increased?|changed?)(?: (?:my|the|their|its|our))?(?: (?:commission|new business|renewal|residual))? (?:rates?|commissions?)\b|\b(?:rate|commission) (?:cuts?|changes?|raises?|increases?|decreases?)\b|\b(?:rates?|commissions?) (?:went|gone|go|going) (?:up|down)\b/],
    ['short', /\b(?:under ?pa(?:id|y|ys|ying|yments?)|short(?:ed|ing|s|changed|changing)?(?= me\b)|paid (?:me )?(?:too little|less than (?:they|it) should|short))\b/],
    ['depend', /\b(?:too )?(?:depend(?:ent|ing|s)?|reliant|rely(?:ing)?|concentrated)(?: too (?:much|heavily))?(?: (?:on|in|with)(?: just| only)? (?:one|1|a single|any one)(?: carrier| company)?)?(?= )/],
    ['oldest', /\b(?:oldest|longest[- ]standing|been (?:with|a client of) (?:me|us) (?:the )?longest)\b/],
    ['refer', /\b(?:referr(?:als?|ed|ers?|ing)|refers?)\b/],
    ['n1099', /\b1099(?: ?necs?| forms?|s)?\b/],
    // questions about one page: the goal, taxes, the trip, the seasons, what changed, what is due (answered by onePage)
    ['reach', /\bhow (?:close|far|near)\b|\b(?:reach|hit|meet|make|short of)(?= (?:my |the |our )?goals?\b)|\bto go\b|\b(?:qualif(?:y|ied|ying))\b/],
    ['goal', /\b(?:goals?|targets?)\b/],
    ['aside', /\b(?:set|put|setting|putting) (?:aside|away)\b|\bsave(?= (?:up )?for (?:my )?tax)/], ['tax', /\b(?:(?:quarterly |estimated )?tax(?:es)?|quarterlies|irs)\b/],
    ['trip', /\b(?:convention(?: trip)?|incentive trip|trip|points?|pts)\b/],
    ['season', /\b(?:aep|oep|(?:annual|open)(?: open)? enrollment(?: (?:period|season))?|enrollment (?:period|season)|enrollment(?= (?:opens?|starts?|begins?|ends?|closes?)\b))\b/],
    ['days', /\bdays (?:until|till|before|left|to)\b/],
    ['why', /\bwhy(?: (?:did|has|have|does|is) not)?\b|\bwhat (?:has |have |is |was )?(?:changed|different|happened)\b/],
    ['focus', /\bfocus(?: on)?\b|\bhow (?:can|do|could|should) (?:i|we) (?:make|earn) more(?: money)?\b|\bwhat (?:should|can|could) i do to (?:grow|(?:make|earn) more(?: money)?)\b|\bhow (?:can|do|could|should) i grow\b/],
    ['single', /\b(?:only|just)(?: have| has| got)? (?:one|1|a single)\b/],
    ['multi', /\b(?:more than|over|at least) (?:one|1|two|2|three|3|four|4|five|5)\b(?= (?:active )?(?:polic|plan|coverage))|\bmore than (?:one|1)\b|\b(?:two|2|three|3|four|4|five|5) or more\b|\bmultiple\b|\bseveral\b/], ['only', /\bonly\b/],
    ['topsell', /\b(?:sell|sold|write|wrote) (?:the )?(?:most|best)(?: of)?\b|\bsells (?:the )?(?:most|best)\b|\bbest ?sell(?:er|ers|ing)\b/],
    ['began', /\b(?:did i start|(?:have )?i been (?:doing this|at this|in (?:this )?business))\b/], ['first', /\b(?:very )?first(?! (?:year|half|quarter|\d|two|three))\b/],
    ['todo', /\b(?:coming up (?=today|tomorrow|this week|next week)|to ?dos?|agenda|tasks?|due|(?:have|need|got) to (?:do|get done)|should i (?:do|be doing)|on my (?:list|plate|calendar))\b/],
    ['dispute', /\bdisput(?:e|es|ed|ing)\b/], ['owed', /\b(?:am i|are we|i am|we are|money) (?:still )?owed\b|\bowed(?: to)? me\b/],
    ['review', /\b(?:reviews?|reviewed)\b/], ['scope', /\bscopes?(?: of (?:appointments?|appts?))?\b/], ['trueup', /\btrue ?ups?\b/], ['nest', /\b(?:sepira|solo 401k|retirement plan)\b/],
    ['profit', /\bprofits?\b|\bafter (?:my |all |all my )?(?:expenses|costs)\b/],
    ['team', /\b(?:downline|overrides?|agents?)\b/],
    ['ready', /\b(?:ahip|certif(?:y|ied|ications?)|licen[sc](?:es?|ed|ing)|e and o)\b/], ['expire', /\bexpir(?:e|es|ed|ing)\b|\brenew\b/],
    ['gone', /\bmissing (?:any |some )?(?:statements?|1099s?)\b|\bstatements? (?:is |are |am i )?missing\b/],
    ['part', /\bhow much of my\b/],
    ['lapse', /\b(?:stopped|quit) paying\b/],
    // the agent's own work: costs and drives, prospects, appointments (a client called Miles is still a name: ask())
    ['dial', /\b(?:best|good|right) (?:time|hour)s?(?: of (?:the )?day)? (?:to|for) (?:call(?:s|ing)?|dial(?:ing)?)\b|\b(?:when|what time|what hour) (?:should i call|(?:do|will) (?:people|clients|they|most people) (?:pick up|answer)(?: the phone| most)*)\b|\bhow many (?:calls|dials) (?:does it take|do i need|per|for (?:a|each|every|one))\b|\bhow many (?:calls|dials) (?:did|have) (?:i|we) (?:make|made|do|done)\b|\b(?:calls|dials) (?:i |we )?(?:made|make)\b|\bhow many (?:people |clients )?(?:did|have) i reach(?:ed)?\b|\bhow many (?:calls|dials)(?= (?:this|last|today|yesterday)\b)/],
    ['deduct', /\b(?:write ?offs?|written off|deduct(?:ible|ions?|s)?)\b/],
    ['appt', /\b(?:appointments?|appts?|meetings?)\b/],
    ['miles', /\b(?:miles?|mileage|drives?|drove|driven|driving)\b/],
    ['spend', /\b(?:spends?|spent|spending|costs?|(?<!final )expenses?)\b/],
    ['lead', /\b(?:prospects?|leads?)\b/],
    ['source', /\b(?:sources?|(?:come|came|coming) from|where(?= .*\b(?:come|came|coming)\b))\b/],
    ['won', /\b(?:won|wins?|conversion|winning|clos(?:e|ed|ing)(?= (?:rate|this|last|in|so|today|yet)\b)|close(?= $))\b/],
    ...KINDS.map(([k, re]) => ['k:' + k, re]),
    ['many', /\b(?:how many|number of|count of|count)\b/],
    ['tenure', /\bhow long\b|\bsince when\b/],
    ['much', /\b(?:how much|how big|what amount)\b/],
    ['premup', /\b(?:premiums?|prices?)(?: that| which)?(?: just| has| have| did)? (?:went|gone|go|goes|going|rose|rise|risen) ?(?:up)?\b|\b(?:premium|price|rate) (?:increases?|hikes?|raises?)\b|\b(?:higher|increased) (?:premiums?|prices?)\b|\brais(?:ed|es|ing|e) (?:their |its |the |my )?(?:clients )?(?:premiums?|prices?)\b/],
    ['mycontract', /\b(?:what |as |like )?(?:less than |under |below |by |to |against |short of |right by )?(?:my |the |our )?(?:contract(?:ed)?|commission) (?:says?|pays?|levels?|schedules?|rates? says?)\b|\b(?:less than |under |below |by |to |against |short of )?(?:my |the |our )contracts?(?: says?| rates?)?\b/],
    ['nopay', /\b(?:pays?|paying|paid) (?:me )?(?:nothing|zero|no (?:commissions?|residuals?|money))\b|\b(?:do|does) not pay (?:me )?(?:any |a )?(?:commissions?|residuals?)\b|\b(?:ended|stopped|dropped|cut) (?:my |the |all |paying )?(?:commissions?)\b|\bnon ?commissionable\b/],
    ['without', /\b(?:do|does|did) not (?:currently )?have(?: any| a| an)?\b|\bwithout(?: any| a| an)?\b|\bwith no\b|\bhave no\b|\bhas no\b|\b(?:but|and) (?:no|not)(?: a| an| any)?\b|\b(?:is|are) missing\b/],
    ['newcli', /\bnew (?:clients?|customers?|people)\b/],
    ['late', /\b(?:has|have|did|does|is) not (?:paid|pay|paying|sent|been paid)\b|\bnot paid\b|\bunpaid\b|\bwaiting to be paid\b|\b(?:is |are )?(?:late|overdue)\b|\bowes?(?: me)?\b|\bmissing (?:pay|payments?|money)\b|\bstill waiting on\b/],
    ['risk', /\b(?:still )?(?:un ?earned|not (?:yet )?earned)(?: yet)?\b|\bat risk\b|\bsafe\b(?: from)?|\bgoing to (?:be|get) charged back\b|\b(?:could|can|might|may) (?:i |we )?(?:still )?(?:be charged back|get charged back|charge back|take back|be clawed back|lose|claw back)\b/],
    ['cb', /\b(?:charge ?backs?|charged ?back|charging back|charges? back|claw ?backs?|clawed back|claw back|(?:took|take|taken|taking) back)\b/],
    ['adv', /\bnew (?=#)|\b(?:new business|advances?|first year(?: commissions?)?|up ?front|new sales|production)\b/],
    ['residual', /\b(?:residuals?|renewals?|recurring(?: income)?|passive(?: income)?)\b/],
    ['bonus', /\bbonus(?:es)?\b/],
    ['call', /\b(?:waiting (?:on|for) (?:me|us|a call|my call)|follow ?ups?|reach out|call back|call|calls|contact|check in(?: with)?|talk to)\b/],
    ['bday', /\b(?:birthdays?|born|bday)\b/],
    ['mail', /\be ?mail(?: address)?\b/], ['addr', /\b(?:(?:mailing |home |street )?address|lives?|living)\b/],
    ['phone', /\b(?:phone(?: number)?|cell(?: ?phone)?(?: number)?|telephone|number for)\b/],
    ['worth', /\b(?:worth|value|valued|s(?:ell|old|elling) (?:my |the )?book|sell it for)\b/],
    ['project', /\bon (?:track|pace)(?: for| to)?\b|\brun ?rate\b|\blook like\b|\b(?:project(?:ed|ion|ions)?|forecast(?:ed)?|predict(?:ed|ion)?|expect(?:ed|ing)?|estimated?)\b|\b(?:end|finish|close)(?: out)? (?:up )?(?:the |this )?year(?: (?:at|with))?\b|\b(?:by |at )?(?:the )?(?:year end|end of (?:the |this )?year)\b|\b(?:am i |are we )?going to\b|\bwill (?:i|we)\b/],
    ['retain', /\blapse rate\b|\b(?:persistency|retention|retain(?:ed)?|stay|stays|stayed|staying|stick(?: around)?|keeps?(?= (?:my |their |the )?(?:clients?|people|policies|most|longest|best)\b)|longest)\b/],
    ['rate', /\b(?:rate|percent|percentage|share)\b/],
    ['lapse', /\b(?:lapsed?|lapses|lapsing|left(?: me)?|leaves?|leaving|lost|lose|losing|dropped|drops?|cancell?ed|cancels?|gone|termed|terminated|quit|disenrolled|stopped)\b/],
    ['write', /\b(?:write|wrote|written|writing|sold|sell|sales?|bought|buy|purchased?|enroll(?:ed|ments?|s)?|apps?|applications?|sign(?:ed)? up|signed|submit(?:ted)?|new policies|new policy|new plans?|placed)\b/],
    ['active', /\b(?:active|in ?force|on the books|current)\b/],
    ['by', /\b(?:by|per|each|every|for each) (?=(?:carrier|company|month|week|quarter|statement|check|product|line|client|policy|year)\b)/],
    ['statement', /\b(?:statements?|pay ?checks?|checks?|paydays?|deposits?)\b/],
    ['pay', /\b(?:make|makes|made|making|earn|earns|earned|earning|earnings|income|revenue|commissions?|paid|pays?|paying|payments?|money|net|brought in|bring in|brings in|take ?home|(?:took|taking|bring|brought|bringing) home|collected|gross(?:ed)?)\b/],
    ['policy', /\b(?:policy|policies|plans?|coverages?)\b/],
    ['client', /\b(?:clients?|customers?|members?|people|person)\b/],
    ['carrier', /\b(?:carriers?|company|companies|insurers?)\b/],
    ['product', /\b(?:product lines?|products?|lines? of business|lines?|type|types|kinds?)\b/],
    ['best', /\b(?:best|biggest|highest|top|largest|most|strongest|record|busiest)(?: (?:\d{1,2}|three|four|five|six|seven|eight|nine|ten))?\b/],
    ['worst', /\b(?:worst|lowest|smallest|least|slowest|weakest|fewest)\b/],
    ['avg', /\b(?:on average|average|avg|typical(?:ly)?|usual(?:ly)?|normal(?:ly)?)\b/],
    ['versus', /\b(?:compared?(?: (?:to|with))?|comparison|vs|versus|than|against|up or down|(?:am i|are we|is it|am i doing) (?:up|down)|(?:going|gone|trending) (?:up|down)|ahead(?: of)?|behind|lower|higher|grow|grew|growing|grown|growth|better|worse|more or less|doing (?:more|better|worse)|growth rate|how fast(?: is| are)?|more|stack(?:s|ed|ing)? up(?: against| to| with)?|so (?:high|low|good|bad|slow|big|small))\b/],
    ['month', /\bmonth(?:s|ly)?\b/], ['week', /\bweek(?:s|ly)?\b/], ['quarter', /\bquarters?\b/], ['year', /\byear(?:s|ly)?\b/],
    ['when', /\b(?:when|how often|what (?:day|date|time)|which (?:day|date)|how soon)\b/],
    ['next', /\b(?:next|upcoming|coming up|coming)\b/],
    ['last', /\b(?:last|latest|most recent|newest|recent)\b/],
    ['who', /\b(?:who|whom|whose|names?)\b/],
    ['which', /\bwhich\b/], ['what', /\bwhat\b/],
    ['have', /\b(?:have|has|with|on)\b/],
    ['need', /\b(?:should|need|needs|needed|today)\b/],
    ['list', /\b(?:list|show|see|tell|give|find)\b/],
    ['starts', /\b(?:starts?|started|begins?|opens?|ends?|closes?|finish(?:es)?)\b/],
  ];
  const PAGE = new Set(['goal', 'aside', 'tax', 'trip', 'season', 'why', 'todo', 'dispute', 'owed', 'review', 'scope', 'trueup', 'nest', 'profit', 'team', 'ready', 'expire', 'gone', 'single', 'part', 'focus', 'multi', 'first', 'began', 'aftertax']);
  const OWN = new Set(['dial', 'deduct', 'appt', 'miles', 'spend', 'lead', 'source', 'won']);
  const STOP = new Set(('i me my mine we our ours us you your the a an is are was were be been being am do does did had will would can could to of for from in at by and or but so far any all it its '
    + 'that this those these there please how get got gets getting total totals amount amounts out off up now right currently yet already just only still about around roughly really actually hey hi ok okay roost histak '
    + 'book business if they them their he she his her as into over back down per during time times much many some one ones anyone anybody everyone everybody everything anything someone soon where did went go going come came coming brought bring total sum entire whole ago let know until till done finished want wondering looking').split(' '));

  // ---- dates in words ----
  const M_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const Y_RE = '(20\\d\\d|this year|last year)';
  const NUM = { a: 1, one: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, thirty: 30, sixty: 60, ninety: 90 };
  const N_RE = '(\\d{1,3}|' + Object.keys(NUM).join('|') + ')';
  const monthNo = w => MON.findIndex(m => m.toLowerCase() === w.slice(0, 3)) + 1;

  // The period at the start of s, or null: { len, from, to, label, unit, ... }. label reads after an amount ("in June 2026").
  function atom(s, C) {
    const T = C.today, ty = +T.slice(0, 4), tm = +T.slice(5, 7);
    const yr = w => (w === 'this year' ? ty : w === 'last year' ? ty - 1 : +w);
    const at = re => { const m = new RegExp('^(?:' + re + ')(?= )').exec(s); return m; };
    const month = (y, m, len, more) => ({ len, from: mk(y, m, 1), to: mk(y, m, daysIn(y, m)), label: `in ${MONTH[m - 1]} ${y}`, unit: 'month', month: m, ...more });
    const quarter = (y, q, len, more) => ({ len, from: mk(y, q * 3 - 2, 1), to: mk(y, q * 3, daysIn(y, q * 3)), label: `in Q${q} ${y}`, unit: 'quarter', ...more });
    const year = (y, len, more) => ({ len, from: mk(y, 1, 1), to: mk(y, 12, 31), label: y === ty ? 'this year so far' : `in ${y}`, unit: 'year', year: y, set: true, ...more });
    const days = (from, to, label, unit, len) => ({ len, from, to, label, unit, set: true });
    let m;
    if ((m = at('today'))) return days(T, T, 'today', 'day', m[0].length);
    if ((m = at('tomorrow'))) return days(addDays(T, 1), addDays(T, 1), 'tomorrow', 'day', m[0].length);
    if ((m = at('yesterday'))) return days(addDays(T, -1), addDays(T, -1), 'yesterday', 'day', m[0].length);
    if ((m = at('(?:on |last |this |next |on next |this past |on last )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)'))) {   // the last one, today included unless it is "last"
      const d = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(m[1]), back = (new Date(ms(T)).getUTCDay() - d + 7) % 7 || (/last/.test(m[0]) ? 7 : 0), day = addDays(T, -back); return { ...days(day, day, onDay(day), 'day', m[0].length), wd: true };
    }
    if ((m = at('(this|last|next) week'))) {
      const mon = addDays(T, -((new Date(ms(T)).getUTCDay() + 6) % 7)), a = addDays(mon, m[1] === 'last' ? -7 : m[1] === 'next' ? 7 : 0);
      return { ...days(a, addDays(a, 6), m[1] + ' week', 'week', m[0].length), prev: 7 };
    }
    if ((m = at('(?:so far )?(this|the current|my|the|last|next) month(?: so far| to date)?'))) {
      const d = addMonths(mk(ty, tm, 1), m[1] === 'last' ? -1 : m[1] === 'next' ? 1 : 0), y = +d.slice(0, 4), mo = +d.slice(5, 7);
      return month(y, mo, m[0].length, { set: true, label: m[1] === 'last' || m[1] === 'next' ? `in ${MONTH[mo - 1]} ${y}` : `in ${MONTH[mo - 1]} ${y}` });
    }
    if ((m = at('(this|last) quarter'))) { let q = Math.ceil(tm / 3), y = ty; if (m[1] === 'last') { q--; if (!q) { q = 4; y--; } } return quarter(y, q, m[0].length, { set: true }); }
    if ((m = at('(?:so far this year|this year so far|this year to date|this year|year to date|ytd|the year|my year|year so far)'))) return year(ty, m[0].length);
    if ((m = at('(?:last|the previous|the prior) year'))) return year(ty - 1, m[0].length);
    if ((m = at('next year'))) return year(ty + 1, m[0].length);
    if ((m = at('(?:the )?(?:last|past|previous) ' + N_RE + ' (day|week|month|year)s?')) || (m = at('(?:the )?(?:last|past|previous) couple (?:of )?(day|week|month|year)s?'))) {
      const n = m[2] ? (NUM[m[1]] || +m[1]) : 2, u = m[2] || m[1]; if (!n) return null;
      const from = u === 'day' ? addDays(T, 1 - n) : u === 'week' ? addDays(T, 1 - 7 * n) : addDays(addMonths(T, u === 'year' ? -12 * n : -n), 1);
      return days(from, T, `in the last ${n === 1 ? u : n + ' ' + u + 's'}`, 'last', m[0].length);
    }
    if ((m = at('(?:the )?(?:next|coming) ' + N_RE + ' (day|week|month)s?')) || (m = at('(?:the )?(?:next|coming) couple (?:of )?(day|week|month)s?'))) {
      const n = m[2] ? (NUM[m[1]] || +m[1]) : 2, u = m[2] || m[1]; if (!n) return null;
      return days(T, u === 'day' ? addDays(T, n) : u === 'week' ? addDays(T, 7 * n) : addMonths(T, n), `in the next ${n === 1 ? u : n + ' ' + u + 's'}`, 'next', m[0].length);
    }
    if ((m = at('(?:lately|recently|these days)'))) return days(addDays(addMonths(T, -3), 1), T, 'in the last 3 months', 'last', m[0].length);
    if ((m = at('(?:the )?past (week|month|year)'))) return days(m[1] === 'week' ? addDays(T, -6) : addDays(addMonths(T, m[1] === 'year' ? -12 : -1), 1), T, `in the last ${m[1] === 'week' ? '7 days' : m[1] === 'year' ? '12 months' : 'month'}`, 'last', m[0].length);
    if ((m = at('(?:all time|of all time|all together|altogether|in total|overall|ever|lifetime|since (?:i|we) started|since the (?:start|beginning)|to date)'))) return days('0000-01-01', T, 'of all time', 'all', m[0].length);
    if ((m = at('(?:q([1-4])|(first|second|third|fourth|last|1st|2nd|3rd|4th) quarter)(?: of)?(?: (?:the|my) year| ' + Y_RE + ')?'))) {
      const q = m[1] ? +m[1] : { first: 1, second: 2, third: 3, fourth: 4, last: 4 }[m[2]] || +m[2][0];
      let y = m[3] ? yr(m[3]) : ty; if (!m[3] && mk(y, q * 3 - 2, 1) > T) y--;
      return quarter(y, q, m[0].length, { set: !!m[3] });
    }
    if ((m = at('(first|second) half(?: of)?(?: (?:the|my) year| ' + Y_RE + ')?'))) {
      const a = m[1] === 'first' ? 1 : 7; let y = m[2] ? yr(m[2]) : ty; if (!m[2] && mk(y, a, 1) > T) y--;
      return { len: m[0].length, from: mk(y, a, 1), to: mk(y, a + 5, a === 1 ? 30 : 31), label: `in the ${m[1]} half of ${y}`, unit: 'half', set: !!m[2] };
    }
    if ((m = at(M_RE + ' (\\d{1,2})(?:st|nd|rd|th)?(?: ' + Y_RE + ')?')) || (m = at('(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?'))) {
      const mo = /\d/.test(m[1]) ? +m[1] : monthNo(m[1]), d = +m[2]; if (mo < 1 || mo > 12 || d < 1) return null;
      let y = m[3] ? (/^\d\d$/.test(m[3]) ? 2000 + +m[3] : yr(m[3])) : ty; if (!m[3] && mk(y, mo, d) > T) y--;
      if (d > daysIn(y, mo)) return null;
      const iso = mk(y, mo, d); return { len: m[0].length, from: iso, to: iso, label: 'on ' + long(iso), unit: 'day', month: mo, set: !!m[3] };
    }
    if ((m = at('(?:(last|this) )?' + M_RE + '(?:(?: of)? ' + Y_RE + ')?'))) {
      const mo = monthNo(m[2]); let y = m[3] ? yr(m[3]) : ty;
      if (!m[3] && (mo > tm || (m[1] === 'last' && mo === tm))) y--;
      return month(y, mo, m[0].length, { set: !!m[3] });
    }
    if ((m = at('(?:the year )?(20\\d\\d)'))) return year(+m[1], m[0].length);
    if ((m = at('(?:on |from |in )?(?:my |the )?(?:last|latest|most recent|newest) (?:statement|pay ?check|check|deposit)')) && C.last) return days(C.last, C.last, `on your newest statement (${long(C.last)})`, 'statement', m[0].length);
    return null;
  }
  const withYear = (p, y) => { if (p.unit === 'month') return { ...p, from: mk(y, p.month, 1), to: mk(y, p.month, daysIn(y, p.month)), label: `in ${MONTH[p.month - 1]} ${y}` }; const f = y + p.from.slice(4), t = y + p.to.slice(4); return { ...p, from: f, to: t, ...(p.unit === 'quarter' ? { label: p.label.replace(/\d{4}$/, y) } : {}) }; };

  // Every period in the words, taken out of them: { list: [period], rest }.
  function periods(s, C) {
    const list = [], two = /\b(?:compared?|comparison|vs|versus|against)\b/.test(s); let out = ' ', i = 1;
    const after = (str, p) => str.slice(p.len + 1);
    while (i < s.length) {
      const cut = s.slice(i); let hit = null, m, a, b;
      if ((m = /^(?:from |between )?/.exec(cut)) && (m[0] || !two) && (a = atom(cut.slice(m[0].length), C))) {
        const rest = after(cut.slice(m[0].length), a), j = (m[0] === 'between ' ? /^(?:and|to) / : /^(?:to|through|thru|until|till) /).exec(rest);
        if (j && (b = atom(rest.slice(j[0].length), C)) && a.unit !== 'all' && b.unit !== 'all') {
          if (!a.set && b.set) { const y = +b.from.slice(0, 4); a = withYear(a, y); if (a.from > b.from) a = withYear(a, y - 1); }
          else if (!a.set && a.from > b.from) a = withYear(a, +b.from.slice(0, 4) - 1);
          if (a.from <= b.to) hit = { len: m[0].length + a.len + 1 + j[0].length + b.len, from: a.from, to: b.to, label: `from ${span(a.from, b.to)}`, unit: 'range', set: true };
        }
      }
      if (!hit && (m = /^(since|after|starting|before|until|up to) (?:the (?:start|end|beginning) of )?/.exec(cut)) && (a = atom(cut.slice(m[0].length), C)) && a.unit !== 'all') {
        const w = m[1], L = m[0].length + a.len;
        if (w === 'since' || w === 'starting') hit = { len: L, from: a.from, to: C.today, label: 'since ' + long(a.from), unit: 'range', set: true };
        else if (w === 'after') hit = { len: L, from: addDays(a.to, 1), to: C.today, label: 'since ' + long(addDays(a.to, 1)), unit: 'range', set: true };
        else hit = { len: L, from: '0000-01-01', to: w === 'before' ? addDays(a.from, -1) : a.to, label: 'up to ' + long(w === 'before' ? addDays(a.from, -1) : a.to), unit: 'range', set: true };
      }
      if (!hit) hit = atom(cut, C);
      if (hit) { list.push(hit); out += '# '; i += hit.len + 1; continue; }
      const sp = s.indexOf(' ', i); out += s.slice(i, sp + 1); i = sp + 1;
    }
    // "q1 vs q2 last year": the year said at the end is the year of both, unless that day is still to come
    if (list.length === 2 && list[0].unit === list[1].unit && (list[0].unit === 'month' || list[0].unit === 'quarter') && !list[0].set && list[1].set) { const y = +list[1].from.slice(0, 4), t = withYear(list[0], y), l = { len: list[0].len }; if (t.from !== list[1].from) list[0] = Object.assign(l, t.from > C.today ? withYear(list[0], y - 1) : t); }
    return { list, rest: out };
  }

  // ---- the book ----
  let kept = null;   // the book last asked about: the Search box asks again on every key
  function readBook(D, today) {
    if (kept && kept.D === D && kept.today === today) return kept;
    const S = (D.series || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const list = (D.clients && D.clients.list) || [];
    return (kept = { D, today, S, list, first: S.length ? S[0].date : null, last: S.length ? S[S.length - 1].date : null,
      names: list.map(c => { const p = String(c.client).split(','); return { c, last: words(p[0]), first: words(p.slice(1).join(' ')) }; }) });
  }
  // money by carrier and product, one row a statement: [date, carrier, family, new business, residual, chargebacks]
  function split(C) {
    if (C.split) return C.split;
    const k = C.D.book_split || { dates: [], carriers: [], families: [], rows: [] };
    return (C.split = k.rows.map(r => ({ date: k.dates[r[0]], carrier: k.carriers[r[1]], family: k.families[r[2]], adv: r[3], residual: r[4], cb: r[5] })));
  }
  const inP = (d, p) => !!d && d >= p.from && d <= p.to;
  const FIELD = { net: 'net', adv: 'advances', residual: 'residual', bonus: 'bonus' };
  const METRIC = {
    net: { name: 'Take-home pay', view: 'overview' }, adv: { name: 'New business', view: 'newbusiness' },
    residual: { name: 'Residuals', view: 'residuals' }, cb: { name: 'Chargebacks', view: 'chargebacks' }, bonus: { name: 'Bonuses', view: 'bonuses' }, count: { name: 'Policies written', view: 'newbusiness' },
  };
  function splitRows(C, p, f) { return split(C).filter(r => inP(r.date, p) && (!f.carriers.length || f.carriers.includes(r.carrier)) && (!f.families.length || f.families.includes(r.family))); }
  const splitOf = (r, metric) => (metric === 'net' ? r.adv + r.residual + r.cb : r[metric] || 0);
  const written = (C, p, f) => policiesOf(C).filter(x => polMatch(x, f) && inP(x.first_written, p));
  function amount(C, metric, p, f) {
    if (metric === 'count') return written(C, p, f).length;
    if (metric === 'cb' || f.carriers.length || f.families.length) return round2(sum(splitRows(C, p, f), r => splitOf(r, metric)));
    return round2(sum(C.S.filter(s => inP(s.date, p)), s => s[FIELD[metric]]));
  }
  const nStatements = (C, p) => new Set(C.S.filter(s => inP(s.date, p)).map(s => s.date)).size;
  const policiesOf = C => C.pols || (C.pols = C.list.flatMap(c => (c.detail || []).map(d => ({ ...d, client: c.client }))));
  // still paying, but sold before the first statement: in force like the others, so they count with them
  const soldBefore = C => C.before || (C.before = (C.D.policies || []).filter(p => p.before && !policiesOf(C).some(x => x.policy === p.policy)).map(p => ({ client: p.client, carrier: p.carrier, family: p.type, status: 'Yes', residual: p.total, chargebacks: 0 })));
  const live = d => d.status === 'Yes' || !!d.unpaid;   // with the client: it pays a residual, or its carrier pays none any more (nopay.js)
  const polMatch = (d, f) => (!f.carriers.length || f.carriers.includes(d.carrier)) && (!f.families.length || f.families.includes(d.family));

  // "how many plan g clients", "who has a ppo": the kind of plan, read off the plans' names, in force; with a carrier if one is named. null: another question.
  const PLANKIND = [['PPO', /\bppos?\b/], ['HMO', /\bhmos?\b/], ['D-SNP', /\bd ?snps?\b|\bdual (?:plans?|snps?)\b/], ['C-SNP', /\bc ?snps?\b/], ['PFFS', /\bpffs\b/]], KIND_IN = { PPO: /\bPPO\b/, HMO: /\bHMO\b/, 'D-SNP': /\bD-?SNP\b|\bDUAL\b/, 'C-SNP': /\bC-?SNP\b/, PFFS: /\bPFFS\b/ };
  const PLANWORDS = new Set('who which how many clients client people members policies policy has have with on a an the my i do is are in force active list show me of plan plans medicare advantage med supp supplement supplements medigap medsupp # what all still got there'.split(' '));
  function planned(s, C) {
    let m = /\b(?:high deductible )?plan ([b-dfgk-n])\b|\b(?:supp|supplement|medigap) (?:plan )?([a-dfgk-n])\b/.exec(s), is, what; const all = C.pols ? C.pols : policiesOf(C);
    if (m) { const L = (m[1] || m[2]).toUpperCase(), hd = /high deductible/.test(s), re = new RegExp('\\b(?:PLAN|SUPP(?:LEMENT)?|MEDIGAP)(?: HD| HIGH DED\\w*)? ' + L + '\\b'); is = d => d.family === 'Med Supp' && re.test(String(d.product).toUpperCase()) && (!hd || /\bHD\b|HIGH DED/i.test(d.product)); what = (hd ? 'high deductible ' : '') + 'Plan ' + L; }
    else { const k = PLANKIND.find(x => (m = x[1].exec(s))); if (!k) return null; is = d => d.family === 'Medicare Advantage' && KIND_IN[k[0]].test(String(d.product).toUpperCase()); what = k[0]; }
    let left = (s.slice(0, m.index) + ' # ' + s.slice(m.index + m[0].length)).split(' ').filter(w => w && w !== 'high' && w !== 'deductible' && !PLANWORDS.has(w)); if (!/ (?:who|clients?|people|members|policies|policy|many|list) /.test(s)) return null;
    const names = [...new Set(all.map(p => p.carrier))].filter(n => words(n).some(w => w.length > 3 && left.includes(w))); left = left.filter(w => !names.some(n => words(n).includes(w))); if (left.length) return null;
    const hit = all.filter(d => live(d) && is(d) && (!names.length || names.includes(d.carrier))), g = groupBy(hit, x => x.client), pol = / (?:policies|policy) /.test(s), of = [...names, what].join(' ');
    return { kind: 'planned', value: pol ? hit.length : g.length, head: !hit.length ? 'None' : pol ? count(hit.length, 'policy', 'policies') : count(g.length, 'client'), line: `In force with ${names.length || /Plan /.test(what) ? '' : what === 'HMO' ? 'an ' : 'a '}${of}`, rows: g.slice(0, 8).map(x => ({ l: nameOf(x.k), v: hit.find(d => d.client === x.k).carrier, client: x.k })), note: 'Read from the plans’ names on your statements.', view: 'policies', client: null };
  }

  // Short questions with one plain answer somewhere in the summary: households, policy anniversaries, how often a carrier pays, policies a client. null: another question.
  function plain(s, D, C, today) {
    let m; const q = s.trim();
    if (/^(?:(?:how many|who are my|which are my|list my|my|show me my|what) )?(?:couples|households|families)(?: (?:do i have|are there|do i look after|i have))?$/.test(q)) { const H = D.referrals && D.referrals.households; if (!Array.isArray(H)) return null;
      return { kind: 'homes', value: H.length, head: count(H.length, 'household'), line: 'Two or more clients of yours who belong together', rows: H.slice(0, 8).map(h => ({ l: h.members.map(x => nameOf(x.client)).join(' and '), v: h.residual_annual > 0 ? money(h.residual_annual) + ' a year' : '', client: h.members[0].client })), note: 'By last name and when they came to you, or as you put them together on Referrals.', view: 'referrals', client: null }; }
    if (/ anniversar(?:y|ies) /.test(s) && /^(?:(?:whose|who has an?|which|what|any|list|show me|when are the|how many|are there any|upcoming|policy|client|next|my|have|do i have) )*(?:policy |policies )?anniversar(?:y|ies)(?: (?:is|are|do i have|coming up|coming|next|up|soon|due|this week|next week|this month|next month|today|in the next \d+ days))*$/.test(q)) { const A = D.retention && D.retention.anniversaries; if (!A || !Array.isArray(A.list)) return null;
      const d = Date.parse(today + 'T00:00:00Z'), wd = new Date(d).getUTCDay(), mon = today.slice(0, 7), nm = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 1)).toISOString().slice(0, 7), n = (m = / next (\d+) days/.exec(s)) ? +m[1] : 30;
      const [from, to, say] = / today$/.test(' ' + q) ? [today, today, 'Today'] : / this week/.test(s) ? [today, addDays(today, 6 - wd), 'The rest of this week'] : / next week/.test(s) ? [addDays(today, 7 - wd), addDays(today, 13 - wd), 'Next week'] : / this month/.test(s) ? [today, mon + '-31', 'The rest of this month'] : / next month/.test(s) ? [nm + '-01', nm + '-31', 'Next month'] : [today, addDays(today, n), `In the next ${n} days`];
      const l = A.list.filter(x => x.date >= from && x.date <= to); return { kind: 'annivs', value: l.length, head: count(l.length, 'policy anniversary', 'policy anniversaries'), line: say, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.client), v: `${short(x.date)}, ${x.family}`, client: x.client })), note: 'The days their plans renew, when prices usually change.', view: 'retention', client: null }; }
    if ((m = /^(?:who|which (?:carriers?|compan(?:y|ies))|what (?:carriers?|compan(?:y|ies))|carriers? (?:that|who)) pays? (?:me )?(weekly|every week|monthly|every month|once a month|twice a month|quarterly|every quarter|yearly|once a year|every year)$/.exec(q)) && D.paycal && Array.isArray(D.paycal.carriers)) { const k = /week/.test(m[1]) ? 'every' : /twice/.test(m[1]) ? 'twice' : /month/.test(m[1]) ? 'monthly' : /quarter/.test(m[1]) ? 'quarterly' : 'yearly', l = D.paycal.carriers.filter(c => c.kind === k && c.status !== 'stopped' && (k !== 'every' || /week/i.test(c.when)));
      return { kind: 'paysevery', value: l.length, head: l.length ? count(l.length, 'carrier') : 'None', line: `${l.length === 1 ? 'Pays' : 'Pay'} you ${{ every: 'every week', twice: 'twice a month', monthly: 'once a month', quarterly: 'once a quarter', yearly: 'once a year' }[k]}`, rows: l.slice(0, 8).map(c => ({ l: c.carrier, v: c.when })), note: 'Learned from the days their pay came.', view: 'paycal', client: null }; }
    // who has no phone, email or address here, who prefers Spanish, who was never called: read off the clients in force
    const P = D.lists && D.lists.people, T = D.touch && D.touch.clients; const ppl = (l, line, none) => ({ kind: 'people', value: l.length, head: l.length ? count(l.length, 'client') : 'Nobody', line: l.length ? line : none, rows: l.slice(0, 8).map(x => ({ l: x.name || nameOf(x.client), v: x.y > 0 ? money(x.y) + ' a year' : '', client: x.client })), note: 'Clients with a policy in force, the ones who pay you most first.', view: 'touch', client: null });
    const L = P && P.filter(x => x.on).sort((a, b) => b.y - a.y || (a.name < b.name ? -1 : 1));
    if (L && (m = /^(?:(?:who|which|what|clients?|people|list|show me|how many|is|are|my|do i have|have i got|that|customers?) )*(?:(?:missing|without|with no|has no|have no|do not have|does not have|i do not have|need) (?:an? |any |their |the )?(phone|cell|mobile|email|e mail|mailing address|address|birthday|birth date)(?: numbers?| address(?:es)?| on file| saved| listed)*)(?: for)?$/.exec(q))) { const k = /mail$/.test(m[1]) && m[1] !== 'mailing address' ? 'email' : /address/.test(m[1]) ? 'address' : /birth/.test(m[1]) ? 'birthday' : 'phone number', by = {}; for (const c of T || []) by[c.client] = c;
      if (k === 'email' && !T) return null; return ppl(L.filter(x => (k === 'email' ? !(by[x.client] && by[x.client].email) : k === 'address' ? !x.a : k === 'birthday' ? !x.b : !x.p)), `With no ${k} saved`, `Without ${k === 'phone number' || k === 'birthday' ? 'a' : 'an'} ${k}: every client has one saved`); }
    if (L && /^(?:(?:who|which|clients?|people|list|show me|how many|my|do i have|that|all) )*(?:(?:speaks?|prefers?|wants?) spanish|spanish(?: speaking| speakers?)?)(?: clients?| people| do i have)*$/.test(q)) return ppl(L.filter(x => x.es), 'Who prefer Spanish', 'Nobody is marked as preferring Spanish yet');
    if (L && /^(?:(?:who|which|clients?|people|list|how many|that|customers?) )*(?:have )?(?:i )?(?:have )?never (?:i )?(?:been )?(?:called|talked to|contacted|spoken to|spoken with|reached)$/.test(q)) return ppl(L.filter(x => !x.u), 'With no call, text or visit noted yet', 'Every client was in touch with you at least once');
    if (/^(?:what is )?(?:the )?(?:(20\d\d) )?(?:irs |standard |business )*(?:mileage|mile) (?:rate|deduction)(?: (?:for |in )?(20\d\d|this year|last year))?$|^how much (?:can i (?:deduct|write off)|is the irs) (?:per|a|for a|each) mile$/.test(q) && D.costs && D.costs.mile) { const y = (/\b20\d\d\b/.exec(q) || [/ last year/.test(s) ? String(+today.slice(0, 4) - 1) : today.slice(0, 4)])[0], R = D.costs.mile, l = R.filter(x => x.from.startsWith(y)); if (!l.length || y > D.costs.mile_to.slice(0, 4)) return null; const now = y === today.slice(0, 4) ? l.filter(x => x.from <= today).pop() || l[0] : l[l.length - 1];
      return { kind: 'mile', value: now.cents, head: `${now.cents}¢ a mile`, line: `The IRS rate for business miles${l.length > 1 ? ` from ${long(now.from)}` : ` in ${y}`}`, rows: R.filter(x => x !== now).reverse().map(x => ({ l: `From ${short(x.from)}, ${x.from.slice(0, 4)}`, v: x.cents + '¢' })), note: 'Drives on Expenses count at the rate of their day.', view: 'expenses', client: null }; }
    if (q === 'pending pay' && D.pending) return { kind: 'pend', value: D.pending.latest_total || 0, head: D.pending.count ? money(D.pending.latest_total) : 'Nothing', line: D.pending.count ? `On your newest pending statement, ${short(D.pending.latest_date)}` : 'No pending statement is in', rows: [], note: '', view: 'month', client: null };
    if (/ what should i (?:write|sell) /.test(s)) return unsure([], s);
    if (/^(?:how many|average|what is the average|average number of) (?:policies|plans|products)(?: (?:do i have|does a client have|does each client have|are there))? ?(?:per|for each|for every|a|each)? ?(?:client|customer|person)?(?: on average| have)?$/.test(q) && / (?:per|each|every|a|average) /.test(s) && / (?:client|customer|person) /.test(s)) { const l = policiesOf(C).concat(soldBefore(C)).filter(x => live(x)), who = new Set(l.map(x => x.client)).size; if (!who) return null; const many = {}; for (const x of l) many[x.client] = (many[x.client] || 0) + 1; const two = Object.values(many).filter(x => x > 1).length;
      return { kind: 'perclient', value: round2(l.length / who), head: `${(l.length / who).toFixed(1)} policies`, line: 'In force, for each client on average', rows: [{ l: 'Policies', v: N0.format(l.length) }, { l: 'Clients', v: N0.format(who) }, { l: 'With two or more', v: `${N0.format(two)}, ${Math.round(100 * two / who)}%` }], note: '', view: 'clients', client: null }; }
    return null;
  }

  // ---- what it takes, and what comes by itself: "how many policies to make 100k", "if I stopped selling", who has been here longest ----
  // A sum for the year: what came in, the residuals still to come at today's pace, and what new business would have to bring,
  // in applications like those of the last twelve months. A carrier or a product in the line is not weighed here: unsure.
  const SUM = '(\\d[\\d,]*(?:\\.\\d+)?) ?(k|thousand|grand)?', MAKE = '(?:make|earn|reach|hit|get to|get|bring in|bring home|clear|have)';
  // a year that has no statement yet, as the Projections page shows it with the agent's own settings there
  const aheadOf = (opt, y) => { const a = opt && opt.ahead && opt.ahead(); return a && a.year === y && a.net > 0 ? a : null; };
  const sumOf = m => { const v = Number(m[0].replace(/,/g, '')) * (m[1] ? 1000 : 1); return v >= 1000 && v <= 1e7 ? v : null; };
  function forward(s, D, C, today, opt) {
    const q = s.trim().replace(/\$ ?/g, ''), ty = +today.slice(0, 4), pr = D.projections || {}; let m; const usd = v => '$' + N0.format(Math.round(v));
    const res = pr.residual_annual > 0 ? pr.residual_annual : 0, got = round2(sum(C.S.filter(x => x.date.slice(0, 4) === String(ty)), x => x.net || 0)), left = Math.max(0, Math.round((ms(mk(ty, 12, 31)) - ms(C.last.slice(0, 4) === String(ty) ? C.last : mk(ty, 1, 1))) / DAY));
    if (/^(?:how much (?:do|will|would|can) i (?:still )?(?:make|earn|get|have)|what (?:do|will|would) i (?:still )?(?:make|earn|get|have)|what (?:is|would be) my income|what happens|how much)?(?: a year| a month)? ?if i (?:just )?(?:stop(?:ped)?|quit|retired?|never (?:sell|sold|write|wrote)|do not|did not) ?(?:selling|writing|working|sell|write)?(?: (?:anything|another policy|any more|anymore|new business|business|policies|now|today|tomorrow|new))*(?: (?:how much|what) (?:do|will|would) i (?:still )?(?:make|earn|get|have))?$/.test(q) && res) {
      const V = D.value || {}; return { kind: 'stop', value: res, head: about(res), line: 'A year in residuals if you wrote nothing more', rows: [{ l: 'A month', v: money(res / 12) }].concat(V.inforce_policies ? [{ l: 'Policies paying you', v: N0.format(V.inforce_policies) }] : []), note: 'At today\u2019s pace. It shrinks a little every year as clients leave: Book value shows how it runs on.', view: 'value', client: null }; }
    const need = new RegExp(`^(?:how many|how much|what) (policies|sales|applications|apps|clients|new clients|plans)?(?: new business)? ?(?:more )?(?:(?:do|would|will|must) i (?:have to|need|need to)(?: (?:to )?(?:write|sell|make|get|close|enroll|add))?)?(?: (?:a|per|each|every) (month|week))? to ${MAKE} (?:over |about )?${SUM}(?: (?:a year|per year|this year|in ${ty}|a year from now))?$`), when = new RegExp(`^(?:when|how soon|how long until|will) (?:will |do |would |am )?i (?:going to )?(?:ever )?${MAKE} (?:over |about )?${SUM}(?: (?:this year|a year|in ${ty}))?$`);
    if ((m = need.exec(q))) {
      const goal = sumOf(m.slice(3)); if (!goal) return null; const y = C.S.filter(x => x.date > addDays(C.last, -365)), n = sum(y, x => x.enrollments || 0), each = n ? sum(y, x => x.advances || 0) / n : 0; if (!(each > 0)) return null;
      const come = res * left / 365, gap = goal - got - come, months = Math.max(1, left / 30.44), R = (got > 0 ? [{ l: 'Paid so far', v: money(got) }] : []).concat([{ l: 'Residuals still to come', v: about(come) }], gap > 0 ? [{ l: 'Left for new business', v: about(gap) }, { l: 'An average application', v: money(each) }] : []);
      if (gap <= 0) return { kind: 'toreach', value: 0, head: 'None', line: `Your residuals alone take you past ${usd(goal)} in ${ty}`, rows: R, note: 'At today\u2019s pace.', view: 'plan', client: null };
      const all = Math.ceil(gap / each), per = m[2] === 'week' ? all / (months * 30.44 / 7) : all / months, one = Math.max(1, Math.ceil(per - 0.05));
      return { kind: 'toreach', value: m[2] ? one : all, head: m[2] ? `${N0.format(one)} a ${m[2]}` : count(all, 'application'), line: m[2] ? `About ${count(all, 'application')} by December, to make ${usd(goal)} in ${ty}` : `About ${N0.format(Math.ceil(per))} a month until December, to make ${usd(goal)} in ${ty}`, rows: R, note: 'Going by your applications of the last twelve months. Chargebacks would come on top. Business Plan lets you try it carrier by carrier.', view: 'plan', client: null }; }
    if ((m = when.exec(q))) {
      const goal = sumOf(m.slice(1)), A = pr.current_year < ty && aheadOf(opt, ty), end = pr.current_year === ty ? pr.net_annual : A ? A.net : 0; if (!goal || !(end > 0)) return null; const rest = end - got, R = (got > 0 ? [{ l: `Paid in ${ty} so far`, v: money(got) }] : []).concat([{ l: 'Heading for', v: about(end) }]);
      if (got >= goal) { let run = 0, d = null; for (const x of C.S.filter(z => z.date.slice(0, 4) === String(ty))) { run += x.net || 0; if (run >= goal && !d) d = x.date; } return { kind: 'when100', value: d, head: 'Already there', line: `You passed ${usd(goal)} on ${long(d || C.last)}`, rows: R, note: '', view: 'goals', client: null }; }
      if (end < goal || !(rest > 0)) return { kind: 'when100', value: null, head: `Not in ${ty}`, line: `At this pace the year ends at ${about(end).toLowerCase()}, ${usd(goal - end)} short of ${usd(goal)}`, rows: R, note: 'Ask how many policies it would take.', view: 'projections', client: null };
      const d = addDays(mk(ty, 12, 31), -Math.floor(left * (end - goal) / rest)); return { kind: 'when100', value: d, head: `Around ${short(d)}`, line: `When ${ty} passes ${usd(goal)}, at this pace`, rows: R, note: got > 0 ? 'Going by your pace so far this year.' : 'As Projections sees the year, before its first statement.', view: 'projections', client: null }; }
    // with me over five years
    if ((m = /^(?:(?:who|which|what|how many|clients?|customers?|people|of my|my|list|show me|is|are|has|have|that|do i have|been|were) )*(?:with me|a client|clients?|mine|my clients?)? ?(?:for )?(over|more than|longer than|at least|under|less than|)[ ]?(\d{1,2}|one|two|three|five|ten) years?(?: ago| or more)?$/.exec(q)) && / (?:with me|been|client|clients|customer|customers) /.test(s)) {
      const k = { one: 1, two: 2, three: 3, five: 5, ten: 10 }[m[2]] || +m[2], d = `${ty - k}${today.slice(4)}`, more = !/under|less/.test(m[1]), old = new Map(), early = new Set(); for (const x of policiesOf(C)) { if (x.before || !x.first_written) early.add(x.client); else if (!old.has(x.client) || x.first_written < old.get(x.client)) old.set(x.client, x.first_written); } if (!k) return null;
      const L = C.list.filter(c => c.active > 0 && old.has(c.client) && (more ? old.get(c.client) <= d : old.get(c.client) > d && !early.has(c.client))).map(c => ({ client: c.client, at: old.get(c.client) })).sort((a, b) => (a.at < b.at ? -1 : 1) * (more ? 1 : -1));
      const short1 = C.first > d; return { kind: 'tenure', value: L.length, head: L.length ? count(L.length, 'client') : 'Nobody', line: `With you ${more ? 'for' : 'less than'} ${k === 1 ? 'a year' : k + ' years'}${more ? ' or longer' : ''}, by your statements`, rows: L.slice(0, 8).map(c => ({ l: nameOf(c.client), v: `since ${short(c.at)}, ${c.at.slice(0, 4)}`, client: c.client })), note: short1 && more ? `Your statements start ${long(C.first)}, so nobody can show longer than that.` : '', view: 'clients', client: null }; }
    // where they live: by state, town or zip, from the addresses saved
    if ((m = /^(?:where do (?:most of )?my (?:clients|customers) live|(?:what|which) (state|states|city|cities|town|towns|zip code|zip codes|zip|zips) (?:(?:has|have) (?:the )?most (?:of my )?(?:clients|customers)|are my (?:clients|customers) in|do (?:most of )?my (?:clients|customers) live in|do i have (?:clients|customers) in))$/.exec(q))) {
      const by = /^state/.test(m[1] || '') ? 2 : /^zip/.test(m[1] || '') ? 3 : 1, A = ((D.touch && D.touch.clients) || []).map(x => TOWN_RE.exec(x.addr || '')).filter(Boolean); if (!A.length) return { kind: 'where', value: 0, head: 'No addresses yet', line: 'Add them on Keep in touch and ask again', rows: [], note: '', view: 'touch', client: null };
      const ST = (D.ready && D.ready.states) || {}, t = new Map(); for (const a of A) { const k = by === 2 ? ST[a[2]] || a[2] : by === 3 ? `${a[3]}, ${a[1]}` : `${a[1]}, ${a[2]}`; t.set(k, (t.get(k) || 0) + 1); } const l = [...t].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      return { kind: 'where', value: l[0][1], head: l[0][0], line: `${count(l[0][1], 'client')} of the ${N0.format(A.length)} whose address you saved`, rows: l.slice(0, 8).map(([a, b]) => ({ l: a, v: N0.format(b) })), note: '', view: 'touch', client: null }; }
    if (/^(?:what (?:is|was) )?(?:my |the )?longest (?:gap|time|stretch|wait) (?:without|between) (?:a )?(?:pay|statements?|paychecks?|checks?|getting paid|being paid)$/.test(q)) { const g = C.S.slice(1).map((x, i) => ({ a: C.S[i].date, b: x.date, n: Math.round((ms(x.date) - ms(C.S[i].date)) / DAY) })).sort((a, b) => b.n - a.n || (a.b > b.b ? -1 : 1)); if (!g.length) return null;
      return { kind: 'gapmax', value: g[0].n, head: count(g[0].n, 'day'), line: `From ${long(g[0].a)} to ${long(g[0].b)}`, rows: g.slice(1, 4).map(x => ({ l: `${short(x.a)} to ${short(x.b)}, ${x.b.slice(0, 4)}`, v: count(x.n, 'day') })), note: 'Between one statement\u2019s date and the next.', view: 'review', client: null }; }
    if (/^(?:(?:how old|how many|who|which|what|is|are|the|average|my|age|ages|of|oldest|youngest|clients?|customers?|people|turning|turns|over|under|older than|younger than|do i have|this year|in age|years old|\d{2}) )*$/.test(q + ' ') && / (?:how old|ages?|youngest|turning|turns|years old|older|younger) | (?:over|under) (?:65|7\d|8\d|9\d) /.test(s) && (!/ 6[45] /.test(s) || / (?:under|over|older than|younger than) 65 /.test(s)) && / (?:clients?|customers?|people|who) /.test(s)) return { kind: 'ages', value: null, head: 'Not kept here', line: 'Birthdays are saved without the year, so nobody\u2019s age is known', rows: [], note: 'People about to turn 65 are on Turning 65.', view: 'touch', client: null };
    return null;
  }

  // one Medicare season against the one before
  function seasons2(s, D, C) {
    const q = s.trim(); let m;
    if ((m = /^(?:compare |how did |how does |how is |did )?(?:my )?(aep|oep|annual enrollment|open enrollment)(?: (?:this year|do|go|going|compare|20\d\d|better|was|season))* ?(?:vs|versus|against|compared? to|to|than|with|and) (?:the )?(?:last year|last|20\d\d|previous|one before|year before|last one|last (?:aep|oep))(?: one| aep| oep| season)?$/.exec(q)) && D.seasons) {
      const K = /^o/.test(m[1]) ? 'OEP' : 'AEP', l = (D.seasons.list || []).filter(x => x.kind === K && x.start <= C.last && x.end >= C.first), ys = (q.match(/\b20\d\d\b/g) || []).map(Number), a = ys.length ? l.find(x => x.year === Math.max(...ys)) : l[0], b = ys.length > 1 ? l.find(x => x.year === Math.min(...ys)) : a && l.find(x => x.year === a.year - 1); if (!a || !b) return { kind: 'seasonvs', value: null, head: 'Only one so far', line: `Your statements hold ${a ? a.label : 'no ' + K}, and none to set it against`, rows: [], note: '', view: 'season', client: null };
      const up = a.apps - b.apps, over = a.end < C.last; return { kind: 'seasonvs', value: up, head: up ? `${N0.format(Math.abs(up))} ${up > 0 ? 'more' : 'fewer'}` : 'The same', line: `${count(a.apps, 'policy', 'policies')} in ${a.label}${over ? '' : ' so far'} against ${N0.format(b.apps)} in ${b.label}`, rows: [[a, 'New business'], [b, 'New business']].map(([x, t]) => ({ l: `${t}, ${x.label}`, v: money(x.commission) })).concat([[a], [b]].map(([x]) => ({ l: `New clients, ${x.label}`, v: N0.format(x.new_clients) }))), note: over ? 'By the day each was first paid.' : `${a.label} isn\u2019t over yet: ${b.label} is counted whole.`, view: 'season', client: null }; }
    return null;
  }

  // ---- workdays and holidays, the biggest sale, what a plan is worth, who pays fastest, next week, one client's windows ----
  // The federal holidays of a year, on the day offices are closed for them (a Saturday's on the Friday before, a Sunday's on the Monday after).
  function holidays(y) {
    const nth = (m, wd, n) => { const a = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return mk(y, m, 1 + ((7 + wd - a) % 7) + (n - 1) * 7); }, off = d => { const w = new Date(ms(d)).getUTCDay(); return w === 6 ? addDays(d, -1) : w === 0 ? addDays(d, 1) : d; };
    const may = mk(y, 5, 31), last = addDays(may, -((new Date(ms(may)).getUTCDay() + 6) % 7));
    return [['New Year\u2019s Day', off(mk(y, 1, 1))], ['Martin Luther King Jr. Day', nth(1, 1, 3)], ['Presidents\u2019 Day', nth(2, 1, 3)], ['Memorial Day', last], ['Juneteenth', off(mk(y, 6, 19))], ['Independence Day', off(mk(y, 7, 4))], ['Labor Day', nth(9, 1, 1)], ['Columbus Day', nth(10, 1, 2)], ['Veterans Day', off(mk(y, 11, 11))], ['Thanksgiving', nth(11, 4, 4)], ['Christmas Day', off(mk(y, 12, 25))]].map(([name, date]) => ({ name, date }));
  }
  const HOL = [[/new year/, 0], [/mlk|martin luther|king/, 1], [/president|washington s birthday/, 2], [/memorial/, 3], [/juneteenth/, 4], [/independence|july 4|4th of july|fourth of july/, 5], [/labou?r/, 6], [/columbus|indigenous/, 7], [/veteran/, 8], [/thanksgiving/, 9], [/christmas|xmas/, 10]];
  function everyday(s, D, C, today, opt) {
    const q = s.trim(), ty = +today.slice(0, 4), wdOf = d => new Date(ms(d)).getUTCDay(); let m;
    const offDays = () => [ty - 1, ty, ty + 1, ty + 2].flatMap(holidays).sort((a, b) => (a.date < b.date ? -1 : 1)), say = d => `${WEEK[wdOf(d)]}, ${long(d)}`;
    if ((m = /^(?:how many |what are the )?(?:work(?:ing)?|business|week) ?days? (?:are )?(?:there |do i have |i have )?(?:left |still |to go )*(?:in |before |until |till |to |for )?(?:the )?(?:rest of (?:the )?)?(this (?:month|year|quarter|week)|month|year|quarter|week|next month|aep|aep starts?|aep opens?|oep ends?|the end of (?:the )?(?:month|year))?(?: left| to go| remaining)?$/.exec(q)) && (m[1] || / left| remaining/.test(s))) {
      const w = m[1] || 'this month', mo = +today.slice(5, 7), [from, to, line] = /^next month/.test(w) ? (() => { const a = addMonths(today.slice(0, 7) + '-01', 1); return [a, mk(+a.slice(0, 4), +a.slice(5, 7), daysIn(+a.slice(0, 4), +a.slice(5, 7))), `In ${MONTH[+a.slice(5, 7) - 1]}`]; })()
        : /^aep/.test(w) ? [today, addDays(mk(today > mk(ty, 10, 14) ? ty + 1 : ty, 10, 15), -1), 'Before AEP opens on October 15'] : /^oep/.test(w) ? [today, mk(today > mk(ty, 3, 31) ? ty + 1 : ty, 3, 31), 'Until OEP ends on March 31']
          : /year/.test(w) ? [today, mk(ty, 12, 31), `Left in ${ty}, today included`] : /quarter/.test(w) ? (() => { const e = Math.ceil(mo / 3) * 3; return [today, mk(ty, e, daysIn(ty, e)), `Left in this quarter, today included`]; })() : /week/.test(w) ? [today, addDays(today, 6 - wdOf(today)), 'Left this week, today included'] : [today, mk(ty, mo, daysIn(ty, mo)), `Left in ${MONTH[mo - 1]}, today included`];
      const H = offDays(), shut = H.filter(h => h.date >= from && h.date <= to && wdOf(h.date) % 6), set = new Set(shut.map(h => h.date)); let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (wdOf(d) % 6 && !set.has(d)) n++;
      return { kind: 'workdays', value: n, head: count(n, 'workday'), line, rows: shut.slice(0, 8).map(h => ({ l: h.name, v: `${WEEK[wdOf(h.date)].slice(0, 3)}, ${short(h.date)}` })), note: 'Mondays to Fridays, without the federal holidays.', view: 'agenda', client: null }; }
    if ((m = /^(?:is )?(?:(today|tomorrow|(?:this |next )?(?:monday|tuesday|wednesday|thursday|friday)) a (?:federal |bank |national |legal )?holiday|there a holiday (this week|next week|this month|next month))$/.exec(q))) {
      const t0 = m[1], wd = t0 ? WEEK.findIndex(w => t0.endsWith(w.toLowerCase())) : -1, from = m[2] ? (/next week/.test(m[2]) ? addDays(today, 7 - wdOf(today)) : /next month/.test(m[2]) ? addMonths(today.slice(0, 7) + '-01', 1) : today) : t0 === 'tomorrow' ? addDays(today, 1) : wd >= 0 ? addDays(today, ((wd - wdOf(today) + 7) % 7) || 7) : today;
      const to = m[2] ? (/week/.test(m[2]) ? addDays(from, 6 - wdOf(from)) : from.slice(0, 7) + '-31') : from, H = offDays(), hit = H.find(h => h.date >= from && h.date <= to), nx = H.find(h => h.date > to);
      return { kind: 'holiday', value: hit ? hit.date : null, head: hit ? 'Yes' : 'No', line: hit ? `${hit.name}, ${say(hit.date)}` : `The next one is ${nx.name}, ${say(nx.date)}`, rows: [], note: 'Federal holidays: banks and most carriers are closed.', view: 'agenda', client: null }; }
    if (/^(?:when is |what is |whats )?(?:the |my )?(?:next|upcoming) (?:federal |bank |national |legal )?holidays?$|^(?:what|which) holidays? (?:is|are) (?:next|coming up|coming)$|^(?:federal |bank )?holidays(?: this year| in \d{4}| coming up)?$/.test(q)) { const l = offDays().filter(h => h.date >= today).slice(0, 6), n = daysApart(today, l[0].date);
      return { kind: 'holiday', value: l[0].date, head: l[0].name, line: `${say(l[0].date)}${n ? `, in ${count(n, 'day')}` : ', today'}`, rows: l.slice(1).map(h => ({ l: h.name, v: `${WEEK[wdOf(h.date)].slice(0, 3)}, ${short(h.date)}` })), note: 'Federal holidays: banks and most carriers are closed.', view: 'agenda', client: null }; }
    if ((m = /^(?:when is |what day is |what date is )(.+?)(?: day)?(?: (20\d\d|this year|next year))?$/.exec(q)) && (m[3] = HOL.find(h => h[0].test(m[1]) && m[1].split(' ').length <= 4))) { const y = /^\d/.test(m[2] || '') ? +m[2] : m[2] === 'next year' ? ty + 1 : ty, at = Y => holidays(Y)[m[3][1]], h = !m[2] && at(y).date < today ? at(y + 1) : at(y);
      return { kind: 'holiday', value: h.date, head: say(h.date), line: h.name, rows: [], note: 'The day banks and offices are closed for it.', view: 'agenda', client: null }; }

    // one policy: the biggest sale, and what one of a kind is worth
    const fam = FAMILIES.find(([, , re]) => re.test(s)), ofFam = fam ? fam[1] : '';
    if ((m = /^(?:what (?:is|was) |show me |who was )?(?:my |the )?(biggest|largest|highest|best|smallest) (?:single |ever )?(.*?)(?:sale|policy|case|commission|advance|deal)?(?: (?:i )?(?:ever )?(?:wrote|sold|written|made))?(?: (ever|of all time|this year|last year|in 20\d\d|20\d\d))?$/.exec(q)) && / (?:sale|policy|case|advance|deal|annuity|annuities) /.test(s) && !/ (?:month|week|day|year|quarter|client|carrier|charge|residual) (?!of all)/.test(s.replace(/ (?:this|last) year /, ' ')) && (fam ? m[2].replace(fam[2], '').trim() === '' : !m[2].trim())) {
      const y = /this year/.test(m[3] || '') ? ty : /last year/.test(m[3] || '') ? ty - 1 : +(/20\d\d/.exec(m[3] || '') || [0])[0], l = policiesOf(C).filter(x => x.first_written && x.advances > 0 && (!fam || x.family === fam[0]) && (!y || x.first_written.startsWith(String(y)))).sort((a, b) => (m[1] === 'smallest' ? a.advances - b.advances : b.advances - a.advances)), when = y ? `in ${y}` : 'of all time';
      if (!l.length) return { kind: 'bigsale', value: 0, head: 'None', line: `No ${ofFam ? ofFam + ' ' : ''}sale ${y ? 'paid ' + when : 'on your statements'}`, rows: [], note: '', view: 'newbusiness', client: null };
      return { kind: 'bigsale', value: l[0].advances, head: money(l[0].advances), line: `${m[1] === 'smallest' ? 'Smallest' : 'Biggest'} ${ofFam ? ofFam + ' ' : ''}sale ${when}: ${nameOf(l[0].client)}, ${l[0].carrier}`, rows: l.slice(0, 6).map(x => ({ l: `${nameOf(x.client)}, ${short(x.first_written)}, ${x.first_written.slice(0, 4)}`, v: money(x.advances), client: x.client })), note: 'What each was paid up front.', view: 'newbusiness', client: null }; }
    if (fam && /^(?:how much is |what is |whats )?(?:an? |the |one |each |my )?(?:average )?.+ (?:client|policy|member|customer|plan|sale|app|application) worth(?: to me)?$|^(?:what is |whats )?(?:the )?(?:value|worth) of (?:an? |one |each )?.+ (?:client|policy|member|customer|plan|sale)$/.test(q)) {
      const all = policiesOf(C).concat(soldBefore(C)).filter(x => x.family === fam[0]), on = all.filter(x => x.status === 'Yes'), T = ((((D.value || {}).book_value || {}).by_type) || []).find(x => x.type === fam[0]), yr = T && on.length ? T.residual_annual / on.length : 0, since = addDays(C.last, -730), sold = all.filter(x => x.advances > 0 && x.first_written > since), up = sold.length ? sum(sold, x => x.advances) / sold.length : 0, keep = (D.value && D.value.base_retention) || 0.9;
      if (!(up > 0) && !(yr > 0)) return null; let five = up; for (let i = 1; i < 5; i++) five += yr * Math.pow(keep, i);
      return { kind: 'famworth', value: round2(five), head: about(five), line: `Over five years from an average ${ofFam} policy`, rows: (up > 0 ? [{ l: 'Up front', v: money(up) }] : []).concat(yr > 0 ? [{ l: 'Then a year, while it stays', v: money(yr) }, { l: 'Stay each year', v: Math.round(keep * 100) + '%' }] : [{ l: 'After that', v: 'no residual' }]), note: 'Up front: your sales of the last two years. Residuals: what the ones in force pay now.', view: 'scorecard', client: null }; }

    // how long a carrier takes, from the day written to the first payment: read off the applications logged
    const quick = /^(?:which|what|who) ?(?:carriers?|compan(?:y|ies))? ?pays? (?:me )?(?:the )?(fastest|quickest|soonest|slowest|latest)$|^(fastest|quickest|slowest) (?:paying )?(?:carriers?|compan(?:y|ies))(?: to pay)?$/.exec(q), slow = /^how (?:long|fast|quickly|soon|many days) (?:does|do|will|did) (?:it take )?(.+?) (?:usually )?(?:take )?(?:to )?pay(?: me)?(?: (?:on |for )?(?:a |an )?(?:new )?(?:app|application|sale|policy|apps|applications|sales))?$/.exec(q);
    if (quick || slow) { const by = new Map(); for (const x of ((D.apps || {}).items) || []) if (x.paid_on && x.written && x.paid_on >= x.written && x.paid > 0) { if (!by.has(x.carrier)) by.set(x.carrier, []); by.get(x.carrier).push(daysApart(x.written, x.paid_on)); }
      const mid = l => { const a = l.slice().sort((x, y) => x - y), h = a.length >> 1; return a.length % 2 ? a[h] : Math.round((a[h - 1] + a[h]) / 2); }, L = [...by].map(([c, l]) => ({ c, n: l.length, d: mid(l) })).sort((a, b) => a.d - b.d || b.n - a.n), less = quick && /slow|latest/.test(quick[1] || quick[2]); if (less) L.reverse(); const note = 'From the day written to the first payment, on the applications you logged.', row = x => ({ l: x.c, v: `${count(x.d, 'day')}, ${count(x.n, 'application')}` });
      const named = slow && !/^(?:they|carriers?|the carriers?|a carrier|it)$/.test(slow[1]) ? words(slow[1]) : null, hit = named && L.find(x => words(x.c).some(w => w.length > 3 && named.includes(w)) || named.some(w => w.length > 2 && words(x.c).join(' ').startsWith(w))); if (named && !hit && !policiesOf(C).some(p => words(p.carrier).some(w => w.length > 3 && named.includes(w)))) return null;
      if (named && !hit) return ask(`when does ${slow[1]} pay`, D, opt);   // nothing of theirs was logged and paid yet: the days they usually pay
      if (!L.length) return { kind: 'payfast', value: null, head: 'Not known yet', line: 'No application that you logged has been paid yet', rows: [], note: 'Log an application the day you write it, and the days to its first payment are counted.', view: 'apps', client: null };
      const top = hit || L[0]; return { kind: 'payfast', value: top.d, head: hit || slow ? count(top.d, 'day') : top.c, line: hit ? `${top.c}, from writing to the first payment` : slow ? `${top.c} is the quickest` : `${less ? 'The slowest' : 'The quickest'}: ${count(top.d, 'day')} from writing to the first payment`, rows: L.filter(x => x !== top).slice(0, 6).map(row), note, view: 'apps', client: null }; }

    // what should come next week: the carriers whose days fall in it, at their usual amounts
    if (/^(?:how much|what) (?:will|do|should|am) (?:i )?(?:going to )?(?:get|make|be paid|earn|expect|getting)(?: paid)? next week$|^how much (?:money )?(?:is|should be|will be) (?:coming|coming in|due|paid) next week$|^(?:pay|income|money) next week$/.test(q) && D.paycal && Array.isArray(D.paycal.carriers)) {
      const a = addDays(today, 7 - wdOf(today)), b = addDays(a, 6), l = D.paycal.carriers.filter(c => c.status !== 'stopped' && c.usual > 0 && c.next && c.next.from <= b && (c.kind === 'every' || c.next.to >= a)), one = c => (c.kind === 'every' ? c.usual / Math.max(1, Math.round(30.44 / (c.gap || 7))) : c.kind === 'twice' ? c.usual / 2 : c.usual), v = round2(sum(l, one)), sure = l.filter(c => c.kind === 'every' || c.next.from >= a && c.next.to <= b);
      return { kind: 'nextweek', value: v, head: l.length ? about(v) : 'Nothing expected', line: `Residuals that usually come ${span(a, b)}, before anything new you write`, rows: l.slice(0, 8).map(c => ({ l: c.carrier, v: about(one(c)) + (sure.includes(c) ? '' : ', may come then') })), note: 'By each carrier\u2019s usual days and amounts.', view: 'paycal', client: null }; }

    // can this client change plans now? By what they have: Medicare Advantage and Part D by the calendar, Med Supp by the state's own window
    if ((m = /^(?:can|could|may|is) (.+?) (?:(?:still )?(?:change|switch)(?: (?:her|his|their|the))?(?: (?:plans?|medicare|coverage|medicare advantage(?: plans?)?|part d(?: plans?)?|med supp(?: plans?)?|supplement|carriers?))?|(?:in|have) (?:an? )?(?:(?:enrollment|election) )?(?:window|period))(?: (?:right )?now| today| yet| this month)?$/.exec(q)) || (m = /^when can (.+?) (?:change|switch)(?: (?:her|his|their|the))?(?: (?:plans?|medicare|coverage))?$/.exec(q))) {
      const w = ` ${m[1]} `, of = C.names.filter(n => n.first.length && n.last.length && (w === ` ${n.first[0]} ${n.last.join(' ')} ` || w === ` ${n.first.join(' ')} ${n.last.join(' ')} ` || w === ` ${n.last.join(' ')} ${n.first[0]} `)).map(n => n.c); if (of.length === 1) {
        const c = of[0], lines = new Set((c.detail || []).filter(d => live(d)).map(d => d.family)), ma = lines.has('Medicare Advantage'), pd = lines.has('Part D (PDP)'), ms1 = lines.has('Med Supp'), win = ((D.touch && D.touch.windows) || []).find(x => x.client === c.client), t65 = ((D.t65 && D.t65.people) || []).find(x => x.client === c.client && !x.enrolled), oep = today <= mk(ty, 3, 31), aep = today >= mk(ty, 10, 15) && today <= mk(ty, 12, 7), R = [];
        if (!ma && !pd && !ms1) return { kind: 'canchange', value: null, head: 'No Medicare plan', line: `${nameOf(c.client)} has no Medicare plan with you`, rows: [], note: '', view: 'clients', client: c.client };
        const nextA = today <= mk(ty, 12, 7) ? mk(ty, 10, 15) : mk(ty + 1, 10, 15), can = aep && (ma || pd) || oep && ma || !!(win && win.open);
        if (ma) R.push({ l: 'Medicare Advantage', v: aep ? `yes, until Dec 7` : oep ? 'once, until Mar 31' : `from ${short(mk(ty + 1, 1, 1))}, or ${short(nextA)}`.replace(/^from Jan 1, or (Oct \d+)$/, 'from $1') }); if (pd) R.push({ l: 'Part D', v: aep ? 'yes, until Dec 7' : `from ${short(nextA)}` });
        if (ms1) R.push({ l: 'Med Supp', v: win ? (win.open ? `no health questions until ${short(win.closes)}` : `no health questions from ${short(win.opens)}`) : 'any time, with health questions' });
        return { kind: 'canchange', value: can, head: can ? 'Yes' : ms1 ? 'With health questions' : 'Not now', line: nameOf(c.client) + (can ? ' can change now' : ms1 ? ' can ask for another Med Supp any day' : ` can change from ${long(nextA)}`), rows: R, note: 'Moving, losing other coverage, Extra Help or Medicaid can open a special period any time.' + (oep && ma && !aep ? ' Before March 31 they have to ask first: don\u2019t bring it up yourself.' : ''), view: 'periods', client: c.client }; } }

    // the time of the year: each calendar month's usual share of a year's pay
    if ((m = /^(?:what|which) (?:month|time of (?:the )?year) (?:is|are|do i) (?:usually|normally|typically|generally|always) (?:the |my |make the |earn the )?(best|busiest|strongest|highest|biggest|most|slowest|worst|lowest|weakest|least|quietest)(?: month)?(?: for (?:me|pay|income))?$/.exec(q)) && D.projections && (D.projections.seasonality_net || []).length === 12 && new Set(C.S.map(x => x.date.slice(0, 7))).size >= 13) {
      const low = /slow|worst|lowest|weak|least|quiet/.test(m[1]), l = D.projections.seasonality_net.map((v, i) => ({ v, i })).sort((a, b) => (low ? a.v - b.v : b.v - a.v) || a.i - b.i), pc = v => Math.round(v * 100) + '%';
      return { kind: 'usualmonth', value: l[0].i + 1, head: MONTH[l[0].i], line: `Usually your ${low ? 'slowest' : 'best'} month: about ${pc(l[0].v)} of a year\u2019s pay`, rows: l.slice(1, 5).map(x => ({ l: MONTH[x.i], v: pc(x.v) })), note: 'Going by all the years on your statements.', view: 'cashflow', client: null }; }

    // ---- who and what comes out on top, and what was done ----
    const act = () => policiesOf(C).concat(soldBefore(C)).filter(live), list8 = (l, f) => l.slice(0, 8).map(f);
    if (/^(?:who|which clients?|what clients?|which client|client) (?:has|have|with|owns?|owning) (?:the )?most (?:active )?(?:policies|plans|products|coverages?)(?: with me| from me)?$/.test(q)) { const l = groupBy(act(), x => x.client).sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1)); if (!l.length) return null;
      return { kind: 'mostpol', value: l[0].n, head: nameOf(l[0].k), line: `${count(l[0].n, 'policy', 'policies')} in force, the most of anyone`, rows: list8(l, x => ({ l: nameOf(x.k), v: count(x.n, 'policy', 'policies'), client: x.k })), note: '', view: 'clients', client: l[0].k }; }
    if ((m = /^(?:which|what) (carrier|company|product|line|plan|plans)(?: type)? (?:do i have|has|have|do|does|is|are) (?:the )?(?:most|more) (?:of my )?(?:clients|people|policies|customers)(?: (?:with|on|in|have))?$|^(?:(?:what|which) (?:is|are) (?:my |the )?|my )?most (?:popular|common) (carriers?|company|products?|plans?)$|^(?:what|which) (carrier|company|product|plan)s? (?:is|are) (?:the )?most (?:popular|common)$|^what (plans) (?:do|are) my (?:clients|people|customers) (?:have|on|in)$/.exec(q))) {
      const w = m[1] || m[2] || m[3] || m[4], car = /carrier|compan/.test(w), line = /line|product/.test(w), on = act(), by = new Map(); for (const x of on) { const k = car ? x.carrier : line ? x.family : x.product || x.family; if (!k) continue; if (!by.has(k)) by.set(k, { n: 0, c: new Set() }); const e = by.get(k); e.n++; e.c.add(x.client); }
      const l = [...by].map(([k, e]) => ({ k, n: e.n, c: e.c.size })).sort((a, b) => b.c - a.c || b.n - a.n || (a.k < b.k ? -1 : 1)); if (!l.length) return null; const name = k => (car || line ? k : /[a-z]/.test(k) ? k : k.toLowerCase().replace(/\b[a-z]/g, x => x.toUpperCase()).replace(/\b(Aarp|Ppo|Hmo|Pdp|Dsnp|Hdg)\b/g, x => x.toUpperCase()));
      return { kind: 'popular', key: l[0].k, value: l[0].c, head: name(l[0].k), line: `${count(l[0].c, 'client')} have it, the most of any ${car ? 'carrier' : line ? 'product' : 'plan'}`, rows: list8(l, x => ({ l: name(x.k), v: count(x.c, 'client') })), note: 'Policies in force.', view: car ? 'carriers' : line ? 'products' : 'policies', client: null }; }
    if ((m = /^(?:which|what) (?:product|line|line of business|kind of policy|type of policy)s? (?:has|have|keeps?) (?:the )?(best|highest|worst|lowest) (?:retention|persistency|staying power)$|^(?:which|what) (?:product|line)s? (?:stays?|lasts?|sticks?)(?: around)? (?:the )?(longest|most|least|best)$/.exec(q)) && D.products) { const low = /worst|lowest|least/.test(m[1] || m[2]), l = (D.products.by_family || []).filter(x => x.persistency != null && x.active + x.lapsed >= 5).sort((a, b) => (low ? a.persistency - b.persistency : b.persistency - a.persistency) || b.active - a.active); if (!l.length) return null; const pc = v => Math.round(v * 100) + '%';
      return { kind: 'keepsline', key: l[0].key, value: l[0].persistency, head: l[0].key, line: `${pc(l[0].persistency)} of its policies still pay you, the ${low ? 'least' : 'most'} of any product`, rows: l.slice(1).map(x => ({ l: x.key, v: pc(x.persistency) })), note: 'Products with at least five policies that pay a residual.', view: 'retention', client: null }; }
    if (/^(?:how much would i lose|what (?:happens|would i lose|would happen)|what) if (?:my )?(?:top|best|biggest|largest) (?:client|customer) (?:left|leaves|cancels|canceled|cancelled|quit|dies|died)(?: me)?$/.test(q)) { const P = (D.lists && D.lists.people) || [], c = P.filter(x => x.on && x.y > 0).sort((a, b) => b.y - a.y)[0]; if (!c) return null; const back = round2(sum(((D.cbwatch && D.cbwatch.items) || []).filter(x => x.client === c.client), x => x.at_risk || 0)), all = (D.projections && D.projections.residual_annual) || 0;
      return { kind: 'toploss', value: c.y, head: `${money(c.y)} a year`, line: `From ${nameOf(c.client)}, who pays you the most in residuals`, rows: (all > 0 ? [{ l: 'Of all your residuals', v: round1(100 * c.y / all) + '%' }] : []).concat(back > 0 ? [{ l: 'Could be charged back', v: money(back) }] : []), note: '', view: 'clients', client: c.client }; }
    // a place none of the saved addresses is in (one that is: see "where they live" in ask())
    if ((m = /^(?:who|which (?:clients?|people)|what clients?|how many (?:clients|people)|(?:list |show me )?(?:my |the )?clients)(?: do i have)?( (?:who |that )?(?:lives?|living))?(?: are)? (?:in|near|around|from) (?:the state of )?([a-z ]{3,30})$/.exec(q)) && D.touch && Array.isArray(D.touch.clients)) {
      const ST = (D.ready && D.ready.states) || {}, k = Object.keys(ST).find(x => norm(ST[x]).trim() === m[2]), with1 = D.touch.clients.map(c => TOWN_RE.exec(c.addr || '')).filter(Boolean), here = with1.some(a => (k ? a[2] === k : norm(a[1]).trim() === m[2]));
      if (!here && (k || (m[1] && !/ (?:january|february|march|april|may|june|july|august|september|october|november|december|\w+ (?:year|month|week)|force|book) /.test(` ${m[2]} `)))) { const place = k ? ST[k] : m[2].replace(/\b[a-z]/g, x => x.toUpperCase());
        return { kind: 'town', value: 0, head: with1.length ? 'Nobody' : 'No addresses yet', line: with1.length ? `No saved address is in ${place}` : 'Add them on Keep in touch and ask again', rows: [], note: with1.length ? `Of ${count(with1.length, 'client')} with a mailing address saved.` : '', view: 'touch', client: null }; } }
    // why one left, what the ones that ended cost, which carrier owes the most, whom to thank, new clients of two years
    if ((m = /^why did (.+?) (?:leave|cancel|quit|lapse|stop|go)(?: me)?$|^what happened (?:to|with) (.+)$/.exec(q)) && D.lapses && Array.isArray(D.lapses.lapses)) { const w = ` ${m[1] || m[2]} `, l = D.lapses.lapses.filter(x => { const p = x.client.toLowerCase().split(',').map(a => a.trim()); return p[1] && w === ` ${norm(p[1]).trim()} ${norm(p[0]).trim()} `; }).sort((a, b) => (a.ended < b.ended ? 1 : -1)), x = l[0];
      if (x) return { kind: 'whyleft', value: x.reason, head: x.reason_label, line: `${nameOf(x.client)}\u2019s ${x.carrier} policy ended ${long(x.ended)}`, rows: (x.residual_year > 0 ? [{ l: 'Residuals it paid, a year', v: money(x.residual_year) }] : []).concat(x.clawed > 0 ? [{ l: 'Charged back', v: money(x.clawed) }] : []).concat((x.still || []).length ? [{ l: 'Still with you', v: x.still.join(', ') }] : []), note: x.hint || '', view: 'retention', client: x.client }; }
    if ((m = /^how much (?:money |income |residual )?(?:did|have) i (?:lose|lost) (?:to|from|on|in|because of) (?:cancellations?|lapses|cancell?ed policies|lapsed policies|clients (?:leaving|who left|that left)|people leaving)(?: (this year|last year|in 20\d\d))?$/.exec(q)) && D.lapses && Array.isArray(D.lapses.lapses)) { const y = /this/.test(m[1] || '') ? ty : /last/.test(m[1] || '') ? ty - 1 : +(/20\d\d/.exec(m[1] || '') || [0])[0], l = D.lapses.lapses.filter(x => (y ? x.ended.startsWith(String(y)) : x.ended > addDays(C.last, -365)) && x.status !== 'saved'), a = round2(sum(l, x => x.residual_year || 0)), b = round2(sum(l, x => x.clawed || 0));
      return { kind: 'lostsum', value: a, head: l.length ? `${money(a)} a year` : 'Nothing', line: l.length ? `Residuals of ${count(l.length, 'policy', 'policies')} that ended ${y ? 'in ' + y : 'in the last twelve months'}` : `No policy ended ${y ? 'in ' + y : 'in the last twelve months'}`, rows: (b > 0 ? [{ l: 'Charged back as well', v: money(b) }] : []).concat(l.slice().sort((c, d) => (d.residual_year || 0) - (c.residual_year || 0)).slice(0, 5).map(x => ({ l: nameOf(x.client), v: money(x.residual_year || 0), client: x.client }))), note: 'Clients who moved to another plan of yours are not counted.', view: 'retention', client: null }; }
    if (/^(?:which|what|who|whos) ?(?:carriers?|compan(?:y|ies))? ?(?:owes?|is short(?:ing)?|shorts|underpays) me(?: the)?(?: most| money| anything| now)?$/.test(q) && D.carrier_check && D.carrier_check.total) { const l = (D.carrier_check.carriers || []).filter(x => x.gap > 0).sort((a, b) => b.gap - a.gap); return { kind: 'owesmost', value: l.length ? l[0].gap : 0, head: l.length ? l[0].carrier : 'None', line: l.length ? `${money(l[0].gap)} missing or short on ${count(l[0].count, 'policy', 'policies')}` : 'Every policy paid what it usually pays', rows: l.slice(1, 7).map(x => ({ l: x.carrier, v: money(x.gap) })), note: `Going by what each one usually pays, to ${long(C.last)}.`, view: 'check', client: null }; }
    if (/^(?:who|which clients?|whom) (?:do|should|must|can) i (?:need to |have to )?(?:thank|send a thank you(?: card| note)?(?: to)?|thank for (?:a )?referrals?)$|^(?:who|whom) (?:is left |left )?to thank$/.test(q) && D.referrals && Array.isArray(D.referrals.thank)) { const l = D.referrals.thank; return { kind: 'thank', value: l.length, head: l.length ? count(l.length, 'referral') : 'Nobody', line: l.length ? 'From the last year, not thanked yet' : 'Every referral of the last year has been thanked', rows: l.slice(0, 8).map(x => ({ l: x.by.is_client ? nameOf(x.by.name) : x.by.name, v: `sent ${nameOf(x.client)}`, client: x.by.is_client ? x.by.name : undefined })), note: '', view: 'referrals', client: null }; }
    if ((m = /^(?:compare )?(?:(?:how many|did i (?:get|have|add|gain)(?: more)?|more|my) )?new clients (?:in )?(20\d\d|this year|last year) (?:and|vs|versus|against|than|compared (?:to|with)|or|to) (?:in )?(20\d\d|this year|last year|the year before)$/.exec(q))) { const Y = w => (/^\d/.test(w) ? +w : /this/.test(w) ? ty : ty - 1); let a = Y(m[1]), b = Y(m[2]); const top = +C.last.slice(0, 4); if (!/^\d/.test(m[1] + m[2]) && Math.max(a, b) > top) { const k = Math.max(a, b) - top; a -= k; b -= k; } if (a === b) b = a - 1; if (a < b) [a, b] = [b, a];
      const n = y => { const x = ask(`new clients in ${y}`, D, opt); return x && x.kind === 'newclients' ? x.value : null; }, A = n(a), B = n(b); if (A == null || B == null) return null; const d = A - B; return { kind: 'newvs', value: d, head: d ? `${N0.format(Math.abs(d))} ${d > 0 ? 'more' : 'fewer'}` : 'The same', line: `${count(A, 'new client')} in ${a}, ${N0.format(B)} in ${b}`, rows: [], note: `${a === top && C.last.slice(5) < '12-15' ? `${a} up to ${short(C.last)}. ` : ''}By the first policy with you.`, view: 'clients', client: null }; }
    // some clients fewer, some policies more: at the averages of the book
    if ((m = /^(?:what if|what happens if|how much would i lose if|how much do i lose if|what would happen if) (?:i (?:lose|lost)|i were to lose) (\d{1,4}) (?:more |of my )?(?:clients?|people|customers)$|^(?:what if|what happens if|how much would i lose if) (\d{1,4}) (?:of my )?(?:clients?|people|customers) (?:leave|left|cancel|quit|go)(?: me)?$/.exec(q))) { const n = +(m[1] || m[2]), P = ((D.lists && D.lists.people) || []).filter(x => x.on && x.y > 0), all = sum(P, x => x.y), each = P.length ? all / P.length : 0; if (!(each > 0) || !n) return null; const k = Math.min(n, P.length), v = round2(each * k);
      return { kind: 'losesome', value: v, head: `${about(v)} a year`, line: `In residuals, if ${count(k, 'average client')} left`, rows: [{ l: 'One client pays, a year', v: money(each) }, { l: 'Of all your residuals', v: round1(100 * k / P.length) + '%' }], note: `Going by ${count(P.length, 'client')} who pay${P.length === 1 ? 's' : ''} you a residual now.`, view: 'retention', client: null }; }
    if ((m = /^(?:what if|what happens if|how much (?:more )?(?:would|will|do|could) i (?:make|earn|get) if|what would i (?:make|earn) if) i (?:write|wrote|sell|sold|do|did|add|added) (\d{1,3}) (?:more |extra |additional )?(.*?)(?: more| extra)? ?(?:a|each|every|per) (month|week)$/.exec(q)) && (fam ? m[2].replace(fam[2], '').replace(/\b(?:more|extra|policy|policies|plans?|sales?)\b/g, '').trim() === '' : /^(?:more |extra )?(?:policies|policy|apps?|applications?|sales?|plans?|more)?$/.test(m[2]))) {
      const n = +m[1] * (m[3] === 'week' ? 52 : 12), all = policiesOf(C).concat(soldBefore(C)).filter(x => !fam || x.family === fam[0]), sold = all.filter(x => x.advances > 0 && x.first_written > addDays(C.last, -365)), up = sold.length ? sum(sold, x => x.advances) / sold.length : 0, mix = groupBy(sold, x => x.family), on = all.filter(x => x.status === 'Yes'), B = (((D.value || {}).book_value || {}).by_type) || [], one = f => { const T = B.find(x => x.type === f), k = on.filter(x => x.family === f).length; return T && k ? T.residual_annual / k : 0; };
      if (!(up > 0) || !n) return null; const yr = sum(mix, x => x.n * one(x.k)) / sold.length, v = round2(up * n);
      return { kind: 'sellmore', value: v, head: `${about(v)} more`, line: `In a year, up front, from ${N0.format(n)} more ${ofFam ? ofFam + ' ' : ''}policies`, rows: [{ l: 'One pays up front', v: money(up) }].concat(yr > 0 ? [{ l: 'Residuals they would pay a year after that', v: about(yr * n) }] : []), note: `At the average of your ${count(sold.length, 'sale')} in the last twelve months${fam ? '' : ', of the same kinds'}. The Income planner sets it out month by month.`, view: 'plan', client: null }; }
    // what one policy of a kind pays, and each year after
    if (fam && (m = /^(?:how much|what) (?:does|do|will|would) (?:an?|one|each) (?:new )?(.+?)(?: (policy|plan|sale|app|application|client|member|renewal|residual))? (?:pay|earn|make|bring|bring in|give)(?: me)?(?: (a year|each year|per year|up front|a month))?$/.exec(q)) && m[1].replace(fam[2], '').trim() === '') {
      const all = policiesOf(C).concat(soldBefore(C)).filter(x => x.family === fam[0]), on = all.filter(x => x.status === 'Yes'), T = ((((D.value || {}).book_value || {}).by_type) || []).find(x => x.type === fam[0]), yr = T && on.length ? round2(T.residual_annual / on.length) : 0, sold = all.filter(x => x.advances > 0 && x.first_written > addDays(C.last, -365)), up = sold.length ? round2(sum(sold, x => x.advances) / sold.length) : 0, later = /renewal|residual/.test(m[2] || '') || /year|month/.test(m[3] || ''), v = later ? (/month/.test(m[3] || '') ? round2(yr / 12) : yr) : up; if (!(v > 0)) return null;
      return { kind: 'onepays', value: v, head: money(v), line: later ? `Residuals ${/month/.test(m[3] || '') ? 'a month' : 'a year'} from one ${ofFam} policy, on average` : `Up front on one ${ofFam} policy, on average`, rows: [later ? up > 0 && { l: 'Up front', v: money(up) } : yr > 0 && { l: 'Residuals a year after that', v: money(yr) }].filter(Boolean), note: later ? `${count(on.length, 'policy', 'policies')} in force.` : `${count(sold.length, 'sale')} in the last twelve months of statements.`, view: 'rates', client: null }; }
    // who moved from one plan to another
    if ((m = /^(?:who|which clients?|how many (?:clients|people)|clients who|what clients?) (?:have |has )?(?:switched|changed|moved|replaced)(?: (?:their )?(?:plans?|carriers?|policy|policies|coverage|companies))?(?: (this year|last year|in 20\d\d|20\d\d|last month|this month))?$|^(?:which |what )?policies (?:that )?(?:were|got|have been) replaced(?: (this year|last year|in 20\d\d))?$/.exec(q)) && D.switches && Array.isArray(D.switches.items) && !/ agent| last| to /.test(s.replace(/ last (?:year|month) /, ' '))) { const w = m[1] || m[2] || '', y = /this year/.test(w) ? ty : /last year/.test(w) ? ty - 1 : +(/20\d\d/.exec(w) || [0])[0], mo = /last month/.test(w) ? addMonths(today.slice(0, 7) + '-01', -1).slice(0, 7) : /this month/.test(w) ? today.slice(0, 7) : '', l = D.switches.items.filter(x => (!y || x.year === y) && (!mo || x.date.startsWith(mo)) && (!/ (?:carriers?|companies) /.test(s) || x.carrier_changed)), who2 = new Set(l.map(x => x.client)).size, same = l.filter(x => !x.carrier_changed).length;
      return { kind: 'moved', value: who2, head: who2 ? count(who2, 'client') : 'Nobody', line: `Moved to another plan${y ? ` in ${y}` : mo ? ` in ${MONTH[+mo.slice(5) - 1]}` : ' of yours, all time'}`, rows: list8(l, x => ({ l: nameOf(x.client), v: x.carrier_changed ? `${x.from.carrier} to ${x.to.carrier}` : `within ${x.to.carrier}`, client: x.client })), note: l.length ? `${count(l.length - same, 'move')} to another carrier, ${same} within the same one.` : '', view: 'switches', client: null }; }
    // the newest prospect, and the ones past their day
    if (D.prospects && Array.isArray(D.prospects.people)) { const P = D.prospects.people;
      if (/^(?:who (?:is|are) )?(?:my |the )?(?:newest|latest|last|most recent) (?:prospects?|leads?)$/.test(q)) { const l = P.slice().sort((a, b) => (a.added < b.added ? 1 : -1)); if (!l.length) return null; return { kind: 'newlead', value: l[0].added, head: l[0].name, line: `Came in ${long(l[0].added)}${l[0].src_label ? `, ${l[0].src_label.toLowerCase()}` : ''}`, rows: l.slice(1, 7).map(x => ({ l: x.name, v: short(x.added) })), note: '', view: 'prospects', client: null }; }
      if (/^(?:(?:which|what|how many|my|who are my|any) )?(?:prospects?|leads?) (?:are |is |that are |who are )?(?:overdue|late|past due)$|^(?:overdue|late) (?:prospects?|leads?)$/.test(q)) { const l = P.filter(x => x.open && x.overdue > 0).sort((a, b) => b.overdue - a.overdue); return { kind: 'lateleads', value: l.length, head: l.length ? count(l.length, 'prospect') : 'None', line: l.length ? 'Past the day of their next step' : 'No prospect is past the day of its next step', rows: list8(l, x => ({ l: x.name, v: `${x.step ? x.step + ', ' : ''}${count(x.overdue, 'day')} late` })), note: '', view: 'prospects', client: null }; } }
    if (/^(?:when (?:is|are) )?(?:my )?next (?:annual )?reviews?$/.test(q) && D.reviews && Array.isArray(D.reviews.clients)) { const l = D.reviews.clients.filter(x => x.on && (x.status === 'booked' || x.status === 'callback')).sort((a, b) => (a.on < b.on ? -1 : 1)); return { kind: 'nextreview', value: l.length ? l[0].on : null, head: l.length ? (l[0].on < today ? `Was ${short(l[0].on)}` : l[0].on === today ? 'Today' : long(l[0].on)) : 'None booked', line: l.length ? `${nameOf(l[0].client)}, ${l[0].status === 'booked' ? 'review booked' : 'call back about their review'}` : 'No annual review is booked', rows: l.slice(1, 7).map(x => ({ l: nameOf(x.client), v: short(x.on), client: x.client })), note: '', view: 'reviews', client: null }; }
    // cards, texts, letters and visits, as Keep in touch has them
    if ((m = /^how many (cards|texts|text messages|emails|letters|visits)(?: (?:did|have) i (?:send|sent|make|made|do|done|write|written))?( .+)?$/.exec(q)) && D.touch && Array.isArray(D.touch.clients)) { const P = m[2] ? periods(` ${m[2].trim()} `, C) : { list: [], rest: '' }; if (P.list.length > 1 || P.rest.replace(/#|\b(?:in|on|during)\b/g, '').trim()) return null;
      const via = { cards: 'card', texts: 'text', 'text messages': 'text', emails: 'email', letters: 'letter', visits: 'visit' }[m[1]], p = P.list[0] || { from: mk(ty, 1, 1), to: today, label: 'this year so far' }, l = D.touch.clients.flatMap(c => (c.history || []).filter(h => h.v === via && inP(h.d, p)).map(h => ({ c: c.client, d: h.d }))).sort((a, b) => (a.d < b.d ? 1 : -1));
      return { kind: 'sent', value: l.length, head: count(l.length, { card: 'card', text: 'text', email: 'email', letter: 'letter', visit: 'visit' }[via]), line: `Logged on Keep in touch ${p.label}`, rows: list8(l, x => ({ l: nameOf(x.c), v: short(x.d), client: x.c })), note: 'Only what was marked there counts.', view: 'touch', client: null }; }

    // what the income leans on
    if (/^(?:what (?:is|are) )?(?:my |the )?(?:biggest|main|largest|greatest) risks?(?: (?:to my (?:income|book|business)|in my book|right now))?$|^what (?:should|could) (?:i )?(?:worry|be worried) (?:me )?about$/.test(q)) {
      const c = ((D.scorecard && D.scorecard.carriers) || []).filter(x => x.residual_year > 0).sort((a, b) => b.residual_year - a.residual_year)[0], W = D.cbwatch && D.cbwatch.totals, K = D.keep && D.keep.ready ? D.keep : null, all = (D.projections && D.projections.residual_annual) || 0; if (!c || !(all > 0)) return null; const pc = Math.round(100 * c.residual_year / all), lose = K ? round2(sum(K.first || [], x => x.lose)) : 0;
      return { kind: 'risks', value: c.residual_year, head: c.carrier, line: `Pays ${pc}% of your residuals: ${money(c.residual_year)} a year hangs on one company`, rows: (W ? [{ l: 'Could be charged back if everyone left today', v: money(W.at_risk) }, { l: 'Likely, going by your book', v: money(W.expected) }] : []).concat(lose > 0 ? [{ l: `Residuals likely to go with the ${K.first.length} likeliest to leave`, v: about(lose) + ' a year' }] : []), note: 'Writing with a second company for each line is what makes it smaller.', view: 'scorecard', client: null }; }
    return null;
  }

  // ---- a working week's questions: unpaid weeks, whom they reached, time off, what to sell, what to write off ----
  const SAY_CMP = / (?:compared (?:to|with)|versus|vs|against|than|from) (?:in |the |my )?(?:last |this )?(?:month|quarter|week|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|q[1-4]|(?:first|second|third|fourth) quarter)\b/;
  function workweek(s, D, C, today, opt) {
    const q = s.trim(), ty = +today.slice(0, 4), all = { carriers: [], families: [] }, wd = d => new Date(ms(d)).getUTCDay(), mon = d => addDays(d, -((wd(d) + 6) % 7)); let m;
    // the one period in the words after a question: undefined when there is more in them than that
    const when = (w, other) => { if (!w || !w.trim()) return other || null; const P = periods(` ${w.trim()} `, C); return P.list.length === 1 && !P.rest.replace(/#|\b(?:in|on|during|for|within)\b/g, '').trim() ? P.list[0] : undefined; };
    const book = () => policiesOf(C).filter(x => x.first_written && x.advances > 0), pcOf = (a, b) => round0(100 * a / b) + '%';

    // weeks without a statement, Monday to Sunday, between the first and the newest one
    if ((m = /^(?:which|what|how many|any|were there any|list(?: the)?) weeks (?:(?:was|were|am) i not (?:get )?paid|did i not (?:get|receive|have) (?:paid|a (?:check|statement|payment|paycheck)|any (?:pay|money))|(?:that |which )?(?:had|have|with) no (?:pay|check|statement|money|payment)|(?:was i |were )?without (?:a |any )?(?:pay|check|statement|money|payment)|i was not paid|i did not get paid|(?:did )?i missed?(?: a (?:check|payment))?)(?: (.+))?$/.exec(q))) {
      const p = when(m[1], { from: addDays(addMonths(C.last, -12), 1), to: C.last, label: 'in the last 12 months' }); if (p === undefined) return null;
      const a = p.from > C.first ? p.from : C.first, b = p.to < C.last ? p.to : C.last, paid = new Set(C.S.map(x => mon(x.date))), out = []; let n = 0; for (let d = mon(addDays(a, 6)); d <= b; d = addDays(d, 7)) { n++; if (!paid.has(d)) out.push(d); }
      if (a > b) return { kind: 'unpaidweeks', value: null, head: 'No statement', line: `None came in ${p.label}`, rows: [], note: '', view: 'overview', client: null };
      return { kind: 'unpaidweeks', value: out.length, head: out.length ? count(out.length, 'week') : 'None', line: out.length ? `Without a statement ${p.label}, of ${n}` : `A statement came in every one of ${count(n, 'week')} ${p.label}`, rows: out.reverse().slice(0, 8).map(d => ({ l: span(d, addDays(d, 6)), v: 'none' })), note: 'Monday to Sunday, up to your newest statement.', view: 'overview', client: null }; }
    if (/^(?:what (?:is|was) )?(?:the |my )?longest (?:i have (?:ever )?(?:gone|been|went) without (?:a )?(?:pay|check|statement|getting paid|being paid|paycheck)|(?:gap|time|stretch|wait) (?:between|without) (?:a |my )?(?:pay|checks?|statements?|paychecks?))$/.test(q)) {
      const d = [...new Set(C.S.map(x => x.date))], l = d.slice(1).map((x, i) => ({ a: d[i], b: x, n: daysApart(d[i], x) })).sort((x, y) => y.n - x.n || (x.b < y.b ? 1 : -1)); if (!l.length) return null;
      return { kind: 'longgap', value: l[0].n, head: count(l[0].n, 'day'), line: `From ${long(l[0].a)} to ${long(l[0].b)}, the longest between two statements`, rows: l.slice(1, 5).map(x => ({ l: span(x.a, x.b), v: count(x.n, 'day') })), note: '', view: 'overview', client: null }; }

    // the last one they called, wrote to or saw (a day or a week of them: ownPage's "seen"): Keep in touch, Call mode and the prospects' last call
    if ((m = /^(?:who|which client|whom) (?:did|have) i (?:last ((?:call|text|email|visit|contact)(?:ed)?|see|seen|saw|talk(?:ed)? to|speak to|speak with|reach out to)|((?:call|text|email|visit|contact)(?:ed)?|see|seen|saw|talk(?:ed)? to|speak to|speak with|reach out to) last)$/.exec(q)) && D.touch && Array.isArray(D.touch.clients)) {
      const w = (m[1] || m[2]).replace(/^(call|text|email|visit|contact)ed$/, '$1').replace(/^talked/, 'talk').replace(/^(?:seen|saw)$/, 'see'), via = /^(?:call|text|email|visit)$/.test(w) ? [w] : w === 'see' ? ['visit'] : /^(?:talk|speak)/.test(w) ? ['call', 'visit'] : ['call', 'text', 'email', 'visit', 'letter', 'card'];
      const l = D.touch.clients.flatMap(c => (c.history || []).filter(h => via.includes(h.v)).map(h => ({ d: h.d, c: c.client, who: nameOf(c.client), how: h.v }))).concat(((opt && opt.notes) || []).filter(x => x.talk && x.c && x.d && !x.ahead && x.d <= today && via.some(v => new RegExp('\\b' + v, 'i').test(x.t || ''))).map(x => ({ d: x.d, c: x.c, who: nameOf(x.c), how: via.find(v => new RegExp('\\b' + v, 'i').test(x.t)) })),
        via.includes('call') ? (((D.prospects || {}).people) || []).filter(x => x.called).map(x => ({ d: x.called, c: null, who: x.name, how: 'call' })) : []).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.who < b.who ? -1 : 1)).filter((x, i, L) => L.findIndex(y => y.who === x.who) === i);
      const note = 'What is marked on Keep in touch, in Call mode and on Prospects.'; if (!l.length) return { kind: 'reached', value: null, head: 'Nobody yet', line: 'Nothing like that is marked yet', rows: [], note, view: 'touch', client: null };
      return { kind: 'reached', value: l[0].d, head: l[0].who, line: `${cap(l[0].how)} ${onDay(l[0].d)}, your newest`, rows: l.slice(1, 6).map(x => ({ l: x.who, v: (via.length > 1 ? x.how + ', ' : '') + short(x.d), client: x.c })), note, view: 'touch', client: l[0].c }; }

    // continuing education: what they wrote beside the license
    if (/^(?:how many|what|which|when are|when do|do i (?:have|need))\b.* (?:ce|continuing education)(?: (?:credits?|hours?|classes|courses?|requirements?))?(?: (?:do i need|are due|due|do i have left|for my license|this year))*$/.test(q) && D.ready && Array.isArray(D.ready.dated)) {
      const L = D.ready.dated.filter(x => x.kind === 'license').sort((a, b) => ((a.expires || '9') < (b.expires || '9') ? -1 : 1)), c = L.filter(x => /\bCE\b|continuing ed|credit|hour/i.test(x.note || '')); if (!L.length) return { kind: 'cehours', value: null, head: 'No license noted', line: 'Add yours on Ready to sell, with the hours it needs in the note', rows: [], note: '', view: 'ready', client: null };
      const x = c[0] || L[0]; return { kind: 'cehours', value: x.expires || null, head: c.length ? (/\d+(?= (?:CE|hours?|credits?))/i.exec(x.note) ? `${/\d+(?= (?:CE|hours?|credits?))/i.exec(x.note)[0]} hours` : 'See the note') : 'Not noted yet', line: c.length ? `${x.name}: ${x.note}` : 'Write the hours in the note beside the license', rows: L.slice(0, 6).map(y => ({ l: y.name, v: y.expires ? 'by ' + long(y.expires) : 'no date' })), note: 'The license\u2019s own day: most states want the hours done by then.', view: 'ready', client: null }; }
    if (/^(?:what is |whats |show me |where is |find )?my (?:npn|national producer number|(?:producer|agent|license) (?:number|id))(?: number)?$/.test(q)) return { kind: 'ownnumber', value: null, head: 'Not kept here', line: 'nipr.com looks up an agent\u2019s NPN by name and state', rows: [], note: 'You can put it in the note beside your license.', view: 'ready', client: null };

    // clients with more than one: bought in a time, and the share that has two or more now
    if ((m = /^(?:who|which clients?|how many (?:clients|people)) (?:has |have )?(?:bought|got|took|purchased|signed up for) (?:more than one|two or more|2 or more|multiple|several|at least two|two|2)(?: different)? (?:policies|policy|plans?|products?)(?: (?:from|with) me)?(?: (.+))?$/.exec(q))) {
      const p = when(m[1], { from: '0000-01-01', to: today, label: 'of all time' }); if (p === undefined) return null; const l = groupBy(book().filter(x => inP(x.first_written, p)), x => x.client).filter(x => x.n > 1).sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1));
      return { kind: 'boughtmany', value: l.length, head: l.length ? count(l.length, 'client') : 'Nobody', line: `More than one policy first paid ${p.label}`, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.k), v: count(x.n, 'policy', 'policies'), client: x.k })), note: 'By the day of the statement that first paid each.', view: 'clients', client: l.length === 1 ? l[0].k : null }; }
    if ((m = /^(?:what |how much )?(?:is the )?(?:percent|percentage|share|part|how many)(?: of)? (?:my |the )?(?:clients|people|customers) (?:that |who )?(?:have|has|own|with|hold) (only one|just one|one|more than one|two or more|2 or more|multiple|two|2|three or more|3 or more|three|3)(?: active)? (?:policies|policy|plans?|products?)(?: with me)?$/.exec(q)) && / (?:percent|percentage|share|part) /.test(s)) {
      const g = groupBy(policiesOf(C).concat(soldBefore(C)).filter(live), x => x.client), w = m[1], min = /three|3/.test(w) ? 3 : 2, one = /^(?:only |just )?one$/.test(w), hit = g.filter(x => (one ? x.n === 1 : x.n >= min)).length; if (!g.length) return null;
      return { kind: 'manyshare', value: round0(100 * hit / g.length), head: pcOf(hit, g.length), line: `${count(hit, 'client')} of ${N0.format(g.length)} ${hit === 1 ? 'has' : 'have'} ${one ? 'one policy' : min === 2 ? 'two or more' : 'three or more'} in force`, rows: [1, 2, 3].map(k => { const n = g.filter(x => (k === 3 ? x.n >= 3 : x.n === k)).length; return { l: k === 3 ? 'Three or more' : k === 2 ? 'Two' : 'One', v: `${N0.format(n)}, ${pcOf(n, g.length)}` }; }), note: '', view: 'clients', client: null }; }

    // pay by the hour, and a month off
    if ((m = /^(?:how much|what) (?:do|did|am|was) i (?:make|made|making|earn|earned|earning|get paid|paid) (?:per|an|by the|each|a) hour(?: (?:if i work|at|working|for) (\d{1,2}) hours? a week)?(?: (.+))?$|^(?:what is )?my (?:hourly (?:rate|pay|wage|income)|pay (?:per|an) hour)(?: (?:at|for) (\d{1,2}) hours? a week)?$/.exec(q))) {
      const p = when(m[2], null), H = Math.min(80, +(m[1] || m[3] || 40)) || 40; if (p === undefined) return null; const ly = +C.last.slice(0, 4), P = p || { from: mk(ly, 1, 1), to: mk(ly, 12, 31), label: `in ${ly}` }, a = P.from > C.first ? P.from : C.first, b = P.to < C.last ? P.to : (C.last.slice(0, 7) === P.to.slice(0, 7) && P.to < today ? P.to : C.last); if (a > b) return null;
      const weeks = (daysApart(a, b) + 1) / 7, pay = amount(C, 'net', P, all), v = round2(pay / weeks / H); if (weeks < 4) return null;
      return { kind: 'perhour', value: v, head: money(v), line: `An hour ${P.label}, at ${H} hours a week`, rows: [{ l: 'Take-home pay', v: money(pay) }, { l: 'Weeks', v: String(round0(weeks)) }, { l: 'A week', v: money(pay / weeks) }], note: 'Hours are not kept here: say yours, as in \u201cat 30 hours a week\u201d. Before costs and taxes.', view: 'overview', client: null }; }
    if ((m = /^(?:can i (?:(?:afford to )?(?:take|have)|afford)|(?:what|how much) (?:happens|would happen|do i (?:make|get|lose)|would i (?:make|get|lose|still make|still get)|will i (?:make|get)) if i (?:take|took|stop|stopped)|could i (?:take|afford)(?: to take)?)(?: off)? ?(?:(?:selling|working|writing)(?: for)? ?)?(?:a|one|1|(two|three|2|3|six|6))? ?(month|months|week|weeks|year)?(?: off)?$/.exec(q)) && (m[2] || /stop/.test(q)) && D.value && Array.isArray(D.value.cashflow) && D.value.cashflow.length >= 12) {
      const K = { two: 2, 2: 2, three: 3, 3: 3, six: 6, 6: 6 }[m[1]] || 1, wk = /week/.test(m[2] || ''), n = /year/.test(m[2] || '') ? 12 : K, cf = D.value.cashflow.filter(x => mk(x.year, x.month, 28) >= today).slice(0, n); if (!cf.length) return null; const part = wk ? K * 7 / 30.44 : 1, v = round2(sum(wk ? cf.slice(0, 1) : cf, x => x.amount) * part), J = D.projections || {}, miss = (J.seasonality_new || []).length === 12 ? round2(sum(wk ? cf.slice(0, 1) : cf, x => J.seasonality_new[x.month - 1] * (J.newbiz_annual || 0)) * part) : 0, lab = wk ? (K > 1 ? `${K} weeks` : 'a week') : n === 12 ? 'a year' : n > 1 ? `${n} months` : 'a month';
      return { kind: 'timeoff', value: v, head: about(v), line: `Still comes in from residuals over ${lab} without a sale`, rows: (miss > 0 ? [{ l: 'New business you usually write in that time', v: money(miss) }] : []).concat([{ l: 'From', v: `${MONTH[cf[0].month - 1]} ${cf[0].year}` }]), note: 'Before costs and taxes. Clients who leave while you are away are not in it.', view: 'forecast', client: null }; }

    // the day of the week they write most on: the applications logged
    if (/^(?:what|which) day(?: of the week)? (?:do|did) i (?:usually )?(?:sell|write|close)(?: the)? (?:the )?most(?: (?:on|apps|applications|policies|business))?$|^(?:what (?:is|was) )?(?:my )?(?:best|busiest|strongest) (?:sales |selling )?(?:day|check) (?:of the week(?: to sell| for (?:sales|selling))?|to sell|for (?:sales|selling))$/.test(q)) {
      const l = ((D.apps || {}).items || []).filter(x => x.written && x.status !== 'out'), g = [1, 2, 3, 4, 5, 6, 0].map(k => ({ k, n: l.filter(x => wd(x.written) === k).length })), top = Math.max(...g.map(x => x.n)), T = g.filter(x => x.n === top);
      if (l.length < 8) return { kind: 'sellday', value: null, head: 'Not known yet', line: `${count(l.length, 'application')} logged: eight are needed to say`, rows: [], note: 'Statements have the day a policy was paid, not the day you wrote it.', view: 'apps', client: null };
      return { kind: 'sellday', value: top, key: T.map(x => WEEK[x.k]).join(' and '), head: T.slice(0, 2).map(x => WEEK[x.k]).join(' and '), line: `${count(top, 'application')}${T.length > 1 ? ' each' : ''}, of ${l.length} logged`, rows: g.filter(x => x.n).map(x => ({ l: WEEK[x.k], v: String(x.n) })), note: '', view: 'apps', client: null }; }

    // what to sell more of: what an average policy of each kind is worth over five years
    if (/^(?:what|which) (?:product|line|plan|type of policy|kind of policy|policies|products)?s? ?(?:should|could) i (?:sell|write|focus on|push)(?: more)?(?: of)?(?: to (?:make|earn) more(?: money)?)?$|^(?:what|which) (?:product|line|kind of policy|type of policy|sale)s? (?:is|are|pays?|makes?) (?:the )?(?:most (?:profitable|valuable|lucrative)|worth (?:the )?most|best to sell|(?:me )?(?:the )?most over time)$/.test(q)) {
      const l = FAMILIES.filter(([k]) => book().filter(x => x.family === k).length >= 3).map(([k, name]) => { const r = everyday(norm(`how much is a ${name === 'Dental and Vision' ? 'dental' : name.toLowerCase()} policy worth`), D, C, today, opt); return r && r.kind === 'famworth' ? { k, name, v: r.value } : null; }).filter(Boolean).sort((a, b) => b.v - a.v); if (l.length < 2) return null;
      return { kind: 'sellwhat', key: l[0].k, value: l[0].v, head: l[0].name, line: `${about(l[0].v)} over five years from an average policy, the most of what you sell`, rows: l.map(x => ({ l: x.name, v: about(x.v).replace('About ', '') })), note: 'Up front and residuals, going by your own statements. How long each takes to sell is not in it.', view: 'products', client: null }; }
    if ((m = /^(?:what (?:is|was) )?(?:my )?(?:most|best|top) (?:sold|selling|written) (product|line|carrier|company|plan)s?(?: (.+))?$/.exec(q))) return ask(`which ${/carrier|compan/.test(m[1]) ? 'carrier' : 'product'} do i sell the most ${m[2] || ''}`, D, opt);
    // carriers they used to write
    if (/^(?:which|what) (?:carriers?|compan(?:y|ies)) (?:have i (?:stopped|quit) (?:selling|writing|using)|did i (?:stop|quit) (?:selling|writing|using)|do i (?:no longer|not) (?:sell|write|use)(?: any ?more| now)?|have i not (?:sold|written|used)(?: (?:lately|recently|in a year|in over a year|this year))?)$/.test(q)) {
      const g = groupBy(book(), x => x.carrier).map(x => ({ c: x.k, n: x.n, last: book().filter(y => y.carrier === x.k).reduce((a, y) => (y.first_written > a ? y.first_written : a), '') })), since = addDays(C.last, -365), l = g.filter(x => x.last <= since).sort((a, b) => (a.last < b.last ? 1 : -1)); if (!g.length) return null;
      return { kind: 'oldcarriers', value: l.length, head: l.length ? count(l.length, 'carrier') : 'None', line: l.length ? 'No new policy with them in a year' : `Every one of your ${g.length} carriers had a new policy within a year`, rows: (l.length ? l : g.sort((a, b) => (a.last < b.last ? -1 : 1))).slice(0, 8).map(x => ({ l: x.c, v: `last ${short(x.last)}, ${x.last.slice(0, 4)}` })), note: 'By the day of the statement that first paid each policy.', view: 'carriers', client: null }; }

    // why the newest statement is smaller or bigger than the one before
    if (/^why (?:is|was) (?:my |the |this )?(?:newest |latest |last |this week s |week s )?(?:check|pay ?check|statement|deposit|pay(?=.* (?:this week|this time|last week)$))(?: so)? (?:smaller|lower|less|down|short|small|low|bigger|higher|more|up|big)(?: (?:this week|this time|than (?:last week|usual|the last(?: one)?|before)))*$|^why did i (?:get|make|earn) (?:so little |so much )?(?:less|more)?(?: money)?(?: ?(?:this week|this time))$/.test(q) && !/ (?:month|year) /.test(s)) {
      const d = [...new Set(C.S.map(x => x.date))]; if (d.length < 2) return null; const at = x => ['adv', 'residual', 'cb', 'bonus', 'net'].reduce((o, k) => ({ ...o, [k]: k === 'cb' ? amount(C, 'cb', { from: x, to: x }, all) : amount(C, k, { from: x, to: x }, all) }), {}), a = at(d[d.length - 1]), b = at(d[d.length - 2]), v = round2(a.net - b.net), N = { adv: 'New business', residual: 'Residuals', cb: 'Chargebacks', bonus: 'Bonuses' }, l = Object.keys(N).map(k => ({ k, d: round2(a[k] - b[k]) })).filter(x => x.d).sort((x, y) => (v < 0 ? x.d - y.d : y.d - x.d)), sg = n => (n > 0 ? '+' : '') + money(n);
      return { kind: 'whycheck', value: v, head: v ? `${v > 0 ? 'Up' : 'Down'} ${money(Math.abs(v))}` : 'The same', line: `${short(d[d.length - 1])} against ${long(d[d.length - 2])}` + (l.length && v ? `, mostly ${N[l[0].k].toLowerCase()}` : ''), rows: l.map(x => ({ l: N[x.k], v: sg(x.d) })).concat([{ l: short(d[d.length - 1]), v: money(a.net) }, { l: short(d[d.length - 2]), v: money(b.net) }]), note: 'Take-home pay of your two newest statements.', view: 'overview', client: null }; }

    // what counts as a write-off, the biggest cost, and whether money for leads came back
    const X = costsOf(), items = ((D.costs || {}).items) || [];
    if (X && /^(?:what|which) (?:all )?(?:can|could|may|should) i (?:deduct|write off|claim|expense)(?: (?:on|from|for|as) (?:my )?(?:taxes|tax|an (?:insurance )?agent|expenses?|a business expense))?$|^(?:what|which) (?:expenses?|costs?|things) (?:are|is|can i|count as|can be) (?:tax )?(?:deductible|deduct|write off|deducted|written off|a write off|write offs)$|^how (?:do|can|could|should) i (?:lower|reduce|cut|save(?: money)? on|pay less(?: in)?|bring down) (?:my )?(?:taxes|tax)$/.test(q)) {
      const per = (D.costs && D.costs.mile || []).filter(x => x.from <= today).pop(), y = +today.slice(0, 4), t = k => (((D.costs || {}).years || {})[k] || null), less = / (?:lower|reduce|cut|save|less|bring) /.test(s);
      const got = k => X.together((((D.expenses || {}).config) || {})[k] || {}, t(k)).deductible, now = got(y), was = got(y - 1);
      return { kind: 'writeoffs', value: now > 0 ? now : was, head: now > 0 ? money(now) : was > 0 ? money(was) : 'What work costs you', line: now > 0 || was > 0 ? `Deductible in ${now > 0 ? y : y - 1} on your Expenses page` : 'Nothing is on Expenses yet, and each of these lowers the tax', rows: [per ? { l: 'Driving for work', v: `${per.cents}\u00a2 a mile` } : null, { l: 'Business meals', v: 'half' }, ...X.KINDS.filter(k => k.share === 1 && k.k !== 'other').slice(0, 5).map(k => ({ l: k.label, v: 'all of it' })), less ? { l: 'A SEP IRA or solo 401(k)', v: 'what you put in' } : null].filter(Boolean), note: 'What is ordinary and necessary for the work. Keep the receipts, and ask your tax preparer about the rest.', view: 'expenses', client: null }; }
    if (X && ((m = /^(?:what (?:is|was|are|were) )?(?:my )?(?:biggest|largest|highest|top) (?:business )?(?:expenses?|costs?|cost of doing business)(?: (.+))?$/.exec(q)) || (m = /^(?:what|where) (?:do|did) i spend (?:the )?most(?: (?:money )?on)?(?: (.+))?$/.exec(q)))) {
      const p = when(m[1], null); if (p === undefined) return null; const y = p ? p.year : [ty, ty - 1].find(k => items.some(x => x.d.startsWith(String(k))) || ((D.expenses || {}).config || {})[k]) || ty; if (!y) return null;
      const r = (X.together((((D.expenses || {}).config) || {})[y] || {}, (((D.costs || {}).years) || {})[y] || null).rows || []).filter(x => x.amount > 0).sort((a, b) => b.amount - a.amount), tot = round2(sum(r, x => x.amount)); if (!r.length) return { kind: 'bigcost', value: 0, head: 'Nothing kept yet', line: p ? `No cost is on Expenses for ${y}` : 'Add a cost or a drive on Expenses and ask again', rows: [], note: '', view: 'expenses', client: null };
      return { kind: 'bigcost', key: r[0].k, value: r[0].amount, head: r[0].label, line: `${money(r[0].amount)} in ${y}, ${pcOf(r[0].amount, tot)} of what the work cost`, rows: r.slice(0, 8).map(x => ({ l: x.label, v: money(x.amount) })), note: '', view: 'expenses', client: null }; }
    if (X && /^(?:is|are|was|were) (?:my |the |buying |paying for )*(?:leads?|lead money|money for leads|lead spend(?:ing)?|marketing)(?: money)? (?:worth (?:it|the money)|paying off|paying for (?:itself|themselves)|working)$|^(?:do|does|did) (?:my )?(?:leads?|marketing) (?:pay off|pay for (?:itself|themselves)|make money)$|^(?:what is )?(?:my )?(?:return|roi) on (?:my )?(?:leads?|marketing)$/.test(q)) {
      const S = X.perSource((D.prospects || {}).people, items, { typed: ((D.expenses || {}).config) || {} }), T = S.total; if (!(T.spent > 0)) return { kind: 'leadworth', value: null, head: 'Not known yet', line: 'No cost for leads or marketing is on a source yet', rows: S.rows.filter(w => w.paid > 0).slice(0, 6).map(w => ({ l: w.label, v: money(w.paid) })), note: 'Log what you spend on leads on Expenses, and each source shows what came back.', view: 'prospects', client: null };
      return { kind: 'leadworth', value: T.net, head: T.net > 0 ? 'Yes, so far' : 'Not yet', line: `${money(T.paid)} came back for ${money(T.spent)} spent`, rows: S.rows.filter(w => w.spent > 0 || w.paid > 0).slice(0, 6).map(w => ({ l: w.label, v: `${money(w.paid)} for ${money(w.spent)}` })), note: 'What their policies paid up to your newest statement. Residuals still to come are not in it.', view: 'prospects', client: null }; }

    // a year further on, as Projections shows it with the agent's own settings there
    if ((m = /^(?:how much|what) (?:will|would|could|can|do|should) (i|my (?:residuals?|renewals?|income|pay)) (?:be )?(?:going to )?(?:make|earn|get|pay|be|be making|be earning|have|expect)?(?: (?:in|a year in|from) )?(residuals? |renewals? )?(?:(?:in|by) )?(20\d\d|(\d{1,2}|two|three|four|five|ten) years?(?: from now)?)$/.exec(q)) && opt && opt.ahead) {
      const y = m[4] ? ty + (NUM[m[4]] || +m[4]) : +m[3], k = y - +C.last.slice(0, 4), L = k >= 1 && k <= 15 && y > ty ? opt.ahead(k) : null, x = Array.isArray(L) && L.find(z => z.year === y), rs = /residual|renewal/.test(m[1] + (m[2] || '')); if (!x || !(x.net > 0)) return null;
      return { kind: 'farahead', value: round2(rs ? x.residual : x.net), head: about(rs ? x.residual : x.net), line: `${rs ? 'Residuals' : 'Take-home pay'} in ${y}, if things go on as they do`, rows: L.filter(z => z.year <= y).slice(-6).map(z => ({ l: String(z.year), v: about(rs ? z.residual : z.net).replace('About ', '') })), note: 'From Projections, where you can change what it assumes.', view: 'projections', client: null }; }

    // how many clients there were on a day, and when the hundredth came or the next hundred is there
    // counted as today's active clients are (clients.js): a policy is active once its residual has begun, as long after the sale as its line
    // usually takes, and until its last one; a Medicare Advantage or Part D plan from its sale on, as its residual waits for the January after its first year
    const lag = new Map((((D.plan || {}).fams) || []).map(x => [x.family, Math.round((x.lag || 0) * 30.44)])), P2 = policiesOf(C).concat(soldBefore(C)), ma = x => x.family === 'Medicare Advantage' || x.family === 'Part D (PDP)', begins = x => mk(+x.first_written.slice(0, 4) + (x.first_written.slice(5) >= '10-15' ? 2 : 1), 1, 31);
    const was = (x, d) => (!x.first_written ? true : x.first_written > d ? false : ma(x) ? live(x) || x.last_residual > d || d < begins(x) && x.status === 'No' : (live(x) || x.last_residual > d) && addDays(x.first_written, lag.get(x.family) || 30) <= d);
    const atDay = d => new Set(P2.filter(x => (d >= C.last ? live(x) : was(x, d))).map(x => x.client)).size;

    if ((m = /^how many (?:active )?clients (?:did i have|were there|had i) (?:(?:at|by) the (?:end|start|beginning) of )?(.+)$/.exec(q)) && !/ (?:start|beginning) /.test(s)) { const p = when(m[1], undefined); if (!p || p.to < C.first || p.from > C.last) return null; const d = p.to < C.last ? p.to : C.last, v = atDay(d), now = atDay(C.last);
      return { kind: 'clientsat', value: v, head: count(v, 'client'), line: `With an active policy on ${long(d)}`, rows: [{ l: `Now, ${long(C.last)}`, v: N0.format(now) }, { l: 'Difference', v: (now - v > 0 ? '+' : '') + N0.format(now - v) }], note: 'Worked out from your statements, within a few in a hundred.', view: 'clients', client: null }; }
    if (/^(?:what (?:is|was) )?(?:my )?net (?:new clients|client (?:growth|gain)|growth in clients)(?: this year| last year| in the last year)?$|^how many (?:more |net )?(?:new )?clients (?:do i have|have i gained) than (?:last year|a year ago)$|^how (?:much|fast) is my book growing$|^is my (?:book|client base|client list) growing$/.test(q)) { const last = / last year$/.test(q) && !/ than /.test(s) ? mk(ty - 1, 12, 31) : C.last, b = last < C.last ? last : C.last, a = addDays(b, -365); if (a < C.first) return null; const v = atDay(b) - atDay(a);
      return { kind: 'netclients', value: v, head: `${v > 0 ? '+' : ''}${count(v, 'client')}`, line: `From ${N0.format(atDay(a))} to ${N0.format(atDay(b))} in a year`, rows: [{ l: long(a), v: N0.format(atDay(a)) }, { l: long(b), v: N0.format(atDay(b)) }], note: 'Clients with a policy in force, those who left taken off.', view: 'clients', client: null }; }
    if ((m = /^when (?:did|will|do) i (?:hit|reach|get to|get|pass|have|get my) (?:my )?(\d{1,2},?\d{3}|\d{1,4})(?:st|nd|rd|th)? (?:active )?clients?$/.exec(q))) {
      const N = +m[1].replace(',', ''), f = new Map(); for (const x of policiesOf(C)) if (x.first_written && (!f.has(x.client) || x.first_written < f.get(x.client))) f.set(x.client, x.first_written); const l = [...f].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : 1)), now = atDay(C.last); if (!N) return null;
      if (/^when will/.test(q) && now < N) { const a = addDays(C.last, -365), g = a >= C.first ? now - atDay(a) : 0; if (g <= 0) return { kind: 'clientgoal', value: null, head: 'Not at this pace', line: `${count(now, 'client')} now, and no more than a year ago`, rows: [], note: 'Clients with a policy in force.', view: 'clients', client: null };
        const d = addDays(C.last, Math.ceil((N - now) / g * 365)); return { kind: 'clientgoal', value: d, head: daysApart(C.last, d) > 3650 ? 'In over ten years' : `Around ${MONTH[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`, line: `${count(N, 'client')}, at ${count(g, 'more', 'more')} a year`, rows: [{ l: 'Now', v: N0.format(now) }, { l: 'A year ago', v: N0.format(now - g) }], note: 'Clients with a policy in force, those who left taken off.', view: 'clients', client: null }; }
      if (l.length < N) return { kind: 'clientgoal', value: null, head: 'Not yet', line: `${count(l.length, 'client')} on your statements so far`, rows: [], note: '', view: 'clients', client: null };
      return { kind: 'clientgoal', value: l[N - 1][1], head: long(l[N - 1][1]), line: `${N === 1 ? 'Your first client' : `Client number ${N0.format(N)}`}: ${nameOf(l[N - 1][0])}`, rows: [{ l: 'On your statements so far', v: N0.format(l.length) }, { l: 'With a policy in force', v: N0.format(now) }], note: 'By the day of the statement that first paid each.', view: 'clients', client: l[N - 1][0] }; }

    // what one more client brings, how many policies end, how long a sale takes and why prospects say no
    if (/^(?:what|how much) (?:is|will|does|would) (?:a|one|another|one more|each|an average|my average) (?:new )?client (?:worth|make me|bring(?: me| in)?|pay me|earn me|be worth)(?: to me)?(?: (?:over (?:their|its|the) (?:lifetime|life|years|time)|over (?:five|5) years|long term|in total))?$|^(?:what is )?(?:my |the )?(?:average )?(?:client )?lifetime value(?: of (?:a|my|an average) clients?)?$|^what is my average client worth over (?:their|the) (?:lifetime|years|time)$/.test(q) && !/^(?:what is a client worth|what is an average client worth)$/.test(q)) {
      const keep = (D.value && D.value.base_retention) || 0.9, sold = book().filter(x => x.first_written > addDays(C.last, -730)), n = new Set(sold.map(x => x.client)).size, on = atDay(C.last), yr = on ? ((D.projections || {}).residual_annual || 0) / on : 0, up = n ? sum(sold, x => x.advances) / n : 0; if (!(up > 0)) return null; let v = up; for (let i = 1; i < 5; i++) v += yr * Math.pow(keep, i);
      return { kind: 'clientlife', value: round2(v), head: about(v), line: 'Over five years from an average client', rows: [{ l: 'Up front, with all they bought', v: money(up) }, { l: 'Then a year, while they stay', v: money(yr) }, { l: 'Stay each year', v: Math.round(keep * 100) + '%' }], note: 'Up front: your sales of the last two years. Residuals: what an average client pays you now.', view: 'value', client: null }; }
    const PR = ((D.prospects || {}).people) || [];
    if (/^how long (?:does it take|do i take|does it usually take|is it|am i taking)(?: me)?(?: on average)? to (?:close|win|make|land)(?: (?:a|an|one))?(?: (?:sale|prospect|lead|deal|client))?$|^(?:what is )?(?:my )?(?:average )?(?:sales cycle|time to close|days to close)$/.test(q)) {
      const l = PR.filter(x => x.stage === 'won' && x.days_to_close != null).map(x => x.days_to_close).sort((a, b) => a - b), T = ((D.prospects || {}).totals) || {}, v = l.length ? (T.avg_days != null ? T.avg_days : round1(sum(l, x => x) / l.length)) : null;
      return { kind: 'closetime', value: v, head: v == null ? 'Not known yet' : `${v} ${v === 1 ? 'day' : 'days'}`, line: v == null ? 'No prospect you logged has been won yet' : `On average, from the day a prospect came in to the sale, ${l.length} won`, rows: l.length > 1 ? [{ l: 'Quickest', v: count(l[0], 'day') }, { l: 'Slowest', v: count(l[l.length - 1], 'day') }] : [], note: 'By the prospects you marked as won.', view: 'prospects', client: null }; }
    if (/^why (?:do|did|am|have|are) (?:i |my )?(?:lose|lost|losing|not (?:winning|closing)|leads?|prospects?)(?: (?:prospects?|leads?|sales|deals|more sales|my prospects|my leads))?(?: (?:say no|not (?:buy|buying|close|closing)))?$|^why (?:prospects?|leads?) say no$/.test(q)) {
      const g = groupBy(PR.filter(x => x.stage === 'lost'), x => x.reason_label || 'No reason noted').sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1)), n = sum(g, x => x.n); if (!n) return { kind: 'lostwhy', value: 0, head: 'None lost', line: 'No prospect is marked as lost', rows: [], note: '', view: 'prospects', client: null };
      return { kind: 'lostwhy', key: g[0].k, value: g[0].n, head: g[0].k, line: `${N0.format(g[0].n)} of ${count(n, 'prospect')} you lost`, rows: g.slice(0, 8).map(x => ({ l: x.k, v: N0.format(x.n) })), note: '', view: 'prospects', client: null }; }
    return null;
  }

  function ask(text, D, opt) {
    const today = (opt && opt.today) || isoOf(Date.now() - new Date().getTimezoneOffset() * 60000);
    if (!D || !D.series) return null;
    let s = norm(text); if (s.trim().length < 2) return null;
    const C = readBook(D, today);
    if (!C.last) return null;
    const nameWords = C.names, inNames = C.inNames || (C.inNames = new Set(nameWords.flatMap(n => n.last.concat(n.first))));
    s = resaid(spelled(s, inNames)); const full = s;
    const word = meaning(full), miss = w => (word ? word.r : unsure(w, full)); if (word && word.sure) return word.r; const kindOf = planned(full, C) || plain(full, D, C, today) || forward(full, D, C, today, opt) || seasons2(full, D, C) || everyday(full, D, C, today, opt) || workweek(full, D, C, today, opt); if (kindOf) return { ...kindOf, asks: true }; const med = mednumber(full, D, today); if (med) return { ...med, asks: true };   // the whole line was read as a question: Search shows it too

    // a slip of one letter in a word it knows ("residaul"), unless that is somebody's name
    const typed = {};
    s = ' ' + s.trim().split(' ').map(w => {
      if (w.length < 4 || /\d/.test(w) || inNames.has(w) || KNOWN.has(w)) return w;
      // four letters: only two of them swapped ("mcuh")
      const c = [...KNOWN].filter(k => k[0] === w[0] && (w.length > 4 ? k.length >= 5 && near(w, k) : k.length === 4 && near(w, k) && [...k].sort().join() === [...w].sort().join())); if (c.length !== 1) return w; typed[c[0]] = w; return c[0];
    }).join(' ') + ' ';

    // 1. a client's whole name
    let who = [];
    for (const n of nameWords) {
      if (!n.first.length || !n.last.length) continue;
      const a = ` ${n.first[0]} ${n.last.join(' ')} `, b = ` ${n.last.join(' ')} ${n.first[0]} `, all = ` ${n.first.join(' ')} ${n.last.join(' ')} `;
      const hit = s.includes(all) ? all : s.includes(a) ? a : s.includes(b) ? b : null; if (hit) who.push({ c: n.c, hit });
    }
    if (who.length) { const L = Math.max(...who.map(w => w.hit.length)); who = who.filter(w => w.hit.length === L); s = s.replace(who[0].hit, ' # '); if (who.some(w => w.hit !== who[0].hit)) return miss([]); }
    who = who.map(w => w.c);

    // 2. carriers and products
    const carriers = [], names = [...new Set(split(C).map(r => r.carrier).concat(policiesOf(C).map(p => p.carrier)))].filter(Boolean);
    const takeOut = m => { s = s.slice(0, m.index) + ' # ' + s.slice(m.index + m[0].length); };
    for (const n of names.slice().sort((a, b) => b.length - a.length)) {
      const w = words(n), m = w.length ? new RegExp('\\b' + w.join(' ') + '\\b').exec(s) : null;
      if (m) { carriers.push(n); takeOut(m); }
    }
    for (const [re, start] of ALSO) { const m = re.exec(s), hit = m && names.filter(n => start.test(n.toLowerCase())); if (hit && hit.length) { hit.forEach(n => { if (!carriers.includes(n)) carriers.push(n); }); takeOut(m); } }
    for (const n of names) {
      if (carriers.includes(n)) continue;
      const w = words(n)[0]; if (!w || w.length < 4 || COMMON.test(w) || inNames.has(w) || names.some(o => o !== n && words(o)[0] === w)) continue;
      const m = new RegExp('\\b' + w + '\\b').exec(s) || s.trim().split(' ').map(x => (x.length >= 5 && !KNOWN.has(x) && !inNames.has(x) && near(x, w) ? { index: s.indexOf(' ' + x + ' ') + 1, 0: x } : null)).find(Boolean);
      if (m) { carriers.push(n); takeOut(m); }
    }
    // where they live: a town or a ZIP code that one of the saved addresses has ("who lives in Boulder", "clients in 80301")
    let place = null;
    if (!who.length) { const seen = new Set(); for (const c of (D.touch && D.touch.clients) || []) { const m = TOWN_RE.exec(c.addr || ''); if (m) { seen.add(norm(m[1]).trim()); seen.add(m[3]); } }
      for (const t of [...seen].filter(Boolean).sort((a, b) => b.length - a.length)) { const m = new RegExp(`\\b(?:in|near|around|from) (?:the )?${t}\\b`).exec(s); if (m) { place = t; takeOut(m); break; } }
      const ST = (D.ready && D.ready.states) || {}; for (const k of place ? [] : new Set(((D.touch && D.touch.clients) || []).map(c => (TOWN_RE.exec(c.addr || '') || [])[2]).filter(x => x && ST[x]))) { const m = new RegExp(`\\b(?:in|from) (?:the state of )?${norm(ST[k]).trim()}\\b`).exec(s); if (m) { place = '*' + k; takeOut(m); break; } } }
    const families = [], famNames = [];
    const groups = []; for (const [key, name, re] of FAMILIES) { const m = re.exec(s); if (m) { families.push(key); famNames.push(name); groups.push({ name, families: [key] }); takeOut(m); } }

    if (/ 1099(?:s| |necs?)/.test(s)) s = s.replace(/ (?:missing|match(?:es|ed)?|says?|correct|right|wrong|agree|enter(?:ed)?|left|arriv(?:e|ed)|waiting (?:on|for))(?= )/g, ' ');   // said of a 1099: read off the whole question below
    // 3. dates, then what is being asked
    s = s.replace(/ +/g, ' '); const q0 = s, has = new Set();
    // "turning 65", "how am i doing" and the like before the dates, so "is 65" or "new to medicare" isn't read as anything else
    for (const [k, re] of CONCEPTS.slice(0, CONCEPTS.findIndex(x => x[0] === 'goal') - 1)) { let m; while ((m = re.exec(s))) { has.add(k); takeOut(m); } }
    const P = periods(s.replace(/\s+/g, ' '), C); s = P.rest;
    if (P.list.length === 2 && P.list[0].unit === 'month' && P.list[0].from === P.list[1].from && / (?:last|this) /.test(full)) P.list[1] = withYear(P.list[1], +P.list[1].from.slice(0, 4) - 1);   // the same month twice: the year before
    if (!P.list.length && !families.length) { const m = /\bmedicare\b/.exec(s); if (m && !/new to medicare/.test(full)) { families.push(...MEDICARE); famNames.push('Medicare'); takeOut(m); } }
    else { const m = /\bmedicare\b/.exec(s); if (m) { if (!families.length || !families.some(x => MEDICARE.includes(x)) && / medicare (?:and|or|plus|but) | (?:and|or|plus|with) medicare /.test(s)) { families.push(...MEDICARE); famNames.push('Medicare'); groups.push({ name: 'Medicare', families: MEDICARE }); } takeOut(m); } }
    // the words of the agent's own work only when nobody on the statements is called that
    for (const [k, re] of CONCEPTS) { let m; while ((m = re.exec(s))) { if ((OWN.has(k) || PAGE.has(k) || k.startsWith('k:')) && inNames.has(m[0])) break; has.add(k); takeOut(m); } }

    // 4. what is left has to be small words, or part of one client's name
    const left = s.replace(/#/g, ' ').split(' ').filter(w => w && !STOP.has(w));
    let several = null;
    if (left.length) {
      if (who.length || left.length > 4) return miss(left.map(w => typed[w] || w));
      let hit = nameWords.filter(n => left.every(w => n.last.includes(w) || n.first.includes(w)));
      if (!hit.length) hit = nameWords.filter(n => left.every(w => w.length >= 5 && n.last.concat(n.first).some(x => near(w, x))));
      if (!hit.length) return miss(left.map(w => typed[w] || w));
      if (hit.length > 1) several = hit.map(n => n.c); else who = [hit[0].c];
    }

    const asks = /^ (?:how|what|when|who|whom|whose|which|did|do|does|has|have|is|are|am|will|can|show|tell|list|give|compare|where)\b/.test(full) || /\?\s*$/.test(String(text));
    const f = { carriers, families, groups, carrierName: carriers.join(' and '), familyName: famNames.join(' and ') };
    const Q = { C, D, has, f, P: P.list, who, several, place, notes: (opt && opt.notes) || null, asks, text: full, today, now: (opt && opt.now) || null, tax: (opt && opt.tax) || null, forms: (opt && opt.forms) || null, headline: (opt && opt.headline) || null, put: (opt && opt.put) || null, ahead: (opt && opt.ahead) || null, owed: (opt && opt.owed) || null, q0 };
    const asked = { P: P.list.slice(), has: [...has] }, year = +today.slice(0, 4); let r = answer(Q);
    // the first days of a year, before its first statement: "this year" has nothing yet, so the year that is over is said, as that
    if ((!r || r.kind === 'none') && P.list.length === 1 && P.list[0].unit === 'year' && P.list[0].year === year && +C.last.slice(0, 4) === year - 1) {
      const was = answer({ ...Q, P: [{ from: mk(year - 1, 1, 1), to: mk(year - 1, 12, 31), label: `in ${year - 1}`, unit: 'year', year: year - 1 }], has: new Set(asked.has) }); if (was && was.kind !== 'none' && was.value != null) r = { ...was, note: `No statement is in for ${year} yet, so this is ${year - 1}.` };
    }
    if (!r) return miss([]);
    // a question in few words ("aetna residuals june") counts as one too, when it names a carrier, product, client or date
    r.asks = asks || (has.has('without') && families.length > 0) || (who.length === 1 && ['phone', 'bday', 'talk', 'notes', 'mail', 'addr', 'appt'].some(k => has.has(k))) || has.has('rival') || (place && has.size > 0) || (P.list.length > 0 && has.size > 0) || ((carriers.length > 0 || families.length > 0) && (has.has('residual') || has.has('cb') || has.has('adv') || has.has('many')));
    return r;
  }
  const TOWN_RE = /, ([^,]+), ([A-Z]{2}) (\d{5})(?:-\d{4})?$/;
  const unsure = (w, full) => ({ kind: 'unsure', words: w, asks: /^ (?:how much|how many|when|who|what|which|did|am i)\b/.test(full) });

  function answer(Q) {
    const { C, D, has, f, today, who, several } = Q, h = k => has.has(k);
    if (h('residual') && h('lapse') && / (?:drop|dropped|drops|lost?|lose) /.test(Q.text) && !h('client') && !h('who') && !h('policy') && !h('many') && !h('much') && !h('retain') && has.delete('lapse')) has.add('versus');   // did my residuals drop
    if (/ busiest /.test(Q.text) && !h('pay') && !h('write')) { has.add('write'); has.add('policy'); }
    const filteredBy = (f.carriers.length || f.families.length) && !who.length && !several;
    if (h('much') && has.size === 1 && filteredBy && / from /.test(Q.text) || !has.size && Q.P.length === 1 && !who.length && !several && (filteredBy || / (?:last|this|total|all time) /.test(Q.text))) has.add('pay');   // how much from Humana, Humana this year, last month
    if (h('many') && has.size === 1 && filteredBy && Q.P.length === 1 && !/ have /.test(Q.text)) has.add('write');   // how many annuities this year
    if (h('ratechg') && (h('client') || h('who')) && !h('carrier') && / rates? (?:increases?|hikes?|raises?|went up|go up|gone up) /.test(Q.text)) { has.delete('ratechg'); has.add('premup'); }   // a client's rate is their premium
    if (h('topsell') && / (?:what|which) day /.test(Q.text)) return null;   // statements come once a week: they don't say the day it was sold
    if (has.delete('topsell')) for (const k of ['best', 'write', 'policy', h('carrier') ? 'carrier' : ['month', 'week', 'quarter', 'year'].find(h) || 'product']) has.add(k);
    const used = new Set(['what', 'which', 'list', 'need', 'have']), use = (...k) => k.forEach(x => used.add(x));
    // everything that was said has to be in the answer: words not used, a second date, a product it can't split by
    const done = (r, left) => {
      left = left || {}; for (const k of has) if (!used.has(k)) return null;
      if (!left.period && Q.P.some(p => p.unit !== 'day' || p.from !== today)) return null;
      if (!left.two && Q.P.length > 1) return null;
      if (!left.carrier && f.carriers.length) return null;
      if (!left.family && f.families.length) return null;
      if (!left.client && who.length) return null;
      return { rows: [], note: '', view: null, client: null, ...r };
    };
    // "how much do i make a year": the last 12 months, not a year that isn't over
    if (!Q.P.length && h('year') && !h('best') && !h('worst') && !h('by') && !h('avg') && C.last) { const from = addDays(C.last, -363); if (from >= C.first) { Q.P = [{ from, to: C.last, label: `in the 12 months to ${long(C.last)}`, unit: 'last', set: true }]; used.add('year'); Q.yearly = true; } }
    const newest = `Your newest statement is ${long(C.last)}.`;
    const of = [f.carrierName, f.familyName].filter(Boolean).join(' '), filtered = f.carriers.length || f.families.length;
    const none = q => (q.from > C.last ? { kind: 'none', value: null, head: 'Nothing yet', line: `No statement yet ${q.label}`, rows: [], note: newest, view: 'month' } : q.to < C.first ? { kind: 'none', value: null, head: 'No statements then', line: `Your statements start ${long(C.first)}`, rows: [], note: '', view: 'month' } : { kind: 'none', value: null, head: 'No statement', line: `None came in ${q.label}`, rows: [], note: newest, view: 'month' });

    const noteOf = q => { const n = nStatements(C, q), b = []; if (n) { const ds = C.S.filter(x => inP(x.date, q)); b.push(`${count(n, 'statement')}, ${span(ds[0].date, ds[ds.length - 1].date)}.`); } if (q.from < C.first && q.from !== '0000-01-01') b.push(`Your statements start ${long(C.first)}.`); return b.join(' '); };

    if (several) {
      if (Q.P.length > 1) return null;
      return { kind: 'which', head: count(several.length, 'client'), line: several.length > 8 ? 'More than one client has that name. Add the other name.' : 'More than one client has that name. Which one?',
        rows: several.slice(0, 8).map(c => ({ l: nameOf(c.client), v: count(c.policies, 'policy', 'policies'), client: c.client })), note: '', view: 'clients', client: null };
    }
    if (who.length > 1) return { kind: 'which', head: count(who.length, 'client'), line: 'More than one client has that name. Which one?', rows: who.map(c => ({ l: nameOf(c.client), v: count(c.policies, 'policy', 'policies'), client: c.client })), note: '', view: 'clients', client: null };
    if (who.length) return aboutClient(Q, who[0], done, use);
    if (Q.place) {   // who lives there, by the addresses saved
      use('addr', 'who', 'client', 'many', 'which', 'active', 'have', 'list'); const all = ((D.touch && D.touch.clients) || []).filter(x => x.addr), l = all.filter(x => { const m = TOWN_RE.exec(x.addr); return m && ('*' + m[2] === Q.place || m[3] === Q.place || norm(m[1]).trim() === Q.place); }), m = TOWN_RE.exec(l[0].addr), zip = m[3] === Q.place;
      if (Q.P.length || filtered) return null; return done({ kind: 'town', value: l.length, head: count(l.length, 'client'), line: `${l.length === 1 ? 'Lives' : 'Live'} in ${Q.place[0] === '*' ? D.ready.states[m[2]] : zip ? `${m[1]}, ${m[2]} ${m[3]}` : `${m[1]}, ${m[2]}`}`, rows: l.slice(0, 8).map(x => ({ l: x.name, v: Q.place[0] === '*' ? TOWN_RE.exec(x.addr)[1] : x.addr.split(',')[0], client: x.client })), note: `Of ${count(all.length, 'client')} with a mailing address saved.`, view: 'touch' });
    }
    if (h('rival')) {   // those marked as gone to somebody else on a save call
      use('rival', 'who', 'client', 'many', 'which', 'lapse', 'policy'); if (!D.lapses || Q.P.length > 1) return null; const gone = x => (x.history || []).some(e => e.r === 'agent') && x.status === 'gone', l = D.lapses.lapses.filter(x => gone(x) && polMatch(x, f) && (!Q.P.length || inP(x.ended, Q.P[0]))), who2 = groupBy(l, x => x.client), on = k => l.find(x => x.client === k);
      return done({ kind: 'rival', value: who2.length, head: who2.length ? count(who2.length, 'client') : 'Nobody', line: `${who2.length ? 'Went' : 'Is marked as gone'} with another agent${Q.P.length ? `, ${Q.P[0].label}` : ''}`, rows: who2.slice(0, 8).map(x => ({ l: nameOf(x.k), v: `${on(x.k).carrier}, ${short(on(x.k).ended)}`, client: x.k })), note: `As you marked them on Retention. ${count(D.lapses.lapses.filter(x => x.status !== 'gone' && x.status !== 'saved').length, 'lost policy', 'lost policies')} there ${D.lapses.lapses.filter(x => x.status !== 'gone' && x.status !== 'saved').length === 1 ? 'has' : 'have'} no reason yet.`, view: 'retention' }, { period: true, carrier: true, family: true });
    }
    // ---- one page's own answer ----
    const newer = ownPage(Q, done, use, newest, of); if (newer !== undefined) return newer;
    if (h('avg') && h('policy') && (h('worth') || h('residual') || !h('pay')) && !h('adv') && !h('write') && !h('cb') && !h('best') && !h('worst') && !h('versus') && !h('month')) {
      use('avg', 'policy', 'worth', 'residual', 'much', 'year', 'have', 'by'); const v = D.value && D.value.avg_residual_per_policy; if (!(v > 0) || (Q.P.length && Q.P[0].unit !== 'last')) return null;
      return done({ kind: 'avgpolicy', value: v, head: money(v), line: 'Residuals a year from an average policy', rows: [{ l: 'Policies paying you', v: N0.format(D.value.inforce_policies) }, { l: 'Residuals a year', v: money(D.value.residual_annual) }], note: 'Going by what each policy paid over the last 3 months.', view: 'value' }, { period: true });
    }
    // what one policy pays: up front on the average, and a year in residuals
    if (h('by') && h('policy') && h('pay') && f.carriers.length === 1 && !f.families.length && !Q.P.length || h('avg') && (h('write') || h('policy') && h('pay') && !h('residual') && !h('worth') && !h('client')) && (h('pay') || h('adv') || / average (?:\w+ )?(?:sale|app|application) /.test(Q.text) && !h('many') && !h('policy')) && !h('month') && !h('year') && f.families.length < 2 && (!f.carriers.length || f.carriers.length === 1 && !f.families.length && !Q.P.length)) {
      if (f.carriers.length) {
        const c = ((D.scorecard && D.scorecard.carriers) || []).find(x => x.carrier === f.carriers[0]); if (!c || !(c.avg_advance > 0)) return null; use('by', 'policy', 'pay', 'much', 'avg', 'adv', 'residual', 'write');
        return done({ kind: 'perpolicy', value: c.avg_advance, head: money(c.avg_advance), line: `${c.carrier} pays up front on an average policy`, rows: c.active ? [{ l: 'Residuals a year, each', v: money(c.residual_year / c.active) }, { l: 'Policies paying you', v: N0.format(c.active) }] : [], view: 'scorecard' }, { carrier: true });
      }
      use('avg', 'write', 'pay', 'adv', 'much', 'by', 'policy'); const y1 = +C.last.slice(0, 4), q = Q.P[0] || { from: mk(y1, 1, 1), to: mk(y1, 12, 31), label: y1 === +today.slice(0, 4) ? 'this year so far' : `in ${y1}` }, n = f.families.length ? written(C, q, f).length : sum(C.S.filter(s => inP(s.date, q)), s => s.enrollments || 0), a = amount(C, 'adv', q, f); if (Q.P.length > 1 || !n) return null;
      return done({ kind: 'perapp', value: round2(a / n), head: money(a / n), line: `New business on an average ${f.families.length ? of + ' policy' : 'application'} ${q.label}`, rows: [{ l: f.families.length ? 'Policies written' : 'Applications', v: N0.format(n) }, { l: 'New business', v: money(a) }], note: noteOf(q), view: 'newbusiness' }, { period: true, family: true });
    }
    if ((h('part') || h('rate')) && h('residual') && h('pay') && !h('cb') && !h('versus')) {
      use('part', 'rate', 'much', 'residual', 'pay', 'have'); if (Q.P.length > 1 || filtered) return null; const y1 = +C.last.slice(0, 4), q = Q.P[0] || { from: mk(y1, 1, 1), to: mk(y1, 12, 31), label: y1 === +today.slice(0, 4) ? 'this year so far' : `in ${y1}` }; if (!nStatements(C, q)) return done(none(q), { period: true });
      const a = amount(C, 'adv', q, f), r = amount(C, 'residual', q, f); if (!(a + r > 0)) return null;
      return done({ kind: 'part', value: round0(100 * r / (a + r)), head: round0(100 * r / (a + r)) + '%', line: `Of what you earned ${q.label} was residuals`, rows: [{ l: 'Residuals', v: money(r) }, { l: 'New business', v: money(a) }], note: noteOf(q) + ' Before chargebacks.', view: 'residuals' }, { period: true });
    }
    if (h('part') && h('pay') && !h('residual') && !h('cb') && !h('versus') && (h('adv') ? !filtered : f.families.length + f.carriers.length === 1 || f.familyName === 'Medicare' && !f.carriers.length)) {   // how much of my income is from Aetna, is new business
      use('part', 'pay', 'much', 'adv', 'source', 'have', 'rate'); if (Q.P.length > 1) return null; const y1 = +C.last.slice(0, 4), q = Q.P[0] || { from: mk(y1, 1, 1), to: mk(y1, 12, 31), label: y1 === +today.slice(0, 4) ? 'this year so far' : `in ${y1}` }, no = { carriers: [], families: [] }; if (!nStatements(C, q)) return done(none(q), { period: true, carrier: true, family: true });
      const a = splitRows(C, q, filtered ? f : no), t = splitRows(C, q, no), gross = l => round2(sum(l, x => x.adv + x.residual)), mine = h('adv') ? round2(sum(a, x => x.adv)) : gross(a), every = gross(t); if (!(every > 0)) return null;
      return done({ kind: 'part', value: round0(100 * mine / every), head: round0(100 * mine / every) + '%', line: `Of what you earned ${q.label} was ${h('adv') ? 'new business' : (f.carriers.length ? 'from ' : '') + of}`, rows: [{ l: h('adv') ? 'New business' : of, v: money(mine) }, { l: 'All you earned', v: money(every) }], note: noteOf(q) + ' Before chargebacks.', view: h('adv') ? 'newbusiness' : f.carriers.length ? 'scorecard' : 'products' }, { period: true, carrier: true, family: true });
    }
    if (h('part') && !h('pay') && !h('residual') && f.families.length + f.carriers.length === 1 && !Q.P.length) {   // how much of my book is Medicare Advantage
      use('part', 'much', 'rate', 'policy', 'client', 'active'); const l = policiesOf(C).concat(soldBefore(C)).filter(x => x.status === 'Yes'), n = l.filter(x => polMatch(x, f)).length; if (!l.length || h('client')) return null;
      return done({ kind: 'share', value: round0(100 * n / l.length), head: round0(100 * n / l.length) + '%', line: `Of your active policies are ${of}`, rows: [{ l: of, v: N0.format(n) }, { l: 'All active policies', v: N0.format(l.length) }], note: 'Active means it still pays a residual.', view: 'policies' }, { carrier: true, family: true });
    }
    if (h('rate') && h('client') && filtered && f.families.length + f.carriers.length === 1 && !Q.P.length && !['cb', 'lapse', 'retain', 'pay', 'residual', 'without'].some(h)) {   // what percent of my clients have dental
      use('rate', 'client', 'have', 'policy', 'active', 'much'); const l = policiesOf(C).concat(soldBefore(C)).filter(x => x.status === 'Yes'), every = new Set(l.map(x => x.client)).size, mine = new Set(l.filter(x => polMatch(x, f)).map(x => x.client)).size; if (!every || !mine) return null;
      return done({ kind: 'share', value: round0(100 * mine / every), head: round0(100 * mine / every) + '%', line: `Of your clients have an active ${of} policy`, rows: [{ l: `With ${of}`, v: N0.format(mine) }, { l: 'Clients with an active policy', v: N0.format(every) }], note: 'Active means it still pays a residual.', view: 'clients' }, { carrier: true, family: true });
    }
    if (h('part')) return null;
    if (h('residual') && h('month') && !Q.P.length && !filtered && !h('many') && !['best', 'worst', 'versus', 'by', 'avg', 'who', 'which', 'project', 'when', 'cb', 'adv'].some(h) && D.value && D.value.monthly_residual > 0) {
      use('residual', 'month', 'much', 'pay', 'have'); const v = D.value.monthly_residual; return done({ kind: 'monthly', value: v, head: money(v), line: 'Residuals a month, going by the last 3 months', rows: [{ l: 'Residuals a year', v: money(D.value.residual_annual) }, { l: 'Policies paying you', v: D.value.inforce_policies ? N0.format(D.value.inforce_policies) : '' }].filter(x => x.v), note: newest, view: 'residuals' });
    }
    if ((h('avg') || h('by') || / (?:each|a|one|per) (?:client|customer) /.test(Q.text)) && h('client') && (h('residual') || h('worth') || h('pay') && / per (?:client|customer) /.test(Q.text)) && !Q.P.length && !filtered && !['best', 'worst', 'versus', 'many', 'who', 'which', 'cb', 'adv'].some(h)) {
      use('avg', 'by', 'client', 'residual', 'worth', 'much', 'pay', 'year'); const n = new Set(policiesOf(C).concat(soldBefore(C)).filter(x => x.status === 'Yes').map(x => x.client)).size, v = D.value && D.value.residual_annual; if (!n || !(v > 0)) return null;
      return done({ kind: 'avgclient', value: round2(v / n), head: money(v / n), line: 'Residuals a year from an average client', rows: [{ l: 'Clients with an active policy', v: N0.format(n) }, { l: 'Residuals a year', v: money(v) }], note: newest, view: 'value' });
    }
    if ([...has].some(k => PAGE.has(k)) && !(h('ready') && (h('spend') || h('deduct') || h('much')))) return onePage(Q, done, use, none, noteOf);
    if (h('ready')) use('ready');
    if ([...has].some(k => OWN.has(k) || k.startsWith('k:'))) return ownWork(Q, done, use);

    if (h('worth')) {
      use('worth', 'much'); if (h('residual') && !h('write')) use('residual'); if (/ sold (?:my |the )?book /.test(Q.text)) use('pay'); const b = D.value && D.value.book_value; if (!b || !b.mid) return null;
      return done({ kind: 'worth', value: b.mid, head: about(b.mid), line: 'What your book could sell for', rows: [{ l: 'Low', v: about(b.low).slice(6) }, { l: 'High', v: about(b.high).slice(6) }, { l: 'Residuals a year', v: money(D.value.residual_annual) }], note: 'From what each line pays you a year and what books like it sell for.', view: 'value' });
    }
    if (h('t65')) {
      use('t65', 'who', 'many', 'client', 'next', 'when'); const p = ahead(Q.P[0], today), all = ((D.t65 && D.t65.people) || []).filter(x => x.turns65 && !x.enrolled);
      const from = p ? p.from.slice(0, 7) : today.slice(0, 7), to = p ? p.to.slice(0, 7) : addMonths(today, 6).slice(0, 7);
      const hit = all.filter(x => x.turns65 >= from && x.turns65 <= to).sort((a, b) => (a.turns65 < b.turns65 ? -1 : 1));
      return done({ kind: 't65', value: hit.length, head: count(hit.length, 'person', 'people'), line: 'Turning 65 ' + (p ? p.label.replace(' so far', '') : 'in the next 6 months'), rows: hit.slice(0, 8).map(x => ({ l: x.name, v: `${MON[+x.turns65.slice(5) - 1]} ${x.turns65.slice(0, 4)}`, client: x.client || null })), note: 'From the people on your Turning 65 list.', view: 't65' }, { period: true });
    }
    if (h('window')) {
      use('window', 'who', 'client', 'next', 'many', 'when'); if (/ (?:can|could|may) (?:i|we) still /.test(Q.text) && !f.carriers.length && (!f.families.length || f.familyName === 'Medicare Advantage')) { use('write'); if (Q.P.length === 1 && / (?:before|by|until|till) /.test(Q.text)) Q.P = []; return planChange(Q, done, use); } if (/ (?:can|could|may|able to|allowed to) (?:switch|change) /.test(Q.text) && (h('policy') && !f.families.length && !f.carriers.length || f.familyName === 'Medicare Advantage' && !f.carriers.length)) return planChange(Q, done, use);
      if (f.families.some(x => x !== 'Med Supp')) return null; const all = (D.touch && D.touch.windows) || [], open = all.filter(w => w.open).length;
      return done({ kind: 'window', value: all.length, head: count(all.length, 'client'), line: all.length ? (open && open < all.length ? `${open} can change their Med Supp now, ${all.length - open} within 60 days` : `Can change their Med Supp ${open ? 'now' : 'within 60 days'}`) : 'Nobody can change their Med Supp now or in the next 60 days', rows: all.slice(0, 8).map(w => ({ l: w.name, v: w.open ? 'until ' + short(w.closes) : 'from ' + short(w.opens), client: w.client })), note: 'With no health questions, around their birthday, where the state has such a rule. From birthdays and area codes you have saved.', view: 'touch' }, { family: true });
    }
    if (h('bday')) {
      use('bday', 'who', 'client', 'next', 'many', 'when'); const p = ahead(Q.P[0], today), from = p ? p.from : today, to = p ? p.to : addDays(today, 30);
      if (ms(to) - ms(from) > 366 * DAY) return null;
      const hit = [];
      for (const t of (D.touch && D.touch.clients) || []) { if (!t.b) continue; for (const y of new Set([+from.slice(0, 4), +to.slice(0, 4)])) { const b = t.b === '02-29' && daysIn(y, 2) === 28 ? '02-28' : t.b, d = `${y}-${b}`; if (d >= from && d <= to) hit.push({ d, t }); } }
      hit.sort((a, b) => (a.d < b.d ? -1 : 1));
      return done({ kind: 'birthday', value: hit.length, head: count(hit.length, 'birthday'), line: p ? p.label[0].toUpperCase() + p.label.slice(1) : 'In the next 30 days', rows: hit.slice(0, 8).map(x => ({ l: x.t.name, v: short(x.d), client: x.t.client })), note: 'From the birthdays you have saved.', view: 'touch' }, { period: true });
    }
    if (h('call')) {
      if (/ (?:did|have) i (?:just )?(?:call|talk|contact|reach)/.test(Q.text)) return null;   // calls made, not the ones to make
      if (h('late')) { use('late', 'call', 'who', 'many', 'client'); const l = ((D.followups && D.followups.items) || []).filter(x => x.status === 'open' && x.client && x.due && x.due < today).sort((a, b) => (a.due < b.due ? -1 : 1)); return done({ kind: 'call', value: l.length, head: count(l.length, 'follow-up'), line: 'Past the day they were due', rows: l.slice(0, 6).map(x => ({ l: nameOf(x.client), v: 'by ' + short(x.due), client: x.client })), view: 'followups' }); }
      use('call', 'who', 'many', 'client', 'much'); const items = ((D.followups && D.followups.items) || []).filter(x => x.status === 'open' && x.client);
      items.sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : 0));
      if (Q.P.length === 1 && Q.P[0].unit !== 'day' && ahead(Q.P[0], today).to >= today) { const q = ahead(Q.P[0], today), l = items.filter(x => x.due && x.due <= q.to); return done({ kind: 'call', value: l.length, head: count(l.length, 'follow-up'), line: `Due by ${dayOf(q.to, today)}, the soonest first`, rows: l.slice(0, 6).map(x => ({ l: nameOf(x.client), v: 'by ' + short(x.due), client: x.client })), view: 'followups' }, { period: true }); }
      const n = (D.followups && D.followups.counts && D.followups.counts.open) || items.length;
      return done({ kind: 'call', value: n, head: count(n, 'follow-up'), line: 'Open, the soonest first', rows: items.slice(0, 6).map(x => ({ l: nameOf(x.client), v: x.due ? 'by ' + short(x.due) : 'any time', client: x.client })), note: '', view: 'followups' });
    }
    if (h('late')) {
      if (Q.P[0] && Q.P[0].from > C.last && Q.P[0].from !== today) { use('late', 'who', 'carrier', 'pay'); return done(none(Q.P[0]), { period: true, carrier: true }); }
      use('late', 'who', 'carrier', 'much', 'pay', 'many'); const cs = ((D.paycal && D.paycal.carriers) || []).filter(c => (!f.carriers.length || f.carriers.includes(c.carrier)) && (c.status === 'late' || (Q.P.length && c.status === 'due')));
      const cur = D.paycal && D.paycal.current; if (Q.P[0] && !(Q.P[0].unit === 'month' && Q.P[0].from.slice(0, 7) === cur) && !(Q.P[0].from === today)) return null;
      return done({ kind: 'late', value: cs.length, head: cs.length ? count(cs.length, 'carrier') : 'No one', line: f.carriers.length ? `${f.carrierName} ${cs.length ? 'is late' : 'is not late'}` : cs.length ? 'Late with your residuals' : 'Every carrier has paid when it usually does', rows: cs.map(c => ({ l: c.carrier, v: `usually ${money(c.usual)}` })), note: newest, view: 'paycal' }, { period: true, carrier: true });
    }
    if (h('risk') && (h('who') || h('client')) && !filtered && !/ safe /.test(Q.text) && !h('much')) {   // whose early leaving would cost the most
      use('risk', 'who', 'client', 'many', 'cb', 'which'); const t = D.cbwatch && D.cbwatch.totals, m = new Map(); if (!t) return null; for (const x of D.cbwatch.items || []) if (x.at_risk > 0) m.set(x.client, (m.get(x.client) || 0) + x.at_risk); const l = [...m].sort((a, b) => b[1] - a[1]);
      return done({ kind: 'riskwho', value: l.length, head: count(l.length, 'client'), line: `Could still cost you a chargeback if they left: ${money(t.at_risk)} in all`, rows: l.slice(0, 8).map(([c, v]) => ({ l: nameOf(c), v: money(v), client: c })), note: 'The most money first.', view: 'watch' });
    }
    if (h('risk')) {
      use('risk', 'much', 'many', 'cb', 'policy', 'who', 'client'); if (/ un ?earned | not (?:yet )?earned /.test(Q.text)) use('adv', 'pay'); const t = D.cbwatch && D.cbwatch.totals; if (!t) return null;
      if (f.families.length || f.carriers.length) return null;
      if (/ safe /.test(Q.text)) { if (h('many') || h('who')) return null; return done({ kind: 'safe', value: t.safe_30, head: money(t.safe_30), line: 'More is safe from chargebacks within 30 days', rows: [{ l: 'Within 90 days', v: money(t.safe_90) }, { l: 'Could still be charged back today', v: money(t.at_risk) }], note: '', view: 'watch' }); }
      return done({ kind: 'risk', value: t.at_risk, head: money(t.at_risk), line: 'Could still be charged back if every one of those clients left today', rows: [{ l: 'Expected, going by your book', v: money(t.expected) }, { l: 'Policies still in the window', v: N0.format(t.policies) }, { l: 'Safe within 30 days', v: money(t.safe_30) }], note: '', view: 'watch' });
    }
    // "in January", said in December about what will come, is the next one
    if (!h('project') && f.carriers.length && h('pay') && !h('when') && !h('who') && / will /.test(Q.text)) has.add('project');   // "what will Humana pay me in January"
    if (h('project')) Q.P = Q.P.map(x => (x.unit === 'month' && x.to < C.last ? ahead(x, today) : x));
    const future = Q.P.find(p => p.from > today || (h('project') && p.unit === 'month' && p.from > C.last)), pc = D.paycal || {};
    // the month under way, with statements in: what came and what is still to come (Pay Calendar's own figures)
    if (h('project') && !h('adv') && !filtered && Q.P.length === 1 && Q.P[0].unit === 'month' && Q.P[0].from.slice(0, 7) === pc.current && pc.current === today.slice(0, 7) && pc.totals && pc.totals.expected > 0) {
      use('project', 'much', 'pay', 'residual', 'month'); return done({ kind: 'expect', value: pc.totals.expected, head: about(pc.totals.expected), line: `Residuals expected ${Q.P[0].label}, before anything new you write`, rows: [{ l: 'Paid so far', v: money(pc.totals.paid) }, { l: 'Still to come', v: money(pc.totals.to_come) }], note: newest, view: 'paycal' }, { period: true });
    }
    // the same for one carrier
    if (h('project') && !h('adv') && f.carriers.length && !f.families.length && Q.P.length === 1 && Q.P[0].unit === 'month' && Q.P[0].from.slice(0, 7) === pc.current && pc.current === today.slice(0, 7)) {
      const c = (pc.carriers || []).filter(x => f.carriers.includes(x.carrier)), got = sum(c, x => x.this_month.amount), rest = sum(c, x => x.to_come), v = got + rest; if (!c.length || !(v > 0)) return null;
      use('project', 'much', 'pay', 'residual', 'month'); return done({ kind: 'expect', value: v, head: about(v), line: `Residuals expected from ${f.carrierName} ${Q.P[0].label}`, rows: [{ l: 'Paid so far', v: money(got) }, { l: 'Still to come', v: money(rest) }], note: newest, view: 'paycal' }, { period: true, carrier: true });
    }
    if (h('project') || future) {
      use('project', 'much', 'pay', 'residual', 'next', 'month', 'year', 'adv'); if (h('project')) use('starts'); if (h('adv') || f.families.length) return null;
      if (future && future.unit === 'month') {
        if (f.carriers.length) { const c = ((D.paycal && D.paycal.carriers) || []).filter(x => f.carriers.includes(x.carrier)), v = sum(c, x => x.next_month), up = sum(c, x => (x.starting && x.next_month > 0 && x.starting.key > pc.current ? x.starting.amount : 0)); if (!c.length) return null; return done({ kind: 'expect', value: v, head: about(v), line: up >= 1 ? `Residuals expected from ${f.carrierName} ${future.label}` : `Residuals ${f.carrierName} usually pays in a month`, rows: up >= 1 ? [{ l: 'Its usual month', v: money(v - up) }, { l: 'Plans that start to renew', v: money(up) }] : [], note: newest, view: 'paycal' }, { period: true, carrier: true }); }
        // plans whose first year is over start to renew in January: what the book pays now says nothing of them yet
        const v0 = D.value && D.value.monthly_residual, m = ((D.value || {}).cashflow || []).find(x => `${x.year}-${String(x.month).padStart(2, '0')}` === String(future.from).slice(0, 7)), up = (m && m.stepup) || 0, v = (v0 || 0) + up; if (!v) return null;
        return done({ kind: 'expect', value: v, head: about(v), line: `Residuals expected ${future.label}, before anything new you write`, rows: up >= 1 ? [{ l: 'Paying now', v: money(v0) }, { l: 'Plans that start to renew', v: money(up) }] : [], note: 'From what your book paid over the last 3 months.', view: 'paycal' }, { period: true });
      }
      const pr = D.projections || {}, band = D.forecast && D.forecast.projection_band;
      if (f.carriers.length) return null;
      const thisYear = Q.P.length === 1 && Q.P[0].unit === 'year' && Q.P[0].year === +today.slice(0, 4) && Q.P[0].from > C.last;   // early January, before the year's first statement
      const Y = thisYear ? Q.P[0].year : future && future.unit === 'year' ? future.year : 0, A = Y && !h('residual') && !h('adv') && aheadOf({ ahead: Q.ahead }, Y);
      if (A) return done({ kind: 'yearahead', value: round2(A.net), head: about(A.net), line: A.grown ? `Take-home pay for ${Y}, at the pace you write now` : `Take-home pay for ${Y}, as Projections sees it`, rows: [{ l: A.grown ? 'From the policies you have' : 'Residuals', v: about(A.residual) }, { l: A.grown ? 'From new ones' : 'New business, after chargebacks', v: about(A.net - A.residual) }, { l: `If you wrote nothing in ${Y}`, v: about(pr.residual_annual) }], note: A.grown ? `As on Forecast. If your growth of the last year goes on too, Projections has ${about(A.grown).replace('About', 'about')}.` : 'From your pace and how your book has held. Projections lets you change either.', view: A.grown ? 'forecast' : 'projections' }, { period: true });
      if (future && future.unit === 'year' && future.year === +today.slice(0, 4) + 1 || thisYear) return done({ kind: 'expect', value: pr.residual_annual, head: about(pr.residual_annual), line: `Residuals ${thisYear ? 'in ' + Q.P[0].year : future.label} at today's pace, before anything new you write`, note: 'Business Plan adds the sales you plan.', view: 'plan' }, { period: true });
      if (Q.P.some(p => p.unit !== 'year' || p.year !== pr.current_year)) return null;
      const res = h('residual'), v = res ? pr.residual_annual : pr.net_annual; if (!v) return null;
      return done({ kind: 'project', value: v, head: about(v), line: `${res ? 'Residuals a year at today’s pace' : 'Take-home pay for ' + pr.current_year + ' at this pace'}`, rows: res ? [] : [{ l: 'So far', v: money(pr.net_ytd) }].concat(band && band.year === pr.current_year ? [{ l: 'Likely range', v: `${about(band.low).slice(6)} to ${about(band.high).slice(6)}` }] : []), note: newest, view: 'projections' }, { period: true });
    }
    if (h('retain')) {
      const gone = / lapse rate /.test(Q.text);   // the same figure the other way round
      use('retain', 'rate', 'many', 'client', 'policy', 'much', 'tenure');
      if (h('tenure')) { const L = D.lapses && D.lapses.totals; if (!L) return null; if (L.persist_12 == null) return done({ kind: 'retain', value: null, head: 'Not known yet', line: 'It takes policies more than a year old to say', view: 'retention' }); return done({ kind: 'retain', value: L.persist_12, head: L.persist_12 + '%', line: 'Of your policies were still paying after a year', rows: L.persist_3 == null ? [] : [{ l: 'After 3 months', v: L.persist_3 + '%' }], note: `Of ${count(L.persist_12_n, 'policy', 'policies')} old enough to tell.`, view: 'retention' }); }
      if (f.carriers.length === 1 && !f.families.length) { const c = ((D.scorecard && D.scorecard.carriers) || []).find(x => x.carrier === f.carriers[0]), s = c && c.marks && c.marks.stay; if (!s) return null; if (!/\d/.test(s.value || '')) return done({ kind: 'retain', value: null, head: 'Not known yet', line: `Too few ${c.carrier} policies are old enough to tell`, view: 'scorecard' }, { carrier: true }); const sv = gone ? 100 - parseFloat(s.value) + '%' : s.value; return done({ kind: 'retain', value: sv, head: sv, line: `Of your ${c.carrier} policies ${gone ? 'ended' : 'stayed'}`, rows: [{ l: 'Active', v: N0.format(c.active) }, { l: 'Lost', v: N0.format(c.lost) }], note: gone ? '' : s.text || '', view: 'scorecard' }, { carrier: true }); }
      const t = D.retention && D.retention.totals; if (!t || t.persistency == null) return null;
      return done({ kind: 'retain', value: gone ? round2(1 - t.persistency) : t.persistency, head: (gone ? 100 - round0(t.persistency * 100) : round0(t.persistency * 100)) + '%', line: gone ? 'Of the policies that paid residuals have lapsed' : 'Of the policies that pay residuals are still paying', rows: [{ l: 'Active', v: N0.format(t.active) }, { l: 'Lapsed', v: N0.format(t.lapsed) }], note: '', view: 'retention' });
    }

    // ---- when ----
    if (h('when') && !h('best') && !h('worst') && !(h('last') && (h('write') || h('newcli') || h('cb')))) {
      const cs = ((D.paycal && D.paycal.carriers) || []).filter(c => f.carriers.includes(c.carrier));
      if (f.carriers.length) {
        if (cs.length !== 1) return null; const c = cs[0]; use('when', 'pay', 'next', 'last', 'residual', 'avg');
        const past = h('last') || / did /.test(Q.text);
        if (past) return done({ kind: 'when', value: c.last_paid.date, head: long(c.last_paid.date), line: `${c.carrier} last paid you residuals`, rows: [{ l: 'Amount', v: money(c.last_paid.amount) }], note: newest, view: 'paycal' }, { carrier: true });
        const nx = c.next; return done({ kind: 'when', value: nx ? nx.from : null, head: c.status === 'late' ? 'Late' : nx ? (nx.from === nx.to ? short(nx.from) : `${short(nx.from)} to ${short(nx.to)}`) : c.when, line: `${c.carrier} pays ${c.when.charAt(0).toLowerCase() + c.when.slice(1)}`, rows: [{ l: 'Usually', v: money(c.usual) }, { l: 'Last paid', v: `${money(c.last_paid.amount)} on ${short(c.last_paid.date)}` }], note: (nx && nx.to < today ? 'Those days have passed, and no newer statement is in yet. ' : '') + newest, view: 'paycal' }, { carrier: true });
      }
      const lastP = Q.P[0] && Q.P[0].unit === 'statement';
      if (!h('statement') && !h('pay') && !lastP) return null;
      use('when', 'statement', 'pay', 'next', 'last'); if (h('residual')) return null;
      if (lastP || h('last')) return done({ kind: 'when', value: C.last, head: long(C.last), line: 'Your newest statement', rows: [{ l: 'Take-home pay', v: money(amount(C, 'net', { from: C.last, to: C.last }, { carriers: [], families: [] })) }], note: '', view: 'month' }, { period: true });
      const nx = ((D.paycal && D.paycal.next_statements) || []).find(d => d >= today); if (!nx) return null;
      return done({ kind: 'when', value: nx, head: short(nx), line: 'Your next statement, going by the days they usually come', rows: [], note: newest, view: 'paycal' });
    }
    if (h('last') && h('pay') && f.carriers.length === 1 && !h('best') && !h('worst')) {
      const c = ((D.paycal && D.paycal.carriers) || []).find(x => x.carrier === f.carriers[0]); if (!c) return null; use('last', 'pay', 'much', 'residual');
      return done({ kind: 'when', value: c.last_paid.amount, head: money(c.last_paid.amount), line: `${c.carrier} last paid you residuals, ${long(c.last_paid.date)}`, rows: [{ l: 'Usually', v: money(c.usual) }], note: newest, view: 'paycal' }, { carrier: true });
    }
    // "did Aetna pay this month?"
    if (/^ (?:did|has|have|is) /.test(Q.text) && f.carriers.length === 1 && h('pay') && !h('versus')) {
      const c = ((D.paycal && D.paycal.carriers) || []).find(x => x.carrier === f.carriers[0]); if (!c) return null;
      use('pay', 'residual', 'last'); const p = Q.P[0] || { from: c.last_paid.date.slice(0, 7) + '-01', to: today, label: 'yet' }, v = amount(C, 'net', p, f);
      if (Q.P[0] && p.from > C.last) return done({ kind: 'paid', value: null, head: 'Not known yet', line: `No statement yet ${p.label}`, rows: [{ l: `${c.carrier} last paid`, v: `${money(c.last_paid.amount)} on ${short(c.last_paid.date)}` }], note: newest, view: 'paycal' }, { period: true, carrier: true });
      if (Q.P[0]) return done({ kind: 'paid', value: v, head: v > 0 ? 'Yes' : 'No', line: v > 0 ? `${c.carrier} paid ${money(v)} ${p.label}` : `Nothing from ${c.carrier} ${p.label}`, rows: [], note: newest, view: 'paycal' }, { period: true, carrier: true });
      return done({ kind: 'paid', value: c.last_paid.date, head: long(c.last_paid.date), line: `${c.carrier} last paid you residuals`, rows: [{ l: 'Amount', v: money(c.last_paid.amount) }, { l: 'Pays', v: c.when }], note: newest, view: 'paycal' }, { carrier: true });
    }

    // ---- the money question's metric and dates ----
    const metric = h('cb') ? 'cb' : h('residual') ? 'residual' : h('adv') ? 'adv' : h('bonus') ? 'bonus' : h('write') ? (h('policy') || h('many') ? 'count' : 'adv') : 'net', show = metric === 'count' ? v => N0.format(v) : money;
    if ([h('cb'), h('residual'), h('adv'), h('bonus')].filter(Boolean).length > 1) return null;
    if (metric === 'bonus' && filtered) return null;
    const ly = +C.last.slice(0, 4), curYear = { from: mk(ly, 1, 1), to: mk(ly, 12, 31), label: ly === +today.slice(0, 4) ? 'this year so far' : `in ${ly}`, unit: 'year', year: ly };
    const p = Q.P[0] || curYear, M = METRIC[metric];
    const tag = `${M.name}${of ? ', ' + of : ''}`;

    // ---- the newest one: a sale, a client, a chargeback ----
    if (h('last') && !Q.P.length && !h('many') && !h('much') && !h('statement') && !h('pay') && (h('write') || h('newcli') || h('cb') && (h('who') || h('when')) || h('client') && h('who') && !h('lapse'))) {
      use('last', 'write', 'newcli', 'cb', 'who', 'when', 'client', 'policy'); const own = policiesOf(C).filter(x => polMatch(x, f) && x.first_written);
      const l = h('cb') ? ((D.chargebacks && D.chargebacks.items) || []).filter(x => polMatch(x, f)).map(x => ({ c: x.client, d: x.date, v: money(x.amount), t: x.carrier })) : h('write') ? own.map(x => ({ c: x.client, d: x.first_written, v: short(x.first_written), t: `${x.carrier}, ${SHORT[x.family] || x.family}` }))
        : C.list.map(c => ({ c, d: (c.detail || []).some(x => x.before) ? null : own.filter(x => x.client === c.client).map(x => x.first_written).sort()[0] })).filter(x => x.d).map(x => ({ c: x.c.client, d: x.d, v: short(x.d), t: 'new client' }));
      l.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)); if (!l.length) return null; const n = l.filter(x => x.d === l[0].d).length;
      return done({ kind: 'newest', value: l[0].d, head: h('when') ? long(l[0].d) : n > 1 && !h('cb') ? `${n} on ${short(l[0].d)}` : nameOf(l[0].c), line: h('cb') ? `Your newest chargeback: ${l[0].v}, ${l[0].t}, ${long(l[0].d)}` : h('write') ? `Your newest ${of ? of + ' ' : ''}${n > 1 ? 'policies' : 'policy'}, first paid ${long(l[0].d)}` : `Your newest ${n > 1 ? 'clients' : 'client'}, first paid ${long(l[0].d)}`, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.c), v: h('write') ? `${x.t}, ${x.v}` : x.v, client: x.c })), note: newest, view: h('cb') ? 'chargebacks' : h('write') ? 'newbusiness' : 'clients' }, { carrier: true, family: true });
    }

    // ---- counts and lists of policies and clients ----
    const perMonth = (h('month') || h('week')) && !Q.P.length && (h('much') || metric === 'count');
    const paysMe = h('many') && (h('client') || h('policy')) && (h('pay') || h('residual')) && !h('write') && !h('adv') && !Q.P.length;   // "how many people pay me residual"
    const wantsList = h('who') || h('client') || h('policy') || (h('which') && h('client'));
    if (h('without') && filtered && !h('client') && !h('who') && !h('policy') && (h('pay') || h('residual') || h('adv') || h('cb')) && Q.P.length < 2 && !['best', 'worst', 'versus', 'avg', 'by', 'many'].some(h)) {   // my pay without the annuities
      use('without', 'pay', 'residual', 'adv', 'cb', 'much'); if (!nStatements(C, p)) return done(none(p), { period: true, carrier: true, family: true }); const none1 = { carriers: [], families: [] }, t = amount(C, metric, p, none1), x = amount(C, metric, p, f);
      return done({ kind: 'money', value: round2(t - x), head: money(t - x), line: `${M.name} ${p.label}, without ${of}`, rows: [{ l: 'All of it', v: money(t) }, { l: of, v: money(x) }], note: noteOf(p), view: M.view }, { period: true, carrier: true, family: true });
    }
    if (h('without')) {
      use('without', 'who', 'many', 'client', 'policy', 'have'); if (!filtered || h('pay') || h('residual')) return null;
      // "med supp but no part d": the lines before the words are what they have, the ones after are what is missing
      const cutAt = Q.text.search(/ (?:but|and) (?:no|not) | without | with no | (?:do|does) not have | have no | has no /), before = cutAt > 0 ? Q.text.slice(0, cutAt) + ' ' : '', owned = FAMILIES.filter(x => f.families.includes(x[0]) && x[2].test(before)).map(x => x[0]), said = k => new RegExp('\\b' + words(k)[0] + '\\b').test(before) || ALSO.some(([re, start]) => re.test(before) && start.test(k.toLowerCase())), from = f.carriers.filter(said), off = { carriers: f.carriers, families: f.families.filter(x => !owned.includes(x)) };
      // "with Humana and no Part D": the carrier is what they have, the line is what they don't have from anybody
      if (from.length) { if (from.length > 1 || f.carriers.length > 1 || !off.families.length) return null; const has1 = d => live(d) && d.carrier === from[0] && (!owned.length || owned.includes(d.family)), nm = l => l.map(k => FAMILIES.find(x => x[0] === k)[1]).join(' or '), l = C.list.filter(c => (c.detail || []).some(has1) && !(c.detail || []).some(d => d.status !== 'No' && off.families.includes(d.family))).sort((a, b) => b.residual - a.residual);
        return done({ kind: 'without', value: l.length, head: count(l.length, 'client'), line: `With an active ${from[0]} ${owned.length ? nm(owned) + ' ' : ''}policy, and no ${nm(off.families)} policy from you`, rows: l.slice(0, 8).map(c => ({ l: nameOf(c.client), v: count((c.detail || []).filter(d => live(d)).length, 'policy', 'policies'), client: c.client })), view: 'clients' }, { carrier: true, family: true }); }
      if (owned.length && f.familyName !== 'Medicare') { if (!off.families.length || f.carriers.length) return null;
        const nm = l => l.map(k => FAMILIES.find(x => x[0] === k)[1]).join(' or '), l = C.list.filter(c => { const a = (c.detail || []).filter(d => live(d)); return a.some(d => owned.includes(d.family)) && !(c.detail || []).some(d => d.status !== 'No' && off.families.includes(d.family)); }).sort((a, b) => b.residual - a.residual);
        return done({ kind: 'without', value: l.length, head: count(l.length, 'client'), line: `Active ${nm(owned)}, with no ${nm(off.families)} policy from you`, rows: l.slice(0, 8).map(c => ({ l: nameOf(c.client), v: count((c.detail || []).filter(d => live(d)).length, 'policy', 'policies'), client: c.client })), view: 'clients' }, { family: true }); }
      const on = x => x.status !== 'No', open = C.list.filter(c => (c.detail || []).some(d => live(d))), hit = open.filter(c => !(c.detail || []).some(d => on(d) && polMatch(d, f))).sort((a, b) => b.residual - a.residual);
      return done({ kind: 'without', value: hit.length, head: count(hit.length, 'client'), line: `Active, with no ${of} policy from you`, rows: hit.slice(0, 8).map(c => ({ l: nameOf(c.client), v: [...new Set((c.detail || []).filter(on).map(d => SHORT[d.family] || d.family))].join(', '), client: c.client })), note: `Of ${count(open.length, 'client')} with an active policy.`, view: 'clients' }, { carrier: true, family: true });
    }
    if (h('newcli')) {
      use('newcli', 'many', 'who', 'write', 'have'); if (filtered || h('pay')) return null; if (!nStatements(C, p)) return done(none(p), { period: true });
      const hit = C.list.filter(c => !(c.detail || []).some(x => x.before)).map(c => ({ c, d: (c.detail || []).map(d => d.first_written).filter(Boolean).sort()[0] })).filter(x => inP(x.d, p)).sort((a, b) => (a.d < b.d ? 1 : -1));
      return done({ kind: 'newclients', value: hit.length, head: count(hit.length, 'new client'), line: `First policy with you ${p.label}`, rows: hit.slice(0, 8).map(x => ({ l: nameOf(x.c.client), v: short(x.d), client: x.c.client })), note: noteOf(p), view: 'clients' }, { period: true });
    }
    if (h('lapse') && !h('cb')) {
      use('lapse', 'who', 'many', 'client', 'policy', 'much', 'last'); if (h('pay') || h('best') || h('worst') || h('versus')) return null;
      if (p.from > C.last) return done(none(p), { period: true, carrier: true, family: true });
      // the page lists the policies lost within a year of the newest statement; before that it has a count a year
      if (p.from < addDays(C.last, -365)) {
        const y = !filtered && p.unit === 'year' && !h('client') && !h('who') && ((D.lapses && D.lapses.by_year) || []).find(x => x.year === p.year); if (!y) return null;
        return done({ kind: 'lapsed', value: y.policies, head: count(y.policies, 'policy', 'policies'), line: `Ended ${p.label}`, rows: [{ l: 'Residuals they paid a year', v: money(y.residual_year) }, { l: 'Charged back', v: money(-y.clawed) }], note: noteOf(p), view: 'retention' }, { period: true });
      }
      const hit = ((D.lapses && D.lapses.lapses) || []).filter(x => x.status !== 'saved' && polMatch(x, f) && inP(x.ended, p)).sort((a, b) => (a.ended < b.ended ? 1 : -1));
      const nc = new Set(hit.map(x => x.client)).size, ppl = (h('client') || h('who')) && !h('policy');
      return done({ kind: 'lapsed', value: ppl ? nc : hit.length, head: ppl ? count(nc, 'client') : count(hit.length, 'policy', 'policies'), line: `${ppl ? 'Had a' + (of ? /^[aeiou]/i.test(of) ? 'n ' : ' ' : ' ') + (of ? of + ' ' : '') + 'policy end' : of ? of + ' policies that ended' : 'Ended'} ${p.label}`, rows: hit.slice(0, 8).map(x => ({ l: nameOf(x.client), v: `${x.carrier}, ${short(x.ended)}`, client: x.client })), note: noteOf(p), view: 'retention' }, { period: true, carrier: true, family: true });
    }
    if (h('cb') && (h('many') || (h('who') && !h('best') && !h('pay')))) {
      use('cb', 'many', 'who', 'client', 'policy', 'last'); if (h('best') || h('worst') || h('versus') || h('avg')) return null;
      const hit = ((D.chargebacks && D.chargebacks.items) || []).filter(x => polMatch(x, f) && inP(x.date, p)); if (!hit.length && !nStatements(C, p)) return done(none(p), { period: true, carrier: true, family: true });
      return done({ kind: 'cbcount', value: hit.length, head: count(hit.length, 'chargeback'), line: `${of ? of + ', ' : ''}${money(sum(hit, x => x.amount))} ${p.label}`, rows: hit.slice().sort((a, b) => a.amount - b.amount).slice(0, 8).map(x => ({ l: nameOf(x.client), v: money(x.amount), client: x.client })), note: noteOf(p), view: 'chargebacks' }, { period: true, carrier: true, family: true });
    }
    if (h('write') && !h('much') && !h('best') && !h('worst') && !h('versus') && !h('by') && !h('avg') && !perMonth) {
      use('write', 'many', 'who', 'client', 'policy', 'statement', 'last'); if (h('pay') || h('cb') || h('residual')) return null;
      const hit = policiesOf(C).filter(x => polMatch(x, f) && inP(x.first_written, p)).sort((a, b) => (a.first_written < b.first_written ? 1 : -1));
      if (!nStatements(C, p)) return done(none(p), { period: true, carrier: true, family: true });
      const byC = h('client') && h('many') && !h('policy'), nC = new Set(hit.map(x => x.client)).size;
      const g = groupBy(hit, x => x.family);
      return done({ kind: 'written', value: byC ? nC : hit.length, head: byC ? count(nC, 'client') : count(hit.length, 'policy', 'policies'), line: `${byC ? 'You wrote' : 'Written'}${of ? (byC ? ' ' : ', ') + of : ''} ${p.label}`,
        rows: h('who') || f.families.length ? hit.slice(0, 8).map(x => ({ l: nameOf(x.client), v: `${x.carrier}, ${short(x.first_written)}`, client: x.client })) : g.slice(0, 7).map(x => ({ l: x.k, v: N0.format(x.n) })).concat(Q.P.length ? [] : [{ l: 'All time', v: N0.format(policiesOf(C).filter(x => polMatch(x, f) && x.first_written).length) }]), note: 'Counted on the first statement that paid on each. ' + noteOf(p), view: 'newbusiness' }, { period: true, carrier: true, family: true });
    }
    if ((h('many') || h('active') || (h('who') && (h('have') || h('policy')) && filtered) || (h('client') && filtered && !h('pay') && !h('residual') && !h('adv'))) && wantsList | h('active') && !h('best') && !h('worst') && !h('by') && !h('avg') && !h('versus') && !h('statement') && !h('write')) {
      use('many', 'active', 'who', 'client', 'policy', 'have', 'last'); if (paysMe) use('pay', 'residual'); if (h('last') || (!paysMe && (h('pay') || h('residual'))) || h('cb')) return null;
      // a line that pays once (an annuity) has no residual to show it is active: count what wasn't lost
      const mine = policiesOf(C).concat(soldBefore(C)).filter(x => polMatch(x, f)), once = filtered && !mine.some(x => live(x)) && mine.some(x => x.status === 'No Residual');
      const act = mine.filter(x => (once ? x.status === 'No Residual' && !(x.chargebacks < 0) : live(x))), why = once ? 'These pay once, so there is no residual to show they are still active. Charged-back ones are left out.' : 'Active means it still pays a residual' + (act.some(x => x.unpaid) ? `, or its carrier ended commissions (${N0.format(act.filter(x => x.unpaid).length)} of these pay you nothing).` : '.'); const cl = groupBy(act, x => x.client);
      // Call lists and Keep in touch count everyone with a policy in force, the ones that pay once too: say that number here
      const all = ((D.touch && D.touch.clients) || []).length, inForceRows = k => (all && all !== k ? [{ l: 'In force on your call lists, with the ones that pay once', v: N0.format(all) }] : []);
      const people = h('client') || h('who'); const r = { period: false, carrier: true, family: true };
      if (h('only')) { use('only'); if (!filtered || once) return null; const all1 = groupBy(policiesOf(C).concat(soldBefore(C)).filter(x => live(x)), x => x.client), own = new Map(cl.map(x => [x.k, x.n])), l = all1.filter(x => own.get(x.k) === x.n).sort((a, b) => (a.k < b.k ? -1 : 1));
        return done({ kind: 'onlythis', value: l.length, head: count(l.length, 'client'), line: `Whose active policies are all ${of}`, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.k), v: count(x.n, 'policy', 'policies'), client: x.k })), note: `Of ${count(cl.length, 'client')} with an active ${of} policy.`, view: 'clients' }, r); }
      // "with Med Supp and dental": the ones who have both, each of them active; "or" is either
      const each = f.carriers.length > 1 && f.groups.length < 2 ? f.carriers.map(k => ({ name: k, carriers: [k], families: f.families })) : f.groups.length > 1 && f.carriers.length < 2 ? f.groups.map(g => ({ ...g, carriers: f.carriers })) : [];
      if (people && f.carriers.length > 1 && f.groups.length > 1) return null;
      if (people && each.length && !/ or /.test(Q.text)) {
        const all1 = policiesOf(C).concat(soldBefore(C)), sets = each.map(g => { const l = all1.filter(x => polMatch(x, g)), pays = l.some(x => live(x)); return new Set(l.filter(x => (pays ? live(x) : x.status === 'No Residual' && !(x.chargebacks < 0))).map(x => x.client)); }), l = [...sets[0]].filter(c => sets.every(s => s.has(c))).sort();
        return done({ kind: 'clients', value: l.length, head: count(l.length, 'client'), line: `With ${each.length > 2 ? 'each of them' : 'both'}: ${each.map(g => g.name).join(' and ')}${f.carriers.length && f.groups.length > 1 ? ', from ' + f.carrierName : f.carriers.length > 1 && f.families.length ? ', ' + f.familyName : ''}`, rows: l.slice(0, 8).map(c => ({ l: nameOf(c), v: count(act.filter(x => x.client === c).length, 'policy', 'policies'), client: c })), note: each.map((g, i) => `${g.name}: ${count(sets[i].size, 'client')}`).join('. ') + '.', view: 'clients' }, r);
      }
      if (people) return done({ kind: 'clients', value: cl.length, head: count(cl.length, 'client'), line: `With ${once ? /^[aeiou]/i.test(of) ? 'an ' : 'a ' : 'an active '}${of ? (each.length ? of.replace(' and ' + each[each.length - 1].name, ' or ' + each[each.length - 1].name) : of) + ' ' : ''}policy`, rows: f.carriers.length || f.families.length ? cl.sort((a, b) => (a.k < b.k ? -1 : 1)).slice(0, 8).map(x => ({ l: nameOf(x.k), v: count(x.n, 'policy', 'policies'), client: x.k })) : inForceRows(cl.length).concat({ l: 'Every client on your statements', v: N0.format(C.list.length) }), note: why, view: 'clients' }, r);
      return done({ kind: 'active', value: act.length, head: count(act.length, 'policy', 'policies'), line: `${once ? 'Written and kept' : 'Active'}${of ? ', ' + of : ''}`, rows: groupBy(act, x => (f.families.length ? x.carrier : x.family)).slice(0, 8).map(x => ({ l: x.k, v: N0.format(x.n) })), note: why, view: 'policies' }, r);
    }
    if (h('statement') && h('many')) {
      use('statement', 'many', 'have', 'pay'); if (filtered) return null; const n = nStatements(C, p);
      return done({ kind: 'statements', value: n, head: count(n, 'statement'), line: (p.label.startsWith('in ') ? 'Received ' : 'Came in ') + p.label.replace(/^of all time$/, 'so far, of all time'), rows: [], note: noteOf(p), view: 'month' }, { period: true });
    }
    if (h('many') && h('carrier') && !h('versus') && !h('by') && !h('client') && !h('policy') && !filtered) {
      use('many', 'carrier', 'pay', 'have', 'active', 'write'); if (h('residual') || h('cb') || h('adv')) return null; if (!nStatements(C, p)) return done(none(p), { period: true });
      const l = groupBy(splitRows(C, p, f), r => r.carrier, r => splitOf(r, 'net')).filter(x => x.v > 0.005).sort((a, b) => b.v - a.v);
      return done({ kind: 'carriers', value: l.length, head: count(l.length, 'carrier'), line: `Paid you ${p.label}`, rows: l.slice(0, 8).map(x => ({ l: x.k, v: money(x.v) })), note: noteOf(p), view: 'carriers' }, { period: true });
    }
    if (h('many') && !h('versus') && !perMonth) return null;

    // ---- this against that ----
    if (h('versus') || h('doing') || (Q.P.length === 2 && !h('best') && !h('worst'))) {
      use('versus', 'doing', 'much', 'many', 'pay', 'cb', 'residual', 'adv', 'bonus', 'write'); if (metric === 'count') use('policy'); if (Q.P.length > 2 || h('best') || h('worst')) return null;
      if ((f.carriers.length > 1 || (f.families.length > 1 && f.familyName !== 'Medicare')) && !h('doing')) {   // Aetna against Humana
        if (Q.P.length > 1 || (f.carriers.length > 1 && f.families.length > 1) || metric === 'bonus') return null; if (!nStatements(C, p)) return done(none(p), { period: true, carrier: true, family: true });
        const byCar = f.carriers.length > 1, l = (byCar ? f.carriers : f.families).map(k => ({ k, v: amount(C, metric, p, byCar ? { carriers: [k], families: f.families } : { carriers: f.carriers, families: [k] }) })).sort((x, y) => (metric === 'cb' ? x.v - y.v : y.v - x.v));
        return done({ kind: 'top', key: l[0].k, value: l[0].v, head: l[0].k, line: `${M.name} ${p.label}: ${show(Math.abs(l[0].v - l[1].v))} more than ${l[1].k}`, rows: l.map(x => ({ l: x.k, v: show(x.v) })), note: noteOf(p), view: byCar ? 'carriers' : 'products' }, { period: true, carrier: true, family: true });
      }
      let a = Q.P[0], b = Q.P[1], early = '';
      // a month of which no statement is in yet, without its year: the one of the year before
      const past = x => (x && x.unit === 'month' && !x.set && x.from > C.last ? withYear(x, +x.from.slice(0, 4) - 1) : x); if (b || SAY_CMP.test(Q.text)) { a = past(a); b = past(b); }
      // "compared to last month", "up from January": the one named is the older one, the newest of its kind the other
      if (a && !b && a.from <= C.last && SAY_CMP.test(Q.text)) { const L = C.last, y = +L.slice(0, 4), mo = +L.slice(5, 7), Z = Math.ceil(mo / 3), w = a.unit === 'week' ? addDays(a.from, 7 * Math.floor(daysApart(a.from, L) / 7)) : '', n = a.unit === 'month' ? { from: mk(y, mo, 1), to: mk(y, mo, daysIn(y, mo)), label: `in ${MONTH[mo - 1]} ${y}`, unit: 'month' } : a.unit === 'quarter' ? { from: mk(y, Z * 3 - 2, 1), to: mk(y, Z * 3, daysIn(y, Z * 3)), label: `in Q${Z} ${y}`, unit: 'quarter' } : w ? { from: w, to: addDays(w, 6), label: 'in the newest week', unit: 'week' } : null;
        if (n && n.from > a.from) { b = a; a = n; } }
      // the first days of a year, before its first statement: the year that is over against the one before it
      if (a && b && a.unit === 'year' && b.unit === 'year' && Math.max(a.year, b.year) === +today.slice(0, 4) && +C.last.slice(0, 4) === +today.slice(0, 4) - 1 && Math.abs(a.year - b.year) === 1) { const y = ly, Y = k => ({ from: mk(k, 1, 1), to: mk(k, 12, 31), label: `in ${k}`, unit: 'year', year: k, set: true }); a = Y(y); b = Y(y - 1); early = `No statement is in for ${y + 1} yet, so these are the two years before. `; }
      if (a && b && a.from < b.from) { const t = a; a = b; b = t; }
      if (!b) {
        const u = a ? a.unit : 'year', cur = !a || a.to >= C.last;
        if (u === 'year') { const y = a ? (cur || h('doing') || a.year !== ly - 1 ? a.year : ly) : ly; a = { ...curYear, from: mk(y, 1, 1), to: mk(y, 12, 31), label: y === ly ? curYear.label : `in ${y}`, year: y }; b = { from: mk(y - 1, 1, 1), to: mk(y - 1, 12, 31), label: `in ${y - 1}`, unit: 'year', year: y - 1 }; }
        else if (u === 'month') { const q = addMonths(a.from, -1), y = +q.slice(0, 4), m = +q.slice(5, 7); b = { from: q, to: mk(y, m, daysIn(y, m)), label: `in ${MONTH[m - 1]} ${y}`, unit: 'month' }; }
        else if (u === 'quarter') { const q = addMonths(a.from, -3); b = { from: q, to: addDays(a.from, -1), label: `in Q${Math.ceil(+q.slice(5, 7) / 3)} ${q.slice(0, 4)}`, unit: 'quarter' }; }
        else if (u === 'week') b = { from: addDays(a.from, -7), to: addDays(a.from, -1), label: 'the week before', unit: 'week' };
        else return null;
      }
      if (!nStatements(C, a)) return done(none(a), { period: true, two: true, carrier: true, family: true });
      let same = '';
      if (a.to > C.last) {   // the newer one isn't over: only the same part of the older one (a month or quarter that is over, with no statement still to come in it, is whole)
        if (a.unit === 'year' && b.unit === 'year' && a.year - b.year === 1) { b = { ...b, from: addDays(a.from, -364), to: addDays(C.last, -364) }; b.label = `in the same weeks of ${b.to.slice(0, 4)}`; same = `The same weeks a year apart: ${span(b.from, b.to)}.`; }
        else if (a.unit === b.unit && (a.unit === 'month' || a.unit === 'quarter') && !(a.to < today && !(((D.paycal && D.paycal.next_statements) || [])[0] <= a.to))) { const n = nStatements(C, a), ds = [...new Set(C.S.filter(s => inP(s.date, b)).map(s => s.date))]; if (n && ds.length > n) b = { ...b, to: ds[n - 1], label: `${b.label} up to ${short(ds[n - 1])}` }; }
      }
      if (b.to < C.first) return done({ kind: 'none', value: null, head: 'Nothing to compare', line: `Your statements start ${long(C.first)}`, view: 'compare' }, { period: true, two: true, carrier: true, family: true });
      const va = amount(C, metric, a, f), vb = amount(C, metric, b, f), d = round2(va - vb), pct = vb ? round0(d / Math.abs(vb) * 100) : null;
      const part = b.from < C.first ? ` Your statements start ${long(C.first)}, so the older one is not a full count.` : '';
      const A = metric === 'cb' ? -va : va, B = metric === 'cb' ? -vb : vb, up = A > B;
      return done({ kind: 'versus', value: d, a: va, b: vb, head: va === vb ? 'The same' : `${up ? 'Up' : 'Down'} ${pct === null ? show(Math.abs(d)) : Math.abs(pct) + '%'}`, line: `${tag}: ${a.label} against ${b.label.replace(/^in /, '')}`, rows: [{ l: cap(a.label), v: show(va) }, { l: cap(b.label), v: show(vb) }, { l: 'Difference', v: (d > 0 ? '+' : '') + show(d) }], note: (early + same + part + (a.to > C.last && C.last < today ? ' ' + newest : '')).trim(), view: 'compare' }, { period: true, two: true, carrier: true, family: true });
    }

    if (h('carrier') && !filtered && [...has].every(k => ['carrier', 'list', 'many', 'have', 'which', 'what', 'who'].includes(k)) && (h('many') || h('list'))) {   // the companies that pay me
      use('carrier', 'many', 'who'); if (Q.P.length > 1 || !nStatements(C, p)) return null; const g = new Map(); for (const x of splitRows(C, p, f)) { if (x.carrier) g.set(x.carrier, (g.get(x.carrier) || 0) + x.adv + x.residual + x.cb); } const l = [...g].sort((a, b) => b[1] - a[1]); if (!l.length) return null;
      return done({ kind: 'carriers', value: l.length, head: count(l.length, 'carrier'), line: `On your statements ${p.label}`, rows: l.slice(0, 8).map(([c, v]) => ({ l: c, v: money(v) })), note: noteOf(p), view: 'carriers' }, { period: true });
    }
    if (h('rate') && h('cb') && h('carrier') && (h('best') || h('worst'))) {   // the ones with at least 5 policies written: one of two is not a rate
      use('rate', 'cb', 'carrier', 'best', 'worst', 'policy', 'client'); if (Q.P.length || filtered) return null; const l = ((D.chargebacks || {}).by_carrier || []).filter(x => x.written >= 5 && x.count_rate != null).sort((a, b) => (h('worst') && / (?:lowest|smallest|least|fewest) /.test(Q.text) ? a.count_rate - b.count_rate : b.count_rate - a.count_rate)), pc = x => N2.format(x.count_rate).replace(/\.?0+$/, '') + '%'; if (l.length < 2) return null;
      return done({ kind: 'rate', key: l[0].carrier, value: l[0].count_rate, head: l[0].carrier, line: `${pc(l[0])} of the policies you wrote were charged back`, rows: l.slice(0, 8).map(x => ({ l: x.carrier, v: pc(x) })), note: 'Of all time, for carriers with 5 policies or more.', view: 'chargebacks' });
    }
    // ---- best, worst, by month, by carrier, average ----
    const unit = ['month', 'week', 'quarter', 'statement', 'year', 'carrier', 'product', 'client'].find(h);
    const rank = h('best') || h('worst');
    const whoPaid = (h('who') || h('which')) && !h('client') && !rank && (h('pay') || h('residual') || h('adv'));
    if (rank || h('by') || h('avg') || whoPaid || perMonth) {
      use('best', 'worst', 'by', 'avg', 'month', 'week', 'quarter', 'statement', 'year', 'carrier', 'product', 'client', 'when', 'who', 'much', 'pay', 'cb', 'residual', 'adv', 'bonus', 'write', 'last');
      if (metric === 'count') use('policy', 'many'); if (h('last') || (h('policy') && metric !== 'count') || ['month', 'week', 'quarter', 'statement', 'year', 'carrier', 'product', 'client'].filter(h).length > 1) return null;
      let u = unit; if (!u) u = whoPaid ? 'carrier' : h('cb') && !whoPaid ? 'cb' : h('avg') ? 'month' : h('who') || h('which') ? 'carrier' : h('when') || h('what') ? 'month' : null; if (!u) return null;
      const ok = { period: true, carrier: true, family: true };
      const time = u === 'month' || u === 'quarter' || u === 'week' || u === 'statement' || u === 'year';
      const pp = Q.P[0] || (rank || u === 'year' ? { from: '0000-01-01', to: today, label: 'of all time', unit: 'all' } : curYear);
      if (!nStatements(C, pp)) return done(none(pp), ok);
      if (u === 'cb') {
        const hit = ((D.chargebacks && D.chargebacks.items) || []).filter(x => polMatch(x, f) && inP(x.date, pp)).sort((a, b) => (h('worst') ? b.amount - a.amount : a.amount - b.amount)); if (!hit.length) return done({ kind: 'top', value: 0, head: 'None', line: `No chargebacks ${of ? 'from ' + of + ' ' : ''}${pp.label}`, note: noteOf(pp), view: 'chargebacks' }, ok);
        if (h('avg')) { const v = round2(sum(hit, x => x.amount) / hit.length); return done({ kind: 'average', value: v, n: hit.length, head: money(v), line: `An average chargeback${of ? ' from ' + of : ''} ${pp.label}`, rows: [{ l: 'Chargebacks', v: N0.format(hit.length) }, { l: 'Together', v: money(sum(hit, x => x.amount)) }], note: noteOf(pp), view: 'chargebacks' }, ok); }
        return done({ kind: 'top', value: hit[0].amount, head: money(hit[0].amount), line: `${h('worst') ? 'Smallest' : 'Biggest'} chargeback ${pp.label}: ${nameOf(hit[0].client)}, ${hit[0].carrier}`, rows: hit.slice(0, 6).map(x => ({ l: `${nameOf(x.client)}, ${long(x.date)}`, v: money(x.amount), client: x.client })), note: noteOf(pp), view: 'chargebacks' }, ok);
      }
      if (u === 'client') {
        if (Q.P.length || filtered || h('avg')) return null; const k = metric === 'cb' ? 'chargebacks' : metric === 'adv' ? 'advances' : metric === 'residual' ? 'residual' : metric === 'net' ? 'net' : null; if (!k) return null;
        const sign = metric === 'cb' ? -1 : 1, l = C.list.slice().sort((a, b) => sign * (b[k] - a[k]) * (h('worst') ? -1 : 1)); if (!l.length) return null;
        return done({ kind: 'top', value: l[0][k], head: nameOf(l[0].client), line: `${h('worst') ? 'Smallest' : 'Top'} client of all time by ${M.name.toLowerCase()}`, rows: l.slice(0, 6).map(c => ({ l: nameOf(c.client), v: money(c[k]), client: c.client })), note: '', view: 'clients' }, ok);
      }
      if (time) {
        const qOf = d => `${d.slice(0, 4)}-Q${Math.ceil(+d.slice(5, 7) / 3)}`, keyOf = d => (u === 'month' ? d.slice(0, 7) : u === 'quarter' ? qOf(d) : u === 'year' ? d.slice(0, 4) : d), g = new Map();
        for (const x of C.S) if (inP(x.date, pp) && !g.has(keyOf(x.date))) g.set(keyOf(x.date), 0);
        const span1 = k => (u === 'quarter' ? { from: mk(+k.slice(0, 4), +k[6] * 3 - 2, 1), to: `${k.slice(0, 4)}-${String(+k[6] * 3).padStart(2, '0')}-31` } : u === 'month' ? { from: k + '-01', to: k + '-31' } : u === 'year' ? { from: k + '-01-01', to: k + '-12-31' } : { from: k, to: k });
        const it = [...g.keys()].map(k => ({ k, v: amount(C, metric, clip(span1(k), pp), f) }));
        const name = k => (u === 'month' ? `${MONTH[+k.slice(5) - 1]} ${k.slice(0, 4)}` : u === 'quarter' ? `Q${k[6]} ${k.slice(0, 4)}` : u === 'year' ? k : long(k));
        // a month or year that isn't over, or that started before the first statement, is not a whole one
        const next = ((D.paycal && D.paycal.next_statements) || [])[0], whole = k => time && (u === 'week' || u === 'statement' || ((u === 'month' ? k !== C.last.slice(0, 7) || (k !== today.slice(0, 7) && !(next && next.slice(0, 7) === k)) : u === 'quarter' ? k !== qOf(today) : k !== today.slice(0, 4)) && k !== keyOf(C.first) && !(span1(k).from < pp.from) && !(span1(k).to.replace(/-31$/, '-28') > pp.to)));
        const one = u === 'week' || u === 'statement' ? 'statement' : u;
        const tooNew = () => done({ kind: 'average', value: null, head: 'Not known yet', line: `It takes a whole ${one} of statements to say`, rows: [], note: noteOf(pp), view: 'month' }, ok);
        if (rank) {
          const s = metric === 'cb' ? -1 : 1, pool = h('worst') ? it.filter(x => whole(x.k)) : it, l = pool.slice().sort((a, b) => s * (b.v - a.v) * (h('worst') !== (metric === 'cb' && h('worst')) ? (h('worst') ? -1 : 1) : 1)); if (!l.length) return tooNew();
          const top = l[0]; return done({ kind: 'top', key: top.k, value: top.v, head: name(top.k), line: `${metric === 'cb' ? 'Highest' : h('worst') ? 'Lowest' : 'Best'} ${one} ${pp.label}${metric === 'net' && !of ? '' : ', ' + tag.toLowerCase().replace(of.toLowerCase(), of)}: ${show(top.v)}${whole(top.k) ? '' : ' so far'}`, rows: l.slice(0, 6).map(x => ({ l: name(x.k), v: show(x.v) })), note: noteOf(pp) + (h('worst') && pool.length < it.length ? ` Only whole ${one}s count.` : ''), view: metric === 'net' ? 'month' : M.view }, ok);
        }
        const w = it.filter(x => whole(x.k)); if (!w.length) return tooNew(); const av = round2(sum(w, x => x.v) / w.length);
        return done({ kind: 'average', value: av, n: w.length, head: metric === 'count' ? String(round1(av)) : money(av), line: `${tag} in an average ${one} ${pp.label}`, rows: it.slice(-12).reverse().map(x => ({ l: name(x.k) + (whole(x.k) ? '' : ' (not a whole ' + one + ')'), v: show(x.v) })), note: `Over ${count(w.length, one === 'statement' ? 'statement' : 'whole ' + one)}. ` + (w.length > 1 ? '' : ''), view: metric === 'net' ? 'month' : M.view }, ok);
      }
      // carriers and products
      if (h('avg')) return null;
      const g = metric === 'count' ? groupBy(written(C, pp, f), r => (u === 'carrier' ? r.carrier : r.family), () => 1) : groupBy(splitRows(C, pp, f), r => (u === 'carrier' ? r.carrier : r.family), r => splitOf(r, metric)), sg = metric === 'cb' ? 1 : -1;
      if (metric === 'bonus') return null;
      const l = g.filter(x => Math.abs(x.v) >= 0.005).sort((a, b) => sg * (a.v - b.v) * (h('worst') ? -1 : 1)); if (!l.length) return done({ kind: 'top', value: 0, head: show(0), line: `${tag} ${pp.label}`, note: noteOf(pp), view: M.view }, ok);
      return done({ kind: 'top', key: l[0].k, value: rank ? round2(l[0].v) : round2(sum(l, x => x.v)), head: rank ? l[0].k : show(sum(l, x => x.v)), line: rank ? `${metric === 'count' ? (h('worst') ? 'Fewest policies written' : 'Most policies written') : metric === 'cb' ? (h('worst') ? 'Charges back the least' : 'Charges back the most') : h('worst') ? 'Pays the least' : 'Pays the most'} ${pp.label}${['net', 'cb', 'count'].includes(metric) ? '' : ' in ' + M.name.toLowerCase()}: ${show(l[0].v)}` : `${tag} ${pp.label}, by ${u}`, rows: l.slice(0, 8).map(x => ({ l: x.k, v: show(x.v) })), note: noteOf(pp), view: u === 'carrier' ? 'carriers' : 'products' }, ok);
    }

    // ---- how much ----
    if (metric === 'count') return null;
    if (!(h('pay') || h('cb') || h('residual') || h('adv') || h('bonus') || (h('write') && h('much')) || (h('rate') && h('cb')) || (Q.P.length && (h('much') || h('what'))) || (Q.P[0] && Q.P[0].unit === 'statement'))) return null;
    use('much', 'pay', 'cb', 'residual', 'adv', 'bonus', 'write', 'have'); if (h('cb')) use('lapse'); if (h('statement') && !(Q.P[0] && Q.P[0].unit === 'statement')) use('statement');
    if (h('rate') && h('cb')) {
      use('rate', 'policy', 'client'); if (Q.P.length || f.families.length) return null; const cb = D.chargebacks || {}, c = f.carriers.length ? (cb.by_carrier || []).find(x => x.carrier === f.carriers[0]) : null, v = f.carriers.length ? c && c.count_rate : cb.count_rate; if (v == null || f.carriers.length > 1) return null;
      return done({ kind: 'rate', value: v, head: N2.format(v).replace(/\.?0+$/, '') + '%', line: `Of the ${of ? of + ' ' : ''}policies you wrote were charged back`, rows: [{ l: 'Charged back', v: N0.format(c ? c.cb_policies : cb.policies_charged_back) }, { l: 'Written', v: N0.format(c ? c.written : cb.policies_written) }], note: 'Of all time.', view: 'chargebacks' }, { carrier: true });
    }
    const ok = { period: true, carrier: true, family: true };
    if (!nStatements(C, p)) return done(none(p), ok);
    const v = amount(C, metric, p, f), rows = [], all = { carriers: [], families: [] };
    if (metric === 'net') {
      const a = amount(C, 'adv', p, f), r = amount(C, 'residual', p, f), cb = amount(C, 'cb', p, f), o = round2(v - a - r - cb);
      rows.push({ l: 'New business', v: money(a) }, { l: 'Residuals', v: money(r) }); if (cb) rows.push({ l: 'Chargebacks', v: money(cb) }); if (Math.abs(o) >= 0.005) rows.push({ l: 'Bonuses and other', v: money(o) });
    } else if (metric !== 'bonus') groupBy(splitRows(C, p, f), r => (f.carriers.length === 1 ? r.family : r.carrier), r => splitOf(r, metric)).filter(x => Math.abs(x.v) >= 0.005).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 5).forEach(x => rows.push({ l: x.k, v: money(x.v) }));
    if (rows.length === 1 && f.families.length + f.carriers.length) rows.length = 0;
    if (!Q.P.length) rows.push({ l: 'All time', v: money(amount(C, metric, { from: '0000-01-01', to: '9999-12-31' }, filtered ? f : all)) });
    return done({ kind: 'money', metric, value: v, head: money(v), line: f.carriers.length && metric === 'net' ? `Paid by ${f.carrierName}${f.familyName ? ' for ' + f.familyName : ''} ${p.label}` : `${tag} ${p.label}`, rows, note: noteOf(p), view: f.carriers.length ? 'carriers' : f.families.length && metric === 'net' ? 'products' : M.view }, ok);
  }

  // ---- questions about one page: goal, taxes, trip, seasons, what changed, what is due, disputes, reviews, profit, downline, ready to sell ----
  // Who may change plans: Medicare Advantage clients once in January to March (OEP), Med Supp clients in their state's window.
  function planChange(Q, done, use) {
    const { C, D, f, today } = Q, ty = +today.slice(0, 4), y = today <= mk(ty, 3, 31) ? ty : ty + 1, a = mk(y, 1, 1), b = mk(y, 3, 31), p = ahead(Q.P[0], today); if (Q.P.length > 1) return null; use('policy', 'have');
    const now = p ? p.from <= b && p.to >= a : today >= a, l = groupBy(policiesOf(C).concat(soldBefore(C)).filter(x => x.status === 'Yes' && x.family === 'Medicare Advantage'), x => x.client).sort((x, z) => (x.k < z.k ? -1 : 1)), w = (D.touch && D.touch.windows) || [];
    if (p && !now && p.to < a && p.unit !== 'day') return null;
    return done({ kind: 'planchange', value: l.length, head: count(l.length, 'client'), line: `With Medicare Advantage can change plans once ${today >= a ? 'until ' + long(b) : `from ${span(a, b)}`}`, rows: l.slice(0, 7).map(x => ({ l: nameOf(x.k), v: count(x.n, 'policy', 'policies'), client: x.k })).concat(w.length && !f.families.length ? [{ l: 'Med Supp, by their state\u2019s birthday rule', v: count(w.length, 'client') }] : []), note: 'Everybody else waits for October 15, unless they move, lose coverage or get another special period.', view: 'season' }, { period: true, family: true });
  }
  // Rates that changed, pay under the usual rate, leaning on one carrier, clients who haven't heard from you. undefined: not asked.
  const rateOf = (basis, v) => (basis === 'usd' ? (Math.abs(v % 1) < 0.005 ? '$' + N0.format(v) : money(v)) : round1(v) + '%');
  function ownPage(Q, done, use, newest, of) {
    const { C, D, has, f, today, text } = Q, h = k => has.has(k), fit = x => (!f.carriers.length || f.carriers.includes(x.carrier)) && (!f.families.length || f.families.includes(x.family)), both = { carrier: true, family: true }, who = f.carriers.length || f.families.length ? of : '';
    if (h('seen') && / how many \S+ (?:did|have|had) (?:i|we) reach(?:ed)? (?!out )/.test(text) && D.todos && D.todos.calls && (D.todos.calls.list || []).length) { use('seen', 'who', 'what', 'have', 'last'); return dialAnswer(Q, done, use); }   // the calls in Call mode say who picked up
    if (h('seen') || h('mydid')) {   // who I was in touch with, or all I logged, in a week or on a day (the page's own list: ywBuild)
      use('seen', 'mydid', 'client', 'who', 'what', 'have', 'last'); const q = Q.P[0]; if (!Q.notes || !q || Q.P.length > 1 || of || q.from > today) return null;
      const l = Q.notes.filter(x => x.d && !x.ahead && inP(x.d, q) && (h('mydid') || x.talk && x.c)).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)), one = new Map(); for (const x of l) if (!one.has(x.c)) one.set(x.c, x); const when = q.label.replace(' so far', '');
      if (h('mydid')) return done({ kind: 'did', value: l.length, head: l.length ? count(l.length, 'thing') : 'Nothing logged', line: `${l.length ? 'Logged' : 'No call, visit or note'} ${when}`, rows: l.slice(0, 8).map(x => ({ l: [x.n, x.t].filter(Boolean).join(': '), v: short(x.d), client: x.c || undefined })), note: 'Calls, visits, notes, to-dos done, drives and applications you kept here.', view: 'agenda' }, { period: true });
      return done({ kind: 'seen', value: one.size, head: one.size ? count(one.size, 'client') : 'Nobody', line: `${one.size ? 'You were in touch with them' : 'No call or visit is logged'} ${when}`, rows: [...one.values()].slice(0, 8).map(x => ({ l: nameOf(x.c), v: `${x.t}, ${short(x.d)}`, client: x.c })), note: 'By what is logged in Call mode, on Keep in touch and on your reviews.', view: 'touch' }, { period: true });
    }
    if (h('whatif')) {   // everybody with one carrier, or one line, gone: what they pay a year, and what could be taken back
      use('whatif', 'lapse', 'much', 'client', 'who', 'policy', 'have', 'what', 'pay'); if (Q.P.length || f.carriers.length + f.groups.length !== 1) return null; const mine = ((D.lists && D.lists.people) || []).length ? policiesOf(C).concat(soldBefore(C)).filter(x => x.status === 'Yes' && fit(x)) : [], sc = f.carriers.length ? ((D.scorecard && D.scorecard.carriers) || []).find(x => x.carrier === f.carriers[0]) : null, W = ((D.cbwatch && D.cbwatch.items) || []).filter(fit), back = round2(sum(W, x => x.at_risk));
      if (!sc || !mine.length) return null; const all = sum((D.scorecard.carriers) || [], x => x.residual_year || 0), v = round2(sc.residual_year);
      return done({ kind: 'whatif', value: v, head: `${money(v)} a year`, line: `Residuals you would lose if every ${who} policy stopped`, rows: [{ l: 'Of all your residuals', v: round0(100 * v / all) + '%' }, { l: 'Policies', v: N0.format(mine.length) }, { l: 'Clients', v: N0.format(new Set(mine.map(x => x.client)).size) }, { l: 'Could be charged back', v: money(back) }], note: 'Going by what each policy pays now.', view: 'scorecard' }, both);
    }
    // what the most a carrier may pay is, by CMS, for a plan year
    if ((h('pay') || h('rate')) && (h('adv') || h('residual') || / (?:most|max|maximum|cms) /.test(text)) && !f.carriers.length && f.groups.length === 1 && Q.P.length < 2 && (!Q.P.length || Q.P[0].unit === 'year') && (f.families[0] === 'Medicare Advantage' || f.families[0] === 'Part D (PDP)') && / (?:what is the|most|max|maximum|cms) /.test(text) && !/ (?:my|did|i|average) /.test(text)) {
      const X = D.rates && D.rates.cms, y = Q.P.length ? Q.P[0].year : +today.slice(0, 4), K = X && [X.caps, X.next].find(x => x && x.year === y); if (!K) return null; use('pay', 'rate', 'adv', 'residual', 'best', 'much', 'policy', 'year', 'what', 'who', 'carrier'); const v = f.families[0] === 'Part D (PDP)' ? K.pdp : K.ma, re = h('residual') && !h('adv');
      return done({ kind: 'cms', value: v[re ? 1 : 0], head: money(v[re ? 1 : 0]), line: `The most a carrier may pay for ${re ? 'a renewal year' : 'a new member'} of ${of} in ${y}`, rows: [{ l: re ? 'New to the plan' : 'Each year after', v: money(v[re ? 0 : 1]) }], note: `Set by CMS${X.region_label ? `, in ${X.region_label}` : ''}. A move from one plan to a like one is paid as a renewal.`, view: 'rates' }, { period: true, family: true });
    }
    if (h('ratechg')) {
      use('ratechg', 'who', 'carrier', 'many', 'much', 'pay', 'last', 'year', 'adv', 'residual', 'product'); const R = D.rates; if (!R || !R.changes) return null; if (Q.P.length > 1 || Q.P.length && Q.P[0].unit !== 'year') return null;
      const dir = / (?:cut|cuts|cutting|lower|lowered|lowering|reduced?|decreases?|down) /.test(text) ? 'down' : / (?:raised?|raises|raising|increased?|increases|up) /.test(text) ? 'up' : null, y = Q.P.length ? Q.P[0].year : null;
      const l = R.changes.filter(x => fit(x) && (!dir || x.dir === dir) && (!y || x.to_year === y) && (!h('adv') || x.kind === 'new') && (!h('residual') || x.kind !== 'new')), word = dir === 'down' ? 'cut' : dir === 'up' ? 'raise' : 'change';
      return done({ kind: 'ratechange', value: l.length, head: l.length ? count(l.length, 'rate ' + word) : `No rate ${word}s`, line: l.length ? `${who ? who + ', f' : 'F'}rom one year to the next${y ? `, for ${y}` : ''}` : `${who ? who + ' pays' : 'Every carrier pays'} what it paid the year before${dir ? ', or ' + (dir === 'down' ? 'more' : 'less') : ''}`,
        rows: l.slice(0, 8).map(x => ({ l: `${x.carrier}, ${SHORT[x.family] || x.family}, ${x.kind === 'new' ? 'new' : 'renewal'} ${x.to_year}`, v: `${rateOf(x.basis, x.from)} to ${rateOf(x.basis, x.to)}` })), note: 'Worked out from your statements.', view: 'rates' }, { ...both, period: true });
    }
    if (h('short')) {
      use('short', 'who', 'carrier', 'many', 'much', 'pay', 'policy', 'have'); const R = D.rates; if (!R || !R.under || Q.P.length) return null; const l = R.under.filter(fit), v = round2(sum(l, x => x.gap));
      return done({ kind: 'under', value: v, head: l.length ? money(v) : 'No', line: l.length ? `${who ? who + ' paid' : 'Paid'} under your usual rate on ${count(l.length, 'policy', 'policies')}` : `${who || 'Nobody'} ${who ? 'has not paid' : 'paid'} under your usual rate in the last ${R.days} days`, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.client), v: `${rateOf(x.basis, x.rate_paid)}, usually ${rateOf(x.basis, x.rate)}`, client: x.client })), note: newest, view: 'rates' }, both);
    }
    if (h('depend')) {
      use('depend', 'much', 'pay', 'residual', 'carrier', 'who', 'best'); const l = ((D.scorecard && D.scorecard.carriers) || []).filter(x => x.share > 0).sort((a, b) => b.share - a.share); if (!l.length || Q.P.length || of) return null;
      return done({ kind: 'depend', value: round0(l[0].share), head: round0(l[0].share) + '%', line: `Of your residuals come from ${l[0].carrier}, your biggest carrier`, rows: l.slice(0, 7).map(x => ({ l: x.carrier, v: `${round0(x.share)}%, ${money(x.residual_year)} a year` })), note: l[0].share >= 50 ? 'More than half: a rate cut or a lost contract there would hurt.' : 'No carrier pays you half.', view: 'scorecard' });
    }
    if (h('quiet')) {
      use('quiet', 'who', 'client', 'many', 'which'); const T = D.touch; if (!T || !T.clients || Q.P.length || of) return null;
      const m = / (?:in|for) (?:over |more than |the last |at least )?(a|an|\d{1,3}|two|three|four|six|nine|twelve|couple of) (day|week|month|year)s? /.exec(text), n = m ? (m[1] === 'an' ? 1 : m[1] === 'couple of' ? 2 : NUM[m[1]] || +m[1]) : 0, since = m ? (m[2] === 'day' ? addDays(today, -n) : m[2] === 'week' ? addDays(today, -7 * n) : addMonths(today, -(m[2] === 'year' ? 12 : 1) * n)) : addDays(today, -T.quiet_days), said = m ? `${n === 1 ? (m[1] === '1' ? '1' : m[1] === 'an' ? 'an' : 'a') : n} ${m[2]}${n === 1 ? '' : 's'}` : T.quiet_days === 365 ? 'a year' : `${T.quiet_days} days`;
      const l = T.clients.filter(c => (c.last_touch || c.since || '') <= since).sort((a, b) => ((a.last_touch || a.since || '') < (b.last_touch || b.since || '') ? -1 : 1));
      return done({ kind: 'quiet', value: l.length, head: count(l.length, 'client'), line: `Not heard from you in ${said}`, rows: l.slice(0, 8).map(c => ({ l: c.name, v: c.last_touch ? 'last ' + long(c.last_touch) : 'nothing logged', client: c.client })), note: `Of ${count(T.clients.length, 'client')}, by what is logged on Keep in touch and in Call mode.`, view: 'touch' });
    }
    // the carriers' 1099s against the statements, as Year-End has them
    if (h('n1099')) {
      use('n1099', 'who', 'which', 'what', 'carrier', 'much', 'many', 'pay', 'late', 'gone', 'without', 'have', 'last', 'year', 'when', 'need', 'expect', 'project', 'tax'); if (Q.P.length > 1 || Q.P.length && Q.P[0].unit !== 'year' || f.families.length) return null;
      const K = Q.forms && Q.forms(Q.P.length ? Q.P[0].year : null); if (!K) return null;
      const l = K.rows.filter(x => !f.carriers.length || f.carriers.some(c => c.toUpperCase() === String(x.label).toUpperCase())), left = l.filter(x => x.status === 'none'), off = l.filter(x => x.status === 'off'), base = { view: 'yearend', note: `Carriers send them by January 31, or the Monday after. Type or photograph each one on Year-End.` }, amt = x => ({ l: x.label, v: money(x.statements) }); if (!l.length) return null;
      if (/ (?:match(?:es|ed)?|right|correct|wrong|agree) /.test(text)) return done({ ...base, kind: 'forms', value: off.length, head: off.length ? `${count(off.length, '1099')} to look at` : left.length === l.length ? 'None entered yet' : 'Yes', line: `${l.length - left.length} of ${l.length} entered for ${K.year}`, rows: off.slice(0, 8).map(x => ({ l: x.label, v: `${x.diff > 0 ? '+' : ''}${money(x.diff)}` })) }, { period: true, carrier: true });
      if (h('late') || h('gone') || h('without') || / (?:missing|left|waiting|enter(?:ed)?|(?:get|got|have) all) /.test(text)) return done({ ...base, kind: 'forms', value: left.length, head: left.length ? count(left.length, '1099') : 'None', line: left.length ? `Not entered yet for ${K.year}, of ${l.length}. By your statements they should say:` : `Every 1099 for ${K.year} is entered`, rows: left.slice(0, 8).map(amt) }, { period: true, carrier: true });
      if (h('when')) { const e = mk(K.year + 1, 1, 31), wd = new Date(ms(e)).getUTCDay(), by = addDays(e, wd === 6 ? 2 : wd === 0 ? 1 : 0); return done({ ...base, kind: 'forms', value: by, head: 'By ' + long(by), line: `Carriers have to send your 1099s for ${K.year} by then`, rows: left.slice(0, 8).map(amt), note: 'Type or photograph each one on Year-End.' }, { period: true, carrier: true }); }
      if (h('many')) return done({ ...base, kind: 'forms', value: l.length, head: count(l.length, 'carrier'), line: `Paid you in ${K.year}. By your statements their 1099s should say:`, rows: l.slice(0, 8).map(amt) }, { period: true, carrier: true });
      const v = round2(sum(l, x => x.statements)); return done({ ...base, kind: 'forms', value: v, head: money(v), line: `What ${f.carriers.length ? f.carrierName + '’s 1099' : 'your 1099s'} for ${K.year} should ${f.carriers.length ? 'say' : 'add up to'}, by your statements`, rows: f.carriers.length ? [] : l.slice(0, 8).map(amt) }, { period: true, carrier: true });
    }
    // why clients left, as the statements suggest it (lapses.js), and who left after a price increase
    if (h('whyleft') || h('priceleft')) {
      const X = D.lapses; if (!X || h('cb') || Q.P.length > 1 || h('residual')) return null; use('whyleft', 'priceleft', 'who', 'client', 'policy', 'many', 'much', 'last', 'lapse', 'best', 'most', 'why', 'which'); const price = h('priceleft'), p = Q.P[0], since = addDays(X.as_of || today, -365); if (p && p.to < since) return null;
      const all = X.lapses.filter(x => x.recent && x.status !== 'saved' && polMatch(x, f) && (!p || inP(x.ended, p))), l = price ? all.filter(x => x.reason === 'price' || x.history && x.history.some(e => e.r === 'cost')) : all, when = p ? ' ' + p.label : ' in the last year', base = { view: 'retention', note: 'As the statements suggest it. What you marked on Retention counts first.' };
      if (!l.length) return done({ ...base, kind: 'whyleft', value: 0, head: 'Nobody', line: `${price ? 'Left after a price increase' : 'Left'}${when}${of ? ', ' + of : ''}, by your statements` }, { ...both, period: true });
      if (price) { const g = groupBy(l, x => x.client), on = k => l.find(x => x.client === k); return done({ ...base, kind: 'whyleft', value: g.length, head: count(g.length, 'client'), line: `Left after a price increase${when}${of ? ', ' + of : ''}`, rows: g.slice(0, 8).map(x => ({ l: nameOf(x.k), v: `${on(x.k).carrier}${on(x.k).up ? `, up ${round2(on(x.k).up.p)}%` : ''}`, client: x.k })) }, { ...both, period: true }); }
      const said = x => { const e = (x.history || []).find(y => y.r && y.r !== 'other'); return x.status === 'gone' && e ? X.gone_reasons[e.r] : x.reason_label; }, g = groupBy(l, said);
      return done({ ...base, kind: 'whyleft', value: g[0].n, head: g[0].k, line: `The most common reason: ${g[0].n} of ${count(l.length, 'policy', 'policies')} that left${when}${of ? ', ' + of : ''}`, rows: g.slice(0, 8).map(x => ({ l: x.k, v: count(x.n, 'policy', 'policies') })) }, { ...both, period: true });
    }
    // who is most likely to leave (keep.js)
    if (h('mayleave')) {
      use('mayleave', 'who', 'which', 'what', 'client', 'policy', 'many', 'most', 'best', 'last', 'call', 'first'); const K = D.keep; if (!K || Q.P.length || h('cb') || h('residual')) return null; const base = { view: 'retention', note: 'Learned from how long your own policies lasted. It orders your calls; it knows nobody.' };
      if (!K.ready) return done({ ...base, kind: 'mayleave', value: 0, head: 'Too early to tell', line: 'Not enough policies of yours have ended to learn from yet' }, both);
      const l = K.first.filter(x => fit(x)); if (!l.length) return done({ ...base, kind: 'mayleave', value: 0, head: 'Nobody', line: `No ${of ? of + ' ' : ''}client stands out` }, both);
      return done({ ...base, kind: 'mayleave', value: l[0].chance, head: nameOf(l[0].client), line: `To call first: the chance that a policy of theirs ends within a year, and what they pay you${of ? ', ' + of : ''}`, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.client), v: `${Math.round(x.chance * 100)}%, $${N0.format(x.year)} a year`, client: x.client })) }, both);
    }
    // whose premium went up (premiums.js)
    if (h('premup')) {
      use('premup', 'who', 'which', 'what', 'carrier', 'policy', 'client', 'many', 'much', 'most', 'best', 'product', 'last'); const R = D.premiums; if (!R || Q.P.length > 1) return null;
      const l = R.items.filter(x => fit(x) && (!Q.P.length || inP(x.on, Q.P[0]))), base = { view: 'retention', note: 'Read from your statements: the premium where they show it, else your pay as a percent of it. Plans still in force, the last 12 months.' }, both2 = { ...both, period: true }, when = Q.P.length ? ' ' + Q.P[0].label : ' in the last year';
      if (Q.P.length && Q.P[0].to < addDays(R.as_of || today, -365)) return null;
      if (!l.length) return done({ ...base, kind: 'premup', value: 0, head: 'None', line: `No ${of ? of + ' ' : ''}premium went up${when}, by your statements` }, both2);
      if (h('carrier') && !f.carriers.length) { const g = R.lines.filter(x => x.up && fit({ carrier: x.carrier, family: x.family })); if (Q.P.length) return null; return done({ ...base, kind: 'premup', value: g[0].up, head: `${g[0].carrier} ${g[0].family}`, line: `Went up for ${g[0].up} of ${g[0].seen} policies${when}, ${round2(g[0].pct)}%${g[0].up > 1 ? ' as a rule' : ''}`, rows: g.slice(0, 8).map(x => ({ l: `${x.carrier} ${x.family}`, v: `${x.up} of ${x.seen}, ${round2(x.pct)}%` })) }, both2); }
      const who2 = groupBy(l, x => x.client), at = k => l.findIndex(x => x.client === k), on = k => l[at(k)]; who2.sort((a, b) => at(a.k) - at(b.k));   // the newest first
      return done({ ...base, kind: 'premup', value: who2.length, head: count(who2.length, 'client'), line: `${of ? `Their ${of} premium` : 'Their premium'} went up${when}`, rows: who2.slice(0, 8).map(x => ({ l: nameOf(x.k), v: `${round2(on(x.k).pct)}%, ${short(on(x.k).on)}`, client: x.k })) }, both2);
    }
    // the rates of the agent's own contracts, and what was paid under them (contract.js)
    if (h('mycontract')) {
      use('mycontract', 'who', 'which', 'what', 'carrier', 'policy', 'client', 'many', 'much', 'pay', 'residual', 'late', 'rate', 'product'); const K = D.contract; if (!K || Q.P.length) return null;
      const l = K.rows.filter(x => fit({ carrier: x.c, family: x.line })), keys = new Set(l.map(x => x.key)), I = K.items.filter(x => keys.has(x.key)), base = { view: 'rates', note: 'Typed on Pay rates, under Your contracts.' }, say = x => `${x.c} ${x.line}${x.w ? ', ' + x.w : ''}`, amt = (x, v) => (x.k === 'p' ? `${round2(v)}%` : money(v));
      const words = x => (x.k === 'm' ? 'the most CMS allows' : [x.n != null ? `${amt(x, x.n)} new` : '', x.r != null ? `${amt(x, x.r)}${x.k === 'd' ? ' a year' : ''} renewals${x.y ? ` to year ${x.y}${x.t != null ? `, then ${amt(x, x.t)}` : ''}` : ''}` : ''].filter(Boolean).join(', '));
      if (!l.length) return done({ ...base, kind: 'contract', value: null, head: 'None typed yet', line: `Type the rates of your ${of ? of + ' ' : ''}contract on Pay rates, and every payment is held against them`, note: '' }, both);
      const gap = round2(sum(I, x => x.gap)), seen = sum(l, x => x.checked), rates = l.slice(0, 8).map(x => ({ l: say(x), v: words(x) }));
      if (!h('pay') && !h('late') && !h('who') && !/ (?:under|less|below|short|right|against) /.test(text)) return done({ ...base, kind: 'contract', value: l.length, head: l.length === 1 ? words(l[0]).replace(/^t/, 'T') : count(l.length, 'rate'), line: l.length === 1 ? `Your contract for ${say(l[0])}` : 'What your contracts say you are paid', rows: l.length === 1 ? [] : rates }, both);
      if (!seen) return done({ ...base, kind: 'contract', value: null, head: 'Can’t tell', line: 'Your statements show no payment that can be held against it', rows: rates }, both);
      return done({ ...base, kind: 'contract', value: gap, head: I.length ? `No, ${money(gap)} under` : 'Yes', line: I.length ? `${count(I.length, 'policy was', 'policies were')} paid less than your ${of ? of + ' ' : ''}contract says, in two years` : `${count(seen, 'payment')} in two years, none under your ${of ? of + ' ' : ''}contract`, rows: I.slice(0, 8).map(x => ({ l: `${x.client ? nameOf(x.client) : x.policy}, ${x.carrier}`, v: money(x.gap), ...(x.client ? { client: x.client } : {}) })) }, both);
    }
    // lines a carrier stopped paying on (nopay.js)
    if (h('nopay')) {
      use('nopay', 'who', 'which', 'what', 'carrier', 'policy', 'client', 'many', 'pay', 'product'); const N = D.no_pay; if (!N || Q.P.length) return null;
      const on = N.on.filter(x => fit({ carrier: x.carrier, family: x.line })), ask1 = N.ask.filter(x => fit({ carrier: x.carrier, family: x.line })), base = { view: 'check', note: 'Kept on Carrier check, under Lines that pay nothing.' }, say = x => `${x.carrier} ${x.line}`;
      if (!on.length) return done({ ...base, kind: 'nopay', value: 0, head: ask1.length ? 'Maybe ' + ask1[0].carrier : 'None', line: ask1.length ? 'Every policy of these stopped at one time. Say on Carrier check whether it pays nothing now.' : `No ${of || 'line'} is marked as paying nothing`, rows: ask1.map(x => ({ l: say(x), v: `${count(x.n, 'policy', 'policies')}, none since ${short(x.last)}` })) }, both);
      const mine = policiesOf(C).filter(x => x.unpaid && fit(x)), g = groupBy(mine, x => x.client), people = h('client') || (h('who') && !h('carrier'));
      if (people) return done({ ...base, kind: 'nopay', value: g.length, head: count(g.length, 'client'), line: `Have a policy that pays you nothing: ${on.map(say).join(', ')}`, rows: g.slice(0, 8).map(x => ({ l: nameOf(x.k), v: count(x.n, 'policy', 'policies'), client: x.k })) }, both);
      const n = sum(on, x => x.n); return done({ ...base, kind: 'nopay', value: h('many') ? n : on.length, head: h('many') || on.length > 1 ? count(n, 'policy', 'policies') : say(on[0]), line: h('many') || on.length > 1 ? 'Pay you nothing: the carrier ended commissions' : `Pays nothing from ${MON[+on[0].from.slice(5, 7) - 1]} ${on[0].from.slice(0, 4)} on`, rows: on.map(x => ({ l: say(x), v: count(x.n, 'policy', 'policies') })) }, both);
    }
    // applications: the ones not paid yet, and how many of them were
    if (h('write') && !h('residual') && !h('cb') && !h('much') && (h('late') || h('season') && h('many') && h('pay'))) {
      use('write', 'late', 'pay', 'many', 'who', 'client', 'policy', 'season', 'have', 'last'); const X = D.apps; if (!X || Q.P.length > 1 || h('season') && Q.P.length || / oep /.test(text)) return null;
      const ty = +today.slice(0, 4), sy = today >= mk(ty, 10, 15) ? ty : ty - 1, p = h('season') ? { from: mk(sy, 10, 15), to: mk(sy, 12, 7) } : Q.P[0] || null, all = (X.items || []).filter(x => x.status !== 'out' && x.status !== 'none' && fit({ carrier: x.carrier, family: x.line }) && (!p || inP(x.written, p))), when = h('season') ? ` in AEP ${sy}` : p ? ' ' + p.label : '';
      const base = { view: 'apps', note: 'Applications you keep on Applications, matched with your statements.' }, all2 = { ...both, period: true }; if (!all.length) return done({ ...base, kind: 'apps', value: null, head: 'None kept', line: `No ${who ? who + ' ' : ''}application written${when} is on Applications yet`, note: 'Add the ones you write there, and it says which were paid.' }, all2);
      if (!h('late')) { const n = all.filter(x => x.paid > 0).length; return done({ ...base, kind: 'apps', value: n, head: `${n} of ${all.length} paid`, line: `${who ? who + ' a' : 'A'}pplications written${when}`, rows: all.filter(x => !(x.paid > 0)).slice(0, 8).map(x => ({ l: x.name, v: x.status === 'late' ? `${count(x.days_late, 'day')} late` : 'due by ' + short(x.due) })) }, all2); }
      const l = all.filter(x => x.status === 'late' || x.status === 'waiting').sort((a, b) => (a.status === b.status ? (a.due < b.due ? -1 : 1) : a.status === 'late' ? -1 : 1)), k = l.filter(x => x.status === 'late').length;
      return done({ ...base, kind: 'apps', value: l.length, head: l.length ? count(l.length, 'application') : 'None', line: l.length ? `Not paid yet${when}: ${k ? `${k} late` : 'none late'}${l.length > k ? `, ${l.length - k} still in their usual time` : ''}` : `Every ${who ? who + ' ' : ''}application written${when} was paid`, rows: l.slice(0, 8).map(x => ({ l: `${x.name}, ${x.carrier}`, v: x.status === 'late' ? `${count(x.days_late, 'day')} late` : 'due by ' + short(x.due) })) }, all2);
    }
    if (h('oldest')) {
      use('oldest', 'who', 'client', 'policy', 'have', 'active'); if (Q.P.length) return null; const l = policiesOf(C).filter(x => live(x) && x.first_written && fit(x)).sort((a, b) => (a.first_written < b.first_written ? -1 : a.first_written > b.first_written ? 1 : 0)); if (!l.length) return null;
      const seen = new Set(), top = l.filter(x => !seen.has(x.client) && seen.add(x.client)), same = top.filter(x => x.first_written === l[0].first_written).length;
      return done({ kind: 'oldest', value: l[0].first_written, head: same > 1 ? count(same, 'client') : nameOf(l[0].client), line: `With you since ${long(l[0].first_written)}, the longest${who ? ' with ' + who : ''} on your statements`, rows: top.slice(0, 8).map(x => ({ l: nameOf(x.client), v: short(x.first_written) + ', ' + x.first_written.slice(0, 4), client: x.client })), note: soldBefore(C).length || policiesOf(C).some(x => x.before) ? 'Some were sold before your first statement, so their day is not known.' : `Your statements start ${long(C.first)}.`, view: 'clients' }, both);
    }
    if (h('refer')) {
      use('refer', 'who', 'client', 'many', 'much', 'have', 'pay', 'best', 'newcli', 'worth'); const X = D.referrals, T = X && X.totals; if (!T || of || Q.P.length > 1 || Q.P.length && !(Q.P[0].unit === 'year' && Q.P[0].year === T.year)) return null;
      const top = (X.referrers || []).filter(x => x.referred && x.referred.length).slice().sort((a, b) => b.referred.length - a.referred.length || b.net - a.net), rows = top.slice(0, 7).map(x => ({ l: nameOf(x.by ? x.by.name : x.name), v: count(x.referred.length, 'client') }));
      if (h('who') && !h('many') && (h('best') || h('client')) && top.length) return done({ kind: 'referrer', value: top[0].referred.length, head: rows[0].l, line: `Sent you the most: ${rows[0].v}`, rows: rows.slice(1), view: 'referrals' });
      if (Q.P.length) return h('pay') ? null : done({ kind: 'referred', value: T.new_referred_year, head: count(T.new_referred_year, 'client'), line: `New ${Q.P[0].label} and referred to you, of ${T.new_clients_year} new`, rows, view: 'referrals' }, { period: true });
      if (h('pay') || h('worth')) return done({ kind: 'referred', value: T.net, head: money(T.net), line: `Take-home pay from ${count(T.referred, 'referred client')}, all time`, rows, view: 'referrals' });
      return done({ kind: 'referred', value: T.referred, head: count(T.referred, 'client'), line: `Referred to you by ${count(T.referrers, 'person', 'people')}, all time`, rows, view: 'referrals' });
    }
    if (h('residual') && h('lapse') && h('much') && !h('who') && !h('client') && !h('policy') && !h('cb') && !h('versus') && !h('pay')) {
      use('residual', 'lapse', 'much'); const y = Q.P.length ? Q.P[0].year : +C.last.slice(0, 4), x = ((D.lapses && D.lapses.by_year) || []).find(z => z.year === y); if (of || Q.P.length > 1 || Q.P.length && Q.P[0].unit !== 'year' || !x) return null;
      return done({ kind: 'lostresidual', value: x.residual_year, head: money(x.residual_year), line: `Residuals a year, gone with ${count(x.policies, 'policy', 'policies')} that ended in ${y}`, rows: [{ l: 'Charged back with them', v: money(-x.clawed) }], note: 'Clients who moved to a new plan with you are not counted.', view: 'retention' }, { period: true });
    }
    // residual or new business: which is more
    if (h('residual') && h('adv') && !of && Q.P.length < 2 && !h('cb') && !h('who') && !h('many')) {
      use('residual', 'adv', 'pay', 'versus', 'much', 'best', 'which', 'what', 'source'); const y1 = +C.last.slice(0, 4), q = Q.P[0] || { from: mk(y1, 1, 1), to: mk(y1, 12, 31), label: y1 === +today.slice(0, 4) ? 'this year so far' : `in ${y1}` }; if (!nStatements(C, q)) return null;
      const a = amount(C, 'adv', q, f), b = amount(C, 'residual', q, f); return done({ kind: 'mix', value: round2(Math.abs(a - b)), head: a > b ? 'New business' : 'Residuals', line: `${money(Math.abs(a - b))} more ${q.label}`, rows: [{ l: 'New business', v: money(a) }, { l: 'Residuals', v: money(b) }], note: 'Before chargebacks.', view: 'overview' }, { period: true });
    }
    // what a carrier pays you, line by line
    if ((h('rate') || h('adv') && f.groups.length === 1 && / (?:does|do|will) .* pay /.test(text)) && h('pay') && f.carriers.length === 1 && !Q.P.length && !h('part') && !h('versus') && !h('best') && !h('worst') && !h('cb')) {
      use('rate', 'pay', 'much', 'adv', 'residual', 'have', 'policy'); const l = ((D.rates && D.rates.lines) || []).filter(fit), row = x => ['new', 'renewal'].filter(k => x[k] && !(k === 'new' ? h('residual') : h('adv'))).map(k => ({ l: `${SHORT[x.family] || x.family}, ${k === 'new' ? 'new' : 'renewal'}`, v: rateOf(x[k].basis, x[k].rate) + (x[k].basis === 'usd' ? (k === 'new' ? ' a policy' : x[k].every ? ' ' + x[k].every : ' a payment') : ' of premium') })), rows = l.flatMap(row); if (!rows.length) return null;
      return done({ kind: 'rates', value: rows.length, head: rows[0].v, line: `${f.carriers[0]} on ${rows[0].l}`, rows: rows.slice(1, 9), note: 'Worked out from your statements.', view: 'rates' }, both);
    }
    // which carrier keeps its clients, and which loses them
    if ((h('retain') || h('lapse')) && h('carrier') && (h('best') || h('worst') || / (?:longest|keeps?) /.test(text)) && !of && !Q.P.length && !h('pay') && !h('cb') && !h('write')) {
      use('retain', 'lapse', 'carrier', 'best', 'worst', 'client', 'policy', 'who'); const down = h('lapse') !== h('worst'), l = ((D.scorecard && D.scorecard.carriers) || []).map(c => ({ c: c.carrier, s: c.marks && c.marks.stay })).filter(x => x.s && /\d/.test(x.s.value || '')).map(x => ({ ...x, n: parseFloat(x.s.value) })).sort((a, b) => (down ? a.n - b.n : b.n - a.n)); if (l.length < 2) return null;
      return done({ kind: 'keeps', value: l[0].c, head: l[0].c, line: `${down ? 'Loses the most: only ' : ''}${l[0].s.value} of its policies still pay you${down ? '' : ', the most of any carrier'}`, rows: l.map(x => ({ l: x.c, v: x.s.value })), note: 'A client who moved to a new plan with you is not counted as lost.', view: 'scorecard' });
    }
    return undefined;
  }
  function onePage(Q, done, use, none, noteOf) {
    const { C, D, has, f, today, text } = Q, h = k => has.has(k), p = Q.P[0], ok = { period: true }, ty = +today.slice(0, 4), filtered = f.carriers.length || f.families.length;
    const rows = (...l) => l.filter(Boolean).map(([a, b]) => ({ l: a, v: b })), all = { carriers: [], families: [] }, yearP = !Q.P.length || (Q.P.length === 1 && p.unit === 'year');
    const inYear = y => ({ from: mk(y, 1, 1), to: mk(y, 12, 31) });
    // a year without a statement yet is the newest one that has some, unless it was named
    const curY = +C.last.slice(0, 4), y = p ? p.year : curY, said = v => (v === ty ? 'this year' : `in ${v}`);

    if (h('trueup')) {   // the other half of a first Medicare Advantage plan: late, on its way, or not known yet
      use('trueup', 'who', 'many', 'client', 'todo', 'next', 'when', 'owed', 'late'); const V = D.trueups, T = V && V.totals; if (!T || Q.P.length || f.families.length) return null;
      const l = V.items.filter(x => !f.carriers.length || f.carriers.includes(x.carrier)), at = k => l.filter(x => x.status === k), total = z => round2(sum(z, x => x.more)), late = at('late'), ask = at('ask'), wait = at('wait'), due = late.concat(wait);
      return done({ kind: 'trueup', value: due.length, head: due.length ? count(due.length, 'true-up', 'true-ups') : 'None', line: due.length ? `Still to come: ${money(total(due))}${late.length ? `, ${late.length} of them late` : ''}` : ask.length ? 'None known to be due. Say on Pay rates which ones were first plans' : 'Due now',
        rows: due.slice(0, 8).map(x => ({ l: nameOf(x.client), v: money(x.more), client: x.client })).concat(ask.length ? [{ l: 'Not known yet', v: N0.format(ask.length) }] : []), view: 'rates' }, { carrier: true });
    }
    if (h('scope')) {   // who needs one signed, how many are on file, whose runs out
      use('scope', 'who', 'many', 'client', 'todo', 'next', 'without', 'active', 'expire', 'when'); const V = D.soa, T = V && V.totals; if (!T || Q.P.length || filtered || h('when') && !h('expire')) return null;
      if (h('expire')) { const l = V.items.filter(x => x.status === 'soon' && !x.old); return done({ kind: 'scope', value: T.soon, head: count(T.soon, 'person', 'people'), line: T.soon ? 'With a scope that runs out soon' : 'Nobody’s scope runs out soon', rows: l.slice(0, 8).map(x => ({ l: x.name, v: 'until ' + short(x.through), client: x.client || null })), view: 'soa' }); }
      if (h('many') && !h('todo') && !h('without') && !/ need(?:s|ed)? /.test(text)) return done({ kind: 'scope', value: T.good, head: count(T.good, 'person', 'people'), line: 'With a scope that is good now', rows: rows(['On file', N0.format(T.on_file)], T.need ? ['Need one', N0.format(T.need)] : null), view: 'soa' });
      return done({ kind: 'scope', value: T.need, head: T.need ? count(T.need, 'person', 'people') : 'Nobody', line: 'Coming up, with no scope that covers it', rows: V.needs.slice(0, 8).map(x => ({ l: x.name, v: x.date ? short(x.date) : 'no date yet', client: x.client || null })), note: 'From your reviews, prospects and Turning 65 appointments.', view: 'soa' });
    }
    if (h('trip')) {
      use('trip', 'many', 'much', 'reach', 'have', 'need', 'goal', 'project', 'versus', 'next', 'days', 'pay', 'write', 'adv'); const V = D.convention; if (!V || Q.P.length || filtered || h('pay') || h('write') && !h('many') && !/ need /.test(text)) return null;
      const mine = Math.round(V.personal_points != null ? V.personal_points : V.points || 0), both = Math.round(V.combined_points != null ? V.combined_points : mine + (V.downline_points || 0)), L = (V.levels || []).find(x => x.level === V.level), goal = L && (L.personal || L.downline), have = L && !L.personal ? both : mine, left = goal ? Math.max(0, Math.round(goal - have)) : null;
      const more = rows(L ? [`Level ${L.level} needs`, `${N0.format(goal)} points`] : null, left ? ['To go', `${N0.format(left)} points`] : null, V.apps_needed ? ['Policies that count', `${N0.format(V.apps)}, ${V.apps_needed} needed`] : null, V.days_left > 0 ? ['Time left to write', count(V.days_left, 'day')] : null);
      if ((h('reach') || h('project') || h('versus') || h('goal') || / (?:need|going on|go on|get on|make) /.test(text)) && goal) return done({ kind: 'trip', value: left, head: left ? `${N0.format(left)} points to go` : 'Enough points', line: `${N0.format(have)} of the ${N0.format(goal)} points level ${L.level} asks for`, rows: more, note: 'The other rules are on Convention.', view: 'convention' });
      return done({ kind: 'trip', value: have, head: `${N0.format(have)} points`, line: `Counted for the ${V.window && V.window.end ? V.window.end.slice(0, 4) + ' ' : ''}convention so far`, rows: more, note: goal ? '' : 'Pick your level on Convention to see how many you need.', view: 'convention' });
    }
    if (h('goal')) {
      use('goal', 'reach', 'project', 'much', 'versus', 'need', 'pay', 'month', 'year', 'late', 'have', 'days'); if (h('by') || h('avg') || h('week') || h('month') || / policies | apps? | sales? /.test(text)) { use('by', 'avg', 'week', 'write', 'policy', 'many'); } else if (h('days')) return null; if (!yearP || filtered || h('days')) return null;
      const G = (D.goals && D.goals.config) || {}, gy = p ? p.year : +(G[ty] || {}).net > 0 ? ty : (D.goals && D.goals.current_year) || curY, goal = +(G[gy] || {}).net || 0, got = amount(C, 'net', inYear(gy), all), pr = D.projections || {};
      if (!goal) return done({ kind: 'goal', value: null, head: 'No goal set', line: `Set one for ${p ? gy : Math.max(gy, ty)} on Goals and ask again`, rows: rows([!p && gy < ty ? `Take-home pay in ${gy}` : 'Take-home pay so far', money(got)]), view: 'goals' }, ok);
      const left = round2(goal - got), over = gy < ty, end = !over && pr.current_year === gy && pr.net_annual > 0 ? pr.net_annual : null, pct = round0(got / goal * 100), fresh = gy === ty && !C.S.some(x => inP(x.date, inYear(gy)));   // fresh: this year, before its first statement
      const R = rows(['Goal', money(goal)], ['So far', `${money(got)}, ${pct}%`], left > 0 ? [over ? 'Short by' : 'To go', money(left)] : ['Over it by', money(-left)], end && left > 0 ? ['Heading for', about(end)] : null), base = { kind: 'goal', rows: R, note: `Your newest statement is ${long(C.last)}.`, view: 'goals' };
      if (left <= 0) return done({ ...base, value: left, head: 'Goal met', line: `${money(got)} against a goal of ${money(goal)} for ${gy}` }, ok);
      const track = /\b(?:on (?:track|pace)|ahead|behind|going to|will i|project)/.test(text);
      if (over && (track || h('reach') || h('versus') || h('much') || h('week') || h('month') || h('many'))) return done({ ...base, value: left, head: `${pct}% of it`, line: `${money(got)} against a goal of ${money(goal)} for ${gy}` }, ok);
      if (h('week') || h('month') || h('many') && (h('write') || h('policy'))) {   // what it takes from here, the same pace Goals says
        const wks = Math.max(0, (ms(mk(gy + 1, 1, 1)) - ms(today) - DAY) / (7 * DAY)); const per = fresh ? goal / 52 : left / Math.max(1, wks), y1 = C.S.filter(x => inP(x.date, inYear(gy))), n = sum(y1, x => x.enrollments || 0), each = n ? sum(y1, x => x.advances || 0) / n : 0;
        if (h('week') || h('month')) return done({ ...base, value: round2(per), head: `${money(per)} a week`, line: `To reach your ${gy} goal of ${money(goal)}`, rows: fresh ? R : R.concat(rows(['Weeks left', N0.format(Math.max(1, Math.round(wks)))])) }, ok);
        if (!(each > 0)) return null; const need = Math.ceil(left / each); return done({ ...base, value: need, head: count(need, 'application'), line: `At ${money(each)} of new business each, to reach your ${gy} goal of ${money(goal)}`, rows: R, note: 'If nothing but new business filled the gap. ' + base.note }, ok);
      }
      if (track) { if (fresh) return done({ ...base, value: null, head: 'Too early to say', line: `Your first ${gy} statement isn\u2019t in yet. The goal is ${money(goal)}` }, ok); if (!end) return null; return done({ ...base, value: round2(end - goal), head: end >= goal ? 'Yes, on track' : 'Not at this pace', line: `Heading for ${about(end).toLowerCase()} against a goal of ${money(goal)} for ${gy}` }, ok); }
      if (h('reach') || h('versus') || h('much')) return done({ ...base, value: left, head: `${money(left)} to go`, line: `To reach your ${gy} goal of ${money(goal)}` }, ok);
      return done({ ...base, value: goal, head: money(goal), line: `Your goal for ${gy}, in take-home pay` }, ok);
    }
    if (h('nest')) {   // what a SEP-IRA or a Solo 401(k) still takes, and what that takes off the tax
      use('nest', 'much', 'many', 'when', 'tax', 'aside', 'pay', 'by', 'late', 'year', 'have', 'versus'); if (!yearP || filtered || !Q.put) return null; const X = Q.put(p ? p.year : null); if (!X) return null; const w = X.ways.find(v => / 401/.test(text) ? v.k === 'solo' : / sepira /.test(text) && v.k === 'sep') || X.ways[0];
      return done({ kind: 'nest', value: h('when') ? X.due : w.most, head: h('when') ? long(X.due) : `Up to ${money(w.most)}`, line: h('when') ? `The day for a ${w.n} for ${X.year}: up to ${money(w.most)}, about ${money(w.save)} less tax` : `Into a ${w.n} for ${X.year}, by ${long(X.due)}. About ${money(w.save)} less tax`, rows: rows(...X.ways.filter(v => v !== w).map(v => [v.n, `up to ${money(v.most)}`]), X.put > 0 ? ['In your estimate now', money(X.put)] : null), note: w.d, view: 'taxes' }, ok);
    }
    if (h('aftertax')) {   // what is left of a year's pay when its costs and its tax are paid
      use('aftertax', 'lapse', 'much', 'pay', 'year', 'have', 'profit', 'spend', 'project'); const X = Q.tax && yearP ? Q.tax(p ? p.year : null) : null, O = costsOf(); if (!X || filtered || h('project')) return null;
      const net = amount(C, 'net', inYear(X.year), all), cost = O ? O.together(((D.expenses && D.expenses.config) || {})[X.year] || {}, ((D.costs || {}).years || {})[X.year] || null).total : 0, v = round2(net - cost - X.total); if (X.year >= ty) return null;
      return done({ kind: 'aftertax', value: v, head: about(v), line: `Left of ${X.year} after your costs and tax`, rows: rows(['Take-home pay', money(net)], cost ? ['Costs', money(-cost)] : null, ['Estimated tax', about(-X.total)]), note: cost ? 'Your tax is an estimate, by what is typed on Taxes.' : 'No costs are kept for that year, so none came off. Your tax is an estimate, by what is typed on Taxes.', view: 'taxes' }, ok);
    }
    if (h('tax') || h('aside')) {
      if (/ tax percent of profit /.test(text)) { use('tax', 'rate', 'profit', 'what', 'year'); const X = Q.tax && !Q.P.length ? Q.tax(null) : null; if (!X || X.rate == null) return null; return done({ kind: 'tax', value: X.rate, head: `${X.rate}%`, line: `Of your ${X.year} profit goes to tax, about`, rows: rows(['Estimated tax', about(X.total)]), note: 'Federal, self-employment and state, by what is typed on Taxes.', view: 'taxes' }, ok); }
      use('tax', 'aside', 'much', 'need', 'late', 'pay', 'when', 'next', 'todo', 'year', 'project', 'have', 'by', 'rate', 'last', 'owed', 'many'); const due1 = Q.P.length === 1 && p.unit === 'month' && Q.tax && !h('aside') ? Q.tax(null) : null, m1 = ahead(p, today);
      if (due1 && due1.next && !filtered && due1.next.due >= m1.from && due1.next.due <= m1.to) return done({ kind: 'tax', value: due1.next.amount, head: money(due1.next.amount), line: `Due ${long(due1.next.due)}${due1.next.covers ? ` for ${due1.next.covers}` : ''}`, rows: rows([`Estimated tax for ${due1.year}`, about(due1.total)]), note: 'An estimate from your statements and what you entered on Taxes.', view: 'taxes' }, ok);
      if (!yearP || filtered || !Q.tax || h('last') || h('many')) return null;
      const X = Q.tax(p ? p.year : null); if (!X || !(X.total >= 0)) return null;
      const nx = X.next, R = rows([`Estimated tax for ${X.year}`, about(X.total)], ['Set aside', `${X.aside}% of each check`], nx ? ['Next payment', `${money(nx.amount)} by ${short(nx.due)}`] : null, X.paid > 0 ? [`Marked as paid for ${X.year}`, money(X.paid)] : null), base = { kind: 'tax', note: (nx && nx.catchup > 0 ? `The next payment has ${money(nx.catchup)} in it from earlier ones that aren't marked as paid. ` : '') + 'An estimate from your statements and what you entered on Taxes.', view: 'taxes' }, but = l => R.filter(r => r.l !== l);
      if (/ (?:did|have) (?:i|we) (?:already )?(?:paid|pay) /.test(text) || / much (?:tax|taxes) (?:did|have) /.test(text)) return done({ ...base, value: X.paid || 0, head: money(X.paid || 0), line: `Marked as paid toward your ${X.year} taxes`, rows: R.filter(r => !/^Marked/.test(r.l)) }, ok);
      if (/ have (?:i|we) (?:already )?set aside /.test(text)) return done({ ...base, value: X.saved || 0, head: X.saved > 0 ? money(X.saved) : 'Nothing noted yet', line: X.saved > 0 ? `Saved for your ${X.year} taxes, as you noted it on Taxes` : `Put what you have saved for ${X.year} on Taxes and ask again`, rows: R }, ok);
      if (h('aside') || h('rate')) return done({ ...base, value: X.aside, head: `${X.aside}%`, line: 'Of every commission check, set aside for taxes', rows: but('Set aside') }, ok);
      if (h('when') || h('next') || h('todo')) return done(nx ? { ...base, value: nx.due, head: long(nx.due), line: `Your next tax payment: ${money(nx.amount)}${nx.covers ? ` for ${nx.covers}` : ''}`, rows: but('Next payment') } : { ...base, value: null, head: 'None due', line: 'No tax payment is waiting right now', rows: R }, ok);
      return done({ ...base, value: X.total, head: about(X.total), line: `Estimated tax for ${X.year}`, rows: R.slice(1) }, ok);
    }
    if (h('season')) return seasonAnswer(Q, done, use, rows);
    if (h('why') && f.carriers.length === 1 && / not /.test(text) && !h('cb')) {
      use('why', 'pay', 'late', 'residual', 'month'); const c = ((D.paycal && D.paycal.carriers) || []).find(x => x.carrier === f.carriers[0]); if (!c || f.families.length || Q.P.length && !(Q.P.length === 1 && p.unit === 'month' && p.to >= C.last)) return null;
      return done({ kind: 'whynot', value: c.status, head: c.status === 'late' ? 'It is late' : 'It is not late', line: `${c.carrier} pays ${c.when.charAt(0).toLowerCase() + c.when.slice(1)}`, rows: rows(['Last paid', `${money(c.last_paid.amount)} on ${short(c.last_paid.date)}`], ['Usually', money(c.usual)]), note: `Your newest statement is ${long(C.last)}.`, view: 'paycal' }, { period: true, carrier: true });
    }
    if (h('focus')) {
      use('focus', 'need', 'versus'); const l = (D.insights && D.insights.focus) || []; if (!l.length || Q.P.length || filtered) return null;
      return done({ kind: 'focus', value: l[0].title, head: l[0].title, line: l[0].body, rows: l.slice(1, 5).map(x => ({ l: x.title, v: '' })), note: 'Insights says more about each.', view: 'insights' });
    }
    if (h('first') && (h('write') || h('client') || h('policy')) && !h('pay') && !h('statement')) {   // my first sale, my first client
      use('first', 'write', 'policy', 'when', 'client', 'who'); const of = [f.carrierName, f.familyName].filter(Boolean).join(' '); if (Q.P.some(q => q.unit !== 'all') || Q.P.length > 1) return null; const l = written(C, { from: '0000-01-01', to: '9999-12-31' }, Q.f).sort((a, b) => (a.first_written < b.first_written ? -1 : 1)), d = l.length && l[0].first_written; if (!d) return null; const on = l.filter(x => x.first_written === d), who = new Set(on.map(x => x.client));
      return done({ kind: 'firstsale', value: d, head: long(d), line: `The first ${of ? of + ' ' : ''}policy you wrote, on file`, rows: rows(who.size === 1 ? ['Client', nameOf(on[0].client)] : ['Clients who started with it', N0.format(who.size)], ['Policies since', N0.format(l.length - on.length)]), note: 'By the first statement that paid on it.', view: 'policies' }, { period: true, carrier: true, family: true });
    }
    if (h('first') || h('began')) {
      use('first', 'began', 'statement', 'when', 'pay', 'tenure'); if (Q.P.length || filtered || !(h('statement') || h('pay') || h('began'))) return null;
      return done({ kind: 'first', value: C.first, head: long(C.first), line: 'Your first statement on file', rows: rows(['Take-home pay on it', money(amount(C, 'net', { from: C.first, to: C.first }, all))], ['Statements since', N0.format(nStatements(C, { from: '0000-01-01', to: '9999-12-31' }) - 1)]), view: 'month' });
    }
    if (h('multi')) {
      use('multi', 'who', 'many', 'client', 'policy', 'have', 'active'); if (Q.P.length || filtered || !h('policy')) return null; const mm = / (more than|over|at least) (\w+) /.exec(text) || / ()(\w+) or more /.exec(text), num = mm ? NUM[mm[2]] || +mm[2] || 1 : 1, over = mm && /^(?:more than|over)$/.test(mm[1]) ? num : mm ? num - 1 : 1;
      const l = C.list.map(c => ({ c, n: (c.detail || []).filter(d => live(d)).length })).filter(x => x.n > over).sort((a, b) => b.n - a.n);
      return done({ kind: 'multi', value: l.length, head: count(l.length, 'client'), line: `With ${over === 1 ? 'more than one active policy' : `${over + 1} or more active policies`} from you`, rows: l.slice(0, 8).map(x => ({ l: nameOf(x.c.client), v: count(x.n, 'policy', 'policies'), client: x.c.client })), note: 'Active means it still pays a residual.', view: 'clients' });
    }
    if (h('why')) {
      use('why', 'versus', 'worst', 'best', 'pay', 'lapse', 'last', 'month', 'cb', 'much', 'client'); if (filtered || h('cb') || h('client') || Q.P.length > 2 || Q.P.some(x => x.unit !== 'month')) return null;
      const X = D.changes || {}, key = Q.P.length ? Q.P.map(x => x.from.slice(0, 7)).sort().pop() : X.default_key, m = (X.months || []).find(x => x.key === key); if (!m) return p && p.from > C.last ? done(none(p), { period: true, two: true }) : null;
      if (Q.P.length === 2 && !Q.P.some(x => x.from.slice(0, 7) === m.prev_key)) return null;
      const H = Q.headline ? Q.headline(m) : null, d = m.delta, facts = (H && H.facts) || [], name = k => MONTH[+k.slice(5) - 1];
      return done({ kind: 'why', key, value: d, head: Math.abs(d) < 1 ? 'About the same' : `${d > 0 ? 'Up' : 'Down'} ${money(Math.abs(d))}`, line: `${name(m.key)}${m.partial ? ' so far' : ''} against ${m.partial ? 'the same part of ' : ''}${name(m.prev_key)}${facts.length ? ': ' + facts.join(', ') : ''}`,
        rows: (m.parts || []).filter(x => Math.abs(x.delta) >= 0.005).map(x => ({ l: x.label, v: (x.delta > 0 ? '+' : '') + money(x.delta) })), note: `${money(m.net)} after ${money(m.prev_net)}. What changed on Home has the policies behind it.`, view: 'overview' }, { period: true, two: true });
    }
    if (h('owed')) {
      use('owed', 'much', 'pay', 'late', 'residual', 'carrier', 'who', 'adv', 'have'); const K = D.carrier_check; if (!K || !K.total || Q.P.length || f.families.length || h('adv')) return null;
      const cs = (K.carriers || []).filter(x => !f.carriers.length || f.carriers.includes(x.carrier)), v = round2(sum(cs, x => x.gap)), n = sum(cs, x => x.count);
      const more = !f.carriers.length && Q.owed ? Q.owed() || [] : []; if (more.length > 1) { const T = sum(more, x => x.worth); return done({ kind: 'owed', value: round2(T), head: money(T), line: 'Paid short, late or missed, as Grow adds it up', rows: more.map(x => ({ l: x.title, v: money(x.worth) })), note: `Your newest statement is ${long(C.last)}.`, view: 'grow' }); }
      return done({ kind: 'owed', value: v, head: n ? money(v) : 'Nothing', line: n ? `Missing or short on ${count(n, 'policy', 'policies')}, going by what each one usually pays` : 'Every policy paid what it usually pays', rows: cs.slice(0, 8).map(x => ({ l: x.carrier, v: money(x.gap) })), note: `Your newest statement is ${long(C.last)}.`, view: 'check' }, { carrier: true });
    }
    if (h('dispute')) {
      use('dispute', 'many', 'active', 'have', 'much', 'starts', 'won', 'pay'); const X = D.disputes && D.disputes.totals; if (!X || Q.P.length || filtered || h('pay')) return null;
      if (h('won')) return done({ kind: 'recovered', value: X.recovered || 0, head: money(X.recovered || 0), line: 'Won back from disputes, all time', rows: rows(['Paid in full', N0.format(X.paid || 0)], ['Paid in part', N0.format(X.partial || 0)], ['Turned down', N0.format(X.denied || 0)], X.open ? ['Still open', `${X.open}, ${money(X.open_amount)}`] : null), view: 'disputes' });
      if (h('much') && X.open) return done({ kind: 'disputed', value: X.open_amount, head: money(X.open_amount), line: `Asked for in ${count(X.open, 'open dispute')}`, rows: rows(X.recovered ? ['Won back so far', money(X.recovered)] : null), view: 'disputes' });
      return done({ kind: 'disputes', value: X.open, head: X.open ? count(X.open, 'open dispute') : 'None open', line: X.open ? `${money(X.open_amount)} you asked carriers to put right` : X.count ? 'Every dispute you sent is settled' : 'You have not sent a carrier a dispute from here yet', rows: rows(X.waiting ? ['Waiting for an answer', N0.format(X.waiting)] : null, X.chase ? ['Time to ask again', N0.format(X.chase)] : null, X.recovered ? ['Won back so far', money(X.recovered)] : null), view: 'disputes' });
    }
    if (h('review')) {
      use('review', 'many', 'who', 'client', 'need', 'lapse', 'have', 'list', 'next', 'todo'); const X = D.reviews, T2 = X && X.totals; if (!T2 || Q.P.length || filtered) return null;
      const did = / (?:did|done|have i (?:done|finished)|reviewed|finished) /.test(text) && !h('lapse') && !/ not /.test(text), todo = X.clients.filter(c => c.status === 'todo' || c.status === 'callback' || c.status === 'tried' || c.status === 'booked');
      if (did) return done({ kind: 'reviews', value: T2.reviewed, head: count(T2.reviewed, 'review'), line: `Done, of ${count(T2.clients, 'client')}`, rows: rows(['Still to do', N0.format(T2.open)]), view: 'reviews' });
      return done({ kind: 'reviews', value: T2.open, head: count(T2.open, 'client'), line: `Still to review${T2.target && T2.open ? ` ${T2.target.label}${T2.per_week ? `, about ${T2.per_week} a week` : ''}` : ''}`, rows: todo.slice(0, 8).map(c => ({ l: nameOf(c.client), v: `${money(c.residual_year)} a year`, client: c.client })), note: `${N0.format(T2.reviewed)} of ${N0.format(T2.clients)} done.`, view: 'reviews' });
    }
    if (h('profit')) {
      use('profit', 'much', 'pay', 'year', 'spend'); const X = costsOf(); if (!X || !yearP || filtered) return null; if (p && !nStatements(C, p)) return done(none(p), ok);
      const net = amount(C, 'net', inYear(y), all), cost = X.together(((D.expenses && D.expenses.config) || {})[y] || {}, ((D.costs || {}).years || {})[y] || null).total;
      return done({ kind: 'profit', value: round2(net - cost), head: money(net - cost), line: `Left after your costs ${said(y)}${y === ty ? ' so far' : ''}`, rows: rows(['Take-home pay', money(net)], ['Costs', money(-cost)]), note: cost ? 'Before taxes.' : 'Before taxes. No costs are kept for that year yet, so nothing came off.', view: 'expenses' }, ok);
    }
    if (h('team')) {
      use('team', 'much', 'many', 'pay', 'who', 'best', 'residual', 'year', 'have', 'client', 'by'); const X = D.downline; if (!X || !yearP && p.unit !== 'all' || filtered || h('residual') || h('by')) return null;
      const A = X.agents || []; if (!A.length) return done({ kind: 'downline', value: 0, head: 'No downline', line: 'No agent under you is on your statements', view: 'downline' }, ok);
      if (h('many') && !h('pay')) return done({ kind: 'downline', value: A.length, head: count(A.length, 'agent'), line: 'In your downline on your statements', rows: A.slice(0, 8).map(a => ({ l: a.name, v: money(a.total) })), view: 'downline' }, ok);
      const ever = p && p.unit === 'all', of = a => (ever ? a.total : a[y] || 0), l = A.filter(a => of(a)).sort((a, b) => of(b) - of(a)), v = round2(sum(l, of));
      if (h('best') && l.length) return done({ kind: 'downline', value: of(l[0]), head: l[0].name, line: `Brought you the most ${ever ? 'of all time' : said(y)}: ${money(of(l[0]))}`, rows: l.slice(0, 8).map(a => ({ l: a.name, v: money(of(a)) })), view: 'downline' }, ok);
      return done({ kind: 'downline', value: v, head: money(v), line: `Overrides from your downline ${ever ? 'of all time' : said(y) + (y === ty ? ' so far' : '')}`, rows: l.length > 1 ? l.slice(0, 8).map(a => ({ l: a.name, v: money(of(a)) })) : rows(['Of all time', money(X.totals && X.totals.net)]), note: noteOf(ever ? p : inYear(y)), view: 'downline' }, ok);
    }
    if (h('ready') || h('expire')) {
      use('ready', 'k:eo', 'expire', 'when', 'need', 'todo', 'have', 'who', 'carrier', 'many', 'next', 'write', 'starts', 'todo'); const X = D.ready; if (!X || !X.ahip || Q.P.length || f.families.length || h('write') && !/ sell /.test(text)) return null;
      const say = s => (X.status_label || {})[s] || s, base = { kind: 'ready', view: 'ready' }, yr = X.plan_year;
      if (/ (?:licen[sc]\w*|e and o) /.test(text) || h('expire')) {
        const l = (X.dated || []).filter(x => (/ e and o /.test(text) ? x.kind === 'eo' : / licen[sc]/.test(text) ? x.kind === 'license' : true)); if (f.carriers.length) return null; const what = / e and o /.test(text) ? 'E&O cover' : 'license';
        if (!l.length) return done({ ...base, value: null, head: 'None added yet', line: `Add your ${what} with its date on Ready to Sell and ask again` });
        const n = l.find(x => x.expires && x.expires >= today) || l[0]; return done({ ...base, value: h('when') || h('expire') ? n.expires : l.length, head: (h('when') || h('expire')) && n.expires ? long(n.expires) : count(l.length, 'date') + ' kept', line: (h('when') || h('expire')) ? `${n.name} ${n.expires && n.expires < today ? 'expired' : 'expires'} then` : 'Licenses and covers with the day they run out', rows: l.slice(0, 8).map(x => ({ l: x.name, v: x.expires ? long(x.expires) : say(x.status) })) });
      }
      if (/ ahip /.test(text) && !f.carriers.length) return done({ ...base, value: X.ahip.status, head: X.ahip.status === 'done' ? `Done${X.ahip.done ? ', ' + long(X.ahip.done) : ''}` : 'Not marked done', line: `AHIP for ${yr} plans${X.ahip.status === 'late' ? `, needed by ${long(X.ready_by)}` : ''}`, rows: rows(['Carriers certified', `${X.totals.certified} of ${X.totals.carriers - X.totals.skipped}`]) });
      const l = X.carriers.filter(c => !f.carriers.length || f.carriers.includes(c.carrier)); if (f.carriers.length === 1) return done({ ...base, value: l.length ? l[0].status : null, head: l.length ? (l[0].status === 'done' ? 'Yes' : l[0].status === 'skipped' ? 'Not selling it' : 'Not marked done') : 'Not on the list', line: `${f.carrierName}, certified for ${yr}`, rows: l.length && l[0].done ? rows(['Done', long(l[0].done)]) : [] }, { carrier: true });
      if (f.carriers.length) return null; return done({ ...base, value: X.totals.certified, head: `${X.totals.certified} of ${X.totals.carriers - X.totals.skipped}`, line: `Carriers marked certified for ${yr}`, rows: l.map(c => ({ l: c.carrier, v: say(c.status) })) });
    }
    if (h('gone')) {
      use('gone', 'many', 'have', 'statement'); const l = D.review && D.review.gaps; if (!l || Q.P.length || filtered) return null;
      return done({ kind: 'gaps', value: l.length, head: l.length ? count(l.length, 'gap') : 'None missing', line: l.length ? 'Longer than usual between two statements' : 'Your statements come at an even pace, with no gap', rows: l.slice(0, 8).map(g => ({ l: `Between ${span(g.after, g.before).replace(' to ', ' and ')}`, v: count(g.days, 'day') })), note: `${count(nStatements(C, { from: '0000-01-01', to: '9999-12-31' }), 'statement')}, ${span(C.first, C.last)}.`, view: 'review' });
    }
    if (h('single')) {
      use('single', 'who', 'many', 'client', 'policy', 'have', 'active', 'carrier'); if (Q.P.length || filtered || h('carrier')) return null; const l = C.list.map(c => ({ c, on: (c.detail || []).filter(d => live(d)) })).filter(x => x.on.length === 1).sort((a, b) => b.c.residual - a.c.residual);
      return done({ kind: 'single', value: l.length, head: count(l.length, 'client'), line: 'With only one active policy from you', rows: l.slice(0, 8).map(x => ({ l: nameOf(x.c.client), v: `${SHORT[x.on[0].family] || x.on[0].family}, ${x.on[0].carrier}`, client: x.c.client })), note: 'Active means it still pays a residual.', view: 'clients' });
    }
    if (h('todo')) {
      use('todo', 'need', 'next', 'many', 'pay', 'week', 'month'); if (filtered || h('pay') || h('week') || h('month') || Q.P.length > 1) return null;
      const q = ahead(p, today) || { from: today, to: today, label: 'today' }; if (q.to < today) return null;
      const now = q.from <= today, l = ((D.agenda && D.agenda.items) || []).filter(x => x.task && x.date && x.date <= q.to && (now || x.date >= q.from)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), late = l.filter(x => x.date < today).length, due = l.filter(x => x.date >= today);
      return done({ kind: 'todo', value: l.length, head: l.length ? count(l.length, 'thing') : 'Nothing', line: `To do ${q.label.replace(' so far', '')}${late ? `, ${late === l.length ? (late === 1 ? 'left' : 'all left') : late + ' of them left'} from before today` : ''}`, rows: due.concat(l.filter(x => x.date < today)).slice(0, 8).map(x => ({ l: x.title, v: dayOf(x.date, today) })), view: 'agenda' }, ok);
    }
    return null;
  }
  // AEP (Oct 15 to Dec 7) and OEP (Jan 1 to Mar 31): when the next one is, or how one went
  function seasonAnswer(Q, done, use, rows) {
    const { C, D, has, f, today, text } = Q, h = k => has.has(k), ok = { period: true }, ty = +today.slice(0, 4), maOpen = / (?:medicare )?advantage open enrollment /.test(text) && f.familyName === 'Medicare Advantage', one = !maOpen && f.families.length === 1 ? f.families[0] : null; if (f.families.length > 1 && f.familyName !== 'Medicare' || f.carriers.length || Q.P.length > 1 || Q.P.length && Q.P[0].unit !== 'year') return null;
    const oep = maOpen || / oep /.test(text), K = oep ? 'OEP' : 'AEP', dates = y => (oep ? [mk(y, 1, 1), mk(y, 3, 31)] : [mk(y, 10, 15), mk(y, 12, 7)]), py = Q.P.length ? Q.P[0].year : null, left = { ...ok, family: true };
    if (one && !h('write') && !h('pay') && !h('adv') && !h('many')) return null;
    if (h('write') || h('pay') || h('adv') || h('doing') || (h('many') && (h('policy') || h('client')))) {
      use('season', 'write', 'pay', 'adv', 'many', 'much', 'policy', 'client', 'last', 'have', 'doing'); if (h('pay') && h('write') && !h('much')) return null;
      const l = ((D.seasons && D.seasons.list) || []).filter(x => x.kind === K && x.start <= today), x = py ? l.find(z => z.year === py) : h('last') && l[0] && l[0].end >= today ? l[1] : l[0]; if (!x || x.start > C.last) return done({ kind: 'season', value: null, head: 'Nothing yet', line: `No statement yet from ${K} ${x ? x.year : py || ''}`.trim(), note: `Your newest statement is ${long(C.last)}.`, view: 'season' }, left);
      const cash = h('pay') || h('adv') || h('much'), ppl = h('client') && !h('policy');
      if (one) { const b = (x.by_family || []).find(z => z.family === one) || { apps: 0, commission: 0 }; if (ppl) return null; return done({ kind: 'season', value: cash ? b.commission : b.apps, head: cash ? money(b.commission) : count(b.apps, 'policy', 'policies'), line: `${f.familyName}, ${cash ? 'new business' : 'written'} in ${x.label}, ${span(x.start, x.end)}`, rows: [{ l: 'All lines', v: cash ? money(x.commission) : N0.format(x.apps) }], note: `By the statements up to ${long(x.through || C.last)}.`, view: 'season' }, left); }
      return done({ kind: 'season', value: cash ? x.commission : ppl ? x.clients : x.apps, head: cash ? money(x.commission) : ppl ? count(x.clients, 'client') : count(x.apps, 'policy', 'policies'), line: `${cash ? 'New business' : 'Written'} in ${x.label}, ${span(x.start, x.end)}`, rows: (x.by_family || []).slice(0, 7).map(y => ({ l: y.family, v: cash ? money(y.commission) : N0.format(y.apps) })), note: `By the statements up to ${long(x.through || C.last)}.`, view: 'season' }, left);
    }
    use('season', 'when', 'days', 'many', 'tenure', 'starts', 'next', 'project', 'much', 'active', 'lapse'); if (h('project') || h('active')) return null;
    const y = py || (dates(ty)[1] >= today ? ty : ty + 1), [a, b] = dates(y), n = Math.round((ms(a) - ms(today)) / DAY), m = Math.round((ms(b) - ms(today)) / DAY), base = { kind: 'seasondates', view: 'season', rows: rows(['Opens', long(a)], ['Closes', long(b)]) }, full = oep ? 'Medicare Advantage open enrollment (OEP)' : 'Medicare open enrollment (AEP)';
    if (b < today) return done({ ...base, value: a, head: span(a, b), line: `${full}, over for ${y}` }, left);
    if (a <= today) return done({ ...base, value: b, head: 'Open now', line: `${full} closes ${long(b)}, ${m ? 'in ' + count(m, 'day') : 'today'}` }, left);
    const ends = / (?:ends?|closes?) /.test(text); return done({ ...base, value: h('days') || h('tenure') ? n : ends ? b : a, head: h('days') || h('tenure') ? count(n, 'day') : long(ends ? b : a), line: `${full} ${ends ? 'closes' : 'opens'} ${h('days') || h('tenure') ? long(a) : ends ? 'then' : n === 1 ? 'tomorrow' : `in ${count(n, 'day')}`}`.replace(/closes \w+ \d+, \d{4}$/, 'opens ' + long(a)) }, left);
  }

  // ---- the agent's own work: what it cost, the miles, the prospects and the appointments ----
  const todosOf = () => (typeof module === 'object' && module.exports ? require('./todos.js') : typeof window !== 'undefined' && window.Todos) || null;
  const costsOf = () => (typeof module === 'object' && module.exports ? require('./costs.js') : typeof window !== 'undefined' && window.Costs) || null;
  const dayOf = (iso, today) => (iso === today ? 'Today' : iso === addDays(today, 1) ? 'Tomorrow' : iso === addDays(today, -1) ? 'Yesterday' : (ms(iso) - ms(today)) / DAY > 0 && (ms(iso) - ms(today)) / DAY < 7 ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(ms(iso)).getUTCDay()] + ', ' + short(iso) : iso.slice(0, 4) === today.slice(0, 4) ? short(iso) : long(iso));
  function apptAnswer(Q, items, done, use, who) {
    const { D, has, today, now } = Q, h = k => has.has(k), p = ahead(Q.P[0], today), past = h('last') || !!p && p.to < today;
    if (past) return null;   // how the past ones went is on the Agenda, not here
    use('appt', 'many', 'when', 'who', 'next', 'client', 'day', 'have', 'lead', 'last');
    const hit = items.filter(t => t.appt && t.date >= (p ? p.from : today) && (!p || t.date <= p.to) && !(t.date === today && now && t.time && t.time < now)).sort((a, b) => (a.date + (a.time || '99') < b.date + (b.time || '99') ? -1 : 1));
    const at = t => dayOf(t.date, today) + (t.time_fmt ? ', ' + t.time_fmt : ''), place = t => (t.appt.where ? `At ${t.appt.where}` : t.appt.how_label || '');
    if ((h('when') || h('next')) && !h('many') && !p || who) {
      const t = hit[0]; if (!t) return done({ kind: 'appt', value: null, head: 'None', line: who ? `No appointment with ${who} coming up` : 'No appointments coming up', view: 'agenda' }, { client: true, period: true });
      return done({ kind: 'appt', value: t.date, head: at(t), line: t.title, rows: [{ l: 'Where', v: place(t) || 'Not set' }, { l: 'Confirmed', v: t.appt.sure ? 'Yes' : t.appt.asked ? 'Texted, no answer yet' : 'Not asked yet' }], view: 'agenda' }, { client: true, period: true });
    }
    return done({ kind: 'appts', value: hit.length, head: count(hit.length, 'appointment'), line: p ? cap(p.label.replace(' so far', '')) : 'Coming up', rows: hit.slice(0, 8).map(t => ({ l: t.name || t.title, v: at(t), client: t.client || undefined })), view: 'agenda' }, { period: true });
  }
  function ownWork(Q, done, use) {
    const { D, has, f, today } = Q, h = k => has.has(k), ok = { period: true };
    if (f.carriers.length || f.families.length || Q.P.length > 1 || h('versus') || h('avg') || h('worst')) return null;
    const cy = +today.slice(0, 4), p = Q.P[0] || { from: mk(cy, 1, 1), to: mk(cy, 12, 31), label: 'this year so far', unit: 'year', year: cy }, X = costsOf(), items = (D.costs && D.costs.items) || [], inIt = items.filter(x => inP(x.d, p)), typed = (D.expenses && D.expenses.config) || {};
    const kinds = [...has].filter(k => k.startsWith('k:')).map(k => k.slice(2));
    if (h('dial')) return dialAnswer(Q, done, use);
    if (h('appt')) return apptAnswer(Q, (D.todos && D.todos.items) || [], done, use);
    if (!Q.P.length && h('year')) use('year');
    if (p.from > today) return null;

    // what each source, and a sale, cost and paid back
    if (h('source') || h('lead') && (h('best') || h('spend') && h('by')) || h('spend') && h('write') && !kinds.length) {
      if (!X || kinds.length || h('miles') || h('deduct') || Q.P.length && p.unit !== 'year' && p.unit !== 'all') return null;
      const year = Q.P.length && p.unit === 'year' ? p.year : 0, S = X.perSource((D.prospects || {}).people, items, { year, typed }), T2 = S.total, tail = year ? `, of who came in in ${year}` : '';
      use('source', 'lead', 'best', 'pay', 'which', 'what', 'client', 'much', 'spend', 'by', 'write', 'have', 'who', 'policy', 'won', 'adv');
      if (h('spend') && !h('source') && !h('best')) {
        if (T2.each == null) return done({ kind: 'sale', value: null, head: 'Not known yet', line: T2.spent ? `No sale from a prospect yet${tail}` : 'No cost for leads or marketing is on a source yet', view: 'prospects' }, ok);
        return done({ kind: 'sale', value: T2.each, head: money(T2.each), line: `What a sale cost you${tail}`, rows: S.rows.filter(w => w.each != null).slice(0, 6).map(w => ({ l: w.label, v: money(w.each) })), note: `${money(T2.spent)} spent on sources, ${count(T2.won, 'sale')}.`, view: 'prospects' }, ok);
      }
      const won = S.rows.filter(w => w.paid > 0).sort((a, b) => b.paid - a.paid); if (!won.length) return done({ kind: 'source', value: null, head: 'Not known yet', line: `No prospect has paid on a statement yet${tail}`, rows: S.rows.slice(0, 6).map(w => ({ l: w.label, v: count(w.came, 'person', 'people') })), view: 'prospects' }, ok);
      return done({ kind: 'source', key: won[0].src, value: won[0].paid, head: won[0].label, line: `Brought in the most: ${money(won[0].paid)} from ${count(won[0].won, 'sale')}${tail}`, rows: won.slice(0, 6).map(w => ({ l: w.label, v: money(w.paid) + (w.spent ? ` for ${money(w.spent)}` : '') })), view: 'prospects' }, ok);
    }
    // nothing kept yet is not the same as nothing spent
    if ((h('spend') || h('deduct') || kinds.length || h('miles')) && X && !items.length && !Object.values(typed).some(y => Object.values(y || {}).some(a => +a > 0))) { use('spend', 'miles', 'deduct', 'much', 'many', 'pay', 'what', 'lead', 'phone', ...kinds.map(k => 'k:' + k)); return done({ kind: 'nocosts', value: null, head: 'Nothing kept yet', line: 'Add a cost or a drive on Expenses and ask again', view: 'expenses' }, ok); }
    if (h('spend') || h('deduct') || kinds.length) {
      if (!X || h('miles') || h('won')) return null;
      const y = p.unit === 'year' ? p.year : null, own = (y && typed[y]) || {}, log = y && ((D.costs || {}).years || {})[y];
      if (h('deduct')) {
        if (!y || kinds.length || h('lead') || h('spend')) return null; use('deduct', 'much', 'many'); const T2 = X.together(own, log || null);
        return done({ kind: 'deduct', value: T2.deductible, head: money(T2.deductible), line: `What you can deduct ${p.label}, going by your costs and drives`, rows: T2.rows.filter(x => x.deductible).slice(0, 6).map(x => ({ l: x.label, v: money(x.deductible) })), view: 'expenses' }, ok);
      }
      if (h('lead')) kinds.push('leads'); if (kinds.includes('gas') && kinds.length > 1) return null;
      use('spend', 'much', 'lead', 'pay', 'what', ...kinds.map(k => 'k:' + k)); if (h('phone')) { use('phone'); kinds.push('phone'); }
      const name = k => (X.KINDS.find(x => x.k === k) || { label: k }).label, mine = inIt.filter(x => !X.isDrive(x) && (kinds.length ? kinds.includes(x.g) : x.g !== 'gas')), by = {};
      for (const x of mine) by[x.g] = (by[x.g] || 0) + x.a;
      let whole = 0; for (const k of X.KINDS.map(x => x.k)) if (k !== 'gas' && +own[k] > 0 && (!kinds.length || kinds.includes(k))) { by[k] = (by[k] || 0) + +own[k]; whole += +own[k]; }
      const v = round2(sum(Object.values(by), x => x)), rows = Object.entries(by).sort((a, b) => b[1] - a[1]), left = !y && Object.keys(typed).filter(k => k >= p.from.slice(0, 4) && k <= p.to.slice(0, 4) && Object.entries(typed[k] || {}).some(([g, a]) => a > 0 && (!kinds.length || kinds.includes(g))));
      return done({ kind: 'spend', value: v, head: money(v), line: `${kinds.length ? kinds.map(name).join(' and ') : 'Costs'} ${p.label}`, rows: rows.length > 1 ? rows.slice(0, 6).map(([k, a]) => ({ l: name(k), v: money(a) })) : mine.slice(0, 6).map(x => ({ l: short(x.d), v: money(x.a) })),
        note: kinds.includes('gas') ? 'Already in the IRS rate per mile, so it isn’t added to your costs.' : left && left.length ? `Without the totals typed for all of ${left.join(' and ')}.` : whole && whole !== v ? `${money(whole)} of it typed as a total for the year.` : 'Drives not counted.', view: 'expenses' }, ok);
    }
    if (h('miles')) {
      if (!X || h('lead') || h('won')) return null; use('miles', 'many', 'much', 'what'); const d = inIt.filter(x => X.isDrive(x)), v = round1(sum(d, x => x.m));
      return done({ kind: 'miles', value: v, head: X.fmtMiles(v), line: `Driven for work ${p.label}`, rows: [{ l: 'Off your taxable income', v: money(sum(d, x => X.worth(x))) }, { l: 'Drives', v: N0.format(d.length) }], view: 'expenses' }, ok);
    }
    if (h('lead') || h('won')) {
      if (h('lead')) use('starts');
      const P = D.prospects || {}, all = P.people || [], who = l => l.slice(0, 8).map(x => ({ l: x.name, v: x.stage_label || '' })); if (h('pay') || h('much') || h('phone')) return null;
      if (h('won') && !h('lead') && !h('rate')) return null;
      if (h('won') || h('lapse')) {
        use('won', 'lead', 'many', 'rate', 'who', 'which', 'what', 'lapse'); const at = x => !Q.P.length || inP(x.closed, p), w = all.filter(x => x.stage === 'won' && at(x)), l = all.filter(x => x.stage === 'lost' && at(x)), when = Q.P.length ? ' ' + p.label : ', all time';
        if (h('rate')) return done({ kind: 'winrate', value: w.length + l.length ? round0(w.length / (w.length + l.length) * 100) : null, head: w.length + l.length ? round0(w.length / (w.length + l.length) * 100) + '%' : 'Not known yet', line: `Of the prospects decided, won${when}`, rows: [{ l: 'Won', v: N0.format(w.length) }, { l: 'Lost', v: N0.format(l.length) }], view: 'prospects' }, ok);
        if (h('won') && h('lapse')) return null; const hit = (h('won') ? w : l).sort((a, b) => ((a.closed || '') < (b.closed || '') ? 1 : -1));
        return done({ kind: h('won') ? 'won' : 'lost', value: hit.length, head: count(hit.length, 'prospect'), line: (h('won') ? 'Won' : 'Lost') + when, rows: hit.slice(0, 8).map(x => ({ l: x.name, v: x.closed ? short(x.closed) : '', client: x.client || undefined })), view: 'prospects' }, ok);
      }
      use('lead', 'many', 'who', 'which', 'what', 'active', 'call', 'next', 'newcli');
      if (h('call')) { if (Q.P.length && p.from !== today) return null; const hit = all.filter(x => x.to_call); return done({ kind: 'leadcall', value: hit.length, head: count(hit.length, 'prospect'), line: 'To call now', rows: who(hit), view: 'prospects' }, ok); }
      if (Q.P.length) { const hit = all.filter(x => inP(x.added, p)); return done({ kind: 'leads', value: hit.length, head: count(hit.length, 'prospect'), line: `Came in ${p.label}`, rows: who(hit), view: 'prospects' }, ok); }
      const open = all.filter(x => x.open), by = groupBy(open, x => x.stage_label); return done({ kind: 'leads', value: open.length, head: count(open.length, 'open prospect'), line: `${count(all.length, 'prospect')} in all`, rows: by.map(x => ({ l: x.k, v: N0.format(x.n) })), view: 'prospects' }, ok);
    }
    return null;
  }

  // the calls made in Call mode: how many, how many answered, how many it takes to write a policy, and when people pick up
  function dialAnswer(Q, done, use) {
    const { D, text, today } = Q, T = todosOf(), k = (D.todos && D.todos.calls) || { list: [] }, ok = { period: true }; if (!T || !T.callStats) return null; use('dial', 'write', 'policy', 'much', 'many', 'client');
    if (!k.list.length) return done({ kind: 'dial', value: null, head: 'Not known yet', line: 'Calls are counted from Call mode, and none is there so far', view: 'goals' }, ok);
    const S = T.callStats(k, { today, series: D.series });
    if (/ (?:time|hour)s? | when /.test(text)) return Q.P.length ? null : done(S.best ? { kind: 'dialtime', value: S.best.rate, head: `${S.best.from} to ${S.best.to}`, line: `You reach ${S.best.rate}% then, ${S.best.all}% over all`, note: `From ${count(S.span.made, 'call')} in the last 90 days.`, view: 'goals' }
      : { kind: 'dialtime', value: null, head: 'No one time', line: S.span.made < 50 ? `It takes 50 calls to say, and there are ${S.span.made}` : 'People pick up about the same all day', view: 'goals' }, ok);
    if (/ (?:take|need|per|for (?:a|each|every|one)) /.test(text)) return Q.P.length ? null : done(S.per ? { kind: 'dialper', value: S.per.calls, head: count(S.per.calls, 'call'), line: 'For each policy you wrote', rows: [{ l: 'Calls', v: N0.format(S.span.made) }, { l: 'Policies on your statements', v: N0.format(S.span.policies) }], note: `Since ${short(S.span.since)}.`, view: 'goals' }
      : { kind: 'dialper', value: null, head: 'Not known yet', line: 'It takes 4 weeks, 30 calls and 2 policies to say', view: 'goals' }, ok);
    const p = Q.P[0] || { from: S.weeks[7].week, to: today, label: 'this week so far' }, l = k.list.filter(x => inP(`20${x.slice(0, 2)}-${x.slice(2, 4)}-${x.slice(4, 6)}`, p)), of = c => l.filter(x => c.includes(x[10])).length, reach = / reach(?:ed)? /.test(text), v = reach ? of('ra') : l.length;
    return done({ kind: 'dials', value: v, head: reach ? count(v, 'person', 'people') : count(v, 'call'), line: `${reach ? 'Reached' : 'Made in Call mode'} ${p.label}`, rows: reach ? [{ l: 'Calls made', v: N0.format(l.length) }] : [{ l: 'Reached', v: N0.format(of('ra')) }, { l: 'Appointments set', v: N0.format(of('a')) }, { l: 'Voicemails', v: N0.format(of('v')) }, { l: 'No answer', v: N0.format(of('n')) }], view: 'goals' }, ok);
  }

  function aboutClient(Q, c, done, use) {
    if (Q.has.has('appt')) return apptAnswer(Q, ((Q.D.todos && Q.D.todos.items) || []).filter(t => t.client === c.client), done, use, nameOf(c.client));
    const { C, D, has, f, today } = Q, h = k => has.has(k), name = nameOf(c.client), ok = { client: true, carrier: true, family: true }, base = { client: c.client, view: 'clients' };
    const t = ((D.touch && D.touch.clients) || []).find(x => x.client === c.client), pols = (c.detail || []).filter(d => polMatch(d, f)), filtered = f.carriers.length || f.families.length;
    const of = [f.carrierName, f.familyName].filter(Boolean).join(' ');
    if (h('phone') || (h('call') && !h('who'))) { use('phone', 'call'); if (filtered) return null; return done({ ...base, kind: 'phone', value: (t && t.phone_fmt) || null, head: (t && t.phone_fmt) || 'No number saved', line: name }, ok); }
    if (h('mail')) { use('mail', 'have'); if (filtered) return null; return done({ ...base, kind: 'email', value: (t && t.email) || null, head: (t && t.email) || 'No email saved', line: name }, ok); }
    if (h('addr')) { use('addr', 'source', 'have'); if (filtered) return null; return done({ ...base, kind: 'address', value: (t && t.addr) || null, head: (t && t.addr) || 'No address saved', line: name }, ok); }
    if (h('talk') || h('notes')) {   // every call, visit and note of theirs, by day (the page's own list: ywBuild)
      use('talk', 'notes', 'when', 'last', 'call', 'what', 'much', 'list', 'have'); if (filtered || Q.P.length) return null; const how = { sale: 'You wrote them a policy', review: 'Annual review', call: 'Call', text: 'Text', card: 'Card sent', visit: 'Visit', mailed: 'Mailed', email: 'Email', letter: 'Letter' }, mine = (Q.notes || []).filter(x => x.c === c.client && x.d && !x.ahead), said = mine.filter(x => x.x), row = x => ({ l: x.x ? `${x.t}: ${x.x}` : x.t, v: short(x.d) });
      if (h('notes')) return done({ ...base, kind: 'notes', value: said.length, head: said.length ? count(said.length, 'note') : 'Nothing written down', line: `About ${name}, the newest first`, rows: said.slice(0, 6).map(row) }, ok);
      const days = mine.filter(x => x.talk), last = [t && t.last_touch, days[0] && days[0].d].filter(Boolean).sort().pop() || null, ago = last ? daysApart(last, today) : 0;
      return done({ ...base, kind: 'talk', value: last, head: last ? long(last) : 'Nothing logged', line: last ? `The last time you were in touch with ${name}${ago > 0 ? `, ${ago < 60 ? count(ago, 'day') : count(Math.round(ago / 30.44), 'month')} ago` : ', today'}` : `No call or visit with ${name} is logged`, rows: (last && !days.some(x => x.d === last) && t && how[t.last_how] ? [{ l: how[t.last_how], v: short(last) }] : []).concat(days.slice(0, 4).map(row)), note: 'By what is logged on their page, in Call mode and on Keep in touch.' }, ok);
    }
    if (h('bday')) { use('bday', 'when'); if (filtered) return null; return done({ ...base, kind: 'birthday', value: (t && t.b) || null, head: t && t.b ? `${MONTH[+t.b.slice(0, 2) - 1]} ${+t.b.slice(3)}` : 'No birthday saved', line: name }, ok); }
    if (h('lapse') && !h('much') && !h('many') && !h('pay') && !h('residual') && !h('cb') && !Q.P.length) {   // did they leave, and when
      use('lapse', 'when', 'policy', 'have'); const l = ((D.lapses && D.lapses.lapses) || []).filter(x => x.client === c.client && polMatch(x, f) && x.status !== 'saved').sort((a, b) => (a.ended < b.ended ? 1 : -1)), on = pols.filter(d => d.status === 'Yes').length;
      return done({ ...base, kind: 'left', value: l.length, head: !l.length ? 'No' : on ? 'Not altogether' : 'Yes', line: l.length ? `${name}: ${count(l.length, 'policy', 'policies')} ended${on ? `, ${on} still ${on === 1 ? 'pays' : 'pay'} you` : ''}` : on ? `${name} is with you: ${count(on, 'active policy', 'active policies')}` : `No policy of ${name} is known to have ended`, rows: l.slice(0, 6).map(x => ({ l: `${x.carrier}, ${SHORT[x.family] || x.family}`, v: long(x.ended) })) }, ok);
    }
    if ((!Q.P.length || Q.yearly) && !filtered && (h('year') || h('month')) && (h('pay') || h('residual') || h('worth')) && !h('adv') && !h('cb') && !h('last') && !h('when') && !h('avg') && !h('versus')) {   // what they bring in a year, as it stands
      use('year', 'month', 'pay', 'residual', 'worth', 'much', 'by', 'what'); const p = ((D.lists && D.lists.people) || []).find(x => x.client === c.client); if (!p) return null; const v = h('month') ? p.y / 12 : p.y;
      return done({ ...base, kind: 'clientyear', value: round2(v), head: money(v), line: `Residuals ${h('month') ? 'a month' : 'a year'} from ${name}, as they pay now`, rows: [{ l: 'Policies in force', v: N0.format(p.n) }] }, { ...ok, period: true });
    }
    if (h('versus') || h('best') || h('worst') || h('avg') || h('by') || h('many') && !h('policy') || h('lapse') || h('project')) return null;
    if (h('when') || h('tenure')) {
      const fw = pols.map(d => d.first_written).filter(Boolean).sort();
      if (h('tenure') || h('write') || h('starts') && h('when')) { use('starts', 'when', 'tenure', 'write', 'client', 'policy', 'have', 'last'); if (!fw.length) return null; const d = h('last') ? fw[fw.length - 1] : fw[0]; return done({ ...base, kind: 'since', value: d, head: long(d), line: `The ${h('last') ? 'newest' : 'first'} ${of ? of + ' ' : ''}policy you wrote for ${name}`, rows: [{ l: 'Policies', v: N0.format(pols.length) }], note: 'By the first statement that paid on it.' }, ok); }
      if (h('pay') || h('residual') || h('last')) { use('when', 'pay', 'last', 'residual'); if (filtered || !c.last_paid) return null; return done({ ...base, kind: 'when', value: c.last_paid.date, head: long(c.last_paid.date), line: `The last payment on ${name}`, rows: [{ l: 'Amount', v: money(c.last_paid.amount) }] }, ok); }
      return null;
    }
    if (h('last') && h('pay')) { use('last', 'pay', 'much'); if (filtered || !c.last_paid) return null; return done({ ...base, kind: 'when', value: c.last_paid.amount, head: money(c.last_paid.amount), line: `The last payment on ${name}, ${long(c.last_paid.date)}` }, ok); }
    if (h('pay') || h('residual') || h('adv') || h('cb') || h('much')) {
      use('pay', 'residual', 'adv', 'cb', 'much', 'client'); const k = h('cb') ? 'chargebacks' : h('residual') ? 'residual' : h('adv') ? 'advances' : 'net', nm = { chargebacks: 'Chargebacks on', residual: 'Residuals from', advances: 'New business from', net: 'Paid to you on' }[k];
      const y = Q.P.length === 1 && Q.P[0].unit === 'year' ? Q.P[0].year : null;
      if (Q.P.length && Q.P[0].unit !== 'all') {   // one client's pay is on the page by calendar year, not by day
        if (!y || filtered || Q.P[0].from > C.last || Q.P[0].to < C.first) return null;
        const own = k1 => sum((c.history || []).filter(x => x.k === k1 && inP(x.d, Q.P[0])), x => x.a), res = sum((D.policies || []).filter(x => x.client === c.client), x => x[y]), parts = { advances: own('written'), residual: res, chargebacks: own('chargeback') };
        const allRes = sum((D.policies || []).filter(x => x.client === c.client), x => x.total); if (Math.abs(allRes - c.residual) > 0.02) return null;
        const v = k === 'net' ? parts.advances + parts.residual + parts.chargebacks : parts[k];
        return done({ ...base, kind: 'client', value: round2(v), head: money(v), line: `${nm} ${name} ${Q.P[0].label}`, rows: k === 'net' ? [{ l: 'New business', v: money(parts.advances) }, { l: 'Residuals', v: money(parts.residual) }].concat(parts.chargebacks ? [{ l: 'Chargebacks', v: money(parts.chargebacks) }] : []) : [], note: Q.P[0].to > C.last ? `Your newest statement is ${long(C.last)}.` : '' }, { ...ok, period: true });
      }
      return done({ ...base, kind: 'client', value: round2(sum(pols, d => d[k])), head: money(sum(pols, d => d[k])), line: `${nm} ${name}${of ? ', ' + of + ',' : ''} of all time`, rows: k === 'net' ? [{ l: 'New business', v: money(sum(pols, d => d.advances)) }, { l: 'Residuals', v: money(sum(pols, d => d.residual)) }].concat(sum(pols, d => d.chargebacks) ? [{ l: 'Chargebacks', v: money(sum(pols, d => d.chargebacks)) }] : []) : [], note: '' }, { ...ok, period: true });
    }
    if (h('policy') || h('have') || h('active') || h('what') || h('which') || h('list')) {
      use('policy', 'have', 'active', 'many', 'carrier', 'product'); const act = pols.filter(d => live(d)), once = pols.filter(d => d.status === 'No Residual' && !(d.chargebacks < 0));
      if (filtered && / (?:does|do) /.test(Q.text) && !h('many') && !h('what') && !h('which')) return done({ ...base, kind: 'has', value: act.length || once.length, head: act.length || once.length ? 'Yes' : 'No', line: `${name} ${act.length || once.length ? 'has' : 'has no'} ${of}${act.length || once.length ? '' : ' policy from you'}`, rows: act.concat(once).slice(0, 8).map(d => ({ l: `${d.carrier}, ${d.family}`, v: d.first_written ? 'since ' + long(d.first_written) : '' })) }, ok);
      return done({ ...base, kind: 'policies', value: act.length || once.length, head: act.length || !once.length ? count(act.length, 'active policy', 'active policies') : count(once.length, 'policy', 'policies'), line: name + (of ? ', ' + of : ''), rows: act.concat(once).slice(0, 8).map(d => ({ l: `${d.carrier}, ${d.family}`, v: (d.unpaid ? 'pays nothing now, since ' : d.status === 'Yes' ? 'since ' : 'paid once, ') + (d.first_written ? MON[+d.first_written.slice(5, 7) - 1] + ' ' + d.first_written.slice(0, 4) : 'date not known') })), note: 'Active means it still pays a residual.' }, ok);
    }
    return null;
  }

  // a month or day named without a year, for things that are still to come: the next one
  function ahead(p, today) {
    if (p && p.wd && p.to < today) { const d = addDays(p.to, 7); return { ...p, from: d, to: d, label: onDay(d) }; }   // "on Monday" of something still to come
    if (!p || p.set || p.to >= today) return p || null;
    const y = +p.from.slice(0, 4) + 1; return withYear(p, y);
  }
  const clip = (a, b) => ({ from: a.from > b.from ? a.from : b.from, to: a.to < b.to ? a.to : b.to });
  const cap = t => t.replace(/^in /, '').replace(/^./, x => x.toUpperCase());
  function groupBy(list, key, val) {
    const m = new Map(); for (const x of list) { const k = key(x), e = m.get(k) || { k, n: 0, v: 0 }; e.n++; if (val) e.v += val(x); m.set(k, e); }
    return [...m.values()].sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1));
  }

  function examples(D) {
    const paid = ((D && D.paycal && D.paycal.carriers) || []).slice().sort((a, b) => b.usual - a.usual).map(c => c.carrier), a = paid[0], b = paid[1] || a;
    const own = [((D && D.todos && D.todos.calls && D.todos.calls.list) || []).length >= 50 ? 'What is the best time to call?' : null, ((D && D.todos && D.todos.items) || []).some(t => t.appt) ? 'When is my next appointment?' : null, ((D && D.costs && D.costs.items) || []).some(x => x.m == null) ? 'How much did I spend this year?' : null, ((D && D.prospects && D.prospects.people) || []).some(x => x.made > 0) ? 'Which source paid the most?' : null].filter(Boolean);
    const page = [Object.values((D && D.goals && D.goals.config) || {}).some(g => g && +g.net > 0) ? 'Am I on track for my goal?' : null, D && D.changes && D.changes.default_key ? 'What changed last month?' : null, ((D && D.agenda && D.agenda.items) || []).some(x => x.task) ? 'What is due today?' : null];
    // what the time of year asks: plan changes from mid-December to March, else who hasn't been called for long
    const T = D && D.touch, day = (T && T.today) || '', md = day.slice(5), ma = ((T && T.clients) || []).some(c => (c.lines || []).includes('Medicare Advantage')), now = ma && (md >= '12-15' || md && md <= '03-31') ? 'Who can change plans right now?' : T && T.totals && T.totals.quiet > 0 ? "Who hasn't heard from me in 6 months?" : null;
    return ['How much did I make this year?', ...own.slice(0, 2), a ? `How much did ${a} pay me last month?` : null, ...page, now, 'Am I up or down from last year?', b ? `When does ${b} pay next?` : null, 'What was my best month?', 'Who got charged back this year?', 'How many policies did I write in the last 90 days?', 'What is my book worth?'].filter(Boolean).slice(0, 8);
  }

  // words it knows by themselves, for forgiving a slip of one letter
  const KNOWN = new Set(('how much many what when which who did does make made earn earned income paid pay pays commission commissions residual residuals renewal renewals chargeback chargebacks charged clawback clawbacks bonus bonuses '
    + 'advance advances business policy policies plan plans client clients carrier carriers company statement statements check checks month months monthly week weeks weekly year years yearly quarter best worst biggest highest lowest top average '
    + 'compare compared versus against than better worse ahead behind last this next since before after between through until today yesterday january february march april may june july august september october november december '
    + 'bought buy scope scopes lately recently write wrote written sold sales enrolled lapsed lapse left lost dropped cancelled canceled active worth value track projected projection forecast expected follow birthday birthdays phone number risk retention persistency '
    + 'turning medicare advantage supplement supplements dental vision hospital annuity annuities life insurance first second third fourth should could would there their where these those about still people product products total most least each every latest newest recent '
    + 'prospect prospects appointment appointments mileage miles spend spent spending expense expenses source sources deduct deductible marketing '
    + 'started start other doing going things money after change changes changed charge charges come calls march along being never under until while right which white words whole match matches').split(' ').concat([...STOP]));

  return { ask, examples, norm, periods: (t, today, last) => periods(norm(t), { today, last: last || today }).list };
});
