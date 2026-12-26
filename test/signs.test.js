'use strict';
// The signs the pages draw as plain text (phone, warning, mail, plane ...). Android has no plain version of them and
// draws colored emoji even when asked not to, so both apps ship them in one small font, as part of every family they use.
// Every sign written with the "plain text" mark (U+FE0E) has to be in that font, in every weight of every family.
// The same file in Roost and HiStak. Run: node test/signs.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), has = f => fs.existsSync(path.join(ROOT, f)), rd = f => (has(f) ? fs.readFileSync(path.join(ROOT, f), 'utf8') : '');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const page = rd('index.html') + rd('app.js') + rd('app.css');
const faces = [...page.matchAll(/@font-face\{([^}]*)\}/g)].map(m => m[1]), prop = (f, k) => ((f.match(new RegExp('(?:^|;)' + k + ':([^;]+)')) || [])[1] || '').trim();
const key = f => prop(f, 'font-family') + ' ' + prop(f, 'font-weight'), signs = faces.filter(f => /vendor\/fonts\/signs-1\.woff2/.test(f)), text = faces.filter(f => !signs.includes(f));
assert.deepStrictEqual(signs.map(key).sort(), text.map(key).sort(), 'every family and weight has the signs'); n++;
ok(new Set(signs.map(f => prop(f, 'unicode-range'))).size === 1, 'the same signs in each');
const inRange = c => prop(signs[0], 'unicode-range').split(',').some(r => { const [a, b] = r.replace('U+', '').split('-').map(x => parseInt(x, 16)); return c >= a && c <= (b || a); });
const used = new Set([...page.matchAll(/(?:&#(\d+);|([\u2190-\u2bff]))(?:&#65038;|\ufe0e)/g)].map(m => (m[1] ? Number(m[1]) : m[2].codePointAt(0))));
ok(used.size >= 10, 'the pages use them');
for (const c of used) ok(inRange(c), `${String.fromCodePoint(c)} (U+${c.toString(16).toUpperCase()}) is in the signs font: Android draws an emoji for it otherwise`);
// drawn by a real browser: each has its own width there, one color, and isn't the box for a missing letter
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`signs: ${n} checks passed (the drawing part skipped: no browser)`); return; }
  const browser = await chromium.launch(); try {
    const p = await browser.newPage(); await p.setContent('<canvas width=60 height=60></canvas>');
    const got = await p.evaluate(async ([b64, codes]) => {
      const f = new FontFace('Signs', `url(data:font/woff2;base64,${b64})`); await f.load(); document.fonts.add(f);
      const x = document.querySelector('canvas').getContext('2d', { willReadFrequently: true }); const draw = s => { x.clearRect(0, 0, 60, 60); x.font = '40px Signs, monospace'; x.fillStyle = '#123456'; x.fillText(s, 4, 46); const d = x.getImageData(0, 0, 60, 60).data; let ink = 0, other = 0, k = ''; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { ink++; if (Math.abs(d[i] - 18) + Math.abs(d[i + 1] - 52) + Math.abs(d[i + 2] - 86) > 12) other++; k += i + ','; } return { ink, other, k }; };
      return codes.map(c => ({ c, ...draw(String.fromCodePoint(c, 0xfe0e)) }));
    }, [fs.readFileSync(path.join(ROOT, 'vendor/fonts/signs-1.woff2')).toString('base64'), [...used]]);
    for (const g of got) ok(g.ink > 40 && g.other === 0, `U+${g.c.toString(16)} is drawn in the text's own color (${g.ink}, ${g.other})`);
    ok(new Set(got.map(g => g.k)).size === got.length, 'each its own drawing');
  } finally { await browser.close(); }
  console.log(`signs: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
