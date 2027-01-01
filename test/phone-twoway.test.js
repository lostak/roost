'use strict';
// What's logged on the phone reaches the desktop, and the other way round: the real phone code (android-shim.js,
// mobile-runtime.js) in a sandbox against the real server.js, the way they run (ROOST_TAILNET_ONLY=1 behind Tailscale
// Serve). The phone is offline, the answer gets lost, both sides change the same client, the app closes halfway: after
// each, both hold everything, once. Synthetic data only. Run: node test/phone-twoway.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const http = require('./fixtures/localhttp.js');
const { spawn } = require('child_process');
const M = require('../settingsmerge.js');
const ROOT = path.join(__dirname, '..');
const receipts = require('../receipts.js');
const { FIXTURES, fixturePdf } = require('./fixtures/statements.js');
const { parseStatement, parseStatementNew, isNewFormat, assessQuality } = require('../parser.js');
const { extractText, extractPages } = require('../pdftext.js');
// server.js's own reader, as mobile/build.js takes it into the phone's bundle
const parsePdfBuffer = new Function('sheetread', 'extractText', 'extractPages', 'parseStatement', 'parseStatementNew', 'isNewFormat', /function parsePdfBuffer[\s\S]*?\n\}/.exec(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'))[0] + '; return parsePdfBuffer;')(require('../sheetread.js'), extractText, extractPages, parseStatement, parseStatementNew, isNewFormat);
const mods = { settingsmerge: M, touch: require('../touch.js'), todos: require('../todos.js'), prospects: require('../prospects.js'), lists: require('../lists.js'), costs: require('../costs.js'), aside: require('../aside.js'), bringback: require('../bringback.js') };
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a === undefined ? a : JSON.parse(JSON.stringify(a)), b, m); n++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what) => { for (const end = Date.now() + 8000; ;) { if (await f()) return; if (Date.now() > end) throw new Error('waited too long: ' + what); await sleep(20); } };

// ---- the desktop: a made-up Commissions folder with one statement ----
const PARSE_VERSION = +(/const PARSE_VERSION = (\d+)/.exec(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'))[1]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-twoway-')), home = path.join(tmp, 'roost'), year = path.join(tmp, 'Statements', '2026');
fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(year, { recursive: true });
const pdf = path.join(year, 'Statement 2026-03-06.pdf'), CONF = path.join(home, 'config.json'); fs.writeFileSync(pdf, '%PDF-1.4 synthetic');
fs.writeFileSync(path.join(home, '.parse_cache.json'), JSON.stringify({ [pdf]: { mtime: fs.statSync(pdf).mtimeMs, v: PARSE_VERSION, rec: { file: 'Statement 2026-03-06.pdf', date: '2026-03-06', net: 20, items: [
  { section: 'Commission', policy: 'P-1', client: 'SAMPLE, ALICE', product: 'Med Supp', carrier: 'Demo Life', premium: 100, comm_pct: 20, payable: 20, agents: [] }] } } }));
const conf = () => JSON.parse(fs.readFileSync(CONF, 'utf8')), write = c => fs.writeFileSync(CONF, JSON.stringify(c));
const PRIVATE = { tailnet_owner: 'owner@example.com', ai_key: 'made-up-key', statements_dir: path.join(tmp, 'Statements') };
write({ ...PRIVATE, goals: { 2026: { net: 90000 } } });
// Roost's window on the desktop: one change, the way every handler in server.js makes one (read, change, write).
const DAY = '2026-12-26', alice = mods.touch.clientId('SAMPLE, ALICE'), bob = mods.touch.clientId('SAMPLE, BOB');
const desk = (part, o) => { const c = conf(); c.profile = c.profile || {}; c.profile[part] = mods[part].applyAction(c.profile[part], o, DAY).state; write(c); };

const PORT = require('./fixtures/port.js').freePort();
const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_TAILNET_ONLY: '1', ROOST_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let said = ''; for (const o of [child.stdout, child.stderr]) o.on('data', b => { said = (said + b).slice(-3000); });
const call = (method, headers, body, query = '') => new Promise((res, rej) => {
  const q = http.request({ host: '127.0.0.1', port: PORT, path: '/api/tailnet-sync' + query, method, headers: { 'Tailscale-User-Login': 'owner@example.com', ...headers } }, r => { const c = []; r.on('data', x => c.push(x)); r.on('end', () => res({ status: r.statusCode, body: Buffer.concat(c) })); });
  q.on('error', rej); q.end(body);
});

