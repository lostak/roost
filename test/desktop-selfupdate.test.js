// selfupdate.js: a hidden app installs silently and starts again (Dec 18 2026: My Life and Roost vanished from the
// laptop tray after updating), and the first check waits after Windows sign-in. Same test in my-life/desktop/test.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const su = require("../desktop/selfupdate");

function fakeUpdater() {
  const on = {}; const calls = [];
  return { on: (ev, fn) => { on[ev] = fn; }, emit: (ev, x) => on[ev](x), calls, checkForUpdates: () => { calls.push(["check"]); return Promise.resolve(); }, quitAndInstall: (...a) => calls.push(["install", ...a]) };
}
function fakeTimers() {
  const t = { timeouts: [], intervals: [] };
  t.setTimeout = (fn, ms) => { t.timeouts.push({ fn, ms }); return t.timeouts.length; };
  t.setInterval = (fn, ms) => { t.intervals.push({ fn, ms }); return t.intervals.length; };
  return t;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "su-"));

test("started with Windows: first check after 6 minutes; opened by hand: after 1 minute; then hourly", () => {
  for (const [hidden, ms] of [[true, 6 * 60e3], [false, 60e3]]) {
    const u = fakeUpdater(); const t = fakeTimers();
    su.setup({ autoUpdater: u, dataDir: tmp(), startedHidden: hidden, timers: t });
    assert.strictEqual(u.calls.length, 0, "nothing checked at start-up");
    assert.deepStrictEqual(t.timeouts.map((x) => x.ms), [ms]);
    assert.deepStrictEqual(t.intervals.map((x) => x.ms), [60 * 60e3]);
    t.timeouts[0].fn();
    assert.deepStrictEqual(u.calls, [["check"]]);
  }
});

test("hidden app: installs silently AND starts again, and the new copy comes back hidden", () => {
  const dir = tmp(); const u = fakeUpdater(); const t = fakeTimers(); let quitting = false; let ready = null;
  su.setup({ autoUpdater: u, dataDir: dir, isWindowHidden: () => true, onReady: (v) => { ready = v; }, markQuitting: () => { quitting = true; }, timers: t, now: () => 1000 });
  u.emit("update-downloaded", { version: "1.1.57" });
  assert.strictEqual(ready, "1.1.57");
  const install = t.timeouts.find((x) => x.ms === 5000);
  assert.ok(install, "installs 5 s later");
  install.fn();
  assert.deepStrictEqual(u.calls.filter((c) => c[0] === "install"), [["install", true, true]], "quitAndInstall(silent, runAfter): never (true, false) again");
  assert.strictEqual(quitting, true);
  // The copy the installer starts reads the marker once and stays in the tray.
  assert.strictEqual(su.startHidden([], dir, 1000 + 60e3), true);
  assert.strictEqual(su.startHidden([], dir, 1000 + 61e3), false, "marker is used up");
});

test("an open window is never closed under you: it only offers the restart", () => {
  const u = fakeUpdater(); const t = fakeTimers(); let offered = null;
  su.setup({ autoUpdater: u, dataDir: tmp(), isWindowHidden: () => false, notify: (v, install) => { offered = { v, install }; }, timers: t });
  u.emit("update-downloaded", { version: "2.1.64" });
  assert.strictEqual(t.timeouts.filter((x) => x.ms === 5000).length, 0);
  assert.strictEqual(offered.v, "2.1.64");
  offered.install();
  assert.deepStrictEqual(u.calls.filter((c) => c[0] === "install"), [["install", true, true]], "a click restarts it open (no hidden marker)");
});

test("a window opened during the 5 s wait cancels the hidden install", () => {
  const u = fakeUpdater(); const t = fakeTimers(); let hidden = true;
  su.setup({ autoUpdater: u, dataDir: tmp(), isWindowHidden: () => hidden, timers: t });
  u.emit("update-downloaded", { version: "1" });
  hidden = false;
  t.timeouts.find((x) => x.ms === 5000).fn();
  assert.strictEqual(u.calls.filter((c) => c[0] === "install").length, 0);
});

test("the hidden marker: --hidden always hides; an old or broken marker doesn't", () => {
  const dir = tmp();
  assert.strictEqual(su.startHidden(["x.exe", "--hidden"], dir), true);
  assert.strictEqual(su.startHidden(["x.exe"], dir), false);
  su.writeHiddenMarker(dir, 0);
  assert.strictEqual(su.startHidden([], dir, 16 * 60e3), false, "older than 15 minutes");
  fs.writeFileSync(path.join(dir, su.MARKER), "not json");
  assert.strictEqual(su.startHidden([], dir), false);
});

test("window focus checks again at most every 10 minutes", () => {
  let now = 0; const u = fakeUpdater();
  const r = su.setup({ autoUpdater: u, dataDir: tmp(), timers: fakeTimers(), now: () => now });
  r.onFocus(); now = 5 * 60e3; r.onFocus(); now = 11 * 60e3; r.onFocus();
  return new Promise((res) => setImmediate(() => { assert.strictEqual(u.calls.filter((c) => c[0] === "check").length, 2); res(); }));
});

test("main.js only installs through selfupdate (no hidden quit without restart)", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "desktop", "main.js"), "utf8");
  assert.doesNotMatch(main, /quitAndInstall\(true, false\)/);
  assert.doesNotMatch(main, /checkForUpdates\(/, "checks are timed by selfupdate.js");
});
