'use strict';
// Call mode (the CALL MODE page block, the same in Roost and HiStak): which calls it makes and in what order, how a
// client with several follow-ups is one call, who is left out (no phone number, prospects, done or snoozed), what
// each outcome saves, the running tally's words and each card's why. The block is taken from the page itself
// (Roost index.html, HiStak app.js); with both repos checked out side by side it also checks that the script and the
// styles are byte-identical in the two. This test is the same file in both repos (parity golden).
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
  `${block}\n; return { CM_OUT, CM_ORDER, cmQueue, cmTally, cmWhy };`)(doc, FU_KINDS, d => 'D' + d, s => String(s), v => '$' + v, () => [], () => null, null, null, null);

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

// ---- why ----
eq(B.cmWhy(items[0]), 'New Medicare Advantage written D2026-11-02: a check-in call keeps it past day 90 (30 days left).');
eq(B.cmWhy(Object.assign({}, items[0], { days_left: 1 })), 'New Medicare Advantage written D2026-11-02: a check-in call keeps it past day 90 (1 day left).');
eq(B.cmWhy(Object.assign({}, items[0], { days_left: 0 })), 'New Medicare Advantage written D2026-11-02: a check-in call keeps it past day 90 (last day).');
eq(B.cmWhy(items[1]), 'Charged back D2026-11-02 with no replacement on file. Find out what happened; a rewrite earns a fresh commission.');
eq(B.cmWhy(items[2]), 'Last residual D2026-11-02, nothing has replaced it. Save the policy or write a new one.');
eq(B.cmWhy(items[3]), 'Has Medicare but no dental. An easy review conversation.');
eq(B.cmWhy(items[5]), 'Save call booked.', 'reviews, saves: their own why');
eq(B.cmWhy(it('r', 'X', 'review')), 'A call on your list.');
ok(!/<[a-z/]/i.test(cut(block, 'function cmWhy(', '\n}')), 'no links or markup in the why: the card is for calling');
ok(!/onclick|onchange|data-click|style="|\.style\./.test(block), 'no inline handlers or styles in the block (HiStak\'s CSP)');

// ---- the page wires it ----
ok(/id="cmStartBtn" data-cm="start" hidden/.test(read(ROOT, 'index.html')), 'the Follow-ups page has the Call mode button, hidden until there are calls');
ok(/cmSyncStart\(\);\n\}/.test(page.js.slice(page.js.indexOf('function renderFollowups('))), 'Follow-ups keeps its count current');
ok(/function fuCallMark\(/.test(page.js) && /function fuCallRevert\(/.test(page.js), 'this app saves the marks its own way');
const css = cut(page.css, CSS_A, CSS_B);
ok(/\.cm-dial \.cm-call,\.cm-dial \.cm-txt\{display:none\}/.test(css) && /@media\(hover:none\),\(pointer:coarse\)\{\n  \.cm-dial \.cm-call,\.cm-dial \.cm-txt\{display:inline-flex\}\n  \.cm-num\{display:none\}/.test(css),
  'Call and Text links only on a touch screen; a computer shows the number (no Windows "which app" box for tel:)');
ok(/const touch=out==='reached'\?await cmTouch\(c\.client,note\)/.test(block) && /await cmUntouch\(l\.touch\)/.test(block), 'only a client reached is logged in Keep in touch, and Back takes it off');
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
