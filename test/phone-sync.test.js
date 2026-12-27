'use strict';
// Phone side of sync: android/web/android-shim.js + mobile/mobile-runtime.js run together in a sandbox with
// a fake Android bridge, checking what the "Synced from desktop" chip is told (window.RoostSource and the
// 'roost:source' event), the fallback to the picked file, and that an older fallback file never rolls
// statements back. Also checks that Roost Mobile's build patches still find their spots in index.html.
// Synthetic statements only. Zero dependencies. Run: node test/phone-sync.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts use CRLF
const SHIM = read('android/web/android-shim.js');
const RUNTIME = read('mobile/mobile-runtime.js');
const { PATCHES, applyAndroidWording } = require('../android/scripts/android-wording.js');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const rec = (date, net) => ({ file: date + '.pdf', holder: 'Demo Agent', date, year: +date.slice(0, 4), pending: false, paid: true,
  pay_period_net: net, advances_total: net, residual_total: 0, chargebacks_total: 0, pending_total: 0,
  items: [{ section: 'advances', policy: 'D' + date.replace(/-/g, ''), client: 'SAMPLE, ALICE', product: 'DEMO PLAN', carrier: 'Demo Carrier', premium: 0, comm_pct: 0, payable: net, agents: [] }] });
const syncFile = (made, recs, unread) => zlib.gzipSync(JSON.stringify({ v: 1, made, source: 'Roost', records: recs, config: {}, unread })).toString('base64');
const THREE = [rec('2026-10-02', 300), rec('2026-10-09', 310), rec('2026-10-16', 320)];

// A page: the shim (only when `bridge` is given) then the runtime, as android/scripts/build-web.js orders them.
// Elements the runtime writes to (Sync button, status line, count), so tests can read what the dialog says.
function el() { return { textContent: '', innerHTML: '', disabled: false, style: {}, classList: { toggle() {}, add() {}, remove() {} } }; }
function page(bridge) {
  const target = new EventTarget(), events = [];
  const els = { rmSyncGo: el(), rmSyncStatus: el(), rmCount: el(), rmSyncBtn: el(), rmSyncModal: el(), rmWipeC: el() };
  const win = {
    setTimeout, clearTimeout, Promise, JSON, Object, Array, String, Number, Math, Date, Error, console, atob, btoa,
    URLSearchParams, Response, Uint8Array, CustomEvent,
    addEventListener: (t, f) => target.addEventListener(t, f),
    dispatchEvent: e => { if (e.type === 'roost:source') events.push(e.detail); return target.dispatchEvent(e); },
    document: { hidden: false, addEventListener() {}, getElementById: id => els[id] || null },
    pako: { ungzip: (u8, o) => zlib.gunzipSync(Buffer.from(u8)).toString(o && o.to === 'string' ? 'utf8' : undefined) },
    RoostCore: { settingsmerge: require('../settingsmerge.js') }, RoostBuffer: Buffer,
  };
  win.window = win; win.fetch = async () => { throw new Error('no network in tests'); };
  if (bridge) win.RoostAndroid = bridge;
  vm.createContext(win);
  vm.runInContext(SHIM, win, { filename: 'android-shim.js' });
  vm.runInContext(RUNTIME, win, { filename: 'mobile-runtime.js' });
  return { win, events, els };
}
// Fake MainActivity.Bridge. `desk` is the desktop answer ({error} = unreachable); `file` is the picked sync file.
function bridge(o) {
  let store = o.store || '{}';
  const later = (id, v) => setTimeout(() => o.win.__roostCb(id, v), 5);
  return {
    version: () => '1.0.test', load: () => store, save: j => { store = j; }, saved: () => store,
    fetchDesktopSync: id => later(id, JSON.stringify(o.desk())),
    readDesktopSync: () => o.deskB64,
    syncFileInfo: () => o.file ? JSON.stringify({ name: 'roost-sync.json.gz', modified: o.fileMade }) : null,
    pickSyncFile: id => later(id, 'null'),
    readSyncFile: () => o.file || null, clearSyncFile() {}, saveDownload: () => 'ok',
  };
}
async function phone(o) {
  const b = bridge(o), p = page(b); o.win = p.win;
  await p.win.RM.readyP;
  return { ...p, b, RM: p.win.RM, sync: async auto => { p.win.__roostAuto = auto ? 1 : 0; await p.win.RM.sync(); await sleep(60); } };
}

