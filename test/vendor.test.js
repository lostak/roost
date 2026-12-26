'use strict';
// Vendored files (vendor/): Chart.js and the fonts ship with Roost, so the dashboard needs no CDN and works offline.
//  - each file is byte-identical to its npm release (sha256 pinned below; the tarballs' registry sha512 was checked
//    when they were added), with its license alongside;
//  - index.html loads Chart.js from vendor/ with the right sha384 integrity hash + crossorigin, and links nothing on
//    another site; git never converts the files' line endings (a Windows checkout keeps the hashed bytes);
//  - server.js serves exactly these files (and nothing else from vendor/), under a CSP that allows this server only;
//  - the Windows app, Roost Mobile / the Android app, the screenshots and CI use them instead of a CDN.
// Run: node test/vendor.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('./fixtures/localhttp.js');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); pass++; };
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const bytes = (f) => fs.readFileSync(path.join(ROOT, f));
const sha256 = (f) => crypto.createHash('sha256').update(bytes(f)).digest('hex');
const sri = (f) => 'sha384-' + crypto.createHash('sha384').update(bytes(f)).digest('base64');

// The npm releases (tarball sha512 as the registry lists it) and the file taken from each.
const RELEASES = [
  { file: 'vendor/chart.umd-4.4.1.js', from: 'chart.js@4.4.1 package/dist/chart.umd.js', license: 'vendor/LICENSE-chartjs.md',
    tgz: 'sha512-C74QN1bxwV1v2PEujhmKjOZ7iUM4w6BWs23Md/6aOZZSlwMzeCIDGuZay++rBgChYru7/+QFeoQW0fQoP534Dg==',
    sha256: '74401d738dd3e03ee5dfb3b6841210fe2c4ead8a960c4011ca4ba0b78a9fd8f3' },
  { file: 'vendor/fonts/inter-5.3.2-latin-wght.woff2', from: '@fontsource-variable/inter@5.3.2 package/files/inter-latin-wght-normal.woff2', license: 'vendor/fonts/LICENSE-inter.txt',
    tgz: 'sha512-uCZvVMkXSHx/ZIfx4ahVFFH1iyI+Lm2utPI5X12NXXfoAjWBm50tC6N9clm5vBrAl0Fm0sa5Vrnr1qYGcEs67A==',
    sha256: '7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90' },
  { file: 'vendor/fonts/space-grotesk-5.3.1-latin-wght.woff2', from: '@fontsource-variable/space-grotesk@5.3.1 package/files/space-grotesk-latin-wght-normal.woff2', license: 'vendor/fonts/LICENSE-space-grotesk.txt',
    tgz: 'sha512-GhwnT6YFaclGwj/9pICM7l1TIXxlV1SH4m2hc0dFkkrmonervA/Hl88sMblYVYMFxfDVLaUQ7Hr4xw8lqM4+Dg==',
    sha256: '0640890476fc1198ab4de571fb658de443c4d85b66466ec09534a8737ab1ce9d' },
  { file: 'vendor/fonts/roboto-mono-5.3.1-latin-wght.woff2', from: '@fontsource-variable/roboto-mono@5.3.1 package/files/roboto-mono-latin-wght-normal.woff2', license: 'vendor/fonts/LICENSE-roboto-mono.txt',
    tgz: 'sha512-i+PJzeOpP5jZz02xSLYSW/plI1G7AVal17ar4w4JIjVb7QupvZx4sU4UWThE+7JhvmVYlYfb25SJgKLyHuR7HA==',
    sha256: 'b81cd55177300649be8f95b3b747d721ce607e8ed2856e25bd0c630cfd631faf' },
  // the receipt reader (receiptread.js): the program, its worker, its engine and the English model
  { file: 'vendor/ocr-7.0.0/tesseract.min.js', from: 'tesseract.js@7.0.0 package/dist/tesseract.min.js', license: 'vendor/ocr-7.0.0/LICENSE.txt',
    tgz: 'sha512-exPBkd+z+wM1BuMkx/Bjv43OeLBxhL5kKWsz/9JY+DXcXdiBjiAch0V49QR3oAJqCaL5qURE0vx9Eo+G5YE7mA==',
    sha256: '000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e' },
  { file: 'vendor/ocr-7.0.0/worker.min.js', from: 'tesseract.js@7.0.0 package/dist/worker.min.js', license: 'vendor/ocr-7.0.0/LICENSE.txt',
    tgz: 'sha512-exPBkd+z+wM1BuMkx/Bjv43OeLBxhL5kKWsz/9JY+DXcXdiBjiAch0V49QR3oAJqCaL5qURE0vx9Eo+G5YE7mA==',
    sha256: '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d' },
  { file: 'vendor/ocr-7.0.0/tesseract-core-simd-lstm.wasm.js', from: 'tesseract.js-core@7.0.0 package/tesseract-core-simd-lstm.wasm.js', license: 'vendor/ocr-7.0.0/LICENSE.txt',
    tgz: 'sha512-WnNH518NzmbSq9zgTPeoF8c+xmilS8rFIl1YKbk/ptuuc7p6cLNELNuPAzcmsYw450ca6bLa8j3t0VAtq435Vw==',
    sha256: 'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38' },
  { file: 'vendor/ocr-7.0.0/eng.traineddata', from: '@tesseract.js-data/eng@1.0.0 package/4.0.0_best_int/eng.traineddata.gz', license: 'vendor/ocr-7.0.0/LICENSE.txt',
    tgz: 'sha512-mbTumm6KQPUHyzTPQaF3ObXYnx0SqqfV2nabqFVQBwD6Kl7PhGSLSzOlfFTWy0P3BjghaSKA2W9GB19Jk+ZcTg==',
    sha256: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91' },
  // receipts that come as a PDF: pdf.js and its worker (named .js, so every server and phone calls them scripts)
  { file: 'vendor/pdf-5.7.284/pdf.min.js', from: 'pdfjs-dist@5.7.284 package/legacy/build/pdf.min.mjs', license: 'vendor/pdf-5.7.284/LICENSE.txt',
    tgz: 'sha512-h4EdYQczmGhbOlqc3PPZwxevn7ApdWPbovAuWXOB/DjIyigSnwfy2oze7c6mRcSr9XgLp3eN3EeL4DyySTPMFw==',
    sha256: '93a1c3b8106822070313c9a001623d086be33bc1f7743081eef27353f7266959' },
  { file: 'vendor/pdf-5.7.284/pdf.worker.min.js', from: 'pdfjs-dist@5.7.284 package/legacy/build/pdf.worker.min.mjs', license: 'vendor/pdf-5.7.284/LICENSE.txt',
    tgz: 'sha512-h4EdYQczmGhbOlqc3PPZwxevn7ApdWPbovAuWXOB/DjIyigSnwfy2oze7c6mRcSr9XgLp3eN3EeL4DyySTPMFw==',
    sha256: 'cd10f3bdfa9bb5eb7632776675385f5948f4b09afe6b8b563b6199aa99d5da52' },
];
// Ours, cut from two npm releases: only the 13 signs both apps use (test/signs.test.js), with a line as low as the text's so no row grows
const SIGNS = { file: 'vendor/fonts/signs-1.woff2', from: '13 signs of @fontsource/noto-sans-symbols-2@6.0.0 and @fontsource/noto-sans-symbols@6.0.0', license: 'vendor/fonts/LICENSE-signs.txt',
  sha256: 'fd28b9147883e08adbd6ea829841e5356aed4e9fb9040537df4abe0426bfcf85' };
const CHART = RELEASES[0].file, FONTS = RELEASES.filter(r => r.file.endsWith('.woff2'));

// ---------- the files are the releases ----------
for (const r of [...RELEASES, SIGNS]) {
  eq(sha256(r.file), r.sha256, `${r.file} is ${r.from}, unchanged`);
  ok(fs.existsSync(path.join(ROOT, r.license)), `${r.file}: its license ships with it (${r.license})`);
}
ok(/^The MIT License/.test(read('vendor/LICENSE-chartjs.md')), 'Chart.js: MIT license');
for (const f of ['inter', 'space-grotesk', 'roboto-mono', 'signs']) ok(/SIL Open Font License, Version 1\.1/.test(read(`vendor/fonts/LICENSE-${f}.txt`)), `${f}: SIL Open Font License`);
// Optional, with network: NPM_VERIFY=1 re-downloads each release and compares (the registry's sha512 first).
if (process.env.NPM_VERIFY === '1') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-vendor-'));
  for (const r of RELEASES) {
    const spec = r.from.split(' ')[0];
    const tgz = execFileSync('npm', ['pack', '-q', spec], { cwd: tmp }).toString().trim().split('\n').pop();
    eq('sha512-' + crypto.createHash('sha512').update(fs.readFileSync(path.join(tmp, tgz))).digest('base64'), r.tgz, `${spec}: the registry's tarball`);
    const dir = path.join(tmp, tgz + '.d'); fs.mkdirSync(dir);
    execFileSync('tar', ['xzf', path.join(tmp, tgz), '-C', dir]);
    eq(fs.readFileSync(path.join(dir, r.from.split(' ')[1])).equals(bytes(r.file)), true, `${r.file} matches the file in ${spec}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
const vendored = execFileSync('git', ['ls-files', '--others', '--cached', '--exclude-standard', 'vendor'], { cwd: ROOT }).toString().split('\n').filter(Boolean);
for (const f of vendored) ok([...RELEASES, SIGNS].some(r => r.file === f || r.license === f), `${f}: a known release or its license (nothing unpinned in vendor/)`);
ok(/^vendor\/\*\* -text$/m.test(read('.gitattributes')), 'git never converts vendored files’ line endings');
ok(!bytes(CHART).includes(13), 'Chart.js has no CR bytes (an LF checkout)');

// ---------- index.html ----------
const html = read('index.html');
const tag = (html.match(/<script[^>]*src="vendor\/chart\.umd-4\.4\.1\.js"[^>]*><\/script>/) || [''])[0];
ok(tag, 'index.html loads the vendored Chart.js');
ok(tag.includes(`integrity="${sri(CHART)}"`), `index.html pins Chart.js with its sha384 (${sri(CHART)})`);
ok(/crossorigin="anonymous"/.test(tag), 'with crossorigin="anonymous"');
eq((html.match(/<script[^>]*\ssrc="[^"]+"/g) || []).map(t => t.match(/src="([^"]+)"/)[1]), ['vendor/chart.umd-4.4.1.js', 'plan.js', 'todos.js', 'costs.js', 'lists.js', 'hotkeys.js', 'askbook.js', 'lite.js', 'fresh.js', 'steady.js'], 'the page’s script files: the vendored Chart.js and Roost’s own plan.js (the income planner), hotkeys.js (the standard keys) lite.js (lite mode on slow computers) and fresh.js (never an old page)');
ok(!/<(script|link|img|iframe)[^>]*\s(src|href)="(https?:)?\/\//i.test(html.replace(/<a\s[^>]*>/gi, '')), 'nothing loaded from another site (scripts, stylesheets, images, frames)');
ok(!/cdnjs|fonts\.googleapis|fonts\.gstatic|jsdelivr|unpkg/i.test(html), 'no CDN named anywhere in the page');
ok(!/@import/.test(html), 'no CSS @import');
const fontUrls = [...new Set((html.match(/url\(([^)]+)\)/g) || []).map(u => u.slice(4, -1).replace(/['"]/g, '')).filter(u => !u.startsWith('data:')))];
eq(fontUrls.sort(), [...FONTS, SIGNS].map(r => r.file).sort(), 'the page’s @font-face rules use the three vendored fonts and the signs, nothing else');
// The weights the old Google Fonts link asked for, one face each, exactly as HiStak's app.css declares them (the same
// files), so text at 650/800/900 snaps to 700 in both apps alike.
const WEIGHTS = { Inter: [400, 500, 600, 700], 'Space Grotesk': [500, 600, 700], 'Roboto Mono': [400] };
const faces = [...html.matchAll(/@font-face\{([^}]*)\}/g)].map(m => m[1]).filter(f => !f.includes(SIGNS.file));
const prop = (face, k) => ((face.match(new RegExp('(?:^|;)' + k + ':([^;]+)')) || [])[1] || '').trim();
eq(faces.map(f => prop(f, 'font-family').replace(/'/g, '') + ' ' + prop(f, 'font-weight')).sort().join(', '),
  Object.entries(WEIGHTS).flatMap(([fam, ws]) => ws.map(w => fam + ' ' + w)).sort().join(', '), 'index.html declares Inter 400-700, Space Grotesk 500-700 and Roboto Mono 400 (as HiStak)');
for (const face of faces) {
  const fam = prop(face, 'font-family').replace(/'/g, ''), at = `${fam} ${prop(face, 'font-weight')}`;
  const font = FONTS.find(r => r.from.includes('/' + fam.toLowerCase().replace(/ /g, '-') + '@'));
  ok(font, `${at}: a vendored family`);
  eq(prop(face, 'src'), `url(${font.file}) format('woff2')`, `${at}: from vendor/fonts/`);
  eq(prop(face, 'font-display'), 'swap', `${at}: text shows at once in a fallback font while it loads`);
}
{ // the same faces as HiStak's app.css, apart from its absolute /vendor/ URLs (Roost's page also opens from a file)
  const histak = path.join(__dirname, '..', '..', 'HiStak', 'app.css');
  if (fs.existsSync(histak)) {
    const theirs = [...fs.readFileSync(histak, 'utf8').matchAll(/@font-face\{[^}]*\}/g)].map(m => m[0].replace('url(/vendor/', 'url(vendor/'));
    eq([...html.matchAll(/@font-face\{[^}]*\}/g)].map(m => m[0]), theirs, 'the @font-face rules match HiStak\'s app.css (a HiStak clone sits next to Roost)');
  }
}

// ---------- server.js ----------
const server = read('server.js');
const listed = [...server.matchAll(/^\s+'(\/vendor\/[^']+)': '([^']+)',(?:\s+\/\/.*)?$/gm)].map(m => [m[1].slice(1), m[2]]);
eq(listed.map(x => x[0]).sort(), [...RELEASES, SIGNS].map(r => r.file).sort(), 'server.js serves exactly the vendored files (by exact name)');
const { CSP } = require('../localguard.js');
for (const d of ["default-src 'self'", "script-src 'self' 'unsafe-inline'", "font-src 'self'", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'"])
  ok(CSP.includes(d), `the CSP has ${d}`);
ok(!/https?:|\*/.test(CSP), 'the CSP trusts no other site');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'roost-vendor-home-'));
fs.mkdirSync(path.join(home, 'Statements'));
const PORT = require('./fixtures/port.js').freePort();
const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
  env: { ...process.env, ROOST_HOME: home, PORT: String(PORT), ROOST_HOST: '127.0.0.1', ROOST_TAILNET_ONLY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
const get = (p) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port: PORT, path: p, headers: { Host: `127.0.0.1:${PORT}` } }, (res) => {
    const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) }));
  });
  r.on('error', reject); r.end();
});

(async () => {
  try {
    for (let i = 0; ; i++) { try { await get('/api/tailnet-ping'); break; } catch (e) { if (i > 300) throw new Error('server did not start'); await new Promise(r => setTimeout(r, 100)); } }
    const page = await get('/');
    eq(page.headers['content-security-policy'], CSP, 'the page is served with the CSP');
    for (const r of RELEASES) {
      const res = await get('/' + r.file);
      eq(res.status, 200, `/${r.file} served`);
      ok(res.body.equals(bytes(r.file)), `/${r.file}: the exact bytes`);
      eq(res.headers['content-type'], r.file.endsWith('.js') ? 'text/javascript; charset=utf-8' : r.file.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream', `/${r.file}: content type`);
      ok(/immutable/.test(res.headers['cache-control'] || ''), `/${r.file}: cached (versioned name)`);
    }
    // WebAssembly runs in the reader's worker only: the worker's own policy allows it, the page's doesn't
    ok(/script-src 'self' 'wasm-unsafe-eval'/.test((await get('/vendor/ocr-7.0.0/worker.min.js')).headers['content-security-policy']) && !/wasm/.test(CSP), 'only the receipt reader\'s worker may run WebAssembly');
    ok(html.includes(`'${sri('vendor/ocr-7.0.0/tesseract.min.js')}'`), 'the page pins the receipt reader with the right sha384');
    for (const p of ['/vendor/LICENSE-chartjs.md', '/vendor/', '/vendor/../server.js', '/vendor/%2e%2e/server.js', '/vendor/chart.umd.js', '/vendor/fonts/', '/vendor/constructor'])
      ok((await get(p)).status === 404, `${p} not served`);
  } finally { child.kill(); fs.rmSync(home, { recursive: true, force: true }); }

  // ---------- the Windows app, Roost Mobile / Android, screenshots, CI ----------
  const sync = read('desktop/scripts/sync-core.js');
  ok(/fs\.cpSync\(vendor, path\.join\(out, "vendor"\)/.test(sync), 'the Windows app ships vendor/ (desktop/scripts/sync-core.js)');
  for (const wf of ['desktop', 'android']) ok(/'vendor\/\*\*'/.test(read(`.github/workflows/${wf}.yml`)), `${wf}.yml rebuilds when vendor/ changes`);
  const mob = read('mobile/build.js');
  ok(/chart\\\.umd-/.test(mob) && /createObjectURL\(new Blob\(\[a\],\{type:'font\/woff2'\}\)\)/.test(mob), 'Roost Mobile inlines the vendored Chart.js and fonts');
  ok(!/chart\.js@/.test(mob + read('android/scripts/build-web.js') + read('.github/workflows/android.yml') + read('android/README.md')), 'the phone builds no longer download Chart.js');
  ok(!/cdnjs/.test(read('android/scripts/build-web.js')) || /still links a CDN/.test(read('android/scripts/build-web.js')), 'the Android build refuses a page that links a CDN');
  ok(!/CHARTJS|chart\.js@|npm pack/.test(read('.github/workflows/test.yml')), 'CI downloads no Chart.js for the sweep');
  ok(!/CHARTJS/.test(read('docs/screens.js') + read('test/sweep.test.js')), 'screenshots and the sweep use vendor/ (no CHARTJS)');
  // With mobile/vendor fetched (see mobile/README.md), build Roost Mobile and check the one-file page.
  const V = path.join(ROOT, 'mobile', 'vendor');
  if (['pako-2.1.0', 'buffer-6.0.3', 'base64-js-1.5.1', 'ieee754-1.2.1'].every(d => fs.existsSync(path.join(V, d, 'package', 'package.json')))) {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'roost-mobile-')), 'index.html');
    execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'build.js'), ROOT, out], { stdio: 'ignore' });
    const m = fs.readFileSync(out, 'utf8');
    ok(m.includes(bytes(CHART).toString('utf8').slice(0, 2000)) && !/src="vendor\//.test(m), 'Roost Mobile: Chart.js inlined');
    for (const r of [...FONTS, SIGNS]) eq(m.split(bytes(r.file).toString('base64')).length - 1, 1, `Roost Mobile: ${path.basename(r.file)} inlined exactly once`);
    eq((m.match(/@font-face\{/g) || []).length, (html.match(/@font-face\{/g) || []).length, 'Roost Mobile: every @font-face rule of index.html, once');
    const outsideFontScript = m.replace(/<script>\(function\(\)\{var F=[^]*?<\/script>/, '');
    ok(!/url\(vendor\/|cdnjs|fonts\.googleapis/.test(outsideFontScript) && !/cdnjs|fonts\.googleapis/.test(m), 'Roost Mobile: nothing from vendor/ or a CDN left to fetch (the font script swaps vendor/ for blob: URLs)');
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  } else console.log('vendor: Roost Mobile build check skipped (mobile/vendor not fetched)');

  console.log(`vendor: ${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
