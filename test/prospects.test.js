'use strict';
// Prospects (prospects.js, in the summary as DATA.prospects): the people who aren't clients yet, their stage, source
// and next step, conversion by source and by month, and a won prospect matched to the client on the statements. The
// same test in Roost and HiStak. Synthetic names and dates only. Run: node test/prospects.test.js
const assert = require('assert');
const P = require('../prospects.js');
const { buildProspects, applyAction, sanitizeState, isEmptyState, clientId, nameKey, STAGES, SOURCES, LOST, MAX_ITEMS } = P;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const throws = (f, re, m) => { assert.throws(f, re, m); n++; };

const TODAY = '2026-12-15';
const pol = (client, family, since, o) => Object.assign({ client, family, carrier: 'Carrier A', product: family + ' plan', firstAdvance: since, firstResidual: null }, o || {});
const POLS = [
  pol('SAMPLE, IRIS M', 'Medicare Advantage', '2026-11-20'),
  pol('SAMPLE, IRIS M', 'Dental / Vision', '2026-12-01', { carrier: 'Carrier B' }),
  pol('OLDHAND, OSCAR', 'Med Supp', '2019-03-01'),                                   // an old client
  pol('TWIN, TERRY', 'Part D (PDP)', '2026-10-01'),
  pol('TWIN, TERRY J', 'Part D (PDP)', '2026-10-05'),                                  // two clients, same name words
  pol('NEWCOMB, NORA', 'Medicare Advantage', '2026-11-02'),
];
const add = (st, o, today) => applyAction(st, Object.assign({ action: 'add' }, o), today || TODAY);
const act = (st, o, today) => applyAction(st, o, today || TODAY).state;
const build = (st, extra) => buildProspects(st, POLS, Object.assign({ today: TODAY, asOf: TODAY }, extra || {}));
const find = (out, name) => out.people.find(p => p.name === name);

// ---- names ----
{
  eq(nameKey('Iris Sample'), nameKey('SAMPLE, IRIS M'), 'a name matches the statements’ LAST, FIRST M (any order, initials left out)');
  ok(nameKey('Iris Sample') !== nameKey('Iris Samples'), '... but not a different name');
  eq(clientId('sample,  iris m'), clientId('SAMPLE, IRIS M'), 'the coded id ignores case and spacing');
  ok(/^[a-f0-9]{12}$/.test(clientId('SAMPLE, IRIS M')), 'a coded id is 12 hex digits');
  eq(Object.keys(STAGES), ['new', 'contacted', 'appt', 'app', 'won', 'lost'], 'six stages');
  ok(Object.keys(SOURCES).includes('referral') && Object.keys(SOURCES).includes('t65') && Object.keys(SOURCES).includes('inbound') && Object.keys(SOURCES).includes('event'), 'sources include referrals, Turning 65, events and inbound calls');
}

