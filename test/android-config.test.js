// The phone app stays as it is when the phone changes under it: another country's network, a Bluetooth keyboard, a folded
// screen. Android starts an app's screen again for every change it doesn't list, and Roost's page (and the words in its
// boxes) went with it. qa/phone-check.js tries one on a real Android; this keeps the list whole. (Found Dec 26 2026.)
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const MAIN = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
test('the page is kept through network, keyboard and screen changes, and goes with its screen', () => {
  const m = fs.readFileSync(path.join(MAIN, 'AndroidManifest.xml'), 'utf8'), list = m.match(/\.MainActivity"[\s\S]*?android:configChanges="([^"]+)"/)[1].split('|');
  for (const k of ['mcc', 'mnc', 'touchscreen', 'keyboard', 'keyboardHidden', 'navigation', 'orientation', 'screenLayout', 'uiMode', 'screenSize', 'smallestScreenSize', 'colorMode']) assert.ok(list.includes(k), k);
  assert.match(fs.readFileSync(path.join(MAIN, 'java', 'com', 'lostak', 'roost', 'MainActivity.kt'), 'utf8'), /override fun onDestroy\(\) \{[^}]*web\.destroy\(\)/);
});
