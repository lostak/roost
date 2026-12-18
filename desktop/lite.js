// Lite start for Roost for Windows (Bradley, Dec 18 2026: a lite version "that runs cleanly on the laptop").
// On a slow computer (4 or fewer processor threads, the same line as the page's lite.js) a Roost that Windows starts
// hidden at sign-in waits in the tray: no background server, no statement scan and no hidden page until it's opened
// (tray click, the Start menu or a second launch). Opened, it is the same Roost. The desktop is unchanged.
// The page's own look (aurora, blur, animations) is lite.js in core/, picked in the page's Performance setting.
"use strict";
const SLOW_THREADS = 4;
// env: ROOST_LITE_START=1 forces it on, 0 off (tests, or a PC that wants Roost scanning at sign-in).
function waitInTray({ startedHidden, threads, env }) {
  const force = env && env.ROOST_LITE_START;
  if (force === "1") return !!startedHidden;
  if (force === "0") return false;
  const n = Number(threads) || 0;
  return !!startedHidden && n > 0 && n <= SLOW_THREADS;
}
// On a slow computer Roost also runs without a separate graphics process. Measured on the laptop (Dec 18 2026):
// Roost in the tray went from 99 to 42 MB private (its GPU process alone was 60 MB); the laptop has under 1 GB free.
// The page there is in lite mode (no moving effects), so the processor draws it as easily. ROOST_LITE_START=0 keeps
// the graphics process too. Must run before the app is ready.
const LOW_MEMORY_SWITCHES = ["in-process-gpu"];
function slowPC({ threads, env }) {
  if (env && env.ROOST_LITE_START === "0") return false;
  if (env && env.ROOST_LITE_START === "1") return true;
  const n = Number(threads) || 0;
  return n > 0 && n <= SLOW_THREADS;
}
function lowMemory(app) {
  app.disableHardwareAcceleration();
  for (const s of LOW_MEMORY_SWITCHES) app.commandLine.appendSwitch(s);
}
module.exports = { SLOW_THREADS, waitInTray, slowPC, lowMemory, LOW_MEMORY_SWITCHES };
