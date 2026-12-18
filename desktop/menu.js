// The Windows app's menus, as plain Electron Menu templates (no Electron in here, so test/keys.test.js can check
// them in Node).
//  - The right-click menu is hotkeys.js's editMenu(): Cut / Copy / Paste / Select all, greyed out from Electron's
//    editFlags, the same four as a browser shows for Roost on the web and HiStak. Electron draws no menu of its own.
//  - The (hidden: Alt shows it) app menu gives the standard editing keys their Edit roles (Ctrl+Z / Y / X / C / V / A,
//    and Ctrl+Shift+Z for redo too). It has no Reload on Ctrl+R or F5: the page takes those keys and refreshes the data
//    in place (hotkeys.js), keeping the page and the scroll. Ctrl+Shift+R still reloads the whole window.
"use strict";

function appMenu() {
  return [
    { label: "Edit", submenu: [
      { role: "undo", accelerator: "CmdOrCtrl+Z" },
      { role: "redo", accelerator: "CmdOrCtrl+Y" },
      { role: "redo", accelerator: "Shift+CmdOrCtrl+Z", visible: false, acceleratorWorksWhenHidden: true },
      { type: "separator" },
      { role: "cut", accelerator: "CmdOrCtrl+X" },
      { role: "copy", accelerator: "CmdOrCtrl+C" },
      { role: "paste", accelerator: "CmdOrCtrl+V" },
      { type: "separator" },
      { role: "selectAll", label: "Select all", accelerator: "CmdOrCtrl+A" },
    ] },
    { label: "View", submenu: [
      { role: "forceReload", label: "Reload window", accelerator: "Shift+CmdOrCtrl+R" },
      { role: "toggleDevTools" },
      { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
    ] },
  ];
}

// The right-click menu for an Electron 'context-menu' event's params (null: none there).
function contextMenu(params, hotkeys) {
  return hotkeys.editMenu(params);
}

module.exports = { appMenu, contextMenu };
