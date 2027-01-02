'use strict';
// The window never stays black: care.js with a stand-in window and a clock of its own.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { care, WAITS, CALM, HUNG, LOADS, LOADS_MOST, SEEN } = require('../desktop/care');

function world() {
  const w = { t: 1e12, due: [], loads: 0, painted: 0, killed: 0, said: [], visible: true, gone: false, fail: false, stuck: false };
  const win = new EventEmitter(); const wc = new EventEmitter(); win.webContents = wc;
  Object.assign(win, { isDestroyed: () => w.gone, isVisible: () => w.visible, isMinimized: () => false }); Object.assign(wc, { isDestroyed: () => w.gone, invalidate: () => { w.painted++; }, forcefullyCrashRenderer: () => { w.killed++; wc.emit('render-process-gone', {}, { reason: 'killed', exitCode: 1 }); } });
  const later = (fn, ms) => { const j = { fn, at: w.t + ms }; w.due.push(j); return j; }; const stop = (j) => { w.due = w.due.filter((x) => x !== j); };
  w.pass = async (ms) => { const end = w.t + ms; for (;;) { const j = w.due.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!j) break; w.t = Math.max(w.t, j.at); stop(j); j.fn(); await null; await null; await null; } w.t = end; };
  w.care = care(win, { load: async () => { w.loads++; if (w.fail) { wc.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'file:///x', true); throw new Error('ERR_FAILED'); } if (!w.stuck) wc.emit('did-finish-load'); }, log: (t) => w.said.push(t), now: () => w.t, later, stop });
  return Object.assign(w, { win, wc });
}

test('her page ended: it is loaded again at once, and the log says why', async () => {
  const w = world(); w.wc.emit('render-process-gone', {}, { reason: 'oom', exitCode: 5 }); await w.pass(WAITS[0] - 1); assert.strictEqual(w.loads, 0); await w.pass(1); assert.strictEqual(w.loads, 1);
  assert.deepStrictEqual(w.said, ['window: its page ended (oom, code 5); loading it again']);
  w.wc.emit('render-process-gone', {}, { reason: 'clean-exit' }); await w.pass(CALM); assert.strictEqual(w.loads, 1, 'closed on purpose');
});

test('one that ends again and again is tried with longer pauses, for as long as it takes, never in a tight loop', async () => {
  const w = world(); const at = []; for (let i = 0; i < 7; i++) { w.wc.emit('render-process-gone', {}, { reason: 'crashed' }); w.wc.emit('render-process-gone', {}, { reason: 'crashed' }); const n = w.loads; const from = w.t; while (w.loads === n) await w.pass(100); at.push(w.t - from); }
  assert.deepStrictEqual(at, [300, 3e3, 10e3, 30e3, 60e3, 60e3, 60e3]); assert.strictEqual(w.loads, 7, 'two words about one end are one try');
  await w.pass(CALM + 1); w.wc.emit('render-process-gone', {}, { reason: 'crashed' }); await w.pass(300); assert.strictEqual(w.loads, 8, 'after ten calm minutes it is quick again');
});

test('a page that could not be read from a busy drive is tried until it can', async () => {
  const w = world(); w.fail = true; w.wc.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'file:///x', true); await w.pass(20e3); assert.strictEqual(w.loads, 3); w.fail = false; await w.pass(30e3); assert.strictEqual(w.loads, 4); await w.pass(36e5); assert.strictEqual(w.loads, 4);
  w.wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///x', true); w.wc.emit('did-fail-load', {}, -2, 'x', 'https://frame', false); await w.pass(36e5); assert.strictEqual(w.loads, 4, 'another load took its place, or only a part of the page');
});

test('no answer for a minute ends it; one that answers in time is left alone', async () => {
  const w = world(); w.win.emit('unresponsive'); w.win.emit('unresponsive'); await w.pass(HUNG - 1); w.win.emit('responsive'); await w.pass(HUNG); assert.deepStrictEqual([w.killed, w.loads], [0, 0]);
  w.win.emit('unresponsive'); await w.pass(HUNG + 300); assert.deepStrictEqual([w.killed, w.loads], [1, 1]);
});

