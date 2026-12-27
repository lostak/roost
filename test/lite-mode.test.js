'use strict';
// Lite mode (lite.js; the same file in Roost and HiStak, and so is this test). Bradley, Dec 18 2026: a lite version
// "that runs cleanly on the laptop" (a 2-core i3: 4 processor threads).
//  1. decide(): which computers get lite on Auto, and that a user's own Lite / Full pick always wins.
//  2. the "lite mode" CSS block (index.html in Roost, app.css in HiStak): what it turns off and what it keeps.
//  3. in headless Chromium, the app's real CSS + lite.js on a page with the aurora, glass bar, cards, a pop-up and the
//     loading spinner: on 4 threads nothing animates but the spinner, the aurora is gone, no blur is drawn and the glass
//     is solid; on 16 threads the full look is untouched; a Lite / Full pick is kept and switches the page at once.
//  4. the page loads lite.js in <head> (before anything draws), the server serves it, and the Performance control is
//     wired (HiStak: setPerf is in UI.allow).
// Playwright is not a dependency: without it part 3 prints "skipped" (as test/sweep.test.js).
// Run: node test/lite-mode.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'lite.js'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const HISTAK = fs.existsSync(path.join(ROOT, 'app.css'));
let n = 0;
const ok = (v, m) => { assert.ok(v, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- 1. decide ----
eq(L.decide('auto', 4, false).lite, true, 'the laptop (2 cores, 4 threads) is lite on Auto');
eq(L.decide('auto', 2, false).lite, true, 'a 2-thread computer is lite on Auto');
eq(L.decide('auto', 1, false).why, 'Auto: lite, this computer has 1 processor thread', 'the reason names the threads (singular)');
eq(L.decide('auto', 4, false).why, 'Auto: lite, this computer has 4 processor threads', 'the reason names the threads');
eq(L.decide('auto', 8, false).lite, false, 'an 8-thread computer is full on Auto');
eq(L.decide('auto', 16, false), { lite: false, why: 'Auto: full, this computer has 16 processor threads' }, 'the desktop is full on Auto');
eq(L.decide('auto', 16, true), { lite: true, why: 'Auto: lite, the system asks for reduced motion' }, 'reduced motion means lite on Auto');
eq(L.decide('auto', undefined, false), { lite: false, why: 'Auto: full' }, 'unknown thread count: full');
eq(L.decide('auto', 0, false).lite, false, '0 (unknown) threads is not "slow"');
eq(L.decide('auto', 4, false, true).why, 'Auto: lite, this phone has 4 processor threads', 'on a phone it says phone');
eq(['lite', 'full'].map(c => L.decide(c, 8, false, true).why), ['Lite: chosen on this phone', 'Full: chosen on this phone'], 'also when it was chosen');
eq(L.decide('auto', 8, false, true).why, 'Auto: full, this phone has 8 processor threads', 'and on Full');
eq(L.decide('lite', 32, false), { lite: true, why: 'Lite: chosen on this computer' }, 'Lite chosen wins on a fast computer');
eq(L.decide('full', 2, true), { lite: false, why: 'Full: chosen on this computer' }, 'Full chosen wins on a slow computer, even with reduced motion');
eq(['auto', 'lite', 'full', 'LITE', '', null, 'x'].map(L.norm), ['auto', 'lite', 'full', 'auto', 'auto', 'auto', 'auto'], 'unknown saved values read as Auto');
eq(L.KEY, 'lite.mode', 'the saved setting\'s key');

// ---- 2. the CSS block ----
const page = read(HISTAK ? 'app.css' : 'index.html');
const block = (page.match(/\/\* ==== lite mode: begin[\s\S]*?lite mode: end ==== \*\//) || [])[0];
ok(block, 'the lite mode CSS block is there');
ok(/html\.lite #aurora\{display:none\}/.test(block), 'lite hides the aurora');
ok(/html\.lite \*,html\.lite \*::before,html\.lite \*::after\{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;\s*animation:none!important;transition:none!important\}/.test(block),
  'lite turns off blur, animations and transitions everywhere');
const back = block.match(/html\.lite [^{]+\{animation:(?!none)[^}]+\}/g) || [];
eq(back.map(r => r.split('{')[0]), ['html.lite .spinner', 'html.lite #refreshBtn.busy>span:first-child', 'html.lite .srcchip.busy .dot'],
  'only the busy indicators move again');
ok(/html\.lite body\{--glass:color-mix\(in srgb,#fff 74%,var\(--surface\)\)\}/.test(block) && /html\.lite body\.dark\{--glass:color-mix\(in srgb,#1b2423 86%,var\(--surface\)\)\}/.test(block),
  'glass turns solid in its own colour, light and dark');
ok(/--glass:rgba\(255,255,255,\.74\)/.test(page) && /--glass:rgba\(27,36,35,\.86\)/.test(page), 'the solid glass matches the full theme\'s glass colours');

// ---- 4. wiring ----
const html = read('index.html');
const head = html.slice(0, html.indexOf('</head>'));
ok(/<script src="\/?lite\.js"><\/script>/.test(head), 'lite.js loads in <head>, before the page draws');
if (HISTAK) {
  ok(/PAGE_SCRIPTS = new Set\(\[[^\]]*'\/lite\.js'/.test(read('server.js')), 'the server serves /lite.js (PAGE_SCRIPTS)');
  ok(/UI\.allow\([\s\S]*'setPerf'/.test(read('app.js')), 'the Performance buttons are allowed (UI.allow)');
  ok(/data-click="setPerf\('\$\{id\}'\)"/.test(read('app.js')), 'the Performance buttons call setPerf');
} else {
  ok(/url === '\/lite\.js'/.test(read('server.js')), 'the server serves /lite.js');
  ok(/"lite\.js"/.test(read('desktop/scripts/sync-core.js')), 'Roost for Windows ships lite.js');
  ok(/lite\.js inline/.test(read('mobile/build.js')), 'the phone build inlines lite.js');
  ok(/onclick="setPerf\('\$\{id\}'\)"/.test(html), 'the Performance buttons call setPerf');
}

// ---- 3. in a browser ----
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('lite-mode: ' + n + ' checks passed; browser part skipped (Playwright not installed)'); process.exit(0); }

const css = HISTAK ? page : (page.match(/<style>([\s\S]*?)<\/style>/) || [])[1];
const DOC = `<!DOCTYPE html><html><head><style>${css}</style><script src="http://lite.test/lite.js"></script></head>
<body class="DARK"><div id="aurora"><b class="a1"></b><b class="a2"></b><b class="a3"></b></div>
<header class="appbar">bar</header><div class="layout"><div class="card">card</div><div class="kpis"><div class="kpi">1</div></div>
<div class="palettepop open" id="palettePop">pop</div><div class="spinner"></div></div></body></html>`;

(async () => {
  const browser = await chromium.launch();
  try {
    async function open(threads, opts) {
      const ctx = await browser.newContext(Object.assign({ viewport: { width: 1200, height: 800 } }, opts && opts.ctx));
      await ctx.addInitScript(t => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => t }), threads);
      if (opts && opts.saved) await ctx.addInitScript(v => { try { localStorage.setItem('lite.mode', v); } catch (e) {} }, opts.saved);
      await ctx.route('http://lite.test/lite.js', r => r.fulfill({ contentType: 'text/javascript', body: read('lite.js') }));
      await ctx.route('http://lite.test/', r => r.fulfill({ contentType: 'text/html', body: DOC.replace('DARK', opts && opts.dark ? 'dark' : '') }));
      const p = await ctx.newPage();
      p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
      await p.goto('http://lite.test/');
      await p.waitForTimeout(150);
      return p;
    }
    const look = p => p.evaluate(() => {
      const cs = s => getComputedStyle(document.querySelector(s));
      const running = document.getAnimations().filter(a => a.playState === 'running')
        .map(a => (a.effect && a.effect.target && (a.effect.target.id || a.effect.target.className)) || '?');
      const alpha = c => { const m = c.match(/rgba?\(([^)]+)\)/) || c.match(/srgb ([^)]+)\)/); if (!m) return 1; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
      return { lite: document.documentElement.classList.contains('lite'), running: running.sort(), aurora: cs('#aurora').display,
        barBlur: cs('.appbar').backdropFilter, cardBlur: cs('.card').backdropFilter, popAlpha: alpha(cs('#palettePop').backgroundColor),
        why: window.Lite && window.Lite.state().why };
    });

    // the laptop: 4 threads
    let p = await open(4);
    let s = await look(p);
    eq(p.errors, [], 'no page errors');
    eq(s.lite, true, 'laptop: lite on Auto');
    eq(s.aurora, 'none', 'laptop: no aurora');
    eq(s.running, ['spinner'], 'laptop: only the loading spinner moves');
    eq([s.barBlur, s.cardBlur], ['none', 'none'], 'laptop: no blur');
    eq(s.popAlpha, 1, 'laptop: pop-ups are solid');
    eq(s.why, 'Auto: lite, this computer has 4 processor threads', 'laptop: the Performance note says why');
    p = await open(4, { ctx: { isMobile: true, hasTouch: true } });
    eq((await look(p)).why, 'Auto: lite, this phone has 4 processor threads', 'on a phone the note says phone');
    // dark theme glass is solid too
    p = await open(4, { dark: true });
    eq((await look(p)).popAlpha, 1, 'laptop, dark theme: pop-ups are solid');

    // the desktop: 16 threads, untouched
    p = await open(16);
    s = await look(p);
    eq(s.lite, false, 'desktop: full on Auto');
    ok(s.running.filter(x => /^a[123]$/.test(x)).length === 3, 'desktop: the aurora drifts (' + s.running.join(',') + ')');
    ok(s.running.includes('spinner'), 'desktop: the spinner spins');
    ok(/blur/.test(s.barBlur) && /blur/.test(s.cardBlur), 'desktop: the glass blur is drawn');
    eq(s.aurora, 'block', 'desktop: the aurora shows');

    // switching on the page: Lite on the desktop, kept for the next visit; Full on the laptop
    await p.evaluate(() => window.Lite.set('lite'));
    s = await look(p);
    eq([s.lite, s.aurora, s.running], [true, 'none', ['spinner']], 'desktop, Lite picked: lite at once');
    eq(await p.evaluate(() => localStorage.getItem('lite.mode')), 'lite', 'the pick is saved on this computer');
    p = await open(4, { saved: 'full' });
    s = await look(p);
    eq([s.lite, s.why], [false, 'Full: chosen on this computer'], 'laptop, Full picked earlier: full');
    p = await open(16, { ctx: { reducedMotion: 'reduce' } });
    eq((await look(p)).lite, true, 'reduced motion: lite on Auto');
  } finally { await browser.close(); }
  console.log('lite-mode: ' + n + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
