// ---- Something happened: what to do when a client's life changes ------------------------------------------------
// The same file in Roost and HiStak. A client moves, loses the coverage from work, gets a "no" from the plan, goes into a
// nursing home, or dies: each has its own steps, and most have a last day. Given what happened, the day, and the policies
// the client has, plan() says which days count, what is good to know, and what to do by when. The page shows it on the
// client's page, and the steps picked become to-dos; Ask answers "what do I do when a client moves" from the same lines.
// What happened is never saved (it can be about somebody's health): only the to-dos, in words that do not say it.
//
// Where the days come from, as of January 2027:
//   the chances to change plans: medicare.gov, Special Enrollment Periods (42 CFR 422.62(b) and 423.38(c))
//   Med Supp without health questions: section 1882(s)(3) of the Social Security Act and Medicare's Medigap guide
//   Med Supp paused during Medicaid: section 1882(q)(5) (24 months; asked within 90 days, started again within 90 days)
//   appeals: medicare.gov, Appeals in a health plan / in a drug plan (65 days from the date on the notice)
//   Part B after work: eight months (42 CFR 407.20); the income premium: ssa.gov, Lower your IRMAA, form SSA-44
// LOOK AGAIN every January. test/happened.test.js counts every day a second way.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Happened = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 864e5, AS_OF = 'January 2027';
  const ms = d => Date.parse(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10);
  const valid = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(ms(d)) && iso(ms(d)) === d;
  const add = (d, n) => iso(ms(d) + n * DAY);
  // the last day of the nth month after the month d is in ("2 full months after you move")
  const monthsOut = (d, n) => iso(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) + n, 0));
  // the same day n months on, or that month's last
  const sameDay = (d, n) => { const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return iso(Date.UTC(y, m, Math.min(+d.slice(8), last))); };
  const MA = 'Medicare Advantage', PD = 'Part D (PDP)', MS = 'Med Supp', LIFE = 'Life / Final Expense', ANN = 'Annuity';

  // k: its key; label: on the button; ask: what the day is; say: how Ask calls it ("When a client moves"). days(d, has): the
  // days that count, [label, from or null, to]. know(has): good to know. todo(d, has): [the to-do ({c} is the client), its day].
  const EVENTS = [
    { k: 'moved', label: 'Moving', ask: 'The day they move', say: 'When a client moves',
      days: (d, h) => [h.ma || h.pd ? ['Change the Medicare plan', d, monthsOut(d, 2)] : 0, h.ma ? ['Med Supp without health questions', add(d, -60), add(d, 63)] : 0],
      know: h => [h.ma || h.pd ? 'A Medicare Advantage or Part D plan only works where it is sold. The chance to change lasts until two full months after the move.' : '',
        h.ma ? 'If their Medicare Advantage is not sold there, they may also go back to Original Medicare and buy a Med Supp without health questions, up to 63 days after the old plan ends.' : '',
        h.ms ? 'A Med Supp goes with them to any state. The company needs the new address, and the price may change.' : '', 'You need a license in the state they move to.'],
      todo: (d, h) => [['Check your license where {c} is moving to', null], h.ma || h.pd ? ['Look up whether the plan of {c} is sold at the new address', null, 1] : 0, h.ma || h.pd ? ['Show {c} the plans at the new address', d, -14] : 0,
        ['Ask {c} to give Social Security and each company the new address', d], h.ma || h.pd ? ['Last two weeks for {c} to change plans after the move', monthsOut(d, 2), -14] : 0] },
    { k: 'denied', label: 'The plan said no', ask: 'The date on the letter', say: 'When a plan says no to care or a drug',
      days: (d, h) => [h.ma || h.pd ? ['Appeal the plan’s answer', d, add(d, 65)] : 0],
      know: h => [h.ma || h.pd ? 'An appeal has to be in within 65 days of the date on the letter. Their doctor can send it for them.' : '',
        h.ma ? 'The health plan then has 30 days for care not had yet, 7 for a Part B drug and 60 for a bill already paid.' : '', h.ma || h.pd ? 'For a prescription the drug plan has 7 days, and 14 when it was already paid for.' : '',
        h.ma || h.pd ? 'If waiting could do serious harm, ask for a fast answer: 72 hours.' : 'With Original Medicare, the last day to appeal is printed on the Medicare Summary Notice.',
        'To speak for them yourself you need their signature on form CMS-1696.'],
      todo: (d, h) => [['Read the letter with {c}: what it says no to, and why', null], ['Ask the doctor of {c} for a letter on why it is needed', null, 1], ['Check that the appeal of {c} is in', null, 7],
        h.ma || h.pd ? ['Last week for {c} to appeal', add(d, 65), -7] : 0, ['Ask {c} what the answer was', null, h.ma ? 37 : 14]] },
    { k: 'work', label: 'Coverage from work ends', ask: 'The last day of that coverage', say: 'When coverage from work ends',
      days: d => [['Medicare Advantage or Part D', null, monthsOut(d, 2)], ['Part B without a penalty', null, monthsOut(d, 8)]],
      know: () => ['They may join a Medicare Advantage or Part D plan until two full months after the month the coverage ends.', 'Part B: within eight months after the work or the coverage ends, whichever is first. COBRA does not make that longer. Forms CMS-40B and CMS-L564.',
        'Med Supp: no health questions in the six months from the day Part B starts. With Part B already, 63 days from the day a plan that paid after Medicare ends.'],
      todo: d => [['Ask {c} whether Part B is on, or help with forms CMS-40B and CMS-L564', null], ['Ask {c} for the letter that the drug coverage from work was creditable', null, 2], ['Show {c} plans that start when the coverage from work ends', d, -30], ['Last two weeks for {c} to join a plan', monthsOut(d, 2), -14]] },
    { k: 'helplost', label: 'Lost Medicaid or Extra Help', ask: 'The day it ended, or the letter if that is later', say: 'When a client loses Medicaid or Extra Help',
      days: (d, h) => [['Change the Medicare plan', d, sameDay(d, 3)], h.ms ? ['Start a paused Med Supp again', d, add(d, 90)] : 0],
      know: h => ['They may join, change or drop a plan for three months.', h.ms ? 'A Med Supp that was paused starts again without health questions when they tell the company within 90 days.' : 'Drug and plan costs usually go up: compare what they would pay now.', 'A Medicare Savings Program in their state may still fit.'],
      todo: d => [['Go over what the plan of {c} costs now', null], ['Help {c} ask the state about a Medicare Savings Program', null, 3], ['Show {c} plans that fit now', null, 7], ['Last two weeks for {c} to change plans', sameDay(d, 3), -14]] },
    { k: 'helpgot', label: 'Got Medicaid or Extra Help', ask: 'The day they were told', say: 'When a client gets Medicaid or Extra Help',
      days: (d, h) => [h.ms ? ['Ask to pause the Med Supp', d, add(d, 90)] : 0],
      know: h => ['Once a calendar month they may move to another stand-alone drug plan, also out of Medicare Advantage.', 'With full Medicaid, a plan made for people with both may fit better.', h.ms ? 'With Medicaid a Med Supp can be paused for up to 24 months, if they ask the company within 90 days. Dropping it means health questions later.' : ''],
      todo: (d, h) => [['Ask {c} which kind of help it is, and from when', null], h.ms ? ['Ask {c} whether to pause the Med Supp instead of dropping it', null, 3] : 0, ['Show {c} plans that fit now', null, 7]] },
    { k: 'facility', label: 'Into or out of a nursing home', ask: 'The day they moved in or out', say: 'When a client moves into a nursing home',
      days: d => [['Change plans, if they moved out', d, monthsOut(d, 2)]],
      know: h => ['They may change plans in any month while they live there, and until two full months after the month they move out.', 'Medicare pays for a stay to recover, for up to 100 days, not for living there.', h.ma || h.pd ? 'Check that the home and its pharmacy are in the plan’s network.' : ''],
      todo: (d, h) => [['Ask the family of {c} who to talk to from now on, and get it in writing', null], h.ma || h.pd ? ['Check that the plan of {c} still fits after the move', null, 2] : 0, ['Ask the family of {c} how it is going', null, 30]] },
    { k: 'income', label: 'Income went down', ask: 'The date on Social Security’s letter', say: 'When a client’s income goes down',
      days: d => [['Appeal the income premium', d, add(d, 60)]],
      know: () => ['What they pay on top for Part B and Part D goes by the tax return of two years before.', 'Form SSA-44 asks for a new look after one of these: work stopped or cut back, marriage, divorce, a spouse’s death, a lost pension or income property.', 'With a low income, Extra Help or a Medicare Savings Program may fit.'],
      todo: d => [['Help {c} with form SSA-44', null], ['Ask {c} what Social Security answered', null, 45], ['Last week for {c} to appeal the income premium', add(d, 60), -7]] },
    { k: 'planends', label: 'Their plan is ending', ask: 'The last day of the plan', say: 'When a client’s plan ends',
      days: (d, h) => [['Pick a new Medicare plan', sameDay(d, -1), monthsOut(d, 2)], h.ma ? ['Med Supp without health questions', add(d, -60), add(d, 63)] : 0],
      know: h => [h.ma ? 'If they do nothing they are on Original Medicare the day after, without drug coverage.' : 'If they do nothing they have no drug coverage the day after.', h.ma ? 'They may buy a Med Supp without health questions until 63 days after the plan ends. They need the letter that says so.' : ''],
      todo: d => [['Tell {c} you will find the next plan, and to keep the letter', null], ['Show {c} plans for when this one ends', d, -45], ['Make sure {c} has a new plan before the old one ends', d, -7]] },
    { k: 'leaving', label: 'Wants to cancel', ask: 'The day you heard', say: 'When a client wants to cancel',
      days: () => [],
      know: h => ['Ask what changed first: the price, a doctor, a letter, somebody who called them.', h.ms ? 'Keep the Med Supp until a new one is approved. A new one can be given back within 30 days, so both may be paid for a month.' : '', h.ma || h.pd ? 'A Medicare Advantage or Part D plan can only be left in an enrollment period. In Medicare Advantage they may also change once from January 1 to March 31.' : '',
        h.life ? 'For life insurance: no canceling before the new one is in force. A new one can look into the answers for two years.' : '', h.ann ? 'For an annuity: ask for the surrender charge, and about a 1035 exchange, which keeps the tax away.' : ''],
      todo: () => [['Ask {c} what changed', null], ['Show {c} what else there is, with the price of each', null, 2], ['Ask {c} what they decided', null, 7]] },
    { k: 'family', label: 'Married, divorced or widowed', ask: 'The day it happened', say: 'When a client marries, divorces or is widowed',
      days: () => [],
      know: h => ['A new name goes to Social Security first. Medicare then sends a new card by itself.', h.life || h.ann ? 'Look at who gets the life insurance or the annuity: it does not change by itself.' : '', h.ms ? 'A Med Supp household discount may start or end.' : '', 'It can lower the income premium: form SSA-44.'],
      todo: (d, h) => [['Call {c} to go over the policies', null, 3], h.life || h.ann ? ['Go over with {c} who is named on the life insurance or annuity', null, 7] : 0, h.ms ? ['Ask the company whether a household discount for {c} changes', null, 7] : 0] },
    { k: 'card', label: 'Lost the Medicare card', ask: 'The day you heard', say: 'When a client loses the Medicare card',
      days: () => [],
      know: h => ['They can print it from their account on Medicare.gov, or ask for a new one at 1-800-633-4227. The number stays the same.', 'If somebody may be using it, Medicare can give them a new number.', h.ma || h.pd ? 'At the doctor or pharmacy they show the plan’s card: the plan sends a new one of those.' : ''],
      todo: () => [['Help {c} ask for a new Medicare card (1-800-633-4227)', null], ['Ask {c} whether the new card came', null, 30]] },
    { k: 'bill', label: 'Got a bill they don’t understand', ask: 'The date on the bill', say: 'When a client gets a bill',
      days: () => [],
      know: h => [h.ma ? 'Compare it with the plan’s Explanation of Benefits: “This is not a bill” is not one.' : 'Medicare is billed first, then the Med Supp. Compare the bill with the Medicare Summary Notice.', 'Ask the office whether it was sent to everybody who should pay, with the right numbers.', 'Somebody in the QMB program may not be billed for what Medicare leaves over.'],
      todo: () => [['Go over the bill with {c}, next to the notice from Medicare or the plan', null], ['Call the billing office together with {c}', null, 2], ['Ask {c} whether the bill is settled', null, 21]] },
    { k: 'died', label: 'Passed away', ask: 'The day it happened', say: 'When a client passes away', last: true,
      days: () => [],
      know: h => ['The funeral home usually tells Social Security, which tells Medicare. The family can make sure at 1-800-772-1213.', h.ma || h.pd ? 'Medicare Advantage and Part D end by themselves then.' : '', h.other ? 'The other policies do not: each company has to be told, and may pay back premiums paid ahead.' : '',
        h.life || h.ann ? 'For the life insurance or annuity the family needs certified copies of the death certificate.' : ''],
      todo: (d, h) => [['Call the family of {c}', null], h.other ? ['Tell each company about {c}, and ask about premiums paid ahead', null, 7] : 0, h.life || h.ann ? ['Help the family of {c} with the claim for the life insurance or annuity', null, 7] : 0, ['Ask whether somebody in the household of {c} needs other coverage now', null, 30]] },
  ];
  const KEYS = EVENTS.map(e => e.k), byKey = k => EVENTS.find(e => e.k === k) || null;
  // families: the lines of the policies they have now; nothing known: everything about Medicare plans is said
  function hasOf(families) {
    const f = new Set(families || []); if (!f.size) return { ma: true, pd: true, ms: true, life: false, ann: false, other: true };
    return { ma: f.has(MA), pd: f.has(PD), ms: f.has(MS), life: f.has(LIFE), ann: f.has(ANN), other: [...f].some(x => ![MA, PD, LIFE, ANN].includes(x)) };
  }
  /**
   * What counts for one client. key: one of EVENTS; day: when it happened; families: their lines; today.
   * { key, label, ask, say, day, days: [{ label, from, to, left (days from today), state: 'open' | 'ahead' | 'over' }], know: [...], todo: [{ t, d }] }
   * A to-do is never before today, and one about a last day that is over is left out.
   */
  function plan(key, day, families, today) {
    const e = byKey(key); if (!e || !valid(today)) return null;
    const d = valid(day) ? day : today, h = hasOf(families);
    const days = e.days(d, h).filter(Boolean).map(([label, from, to]) => ({ label, from, to, left: Math.round((ms(to) - ms(today)) / DAY), state: to < today ? 'over' : from && from > today ? 'ahead' : 'open' }));
    // [text, null, n]: n days from today; [text, day, n]: n days from that day, and not once that day is over
    const todo = e.todo(d, h).filter(Boolean).filter(x => !(x[1] && x[1] < today && x[2] < 0)).map(([t, on, n]) => { const at = add(on || today, n || 0); return { t, d: at < today ? today : at }; });
    todo.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    return { key: e.k, label: e.label, ask: e.ask, say: e.say, day: d, days, know: e.know(h).filter(Boolean), todo };
  }

  // ---- what was asked, in Ask's words (small letters, no marks, one space) ----
  const WHO = '(?:(?:my |a |an |the |one of my |our )?(?:clients?|customers?|member|husband|wife|spouse|somebody|someone|he|she|they|his|her|their)(?: s)?(?: (?:husband|wife|spouse|mother|father|family))?)';
  const LEAD = new RegExp(`^(?:(?:what (?:happens|changes)|help|steps|checklist|what now|to do)(?: (?:when|if|after|for|with|to|now that))*|(?:what|how|who|where|when)(?: (?:do|should|can|must|would) (?:i|we|you)| to)?(?: (?:do|handle|help|need to do|tell|call|first|next))*(?: (?:when|if|after|now that|for|with|about|once))?|when|if|after)? ?`);
  const WHAT = [
    ['died', /^(?:just |has |have |had |is |recently )*(?:died|dies|dead|passed away|passes away|passed|passing away|deceased|death)\b(?! (?:my|me|the) )/],
    ['facility', /^(?:is |has |just |will |be )*(?:goes?|going|went|gone|moves?|moved|moving|admitted|put)? ?(?:in|into|to|out of|left|leaves|leaving) (?:an? |the )?(?:nursing home|nursing facility|assisted living|skilled nursing(?: facility)?|care home|memory care|long term care)\b/],
    ['moved', /^(?:is |are |has |have |just |will |be |going to )*(?:mov(?:es?|ed|ing)|relocat(?:es?|ed|ing))(?: (?:away|house|homes?|out of state|out of the (?:state|area|service area|county)|states?|soon|next \w+|in \w+|(?:to|from) (?!another (?:plan|carrier|agent|company)|a (?:new|different|better) (?:plan|carrier|agent|company)|medicare|med|a med)(?:an?other |a new |a different |the )?[\w ]+))*$/],
    ['denied', /^(?:\w+ )?(?:is |was |got |gets |has |have |been |had )*(?:(?:an? |the )?(?:claim |care |surgery |drug |medicine |prescription |treatment |prior auth(?:orization)? |procedure |test |mri |scan )*(?:denied|denial|turned down|refused|not approved|rejected)|(?:an? )?denial letter|a no from (?:the|their|his|her) plan)\b/],
    ['work', /^(?:is |are |has |just |will |going to )*(?:(?:los(?:es?|ing|t)|(?:leav(?:es?|ing)|left)(?= )|retir(?:es?|ed|ing)|laid off|stops? working|stopped working|quits?)(?: (?:his|her|their|the|from|a|group|employer|job|work|union|company|health|insurance|coverage|plan|cobra))*)$/],
    ['helplost', /^(?:is |has |just |will |no longer (?:has |gets |on |qualifies for )?|going to )*(?:(?:los(?:es?|ing|t)|off|dropped from|kicked off|cut off from) )?(?:his |her |their |the )?(?:medicaid|extra help|lis|low income subsidy|msp|medicare savings program)(?: (?:ended|ends|stopped|stops|was stopped|was cut|cut off|is ending|ran out))?$/],
    ['helpgot', /^(?:is |has |just |will |now |was |got |gets |going to )*(?:got|gets|getting|approved for|now on|is on|went on|goes on|qualif(?:y|ies|ied) for|received|receives|has) (?:now )?(?:on )?(?:full )?(?:medicaid|extra help|lis|low income subsidy|msp|a medicare savings program)(?: now)?$/],
    ['leaving', /^(?:is |just |now )*(?:(?:wants?|wanting|asked|asks|called|plans?|going|threatens?|thinking(?: about| of)?|trying|calls|would like)(?: me)?(?: to)? (?:cancel(?:l?ing)?|drop(?:ping)?|leave|leaving|quit|switch(?:ing)?|change|changing|end|stop)(?: (?:his|her|their|the|a|an|my|me|another|other|different|new|policy|policies|plans?|coverage|insurance|agents?|agency|brokers?|carriers?|company|companies|med supp|medicare|supplement|advantage|to|it))*|(?:is |wants )?cancel(?:l?ing|s)?(?: (?:his|her|their|the|policy|plan|coverage|med supp|supplement))*)$/],
    ['income', /^(?:is |has |got |gets |just |was |were )*(?:(?:an? |his |her |their |the )*(?:irmaa|income related)\b|(?:his |her |their )?income (?:went down|drops?|dropped|fell|falls?|is lower|goes down)|(?:less|a lower) income)/],
    ['planends', /^(?:is |has |just )*(?:(?:his |her |their |the |a |an )*(?:ma |mapd |medicare advantage |advantage |drug |part d )?plan (?:is |was |got |gets |will be |has been )*(?:ending|ends|end|ended|leaving|leaves|left|discontinued|terminated|non ?renewed|not renewed|not renewing|going away|cancell?ed by the (?:carrier|company)|closing))\b/],
    ['family', /^(?:is |has |just |got |gets |getting |was |now |newly |recently )*(?:married|marries|divorced|divorces|divorce|widowed|a widow|a widower|a new (?:last )?name)(?: [\w]+)?$/],
    ['card', /^(?:has |just |can not find |cannot find |needs? |lost |loses |losing |replace |a |an |new |his |her |their |the |to )*(?:red white and blue |medicare )+cards?\b(?! from)/],
    ['bill', /^(?:has |just |got |gets |getting |received |keeps getting |is |was )+(?:an? |the |another )?(?:bills?|billed|invoice|surprise bill|medical bill|hospital bill)\b/],
  ];
  const TOPIC = [
    ['denied', /^(?:how (?:do|can|does|to|long)|what is the|when is the|where|help|can|until when|deadline)\b.*\b(?:appeals?|appealing)\b(?!.*\b(?:commission|carrier pay|charge ?back|irmaa|income)\b)/],
    ['income', /\b(?:irmaa|income related)\b.*\b(?:appeals?|lower|form|reduce|fight|get rid of|reconsider\w*|change)\b|\b(?:appeals?|lower|reduce|fight|reconsider\w*)\b.*\birmaa\b|\bssa 44\b/],
    ['card', /\b(?:lost|new|replace|replacement|replacing|order|stolen)\b(?: \w+){0,3} medicare cards?\b|\bmedicare cards?\b(?: \w+){0,2} (?:lost|stolen|replacement|replaced)\b/],
    ['died', /\breport (?:an? |the |my client s )?death\b/],
  ];
  const NOBODY = /\b(?:as|an?|the|mark|label|add|set|put|take|clients?|if|i|me|my|we|us|our|you|your|it|this|that|these|those|if|when|what|how|who|why|can|could|do|does|did|will|would|should|is|are|was|were|has|have|had|get|got|much|many|any|new|top|best|income|residuals?|commissions?|policy|policies|plans?|book|agents?|carriers?|lost|and|or|to|of|for|from|in|on|with)\b/;   // no part of a name
  /** What a question is about: { key, who: the words where a name could stand, or '' }. null: something else. */
  function read(q) {
    const s = String(q || '').trim(); if (!s || s.length > 120) return null;
    if (/^(?:who|which|how many|list|show me|did any)\b/.test(s)) return null;      // those ask for a list of clients
    for (const [key, re] of TOPIC) if (re.test(s)) return { key, who: '' };
    const r = s.replace(LEAD, '').trim(), w = new RegExp('^' + WHO + ' ').exec(r), lead = s.slice(0, s.length - r.length).trim(), led = / (?:if|when|after|now that|for|with|about|once|handle|help)$/.test(lead) || /^(?:if|after|help|steps|checklist|what (?:happens|changes|now))$/.test(lead);
    const rest = w ? r.slice(w[0].length) : r, hit = t => { const x = WHAT.find(([, re]) => re.test(t)); return x ? x[0] : null; };
    if (w || led) { const key = hit(rest); if (key) return { key, who: '' }; }
    // "alice sample is moving to arizona": the words before are somebody's name, which the caller looks up
    const t = r.split(' '); for (let i = 1; i <= Math.min(4, t.length - 1); i++) { const key = hit(t.slice(i).join(' ')); if (key) { const who = t.slice(0, i).join(' ').replace(/ s$/, ''); return NOBODY.test(who) ? null : { key, who }; } }
    return null;
  }
  return { EVENTS, KEYS, plan, read, byKey, hasOf, AS_OF, monthsOut, sameDay };
});
