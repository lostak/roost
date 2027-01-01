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
test('a screen Android closed and builds again opens on the page it showed, and only ever on Roost\'s own', () => {
  const k = fs.readFileSync(path.join(MAIN, 'java', 'com', 'lostak', 'roost', 'MainActivity.kt'), 'utf8');
  assert.match(k, /web\.loadUrl\("\$origin\/assets\/www\/index\.html" \+ \(savedInstanceState\?\.getString\(PAGE\) \?: ""\)\)/);
  const save = k.match(/override fun onSaveInstanceState\([\s\S]*?\n    \}/)[0];
  assert.match(save, /at\.startsWith\("\$origin\/assets\/www\/index\.html#\/"\)/); assert.match(save, /at\.substring\(at\.indexOf\('#'\)\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), /loadData\(\)\.then\(\(\)=>\{applyRoute\(\);/, 'and the page goes there once its data is in');
});
test('Roost goes on when Android takes the page away, in its own window and in the one for a report', () => {
  const k = fs.readFileSync(path.join(MAIN, 'java', 'com', 'lostak', 'roost', 'MainActivity.kt'), 'utf8');
  const clients = k.split('object : WebViewClient()').slice(1); assert.ok(clients.length >= 2);
  for (const c of clients) assert.match(c.slice(0, 900), /override fun onRenderProcessGone\(/, 'without an answer in every window Android closes the whole app');
  assert.match(k, /private fun js\(code: String\) = runOnUiThread \{ if \(!isDestroyed && !gone\)/); assert.match(k, /if \(isDestroyed \|\| gone\) otherwise\(\)/, 'a reminder still comes, as a notification');
  assert.match(k, /if \(shot != null && \(gone \|\| fileCallback == null\)\)/, 'a photo taken meanwhile is kept'); assert.match(k, /out\.putString\(WANTED, wanted\)/);
});
test('the home screen widget: only what a home screen can draw, readable in light and dark', () => {
  const read = (...f) => fs.readFileSync(path.join(MAIN, 'res', ...f), 'utf8');
  for (const f of ['widget_day.xml', 'widget_row.xml', 'widget_preview.xml']) {
    const tags = [...new Set([...read('layout', f).matchAll(/<([A-Z]\w+)/g)].map(m => m[1]))];
    for (const t of tags) assert.ok(['LinearLayout', 'FrameLayout', 'TextView', 'ImageView', 'ImageButton', 'ListView'].includes(t), `${f}: ${t} can't be in a widget`);
  }
  const colors = t => Object.fromEntries([...t.matchAll(/<color name="(\w+)">#(\w{6})<\/color>/g)].map(m => [m[1], m[2]]));
  const lum = h => { const [r, g, b] = [0, 2, 4].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const day = colors(read('values', 'widget.xml')), night = colors(read('values-night', 'widget.xml'));
  assert.deepStrictEqual(Object.keys(night), Object.keys(day), 'every colour has its dark one');
  for (const c of [day, night]) for (const [ink, on] of [['w_ink', 'w_card'], ['w_soft', 'w_card'], ['w_soft', 'w_chip'], ['w_today_ink', 'w_today'], ['w_late_ink', 'w_late']]) assert.ok(ratio(c[ink], c[on]) >= 4.5, `${ink} on ${on}: ${ratio(c[ink], c[on]).toFixed(1)}`);
  // a shortcut opens a place the page knows
  const shim = fs.readFileSync(path.join(MAIN, '..', '..', '..', 'web', 'android-shim.js'), 'utf8');
  for (const [, v] of read('xml', 'shortcuts.xml').matchAll(/android:name="open" android:value="(\w+)"/g)) assert.ok(shim.includes(`what === '${v}'`), v);
});
test('a receipt is photographed by the phone\'s own camera app, into one file only it may write', () => {
  const m = fs.readFileSync(path.join(MAIN, 'AndroidManifest.xml'), 'utf8'), k = fs.readFileSync(path.join(MAIN, 'java', 'com', 'lostak', 'roost', 'MainActivity.kt'), 'utf8');
  assert.ok(!/<uses-permission[^>]*CAMERA/.test(m), 'asking for the camera itself would make Android ask before every other app\'s camera too');
  assert.match(m, /<queries>[\s\S]*android\.media\.action\.IMAGE_CAPTURE[\s\S]*<\/queries>/); assert.match(m, /android:authorities="\$\{applicationId\}\.shot" android:exported="false" android:grantUriPermissions="true"/);
  assert.match(fs.readFileSync(path.join(MAIN, 'res', 'xml', 'shot_paths.xml'), 'utf8'), /<paths><cache-path name="shot" path="shot\/" \/><\/paths>/); assert.ok(k.includes('File(File(cacheDir, "shot")') && k.includes('"$packageName.shot"'));
});
test('a drive is recorded by a service Android lets go on with the screen off, and only while its notification shows', () => {
  const m = fs.readFileSync(path.join(MAIN, 'AndroidManifest.xml'), 'utf8'), k = f => fs.readFileSync(path.join(MAIN, 'java', 'com', 'lostak', 'roost', f), 'utf8');
  assert.match(m, /<service android:name="\.DriveService" android:exported="false" android:foregroundServiceType="location" \/>/);
  for (const p of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION']) assert.ok(m.includes(`android.permission.${p}"`), p);
  assert.ok(!m.includes('ACCESS_BACKGROUND_LOCATION'), 'never the place with Roost closed and no notification');
  const s = k('DriveService.kt'); assert.ok(s.indexOf('startForeground(ID') < s.indexOf('requestLocationUpdates(')); assert.ok(!/URL|http|Log\./.test(s), 'the place goes nowhere');
  assert.match(s, /IMPORTANCE_DEFAULT\)\s*\.apply \{[^\n]*setSound\(null, null\); enableVibration\(false\)/, 'silent, and still on a locked screen'); assert.ok(!/IMPORTANCE_(?:LOW|MIN)/.test(s), 'Android hides those while the phone is locked');
  const shim = fs.readFileSync(path.join(MAIN, '..', '..', '..', 'web', 'android-shim.js'), 'utf8'); for (const w of ['drive', 'drivestop']) assert.ok(s.includes(`open("${w}"`) && shim.includes(`what === '${w}'`), w);
});
