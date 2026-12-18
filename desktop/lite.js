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
module.exports = { SLOW_THREADS, waitInTray };
