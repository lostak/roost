'use strict';
// Call mode (the CALL MODE page block, the same in Roost and HiStak): which calls it makes and in what order, how a
// client with several follow-ups is one call, who is left out (no phone number, prospects, done or snoozed), what
// each outcome saves, the running tally's words and each card's why. The block is taken from the page itself
// (Roost index.html, HiStak app.js); with both repos checked out side by side it also checks that the script and the
// styles are byte-identical in the two. The same for the calls Annual reviews and Turning 65 make in Call mode: who
// is called, what each outcome sends, and that the real reviews.js and t65.js take it and Back restores it. This test is the same file in both repos (parity golden).
// Synthetic data only, no dependencies. Run: node test/callmode.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (root, f) => { const p = path.join(root, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null; };
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `missing ${a}`); return s.slice(i, j + b.length); };
const JS_A = '// ================= CALL MODE =================', JS_B = '// ================= CALL MODE end =================';
const CSS_A = '/* ==== call mode: begin', CSS_B = '/* ==== call mode: end ==== */';
const pageOf = root => { const js = read(root, 'app.js'); return js && js.includes(JS_A) ? { js, css: read(root, 'app.css') } : { js: read(root, 'index.html'), css: read(root, 'index.html') }; };
const page = pageOf(ROOT), block = cut(page.js, JS_A, JS_B);

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// the block's pure parts, with the page's helpers stubbed
const FU_KINDS = { ma_window: { tag: '90-day window', amt: 'initial at risk' }, chargeback: { tag: 'Chargeback', amt: 'clawed back' }, lapse: { tag: 'Residual stopped', amt: 'a year of residual' },
  cross_sell: { tag: 'Cross-sell', amt: '' }, review: { tag: 'Annual review', amt: 'residual a year' }, prospect: { tag: 'Prospect', amt: '' }, save: { tag: 'Save call', amt: 'at stake' } };
const doc = { addEventListener() {}, getElementById: () => null };
const B = new Function('document', 'FU_KINDS', 'fmtDate', 'esc', 'fmt0', 'fuItems', 'tcReachOf', 'fuCallMark', 'fuCallRevert', 'gotoView',
  `${block}\n; return { CM_OUT, CM_ORDER, CM_ORDER_RV, CM_ORDER_T6, CM_ORDER_NC, CM_ORDER_PQ, CM_SRC, CM_SAY, cmQueue, cmRvQueue, cmT6Queue, cmNcQueue, cmPqQueue, cmPqBody, cmRvBody, cmT6Body, cmNcBody, cmTally, cmWhy, cmDay };`)(doc, FU_KINDS, d => 'D' + d, s => String(s), v => '$' + v, () => [], () => null, null, null, null);

// ---- the queue ----
const reach = { 'ADAMS, AL': { phone_fmt: '(303) 555-0101', tel: 'tel:+13035550101', sms: 'sms:+13035550101?&body=' },
  'BAKER, BO': { phone_fmt: '(720) 555-0102', tel: 'tel:+17205550102', sms: '' }, 'CRUZ, CY': { phone_fmt: '(303) 555-0103', tel: 'tel:+13035550103' },
  'PROSPECT, PAT': { phone_fmt: '(303) 555-0109', tel: 'tel:+13035550109' } };