// ---- adding and editing ----
{
  let r = add(null, { name: '  Ann   Example ', src: 'event', via: 'Library seminar', line: 'ma', next: '2026-12-18', step: 'Call back', note: 'Mornings <best>' });
  eq(r.id, 'q1', 'the first prospect is q1');
  eq(r.state.items.q1, { name: 'Ann Example', src: 'event', via: 'Library seminar', line: 'ma', stage: 'new', next: '2026-12-18', step: 'Call back', added: TODAY, note: 'Mornings best' }, 'saved tidied: spaces collapsed, <> dropped, added today');
  r = add(r.state, { name: 'Ben Example', src: 'inbound', date: '2026-11-01' });
  eq([r.id, r.state.items.q2.added, r.state.items.q2.src], ['q2', '2026-11-01', 'inbound'], 'a prospect can be added with the day they came in');
  eq(add(null, { name: 'No Source' }).state.items.q1.src, 'other', 'no source: other');
  throws(() => add(null, { name: '  ' }), /put in their name/, 'a name is needed');
  throws(() => add(null, { name: 'X', src: 'billboard' }), /where they came from/, 'an unknown source is refused');
  throws(() => add(null, { name: 'X', date: '2027-01-01' }), /future/, 'not added in the future');
  throws(() => add(null, { name: 'X', next: '2026-12-01' }), /gone by/, 'a next step in the past is refused');
  throws(() => add(null, { name: 'X', next: '2028-01-01' }), /more than a year/, 'a next step more than a year out is refused');
  throws(() => add(null, { name: 'X', line: 'boat' }), /looking at/, 'an unknown line is refused');
  let st = add(null, { name: 'Cal Example', src: 't65', t65: 'p3' }).state;
  eq(st.items.q1.t65, 'p3', 'a prospect from Turning 65 keeps its id');
  throws(() => add(st, { name: 'Cal Example', src: 't65', t65: 'p3' }), /already on your prospects/, 'the same Turning 65 person isn’t added twice');
  st = act(r.state, { action: 'edit', id: 'q1', name: 'Ann B. Example', via: '', note: '' });
  eq([st.items.q1.name, st.items.q1.via, st.items.q1.note, st.items.q1.next], ['Ann B. Example', undefined, undefined, '2026-12-18'], 'edit changes only what’s sent; empty clears');
  const later = applyAction(st, { action: 'edit', id: 'q1', step: 'Send quotes' }, '2026-12-20').state;
  eq([later.items.q1.next, later.items.q1.step], ['2026-12-18', 'Send quotes'], 'an edit that keeps a next step already past is allowed');
  throws(() => applyAction(st, { action: 'edit', id: 'q1', next: '2026-12-01' }, TODAY), /gone by/, '... but a new day in the past is not');
  st = act(st, { action: 'next', id: 'q1', next: '' });
  eq([st.items.q1.next, st.items.q1.step], [undefined, undefined], 'next with no day clears the next step');
  st = act(st, { action: 'next', id: 'q1', next: '2026-12-22', step: 'Appointment at home' });
  eq([st.items.q1.next, st.items.q1.step], ['2026-12-22', 'Appointment at home'], 'next sets the day and the step');
  throws(() => act(st, { action: 'edit', id: 'q9', name: 'X' }), /no prospect/, 'an unknown id is refused');
  throws(() => act(st, { action: 'edit', id: '../x', name: 'X' }), /invalid prospect id/, 'a malformed id is refused');
  throws(() => act(st, { action: 'zap', id: 'q1' }), /unknown action/, 'an unknown action is refused');
}

// ---- stages ----
{
  let st = add(null, { name: 'Dee Example', src: 'referral', next: '2026-12-16' }, '2026-11-01').state;
  st = act(st, { action: 'called', id: 'q1', date: '2026-11-03' });
  eq([st.items.q1.stage, st.items.q1.called, st.items.q1.moved], ['contacted', '2026-11-03', '2026-11-03'], 'a call logged moves a new prospect to contacted');
  throws(() => act(st, { action: 'called', id: 'q1', date: '2026-10-01' }), /before they came in/, 'not called before they came in');
  st = act(st, { action: 'stage', id: 'q1', stage: 'appt', date: '2026-11-10' });
  st = act(st, { action: 'stage', id: 'q1', stage: 'app', date: '2026-11-20' });
  eq([st.items.q1.stage, st.items.q1.moved, st.items.q1.next], ['app', '2026-11-20', '2026-12-16'], 'appointment, then application sent; the next step stays');
  throws(() => act(st, { action: 'stage', id: 'q1', stage: 'lost' }), /why it was lost/, 'lost needs a reason');
  throws(() => act(st, { action: 'stage', id: 'q1', stage: 'maybe' }), /pick a stage/, 'an unknown stage is refused');
  const lost = act(st, { action: 'stage', id: 'q1', stage: 'lost', reason: 'price' });
  eq([lost.items.q1.stage, lost.items.q1.why, lost.items.q1.closed, lost.items.q1.next], ['lost', 'price', TODAY, undefined], 'lost: the reason and the day; no next step');
  const won = act(st, { action: 'stage', id: 'q1', stage: 'won', date: '2026-12-01' });
  eq([won.items.q1.stage, won.items.q1.closed, won.items.q1.why], ['won', '2026-12-01', undefined], 'won on a day');
  throws(() => act(won, { action: 'next', id: 'q1', next: '2026-12-20' }), /no next step/, 'a won prospect has no next step');
  const back = act(won, { action: 'stage', id: 'q1', stage: 'contacted' });
  eq([back.items.q1.stage, back.items.q1.closed], ['contacted', undefined], 'moving back to an open stage reopens them');
  throws(() => act(st, { action: 'link', id: 'q1', client: 'X' }), /only a won prospect/, 'only a won prospect links to a client');
  const del = act(st, { action: 'delete', id: 'q1' });
  ok(isEmptyState(del), 'delete empties the list');
  const res = act(del, { action: 'restore', id: 'q1', item: st.items.q1 });
  eq(res.items.q1, st.items.q1, 'restore (Undo) puts them back as they were');
  eq(add(del, { name: 'Next One' }).id, 'q2', 'a deleted id isn’t reused');
}

