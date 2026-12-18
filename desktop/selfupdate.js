// Self-updates for the Windows app (electron-updater). The same file ships in My Life (my-life/desktop) and Roost
// (roost/desktop); keep the two copies identical.
//
// Dec 18 2026, laptop (a 2-core i3): both apps vanished from the tray after a silent update. They were hidden, so
// they installed on their own with quitAndInstall(silent, runAfter = false): the installer ran and nothing started
// the app again. Now a hidden app installs silently AND starts again, still hidden (a marker file tells the new copy
// to stay in the tray). Also, the first check waits a few minutes after Windows sign-in, so a ~120 MB download and
// install doesn't pile onto Windows Update, Defender and every other startup task on a small laptop.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const LOGIN_FIRST_CHECK_MS = 6 * 60e3;   // started with Windows (--hidden): wait for sign-in to settle
const MANUAL_FIRST_CHECK_MS = 60e3;      // opened by hand: check soon
const EVERY_MS = 60 * 60e3;              // then hourly (the Lostak Apps updater also checks hourly)
const FOCUS_MIN_GAP_MS = 10 * 60e3;      // a window focus checks again, at most this often
const HIDDEN_INSTALL_DELAY_MS = 5000;
const MARKER = "relaunch-hidden.json";
const MARKER_MAX_AGE_MS = 15 * 60e3;

function firstCheckDelay(startedHidden) { return startedHidden ? LOGIN_FIRST_CHECK_MS : MANUAL_FIRST_CHECK_MS; }

/** Before a silent install of a hidden app: the copy the installer starts should go straight back to the tray. */
function writeHiddenMarker(dir, now = Date.now()) {
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ at: now })); return true; } catch { return false; }
}
/** On start: true (once) when the last copy asked to come back hidden in the last 15 minutes. */
function consumeHiddenMarker(dir, now = Date.now()) {
  const f = path.join(dir, MARKER);
  let at = null;
  try { at = JSON.parse(fs.readFileSync(f, "utf8")).at; } catch { return false; }
  try { fs.unlinkSync(f); } catch { /* read once is enough */ }
  return typeof at === "number" && now - at >= 0 && now - at < MARKER_MAX_AGE_MS;
}
/** Start hidden in the tray: Windows started it (--hidden) or it is coming back from a silent update. */
function startHidden(argv, dir, now = Date.now()) {
  const marker = consumeHiddenMarker(dir, now);
  return (argv || []).includes("--hidden") || marker;
}

/**
 * Wires electron-updater. deps:
 *   autoUpdater, dataDir, startedHidden, isWindowHidden(), onReady(version), notify(version, install),
 *   markQuitting(), log(text), timers { setTimeout, setInterval } (tests), now()
 * Returns { check, install } so the tray / jump list "Restart to update" items use the same install.
 */
function setup(deps) {
  const { autoUpdater, dataDir, startedHidden = false, isWindowHidden = () => false, onReady = () => {}, notify = () => {}, markQuitting = () => {}, log = () => {} } = deps;
  const timers = deps.timers || { setTimeout, setInterval };
  const now = deps.now || Date.now;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  let lastCheck = -Infinity;
  const failed = (e) => log("update check failed: " + (e && e.message || e));
  const check = () => {
    lastCheck = now();
    try { return Promise.resolve(autoUpdater.checkForUpdates()).catch(failed); } catch (e) { failed(e); return Promise.resolve(); }
  };
  // Always silent, always started again: a hidden app comes back hidden, an open one comes back open.
  const install = ({ hidden = false } = {}) => {
    if (hidden) writeHiddenMarker(dataDir, now());
    markQuitting();
    autoUpdater.quitAndInstall(true, true);
  };
  autoUpdater.on("update-downloaded", (info) => {
    const version = info && info.version;
    onReady(version);
    notify(version, () => install({ hidden: false }));
    if (isWindowHidden()) timers.setTimeout(() => { if (isWindowHidden()) install({ hidden: true }); }, HIDDEN_INSTALL_DELAY_MS);
  });
  autoUpdater.on("error", (e) => log("update check failed: " + (e && e.message || e)));
  timers.setTimeout(check, firstCheckDelay(startedHidden));
  timers.setInterval(check, EVERY_MS);
  const onFocus = () => { if (now() - lastCheck >= FOCUS_MIN_GAP_MS) check(); };
  return { check, install, onFocus };
}

module.exports = { setup, firstCheckDelay, writeHiddenMarker, consumeHiddenMarker, startHidden, LOGIN_FIRST_CHECK_MS, MANUAL_FIRST_CHECK_MS, EVERY_MS, FOCUS_MIN_GAP_MS, HIDDEN_INSTALL_DELAY_MS, MARKER };