const it = (id, client, kind, extra = {}) => Object.assign({ id, client, kind, status: 'open', date: '2026-11-02' }, extra);
const items = [
  it('a1', 'ADAMS, AL', 'ma_window', { amount: 412.5, days_left: 30 }),
  it('d1', 'DIAZ, DAN', 'chargeback', { amount: 300 }),          // no phone number
  it('b1', 'BAKER, BO', 'lapse', { amount: 220.1 }),
  it('a2', 'ADAMS, AL', 'cross_sell', { family: 'Medicare', missing: 'dental' }),   // a second follow-up for Adams
  it('c1', 'CRUZ, CY', 'review', { amount: 180, status: 'done' }),   // done: not called
  it('c2', 'CRUZ, CY', 'save', { amount: 99.99, status: 'snoozed', why: 'Save call booked.' }),   // snoozed: not called
  it('p1', 'PROSPECT, PAT', 'prospect'),                          // prospects stay on Prospects
  it('e1', 'EVANS, EVE', 'lapse', { amount: 50 }),                // no phone number
  it('d2', 'DIAZ, DAN', 'cross_sell'),                            // Diaz again: still one client without a number
  it('a3', 'ADAMS, AL', 'lapse', { amount: 0.1 }),
];
const q = B.cmQueue(items, c => reach[c] || null);
eq(q.calls.map(c => c.client), ['ADAMS, AL', 'BAKER, BO'], 'the list\'s order; done, snoozed, prospects and clients with no number left out');
eq(q.calls[0].ids, ['a1', 'a2', 'a3'], 'every open follow-up of a client in one call, in the list\'s order');
eq(q.calls[0].kinds, ['ma_window', 'cross_sell', 'lapse'], 'each kind once');
eq(q.calls[0].amount, 412.6, 'the amounts added up, to the cent (412.50 + 0.10, no float dust)');
eq([q.calls[0].tel, q.calls[0].phone_fmt, q.calls[0].sms], [reach['ADAMS, AL'].tel, '(303) 555-0101', reach['ADAMS, AL'].sms], 'their own number');
eq([q.calls[1].amount, q.calls[1].sms], [220.1, ''], 'no Text link when there is no sms');
eq(q.no_phone, 2, 'Diaz and Evans have no number (Diaz counted once)');
eq(B.cmQueue([it('w1', 'ADAMS, AL', 'lapse', { rule: 'write' }), it('w2', 'EVANS, EVE', 'chargeback', { rule: 'write' }), it('b2', 'BAKER, BO', 'lapse')], c => reach[c] || null), { calls: [{ client: 'BAKER, BO', ids: ['b2'], kinds: ['lapse'], items: [it('b2', 'BAKER, BO', 'lapse')], amount: 0, phone_fmt: '(720) 555-0102', tel: 'tel:+17205550102', sms: '' }], no_phone: 0 }, 'somebody who left a Medicare plan is written to, not called');
eq(B.cmQueue([], () => null), { calls: [], no_phone: 0 });
eq(B.cmQueue(null, () => null), { calls: [], no_phone: 0 });
eq(B.cmQueue([it('x', 'ADAMS, AL', 'lapse')], () => ({ phone_fmt: '', tel: '' })).calls.length, 0, 'a reach with no tel is no number');
eq(B.cmQueue([it('x', 'CRUZ, CY', 'review', { status: 'open' })], c => reach[c]).calls[0].amount, 0, 'no amount: 0');

// ---- what each outcome saves ----
eq(B.CM_ORDER, ['reached', 'voicemail', 'noanswer', 'skip']);
eq(B.CM_OUT.reached.mark, { action: 'done' }, 'Reached: done');
eq(B.CM_OUT.voicemail.mark, { action: 'snooze', days: 3 }, 'a voicemail: back in 3 days');
eq(B.CM_OUT.noanswer.mark, { action: 'snooze', days: 1 }, 'no answer: back tomorrow');
eq(B.CM_OUT.skip.mark, null, 'Skip saves nothing');
// both apps' saves take 1-90 snooze days (followups.applyAction in HiStak, fuCallMark in Roost)
ok(Object.values(B.CM_OUT).every(o => !o.mark || o.mark.action === 'done' || (Number.isInteger(o.mark.days) && o.mark.days >= 1 && o.mark.days <= 90)), 'snooze days are whole days, 1-90');