// ---- saved state is tidied ----
{
  const st = sanitizeState({ n: 'x', items: { q1: { name: 'A', added: '2026-01-02', stage: 'won', cid: 'ABC', nl: true, next: '2026-02-01', why: 'price' },
    q2: { name: '', added: '2026-01-02' }, q3: { name: 'C', added: 'yesterday' }, x9: { name: 'D', added: '2026-01-02' }, q7: { name: 'E <b>', added: '2026-01-05', stage: 'lost', closed: '2025-01-01' },
    q8: { name: 'F', added: '2026-01-05', stage: 'new', src: 'tv', cid: 'abcdefabcdef', closed: '2026-02-01' } } });
  eq(Object.keys(st.items), ['q1', 'q7', 'q8'], 'bad items and ids are dropped');
  eq(st.items.q1, { name: 'A', src: 'other', stage: 'won', added: '2026-01-02', nl: true }, 'a won item keeps nl, drops a bad cid, the next step and a reason');
  eq(st.items.q7, { name: 'E b', src: 'other', stage: 'lost', why: 'other', added: '2026-01-05', closed: '2026-01-05' }, 'lost with no reason: other; closed not before added');
  eq(st.items.q8, { name: 'F', src: 'other', stage: 'new', added: '2026-01-05' }, 'an open item has no cid or closed day');
  eq(st.n, 9, 'n is past the highest id');
  ok(isEmptyState(sanitizeState(null)) && isEmptyState(sanitizeState([1, 2])), 'nonsense is an empty list');
  let big = { n: 1, items: {} }; for (let i = 1; i <= MAX_ITEMS + 5; i++) big.items['q' + i] = { name: 'P' + i, added: '2026-01-01' };
  eq(Object.keys(sanitizeState(big).items).length, MAX_ITEMS, `at most ${MAX_ITEMS} prospects`);
  throws(() => add(sanitizeState(big), { name: 'One more' }), /at most/, 'adding past the cap is refused');
}

