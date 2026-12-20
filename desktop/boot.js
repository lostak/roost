// Entry point of the installed app (package.json "main"). Loads main.js; if that fails (say a file is missing from a
// build), rescue.js keeps the app able to update itself instead of showing an error box at every sign-in.
"use strict";
require("./rescue").run(() => require("./main"));