// ---- the tally ----
const T = (...outs) => B.cmTally(outs.map(out => ({ out }))).text;
eq(T(), 'No calls yet');
eq(T('reached'), '1 call: 1 reached');
eq(T('reached', 'reached', 'voicemail', 'noanswer', 'skip'), '4 calls: 2 reached, 1 voicemail, 1 no answer · 1 skipped');
eq(T('voicemail', 'voicemail'), '2 calls: 2 voicemails');
eq(T('skip', 'skip'), 'No calls yet · 2 skipped', 'a skip is not a call');
eq(T('noanswer', 'bogus'), '1 call: 1 no answer', 'an unknown outcome is not counted');
eq(B.cmTally([{ out: 'reached' }, { out: 'noanswer' }, { out: 'skip' }]), { made: 2, reached: 1, voicemail: 0, noanswer: 1, skipped: 1, text: '2 calls: 1 reached, 1 no answer · 1 skipped' });

eq(T('kept', 'booked', 'callback', 'noanswer', 'skip'), '4 calls: 1 reviewed, 1 booked, 1 to call back, 1 no answer · 1 skipped', 'review calls');
eq(T('reached', 'appt', 'appt', 'voicemail'), '4 calls: 1 reached, 2 appointments, 1 voicemail', 'Turning 65 calls');
eq([B.cmTally([{ out: 'kept' }, { out: 'booked' }, { out: 'appt' }, { out: 'callback' }, { out: 'voicemail' }]).reached], [4], 'someone picked up in each but the voicemail');
eq(B.CM_SAY.map(x => x[0]).sort(), Object.keys(B.CM_OUT).sort(), 'every outcome has its words in the tally');

// ---- the reviews to call about: due now and not started, with a number ----
{
  const { buildReviews, applyAction } = require('../reviews.js');
  const today = '2026-11-10', pol = (client, family, residual) => ({ client, family, carrier: 'Synth Health', product: 'X', status: 'Yes', residual, residualPayments: 12, firstAdvance: '2025-01-01', firstResidual: '2025-02-01', lastResidual: '2026-01-01' });
  const names = ['ADAMS, AL', 'BAKER, BO', 'CRUZ, CY', 'DIAZ, DAN', 'EVANS, EVE', 'FOX, FAY'];
  const pols = names.map((c, i) => pol(c, 'Medicare Advantage', 600 - i * 60));
  let st = null; const log = (client, o, t) => { st = applyAction(st, Object.assign({ action: 'log', client }, o), t).state; };
  log('BAKER, BO', { outcome: 'noanswer' }, '2026-11-01');                       // tried: its retry has come
  log('CRUZ, CY', { outcome: 'noanswer' }, today);                               // tried today: not again yet
  log('EVANS, EVE', { outcome: 'kept' }, '2026-10-20');                          // reviewed
  log('FOX, FAY', { outcome: 'callback', on: '2026-11-20' }, '2026-11-05');      // a call back next week
  const D = buildReviews(st, pols, { today, asOf: today }), num = { phone_fmt: '(303) 555-0101', tel: 'tel:+13035550101', sms: '' };
  const Q = B.cmRvQueue(D.clients, c => (c === 'DIAZ, DAN' ? null : num));
  eq(Q.calls.map(c => c.client), ['BAKER, BO', 'ADAMS, AL'], 'the retry that is due first, then the one not started; tried today, booked for later and reviewed are left out');
  eq([Q.no_phone, Q.calls[1].amount, Q.calls[1].tel], [1, D.clients.find(c => c.client === 'ADAMS, AL').residual_year, num.tel], 'one with no number; the residual at stake and the number on the card');
  ok(Q.calls[1].amount > 0, 'a real amount');
  eq(B.cmRvQueue(null, () => num), { calls: [], no_phone: 0 });
  // what each outcome logs, taken by reviews.js itself; what Back sends puts the log back exactly
  const c = Q.calls[0], was = st.c[c.rv.id];
  const want = { kept: ['reviewed', null], booked: ['booked', '2026-11-17'], callback: ['callback', '2026-11-17'], voicemail: ['tried', null], noanswer: ['tried', null] };
  eq(B.CM_ORDER_RV.filter(o => o !== 'skip').sort(), Object.keys(want).sort(), 'every review outcome is checked here');
  for (const [out, [status, on]] of Object.entries(want)) {
    const body = B.cmRvBody(c, out, 'Synthetic note', '2026-11-17'), r = applyAction(st, body, today), row = buildReviews(r.state, pols, { today, asOf: today }).clients.find(x => x.id === c.rv.id);
    eq([row.status, row.on, row.last.note, row.due_now], [status, on, out === 'voicemail' ? 'Left a voicemail: Synthetic note' : 'Synthetic note', false], `reviews: ${out}`);
    eq(applyAction(r.state, { action: 'restore', id: c.rv.id, log: was }, today).state, st, `reviews: Back after ${out}`);
  }
  eq(B.cmRvBody(c, 'voicemail', '', ''), { action: 'log', id: c.rv.id, outcome: 'noanswer', note: 'Left a voicemail' }, 'a voicemail with no note still says so');
  eq(B.cmRvBody(c, 'kept', '', '2026-11-17'), { action: 'log', id: c.rv.id, outcome: 'kept' }, 'a day goes only with a booking or a call back');
}

