// Roost for Windows: runs the same Roost server (server.js) in the background and shows the dashboard in its
// own window. No Node install, no console window, no browser tab. Data stays in your Roost folder on this PC;
// the server only listens on 127.0.0.1.
// The program that started this one may be gone (a terminal closed, an installer done): then every line written to it
// fails, and that alone would stop the app. Nobody is reading, so it may fail.
for (const s of [process.stdout, process.stderr]) if (s) s.on("error", () => {});
const { app, BrowserWindow, Tray, Menu, dialog, shell, utilityProcess, nativeImage, Notification, ipcMain } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const path = require("node:path");
const { care, uncovered } = require("./care");   // the window never stays black

const APP_ID = app.isPackaged ? "com.lostak.roost.desktop" : "com.lostak.roost.dev";
app.setAppUserModelId(APP_ID); // must match build.appId so notifications and taskbar pins line up
uncovered(app); // the window is drawn though Windows thinks another one covers it (care.js)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

const ICON = path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png");
// core/ is unpacked from app.asar in the installed app so the server runs from real files on disk
const CORE = path.join(__dirname, "core").replace(/app\.asar([\\/])/, "app.asar.unpacked$1");

// ---------- standard keys and the right-click menu (menu.js; hotkeys.js is the page's, the same file as HiStak's) ----------
const menus = require("./menu.js");
let hotkeys = null;
try { hotkeys = require(path.join(CORE, "hotkeys.js")); } catch (e) { console.log("hotkeys.js not found in core/: no right-click menu", e && e.message); }
// Every window (the dashboard and the year-end report it opens): right-click a field or selected text for
// Cut / Copy / Paste / Select all, greyed out when they can't apply (Electron shows no menu by itself).
app.on("web-contents-created", (_e, wc) => {
  wc.on("context-menu", (_ev, params) => {
    const t = hotkeys && menus.contextMenu(params, hotkeys);
    if (t) Menu.buildFromTemplate(t).popup({ window: BrowserWindow.fromWebContents(wc) || undefined });
  });
});

// ---------- settings (which Roost folder to use) ----------
const settingsPath = () => path.join(app.getPath("userData"), "settings.json");
const settings = {
  get() { try { return JSON.parse(fs.readFileSync(settingsPath(), "utf8")); } catch { return {}; } },
  set(s) { fs.mkdirSync(app.getPath("userData"), { recursive: true }); fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); },
};
const isRoostFolder = (d) => { try { return ["config.json", ".parse_cache.json", "Start-Roost.bat"].some(f => fs.existsSync(path.join(d, f))); } catch { return false; } };
function guessRoostFolder() {
  const h = os.homedir();
  const c = [
    process.env.ROOST_HOME,
    path.join(h, "OneDrive", "Desktop", "HRG", "Commissions", "roost"),
    path.join(h, "Desktop", "HRG", "Commissions", "roost"),
    path.join(h, "OneDrive", "Desktop", "Commissions", "roost"),
    path.join(h, "Desktop", "Commissions", "roost"),
    path.join(h, "OneDrive", "Documents", "Commissions", "roost"),
    path.join(h, "Documents", "Commissions", "roost"),
    path.join(h, "Documents", "Roost", "roost"),
  ].filter(Boolean);
  // the folder the phone syncs with on this computer (phonesync/host.js): the same statements, and what's logged on the phone
  try { c.push(JSON.parse(fs.readFileSync(process.env.ROOST_POINTER || path.join(h, ".roost", "home.json"), "utf8")).home); } catch { /* no phone sync here */ }
  return c.filter(d => typeof d === "string").find(isRoostFolder) || null;
}
// Roost keeps its own files (config, cache) in the "roost" folder and statements beside it in ../Statements.
async function chooseRoostFolder(parent, firstRun) {
  const r = await dialog.showMessageBox(parent, {
    type: "question", title: "Roost folder", noLink: true,
    message: firstRun ? "Where's your Roost folder?" : "Change Roost folder",
    detail: "Pick the folder that has Roost's config.json and .parse_cache.json (the one Start-Roost.bat is in). Your statements go in the Statements folder next to it.\n\nNew to Roost? Choose Start fresh and it makes Documents\\Roost for you.",
    buttons: ["Choose folder…", "Start fresh", "Cancel"], defaultId: 0, cancelId: 2,
  });
  if (r.response === 2) return null;
  if (r.response === 1) {
    const d = path.join(os.homedir(), "Documents", "Roost", "roost");
    fs.mkdirSync(d, { recursive: true }); fs.mkdirSync(path.join(d, "..", "Statements"), { recursive: true });
    return d;
  }
  const pick = await dialog.showOpenDialog(parent, { title: "Choose your Roost folder", properties: ["openDirectory", "createDirectory"], defaultPath: guessRoostFolder() || os.homedir() });
  if (pick.canceled || !pick.filePaths[0]) return null;
  let d = pick.filePaths[0];
  // picked the Commissions folder instead of the roost folder inside it
  if (!isRoostFolder(d) && isRoostFolder(path.join(d, "roost"))) d = path.join(d, "roost");
  return d;
}