// ---- matching a won prospect to the client on the statements ----
{
  let st = null;
  st = add(st, { name: 'Iris Sample', src: 'referral', via: 'oldhand, oscar', line: 'dvh' }, '2026-11-10').state;   // q1
  st = add(st, { name: 'Oscar Oldhand', src: 'inbound' }, '2026-11-10').state;   // q2: an old client's name: not matched
  st = add(st, { name: 'Terry Twin', src: 'event' }, '2026-09-20').state;        // q3: two clients by that name
  st = add(st, { name: 'Nell Newcomb', src: 'online' }, '2026-10-20').state;     // q4: no exact match, a last name in common
  for (const id of ['q1', 'q2', 'q3', 'q4']) st = act(st, { action: 'stage', id, stage: 'won', date: '2026-11-12' });
  let out = build(st, { referred: {} });
  const iris = find(out, 'Iris Sample');
  eq([iris.client, iris.match, iris.client_id], ['SAMPLE, IRIS M', 'auto', clientId('SAMPLE, IRIS M')], 'a won prospect is matched to the new client with the same name');
  eq(iris.policy, { family: 'Dental / Vision', carrier: 'Carrier B', product: 'Dental / Vision plan', since: '2026-12-01' }, 'the policy shown is the line they were looking at');
  ok(/On your statements: Dental \/ Vision with Carrier B from Dec 1, 2026/.test(iris.next_text), 'the row says where they are on the statements');
  eq(iris.credit, { id: clientId('SAMPLE, IRIS M'), by_id: clientId('OLDHAND, OSCAR'), by: 'OLDHAND, OSCAR' }, 'a referral from a client, won: credit it on Referrals');
  eq(build(st, { referred: { [clientId('SAMPLE, IRIS M')]: { c: 'x' } } }).people.find(p => p.id === 'q1').credit, null, '... unless Referrals has it already');
  const oscar = find(out, 'Oscar Oldhand');
  eq([oscar.client, oscar.match], [null, 'waiting'], 'a client on the books long before the prospect came in isn’t matched');
  const terry = find(out, 'Terry Twin');
  eq([terry.client, terry.match, terry.candidates.sort()], [null, 'ambiguous', ['TWIN, TERRY', 'TWIN, TERRY J']], 'two clients by that name: pick which');
  const nell = find(out, 'Nell Newcomb');
  eq([nell.client, nell.match, nell.candidates], [null, 'waiting', ['NEWCOMB, NORA']], 'no match: the new clients sharing a word of the name are suggested');
  eq([out.totals.won, out.totals.linked, out.totals.waiting], [4, 1, 3], 'won, linked, waiting');
  st = act(st, { action: 'link', id: 'q3', client: 'TWIN, TERRY J' });
  st = act(st, { action: 'link', id: 'q4', cid: clientId('NEWCOMB, NORA') });
  st = act(st, { action: 'link', id: 'q1', client: '' });
  eq([st.items.q3.cid, st.items.q1.nl, st.items.q1.cid], [clientId('TWIN, TERRY J'), true, undefined], 'linked by hand (a coded id, never the name); “not them” stops the match');
  ok(!JSON.stringify(st).includes('TWIN') && !JSON.stringify(st).includes('NEWCOMB'), 'no client name sits in the saved state');
  throws(() => act(st, { action: 'link', id: 'q3', cid: 'NOT-AN-ID' }), /invalid client id/, 'a bad coded id is refused');
  out = build(st);
  eq([find(out, 'Terry Twin').client, find(out, 'Terry Twin').match, find(out, 'Nell Newcomb').client, find(out, 'Iris Sample').client, find(out, 'Iris Sample').match],
    ['TWIN, TERRY J', 'linked', 'NEWCOMB, NORA', null, 'waiting'], 'the links show; the unlinked one waits');
  // a client linked to one prospect isn't matched to another with the same name
  let two = add(null, { name: 'Terry J Twin' }, '2026-09-20').state;
  two = add(two, { name: 'Terry Twin' }, '2026-09-20').state;
  two = act(two, { action: 'stage', id: 'q1', stage: 'won' }); two = act(two, { action: 'link', id: 'q1', client: 'TWIN, TERRY J' });
  two = act(two, { action: 'stage', id: 'q2', stage: 'won' });
  const o2 = build(two);
  eq([o2.people.find(p => p.id === 'q2').client, o2.people.find(p => p.id === 'q2').match], ['TWIN, TERRY', 'auto'], 'a client already linked is left for the other prospect');
}