// ---- the people turning 65 to call: due a call, on their own number or a client spouse's ----
{
  const { buildT65, applyAction } = require('../t65.js');
  const today = '2026-12-15'; let st = null;
  const add = o => { st = applyAction(st, Object.assign({ action: 'add' }, o), today).state; };
  add({ name: 'Closing, Carl', born: '1961-09', phone: '303.555.0111' });
  add({ name: 'Window, Wendy', born: '1962-03', rel: 'spouse', who: 'ADAMS, AL' });      // no number: Al's
  add({ name: 'Gap, Gina', born: '1961-07', rel: 'referral', who: 'BAKER, BO' });        // a referral: not Bo's number
  add({ name: 'Later, Lou', born: '1963-01', phone: '(303) 555-0112' });                 // not yet
  const D = buildT65(st, [{ client: 'ADAMS, AL' }, { client: 'BAKER, BO' }], { today });
  const T6 = new Function('tcReachOf', `${cut(page.js, 'function t6Reach(p){', '\n}')}; return t6Reach;`)(c => (reach[c] || null));
  const Q = B.cmT6Queue(D.people, T6);
  eq(Q.calls.map(c => [c.client, c.phone_fmt, c.via]), [['Closing, Carl', '(303) 555-0111', ''], ['Window, Wendy', '(303) 555-0101', 'ADAMS, AL']], 'the window closing soonest first; a spouse on the client\'s number, which the card says');
  eq([Q.no_phone, Q.first_none], [1, 'p3'], 'Gina has no number: the one Add phone numbers opens');
  eq([Q.calls[0].tel, Q.calls[0].sms, Q.calls[1].sms], ['tel:+13035550111', 'sms:+13035550111', ''], 'Text only on their own number');
  eq(B.cmT6Queue([], T6), { calls: [], no_phone: 0, first_none: null });
  const raw = p => new Function(`${cut(page.js, 'function t6Raw(p){', 'return o; }')}; return t6Raw;`)()(p);
  const c = Q.calls[0], want = { reached: ['contacted', today, null, false], appt: ['appt', today, null, false], voicemail: ['new', null, '2026-12-18', false], noanswer: ['new', null, '2026-12-16', false] };
  eq(B.CM_ORDER_T6.filter(o => o !== 'skip').sort(), Object.keys(want).sort(), 'every Turning 65 outcome is checked here');
  for (const [out, w] of Object.entries(want)) {
    const r = applyAction(st, B.cmT6Body(c, out), today), p = buildT65(r.state, [], { today }).people.find(x => x.id === 'p1');
    eq([p.stage, p.called, p.again, p.due], w, `turning 65: ${out}`);
    eq(applyAction(r.state, { action: 'restore', id: 'p1', item: raw(c.t6) }, today).state, st, `turning 65: Back after ${out} (their number too)`);
  }
}
eq(B.cmDay('2026-12-28', 7), '2027-01-04', 'a week on, over the year end');
{   // prospects: the ones prospects.js says to call, with a number; each outcome is one it takes
  const PQ = require('../prospects.js'), today = '2026-12-28';
  let st = null; for (const x of [{ name: 'Due Today', phone: '3035550101', next: today }, { name: 'No Number', next: today }, { name: 'Never Called', phone: '3035550102' }, { name: 'Next Week', phone: '3035550103', next: '2027-01-04' }]) st = PQ.applyAction(st, Object.assign({ action: 'add' }, x), today).state;
  const q = B.cmPqQueue(PQ.buildProspects(st, [], { today }).people);
  eq([q.calls.map(c => c.client), q.no_phone, q.first_none], [['Due Today', 'Never Called'], 1, 'q2'], 'due first, then the ones never called; one has no number');
  for (const out of B.CM_ORDER_PQ.filter(o => o !== 'skip')) { const b = B.cmPqBody(q.calls[0], out, 'said', '2027-01-05'); ok(PQ.applyAction(st, b, today).id === 'q1', `prospects.js takes ${out}`); }
}
{   // new clients: the ones due with a number, in the page's order; each outcome is one newclients.js takes
  const NC = require('../newclients.js'), today = '2026-12-28', id = NC.nameId('Pat New');
  const r = (name, o) => Object.assign({ id, name, client: null, call: true, step: 'card', risk: 354, tel: 'tel:+13035550143', phone_fmt: '(303) 555-0143', sms: 'sms:x', raw: null }, o);
  const Q = B.cmNcQueue([r('Pat New'), r('No Number', { tel: '' }), r('Later', { call: false }), r('Alice', { client: 'SAMPLE, ALICE', risk: 0 })]);
  eq([Q.calls.map(c => [c.client, c.amount, c.phone_fmt]), Q.no_phone], [[['Pat New', 354, '(303) 555-0143'], ['SAMPLE, ALICE', 0, '(303) 555-0143']], 1], 'who to call, and one with no number');
  const want = { good: { s: 'card', o: 'ok', d: today, n: 'x' }, help: { s: 'card', o: 'help', d: today, n: 'x', on: '2027-01-04' }, voicemail: { s: 'card', o: 'vm', d: today, n: 'x' }, noanswer: { s: 'card', o: 'na', d: today, n: 'x' } };
  eq(B.CM_ORDER_NC.filter(o => o !== 'skip').sort(), Object.keys(want).sort(), 'every new-client outcome is checked here');
  for (const out of Object.keys(want)) eq(NC.applyAction(null, B.cmNcBody(Q.calls[0], out, 'x', '2027-01-04'), today).state.c[id].t, [want[out]], out);
  eq(B.cmTally([{ out: 'good' }, { out: 'help' }, { out: 'noanswer' }]).text, '3 calls: 1 all good, 1 needs help, 1 no answer', 'added up');
}
eq(Object.keys(B.CM_SRC), ['followups', 'reviews', 't65', 'newclients', 'prospects', 'lists'], 'six lists');
ok(Object.values(B.CM_SRC).every(s => s.outs.every(o => B.CM_OUT[o]) && s.outs[s.outs.length - 1] === 'skip'), 'every list\'s outcomes exist, Skip last');

