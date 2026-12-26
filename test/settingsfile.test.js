'use strict';
// config.json is never lost (settingsfile.js): a damaged, blank, locked or hand-broken settings file must not be taken
// for an empty one, because the next click would save that over every goal, to-do and note. Module checks, then the real
// server. Zero dependencies. Run: node test/settingsfile.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { settingsFile, KEEP_DAYS } = require('../settingsfile.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-settings-'));
let made = 0;
function home(text) { const d = path.join(tmp, 'h' + (++made)); fs.mkdirSync(d); const f = path.join(d, 'config.json'); if (text !== undefined) fs.writeFileSync(f, text); return { d, f, read: () => JSON.parse(fs.readFileSync(f, 'utf8')), damaged: () => fs.readdirSync(d).filter(x => x.startsWith('config-damaged-')) }; }
const YEARS = { goals: { 2026: { net: 120000 } }, profile: { todos: [{ id: 1, text: 'Call Sample Client' }], prospects: [{ name: 'Demo Person' }] }, convention_level: 'Gold' };
const quiet = () => {};

// ---- first run, and a save ----
{
  const h = home(), s = settingsFile(h.f, { warn: quiet });
  eq(s.load(), {}, 'no file yet: defaults'); eq(s.notice(), null, 'nothing to say');
  s.save(YEARS); eq(h.read(), YEARS, 'saved'); eq(settingsFile(h.f).load(), YEARS, 'read back');
  eq(fs.readdirSync(h.d).sort(), ['config-backups', 'config.json'], 'nothing else in the folder');
}

// ---- every way the file can be damaged: read from the copy, and set aside before anything is written over it ----
const good = JSON.stringify(YEARS, null, 2);
for (const [name, text] of [['cut short', good.slice(0, 90)], ['blank', ''], ['zeros after a power cut', '\0'.repeat(200)], ['a typo by hand', good.replace(',', ',,')], ['not settings', '[1,2]'], ['null', 'null']]) {
  const h = home(good); settingsFile(h.f, { warn: quiet }).load();   // yesterday's Roost read it once
  fs.writeFileSync(h.f, text);
  const said = [], s = settingsFile(h.f, { warn: m => said.push(m) });
  eq(s.load(), YEARS, `${name}: everything is still there`);
  eq(s.notice().kind, 'restored', `${name}: the page says so`);
  s.load(); s.load(); eq(said.length, 1, `${name}: said once, not on every read`);
  eq(fs.readFileSync(h.f, 'utf8'), text, `${name}: reading changes nothing`);
  const cfg = s.load(); cfg.convention_level = 'Silver'; s.save(cfg);
  eq(h.read(), { ...YEARS, convention_level: 'Silver' }, `${name}: the next click saves one change, not a blank`);
  eq(h.damaged().length, 1, `${name}: the damaged file is kept`);
  eq(fs.readFileSync(path.join(h.d, h.damaged()[0]), 'utf8'), text, `${name}: byte for byte`);
  s.load(); eq(s.notice().saved, h.damaged()[0], `${name}: the page names it`);
  eq(settingsFile(h.f).notice(), null, 'gone after a restart');
}
{ // a typo by hand, fixed by hand: Roost reads the fixed file, the hand edits included
  const h = home(good), s = settingsFile(h.f, { warn: quiet }); s.load();
  fs.writeFileSync(h.f, good.replace('"Gold"', 'Platinum"')); eq(s.load().convention_level, 'Gold');
  fs.writeFileSync(h.f, good.replace('"Gold"', '"Platinum"')); eq(s.load().convention_level, 'Platinum'); eq([s.notice(), h.damaged()], [null, []]);
}
{ // damaged with no copy: defaults, but the file is still set aside
  const h = home('{"goals":'), s = settingsFile(h.f, { warn: quiet });
  eq(s.load(), {}); eq([s.notice().kind, s.known()], ['damaged', false]); s.save({ a: 1 }); eq([h.read(), h.damaged().length], [{ a: 1 }, 1]);
}
{ // saved by Notepad or PowerShell with a byte-order mark: that's a good file
  const h = home('\uFEFF' + good), s = settingsFile(h.f, { warn: quiet }); eq(s.load(), YEARS); eq(s.notice(), null);
}

// ---- there, but it can't be opened: never written over as if it were empty ----
{
  const h = home(good); let locked = true;
  const read = (f, enc) => { if (locked) throw Object.assign(new Error('locked'), { code: 'EIO' }); return fs.readFileSync(f, enc); };
  const s = settingsFile(h.f, { warn: quiet, read });
  s.load(); assert.throws(() => s.save({ goals: {} }), /nothing was saved/); n++;
  eq(s.known(), false, 'and nothing is sent on to the phone');
  eq(h.read(), YEARS, 'untouched');
  locked = false; const cfg = s.load(); eq([cfg, s.known()], [YEARS, true], 'back when it can be opened');
  locked = true; eq([s.load(), s.known()], [YEARS, true], 'locked later: what was last read');
}

