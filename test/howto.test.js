// "How do I add a birthday?": Ask and Search answer with the button itself (askbook.js HOWTO). Every button or box an answer
// names is looked for on the real pages, computer and phone, and "Show me" has to end on it, in sight. The same file in
// Roost and HiStak.   Run: node test/howto.test.js
'use strict';
const assert = require('assert');
const A = require('../askbook.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const on = s => A.howTo(s, () => true), head = s => (on(s) || {}).head || null;

// ---- what people ask, and the answer it has to find ----
for (const [want, l] of Object.entries({
  'Add a client': ['how do i add a client', 'How can I add a new customer?'], 'Add a policy you just sold': ['how do i add a policy', 'how do i mark a policy as sold', 'where do i enter an application', 'how do I log a new sale'],
  'Import a statement': ['how do i import a statement', 'how do i upload a pdf', 'can i scan a photo', 'where do i upload my commission statement'], 'Take out a statement': ['how do i delete a statement', 'how do i remove a wrong upload'],
  'Keep a copy, or bring one back': ['how do i back up my data', 'how do i restore a backup', 'how do i save a copy of everything', 'how do i move my data to a new computer'], 'Export to Excel': ['how do i export my clients to excel', 'how can i download a spreadsheet'],
  'Lock Roost on your phone': ['how do i lock the app', 'how do i set a pin', 'can i use my fingerprint', 'how do i protect my data'],
  'Hide dollar amounts': ['how do i hide my commissions', 'how do i hide the amounts', 'how can i cover the numbers', 'how do i keep a client from seeing what i earn', 'can i hide what i make', 'how do i show the amounts again'],
  'Dark or light': ['how do i turn on dark mode', 'how do i switch to light mode', 'where do i change the theme'], 'Change the color': ['how do i change the color'], 'Set your goal': ['how do i change my goal', 'where do i set my income goal', 'how do i set a target'],
  'Add birthdays, phones and addresses': ['how do i add a birthday', 'how do i change a phone number', 'where do i put in an email address', 'how do i add a phone number for a client', "how do i add a client's phone number"], 'Add an appointment': ['how do i add an appointment', 'how do i book a meeting'], 'Add a to-do': ['how do i add a to do', 'how do i set a reminder', 'how do I create a task'],
  'Add a prospect': ['how do i add a prospect', 'where do i enter a lead'], 'Add somebody turning 65': ['how do i add someone turning 65'], 'Log a drive or a cost': ['how do i add an expense', 'how do i log my miles', 'where do i put in a receipt'], 'Log a Scope of Appointment': ['how do i add a scope of appointment', 'how do i log an soa'],
  'Raise a dispute': ['how do i write a dispute letter', 'how do i open a dispute'], 'Keep your licenses and certifications': ['how do i add my license', 'where do i enter my ahip'], 'Type in your contract rates': ['how do i set my contract rate', 'where do i enter my rates'], 'Note a referral': ['how do i add a referral'],
  'Set up your taxes': ['how do i set my tax rate', 'where do i change my filing status'], 'Mark a tax payment as paid': ['how do i mark a tax payment', 'how do i record my quarterly taxes as paid'], 'Check your 1099s': ['where can i check my 1099', 'how do i enter a 1099'], 'A report for your accountant': ['how do i print my taxes', 'how do i share with my accountant'],
  'Write to your clients': ['how do i send a text to a client', 'how do i text all my clients', 'how do i message everybody'], 'Your own birthday message': ['how do i write a birthday message', 'how do i change my messages'], 'Ask for a referral': ['how do i ask for a referral', 'how do i ask clients for referrals'], 'Write letters': ['how do i send birthday cards', 'how do i write letters'], 'Print address labels': ['how do i print address labels'], 'Make a call list': ['how do i make a call list'], 'Log a call': ['how do i log a call'],
  'Write a note on a client': ['how do i add a note to a client', 'where do i write a note'], 'Put two spellings together': ['how do i merge two clients', 'how do i combine duplicate names'], 'Label a client': ['how do i add a label to a client', 'how do i tag a client'], 'Find anybody': ['how do i find a client', 'where can i look up a phone number'], 'Find a policy': ['how do i find a policy', 'how do i look up a policy number'],
  'Choose your pages': ['how do i pin a page', 'how do i rearrange the menu'], 'Take the tour': ['how do i take the tour'], 'Ask for help': ['how do i contact support', 'how do i report a bug'], 'Your agenda in your own calendar': ['how do i sync with my google calendar', 'how do i connect to outlook calendar'], 'Print a page': ['how do i print a client page', 'how do i print this page'],
  'On your phone': ['how do i use this on my phone'], 'Sign out': ['how do i sign out', 'how do i log out'], 'Change your password': ['how do i change my password'], 'Teach it a carrier': ['how do i add a carrier', 'how do i fix a carrier name'], 'What one client has paid you': ['how do i see what a client paid me'],
})) for (const q of l) eq(head(q), want, q);
eq([...new Set(A.HOWTO.map(x => x[1]))].filter(h => !A.HOWTO.some(x => x[1] === h && on)).length, 0);
// not a button: work, a question about the book, something to add
for (const q of ['how do i get more clients', 'how can i find more leads', 'how can i make more money', 'how do i get new clients', 'how much did i make', 'can i write off my car', 'add a client', 'call alice friday at 2', 'i need to call alice', 'what is my goal', 'where is my money going', 'how do i']) eq(head(q), null, q);
// what only one of the two apps has is said only there
eq((A.howTo('how do i change my password', () => false) || null), null); ok(/address/.test(A.howTo('how do i use this on my phone', s => s === '#settingsBtn').line)); ok(/Phone sync/.test(A.howTo('how do i use this on my phone', s => s === '#phoneSyncBtn').line));
// with an empty book it still says how to begin
eq(A.ask('how do i import a statement', null, {}).kind, 'howto'); ok(A.ask('how do i add a birthday', { series: [] }, {}).asks);

// "help" lists them all, "how do I add" the ones that add; a whole question has its own answer, and other words no list
eq(A.howtos('help', () => false).length, A.HOWTO.filter(x => !x[5]).length); eq(A.howtos('how do i', () => true).length, A.HOWTO.length); ok(A.howtos('how do i add', () => false).length > 6 && A.howtos('how do i add', () => false).slice(0, 7).every(a => /^Add/.test(a.head))); for (const a of A.howtos('help', () => true)) eq(A.howTo('How do I: ' + a.head, () => true).head, a.head); eq(A.howtos('how much did i make'), null); eq(A.howtos('helping hands'), null);

// ---- on the real pages ----
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log(`howto: ${n} checks passed (no browser here: the pages were not tried)`); return; }
  const { HOME, start, cookieFor } = require('./fixtures/realapp.js'); await start();
  const b = await chromium.launch(), bad = [];
  try {
    for (const width of [1280, 390]) {
      const ctx = await b.newContext({ viewport: { width, height: 800 }, ...(width < 500 ? { hasTouch: true, isMobile: true } : {}) }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
      await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } const f = window.fetch; window.fetch = function (u, o) { if (typeof u === 'string' && u.startsWith('/api/data') && !u.includes('sample')) u = u + (u.includes('?') ? '&' : '?') + 'sample=1'; return f.call(this, u, o); }; });
      await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
      // what is written on a page: its text and the names of its buttons
      const READ = () => { const t = []; for (const e of document.querySelectorAll('button,a,summary,h2,h3,label,[aria-label]')) { t.push((e.textContent || '').replace(/\s+/g, ' ').trim(), (e.getAttribute('aria-label') || '').trim(), (e.textContent || '').replace(/[^\x20-\x7e’]/g, '').replace(/\s+/g, ' ').trim()); } return t; };
      const list = await p.evaluate(() => AskBook.HOWTO.filter(x => !x[5] || document.querySelector(x[5])).map(x => ({ kind: 'howto', head: x[1], line: x[2], view: x[3], at: x[4], rows: [] }))); ok(list.length > 35, String(list.length));
      await p.evaluate(() => openClient(DATA.clients.list[3].client, 'clients')); await p.waitForTimeout(150); const client = new Set(await p.evaluate(READ)); await p.evaluate(() => ppOpen(lsData().people.find(x => x.on).id)); for (const b of await p.evaluate(() => [...document.querySelectorAll('#ppBg .pp-list button')].map(b => b.firstChild.data.trim()))) client.add(b); await p.evaluate(() => ppClose()); const all = new Set(client); for (const x of await p.evaluate(() => cmdkCommands().map(c => c.label))) { all.add(x); all.add(x.split(',')[0]); }
      const seen = new Map();
      for (const v of new Set(list.map(x => x.view).filter(Boolean))) { await p.evaluate(v => gotoView(v), v); await p.waitForTimeout(80); ok(await p.evaluate(v => !!document.querySelector(`#nav a[data-view="${v}"]`), v), `no page ${v}`); const t = new Set(await p.evaluate(READ)); seen.set(v, t); for (const x of t) all.add(x); }
      for (const a of list) {
        for (const m of a.line.matchAll(/“([^”]+)”/g)) { n++; if (!all.has(m[1])) bad.push(`${width} ${a.head}: nothing says “${m[1]}”`); }
        if (!a.at) continue;
        await p.evaluate(() => { gotoView('overview'); window.scrollTo(0, 0); }); await p.evaluate(a => howShow(a), a);
        const r = await p.waitForFunction(() => { const e = document.querySelector('.how-ring'); if (!e) return null; if (e.checkVisibility && !e.checkVisibility()) return null; const q = e.getBoundingClientRect(), v = document.querySelector('.view.active'); return { view: v ? v.id.slice(5) : '', top: Math.round(q.top), bottom: Math.round(q.bottom), left: Math.round(q.left), right: Math.round(q.right), h: innerHeight, w: innerWidth, id: e.id || e.className }; }, null, { timeout: 4000 }).then(h => h.jsonValue(), () => null);
        n++; if (!r) { bad.push(`${width} ${a.head}: nothing to show`); continue; }
        if (a.view && r.view !== a.view) bad.push(`${width} ${a.head}: on ${r.view}, not ${a.view}`);
        if (!(r.bottom > 0 && r.top < r.h)) await p.waitForTimeout(700); const q = await p.evaluate(() => { const e = document.querySelector('.how-ring'), r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });
        if (!(q.bottom > 0 && q.top < r.h && q.right > 0 && q.left < r.w)) bad.push(`${width} ${a.head}: out of sight ${JSON.stringify(q)}`);
        await p.evaluate(() => document.querySelectorAll('.how-ring').forEach(x => x.classList.remove('how-ring')));
      }
      // Search: the answer on top, and a tap on it goes there
      await p.evaluate(() => { gotoView('overview'); openCmdk(); }); await p.fill('#cmdkInput', 'how do i add a birthday'); await p.waitForSelector('#cmdkList .ask-card');
      ok(/Show me/.test(await p.textContent('#cmdkList .ask-card .ask-go'))); ok(!/Open Keep/.test(await p.textContent('#cmdkList .ask-card'))); await p.click('#cmdkList .ask-card'); await p.waitForSelector('#tcPasteBtn.how-ring');
      // "help": the whole list, each on one line with how below it, and a tap shows all of it with Show me
      await p.evaluate(() => { document.querySelectorAll('.how-ring').forEach(x => x.classList.remove('how-ring')); gotoView('overview'); openCmdk(); }); await p.fill('#cmdkInput', 'help'); await p.waitForFunction(() => document.querySelectorAll('#cmdkList .cmdk-item').length > 30); { const h = await p.evaluate(() => [...new Set([...document.querySelectorAll('#cmdkList .cmdk-item')].slice(1, 30).map(x => Math.round(x.getBoundingClientRect().height)))]); eq(h.length, 1, `rows of one height: ${h}`); }
      await p.fill('#cmdkInput', 'how do i add'); await p.evaluate(() => [...document.querySelectorAll('#cmdkList .cmdk-item')].find(x => /^.?Add a to-do/.test(x.textContent.trim().replace(/^\?\s*/, ''))).click()); await p.waitForFunction(() => /With a time on it/.test((document.querySelector('#cmdkList .ask-card') || {}).textContent || '')); await p.click('#cmdkList .ask-card'); await p.waitForSelector('#agNewBtn.how-ring');
      // Insights: the same as a reply; a tap on the button takes the ring off
      await p.evaluate(() => { document.querySelectorAll('.how-ring').forEach(x => x.classList.remove('how-ring')); gotoView('insights'); }); await p.fill('#aiAskInput', 'How do I add an appointment?'); await p.press('#aiAskInput', 'Enter'); await p.waitForSelector('#aiChat .ask-open'); eq((await p.textContent('#aiChat .ask-open')).trim(), 'Show me'); await p.click('#aiChat .ask-open');
      await p.waitForSelector('#agApptBtn.how-ring'); await p.evaluate(() => document.querySelector('#agApptBtn').click()); eq(await p.evaluate(() => document.querySelectorAll('.how-ring').length), 0, 'the ring is gone once it is pressed');
      eq(errs, []); await ctx.close();
    }
    // before the first statement there are no pages yet: it says so, and points at the way in
    { const { request } = require('./fixtures/realapp.js'), { buildSummary } = require('../aggregate.js'), none = Object.assign({}, JSON.parse((await request('GET', '/api/data')).body), buildSummary([], {}));
      const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); await ctx.addCookies(cookieFor()); const p = await ctx.newPage(); await p.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(none) })); await p.goto(HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.series); await p.waitForTimeout(200);
      for (const [q, sel, says] of [['how do i add a birthday', '.ab-main', /once your first statement is in/], ['how do i restore a backup', '.bb-new [data-bb]', /Used it before/], ['how do i import a statement', '.ab-main', /drop it in/]]) { await p.evaluate(() => { document.querySelectorAll('.how-ring').forEach(x => x.classList.remove('how-ring')); openCmdk(); }); await p.fill('#cmdkInput', q); await p.waitForSelector('#cmdkList .ask-card'); ok(says.test(await p.textContent('#cmdkList .ask-card')), q); await p.click('#cmdkList .ask-card'); await p.waitForSelector(sel + '.how-ring', { timeout: 4000 }); n++; }
      await ctx.close(); }
  } finally { await b.close(); }
  eq(bad, []); console.log(`howto: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