// ---- due, stale, follow-ups and Home ----
{
  let st = null;
  st = add(st, { name: 'Due Today', src: 'referral', via: 'A Friend', next: TODAY, step: 'Call back' }, '2026-12-01').state;            // q1
  st = add(st, { name: 'Was Due', src: 'event', next: '2026-12-10' }, '2026-12-01').state;                                                // q2
  st = add(st, { name: 'Coming Up', src: 'inbound', next: '2026-12-17' }, '2026-12-01').state;                                            // q3
  st = add(st, { name: 'Gone Quiet', src: 'online' }, '2026-11-20').state;                                                               // q4
  st = add(st, { name: 'Just In', src: 'online' }, '2026-12-14').state;                                                                  // q5
  st = add(st, { name: 'Won Long Ago', src: 'mail' }, '2026-09-01').state;                                                               // q6
  st = act(st, { action: 'stage', id: 'q6', stage: 'won', date: '2026-10-20' }, '2026-10-20');
  const out = build(st, { fu: {} });
  eq(out.people.map(p => p.name), ['Was Due', 'Due Today', 'Coming Up', 'Gone Quiet', 'Just In', 'Won Long Ago'], 'the order: overdue, due, coming up, quiet longest, then won');
  const d = find(out, 'Was Due');
  eq([d.due, d.overdue, find(out, 'Due Today').due, find(out, 'Coming Up').due, find(out, 'Coming Up').in_days], [true, 5, true, false, 2], 'due and overdue days');
  eq([find(out, 'Gone Quiet').stale, find(out, 'Gone Quiet').idle, find(out, 'Just In').stale], [true, 25, false], 'no next step and quiet for two weeks: flagged');
  ok(/was due Dec 10, 2026 \(5 days ago\)/.test(d.next_text) && /Set one, or mark them lost/.test(find(out, 'Gone Quiet').next_text), 'the next step in words');
  ok(find(out, 'Won Long Ago').check && /check the application/.test(find(out, 'Won Long Ago').next_text), 'won with no policy for a month: check the application');
  const F = out.followups;
  eq(F.map(f => [f.client, f.prospect, f.status, f.due]), [['Won Long Ago', 'check', 'open', '2026-11-19'], ['Was Due', 'next', 'open', '2026-12-10'], ['Due Today', 'next', 'open', TODAY]],
    'Follow-ups: the win to check (from a month after) and the next steps due, oldest first');
  ok(F.every(f => f.kind === 'prospect' && /^[a-f0-9]{12}$/.test(f.id) && f.pid), 'each a prospect item with a coded id');
  ok(/^Call back\. A prospect \(new\), from a referral from A Friend\.$/.test(F[2].why), 'why: the step, the stage and where they came from');
  const marked = build(st, { fu: { [F[1].id]: { s: 'done', at: TODAY }, [F[2].id]: { s: 'snooze', until: '2026-12-20', at: TODAY } } }).followups;
  eq(marked.map(f => f.status), ['open', 'done', 'snoozed'], 'Follow-ups marks apply');
  const moved = act(st, { action: 'next', id: 'q2', next: '2026-12-16' });
  ok(!build(moved).followups.some(f => f.id === F[1].id), 'a next step moved to another day is a new call');
  const H = out.home;
  eq([H.title, H.due, H.stale, H.rows.map(r => [r.name, r.tag])], ['5 open prospects', 2, 1, [['Was Due', 'Overdue'], ['Due Today', 'Today'], ['Won Long Ago', 'Check'], ['Gone Quiet', 'No next step']]], 'Home: due first, then the win to check, then the quiet one');
  eq(H.funnel, '5 new', 'Home: the pipeline in a line');
  eq(build(null).home, null, 'no prospects: no Home card');
  eq([out.totals.open, out.totals.new, out.totals.due, out.totals.stale, out.totals.upcoming, out.totals.check], [5, 5, 2, 1, 1, 1], 'the totals');
}