// ---- the phone ----
function phone(net, store) {
  const target = new EventTarget(), doc = new EventTarget(), els = {}; let saved = store || '{}', bytes = null; const sent = [];
  const el = id => els[id] || (els[id] = { textContent: '', style: {}, classList: { toggle() {}, add() {}, remove() {} } });
  const w = { setTimeout, clearTimeout, Promise, JSON, Object, Array, String, Number, Math, Date, Error, console, atob, btoa, URLSearchParams, Response, Uint8Array, CustomEvent, File,
    addEventListener: (t, f) => target.addEventListener(t, f), dispatchEvent: e => target.dispatchEvent(e),
    document: { hidden: false, addEventListener: (t, f) => doc.addEventListener(t, f), getElementById: el },
    pako: { ungzip: u8 => zlib.gunzipSync(Buffer.from(u8)).toString('utf8') }, RoostCore: { ...mods, buildSummary: () => ({}), parsePdfBuffer, assessQuality }, RoostBuffer: Buffer, redraws: 0 };
  w.loadData = () => { w.redraws++; }; w.window = w; w.fetch = async () => { throw new Error('no network'); };
  const back = (id, v) => { if (!net.closed) w.__roostCb(id, JSON.stringify(v)); };
  w.RoostAndroid = { version: () => 'test', load: () => saved, save: j => { if (net.closed) return 'ok'; saved = j; return 'ok'; }, syncFileInfo: () => null, pickSyncFile: id => back(id, null), readDesktopSync: () => bytes && bytes.toString('base64'),
    fetchDesktopSync: async id => { if (net.off) return back(id, { error: 'couldn\u2019t reach the desktop' }); const r = await call('GET'); bytes = r.body; back(id, r.status === 200 ? { name: 'roost-sync.json.gz', modified: new Date().toISOString(), host: 'desk' } : { error: 'answered ' + r.status }); },
    sendDesktop: async (id, body) => {
      if (net.off) return back(id, { error: 'couldn\u2019t reach the desktop' });
      if (net.before) { const f = net.before; net.before = null; f(); }                 // something happens on the desktop just then
      const r = await call('POST', { 'X-Roost-Phone': '1', 'Content-Type': 'application/json' }, body); sent.push(r.status);
      if (net.lost) { net.lost = false; return back(id, { error: 'the connection dropped' }); }   // it arrived; the answer didn't
      back(id, { status: r.status, answer: r.body.toString('utf8') });
    } };
  // the app's box of PDFs (StatementBox.kt), and the page's own upload box
  const box = net.box = net.box || { shared: [], out: [] };
  Object.assign(w.RoostAndroid, { sharedStatements: () => JSON.stringify(box.shared.map(x => ({ id: x.id, name: x.name }))), readStatement: id => (box.shared.find(x => x.id === id) || { b: Buffer.alloc(0) }).b.toString('base64'),
    dropStatement: id => { box.shared = box.shared.filter(x => x.id !== id); }, waitingStatements: () => box.out.length, takeOpen: () => (box.open ? (box.open = false, 'statements') : ''),
    keepStatement: (name, b64) => { box.out.push({ name, b: Buffer.from(b64, 'base64') }); return 'ok'; },
    sendStatements: async id => { const r = { filed: 0, refused: [] };
      for (const x of box.out.slice()) { if (net.off) { r.error = 'couldn\u2019t reach the desktop'; break; }
        const a = await call('POST', { 'X-Roost-Phone': '1', 'Content-Type': 'application/pdf', 'X-Roost-Name': encodeURIComponent(x.name) }, x.b), o = JSON.parse(a.body); (net.told = net.told || []).push([a.status, o.status]);
        if (net.lostPdf) { net.lostPdf = false; r.error = 'the connection dropped'; break; }
        if (a.status === 200) { r.filed++; box.out = box.out.filter(y => y !== x); } else if (a.status === 422) { r.refused.push({ name: x.name, message: o.message }); box.out = box.out.filter(y => y !== x); } }
      r.waiting = box.out.length; back(id, r); } });
  // the app's box of receipt photos (ReceiptBox.kt; its own rules are tested in ReceiptBoxTest.kt)
  const pics = net.pics = net.pics || { has: new Map(), out: new Set() };
  Object.assign(w.RoostAndroid, { keepReceipt: (b64, used) => { const b = Buffer.from(b64, 'base64'); net.used = used; if (!receipts.isJpeg(b)) return ''; const id = receipts.idOf(b); pics.has.set(id, b); pics.out.add(id); return id; },
    readReceipt: id => (pics.has.has(id) ? pics.has.get(id).toString('base64') : null), waitingReceipts: () => pics.out.size,
    fetchReceipt: async (cb, id) => { const back = (c, v) => w.__roostCb(c, v); if (net.off) return back(cb, 'away'); const a = await call('GET', {}, null, '?receipt=' + id); if (a.status === 200) pics.has.set(id, a.body); back(cb, a.status === 200 ? 'ok' : 'gone'); },
    sendReceipts: async cb => { const r = { sent: 0 }; for (const id of [...pics.out]) { if (net.off) { r.error = 'no'; break; }
        const a = await call('POST', { 'X-Roost-Phone': '1', 'Content-Type': 'image/jpeg', 'X-Roost-Name': id }, pics.has.get(id));
        if (net.lostPic) { net.lostPic = false; r.error = 'the connection dropped'; break; }
        if (a.status === 200 && a.body.toString('utf8').includes(id)) { pics.out.delete(id); r.sent++; } else { r.error = 'answered ' + a.status; break; } }
      r.waiting = pics.out.size; back(cb, r); } });
  Object.assign(w, { DATA: { agenda: { items: [] } }, uploads: [], openUpload: () => w.uploads.push('open'), uploadFiles: async fs => { for (const f of fs) { const j = await (await w.fetch('/api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f })).json(); w.uploads.push(j.status === 'error' ? j.message : j.status); } } });
  w.document.querySelector = () => ({}); w.document.querySelectorAll = () => [];
  vm.createContext(w);
  for (const f of ['android/web/android-shim.js', 'mobile/mobile-runtime.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), w, { filename: f });
  const p = { w, sent, RM: w.RM, store: async () => { await sleep(450); return saved; }, cfg: () => M.pick(w.RM.cfg),
    sync: async () => { w.__roostAuto = 1; await w.RM.sync(); await p.quiet(); },
    quiet: async () => { await sleep(5); if (w.RM.send) await w.RM.send(); await sleep(40); },          // now, instead of a moment later
    show: h => { w.document.hidden = h; doc.dispatchEvent(new Event('visibilitychange')); },
    act: async (part, o) => { const r = await w.fetch('/api/' + part, { method: 'POST', body: JSON.stringify(o) }).then(x => x.json()); assert.strictEqual(r.status, 'ok', JSON.stringify(r)); return r; } };
  return p;
}
const log = (c, id) => (((c.profile || {}).touch || { c: {} }).c[id] || { t: [] }).t.map(x => x.n || x.note || x.k);
const people = c => Object.values(((c.profile || {}).prospects || { items: {} }).items).map(x => x.name).sort();
const equal = (p, why) => eq(M.stable(p.cfg()), M.stable(M.pick(conf())), why + ': the phone and the desktop hold the same');
const call1 = (id, note) => ({ action: 'log', id, kind: 'other', via: 'call', note, date: '2026-12-20' });

(async () => {
  try {
    for (let i = 0, last = ''; ; i++) { try { const r = await call('GET'); if (r.status === 200) break; last = r.status + ' ' + r.body; } catch (e) { last = e.message; }
      if (i > 300) throw new Error('the server did not start: ' + last + '\n' + said); await sleep(100); }
    const net = {}, p = phone(net); await p.RM.readyP; await p.sync();
    eq([p.RM.recs.length, p.RM.cfg.goals], [1, { 2026: { net: 90000 } }], 'the phone has the desktop\'s statements and settings');
    eq(p.sent, [], 'nothing to send yet, nothing sent');

    // a call logged on the phone
    await p.act('touch', call1(alice, 'from the phone')); await p.quiet();
    eq([p.sent, log(conf(), alice)], [[200], ['from the phone']], 'a call logged on the phone is on the desktop');
    equal(p, 'one call');
    const c1 = conf(); eq([c1.tailnet_owner, c1.ai_key, c1.statements_dir], [PRIVATE.tailnet_owner, PRIVATE.ai_key, PRIVATE.statements_dir], 'the desktop\'s own settings are as they were');
    ok(!JSON.stringify(p.RM.cfg).includes('made-up-key'), 'and the phone never sees the key');

    // it goes by itself, a moment later or as Roost goes to the background
    await p.act('todos', { action: 'add', text: 'by itself', date: DAY }); await until(() => p.sent.length === 2, 'a change goes by itself');
    await p.act('todos', { action: 'add', text: 'app closed', date: DAY }); p.show(true); await until(() => p.sent.length === 3, 'going to the background sends at once'); p.show(false);
    eq(conf().profile.todos.i.map(x => x.t).sort(), ['app closed', 'by itself'], 'both to-dos are on the desktop');

    // no connection: kept, said, and sent when it's back
    net.off = true;
    await p.act('touch', call1(bob, 'on the plane')); await p.act('prospects', { action: 'add', name: 'Demo Plane', src: 'other' }); await p.quiet();
    ok(p.w.RoostSource.waiting === true && /reach the desktop/.test(p.w.RoostSource.note), 'with no connection the page knows something is waiting, and why');
    desk('touch', call1(bob, 'at the desk')); desk('prospects', { action: 'add', name: 'Demo Desk', src: 'other' });
    // ... and the app is closed and opened again meanwhile
    const kept = await p.store(), net2 = { off: true }, q = phone(net2, kept); net.closed = true; await q.RM.readyP; await q.sync();
    eq([log(q.RM.cfg, bob), people(q.RM.cfg)], [['on the plane'], ['Demo Plane']], 'closed and opened with no connection: still there');
    net2.off = false; await q.sync();
    eq([log(conf(), bob).sort(), people(conf())], [['at the desk', 'on the plane'], ['Demo Desk', 'Demo Plane']], 'back online: both calls and both prospects are on the desktop');
    equal(q, 'after the plane'); ok(!q.w.RoostSource.waiting, 'and nothing is waiting');

    // the answer is lost: it arrived, and it isn't taken for something new
    net2.lost = true; await q.act('prospects', { action: 'add', name: 'Demo Lost', src: 'other' }); await q.quiet();
    const id = Object.entries(q.RM.cfg.profile.prospects.items).find(([, x]) => x.name === 'Demo Lost')[0];
    desk('prospects', { action: 'edit', id, step: 'call her', next: '2026-12-30' });
    await q.act('prospects', { action: 'edit', id, note: 'likes mornings' }); await q.quiet();
    eq(people(conf()).filter(x => x === 'Demo Lost').length, 1, 'sent, answer lost, changed on both sides since: still one person');
    eq([conf().profile.prospects.items[id].step, conf().profile.prospects.items[id].note], ['call her', 'likes mornings'], 'with both changes'); equal(q, 'after a lost answer');

    // something changes on the desktop at the very moment the phone sends
    net2.before = () => desk('todos', { action: 'add', text: 'same second', date: DAY }); const k = q.sent.length, drawn = q.w.redraws;
    await q.act('todos', { action: 'add', text: 'from the phone, same second', date: DAY }); await q.quiet();
    eq(q.sent.slice(k), [409, 200], 'refused once, put together, sent again');
    eq(conf().profile.todos.i.map(x => x.t).filter(t => /same second/.test(t)).sort(), ['from the phone, same second', 'same second'], 'both are there'); equal(q, 'the same second');
    ok(q.w.redraws > drawn, 'and the phone\'s page shows what came from the desktop');

    // taken off on the phone: off on the desktop, and not back at the next sync
    const gone = conf().profile.todos.i.find(x => x.t === 'by itself').id;
    await q.act('todos', { action: 'delete', id: gone }); await q.quiet(); await q.sync();
    ok(!conf().profile.todos.i.some(x => x.id === gone) && !q.RM.cfg.profile.todos.i.some(x => x.id === gone), 'a to-do deleted on the phone is gone on both'); equal(q, 'after a delete');

    // the phone's data is deleted: the desktop keeps everything, and it all comes back
    const before = M.stable(M.pick(conf())); await q.RM.wipe(); await sleep(80); q.show(true); q.show(false); await q.quiet();
    eq(M.stable(M.pick(conf())), before, 'the data on the phone deleted: nothing on the desktop is'); await q.sync(); equal(q, 'synced again');

    // a desktop whose settings speak a newer version: nothing is sent to it, nothing is lost here
    const real = M.SETTINGS_V; q.w.RoostCore.settingsmerge = { ...M, SETTINGS_V: 0 }; await q.sync(); const s0 = q.sent.length;
    await q.act('touch', call1(alice, 'old phone')); await q.quiet(); eq([q.sent.length, log(q.RM.cfg, alice).includes('old phone')], [s0, true], 'an older phone keeps its changes');
    q.w.RoostCore.settingsmerge = { ...M, SETTINGS_V: real }; await q.sync(); ok(log(conf(), alice).includes('old phone'), 'and sends them once it\'s updated'); equal(q, 'after the update');

    // the desktop can't read its own settings: refused, the change waits
    const good = fs.readFileSync(CONF); fs.writeFileSync(CONF, '{"cut'); fs.rmSync(path.join(home, 'config-backups'), { recursive: true, force: true });
    await q.act('touch', call1(alice, 'while damaged')); await q.quiet();
    ok(q.w.RoostSource.waiting && fs.readFileSync(CONF, 'utf8') === '{"cut', 'a damaged settings file isn\'t written over by the phone');
    fs.writeFileSync(CONF, good); await q.sync(); ok(log(conf(), alice).includes('while damaged'), 'repaired: the change arrives'); equal(q, 'at the end');

    // ---- a commission statement shared from a mail on the phone: in the book there at once, filed on the desktop when it answers ----
    const fx = FIXTURES[0], file = fixturePdf(fx), had = q.RM.recs.length, filed = () => fs.readdirSync(path.join(tmp, 'Statements'), { recursive: true }).filter(f => /\.pdf$/.test(f)).length, on = filed();
    net2.off = true; net2.box.shared.push({ id: '00001-mail.pdf', name: 'mail.pdf', b: file }); net2.box.open = true; q.w.__roostOpen();
    await until(() => q.RM.recs.length === had + 1 && !net2.box.shared.length, 'the shared statement is in the book on the phone: ' + q.w.uploads);
    await until(() => q.w.RoostSource.waiting, 'and the page says something waits for the desktop');
    eq([q.w.uploads, net2.box.out.map(x => x.name), filed()], [['open', 'filed'], ['mail.pdf'], on], 'no connection: the PDF waits on the phone');
    net2.off = false; net2.lostPdf = true; await q.RM.sendStatements(); await sleep(20); eq([net2.box.out.length, filed()], [1, on + 1], 'it arrives and the answer is lost: it still waits');
    await q.RM.sendStatements(); eq([net2.told, net2.box.out.length, filed()], [[[200, 'filed'], [200, 'duplicate']], 0, on + 1], 'sent again: known there, filed once');
    const rec = q.RM.recs.find(r => r.origin === 'mobile'), same = fs.readdirSync(path.join(tmp, 'Statements', rec.date.slice(0, 4))).map(f => path.join(tmp, 'Statements', rec.date.slice(0, 4), f)).filter(f => fs.readFileSync(f).equals(file)); eq(same.length, 1, 'filed under its own year, byte for byte');
    await q.sync(); eq([q.RM.recs.length, q.RM.recs.filter(r => r.origin === 'mobile').length], [had + 1, 0], 'after the next sync it is the desktop\'s statement, there once'); ok(!q.w.RoostSource.waiting, 'and nothing waits');
    net2.box.shared.push({ id: '00002-again.pdf', name: 'again.pdf', b: file }); net2.box.open = true; q.w.__roostOpen(); await until(() => q.w.uploads.length === 4, 'shared again'); eq([q.w.uploads[3], net2.box.out.length], ['duplicate', 0], 'the same one again: already there, nothing to send');
    // who may send one, and what
    const send = (h, b) => call('POST', { 'X-Roost-Phone': '1', 'Content-Type': 'application/pdf', ...h }, b).then(r => r.status), now = filed();
    eq([await send({ Origin: 'https://example.com' }, file), await send({ 'X-Roost-Phone': '' }, file), await send({ 'Tailscale-User-Login': 'other@example.com' }, file), await send({ 'Sec-Fetch-Site': 'cross-site' }, file)], [403, 403, 403, 403], 'only the app, only the owner');
    eq([await send({}, Buffer.from('%PDF-1.4 no statement')), await send({}, Buffer.from('MZ not a pdf'))], [422, 400], 'and only a statement');
    eq([await send({ 'X-Roost-Name': '..%2F..%2Fevil.pdf' }, fixturePdf(FIXTURES[1])), fs.existsSync(path.join(tmp, 'evil.pdf')), filed()], [200, false, now + 1], 'the name it came with never decides where it goes');

    // ---- a photo of a receipt: with its cost on the phone at once, on the desktop when it answers, and the other way round ----
    const pic = c => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, c), Buffer.from([0xff, 0xd9])]), dir = path.join(path.dirname(CONF), 'receipts'), onDesk = () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
    const photo = b => q.w.fetch('/api/receipt', { method: 'POST', body: JSON.stringify({ jpeg: b.toString('base64') }) }).then(r => r.json()), look = id => q.w.fetch('/api/receipt?id=' + id);
    net2.off = true; const g = await photo(pic(65)); eq([g.status, g.id, onDesk(), q.w.RoostSource.waiting], ['ok', receipts.idOf(pic(65)), [], true], 'no connection: the photo is kept on the phone and waits');
    ok(!q.w.NoPhotos, 'the page offers photos'); eq((await photo(Buffer.from('not a picture'))).status, 'error', 'only a photo is kept');
    await q.act('costs', { action: 'cost', kind: 'meals', text: 'Lunch', amount: 24.5, photo: g.id });
    const shown = await look(g.id); eq([shown.status, shown.headers.get('content-type'), Buffer.from(await shown.arrayBuffer()).equals(pic(65))], [200, 'image/jpeg', true], 'and shown from there, byte for byte');
    net2.off = false; net2.lostPic = true; await q.RM.sendReceipts(); await sleep(20); eq([onDesk(), net2.pics.out.size], [[g.id + '.jpg'], 1], 'it arrives and the answer is lost: it still waits');
    await q.RM.sendReceipts(); await q.sync(); eq([onDesk(), net2.pics.out.size, !!q.w.RoostSource.waiting], [[g.id + '.jpg'], 0, false], 'sent again: there once, and nothing waits');
    ok(fs.readFileSync(path.join(dir, g.id + '.jpg')).equals(pic(65)), 'the very same photo'); ok(JSON.stringify(conf().profile.costs).includes(g.id), 'and its cost with it'); equal(q, 'with a photo');
    const id2 = receipts.idOf(pic(66)); fs.writeFileSync(path.join(dir, id2 + '.jpg'), pic(66));                 // added on the desktop
    net2.off = true; const away = await look(id2); eq([away.status, /doesn.t answer/.test((await away.json()).message)], [404, true], 'one from the desktop while it is out of reach: it says so');
    net2.off = false; eq([(await look(id2)).status, net2.pics.has.has(id2), net2.pics.out.has(id2)], [200, true, false], 'then it comes over, stays, and isn\u2019t sent back');
    eq([(await look('0123456789abcdef')).status, (await look('../roost')).status, (await call('GET', {}, null, '?receipt=..%2Froost.config')).status], [404, 404, 404], 'one that is nowhere, and what isn\u2019t a photo at all');
    const sendPic = (h, b) => call('POST', { 'X-Roost-Phone': '1', 'Content-Type': 'image/jpeg', 'X-Roost-Name': receipts.idOf(b), ...h }, b).then(r => r.status), stood = onDesk();
    eq([await sendPic({ Origin: 'https://example.com' }, pic(67)), await sendPic({ 'X-Roost-Phone': '' }, pic(67)), await sendPic({ 'Tailscale-User-Login': 'other@example.com' }, pic(67)), await sendPic({ 'Sec-Fetch-Site': 'cross-site' }, pic(67)), await sendPic({ 'X-Roost-Name': id2 }, pic(67)), await sendPic({}, Buffer.alloc(500, 77))], [403, 403, 403, 403, 400, 400], 'only the app, only the owner, only whole photos');
    eq((await call('GET', { 'Tailscale-User-Login': 'other@example.com' }, null, '?receipt=' + g.id)).status, 403, 'and nobody else sees one'); eq(onDesk(), stood, 'nothing came of those');
    console.log(`phone-twoway: ${n} checks passed`);
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); setTimeout(() => process.exit(), 100); }
})();
