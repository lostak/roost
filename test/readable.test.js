'use strict';
// Every page can be read and used in each look the app has: light and dark, and all six color themes. On each page, at
// phone width and on a computer: words are at least 4.5:1 against what is behind them (3:1 for big ones; over a gradient,
// against its worst part), a button's spoken name holds the words written on it (so "tap Log review" works by voice), and
// a control is at least 24 px, or has that much room around it (WCAG 2.2: 1.4.3, 2.5.3, 2.5.8).
// The same file in Roost and HiStak. Run: node test/readable.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0;

// Runs in the page: what is wrong with the open view and the app bar, as short lines.
function look(what) {
  const out = [], seen = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && (!el.checkVisibility || el.checkVisibility({ opacityProperty: true })); };
  const num = c => { if (c === 'transparent') return [0, 0, 0, 0]; const v = c.match(/-?[\d.]+(e-?\d+)?/g).map(Number), k = c.startsWith('rgb') ? 1 : 255; return c.startsWith('color(srgb') || c.startsWith('rgb') ? [v[0] * k, v[1] * k, v[2] * k, v.length > 3 ? v[3] : 1] : null; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const f = c.slice(0, 3).map(x => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  // every colour an element can stand on: its own layers over its parent's, a gradient as each of its stops
  const known = new Map();
  const behind = el => {
    if (!el) return [getComputedStyle(document.documentElement).colorScheme === 'dark' ? [0, 0, 0, 1] : [255, 255, 255, 1]];
    if (known.has(el)) return known.get(el);
    const s = getComputedStyle(el), own = num(s.backgroundColor); let r = own && own[3] === 1 ? [own] : behind(el.parentElement).map(b => (own ? over(own, b) : b));
    if (s.backgroundImage !== 'none' && s.webkitBackgroundClip !== 'text' && s.backgroundClip !== 'text') for (const layer of s.backgroundImage.split(/,\s*(?=[a-z-]+-gradient\()/).reverse()) {
      const stops = (layer.match(/(rgba?|color)\([^)]*\)/g) || []).map(num).filter(Boolean); if (stops.length) r = stops.flatMap(c => r.map(b => over(c, b))).slice(0, 24);
    }
    known.set(el, r); return r;
  };
  const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''));
  const roots = [document.querySelector('.view.active'), document.querySelector('.appbar'), document.querySelector('#nav'), ...document.querySelectorAll('[role="dialog"],#palettePop.open,#settingsOverlay.open')].filter(Boolean);
  for (const root of roots) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), done = new Set();
    for (let t; (t = walk.nextNode());) {
      const el = t.parentElement, words = t.data.trim(); if (!/[\p{L}\p{N}]/u.test(words) || done.has(el) || !seen(el)) continue; done.add(el);
      const s = getComputedStyle(el); if (el.closest('.brand,svg,option,[disabled],[aria-disabled="true"],[aria-hidden="true"] .em')) continue;
      let dim = 1; for (let e = el; e; e = e.parentElement) dim *= Number(getComputedStyle(e).opacity);
      // words filled with a gradient are as pale as its palest stop
      const inks = (s.backgroundClip === 'text' || s.webkitBackgroundClip === 'text' ? s.backgroundImage.match(/(rgba?|color)\([^)]*\)/g) || [] : [s.webkitTextFillColor || s.color]).map(num).filter(c => c && c[3] > 0); if (!inks.length) continue; for (const c of inks) c[3] *= dim;
      const size = parseFloat(s.fontSize), need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5, worst = Math.min(...behind(el).flatMap(b => inks.map(c => ratio(over(c, b), b))));
      if (worst < need - .005) out.push(`${worst.toFixed(2)} ${name(el)} "${words.slice(0, 30)}"`);
    }
    for (const el of root.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]),select,textarea')) {
      if (!seen(el) || el.disabled) continue; const under = behind(el);
      for (const [part, css] of [['typed', getComputedStyle(el)], ...(el.placeholder ? [['hint', getComputedStyle(el, '::placeholder')]] : [])]) { const c = num(css.color); if (!c) continue; c[3] *= Number(css.opacity); const worst = Math.min(...under.map(b => ratio(over(c, b), b))); if (worst < 4.495) out.push(`${worst.toFixed(2)} ${part} in ${name(el)}`); }
    }
    if (what === 'words') continue;
    const pen = document.createElement('canvas').getContext('2d');
    for (const el of root.querySelectorAll('input[placeholder]')) { if (!seen(el) || !el.placeholder) continue; const c = getComputedStyle(el); pen.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; const has = el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), needs = pen.measureText(el.placeholder).width; if (needs > has + 1) out.push(`hint cut, ${Math.round(needs)} px of words in ${Math.round(has)}: ${name(el)} "${el.placeholder}"`); }
    const plain = x => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), ctl = [...root.querySelectorAll('button,a[href],[role="button"],select,input:not([type="hidden"]),textarea,summary')].filter(seen), box = new Map(ctl.map(e => [e, e.getBoundingClientRect()]));
    for (const el of ctl) {
      const label = el.getAttribute('aria-label'), shown = plain(el.innerText || '');
      if (label && shown && el.matches('.btn') && !plain(label).includes(shown)) out.push(`name "${label}" without its words "${shown}" ${name(el)}`);
      const r = box.get(el); if (r.width >= 23.5 && r.height >= 23.5) continue;
      if (el.matches('input[type="checkbox"],input[type="radio"]') && el.closest('label')) continue;
      if (getComputedStyle(el).display === 'inline' && plain(el.parentElement.innerText || '') !== shown) continue;   // a link in a sentence
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, crowd = ctl.find(o => { if (o === el || o.contains(el) || el.contains(o)) return false; const q = box.get(o), dx = Math.max(q.left - cx, 0, cx - q.right), dy = Math.max(q.top - cy, 0, cy - q.bottom); return Math.hypot(dx, dy) < 12; });
      if (crowd) out.push(`${Math.round(r.width)}x${Math.round(r.height)} px, crowded by ${name(crowd)}: ${name(el)} "${shown.slice(0, 30)}"`);
    }
  }
  return [...new Set(out)];
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('readable: skipped, no browser'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = await A.request('GET', '/api/data'); assert.strictEqual(now.status, 200);
  const demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f)))), extra = {};   // the made-up book that has something on every page
  for (const k of Object.keys(demo)) if (/^DEMO_/.test(k)) extra[k.slice(5).toLowerCase()] = demo[k];
  const data = Object.assign(JSON.parse(now.body), require('../aggregate.js').buildSummary(demo.recs, { convention_level: 'Gold', ...extra }));
  const browser = await chromium.launch(), bad = [];
  try {
    const open = async (width, height) => {
      const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
      const p = await ctx.newPage(); await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
      await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
      await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count && !_viewQ.length);   // every page is drawn, those behind the first one too
      // colors as they end up, not halfway through a change; no moving light behind the page
      await p.evaluate(() => { const s = new CSSStyleSheet(); s.replaceSync('*,*::before,*::after{transition:none!important;animation:none!important}#aurora{display:none!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; });
      return p;
    };
    const check = async (p, where, what) => { n++; for (const x of await p.evaluate(look, what)) bad.push(`${where}: ${x}`); };
    // the check itself: grey on white, a button named otherwise and two small links on top of each other are found; good ones aren't
    const t = await browser.newPage(); await t.setContent('<div class="view active" style="background:#fff"><p id="a" style="color:#999">pale</p><p id="b" style="color:#555">fine</p><p id="g" style="color:#fff;background:linear-gradient(90deg,#000,#0cc)">over a gradient</p><button class="btn" id="c" aria-label="Write it down" style="min-height:30px;color:#000;background:#fff">Log it</button><button class="btn" id="d" aria-label="Log it: Ann" style="min-height:30px;color:#000;background:#fff">Log it</button><div style="font-size:12px;line-height:14px"><a href="#x" id="e" style="display:block;color:#000">one</a><a href="#y" id="f" style="display:block;color:#000">two</a></div></div>');
    assert.deepStrictEqual((await t.evaluate(look, '')).map(x => (x.match(/#[a-g]\b(?! "$)/g) || []).pop() + (/^\d+\.\d/.test(x) ? ' pale' : /^name/.test(x) ? ' name' : ' small')), ['#a pale', '#g pale', '#c name', '#e small', '#f small']); n++; await t.close();

    // the top bar on every laptop: its buttons on one line each, nothing past the edge, with one book and with two
    { const p = await open(1280, 800);
      for (const books of [[], ['Demo Agent', 'Demo Agency Llc']]) for (const w of [1181, 1280, 1366, 1439, 1440, 1535, 1536, 1600, 1700, 1760, 1840, 1920]) { await p.setViewportSize({ width: w, height: 800 }); n++;
        const r = await p.evaluate(books => { renderHolderSel({ holders_available: books }); const bar = document.querySelector('.appbar'), chip = document.getElementById('userChip'); if (chip) chip.textContent = 'demo.agent@example.com';
          const lines = e => { const t = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), y = []; for (let x; (x = t.nextNode());) { if (!x.data.trim() || !x.parentElement.offsetParent) continue; const g = document.createRange(); g.selectNodeContents(x); y.push(...[...g.getClientRects()].map(q => (q.top + q.bottom) / 2)); } return y.length ? Math.max(...y) - Math.min(...y) : 0; };
          return { wrapped: [...bar.querySelectorAll('.btn,.cmdk-trigger,.holderbtn')].filter(e => e.offsetParent && lines(e) > 9).map(e => e.innerText.trim().replace(/\s+/g, ' ')), slide: document.documentElement.scrollWidth - innerWidth, high: bar.offsetHeight, picker: !!document.getElementById('holderWrap').offsetParent }; }, books);
        if (r.wrapped.length || r.slide > 0 || r.high > 66 || r.picker !== books.length > 1) bad.push(`the top bar at ${w} px, ${books.length || 1} book(s): ${JSON.stringify(r)}`); }
      await p.context().close(); }

    for (const [w, h] of [[390, 844], [1280, 900]]) {
      const p = await open(w, h), views = await p.evaluate(() => [...document.querySelectorAll('.view')].map(v => v.id.replace('view-', ''))); assert.ok(views.length > 40);
      for (const v of views) for (const theme of ['light', 'dark']) { await p.evaluate(([v, theme]) => { applyTheme(theme); gotoView(v); }, [v, theme]); await check(p, `${v}, ${w} px, ${theme}`, theme === 'light' ? '' : 'words'); }
      // a table's last column of figures lines up on the right, like the figures before it
      if (w === 1280) for (const v of views) { n++; bad.push(...await p.evaluate(v => { gotoView(v); return [...document.querySelectorAll('.view.active table')].flatMap(t => {
        const cells = t.offsetParent ? [...t.querySelectorAll('tbody tr')].filter(r => r.cells.length > 2 && r.offsetParent).map(r => r.cells[r.cells.length - 1]) : [], words = cells.map(c => c.innerText.trim());
        return words.some(x => /\d/.test(x)) && words.every(x => /^([-−+]?\$?[\d,.]+[%×]?|[—–]?)$/.test(x)) && cells.some(c => getComputedStyle(c).textAlign !== 'right') ? [`${v}: the last column of ${t.id || 'a table'} holds figures (${words[0]}) and starts at the left`] : []; }); }, v)); }
      // the pages where the color theme's own color is used for words
      const themes = await p.evaluate(() => ACCENTS.map(a => a.id)); assert.strictEqual(themes.length, 6);
      for (const a of themes) for (const theme of ['light', 'dark']) for (const v of ['welcome', 'value', 'forecast', 'insights', 'followups']) { await p.evaluate(([v, a, theme]) => { applyAccent(a); applyTheme(theme); gotoView(v); }, [v, a, theme]); await check(p, `${v}, ${w} px, ${a} ${theme}`, 'words'); }
      // the boxes that open over a page
      const BOXES = [['a to-do', 'tdOpen({})'], ['Call mode', "cmOpen('followups')"], ['times to offer', 'mtOffer({ client: DATA.clients.list[0].client })'], ['My card', 'mcOpen()'], ['a cost', 'coOpen({})'], ['a call list', 'lsEdit({})'], ['a scope', 'soOpen({})'],
        ['the upload box', 'openUpload()'], ['Contact us', 'openContact()'], ['Search', 'openCmdk()'], ['the color themes', 'togglePalette()'], ['the menu', 'toggleNav()'], ...(A.HISTAK ? [['Settings', 'openSettings()']] : [])];
      await p.evaluate(() => { applyAccent(ACCENTS[0].id); gotoView('clients'); });
      for (const [box, js] of BOXES) for (const theme of ['light', 'dark']) {
        await p.evaluate(t => applyTheme(t), theme); await p.evaluate(js); await p.waitForTimeout(120); await check(p, `${box}, ${w} px, ${theme}`, theme === 'light' ? '' : 'words');
        await p.keyboard.press('Escape'); await p.waitForTimeout(120); if (box === 'the menu') await p.evaluate(() => { if (document.body.classList.contains('nav-open')) toggleNav(); }); if (box === 'the color themes') await p.evaluate(() => document.getElementById('palettePop').classList.remove('open'));
      }
      await p.context().close();
    }
    assert.ok(!bad.length, `${bad.length} found:\n${bad.slice(0, 80).join('\n')}`);
  } finally { await browser.close(); }
  console.log(`readable: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