// ---- why ----
eq(B.cmWhy(items[0]), 'New Medicare Advantage written D2026-11-02: a check-in call keeps it past its first three months (30 days left).');
eq(B.cmWhy(Object.assign({}, items[0], { days_left: 1 })), 'New Medicare Advantage written D2026-11-02: a check-in call keeps it past its first three months (1 day left).');
eq(B.cmWhy(Object.assign({}, items[0], { days_left: 0 })), 'New Medicare Advantage written D2026-11-02: a check-in call keeps it past its first three months (last day).');
eq(B.cmWhy(items[1]), 'Charged back D2026-11-02 with no replacement on file. Find out what happened; a rewrite earns a fresh commission.');
eq(B.cmWhy(items[2]), 'Last residual D2026-11-02, nothing has replaced it. Save the policy or write a new one.');
eq(B.cmWhy(items[3]), 'Has Medicare but no dental. An easy review conversation.');
eq(B.cmWhy(items[5]), 'Save call booked.', 'reviews, saves: their own why');
eq(B.cmWhy(it('r', 'X', 'review')), 'A call on your list.');
ok(!/<[a-z/]/i.test(cut(block, 'function cmWhy(', '\n}')), 'no links or markup in the why: the card is for calling');
ok(!/onclick|onchange|data-click|style="|\.style\./.test(block), 'no inline handlers or styles in the block (HiStak\'s CSP)');

// ---- the page wires it ----
ok(/id="cmStartBtn" data-cm="start" hidden/.test(read(ROOT, 'index.html')), 'the Follow-ups page has the Call mode button, hidden until there are calls');
for (const [f, what] of [['renderFollowups', 'Follow-ups'], ['renderReviews', 'Annual reviews'], ['renderT65', 'Turning 65']])
  ok(/  cmSyncStart\(\);\n\}$/.test(cut(page.js, `function ${f}(`, '\n}')), `${what} keeps its count current`);