// ---------- the Roost server, in its own background process ----------
let server = null, port = null, quitting = false, dataDir = null;
const logPath = () => path.join(app.getPath("userData"), "server.log");
function freePort(start) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      const s = net.createServer();
      s.once("error", () => (p < start + 20 ? tryPort(p + 1) : resolve(0)));
      s.once("listening", () => s.close(() => resolve(p)));
      s.listen(p, "127.0.0.1");
    };
    tryPort(start);
  });
}
function buildCommit() { try { return JSON.parse(fs.readFileSync(path.join(CORE, "build-info.json"), "utf8")).commit || ""; } catch { return ""; } }
async function startServer() {
  // Same port as Start-Roost.bat when it's free, so saved page settings carry over between restarts.
  port = await freePort(5000);
  if (!port) throw new Error("No free port between 5000 and 5020.");
  const log = fs.createWriteStream(logPath(), { flags: "w" });
  const child = utilityProcess.fork(path.join(CORE, "server.js"), [], {
    serviceName: "Roost server", stdio: "pipe", cwd: dataDir,
    env: { ...process.env, ROOST_HOME: dataDir, PORT: String(port), ROOST_HOST: "127.0.0.1",
      ROOST_APP_VERSION: app.getVersion(), ROOST_APP_COMMIT: buildCommit() },
  });
  server = child;
  child.stdout?.on("data", (b) => log.write(b));
  child.stderr?.on("data", (b) => log.write(b));
  child.on("exit", (code) => {
    if (server !== child) return; // stopped on purpose (restart, folder change, quit)
    server = null; page = null;
    if (quitting) return;
    dialog.showMessageBox(win, { type: "error", title: "Roost", message: "Roost's background server stopped.", detail: `Exit code ${code}. Details are in ${logPath()}`, buttons: ["Restart Roost", "Quit"] })
      .then((r) => (r.response === 0 ? restartServer() : app.quit()));
  });
  // The server scans every statement before it answers, so wait for the first page to come back.
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 600; i++) {
    try { const r = await fetch(url); if (r.ok) return url; } catch {}
    if (!server) throw new Error("The server stopped while starting. See " + logPath());
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Roost didn't start within 2.5 minutes. See " + logPath());
}
function stopServer() { if (server) { const s = server; server = null; s.kill(); } }
async function restartServer() {
  stopServer();
  await loadRoost();
}

// ---------- window ----------
let win = null, tray = null, winCare = null;
// What the window shows: the page that waits until the server has answered, then Roost itself.
let page = null;
const loadPage = (w) => (page ? w.loadURL(page) : w.loadFile(path.join(__dirname, "renderer", "loading.html")));
const careLog = (t) => { try { const f = path.join(app.getPath("userData"), "care.log"); const big = fs.existsSync(f) && fs.statSync(f).size > 2e5; fs[big ? "writeFileSync" : "appendFileSync"](f, `${new Date().toISOString()} ${t}\n`); } catch {} };
const origin = () => `http://127.0.0.1:${port}`;
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 380, minHeight: 560, show: false, title: "Roost", autoHideMenuBar: true, icon: ICON,
    backgroundColor: "#ffffff",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "preload.js") },
  });
  win.once("ready-to-show", () => { if (!startedHidden) win.show(); });
  if (process.platform === "win32") {
    const ico = app.isPackaged ? process.execPath : ICON;
    const cmd = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${path.resolve(__dirname)}"`;
    try { win.setAppDetails({ appId: APP_ID, appIconPath: ico, appIconIndex: 0, relaunchCommand: cmd, relaunchDisplayName: "Roost" }); } catch {}
  }
  // The year-end report opens a blank window and prints from it: keep those in the app. Real links go to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === "about:blank" || url === "" || (port && url.startsWith(origin()))) {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON, width: 900, height: 1000 } };
    }
    shell.openExternal(url); return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => { if (!(port && url.startsWith(origin())) && !url.startsWith("file:")) { e.preventDefault(); shell.openExternal(url); } });
  win.on("closed", () => { win = null; winCare = null; });
  const w = win;
  winCare = care(w, { load: () => loadPage(w), log: careLog });
  winCare.go();
}
// Lite start (lite.js): on a slow PC a Roost started hidden at sign-in waits in the tray; opening it starts it.
const lite = require("./lite");
let started = false;
function begin() { if (started) return; started = true; createWindow(); loadRoost(); }
function show() {
  if (!started) { startedHidden = false; begin(); }
  if (!win) createWindow();
  win.show(); win.focus();
}