// ---- conversion by source and by month ----
{
  let st = null;
  const mk = (name, src, added, stage, closed, reason) => {
    const r = applyAction(st, { action: 'add', name, src, date: added }, TODAY); st = r.state;
    if (stage) st = act(st, { action: 'stage', id: r.id, stage, date: closed, reason });
  };
  mk('Ref One', 'referral', '2026-10-01', 'won', '2026-10-11');        // 10 days
  mk('Ref Two', 'referral', '2026-10-05', 'won', '2026-11-04');        // 30 days
  mk('Ref Three', 'referral', '2026-11-01', 'lost', '2026-11-20', 'agent');
  mk('Ref Four', 'referral', '2026-12-01', 'appt', '2026-12-05');
  mk('Event One', 'event', '2026-11-15', 'lost', '2026-12-01', 'price');
  mk('Event Two', 'event', '2026-11-15', 'lost', '2026-12-02', 'price');
  mk('Event Three', 'event', '2026-11-15', 'won', '2026-12-10');       // 25 days
  mk('Last Year', 'inbound', '2025-06-01', 'won', '2025-07-01');       // 30 days, last year
  const out = build(st);
  const by = Object.fromEntries(out.by_source.map(s => [s.src, s]));
  eq(out.by_source.map(s => s.src), ['referral', 'event', 'inbound'], 'by source, most prospects first; unused sources left out');
  eq([by.referral.total, by.referral.open, by.referral.won, by.referral.lost, by.referral.rate, by.referral.avg_days], [4, 1, 2, 1, 67, 20], 'referrals: 2 of 3 decided won, 20 days on average');
  eq([by.event.rate, by.event.avg_days, by.event.lost_why], [33, 25, [{ why: 'price', label: LOST.price, n: 2 }]], 'events: a third won; lost on price');
  eq([out.totals.won, out.totals.lost, out.totals.rate, out.totals.avg_days], [4, 3, 57, 23.8], 'all time: win rate and average days to close');
  eq([out.totals.won_year, out.totals.lost_year, out.totals.rate_year, out.totals.avg_days_year, out.totals.added_year], [3, 3, 50, 21.7, 7], 'this year');
  eq(out.months.length, 12, 'twelve months');
  eq([out.months[11].month, out.months[11].now, out.months[0].month], ['2026-12', true, '2026-01'], 'from a year ago to this month');
  const m = Object.fromEntries(out.months.map(x => [x.month, x]));
  eq([m['2026-10'].added, m['2026-10'].won, m['2026-10'].rate, m['2026-10'].avg_days], [2, 1, 100, 10], 'October: 2 came in, 1 won in 10 days');
  eq([m['2026-11'].added, m['2026-11'].won, m['2026-11'].lost, m['2026-11'].rate], [4, 1, 1, 50], 'November: half of those decided won');
  eq([m['2026-12'].won, m['2026-12'].lost, m['2026-12'].rate, m['2026-12'].avg_days], [1, 2, 33, 25], 'December');
  eq(m['2026-03'].rate, null, 'a month with nothing decided has no rate');
}

// ---- Turning 65 ----
{
  let st = add(null, { name: 'Tess Turning', src: 't65', t65: 'p2', via: 'SAMPLE, IRIS M' }).state;
  st = act(st, { action: 'stage', id: 'q1', stage: 'appt' });
  const t65 = { people: [{ id: 'p2', name: 'Tess Turning', turns65: '2027-03', phase: 'soon', phase_label: 'Talk now' }] };
  const out = build(st, { t65 });
  eq(out.people[0].t65_person, { id: 'p2', name: 'Tess Turning', turns65: '2027-03', phase: 'soon', phase_label: 'Talk now' }, 'a prospect from Turning 65 shows their window');
  eq(out.by_t65, { p2: { id: 'q1', stage: 'appt', stage_label: 'Appointment' } }, 'Turning 65 can show who’s on Prospects, and where');
  eq(out.people[0].via_client, 'SAMPLE, IRIS M', 'who they came through is matched to a client');
  eq(build(st).people[0].t65_person, null, 'a Turning 65 entry deleted since: no window shown');
}

