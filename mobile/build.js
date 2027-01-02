// Builds Roost Mobile from Roost's own source files.
//   node build.js <roost-src-dir> <out.html>
// Roost's index.html, aggregate/parser/pdftext/clients/xlsxlite/ai modules and server.js helpers
// are used unchanged; a small runtime answers the page's /api/* calls in the browser.
const fs = require('fs'), path = require('path');
const SRC = process.argv[2] || path.join(__dirname, '..');
const OUT = process.argv[3] || path.join(__dirname, 'dist', 'index.html');
const V = path.join(__dirname, 'vendor');
const read = p => fs.readFileSync(p, 'utf8');

// Third-party code isn't committed (mobile/vendor is gitignored); it's fetched with npm pack. Say so plainly
// instead of failing with ENOENT halfway through.
const VENDOR = ['pako@2.1.0', 'buffer@6.0.3', 'base64-js@1.5.1', 'ieee754@1.2.1'];
const missing = VENDOR.filter(p => !fs.existsSync(path.join(V, p.replace('@', '-'), 'package', 'package.json')));
if (missing.length) {
  console.error(`Roost Mobile: mobile/vendor is missing ${missing.join(', ')}. Fetch it once, then build again:\n` +
    `  mkdir -p mobile/vendor && cd mobile/vendor\n` +
    `  for p in ${VENDOR.join(' ')}; do npm pack $p && d=\${p/@/-} && mkdir -p $d && tar xzf $d.tgz -C $d; done`);
  process.exit(1);
}
const src = f => read(path.join(SRC, f));

// ---------- module bundle ----------
const mods = [];
const def = (name, code) => mods.push(`__def(${JSON.stringify(name)}, function (module, exports, require, Buffer) {\n${code}\n});`);
def('base64-js', read(path.join(V, 'base64-js-1.5.1/package/index.js')));
def('ieee754', read(path.join(V, 'ieee754-1.2.1/package/index.js')));
def('buffer', read(path.join(V, 'buffer-6.0.3/package/index.js')));
def('zlib', `
const u8 = b => (b instanceof Uint8Array ? b : new Uint8Array(b));
module.exports = {
  inflateSync: b => Buffer.from(pako.inflate(u8(b))),
  inflateRawSync: b => Buffer.from(pako.inflateRaw(u8(b))),
  deflateRawSync: b => Buffer.from(pako.deflateRaw(u8(b))),
  gzipSync: b => Buffer.from(pako.gzip(u8(b))),
  gunzipSync: b => Buffer.from(pako.ungzip(u8(b))),
};`);
def('fs', `const no = () => { throw new Error('No file system in Roost Mobile'); };
module.exports = { readFileSync: no, writeFileSync: no, mkdirSync: no, existsSync: () => false, readdirSync: () => [], statSync: no };`);
def('path', `module.exports = { join: (...a) => a.join('/'), resolve: (...a) => a.join('/'), dirname: p => String(p).replace(/\\/[^/]*$/, ''), basename: p => String(p).split('/').pop() };`);
def('https', `module.exports = { request() { throw new Error('No direct network in Roost Mobile'); } };`);
for (const f of ['settingsmerge.js', 'pdftext.js', 'sheetread.js', 'parser.js', 'xlsxlite.js', 'ziplite.js', 'cmsmax.js', 'rhythm.js', 'firstyear.js', 'nopay.js', 'annuity.js', 'paidtwice.js', 'growth.js', 'contract.js', 'premiums.js', 'keep.js', 'mednum.js', 'clients.js', 'followups.js', 'seasons.js', 'rates.js', 'referrals.js', 'cbwatch.js', 'paycal.js', 'switches.js', 'fucheck.js', 'disputes.js', 'trueups.js', 'scorecard.js', 'ready.js', 't65.js', 'reviews.js', 'plan.js', 'prospects.js', 'lapses.js', 'touch.js', 'apps.js', 'todos.js', 'costs.js', 'soa.js', 'newclients.js', 'lists.js', 'agenda.js', 'aside.js', 'sameperson.js', 'bringback.js', 'aggregate.js', 'samplebook.js']) def(f, src(f));
def('ai.js', src('ai.js') + '\nmodule.exports.SYSTEM_SUMMARY = SYSTEM_SUMMARY; module.exports.SYSTEM_ASK = SYSTEM_ASK;\n');

