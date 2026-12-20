// electron-builder afterPack: stop the build if the packed app is missing a file it loads (see pkgcheck.js).
"use strict";
exports.default = (context) => require("./pkgcheck").afterPack(context);