test('shown again or unlocked: painted anew; hidden or closed: nothing happens any more', async () => {
  const w = world(); w.win.emit('show'); w.win.emit('restore'); w.care.paint(); assert.strictEqual(w.painted, 3); w.visible = false; w.care.paint(); assert.strictEqual(w.painted, 3);
  w.wc.emit('render-process-gone', {}, { reason: 'crashed' }); w.gone = true; w.win.emit('closed'); await w.pass(36e5); w.care.again('x'); w.care.paint(); await w.pass(36e5); assert.deepStrictEqual([w.loads, w.painted, w.due.length], [0, 3, 0]);
});

test('a page whose load never ends (a read that did not come back while Windows started) is begun again, with more time each time', async () => {
  const w = world(); w.stuck = true; w.care.go(); await w.pass(LOADS - 1); assert.deepStrictEqual([w.loads, w.killed], [1, 0]); await w.pass(1 + 300); assert.deepStrictEqual([w.loads, w.killed], [2, 1]);
  assert.match(w.said[0], /^window: her page has not loaded in 120 s, ending it$/); await w.pass(2 * LOADS - 1); assert.strictEqual(w.killed, 1); await w.pass(1); assert.strictEqual(w.killed, 2); await w.pass(36e5 * 3); const n = w.killed; await w.pass(LOADS_MOST + 61e3); assert.strictEqual(w.killed, n + 1, 'never given up');
  w.stuck = false; await w.pass(LOADS_MOST + 61e3); const k = w.killed; await w.pass(36e5 * 5); assert.strictEqual(w.killed, k, 'loaded, and left alone');
});

test('somebody opens the window and it has not loaded: begun again at once, not after two minutes', async () => {
  const w = world(); w.stuck = true; w.care.go(); await w.pass(SEEN - 1e3); w.win.emit('show'); assert.strictEqual(w.killed, 0, 'it has only just begun'); await w.pass(2e3); w.stuck = false; w.win.emit('show'); assert.strictEqual(w.killed, 1); await w.pass(300); assert.strictEqual(w.loads, 2); w.win.emit('show'); await w.pass(36e5); assert.deepStrictEqual([w.loads, w.killed], [2, 1]);
});

test('on Windows nobody asks whether her window is covered, and what somebody else turned off stays off', () => {
  const { uncovered, COVERED } = require('../desktop/care');
  const app = (was) => { const sw = new Map(was ? [['disable-features', was]] : []); return { sw, commandLine: { getSwitchValue: (k) => sw.get(k) || '', appendSwitch: (k, v) => sw.set(k, v) } }; };
  const off = (was, platform = 'win32') => { const a = app(was); uncovered(a, platform); return a.sw.get('disable-features'); };
  assert.strictEqual(COVERED, 'CalculateNativeWinOcclusion'); // Chromium's own name for it (ui/aura/native_window_occlusion_tracker_win)
  assert.deepStrictEqual([off(), off('A,B'), off(COVERED), off('', 'linux')], [COVERED, `A,B,${COVERED}`, COVERED, undefined]);
  const main = require('fs').readFileSync(require('path').join(__dirname, '..', 'desktop', 'main.js'), 'utf8'); const at = main.indexOf('uncovered(app)'); assert.ok(at > 0 && at < main.indexOf('app.whenReady()'), 'before the app is ready, else it has no effect');
});

test('Roost: the window loads through it, always the page that belongs there, and care.js ships with the app', () => {
  const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'desktop');
  const main = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
  assert.strictEqual((main.match(/\.loadURL\(|\.loadFile\(/g) || []).length, 2, 'the two loads are in loadPage, nowhere else');
  assert.match(main, /const loadPage = \(w\) => \(page \? w\.loadURL\(page\) : w\.loadFile\(/);
  assert.match(main, /care\(w, \{ load: \(\) => loadPage\(w\), log: careLog \}\)/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).build.files.includes('*.js'));
  // the server of the page is gone: it is not asked again and again, the page that waits is shown
  assert.match(main, /server = null; page = null;/);
});