// ---- the copies: one per day it changed (as the day began), two weeks of them, without the AI key ----
{
  const h = home(JSON.stringify({ v: 0, ai_key: 'TEST-KEY' })); let day = 1;
  const s = settingsFile(h.f, { warn: quiet, now: () => new Date(2026, 11, day + 10, 9) });
  for (day = 1; day <= 20; day++) { for (const half of [0, 0.5]) { const c = s.load(); c.v = day + half; s.save(c); } }
  const dated = fs.readdirSync(s.dir).filter(f => f !== 'latest.json').sort();
  eq(dated.length, KEEP_DAYS); eq([dated[0], dated[13]], ['config-2026-12-17.json', 'config-2026-12-30.json'], 'the last 14 days');
  const at = f => JSON.parse(fs.readFileSync(path.join(s.dir, f), 'utf8'));
  eq(at('config-2026-12-30.json').v, 19.5, 'the day\'s copy is how the day began'); eq(at('latest.json').v, 20.5, 'and the newest is the last save');
  ok(!fs.readdirSync(s.dir).some(f => fs.readFileSync(path.join(s.dir, f), 'utf8').includes('TEST-KEY')), 'no key in any copy');
  eq(h.read().ai_key, 'TEST-KEY', 'the key stays in config.json');
  fs.writeFileSync(path.join(s.dir, 'latest.json'), '{'); fs.writeFileSync(h.f, ''); eq(settingsFile(h.f, { warn: quiet }).load().v, 19.5, 'the newest copy is damaged too: the day\'s');
}
{ // the copies can't be made: the save still works
  const h = home(good); fs.writeFileSync(path.join(h.d, 'config-backups'), 'in the way');
  const s = settingsFile(h.f, { warn: quiet }); const c = s.load(); c.x = 1; s.save(c); eq(h.read().x, 1);
}

// ---- the real server: a damaged file, one click, nothing lost ----
(async () => {
  const root = path.join(tmp, 'Commissions'), dir = path.join(root, 'roost'), port = require('./fixtures/port.js').freePort();
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(root, 'Clients')); fs.mkdirSync(path.join(root, 'Statements', '2026'), { recursive: true });
  const file = path.join(dir, 'config.json'); fs.writeFileSync(file, good);
  const boot = async () => {
    const c = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, ROOST_HOME: dir, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', why;
    c.stdout.on('data', b => { out += b; }); c.stderr.on('data', b => { out += b; });
    for (let i = 0; i < 600; i++) { try { await fetch(`http://127.0.0.1:${port}/api/data`); return c; } catch (e) { why = e.cause || e; await new Promise(r => setTimeout(r, 50)); } }
    throw new Error(`the server did not start on ${port}: ${why}\n${out.slice(-1500)}`);
  };
  const stop = c => new Promise(r => { c.on('exit', r); c.kill(); });
  const data = async () => (await fetch(`http://127.0.0.1:${port}/api/data`)).json();
  let c = await boot();
  try {
    ok(!(await data()).settings_notice, 'a good file: nothing on the page');
    await stop(c); fs.writeFileSync(file, good.slice(0, 40)); c = await boot();
    eq((await data()).settings_notice.kind, 'restored', 'the page hears about it');
    const r = await fetch(`http://127.0.0.1:${port}/api/goals`, { method: 'POST', body: JSON.stringify({ year: 2026, net: 150000 }) });
    eq(r.status, 200);
    const now = JSON.parse(fs.readFileSync(file, 'utf8'));
    eq([now.profile, now.convention_level], [YEARS.profile, 'Gold'], 'one goal changed, every to-do and prospect still there');
    ok((await data()).settings_notice.saved.startsWith('config-damaged-'), 'and it names the file set aside');

    // damaged with no copy: the phone is told to wait, not sent "no settings" (it would clear its own)
    await stop(c); fs.rmSync(path.join(dir, 'config-backups'), { recursive: true }); fs.writeFileSync(file, '{'); c = await boot();
    const phone = await fetch(`http://127.0.0.1:${port}/api/tailnet-sync`, { headers: { 'Tailscale-User-Login': 'owner@example.com' } }).catch(e => e);
    eq(phone.status, 503, 'phone sync waits');

    // a statement that can't be opened isn't remembered as unreadable: it's read on the next look
    const pdf = path.join(root, 'Statements', '2026', 'busy.pdf'); fs.mkdirSync(pdf);   // reading a folder fails like a locked file
    fs.writeFileSync(path.join(root, 'Statements', '2026', 'cut.pdf'), '%PDF-1.4 nothing in it');
    eq((await data()).unread_files, [{ file: '2026/busy.pdf', reason: 'locked' }, { file: '2026/cut.pdf', reason: 'nodate' }], 'both are named: they are in no total');
    fs.rmdirSync(pdf); eq((await data()).unread_files, [{ file: '2026/cut.pdf', reason: 'nodate' }], 'closed or gone: no longer named');
    fs.mkdirSync(pdf); await data(); await stop(c);
    ok(!fs.existsSync(path.join(dir, '.parse_cache.json')) || !fs.readFileSync(path.join(dir, '.parse_cache.json'), 'utf8').includes('busy.pdf'), 'not remembered');
  } finally { c.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }

  // ---- what the page says ----
  const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const say = new Function(page.match(/function settingsNotice\(n\)\{[\s\S]*?\n\}/)[0] + '; return settingsNotice;')();
  eq(say(undefined), '');
  eq(say({ kind: 'restored', at: new Date(2026, 11, 24, 17, 5).toISOString(), saved: 'config-damaged-2026-12-25-090000.json' }),
    'Your settings file was damaged. Roost is using its own copy from Thursday, December 24 at 5:05 PM. Check your newest to-dos and notes; an AI key has to be entered again. The damaged file was kept as config-damaged-2026-12-25-090000.json in your Roost folder.');
  ok(/no copy of it yet/.test(say({ kind: 'damaged', at: null })));
  console.log(`settingsfile: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
