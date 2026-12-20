// Start-up rescue: if the app itself fails to load, it still updates itself. The same file ships in My Life
// (my-life/desktop) and Roost (roost/desktop); keep the two copies identical.
//
// Dec 20 2026: a My Life build was missing glance.js. main.js threw "Cannot find module './glance'" on its 14th line,
// before the self-updater was set up, so every broken copy stayed broken (and showed Electron's error box at every
// Windows sign-in). Now package.json "main" is boot.js, which loads main.js through run(). If loading fails, this
// takes over: no error box, it checks the update feed right away and then every 30 minutes, and installs a newer
// version silently and starts it again. A copy started with Windows (--hidden) stays quiet; one opened by hand says
// once, in a small box, that it is repairing itself. It only uses electron and electron-updater, which every build has.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const RETRY_MS = 30 * 60e3;
const LOG = "rescue.log";

/** Loads the app; if that throws, starts the rescue instead. Returns "app" or "rescue". */
function run(load, deps = {}) {
  try { load(); return "app"; }
  catch (e) { start(e, deps); return "rescue"; }
}

function start(err, deps = {}) {
  const electron = deps.electron || require("electron");
  const { app, dialog } = electron;
  const timers = deps.timers || { setTimeout, setInterval };
  const argv = deps.argv || process.argv;
  const hidden = argv.includes("--hidden");
  const name = (app.getName && app.getName()) || "The app";
  const log = deps.log || ((t) => { try { const d = app.getPath("userData"); fs.mkdirSync(d, { recursive: true }); fs.appendFileSync(path.join(d, LOG), `${new Date().toISOString()} ${t}\n`); } catch { /* best effort */ } });
  log(`could not start: ${(err && (err.stack || err.message)) || err}`);

  let told = false;
  const tell = (byHand = !hidden) => {
    if (!byHand || told) return;
    told = true;
    Promise.resolve(app.whenReady ? app.whenReady() : null).then(() => dialog.showMessageBox({ type: "info", title: name, message: `${name} hit a problem starting and is repairing itself.`, detail: "A fixed version installs by itself as soon as it is out, then opens. You don't need to do anything.", buttons: ["OK"] })).catch(() => { /* no box is fine */ });
  };

  // main.js may have failed before taking the single-instance lock; a second copy just leaves
  if (!app.requestSingleInstanceLock()) { app.quit(); return { state: "second-copy" }; }
  app.on("window-all-closed", () => { /* no windows: keep waiting for the fix */ });
  // opened again by hand while waiting: say it again (the second copy itself just leaves)
  app.on("second-instance", () => { told = false; tell(true); });

  if (!app.isPackaged) { log("not packaged: nothing to update"); tell(); return { state: "dev" }; }
  let autoUpdater;
  try { autoUpdater = deps.autoUpdater || require("electron-updater").autoUpdater; }
  catch (e) { log("electron-updater missing: " + e.message); tell(); return { state: "no-updater" }; }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  let installing = false;
  autoUpdater.on("update-downloaded", (info) => {
    if (installing) return;
    installing = true;
    log(`installing ${info && info.version}`);
    // a copy started with Windows comes back in the tray (selfupdate.js reads this marker), if that file loads
    if (hidden) { try { require("./selfupdate").writeHiddenMarker(app.getPath("userData")); } catch { /* opens normally */ } }
    autoUpdater.quitAndInstall(true, true); // silent, and start it again
  });
  autoUpdater.on("update-not-available", () => { log("no newer version yet"); tell(); });
  autoUpdater.on("error", (e) => { log("update check failed: " + ((e && e.message) || e)); tell(); });
  const check = () => { try { return Promise.resolve(autoUpdater.checkForUpdates()).catch((e) => log("update check failed: " + ((e && e.message) || e))); } catch (e) { log("update check failed: " + e.message); return Promise.resolve(); } };
  const begin = () => { check(); timers.setInterval(check, RETRY_MS); };
  if (app.isReady && app.isReady()) begin(); else app.whenReady().then(begin);
  return { state: "rescuing", check };
}

module.exports = { run, start, RETRY_MS, LOG };
