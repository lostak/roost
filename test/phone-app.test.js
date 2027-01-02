'use strict';
// Phone parity: Roost for Android must be lossless (Bradley, Dec 18 2026: "The mobile versions of the projects should be
// lossless"). The page the Android app ships (android/scripts/build-web.js: Roost's own index.html + Roost Mobile's
// runtime + the Android shim) is opened at Pixel 10 size (412x923 CSS px, touch) with a fake Android bridge that hands
// it the synthetic demo book, as Roost on the desktop does over Tailscale. Next to it, Roost's desktop page is opened at
// 1360px. The shared rules (test/phoneparity.js, the same file in HiStak) then check:
//  - every page in the desktop menu is in the phone's menu, and a tap on it in the drawer opens that page with its
//    heading on screen, the drawer closed and nothing scrolling sideways; the drawer's links are one height;
//  - every app-bar control of the desktop is on the phone's app bar or has a named home on the phone (PHONE_HOMES);
//  - every Search (command menu) action of the desktop is on the phone, except the few LEFT_OUT ones, each with a reason;
//  - nothing a page asks of Roost is left unanswered on the phone ("Not available in Roost Mobile"), except the
//    laptop-only calls in LAPTOP_ONLY.
// Then the phone homes themselves work: the Sync & data dialog's Export ZIP, Excel, Dark / light, Color theme and
// Tour buttons; a chart's download button saves a PNG through the phone's Downloads (a download= link does nothing in an
// Android WebView); and MainActivity pads the page by the status bar, nav bar and camera cutout.
// Needs Playwright and mobile/vendor (see mobile/README.md); without them it prints "skipped" (SWEEP_REQUIRED=1 fails).
// Run: node test/phone-app.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const required = process.env.SWEEP_REQUIRED === '1';
const skip = why => { if (required) { console.error('phone-app: ' + why); process.exit(1); } console.log('phone-app: skipped (' + why + ')'); process.exit(0); };
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { skip('Playwright not installed'); }
const ROOT = path.join(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'mobile', 'vendor', 'pako-2.1.0'))) skip('mobile/vendor missing (see mobile/README.md)');

const P = require('./phoneparity.js');
const demo = require(path.join(ROOT, 'docs', 'demo-data.js'));
const { buildAndroidPage } = require(path.join(ROOT, 'android', 'scripts', 'build-web.js'));