for (const src of ['reviews', 't65']) ok(new RegExp(`class="btn cm-start" type="button" data-cm="start" data-src="${src}" hidden`).test(read(ROOT, 'index.html')), `the ${src} page has the button, hidden until there are calls`);
ok(/function fuCallMark\(/.test(page.js) && /function fuCallRevert\(/.test(page.js), 'this app saves the marks its own way');
const css = cut(page.css, CSS_A, CSS_B);
ok(/\.cm-dial \.cm-call,\.cm-dial \.cm-txt\{display:none\}/.test(css) && /@media\(hover:none\),\(pointer:coarse\)\{\n  \.cm-dial \.cm-call,\.cm-dial \.cm-txt\{display:inline-flex\}\n  \.cm-num\{display:none\}/.test(css),
  'Call and Text links only on a touch screen; a computer shows the number (no Windows "which app" box for tel:)');
ok(/const touch=out==='reached'\?await cmTouch\(c\.client,note\)/.test(block) && /await cmUntouch\(s\.touch\)/.test(block), 'only a client reached is logged in Keep in touch, and Back takes it off');
ok(/<input id="cmNote" type="text" maxlength="140"/.test(block) && /if\(note\) body\.note=note;/.test(block), 'a note (one short line, as touch.js keeps it) goes with a client reached');
ok(/function cmHomeOn\(\)\{ return cmCount\(\)>0&&!!\(window\.matchMedia&&window\.matchMedia\('\(hover:none\),\(pointer:coarse\)'\)\.matches\); \}/.test(block)
  && /c\.cm\?'data-cm="start"'/.test(page.js), "Home's call card opens Call mode only on a touch screen with someone to call");
ok(/env\(safe-area-inset-top\)/.test(css) && /env\(safe-area-inset-bottom\)/.test(css), 'full screen on a phone, clear of the notch and the gesture bar');

// ---- the same in both apps ----
const other = ['../HiStak', '../histak', '../roost', '../Roost'].map(p => path.join(ROOT, p)).find(p => fs.existsSync(p) && path.resolve(p) !== path.resolve(ROOT));
if (other) {
  const o = pageOf(other);
  if (o.js && o.js.includes(JS_A)) {
    ok(cut(o.js, JS_A, JS_B) === block, 'the script is the same in both apps');
    ok(cut(o.css, CSS_A, CSS_B) === css, 'the styles are the same in both apps');
  }
}
console.log(`callmode: ${n} checks passed`);