// parsePdfBuffer + buildWorkbook come straight out of server.js so they stay in step with Roost.
const server = src('server.js');
const grab = name => {
  const i = server.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`server.js: ${name} not found`);
  const j = server.indexOf('\n}\n', i);
  return server.slice(i, j + 3);
};
// What those functions use, read from server.js itself: a module named there can't be forgotten here.
const bits = ['parsePdfBuffer', 'buildWorkbook', 'buildExportZip'].map(grab).join('\n');
const args = new Set((bits.match(/^function \w+\(.*\) \{/gm) || []).join(' ').match(/\w+/g));   // an argument of their own, not the module of that name
const needs = (server.match(/^const .+ = require\('\.\/[^']+'\);/gm) || []).filter(l => l.slice(6, l.indexOf(' = require')).match(/\w+/g).some(n => new RegExp('(?<![.\\w])' + n + '[.(]').test(bits) && !args.has(n)));
for (const l of needs) { const f = /require\('\.\/([^']+)'\)/.exec(l)[1]; if (!mods.some(m => m.includes(`__def('${f}'`) || m.includes(`__def("${f}"`))) throw new Error(`mobile/build.js: ${f} is used by the phone's export and isn't in the list of modules`); }
def('server-bits.js', `
${needs.join('\n')}
${bits}
module.exports = { parsePdfBuffer, buildWorkbook, buildExportZip };`);

const bundle = `(function (global) {
var __defs = {}, __cache = {}, __Buffer;
var process = { env: {}, platform: 'browser', cwd: function () { return '/'; } };
function __def(name, fn) { __defs[name] = fn; }
function __req(name) {
  name = String(name).replace(/^\\.\\//, '');
  if (__cache[name]) return __cache[name].exports;
  if (!__defs[name]) throw new Error('Roost Mobile: missing module ' + name);
  var m = { exports: {} }; __cache[name] = m;
  __defs[name].call(m.exports, m, m.exports, __req, __Buffer);
  return m.exports;
}
${mods.join('\n')}
__Buffer = __req('buffer').Buffer;
global.RoostBuffer = __Buffer;
var A = __req('aggregate.js'), S = __req('server-bits.js');
global.RoostCore = { sample: () => __req('samplebook.js').sample(), buildSummary: A.buildSummary, prepareRecords: A.prepareRecords, onboardingState: A.onboardingState,
  parsePdfBuffer: S.parsePdfBuffer, buildWorkbook: S.buildWorkbook, buildExportZip: S.buildExportZip, ai: __req('ai.js'), annuity: __req('annuity.js'), followups: __req('followups.js'), seasons: __req('seasons.js'), referrals: __req('referrals.js'), disputes: __req('disputes.js'), ready: __req('ready.js'), t65: __req('t65.js'), reviews: __req('reviews.js'), plan: __req('plan.js'), prospects: __req('prospects.js'), lapses: __req('lapses.js'), touch: __req('touch.js'), apps: __req('apps.js'), todos: __req('todos.js'), costs: __req('costs.js'), soa: __req('soa.js'), trueups: __req('trueups.js'), newclients: __req('newclients.js'), lists: __req('lists.js'), agenda: __req('agenda.js'), aside: __req('aside.js'), sameperson: __req('sameperson.js'), nopay: __req('nopay.js'), contract: __req('contract.js'), bringback: __req('bringback.js'),
  settingsmerge: __req('settingsmerge.js'), assessQuality: __req('parser.js').assessQuality };
})(window);`;

// ---------- page ----------
let html = src('index.html');
const swaps = [];
const rep = (a, b, label) => { if (!html.includes(a)) throw new Error('index.html changed — cannot find: ' + (label || a.slice(0, 80))); html = html.split(a).join(b); swaps.push(label || a.slice(0, 40)); };

// Chart.js and the fonts come from Roost's vendor/ folder, inlined so this one file works offline (no CDN).
const VENDOR_DIR = path.join(SRC, 'vendor');
const chartTag = (html.match(/<script src="vendor\/chart\.umd-[\d.]+\.js"[^>]*><\/script>/) || [])[0];
if (!chartTag) throw new Error('index.html changed — cannot find the vendored Chart.js <script>');
const chartFile = /src="(vendor\/[^"]+)"/.exec(chartTag)[1];
html = html.replace(chartTag, () => '<script>\n' + read(path.join(SRC, chartFile)).replace(/<\/script/gi, '<\\/script') + '\n</script>');
swaps.push('Chart.js inline');
// The income planner's projection (plan.js, the same file the bundle runs) is loaded by the page too: inlined here.
rep('<script src="plan.js"></script>', '<script>\n' + src('plan.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'plan.js inline');
// Reading a typed to-do (todos.js): inlined the same way.
rep('<script src="todos.js"></script>', '<script>\n' + src('todos.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'todos.js inline');
// Reading a typed drive or cost (costs.js): inlined the same way, after todos.js, which it reads names with.
rep('<script src="costs.js"></script>', '<script>\n' + src('costs.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'costs.js inline');
// Who fits a call list (lists.js), counted as its rules are tapped: inlined the same way.
rep('<script src="lists.js"></script>', '<script>\n' + src('lists.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'lists.js inline');
// The standard keys (hotkeys.js, the same file as HiStak's): inlined the same way.
rep('<script src="hotkeys.js"></script>', '<script>\n' + src('hotkeys.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'hotkeys.js inline');
// Questions in plain words (askbook.js, the same file as HiStak's): inlined the same way.
rep('<script src="askbook.js"></script>', '<script>\n' + src('askbook.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'askbook.js inline');
rep('<script src="quickadd.js"></script>', '<script>\n' + src('quickadd.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'quickadd.js inline');
rep('<script src="theirtime.js"></script>', '<script>\n' + src('theirtime.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'theirtime.js inline');
// What to do when a client's life changes (happened.js, the same file as HiStak's).
rep('<script src="happened.js"></script>', '<script>\n' + src('happened.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'happened.js inline');
// Lite mode on slow computers (lite.js, the same file as HiStak's): inlined the same way.
rep('<script src="lite.js"></script>', '<script>\n' + src('lite.js').replace(/<\/script/gi, '<\\/script') + '\n</script>', 'lite.js inline');
// The page's update check (fresh.js): it asks the server which build it would send. The phone build has no server
// behind it (its files come with the app), so it is left out.
rep('<script src="fresh.js"></script>', '', 'fresh.js left out');
rep('<script src="steady.js"></script>', '', 'steady.js left out');   // no server: a save on the phone has no connection to wait for
// index.html declares one @font-face per weight (as HiStak), several per file, so each file is inlined ONCE: a small
// script turns it into a blob: URL and adds the same @font-face rules pointing at it (Inter is not embedded four times).
const faceRules = html.match(/@font-face\{[^}]*url\(vendor\/fonts\/[^)]+\.woff2\)[^}]*\}\n?/g) || [];
if (!faceRules.length) throw new Error('index.html changed — cannot find the vendored fonts');
const fontFiles = [...new Set(faceRules.map(r => /url\((vendor\/fonts\/[^)]+\.woff2)\)/.exec(r)[1]))];
const fontData = Object.fromEntries(fontFiles.map(f => [f, fs.readFileSync(path.join(SRC, f)).toString('base64')]));
for (const r of faceRules) html = html.replace(r, '');
const styleAt = html.indexOf('<style>');
if (styleAt < 0) throw new Error('index.html changed — cannot find its <style>');
const fontScript = '<script>(function(){var F=' + JSON.stringify(fontData) + ',R=' + JSON.stringify(faceRules.map(r => r.trim()).join('\n')) +
  ',U={};for(var k in F){var b=atob(F[k]),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);' +
  "U[k]=URL.createObjectURL(new Blob([a],{type:'font/woff2'}));}" +
  "var s=document.createElement('style');s.textContent=R.replace(/url\\((vendor\\/fonts\\/[^)]+)\\)/g,function(m,f){return 'url('+U[f]+')';});" +
  'document.head.appendChild(s);})();</script>\n';
html = html.slice(0, styleAt) + fontScript + html.slice(styleAt);
swaps.push('fonts inline (each file once)');

// Runtime goes before Roost's own script so fetch('/api/...') is answered from the first call.
const runtime = [
  '<script>\n' + read(path.join(V, 'pako-2.1.0/package/dist/pako.min.js')) + '\n</script>',
  '<script>\n' + bundle + '\n</script>',
  '<script>\n' + read(path.join(__dirname, 'mobile-runtime.js')) + '\n</script>',
].join('\n');
const firstInline = html.indexOf('<script>');
if (firstInline < 0) throw new Error('no inline <script> in index.html');
html = html.slice(0, firstInline) + runtime + '\n' + html.slice(firstInline);

// Header: Sync button, export through the downloads capability.
rep('<button class="btn ab-main" onclick="openUpload()"><span>&#8613;</span> Upload</button>',
  '<button class="btn" id="rmSyncBtn" onclick="RM.syncNow()" title="Sync from laptop" aria-label="Sync from laptop"><span class="rm-ic">&#8645;</span><span class="rm-lbl"> Sync</span></button>\n  <button class="btn tonal" onclick="openUpload()" title="Upload statements" aria-label="Upload statements"><span>&#8613;</span><span class="rm-lbl"> Upload</span></button>', 'appbar upload');
rep('<button class="btn tonal" id="refreshBtn" onclick="refreshNow()" title="Refresh (F5)" aria-label="Refresh" aria-keyshortcuts="F5 Control+R"><span>&#8635;</span><span class="btlabel"> Refresh</span></button>',
  '<button class="btn tonal rm-desk" id="refreshBtn" onclick="refreshNow()" title="Refresh (F5)" aria-label="Refresh" aria-keyshortcuts="F5 Control+R"><span>&#8635;</span><span class="btlabel"> Refresh</span></button>', 'appbar refresh');
rep('<a class="btn tonal" href="/api/export/zip" title="Export: a ZIP with the full Excel workbook and a workbook per client" aria-label="Export"><span>&#8681;</span><span class="btlabel"> Export</span></a>',
  '<button class="btn tonal rm-desk" onclick="RM.exportZip()" title="Export: a ZIP with the full Excel workbook and a workbook per client" aria-label="Export"><span>&#8681;</span><span class="btlabel"> Export</span></button>\n  <button class="btn ghost" id="rmGear" onclick="RM.openSync()" title="Sync, export &amp; more" aria-label="Sync, export and more">&#9881;</button>', 'appbar export');
rep('<button class="btn ghost" onclick="startTour()" title="Take the tour" aria-label="Take the tour">',
  '<button class="btn ghost rm-desk" onclick="startTour()" title="Take the tour" aria-label="Take the tour">', 'appbar tour');
rep('<div style="position:relative;display:inline-flex">', '<div class="rm-desk" style="position:relative;display:inline-flex">', 'appbar palette');
rep('<button class="btn ghost" id="themeBtn" onclick="toggleTheme()"', '<button class="btn ghost rm-desk" id="themeBtn" onclick="toggleTheme()"', 'appbar theme');
rep("{type:'action',label:'Upload statements',ic:'&#8613;',run:openUpload}",
  "{type:'action',label:'Sync from laptop',ic:'&#8645;',run:()=>RM.syncNow()},{type:'action',label:'Sync, export & data settings',ic:'&#9881;',run:()=>RM.openSync()},{type:'action',label:'Upload statements',ic:'&#8613;',run:openUpload}", 'palette sync');
rep("run:()=>location.href='/api/export'}", "run:()=>RM.exportXlsx()}", 'palette export');
rep("run:()=>location.href='/api/export/zip'}", "run:()=>RM.exportZip()}", 'palette export zip');
rep('<button class="btn ghost" id="hmBtn" onclick="hmToggle()"', '<button class="btn ghost rm-desk" id="hmBtn" onclick="hmToggle()"', 'appbar amounts');
// The phone file is made on the laptop; the phone is what reads it.
rep('<div id="phoneSyncWrap" style="position:relative;display:inline-flex">', '<div id="phoneSyncWrap" style="display:none">', 'appbar phone sync');
rep("    {type:'action',label:'Phone sync: save a one-time copy',ic:'&#8645;',run:()=>savePhoneSync()},\n", '', 'palette phone file');
rep("    {type:'action',label:'Phone sync: set auto-save location',ic:'&#8645;',run:()=>choosePhoneSyncDir()},\n", '', 'palette phone folder');

// Wording that only fits the laptop.
rep('PDFs from your agency are filed by themselves. Any other',
  'PDFs from your agency are read right here, and only the numbers are saved. Any other', 'upload hint');
rep('or drop PDFs into your Statements folder and click Refresh',
  'or tap <a href="#" onclick="RM.syncNow();return false" style="color:var(--accent);font-weight:600">Sync</a> to bring over everything Roost has on your laptop', 'first-run hint');
rep('Optional and local by default &mdash; nothing is sent anywhere unless you set an API key and ask.',
  'In Roost Mobile the summary is written by Claude, only when you ask. Questions are answered right here from your own statements.', 'ai banner');

// No key to paste and no config.json on a phone: where Claude can't be reached, the words say where it can.
const between = (from, to, b, label) => { const i = html.indexOf(from), j = html.indexOf(to, i); if (i < 0 || j < 0) throw new Error('index.html changed — cannot find: ' + label); html = html.slice(0, i) + b + html.slice(j); swaps.push(label); };
between('<h3 style="margin-top:0">&#128273;&#65038; Turn on AI summaries &amp; chat</h3>', '</div>\n      </section>\n\n      <!-- GROW -->',
  '<h3 style="margin-top:0">AI summaries are in Roost on your desktop</h3>\n          <p class="hint" style="margin:0">They are written there, not in this app. Your questions and everything flagged above are worked out right here, without AI.</p>\n        ', 'ai setup');
rep("AI summaries aren\\'t enabled yet. Set an <code>ANTHROPIC_API_KEY</code> environment variable (or add <code>\"ai_key\"</code> to config.json) and restart. The anomalies above work without it.",
  'The summary is written in Roost on your desktop, not in this app. The anomalies above work without it.', 'ai summary off');

// Sync & data dialog + toast, placed with Roost's other dialogs.
const dialog = `
<div class="modal-overlay" id="rmSyncModal" onclick="if(event.target===this)RM.closeSync()">
  <div class="modal" role="dialog" aria-modal="true" aria-label="Sync and data">
    <div class="modal-head"><h3>Sync &amp; data</h3><button class="modal-x" onclick="RM.closeSync()" aria-label="Close">&times;</button></div>
    <button class="btn" id="rmSyncGo" style="width:100%;justify-content:center" onclick="RM.sync()">Sync from laptop</button>
    <p class="hint" id="rmSyncStatus" style="margin:10px 2px 0"></p>
    <details style="margin-top:14px"><summary class="hint" style="cursor:pointer">How sync works</summary>
      <p class="hint" id="rmHow" style="margin:8px 2px 0">Roost on the laptop saves <code>roost-sync.json.gz</code> to the Google Drive folder set as <code>mobile_sync_dir</code> in its config.json. Sync reads the newest copy through your Google Drive connector &mdash; the laptop doesn&rsquo;t need to be on. Statements added on this phone stay here; settings you change here are kept unless you change the same setting on the laptop.</p></details>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
      <button class="btn tonal" onclick="RM.closeSync();RM.exportZip()" title="The full workbook plus a workbook per client"><span>&#8681;</span> Export ZIP</button>
      <button class="btn tonal" onclick="RM.closeSync();RM.exportXlsx()"><span>&#8681;</span> Export Excel</button>
      <button class="btn tonal" onclick="RM.closeSync();hmToggle()" data-hm>Hide amounts</button>
      <button class="btn tonal" onclick="toggleTheme()">&#9680; Dark / light</button>
      <button class="btn tonal" id="rmAccBtn" onclick="RM.accentPick()" aria-expanded="false" aria-controls="rmAccents">&#9672; Color theme</button>
      <button class="btn ghost" onclick="RM.closeSync();startTour()">&#63; Take the tour</button>
    </div>
    <div id="rmAccents" class="rm-acc" role="group" aria-label="Color theme" hidden></div>
    <div id="rmLockBox" hidden><h4 style="margin:20px 0 6px">Lock</h4>
      <label style="display:flex;gap:10px;align-items:center;min-height:44px;font-size:14px"><input type="checkbox" id="rmLock"> <span>Ask for my fingerprint, face or PIN when Roost opens</span></label>
      <p class="hint" id="rmLockHint" style="margin:0 0 8px"></p></div>
    <div id="rmWidget" hidden><h4 style="margin:20px 0 6px">Home screen widget</h4>
      <p class="hint" style="margin:0 0 8px">Your day on the home screen: today&rsquo;s calls and to-dos, what&rsquo;s late and what&rsquo;s coming.</p>
      <div style="display:flex;gap:8px 16px;flex-wrap:wrap;align-items:center"><button class="btn tonal" id="rmWidAdd" type="button">Put on home screen</button>
      <label class="hint" style="display:inline-flex;gap:8px;align-items:center;min-height:40px"><input type="checkbox" id="rmWidNames"> Show client names on it</label></div></div>
    <h4 style="margin:20px 0 6px">Import Roost files</h4>
    <p class="hint" style="margin:0 0 8px">No Google Drive set up? Pick <code>.parse_cache.json</code> and/or <code>config.json</code> from your Roost folder.</p>
    <label class="btn tonal" style="display:inline-flex;cursor:pointer">Choose files<input type="file" id="rmImport" accept=".json,application/json,text/plain" multiple hidden></label>
    <h4 style="margin:20px 0 6px">Your data</h4>
    <p class="hint" style="margin:0 0 8px"><span id="rmCount"></span>. Stored privately with Roost Mobile (only you can read it) and available on any device you&rsquo;re signed in to Claude on.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn ghost" onclick="RM.copyJson()">Copy data as JSON</button>
      <button class="btn ghost" style="color:var(--error,#b3261e)" onclick="document.getElementById('rmWipeC').style.display='block'">Delete all saved data</button>
    </div>
    <div id="rmWipeC" style="display:none;margin-top:10px" class="card">
      <p class="hint" style="margin:0 0 10px">Delete every statement and setting saved in Roost Mobile, on every device? Your laptop and its PDFs aren&rsquo;t touched.</p>
      <div style="display:flex;gap:8px"><button class="btn" id="rmWipeYes" style="background:var(--error,#b3261e)" onclick="RM.wipe()">Delete everything</button>
      <button class="btn ghost" onclick="document.getElementById('rmWipeC').style.display='none'">Cancel</button></div>
    </div>
  </div>
</div>
<div id="rmToast" role="status" aria-live="polite"></div>
<script>
// The app bar's colour-theme button has no room on a phone; the same swatches (index.html ACCENTS / applyAccent) live here.
RM.accentPick = function () {
  var box = document.getElementById('rmAccents'), btn = document.getElementById('rmAccBtn'); if (!box) return;
  var draw = function () {
    var cur = document.body.dataset.accent || 'teal';
    box.innerHTML = ACCENTS.map(function (a) { return '<button type="button" class="rm-sw' + (a.id === cur ? ' sel' : '') + '" data-acc="' + a.id + '" aria-pressed="' + (a.id === cur) + '" title="' + a.name + '">' +
      '<span class="palettedot" style="background:' + a.sw + '"></span><span>' + a.name + '</span></button>'; }).join('');
  };
  if (!box.hidden) { box.hidden = true; if (btn) btn.setAttribute('aria-expanded', 'false'); return; }
  draw(); box.hidden = false; if (btn) btn.setAttribute('aria-expanded', 'true');
  box.onclick = function (e) { var b = e.target.closest('button[data-acc]'); if (!b) return; applyAccent(b.dataset.acc); draw(); };
};
</script>
<style>
#rmToast{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%) translateY(20px);opacity:0;pointer-events:none;
  background:var(--on-surface,#111);color:var(--surface,#fff);padding:10px 16px;border-radius:12px;font-size:14px;z-index:9999;transition:.2s;max-width:90vw}
#rmToast.show{opacity:1;transform:translateX(-50%) translateY(0)}
@media(max-width:640px){
  .appbar{flex-wrap:nowrap!important;gap:6px!important;padding:8px 10px!important}
  /* one row here: Roost's two-row phone bar (browser) is for its larger button set */
  .appbar>#abMore{display:none!important} .appbar>.ab-menu{display:contents!important} .ab-menu>#phoneSyncWrap{display:none!important}   /* the phone has its own few buttons, and the rest under Sync */
  .ab-menu .btn:not(.palettepop *){width:auto!important;min-height:40px!important;justify-content:center!important;padding:7px 11px!important;border:1px solid var(--outline-var)!important;border-radius:20px!important}
  .appbar>*{order:0!important}
  .appbar .cmdk-trigger .btlabel{display:inline!important}
  .appbar .cmdk-trigger{justify-content:flex-start!important;gap:8px!important}
  .appbar .rm-desk{display:none!important}
  .appbar .rm-lbl{display:none}
  .appbar .btn{padding-left:11px;padding-right:11px}
  .appbar .cmdk-trigger{flex:1 1 auto;min-width:0}
  .appbar .cmdk-trigger kbd{display:none}
  /* more than one book: the picker has a line of its own */
  .appbar:has(#holderWrap:not([style*="none"])){flex-wrap:wrap!important;row-gap:8px!important}
  .appbar:has(#holderWrap:not([style*="none"])) .cmdk-trigger{flex:1 1 0;min-width:56px}
  .appbar>#holderWrap{order:9!important;flex:1 0 100%!important}
  #holderWrap .holderbtn{width:100%;min-height:44px;justify-content:space-between}
  #rmSyncModal .modal{max-height:88vh;overflow:auto}
}
.rm-acc{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px}
.rm-acc .rm-sw{display:flex;align-items:center;gap:8px;height:44px;padding:0 10px;border-radius:12px;border:1px solid var(--outline-var,rgba(127,127,127,.3));background:none;color:inherit;font:inherit;font-size:13px;cursor:pointer;min-width:0}
.rm-acc .rm-sw span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rm-acc .rm-sw .palettedot{flex:0 0 auto;width:22px;height:22px;border-radius:50%}
.rm-acc .rm-sw.sel{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
.rm-spin .rm-ic{display:inline-block;animation:rmspin 1s linear infinite}
@keyframes rmspin{to{transform:rotate(360deg)}}
</style>
`;
rep('<!-- guided tour -->', dialog + '<!-- guided tour -->', 'dialog');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log(`Built ${OUT} (${(html.length / 1024).toFixed(0)} KB) · patches: ${swaps.length}`);
