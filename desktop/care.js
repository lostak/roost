'use strict';
// Keeps the window from staying black (the same file as Gertrude's src/care.js; it happened to her on Jan 1 2027, 10:41 PM, after a restart of the desktop: "just a black screen").
// Her page was loaded and well, but not drawn. Chromium stops drawing a window that another one covers, here the maximized
// Claude app, and hers never noticed that it was free again: in front and alone it still said "hidden", start after start.
// Without that question to Windows the whole page was there at once. So nobody asks any more (uncovered(), before the app is
// ready). The price: a window that really is covered goes on drawing.
// The other ways to an empty window: her page runs in a program of its own, and when Windows takes its memory, the graphics
// card gives up or a read from a busy drive never comes back, Electron leaves the empty window behind. Here:
//   it isn't loaded in two minutes    -> ended and begun again (at once when somebody opens the window and waits), then with more time
//   its page ended, or did not load   -> loaded again, at once, then with longer pauses; never in a tight loop
//   it answers nothing for a minute   -> ended and loaded again
//   the window comes back (shown, the PC unlocked or woken)   -> painted anew
// What happened goes to care.log beside the app's other data, so the next black window has a reason.
const WAITS = [300, 3e3, 10e3, 30e3, 60e3];   // before the 1st, 2nd, ... new try within CALM
const CALM = 10 * 60e3;                       // this long without trouble and the count starts again
const HUNG = 60e3;
const LOADS = 2 * 60e3;                       // a load gets this long, each further one twice as long, up to LOADS_MOST
const LOADS_MOST = 16 * 60e3;
const SEEN = 20e3;                            // with somebody in front of it: a page that began longer ago than this won't come

/** win: a BrowserWindow. load: () => loads its page. Returns { go: load it the first time, paint: somebody looks at it, again } */
function care(win, { load, log = () => {}, now = Date.now, later = setTimeout, stop = clearTimeout } = {}) {
  const wc = win.webContents; let tries = 0; let last = 0; let waiting = null; let hung = null; let began = 0; let slow = null; let long = 0;
  const dead = () => win.isDestroyed() || wc.isDestroyed();
  const end = () => { stop(slow); slow = null; began = 0; };
  /** Begins to load her page, and looks whether it comes. */
  const go = () => {
    end(); if (dead()) return; began = now(); const ms = Math.min(LOADS * 2 ** long, LOADS_MOST);
    slow = later(() => { if (began && !dead()) late(); }, ms); Promise.resolve().then(load).catch(() => {}); // a load that fails says so itself (did-fail-load)
  };
  const late = () => { const s = Math.round((now() - began) / 1000); end(); long++; log(`window: her page has not loaded in ${s} s, ending it`); wc.forcefullyCrashRenderer(); again('it did not load'); };
  const again = (why) => {
    end(); stop(hung); hung = null; if (waiting || dead()) return;
    if (now() - last > CALM) tries = 0;
    const ms = WAITS[Math.min(tries, WAITS.length - 1)]; tries++; last = now();
    log(`window: ${why}; loading it again${ms >= 1000 ? ` in ${Math.round(ms / 1000)} s` : ''}`);
    waiting = later(() => { waiting = null; go(); }, ms);
  };
  /** Draws the whole window once more: after the PC was locked or asleep Windows may keep showing the empty one. */
  const paint = () => { if (!dead() && win.isVisible() && !win.isMinimized()) wc.invalidate(); };
  const seen = () => { if (began && now() - began > SEEN) late(); else paint(); };
  wc.on('did-finish-load', () => { end(); long = 0; });
  wc.on('render-process-gone', (_e, d) => { const why = (d && d.reason) || 'gone'; if (why !== 'clean-exit') again(`its page ended (${why}${d && d.exitCode ? `, code ${d.exitCode}` : ''})`); });
  wc.on('did-fail-load', (_e, code, text, _url, main) => { if (main !== false && code !== -3) again(`its page did not load (${text || code})`); }); // -3: another load took its place
  win.on('unresponsive', () => { if (hung || dead()) return; log('window: it does not answer'); hung = later(() => { hung = null; if (!dead()) { log('window: no answer for a minute, ending its page'); wc.forcefullyCrashRenderer(); } }, HUNG); });
  win.on('responsive', () => { if (hung) { stop(hung); hung = null; log('window: it answers again'); } });
  win.on('show', seen); win.on('restore', seen);
  win.on('closed', () => { end(); stop(hung); stop(waiting); });
  return { go, paint: seen, again };
}

/** Adds to the features that are off, without losing those somebody else turned off. app.commandLine before the app is ready. */
const COVERED = 'CalculateNativeWinOcclusion';
function uncovered(app, platform = process.platform) {
  if (platform !== 'win32') return false; const off = String(app.commandLine.getSwitchValue('disable-features') || '').split(',').filter(Boolean);
  if (!off.includes(COVERED)) app.commandLine.appendSwitch('disable-features', [...off, COVERED].join(','));
  return true;
}

module.exports = { care, uncovered, COVERED, WAITS, CALM, HUNG, LOADS, LOADS_MOST, SEEN };