async function loadRoost() {
  if (!dataDir || !fs.existsSync(dataDir)) {
    const d = await chooseRoostFolder(win, true);
    if (!d) { app.quit(); return; }
    dataDir = d; settings.set({ ...settings.get(), dataDir });
  }
  refreshTrayMenu();
  try {
    const url = await startServer();
    page = url;
    if (winCare) winCare.go();
  } catch (e) {
    const r = await dialog.showMessageBox(win, { type: "error", title: "Roost", message: "Roost couldn't start.", detail: String(e.message || e), buttons: ["Try again", "Change Roost folder…", "Quit"] });
    if (r.response === 0) return restartServer();
    if (r.response === 1) return changeFolder();
    app.quit();
  }
}
async function changeFolder() {
  const d = await chooseRoostFolder(win, false);
  if (!started) { started = true; startedHidden = false; createWindow(); }
  if (!d || d === dataDir) return;
  dataDir = d; settings.set({ ...settings.get(), dataDir });
  page = null;
  if (winCare) winCare.go();
  await restartServer();
}

// ---------- phone sync (Roost for Android) ----------
// Roost writes roost-sync.json.gz into config.json's mobile_sync_dir after every scan. Point it at a
// cloud-synced folder (Google Drive, OneDrive, Dropbox) and the Android app reads that file.
function readConfig() { try { return JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8")); } catch { return {}; } }
function phoneSyncLabel() {
  const d = dataDir && readConfig().mobile_sync_dir;
  return d ? `Phone sync auto-saves to: ${path.resolve(dataDir, d)}…` : "Set phone sync auto-save location…";
}
async function choosePhoneSync() {
  const cur = readConfig().mobile_sync_dir;
  const pick = await dialog.showOpenDialog(win, {
    title: "Choose where Roost auto-saves your phone sync file (Google Drive, OneDrive or Dropbox)",
    message: "Roost saves your statement numbers and settings here (never the PDFs) for Roost on Android.",
    properties: ["openDirectory", "createDirectory"], defaultPath: cur ? path.resolve(dataDir, cur) : os.homedir(),
  });
  if (pick.canceled || !pick.filePaths[0]) return;
  // through the server, like the page's own button: it alone writes config.json (and knows what to do when it's damaged)
  try {
    const r = await fetch(origin() + "/api/mobile-sync-dir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dir: pick.filePaths[0] }) });
    const j = await r.json();
    if (j.status !== "ok") throw new Error(j.message || "Roost couldn't save the folder.");
  } catch (e) { dialog.showMessageBox(win, { type: "warning", title: "Phone sync", message: "The folder wasn't saved.", detail: String((e && e.message) || e) }); return; }
  refreshTrayMenu();
  if (win && port) win.webContents.reload();   // a scan writes the file right away
  dialog.showMessageBox(win, { type: "info", title: "Phone sync", message: "Phone sync is on.",
    detail: `Roost will keep roost-sync.json.gz up to date in:\n${pick.filePaths[0]}\n\nOn your phone, open Roost, tap Sync and pick that file once.` });
}

// The page's "Set auto-save location…" asks for a folder here, then sets it through the server.
ipcMain.handle("roost:pick-folder", async (e, o) => {
  if (!win || e.sender !== win.webContents || !(port && e.senderFrame && e.senderFrame.url.startsWith(origin()))) return null;
  const pick = await dialog.showOpenDialog(win, {
    title: (o && o.title) || "Choose a folder",
    properties: ["openDirectory", "createDirectory"],
    defaultPath: (o && o.defaultPath && fs.existsSync(o.defaultPath)) ? o.defaultPath : os.homedir(),
  });
  setTimeout(refreshTrayMenu, 1500);   // the tray shows the folder once the page saves it
  return pick.canceled ? null : (pick.filePaths[0] || null);
});

// ---------- tray ----------
function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "build", "tray.png")));
  tray.setToolTip("Roost");
  tray.on("click", show);
  refreshTrayMenu();
}
let updateReady = null;
function refreshTrayMenu() {
  if (!tray) return;
  const statements = dataDir ? path.join(dataDir, "..", "Statements") : null;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Roost", click: show },
    // the page's own refresh (F5): new statements show up where you are, without starting the page over
    { label: "Reload statements", enabled: !!port, click: () => win && win.webContents.executeJavaScript("window.Hotkeys ? Hotkeys.refresh().then(() => true) : (location.reload(), true)").catch(() => win && win.webContents.reload()) },
    { type: "separator" },
    { label: "Open Statements folder", enabled: !!statements, click: () => shell.openPath(fs.existsSync(statements) ? statements : path.join(dataDir, "..")) },
    { label: dataDir ? `Roost folder: ${dataDir}` : "Roost folder: not set", enabled: false },
    { label: "Change Roost folder…", click: changeFolder },
    { label: phoneSyncLabel(), enabled: !!dataDir, click: choosePhoneSync },
    { label: "Start with Windows", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ["--hidden"] }) },
    { type: "separator" },
    ...(updateReady ? [{ label: `Restart to update (v${updateReady})`, click: installUpdate }] : []),
    { label: "Server log", click: () => shell.openPath(logPath()) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- self-updates (selfupdate.js, the same file as My Life's) ----------
// Silent install that always starts Roost again (still in the tray if it was hidden); first check a few minutes after
// Windows sign-in. Dec 18 2026: a hidden Roost used to quit to install and never come back.
const selfupdate = require("./selfupdate");
let updater = null, startedHidden = false;
function setupUpdates() {
  if (!app.isPackaged) return;
  let autoUpdater; try { ({ autoUpdater } = require("electron-updater")); } catch { return; }
  updater = selfupdate.setup({
    autoUpdater, dataDir: app.getPath("userData"), startedHidden,
    isWindowHidden: () => !win || !win.isVisible(),
    onReady: (v) => { updateReady = v; refreshTrayMenu(); },
    notify: (v, install) => {
      const n = new Notification({ title: "Roost updated", body: `Version ${v} is ready. Click to restart now, or it installs next time Roost starts.`, icon: path.join(__dirname, "build", "icon.png") });
      n.on("click", install); n.show();
    },
    markQuitting: () => { quitting = true; },
    log: (t) => console.log(t),
  });
}
const installUpdate = () => { if (updater) updater.install(); else { quitting = true; require("electron-updater").autoUpdater.quitAndInstall(true, true); } };

// Slow computer: no separate graphics process (lite.js lowMemory), before the app is ready.
if (lite.slowPC({ threads: os.cpus().length, env: process.env })) lite.lowMemory(app);

if (gotLock) {
  app.on("second-instance", show);
  app.whenReady().then(async () => {
    startedHidden = selfupdate.startHidden(process.argv, app.getPath("userData"));
    Menu.setApplicationMenu(Menu.buildFromTemplate(menus.appMenu()));   // Edit keys; no Reload on Ctrl+R / F5 (the page refreshes in place)
    dataDir = settings.get().dataDir || guessRoostFolder();
    if (dataDir) settings.set({ ...settings.get(), dataDir });
    buildTray();
    setupUpdates();
    if (lite.waitInTray({ startedHidden, threads: os.cpus().length, env: process.env })) {
      console.log("Roost: lite start, waiting in the tray until opened");
      return;
    }
    begin();
  });
  app.on("before-quit", () => { quitting = true; stopServer(); });
  app.on("window-all-closed", () => { if (started) app.quit(); }); // closing the window quits, like My Life (a lite start has no window yet)
}