// Desktop app-bar controls (aria-label) and where each one is on the phone, when it isn't on the phone's app bar.
const PHONE_HOMES = {
  '↥ Upload': 'button[aria-label="Upload statements"]',     // the same upload, with a shorter phone label
  'Refresh': '#rmSyncBtn',                                   // Sync pulls the latest from the desktop (a refresh on the phone)
  'Export': '#rmSyncModal button[onclick*="exportZip"]',
  'Phone sync': '#rmSyncBtn',                                // the laptop makes the phone file; the phone reads it with Sync
  'Take the tour': '#rmSyncModal button[onclick*="startTour"]',
  'Color theme': '#rmAccBtn',
  'Hide amounts': '#rmSyncModal [data-hm]',
  'Toggle dark or light theme': '#rmSyncModal button[onclick="toggleTheme()"]',
};
// Search actions the phone leaves out on purpose.
const LEFT_OUT = {
  'Phone sync: save a one-time copy': 'the laptop makes the phone file; the phone reads it with Sync',
  'Phone sync: set auto-save location': 'a folder on the laptop; the phone reads it with Sync',
};
// /api calls the phone answers "Not available" on purpose: they work on the laptop's files.
const LAPTOP_ONLY = ['/api/organize', '/api/dev-unlock', '/api/data-key'];   // data-key: only asked where fresh.js runs, on a server's page

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const syncB64 = zlib.gzipSync(JSON.stringify({ v: 1, made: '2026-12-01T15:00:00Z', source: 'Roost', records: require('./fixtures/near.js')(demo.recs), config: {} })).toString('base64');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-phone-'));
  const phoneFile = path.join(tmp, 'android.html');
  fs.writeFileSync(phoneFile, buildAndroidPage(path.join(tmp, 'base.html'), true));
  fs.copyFileSync(path.join(ROOT, 'sheetread.js'), path.join(tmp, 'sheetread.js'));
  fs.copyFileSync(path.join(ROOT, 'leadread.js'), path.join(tmp, 'leadread.js'));   // it stands beside the page in the app
  fs.copyFileSync(path.join(ROOT, 'card.js'), path.join(tmp, 'card.js'));
  let browser;
  try { browser = await chromium.launch(); } catch (e) { skip('no browser for Playwright: ' + String(e.message).split('\n')[0]); }
  let n = 0;
  const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a));
  const ok = (c, m) => { assert.ok(c, m); n++; };
  try {
    // ---- the desktop page (1360px) on the same demo book, as the sweep opens it ----
    const desk = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
    const deskErrors = []; desk.on('pageerror', e => deskErrors.push(e.message));
    await desk.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.pathname === '/' || u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: read('index.html') });
      if (u.pathname === '/api/data') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(demo.summary()) });
      if (u.pathname.startsWith('/vendor/')) { const f = path.join(ROOT, u.pathname); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); }
      if (u.pathname.startsWith('/api/')) return r.fulfill({ contentType: 'application/json', body: '{}' });
      return r.abort();
    });
    await desk.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); } catch (e) {} });
    await desk.goto('http://roost.test/');
    await desk.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.clients && DATA.clients.list && DATA.clients.list.length > 0, null, { timeout: 30000 });
    const D = await desk.evaluate(P.inventory);

    // ---- the Android page at Pixel 10 size, with a fake Android bridge ----
    const phone = await browser.newPage({ viewport: P.PIXEL10, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const errors = []; phone.on('pageerror', e => errors.push(e.message));
    await phone.addInitScript(b64 => {
      window.__saved = []; window.__missing = [];
      const cb = (id, v) => setTimeout(() => window.__roostCb(id, v), 20);
      window.RoostAndroid = {
        sharedStatements: () => '[]', waitingStatements: () => 0, hasPicture: () => false, hasWords: () => false,
        version: () => '2.9.9', load: () => '{}', save: () => {},
        fetchDesktopSync: id => cb(id, JSON.stringify({ name: 'roost-sync.json.gz', modified: '2026-12-01T15:00:00Z', host: 'desktop' })),
        readDesktopSync: () => b64, syncFileInfo: () => 'null', readSyncFile: () => '', clearSyncFile: () => {}, pickSyncFile: id => cb(id, 'null'),
        bars: (c, d) => { (window.__bars = window.__bars || []).push([c, d]); }, print: t => { (window.__prints = window.__prints || []).push(t); return 'ok'; },
        widget: t => { (window.__widget = window.__widget || []).push(JSON.parse(t)); }, lockState: () => window.__lock || 'no', lockSet: (cb, on) => { window.__asked = on; if (!window.__say) { window.__lock = on ? 'on' : 'off'; } setTimeout(() => window.__roostCb(cb, window.__lock), 20); }, widgetState: () => window.__widSt || 'can', addWidget: () => { window.__added = (window.__added || 0) + 1; return true; },
        reminders: t => { (window.__rem = window.__rem || []).push(JSON.parse(t)); }, remindLater: (id, m) => { window.__nap = [id, m]; }, remindAllowed: () => true, remindAsk: id => cb(id, 'ok'), remindSettings: () => {},
        keepReceipt: (b, used) => { window.__pic = b; window.__used = used; return '0123456789abcdef'; }, readReceipt: id => (window.__pic && id === '0123456789abcdef' ? window.__pic : null), waitingReceipts: () => (window.__pic ? 1 : 0),
        fetchReceipt: (id, p) => cb(id, 'away'), sendReceipts: id => cb(id, JSON.stringify({ sent: 0, waiting: 1, error: 'off' })),
        keyboard: () => { window.__kb = document.activeElement.id; }, takeOpen: () => { const w = window.__want || ''; window.__want = ''; return w; },
        saveDownload: (name, data) => { window.__saved.push({ name, bytes: atob(data).length, data: /\.zip$/.test(name) ? data : '' }); return 'ok'; },
      };
      try { localStorage.setItem('roost.tourSeen', '1'); } catch (e) {}
    }, syncB64);
    await phone.route(u => !u.href.startsWith('file:'), r => r.abort());   // offline: the app ships everything it needs
    await phone.goto('file://' + phoneFile);
    // the app syncs from the desktop when it opens (MainActivity); here the test taps Sync
    await phone.waitForFunction(() => window.RM && RM.readyP, null, { timeout: 20000 });
    await phone.evaluate(() => RM.readyP.then(() => { window.__roostAuto = 1; return RM.sync(); }));
    await phone.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.clients && DATA.clients.list && DATA.clients.list.length > 0, null, { timeout: 30000 });
    await phone.evaluate(() => { RM.closeSync && RM.closeSync();
      const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (r.status === 404) window.__missing.push(String(u)); return r; }; });
    const Ph = await phone.evaluate(P.inventory);
    ok(Ph.width === 412 && Ph.phone, `the phone page is ${Ph.width}px wide with the phone layout`);

    // 1. menu: the same pages, each opened by a tap in the drawer
    P.compareMenus(D, Ph, ok);
    const sweep = await P.tapEveryPage(phone, D.views);
    P.checkTaps(sweep, ok, 'Roost for Android');

    // 2. app bar: on the phone's bar, or at its named home
    await P.checkAppBar(phone, D, Ph, PHONE_HOMES, ok);

    // 3. Search actions
    P.checkActions(D, Ph, LEFT_OUT, ok);

    // 3b. every line of it fits a phone
    await P.checkWords(phone, ok, 'Roost for Android');

    // a statement taken out on the phone is in no figure, stays out after a sync, and comes back (aside.js through mobile-runtime.js)
    const st = () => phone.evaluate(() => ({ n: DATA.statement_count, net: Math.round(DATA.years.reduce((t, y) => t + y.net, 0) * 100), out: DATA.review.set_aside.length, first: DATA.review.all[0] })), st0 = await st();
    await phone.evaluate(() => { gotoView('review'); const d = document.querySelector('#saList .sa-year'); if (!d.open) d.querySelector('summary').click(); }); await phone.locator('#saList [data-sa=out]').first().tap();
    await phone.waitForFunction(n => DATA.statement_count === n - 1, st0.n, { timeout: 60000 }); const st1 = await st();
    ok(st1.out === 1 && st1.net === st0.net - Math.round(st0.first.net * 100), `one statement taken out on the phone: ${JSON.stringify([st0, st1])}`);
    await phone.evaluate(() => RM.sync()); ok((await st()).out === 1, 'a sync leaves it out');
    await phone.evaluate(() => { RM.closeSync && RM.closeSync(); gotoView('review'); }); await phone.locator('#saList [data-sa=back]').first().tap(); await phone.waitForFunction(n => DATA.statement_count === n, st0.n, { timeout: 60000 });
    assert.deepStrictEqual(await st(), st0, 'and put back'); n++;

    // a save shows on its button at once, before the phone starts on its numbers, and lets go after (the SAVING block)
    const press = await phone.evaluate(async () => { gotoView('newclients'); const x = ncData().people.find(r => r.status !== 'aside' && r.step); ncOpen(x.id); const b = document.querySelector('#ncBg [data-o=na]'), seen = []; let drawn = 0;
      new MutationObserver(() => { seen.push(b.classList.contains('saving')); if (seen.length === 1) requestAnimationFrame(() => { drawn = document.body.contains(b) ? 1 : -1; }); }).observe(b, { attributes: true, attributeFilter: ['class'] });
      b.click(); for (let i = 0; i < 5; i++) await null; const at = b.classList.contains('saving');   // once it has its turn, and before anything is drawn
      for (let i = 0; i < 200 && document.getElementById('ncBg'); i++) await new Promise(r => setTimeout(r, 25)); await new Promise(r => setTimeout(r, 200)); return [at, drawn, document.querySelectorAll('.saving').length]; });
    eq(press, [true, 1, 0], 'a press on No answer: shown at once, drawn before the work, gone after');

    // the AI page says where the summary is, and never asks a phone for a key, a config file or a restart
    const ai = await phone.evaluate(async () => { gotoView('insights'); await aiSummarize(); document.querySelector('#aiAskInput').value = 'How am I doing?'; await aiAsk();
      return ['#aiSetup', '#aiSummary', '#aiChat'].map(q => document.querySelector(q).textContent.replace(/\s+/g, ' ').trim()); });
    for (const t of ai) ok(!/API|key|config|restart|environment/i.test(t), 'the AI page on a phone: ' + t);
    for (const t of ai.slice(0, 2)) ok(/Roost on your desktop/.test(t), 'the AI summary on a phone: ' + t);
    // a question is answered on the phone itself (askbook.js); one it can't answer says so and offers some it can
    ok(/(Up|Down) \d+%Take-home pay: .*same weeks/.test(ai[2]), 'a question answered on the phone: ' + ai[2]);
    const lost = await phone.evaluate(async () => { document.querySelector('#aiChat').textContent = ''; document.querySelector('#aiAskInput').value = 'why is the sky blue'; await aiAsk(); return document.querySelector('#aiChat').textContent; });
    ok(/I don't know what "sky blue" means here/.test(lost) && /How much did I make this year\?/.test(lost) && !/key|config/i.test(lost), 'a question it can\'t answer: ' + lost);

    // the home screen widget: the next two weeks of the agenda, and the places its rows and the icon's shortcuts open
    const day = async () => { await phone.waitForTimeout(700); return phone.evaluate(() => window.__widget[window.__widget.length - 1].items); };
    const agenda = await phone.evaluate(() => { const last = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10); return DATA.agenda.items.filter(i => i.date <= last).map(i => [i.id, i.title, i.date, i.task]); });
    ok(agenda.length > 3 && JSON.stringify((await day()).map(i => [i.id, i.title, i.date, i.task])) === JSON.stringify(agenda.slice(0, 200)), `the widget has the agenda's next two weeks (${agenda.length} lines)`);
    await phone.evaluate(async () => { await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ action: 'add', text: 'Order dental cards', date: isoToday(), time: '14:30' }) }); agRefresh(); }); await phone.waitForTimeout(900);
    const mine = (await day()).find(i => i.title === 'Order dental cards'); ok(mine && mine.time === '2:30 PM' && mine.kind === 'todo' && mine.task, 'a new to-do is on it, with its time');
    const open = async w => { await phone.evaluate(x => { window.__want = x; window.__roostOpen(); }, w); await phone.waitForTimeout(700); return phone.evaluate(() => ({ view: document.querySelector('.view.active').id, box: (document.getElementById('tdIn') || {}).value, focus: document.activeElement.id })); };
    // a message shared to Roost: on Prospects to check, handed over once
    const lead = await phone.evaluate(async () => { let w = 'Name: Zo\u00eb Sample\nPhone: 303-555-0142'; 
      RoostAndroid.hasWords = () => !!w; RoostAndroid.takeWords = () => { const b = btoa(String.fromCharCode(...new TextEncoder().encode(w))); w = ''; return b; }; window.__want = 'lead'; window.__roostOpen();
      for (let i = 0; i < 60 && !document.querySelector('.ld-row'); i++) await new Promise(r => setTimeout(r, 100)); const r = document.querySelector('.ld-row'), out = [document.querySelector('.view.active').id, r && r.querySelector('.ld-name').value, r && r.querySelector('.ld-tel').value, w, pqData().people.length]; ldClose(); return out; });
    ok(JSON.stringify(lead) === JSON.stringify(['view-prospects', 'Zo\u00eb Sample', '(303) 555-0142', '', 0]), `a message shared to Roost is on Prospects to check (${lead})`);
    // a commission list shared to Roost isn't a list of leads: it's looked over, added to the phone's book, and waits for the desktop as a PDF
    const sheet = await phone.evaluate(async () => { let w = 'Humana\nMember Name,Policy Number,Plan,Paid Date,Type,Commission Amount\n"SAMPLE, JANE",H901,Humana Gold Plus HMO,1/15/2027,Renewal,28.92\n"DEMO, KATE",H902,Humana Gold Plus HMO,1/15/2027,Renewal,12.08\n';
      const until = async f => { for (let i = 0; i < 80 && !f(); i++) await new Promise(r => setTimeout(r, 100)); }, had = RM.recs.length, kept = [], keep = RoostAndroid.keepStatement; RoostAndroid.keepStatement = (n, b) => { kept.push([n, atob(b).slice(0, 18)]); return keep ? keep.call(RoostAndroid, n, b) : ''; };
      RoostAndroid.hasWords = () => !!w; RoostAndroid.takeWords = () => { const b = btoa(w); w = ''; return b; }; window.__want = 'lead'; window.__roostOpen();
      await until(() => document.getElementById('slTitle')); const sum = document.querySelector('.sl-sum') && document.querySelector('.sl-sum').innerText.replace(/\s+/g, ' '); document.getElementById('slAdd').click(); await until(() => RM.recs.length > had);
      await until(() => DATA.policies.some(p => p.policy === 'H901')); const r = RM.recs.find(x => x.sheet), out = [sum, RM.recs.length - had, r && r.sheet, r && r.pay_period_net, DATA.policies.filter(p => /^H90[12]$/.test(p.policy)).map(p => p.total).sort(), kept]; closeUpload(); RoostAndroid.keepStatement = keep; return out; });
    ok(JSON.stringify(sheet) === JSON.stringify(['$41.00 2 lines, paid Jan 15, 2027', 1, 'Humana', 41, [12.08, 28.92], [['Humana 2027-01-15.pdf', '%PDF-1.4\n%RSHEET1 ']]]), `a commission list shared to Roost is added as one (${JSON.stringify(sheet)})`);
    const rowTap = await open(mine.id); ok(rowTap.box === 'Order dental cards', 'a tap on a row opens that to-do');
    const fresh = await open('new'); ok(fresh.box === '' && fresh.focus === 'tdIn' && fresh.view === 'view-agenda', 'the + opens a new to-do, ready to type');
    await phone.fill('#tdIn', 'half a thought'); const stay = await open('calls'); ok(stay.box === 'half a thought', 'something half written is not taken away'); await phone.evaluate(() => tdClose());
    // a to-do's time: the phone gets it with the number to call, and tells the page by the same id (found Dec 26 2026: neither worked)
    await phone.evaluate(async () => { const c = tcData().clients[0]; await fetch('/api/touch', { method: 'POST', body: JSON.stringify({ action: 'details', id: c.id, p: '3035550144' }) });
      await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ action: 'add', text: 'Call {c}', cid: c.id, date: isoToday(), time: '15:10' }) }); await loadData(true); await tdRemSet(true); }); await phone.waitForTimeout(1100);
    const rem = await phone.evaluate(() => { const l = window.__rem[window.__rem.length - 1], a = l.find(x => /T15:10$/.test(x.at)), b = l.find(x => x.title === 'Order dental cards'), said = window.__roostDue(a.id), t = document.getElementById('tdDue'), box = t && t.innerText.replace(/\s+/g, ' ');
      const call = t && t.querySelector('a.btn'), href = call && call.getAttribute('href'); if (t) t.querySelector('[data-td="nap"]').click(); return { ids: l.every(x => DATA.agenda.items.some(i => i.id === x.id)), tel: [a.tel, b.tel], said, box, href, nap: window.__nap, same: !!window.__nap && window.__nap[0] === a.id, gone: window.__roostDue('none') }; });
    ok(rem.ids && rem.said === true && rem.gone === false && /^Call .* 3:10 PM/.test(rem.box), 'at its time the page says it: ' + JSON.stringify(rem)); ok(/3035550144$/.test(rem.tel[0]) && rem.tel[1] === '' && rem.href === rem.tel[0], 'with the number to call: ' + rem.tel); ok(rem.same && rem.nap[1] === 10, 'In 10 min reaches the phone');
    // more than one book: the picker fits the phone's top bar
    { // the phone's own lock: only where the phone has one, and the tick says what the phone answered, not what was pressed
      const at = async (lock, no) => phone.evaluate(async ([lock, no]) => { window.__lock = lock; window.__say = no; window.__roostOpen && window.dispatchEvent(new Event('load')); await new Promise(r => setTimeout(r, 450)); const c = document.getElementById('rmLock'), was = [document.getElementById('rmLockBox').hidden, c.checked, c.disabled, document.getElementById('rmLockHint').textContent.slice(0, 20)]; RM.openSync(); if (!c.disabled) { c.click(); await new Promise(r => setTimeout(r, 80)); } RM.closeSync(); return [...was, c.checked]; }, [lock, no]);
      eq(await at('no'), [false, false, true, 'This phone has no PI', false], 'a phone without a lock'); eq(await at('off'), [false, false, false, 'It asks again after ', true], 'on'); eq(await at('on'), [false, true, false, 'It asks again after ', false], 'off'); eq(await at('off', true), [false, false, false, 'It asks again after ', false], 'the phone said no: it stays off'); }
    { // the eye, under the gear: amounts covered, the gear wears a dot, and back
      await phone.evaluate(() => RM.openSync()); await phone.click('#rmSyncModal [data-hm]'); const on = await phone.evaluate(() => [hmOn, hmAt.size > 50, document.querySelector('#rmSyncModal [data-hm]').textContent, getComputedStyle(document.getElementById('rmGear'), '::after').content !== 'none', document.documentElement.scrollWidth - innerWidth]); eq(on, [true, true, 'Show amounts', true, 0], 'amounts out of sight on the phone');
      await phone.evaluate(() => RM.openSync()); await phone.click('#rmSyncModal [data-hm]'); eq(await phone.evaluate(() => [hmOn, CSS.highlights.has('hm'), document.querySelector('#rmSyncModal [data-hm]').textContent]), [false, false, 'Hide amounts'], 'and back'); }
    for (const w of [360, 412]) { await phone.setViewportSize({ width: w, height: 800 }); const bar = await phone.evaluate(() => { const was = DATA.holders_available; DATA.holders_available = ['Alex Agent', 'Alex Agent Insurance Services LLC']; renderHolderSel(DATA);
      const W = innerWidth, r = [...document.querySelectorAll('.appbar>*')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect()), out = { ok: r.every(x => x.left >= 0 && x.right <= W && x.width >= 30), book: document.getElementById('holderBtn').offsetWidth, all: document.documentElement.scrollWidth <= W }; DATA.holders_available = was; renderHolderSel(DATA); return out; });
      ok(bar.ok && bar.all && bar.book > w * 0.8, `${w}px: ${JSON.stringify(bar)}`); }
    await phone.setViewportSize(P.PIXEL10);
    // a drive logged on the phone is kept on the phone and counted
    eq((await open('cost')).view, 'view-expenses', 'Log a drive or cost'); eq(await phone.evaluate(() => document.activeElement.id), 'coIn', 'ready to type'); await phone.waitForFunction(() => window.__kb === 'coIn'); ok(true, 'and the app is asked for the keyboard');
    await phone.fill('#coIn', '34 miles to the demo office and back'); await phone.click('#coForm .td-save'); await phone.waitForFunction(() => !document.getElementById('coBg'));
    eq(await phone.evaluate(() => { const x = coData().items[0], y = coYear(Number(isoToday().slice(0, 4))); return [x.m, x.t, y.miles, y.miles_worth]; }), [68, 'The demo office', 68, Math.round(68 * await phone.evaluate(() => Costs.rateFor(isoToday()).cents)) / 100], 'a drive is in the phone\'s own log, at the rate of the day');
    // a photo of a receipt goes to the app, small and as a JPEG, and is shown from there
    const big = await phone.evaluate(async () => { const c = document.createElement('canvas'); c.width = 3000; c.height = 4000; const x = c.getContext('2d'); x.fillStyle = '#eee'; x.fillRect(0, 0, 3000, 4000); x.fillStyle = '#111'; x.fillRect(300, 300, 900, 200); return c.toDataURL('image/png').split(',')[1]; });
    await open('cost'); await phone.fill('#coIn', 'lunch 24.50'); await phone.setInputFiles('#coFile', { name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') }); await phone.waitForSelector('#coShot img');
    await phone.click('#coForm .td-save'); await phone.waitForFunction(() => !document.getElementById('coBg'));
    const kept = await phone.evaluate(() => { const it = coData().items.find(x => x.f), b = atob(window.__pic); return { f: it.f, a: it.a, jpeg: b.charCodeAt(0) === 0xff && b.charCodeAt(1) === 0xd8, size: b.length, id: it.id, wait: RoostSource.waiting }; });
    ok(kept.f === '0123456789abcdef' && kept.a === 24.5 && kept.jpeg && kept.size < 5e5 && kept.wait === true, 'the photo is in the app with its cost, and waits for the desktop: ' + JSON.stringify(kept));
    await phone.evaluate(id => coOpen({ id }), kept.id); await phone.waitForFunction(() => { const i = document.querySelector('#coShot img'); return i && i.naturalWidth > 0; }); eq(await phone.evaluate(() => { const i = document.querySelector('#coShot img'); return Math.abs(i.naturalWidth / i.naturalHeight - 0.75) < 0.01 && i.naturalWidth < 3000; }), true, 'and is shown again, its own shape');
    await phone.evaluate(() => { window.__pic = ''; coClose(); }); await phone.evaluate(id => coOpen({ id }), kept.id); await phone.waitForFunction(() => /desktop/.test(document.getElementById('coShot').innerText)); ok(true, 'out of reach: it says where the photo is'); await phone.evaluate(() => coClose());
    eq((await open('calls')).view, 'view-lists', 'Call lists'); const askIt = await open('ask'); ok(askIt.view === 'view-insights' && askIt.focus === 'aiAskInput', 'Ask your book, ready to type');
    const touch = agenda.length && await phone.evaluate(() => { const i = DATA.agenda.items.find(x => x.kind === 'touch' || x.kind === 'newclient'); return i && [i.id, i.view]; });
    if (touch) eq((await open(touch[0])).view, 'view-' + touch[1], 'a client\'s row opens its own page'); eq((await open('gone')).view, 'view-agenda', 'a row whose thing is done opens the agenda');
    await phone.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); gotoView('agenda'); });
    ok(await phone.evaluate(() => { const b = document.getElementById('agWidBtn'); return b && b.getClientRects().length && (b.click(), window.__added === 1); }), 'Agenda offers it once the launcher can take it');
    await phone.evaluate(() => { RM.openSync(); const c = document.getElementById('rmWidNames'); c.checked = false; c.onchange(); });
    const people = await phone.evaluate(() => DATA.clients.list.map(c => c.client)), blind = JSON.stringify(await day()).toUpperCase();
    ok(!/DENTAL CARDS/.test(blind) && people.every(p => !p.split(/[ ,]+/).filter(w => w.length > 3).some(w => blind.includes(w))), 'with names off nothing of a client is on it');
    await phone.evaluate(() => { const c = document.getElementById('rmWidNames'); c.checked = true; c.onchange(); RM.closeSync(); });

    // 4. nothing unanswered on the phone
    const missing = (await phone.evaluate(() => window.__missing)).filter(u => u !== '/api/receipt?id=0123456789abcdef' && !LAPTOP_ONLY.some(x => u.indexOf(x) >= 0));
    ok(!missing.length, `every page's calls are answered on the phone: ${missing.slice(0, 4).join(', ')}`);
    const fetched = [...new Set([...read('index.html').matchAll(/fetch\('(\/api\/[a-z0-9/_-]+)/gi)].map(m => m[1]))];
    const runtime = read('mobile/mobile-runtime.js');
    eq([-400, 0, 1234.5].map(new Function(`${runtime.match(/function money2\(n\) \{.*\}/)[0]} return money2;`)()), ['-$400.00', '$0.00', '$1,234.50'], 'a statement below zero reads as one');
    const unhandled = fetched.filter(u => !LAPTOP_ONLY.includes(u) && !/mobile-sync/.test(u) && runtime.indexOf("'" + u + "'") < 0 && runtime.indexOf('"' + u + '"') < 0);
    ok(!unhandled.length, `Roost Mobile's runtime answers every /api call the page makes: ${unhandled.join(', ')}`);

    // 5. the phone homes work
    await phone.evaluate(() => { gotoView('welcome'); RM.openSync(); });
    await phone.tap('#rmAccBtn');
    const acc = await phone.evaluate(() => ({ n: document.querySelectorAll('#rmAccents button[data-acc]').length, want: ACCENTS.length,
      shown: !document.getElementById('rmAccents').hidden, pick: (ACCENTS.find(a => a.id !== (document.body.dataset.accent || 'teal')) || {}).id }));
    ok(acc.shown && acc.n === acc.want && acc.n > 1, `Sync & data shows the ${acc.want} colour themes (${acc.n})`);
    await phone.tap(`#rmAccents button[data-acc="${acc.pick}"]`);
    ok(await phone.evaluate(id => document.body.dataset.accent === id && localStorage.getItem('roost.accent') === id, acc.pick), `picking a colour theme on the phone applies and keeps it (${acc.pick})`);
    const accRows = await phone.evaluate(() => [...document.querySelectorAll('#rmAccents button')].map(b => Math.round(b.getBoundingClientRect().height)));
    ok(new Set(accRows).size === 1, `the colour-theme rows are one height (${[...new Set(accRows)]})`);
    const theme0 = await phone.evaluate(() => document.body.classList.contains('dark'));
    await phone.tap('#rmSyncModal button[onclick="toggleTheme()"]');
    ok(await phone.evaluate(t => document.body.classList.contains('dark') !== t, theme0), 'Dark / light on the phone switches the theme');
    await phone.evaluate(() => { RM.closeSync(); gotoView('overview'); });
    await phone.waitForTimeout(400);
    await phone.evaluate(() => { const b = document.querySelector('#view-overview .chart-dl') || document.querySelector('.view.active .chart-dl'); b.click(); });
    await phone.waitForFunction(() => window.__saved.some(s => /\.png$/.test(s.name)), null, { timeout: 5000 }).catch(() => {});
    const png = await phone.evaluate(() => window.__saved.find(s => /\.png$/.test(s.name)));
    ok(png && png.bytes > 1000, `a chart's download button saves a PNG to the phone's Downloads (${png && png.name}, ${png && png.bytes} bytes)`);
    await phone.evaluate(() => RM.exportZip());
    await phone.waitForFunction(() => window.__saved.some(s => /\.zip$/.test(s.name)), null, { timeout: 15000 }).catch(() => {});
    ok(await phone.evaluate(() => window.__saved.some(s => /\.zip$/.test(s.name) && s.bytes > 1000)), 'Export ZIP saves the workbook ZIP to the phone');
    { // that ZIP opened on the phone again: a statement gone from it since comes back, and so does what was typed (bringback.js)
      const had = await phone.evaluate(async () => { window.__zip = window.__saved.find(s => /\.zip$/.test(s.name)); const n = RM.recs.length, r = RM.recs[0], id = Object.keys(RM.byId).find(k => RM.byId[k] === r) || Object.keys(RM.byId)[0];
        await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ action: 'add', text: 'Typed after the copy', date: '2030-01-02' }) });
        await RM.col.doc(id).delete(); openUpload(); await bbOpen(new File([Uint8Array.from(atob(window.__zip.data), c => c.charCodeAt(0))], window.__zip.name)); return n; });
      ok(await phone.waitForFunction(n => RM.recs.length === n - 1, had, { timeout: 60000 }).then(() => true, () => false), 'one statement is gone from the phone');
      await phone.evaluate(() => { document.getElementById('bbSet').checked = true; }); await phone.locator('[data-bb=go]').tap(); await phone.waitForSelector('[data-bb=undo]');
      const said = await phone.evaluate(() => document.querySelector('#uploadResults .ur').innerText); ok(/1 statement added/.test(said) && /What you typed in is back/.test(said), 'the copy brought back on the phone: ' + said);
      ok(await phone.waitForFunction(n => RM.recs.length === n && !JSON.stringify(RM.cfg.profile.todos || {}).includes('Typed after the copy'), had, { timeout: 60000 }).then(() => true, () => false), 'it has every statement again, and what was typed is as in the copy');
      await phone.locator('[data-bb=undo]').tap(); ok(await phone.waitForFunction(() => JSON.stringify(RM.cfg.profile.todos || {}).includes('Typed after the copy'), null, { timeout: 60000 }).then(() => true, () => false), 'and Undo works there'); await phone.evaluate(() => closeUpload()); }

    await P.checkBrowserBar(phone, ok);
    await P.checkNothingLost(phone, D.views, ok);
    // the strips behind the status and navigation bars take the page's colour, light and dark
    const strip = () => phone.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = getComputedStyle(document.body).backgroundColor;
      return { want: [c.fillStyle, document.body.classList.contains('dark')], got: window.__bars[window.__bars.length - 1] }; });
    for (let i = 0; i < 2; i++) {
      await phone.evaluate(() => toggleTheme()); await phone.waitForTimeout(700);
      const s = await strip(); ok(s.got[0] === s.want[0] && s.got[1] === s.want[1], `the bars' strips match the page (${s.got} vs ${s.want})`);
    }
    // Print / PDF opens Android's print screen, and the print layout stays on until that screen closes
    const prints = await phone.evaluate(async () => {
      const out = [], wait = ms => new Promise(r => setTimeout(r, ms));
      for (const [fn, cls] of [['printMonth', 'print-month'], ['printYearEnd', 'print-yearend']]) {
        const n0 = (window.__prints || []).length; window[fn](); await wait(1800);
        const held = document.body.classList.contains(cls), asked = (window.__prints || []).length - n0;
        window.__roostPrinted(); out.push({ fn, asked, held, off: !document.body.classList.contains(cls) });
      }
      const n0 = window.__prints.length; window.print(); window.print(); window.__roostPrinted();
      return { out, twice: window.__prints.length - n0, media: window.matchMedia('print').matches, touch: window.matchMedia('(max-width: 640px)').matches };
    });
    prints.out.forEach(p => ok(p.asked === 1 && p.held && p.off, `${p.fn} opens Android's print screen once and keeps its layout until it closes: ${JSON.stringify(p)}`));
    ok(prints.twice === 1 && !prints.media && prints.touch, `one print screen at a time, and other media questions still answer (${JSON.stringify([prints.twice, prints.media, prints.touch])})`);

    // 6. insets: the WebView is padded by the status bar, nav bar and cutout (Android 15 draws edge to edge)
    const act = read('android/app/src/main/java/com/lostak/roost/MainActivity.kt');
    ok(/setOnApplyWindowInsetsListener/.test(act) && /systemBars\(\)/.test(act) && /displayCutout\(\)/.test(act) && /setPadding\(/.test(act),
      'MainActivity pads the page by the system bars and the camera cutout');

    ok(/fun print\(/.test(act) && /createPrintDocumentAdapter/.test(act) && /onFinish\(\)[^}]*__roostPrinted/.test(act), 'the app prints through Android and tells the page when the print screen closes');
    ok(/fun bars\(/.test(act) && /isAppearanceLightStatusBars = !dark/.test(act) && /isAppearanceLightNavigationBars = !dark/.test(act), 'the app paints both strips in the page colour with readable icons');
    ok(/"\.ics"\) -> "text\/calendar"/.test(act), 'a calendar file is saved as one, so the calendar app can open it');

    // 7. a phone with nothing on it yet: the sample numbers open, say what they are, and go again
    {
      const fresh = await browser.newContext({ viewport: P.PIXEL10, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }), q = await fresh.newPage(); q.on('pageerror', e => errors.push('sample: ' + e.message));
      await q.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); } catch (e) {} }); // at an https address, as the app's WebViewAssetLoader opens it: from a Windows file:///E:/ page "/api/data" is "/E:/api/data" (Dec 30 2026)
      const APP = 'https://appassets.androidplatform.net/assets/index.html'; await q.route('**/*', r => r.request().url().split(/[?#]/)[0] === APP ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(phoneFile, 'utf8') }) : r.abort());
      await q.goto(APP); await q.waitForSelector('[data-sample="start"]', { timeout: 20000 });
      await Promise.all([q.waitForEvent('load'), q.click('[data-sample="start"]')]);
      ok(await q.waitForFunction(() => DATA && DATA.sample && DATA.statement_count > 20 && document.getElementById('sampleBar'), null, { timeout: 20000 }).then(() => true, () => false), 'sample numbers open in the app with nothing on the phone');
      await Promise.all([q.waitForEvent('load'), q.click('#sampleBar button')]);
      ok(await q.waitForFunction(() => DATA && !DATA.sample && !DATA.statement_count && !document.getElementById('sampleBar') && document.getElementById('uploadModal').classList.contains('open'), null, { timeout: 20000 }).then(() => true, () => false), 'and "Use my own statements" leaves them for Add statements');
      await fresh.close();
    }

    ok(!errors.length, `no page errors on the phone: ${errors.slice(0, 3).join(' | ')}`);
    ok(!deskErrors.length, `no page errors on the desktop page: ${deskErrors.slice(0, 3).join(' | ')}`);
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(`phone-app: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
