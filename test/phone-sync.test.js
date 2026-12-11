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

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const rec = (date, net) => ({ file: date + '.pdf', holder: 'Demo Agent', date, year: +date.slice(0, 4), pending: false, paid: true,
  pay_period_net: net, advances_total: net, residual_total: 0, chargebacks_total: 0, pending_total: 0,
  items: [{ section: 'advances', policy: 'D' + date.replace(/-/g, ''), client: 'SAMPLE, ALICE', product: 'DEMO PLAN', carrier: 'Demo Carrier', premium: 0, comm_pct: 0, payable: net, agents: [] }] });
const syncFile = (made, recs) => zlib.gzipSync(JSON.stringify({ v: 1, made, source: 'Roost', records: recs, config: {} })).toString('base64');
const THREE = [rec('2026-10-02', 300), rec('2026-10-09', 310), rec('2026-10-16', 320)];

// A page: the shim (only when `bridge` is given) then the runtime, as android/scripts/build-web.js orders them.
function page(bridge) {
  const target = new EventTarget(), events = [];
  const win = {
    setTimeout, clearTimeout, Promise, JSON, Object, Array, String, Number, Math, Date, Error, console, atob, btoa,
    URLSearchParams, Response, Uint8Array, CustomEvent,
    addEventListener: (t, f) => target.addEventListener(t, f),
    dispatchEvent: e => { if (e.type === 'roost:source') events.push(e.detail); return target.dispatchEvent(e); },
    document: { hidden: false, addEventListener() {}, getElementById() { return null; } },
    pako: { ungzip: (u8, o) => zlib.gunzipSync(Buffer.from(u8)).toString(o && o.to === 'string' ? 'utf8' : undefined) },
    RoostCore: {}, RoostBuffer: Buffer,
  };
  win.window = win; win.fetch = async () => { throw new Error('no network in tests'); };
  if (bridge) win.RoostAndroid = bridge;
  vm.createContext(win);
  vm.runInContext(SHIM, win, { filename: 'android-shim.js' });
  vm.runInContext(RUNTIME, win, { filename: 'mobile-runtime.js' });
  return { win, events };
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

  // Tapping the chip opens the Sync & data dialog.
  let opened = 0; a.RM.openSync = () => { opened++; };
  a.win.dispatchEvent(new CustomEvent('roost:source-open'));
  eq(opened, 1, "'roost:source-open' opens the sync dialog");

  // Roost Mobile's build patches index.html by exact text; each spot must still exist, or the Android build breaks.
  {
    const html = read('index.html'), build = read('mobile/build.js');
    const anchors = [...build.matchAll(/\brep\(\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")\s*,/g)].map(m => new Function('return ' + m[1])());
    ok(anchors.length >= 10, 'found the build patches (' + anchors.length + ')');
    for (const s of anchors) ok(html.includes(s), 'index.html still has the text mobile/build.js patches: ' + s.slice(0, 70));
  }

  console.log(`phone-sync: ${pass} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