(async () => {
  // Web / desktop: no bridge, so the shim does nothing and no source is published.
  {
    const target = { document: { addEventListener() {} } };
    vm.createContext(target); target.window = target;
    vm.runInContext(SHIM, target);
    ok(!('RoostAndroidInfo' in target) && !('claude' in target), 'without the Android bridge the shim leaves the page alone');
  }

  // 1) Desktop answers: data comes from the desktop.
  const now = new Date().toISOString();
  const o1 = { desk: () => ({ name: 'roost-sync.json.gz', modified: now, host: 'desk.example.ts.net', bytes: 1 }), deskB64: syncFile(now, THREE) };
  const a = await phone(o1);
  await a.sync(true);
  const s1 = a.win.RoostSource;
  eq([s1.state, s1.from, s1.count], ['ok', 'desktop', 3], 'synced from the desktop: ok · desktop · 3 statements');
  ok(Date.now() - Date.parse(s1.at) < 5000, 'sync time is now');
  ok(a.events.some(e => e && e.state === 'syncing' && e.from === 'desktop'), "'roost:source' announced the sync while it ran");
  eq(a.events[a.events.length - 1], s1, "the last 'roost:source' event matches window.RoostSource");
  eq(a.win.RoostAndroidInfo.desktop.ok, true, 'the shim records the desktop answered');
  eq(a.RM.recs.length, 3, 'statements saved on the phone');

  // 2) Next open, desktop down, no picked file: keep what's there, say the desktop isn't reachable.
  o1.desk = () => ({ error: 'the desktop answered 502' });
  await a.sync(true);
  const s2 = a.win.RoostSource;
  eq([s2.state, s2.count, s2.note], ['unreachable', 3, 'the desktop answered 502'], 'desktop down: unreachable, still 3 statements, with the reason');
  eq(s2.at, s1.at, 'unreachable keeps the last sync time');
  eq(a.RM.recs.length, 3, 'nothing removed');

  // 3) A reload restores the chip from the saved sync record (no sync attempted yet).
  await sleep(450);   // the shim writes the phone's store 400 ms after the last change
  const o3 = { desk: o1.desk, store: a.b.saved() };
  const c = await phone(o3);
  await sleep(60);
  eq([c.win.RoostSource.state, c.win.RoostSource.from, c.win.RoostSource.count], ['ok', 'desktop', 3], 'after a reload: last desktop sync is shown');

  // 4) Desktop down, picked file is newer: use the file and say so.
  const later = new Date(Date.now() + 60000).toISOString();
  o3.file = syncFile(later, THREE.concat([rec('2026-10-23', 330)])); o3.fileMade = later;
  await c.sync(true);
  const s4 = c.win.RoostSource;
  eq([s4.state, s4.from, s4.count, s4.made], ['fallback', 'file', 4, later], 'desktop down + file: fallback from the file');
  eq(c.RM.recs.length, 4, 'the newer file added its statement');

  // 5) Desktop down, picked file older than the last sync: do not roll back.
  const o5 = { desk: o1.desk, store: a.b.saved(), file: syncFile('2026-01-01T00:00:00.000Z', THREE.slice(0, 1)), fileMade: '2026-01-01T00:00:00.000Z' };
  const d = await phone(o5);
  await d.sync(true);
  eq(d.win.RoostSource.state, 'unreachable', 'an older file is not applied');
  eq(d.RM.recs.length, 3, 'no statements removed by an older file');

  // 6) First run, desktop down, no file: nothing synced yet.
  const e = await phone({ desk: () => ({ error: 'couldn’t reach the desktop over Tailscale.' }) });
  await e.sync(true);
  eq([e.win.RoostSource.state, e.win.RoostSource.count, e.win.RoostSource.at], ['unreachable', 0, null], 'first run, desktop down: unreachable, nothing yet');

  // 7) A statement the desktop can't open right now (still being copied from the laptop, open elsewhere) isn't deleted here.
  {
    const o = { desk: o1.desk, store: a.b.saved() }, p = await phone(o);
    let n = 0; const send = async (recs, unread) => { const at = new Date(Date.now() + ++n * 1000).toISOString(); o.desk = () => ({ name: 'roost-sync.json.gz', modified: at, host: 'desk', bytes: 1 }); o.deskB64 = syncFile(at, recs, unread); await p.sync(false); return JSON.parse(JSON.stringify(p.RM.recs.map(r => r.date))); };
    const all = THREE.map(r => r.date), data = async () => { const u = (await p.win.fetch('/api/data').then(x => x.json())).unread_files; return u && JSON.parse(JSON.stringify(u)); };
    p.win.RoostCore.buildSummary = recs => ({ net: recs.reduce((s, r) => s + r.pay_period_net, 0) });
    eq(await send(THREE.slice(0, 2), [{ file: '2026/2026-10-16.pdf', reason: 'locked' }]), all, 'the statement stays on the phone');
    eq((await p.win.fetch('/api/data').then(x => x.json())).net, 930, 'and in the total: 300 + 310 + 320');
    ok(/1 statement the desktop couldn’t open just now was kept/.test(p.RM.syncStatus.text), 'the dialog says so: ' + p.RM.syncStatus.text);
    eq(await data(), undefined, 'it is in the totals here, so nothing is named as missing');
    eq(await send([], [{ file: '2026/(the whole folder)', reason: 'locked' }]), all, 'the whole year couldn’t be opened: every statement of it stays');
    eq(await send(THREE.slice(0, 2), [{ file: '2025/2026-10-16-other.pdf', reason: 'broken' }]), all.slice(0, 2), 'a different unread file keeps nothing: this one was really deleted');
    eq(await data(), [{ file: '2025/2026-10-16-other.pdf', reason: 'broken' }], 'a file no device can read is named on the phone too');
    eq(await send(THREE), all, 'readable again: all three');
    eq(await data(), undefined, 'and nothing is named any more');
  }

  // The dialog speaks of the desktop on Android: Sync button, idle status (mentions Tailscale), last-sync line.
  {
    const f = await phone({ desk: () => ({ error: 'x' }) });
    f.RM.openSync();
    eq(f.els.rmSyncGo.textContent, 'Sync from desktop', 'Android: the dialog button says Sync from desktop');
    ok(/desktop over Tailscale/.test(f.els.rmSyncStatus.textContent) && !/Google Drive/.test(f.els.rmSyncStatus.textContent),
      'Android: before any sync, the status line says it pulls from the desktop over Tailscale');
    a.RM.openSync();
    ok(/^Last synced .* · desktop data from /.test(a.els.rmSyncStatus.textContent), 'Android: after a sync, the status line says desktop data');
    // An unreadable picked file is reported as such, not as "Google Drive didn't answer".
    const g = await phone({ desk: () => ({ error: 'the desktop answered 502' }), file: 'bm90IGd6aXA=', fileMade: now });
    await g.sync(false);
    ok(/^Sync failed: that isn’t roost-sync\.json\.gz/.test(g.els.rmSyncStatus.textContent) && !/Google Drive/.test(g.els.rmSyncStatus.textContent),
      'Android: a bad picked file gets its own message, not a Google Drive one: ' + g.els.rmSyncStatus.textContent);
  }
  // Roost Mobile on claude.ai (no bridge) keeps its laptop / Google Drive wording.
  {
    const w = page(null);
    w.win.RM.openSync();
    eq(w.els.rmSyncGo.textContent, 'Sync from laptop', 'claude.ai: the dialog button still says Sync from laptop');
    ok(/Google Drive/.test(w.els.rmSyncStatus.textContent), 'claude.ai: the status line still talks about Google Drive');
  }

  // Tapping the chip opens the Sync & data dialog.
  let opened = 0; a.RM.openSync = () => { opened++; };
  a.win.dispatchEvent(new CustomEvent('roost:source-open'));
  eq(opened, 1, "'roost:source-open' opens the sync dialog");

  // Settings saved on the phone go through the same /api/profile the desktop has: follow-up marks (Done / Snooze)
  // are tidied by followups.js and come back with the call list in /api/data.
  {
    const fu = require('../followups.js'), { buildSummary } = require('../aggregate.js');
    const b = bridge({ desk: () => ({ error: 'off' }) }), p = page(b);
    p.win.RoostCore = { buildSummary, followups: fu, settingsmerge: require('../settingsmerge.js') };
    vm.runInContext(RUNTIME, p.win, { filename: 'mobile-runtime.js' });
    b.win = p.win; await p.win.RM.readyP;
    const ma = (date, policy) => Object.assign(rec(date, 300), { items: [{ section: 'advances', policy, client: 'SAMPLE, BOB', product: 'HUMANA MEDADVANTAGE PPO', carrier: 'Humana', premium: 0, comm_pct: 0, payable: 300, agents: [] }] });
    const back = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);   // a new Medicare Advantage client is on the list for 90 days, so the statement is always a recent one
    p.win.RM.recs = [ma(back(52), 'M1'), rec(back(45), 100)];
    const id = fu.fuId('ma_window', 'SAMPLE, BOB', 'M1');
    const post = o => p.win.fetch('/api/profile', { method: 'POST', body: JSON.stringify(o) }).then(r => r.json());
    const r = await post({ followups: { [id]: { s: 'done', at: back(36) }, nothex: { s: 'done' }, abcdefabcdef: { s: 'snooze' } } });
    eq(r.profile.followups, { [id]: { s: 'done', at: back(36) } }, 'phone: follow-up marks saved, malformed ones dropped');
    const d = await p.win.fetch('/api/data').then(x => x.json());
    const it = d.followups.items.find(x => x.id === id);
    ok(it && it.kind === 'ma_window' && it.status === 'done' && d.followups.state[id].s === 'done', 'phone: the call list comes back with the mark applied');
    const r2 = await post({ followups: {} });
    ok(!('followups' in r2.profile), 'phone: clearing every mark removes the setting');
    p.win.RoostCore.onboardingState = require('../aggregate.js').onboardingState;
    const r3 = await post({ onboarding: { hidden: true, skipped: ['prefs', 'nope'] } });
    eq(r3.profile.onboarding, { hidden: true, skipped: ['prefs'] }, 'phone: the Getting started checklist\'s state saves, tidied');
    ok((await p.win.fetch('/api/data').then(x => x.json())).onboarding.hidden === true, 'phone: and comes back with the data');
    p.win.RoostCore.seasons = require('../seasons.js');
    const r4 = await post({ season_targets: { 'aep-2026': { apps: '40', commission: 15000 }, 'nope-1': { apps: 3 }, 'oep-2027': { apps: -1 } } });
    eq(r4.profile.season_targets, { 'aep-2026': { apps: 40, commission: 15000 } }, 'phone: AEP / OEP targets save, tidied');
    eq((await p.win.fetch('/api/data').then(x => x.json())).seasons.targets, { 'aep-2026': { apps: 40, commission: 15000 } }, 'phone: and come back with the seasons');
    ok(!('season_targets' in (await post({ season_targets: {} })).profile), 'phone: clearing them removes the setting');
    // Referrals & households: one change at a time through /api/referrals, applied by referrals.js
    p.win.RoostCore.referrals = require('../referrals.js');
    const ref = o => p.win.fetch('/api/referrals', { method: 'POST', body: JSON.stringify(o) });
    const bob = p.win.RoostCore.referrals.clientId('SAMPLE, BOB');
    eq(await (await ref({ action: 'refer', id: bob, by_name: '  Dr. Lee ' })).json(), { status: 'ok' }, 'phone: a referral saves');
    const rd = (await p.win.fetch('/api/data').then(x => x.json())).referrals;
    eq(rd.referred.map(x => [x.client, x.by.name]), [['SAMPLE, BOB', 'Dr. Lee']], 'phone: and comes back with the referrals');
    ok(!(await ref({ action: 'refer', id: bob, by_id: bob })).ok, 'phone: a bad change is refused');
    await ref({ action: 'unrefer', id: bob });
    eq((await p.win.fetch('/api/data').then(x => x.json())).referrals.referred, [], 'phone: and removed again');
    // Carrier disputes: one change at a time through /api/disputes, applied by disputes.js
    p.win.RoostCore.disputes = require('../disputes.js');
    const dsp = o => p.win.fetch('/api/disputes', { method: 'POST', body: JSON.stringify(o) });
    eq(await (await dsp({ action: 'add', carrier: ' Humana ', kind: 'missed', amount: 64, ref: 'CS-1' })).json(), { status: 'ok', id: 'd1' }, 'phone: a dispute saves');
    const dd = (await p.win.fetch('/api/data').then(x => x.json())).disputes;
    eq(dd.items.map(x => [x.id, x.carrier, x.amount, x.ref, x.status]), [['d1', 'Humana', 64, 'CS-1', 'open']], 'phone: and comes back with the disputes');
    ok(!(await dsp({ action: 'add', carrier: 'X', kind: 'nope' })).ok, 'phone: a bad change is refused');
    await dsp({ action: 'close', id: 'd1', outcome: 'paid' });
    eq((await p.win.fetch('/api/data').then(x => x.json())).disputes.totals.recovered, 64, 'phone: closed as paid, it counts as recovered');
    await dsp({ action: 'delete', id: 'd1' });
    eq((await p.win.fetch('/api/data').then(x => x.json())).disputes.items, [], 'phone: and deleted again');
  }

  // What's saved on the phone is never taken for empty (Dec 25 2026): the next save would write that over everything.
  {
    const CFG = 'settings/roost-config', goals = { 2026: { net: 120000 } }, was = JSON.stringify({ [CFG]: { config: { goals, profile: { name: 'Demo Agent' } } } });
    const open = async (text, before) => {   // the app opens on a damaged file
      const calls = []; let win; const saved = [];
      const b = { version: () => '1.0.test', load: () => text, loadBefore: () => { calls.push('before'); return before; }, setAside: () => { calls.push('aside'); }, save: j => { saved.push(j); return 'ok'; }, syncFileInfo: () => null };
      const p = page(b); win = p.win; await win.RM.readyP; return { win, calls, saved };
    };
    for (const [name, text] of [['cut short', was.slice(0, 40)], ['blank', ''], ['all zeros', '\0\0\0']]) {
      const p = await open(text, was);
      eq(p.calls, ['aside', 'before'], 'phone, file ' + name + ': moved aside, then the copy');
      eq(p.win.RM.cfg.goals, goals, 'phone, file ' + name + ': the goals are there');
      await p.win.fetch('/api/goals', { method: 'POST', body: JSON.stringify({ year: 2027, net: 130000 }) }); await sleep(450);
      eq(JSON.parse(p.saved.pop())[CFG].config, { goals: { ...goals, 2027: { net: 130000 } }, profile: { name: 'Demo Agent' } }, 'phone, file ' + name + ': one goal added, nothing lost');
    }
    const fine = await open(was, 'unused'); eq(fine.calls, [], 'phone: a good file is just read');
    const none = await open('{', ''); eq([none.win.RoostAndroidInfo.restored, JSON.stringify(none.win.RM.cfg)], ['none', '{}'], 'phone: damaged and no copy');

    // settings not read yet: a save is refused, not written over them
    fine.win.RM.cfgRead = false;
    const r = await fine.win.fetch('/api/goals', { method: 'POST', body: JSON.stringify({ year: 2027, net: 1 }) }).then(x => x.json(), e => ({ status: 'error', message: e.message }));
    await sleep(450);
    eq([r.status === 'ok', fine.saved.length], [false, 0], 'phone: nothing saved over settings that were not read'); ok(/loaded yet/.test(r.message || r.error || ''), 'phone: and it says why');

    // the desktop's settings are suddenly all gone: its file is lost, so the phone keeps its own; one cleared part still syncs
    const file = (made, config) => zlib.gzipSync(JSON.stringify({ v: 1, made, source: 'Roost', records: [], config })).toString('base64');
    const at = d => `2026-12-${d}T10:00:00.000Z`, o = { desk: () => ({ name: 'roost-sync.json.gz', modified: at(20), host: 'desk' }), deskB64: file(at(20), { goals, profile: { name: 'Demo Agent' }, expenses: { 2026: { leads: 5 } } }) };
    const p = await phone(o); await p.sync();
    eq(p.RM.cfg.goals, goals, 'phone: settings came over');
    o.deskB64 = file(at(21), {}); await p.sync();
    eq([p.RM.cfg.goals, p.RM.cfg.profile], [goals, { name: 'Demo Agent' }], 'phone: a desktop with no settings at all clears nothing');
    o.deskB64 = file(at(22), { goals, profile: { name: 'Demo Agent' } }); await p.sync();
    eq([p.RM.cfg.goals, p.RM.cfg.expenses], [goals, undefined], 'phone: one part cleared on the desktop is cleared here');
  }

  // Roost Mobile's build patches index.html by exact text; each spot must still exist, or the Android build breaks.
  {
    const html = read('index.html'), build = read('mobile/build.js');
    const anchors = [...build.matchAll(/\brep\(\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")\s*,/g)].map(m => new Function('return ' + m[1])());
    ok(anchors.length >= 10, 'found the build patches (' + anchors.length + ')');
    for (const s of anchors) ok(html.includes(s), 'index.html still has the text mobile/build.js patches: ' + s.slice(0, 70));
  }

  // The Android build rewords Roost Mobile's build (android/scripts/android-wording.js). Each patch's text must be
  // in mobile/build.js (which writes it into the page), and afterwards the Sync & data dialog must fit Tailscale sync.
  {
    const build = read('mobile/build.js');
    ok(PATCHES.length >= 6, 'found the Android wording patches (' + PATCHES.length + ')');
    for (const [from, , label] of PATCHES) ok(build.includes(from), 'mobile/build.js still has the text Android rewords: ' + label);
    const dlg = t => t.slice(t.indexOf('id="rmSyncModal"'), t.indexOf('id="rmToast"'));
    const mob = dlg(build), andr = dlg(applyAndroidWording(build));
    ok(mob.length > 500 && andr.length > 500, 'found the Sync & data dialog in the build');
    for (const s of ['Sync from laptop', 'No Google Drive', 'signed in to Claude', 'Roost Mobile'])
      ok(!andr.includes(s), 'Android dialog no longer says "' + s + '"');
    for (const s of ['>Sync from desktop</button>', 'over Tailscale', 'on this phone', 'Roost on your desktop'])
      ok(andr.includes(s), 'Android dialog says "' + s + '"');
    for (const s of ['>Sync from laptop</button>', 'No Google Drive set up?', 'signed in to Claude on'])
      ok(mob.includes(s), 'Roost Mobile (claude.ai) dialog keeps "' + s + '"');
    const built = applyAndroidWording(build);
    ok(!/label:'Sync from laptop'|aria-label="Sync from laptop"/.test(built), 'Android header button and command palette say Sync from desktop');
    assert.throws(() => applyAndroidWording('<html></html>'), /Android wording cannot find/); pass++;
  }

  console.log(`phone-sync: ${pass} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