// ---- phone numbers, calls and many at once ----
{
  let st = add(null, { name: 'Pat Phone', src: 'online', phone: '+1 (303) 555-0142', next: TODAY, step: 'Call' }).state;
  const P = s => build(s).people[0], call = (s, o) => act(s, Object.assign({ action: 'call', id: 'q1' }, o));
  eq([P(st).phone, P(st).phone_fmt, P(st).tel, P(st).sms, P(st).to_call], ['3035550142', '(303) 555-0142', 'tel:+13035550142', 'sms:+13035550142', true], 'their own number, and due a call today');
  { let e = ''; try { add(null, { name: 'X', phone: '555-0142' }); } catch (x) { e = x.message; } eq(/10 digits/.test(e), true, 'a short number is refused'); }
  eq(P(act(st, { action: 'edit', id: 'q1', phone: '' })).phone, '', 'a number taken off');
  const vm = call(st, { out: 'vm' }), na = call(vm, { out: 'na', note: 'Try after 5' }), day = d => new Date(Date.parse(TODAY) + d * 864e5).toISOString().slice(0, 10);
  eq([P(vm).next, P(vm).step, P(vm).tries, P(vm).stage, P(vm).to_call], [day(3), 'Call', 1, 'new', false], 'a voicemail: the same step in three days');
  eq([P(na).next, P(na).tries, P(na).note, P(na).called], [day(1), 2, 'Try after 5', null], 'no answer: tomorrow, the second try, never counted as a contact');
  const ok1 = call(na, { out: 'ok', note: 'Wants two quotes' });
  eq([P(ok1).stage, P(ok1).tries, P(ok1).next, P(ok1).called, P(ok1).note, P(ok1).to_call], ['contacted', 0, null, TODAY, 'Wants two quotes · Try after 5', false], 'spoke: contacted, the count starts again, nothing left due');
  const meet = call(na, { out: 'meet', on: day(6) }), cb = call(meet, { out: 'cb', on: day(9) });
  eq([P(meet).stage, P(meet).next, P(meet).step], ['appt', day(6), 'Appointment'], 'an appointment on its day'); eq([P(cb).stage, P(cb).next, P(cb).step], ['appt', day(9), 'Call back'], 'a call back keeps the stage');
  eq([P(call(st, { out: 'no' })).stage, P(call(st, { out: 'no' })).reason_label, P(call(st, { out: 'no' })).no_call], ['lost', 'Not interested', false], 'not interested: lost');
  const dnc = call(st, { out: 'dnc' }); eq([P(dnc).stage, P(dnc).reason_label, P(dnc).closed, P(dnc).no_call, P(dnc).to_call, P(dnc).phone], ['lost', 'Asked not to be called', TODAY, true, false, '3035550142'], 'asked not to be called: closed, and still known by the number');
  for (const o of [{ out: 'meet' }, { out: 'cb', on: '2020-01-01' }, { out: 'zzz' }, {}]) { let e = ''; try { call(st, o); } catch (x) { e = x.message; } eq(!!e, true, `a call that can’t be: ${JSON.stringify(o)} (${e})`); }
  let e = ''; try { call(dnc, { out: 'na' }); } catch (x) { e = x.message; } eq(/already/.test(e), true, 'a closed one isn’t called');
  eq(sanitizeState(JSON.parse(JSON.stringify(na))), na, 'saved and read back the same');
  // many at once: all or none, and one Undo
  const R = applyAction(st, { action: 'many', items: [{ name: 'A One', src: 'mail', phone: '3035550101', next: TODAY, step: 'Call' }, { name: 'B Two', src: '', note: 'x' }] }, TODAY);
  eq([R.ids, Object.keys(R.state.items).length, R.state.items.q3.src, build(R.state).totals.to_call], [['q2', 'q3'], 3, 'other', 3], 'two added; one never called and with no day is due too');
  e = ''; try { applyAction(st, { action: 'many', items: [{ name: 'A' }, { name: '' }] }, TODAY); } catch (x) { e = x.message; } eq(/name/.test(e), true, 'one bad one: none is added');
  e = ''; try { applyAction(st, { action: 'many', items: Array.from({ length: 201 }, () => ({ name: 'A' })) }, TODAY); } catch (x) { e = x.message; } eq(/at most 200/.test(e), true, 'at most 200');
  eq(applyAction(R.state, { action: 'delete', ids: R.ids }, TODAY).state.items, st.items, 'and taken off together');
}

console.log(`prospects: ${n} checks passed`);
