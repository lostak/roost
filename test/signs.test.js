'use strict';
// The signs on the menu, cards and buttons (phone, warning, mail, plane ...) are our own drawings, kept in one small font
// that is part of every family both apps use, so a sign looks the same on Windows, Android and the web and never as a
// colored emoji. The drawings are in qa/signs.py. Every sign on a page has to be in that font, in every weight.
// The same file in Roost and HiStak. Run: node test/signs.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), has = f => fs.existsSync(path.join(ROOT, f)), rd = f => (has(f) ? fs.readFileSync(path.join(ROOT, f), 'utf8') : '');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const page = rd('index.html') + rd('app.js') + rd('app.css');
const faces = [...page.matchAll(/@font-face\{([^}]*)\}/g)].map(m => m[1]), prop = (f, k) => ((f.match(new RegExp('(?:^|;)' + k + ':([^;]+)')) || [])[1] || '').trim();
const key = f => prop(f, 'font-family') + ' ' + prop(f, 'font-weight'), signs = faces.filter(f => /vendor\/fonts\/signs-2\.woff2/.test(f)), text = faces.filter(f => !signs.includes(f));
assert.deepStrictEqual(signs.map(key).sort(), text.map(key).sort(), 'every family and weight has the signs'); n++;
ok(new Set(signs.map(f => prop(f, 'unicode-range'))).size === 1, 'the same signs in each');
const inRange = c => prop(signs[0], 'unicode-range').split(',').some(r => { const [a, b] = r.replace('U+', '').split('-').map(x => parseInt(x, 16)); return c >= a && c <= (b || a); });
const used = new Set([...page.matchAll(/(?:&#(\d+);|([\u2190-\u2bff]))(?:&#65038;|\ufe0e)/g)].map(m => (m[1] ? Number(m[1]) : m[2].codePointAt(0))));
ok(used.size >= 10, 'the pages use them');
ok(/(^|\n)button\{font-family:inherit\}/.test(page), 'a button\'s signs are drawn in the page\'s font too');
for (const c of used) ok(inRange(c), `${String.fromCodePoint(c)} (U+${c.toString(16).toUpperCase()}) is in the signs font: Android draws an emoji for it otherwise`);
// every emoji and every sign of our own range on the pages is one of ours (two that are a person's greeting and a product's own sign are not)
const KEPT = [0x1f44b, 0x1f999], all = new Set([...page.matchAll(/&#(\d+);|([\u{1f000}-\u{1faff}\ue000-\uf8ff\u2600-\u27bf])/gu)].map(m => (m[1] ? Number(m[1]) : m[2].codePointAt(0))).filter(c => c >= 0x1f000 || (c >= 0xe000 && c < 0xf900) || (c >= 0x2600 && c < 0x27c0)));
ok(all.size >= 40, 'the pages use many');
for (const c of all) if (!KEPT.includes(c)) { ok(inRange(c), `U+${c.toString(16).toUpperCase()} is one of our drawings (add it to qa/signs.py)`); used.add(c); }
for (const r of prop(signs[0], 'unicode-range').split(',')) { const [a, b] = r.replace('U+', '').split('-').map(x => parseInt(x, 16)); for (let c = a; c <= (b || a); c++) used.add(c); }
// the menu: no two pages share a sign
const icons = [...new Map([...page.matchAll(/<a[^>]*data-view="([a-z]+)"[^>]*>\s*<span class="ic"[^>]*>([^<]+)<\/span>/g)].map(m => [m[1], m[2].replace(/&#65038;|\ufe0e/g, '')]))];
ok(icons.length >= 30, `the menu's pages (${icons.length})`);
assert.deepStrictEqual(icons.filter(([v, i], k) => icons.findIndex(x => x[1] === i) !== k).map(x => x[0]), [], 'each page on the menu has a sign of its own'); n++;
// drawn by a real browser: each has its own width there, one color, and isn't the box for a missing letter
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`signs: ${n} checks passed (the drawing part skipped: no browser)`); return; }
  const browser = await chromium.launch(); try {
    const p = await browser.newPage(); await p.setContent('<canvas width=60 height=60></canvas>');
    const got = await p.evaluate(async ([b64, codes]) => {
      const f = new FontFace('Signs', `url(data:font/woff2;base64,${b64})`); await f.load(); document.fonts.add(f);
      const x = document.querySelector('canvas').getContext('2d', { willReadFrequently: true }); const draw = s => { x.clearRect(0, 0, 60, 60); x.font = '40px Signs, monospace'; x.fillStyle = '#123456'; x.fillText(s, 4, 46); const d = x.getImageData(0, 0, 60, 60).data; let ink = 0, other = 0, k = ''; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { ink++; if (Math.abs(d[i] - 18) + Math.abs(d[i + 1] - 52) + Math.abs(d[i + 2] - 86) > 12) other++; k += i + ','; } return { ink, other, k }; };
      return codes.map(c => ({ c, ...draw(String.fromCodePoint(c, 0xfe0e)) }));
    }, [fs.readFileSync(path.join(ROOT, 'vendor/fonts/signs-2.woff2')).toString('base64'), [...used].sort((a, b) => a - b)]);
    for (const g of got) ok(g.ink > 40 && g.other === 0, `U+${g.c.toString(16)} is drawn in the text's own color (${g.ink}, ${g.other})`);
    const twins = got.filter((g, i) => got.findIndex(x => x.k === g.k) !== i).map(g => g.c.toString(16));
    assert.deepStrictEqual(twins, ['25f7', '2736', 'e116', '1f3af', '1f4c4', '1f4c5', '1f501', '1f50d', '1f511'], 'each its own drawing, but for the nine letters that are another one\'s twin (a magnifier is U+26B2 and U+1F50D)'); n++;
  } finally { await browser.close(); }
  console.log(`signs: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
