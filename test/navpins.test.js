'use strict';
// Your pages at the top of the menu (the NAV PINS page block, the same in Roost and HiStak): how visits are counted
// and fade, which five pages show and in what order, what a star does, and (in a small stand-in for the menu) that the
// page wires it. With both repos checked out side by side it also checks that the script and the styles are
// byte-identical in the two. This test is the same file in both repos (parity golden).
// No dependencies. Run: node test/navpins.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (root, f) => { const p = path.join(root, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null; };
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `missing ${a}`); return s.slice(i, j + b.length); };
const JS_A = '// ================= NAV PINS =================', JS_B = '// ================= NAV PINS end =================';
const CSS_A = '/* ==== nav pins: begin', CSS_B = '/* ==== nav pins: end ==== */';
const pageOf = root => { const js = read(root, 'app.js'); return js && js.includes(JS_A) ? { js, css: read(root, 'app.css') } : { js: read(root, 'index.html'), css: read(root, 'index.html') }; };
const page = pageOf(ROOT), block = cut(page.js, JS_A, JS_B), css = cut(page.css, CSS_A, CSS_B), html = read(ROOT, 'index.html');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const B = new Function('document', 'localStorage', 'APP_TAG', 'isoToday', `${block}\n; return { NP_MAX, NP_MIN, NP_TOP, npOk, npAge, npVisit, npPick, npStar };`)({ getElementById: () => null }, {}, 'x', () => '2026-12-22');
const T = '2026-12-22', none = { on: [], off: [] };
const nav = cut(html, '<nav class="nav" id="nav">', '</nav>');
const views = [...nav.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]);
const visit = (u, list, day) => list.reduce((s, v) => B.npVisit(s, v, day || T), u);

// ---- what can be pinned ----
ok(views.length > 40 && views.filter(B.npOk).length === views.length - 5 - views.filter(v => v.startsWith('cat-')).length, 'every page in the menu but the five at the top and the group overviews');
eq(views.filter(v => !v.startsWith('cat-')).slice(0, 5), B.NP_TOP, 'the five are the menu\'s first five');

// ---- counting ----
let u = visit(null, ['welcome', 'reviews', 'reviews', 'welcome', 'reviews', 'overview', 't65']);
eq(u, { d: T, l: 't65', s: { reviews: 2, t65: 1 } }, 'a visit each time it is opened from somewhere else; the top pages are not counted, opening it again at once is not a visit');
eq(B.npAge(u, '2027-01-12').s, { reviews: 1, t65: 0.5 }, 'half as much after three weeks');
eq(B.npVisit(u, 't65', '2027-01-12').s, { reviews: 1, t65: 0.5 }, 'a reload the next day on the same page is not a visit');
eq(B.npVisit(u, 'reviews', '2027-01-12').s, { reviews: 2, t65: 0.5 }, 'a new visit counts one on top');
eq(B.npAge(u, '2026-12-01').s, { reviews: 2, t65: 1 }, 'a clock set back changes nothing');
for (const bad of [null, 'x', 5, {}, { d: 'zz', s: { reviews: 9 } }, { d: T, s: 'x' }, { d: T, s: { reviews: 'NaN', welcome: 9, 'cat-money': 9, t65: Infinity } }]) eq(B.npAge(bad, T).s, {}, `unreadable counts start afresh: ${JSON.stringify(bad)}`);

// ---- which five ----
const use = s => ({ d: T, l: '', s });
eq(B.npPick(use({}), none, views), [], 'nothing yet');
eq(B.npPick(use({ month: 1, t65: 1.4, reviews: 1.5 }), none, views), ['reviews'], 'a page opened once isn\'t one of yours');
eq(B.npPick(use({ month: 3, disputes: 9, t65: 4, reviews: 4, policies: 2, touch: 12, taxes: 2 }), none, views), ['touch', 'disputes', 'reviews', 't65', 'month'], 'the five most used, most first; a tie in the menu\'s order (Annual reviews above Turning 65)');
eq(B.npPick(use({ month: 3, disputes: 9 }), { on: ['yearend', 'plan'], off: ['disputes'] }, views), ['yearend', 'plan', 'month'], 'the chosen ones first, in the order chosen; one taken off stays off');
eq(B.npPick(use({ gone: 50 }), { on: ['gone', 'cat-money', 'welcome', 'plan', 'plan'], off: [] }, views), ['plan'], 'a page no longer in the menu, a group or a top page never shows; none twice');
eq(B.npPick(use({ month: 9 }), { on: ['a', 'b', 'c', 'd', 'e', 'f'], off: [] }, ['a', 'b', 'c', 'd', 'e', 'f', 'month']).length, 5, 'five at most');

// ---- a star ----
eq(B.npStar(none, ['month'], 'plan'), { on: ['plan'], off: [], full: false }, 'chosen');
eq(B.npStar(none, ['month'], 'month'), { on: [], off: ['month'], full: false }, 'a most-used one taken off');
eq(B.npStar({ on: ['plan'], off: ['month'] }, ['plan'], 'month'), { on: ['plan', 'month'], off: [], full: false }, 'and put back');
eq(B.npStar({ on: ['plan'], off: [] }, ['plan'], 'plan'), { on: [], off: ['plan'], full: false }, 'a chosen one taken off');
const five = { on: ['a', 'b', 'c', 'd', 'e'], off: [] };
eq(B.npStar(five, five.on, 'f'), { on: five.on, off: [], full: true }, 'a sixth: nothing changes, and it says so');
eq(B.npStar(none, ['a', 'b', 'c', 'd', 'e'], 'f'), { on: ['f'], off: [], full: false }, 'five most used showing: a chosen one takes the place of the least used');

// ---- the page ----
ok(nav.indexOf('id="navPins"') > nav.indexOf('data-view="welcome"') && nav.indexOf('id="navPins"') < nav.indexOf('data-view="overview"'), 'at the top of the menu, under Home');
ok(!/onclick|onchange|data-click|style="|\.style\./.test(block), 'no inline handlers or styles in the block (HiStak\'s CSP)');
ok(/data-np="\$\{v\}"/.test(block) && !/data-view="\$\{/.test(block) && !/class="active"/.test(block), 'the links are not the menu\'s own (the routes and Search look for #nav a[data-view] and a.active)');
ok(!/fetch\(|sPost\(/.test(block), 'the counts stay in this browser');
ok(/@media\(pointer:coarse\)\{\.np-btn\{min-height:44px\}/.test(css) && /@media print\{#navPins\{display:none\}\}/.test(css), 'big enough to tap; not printed');

// ---- the same in both apps ----
const other = ['../HiStak', '../histak', '../roost', '../Roost'].map(p => path.join(ROOT, p)).find(p => fs.existsSync(p) && path.resolve(p) !== path.resolve(ROOT));
if (other) {
  const o = pageOf(other);
  if (o.js && o.js.includes(JS_A)) {
    ok(cut(o.js, JS_A, JS_B) === block, 'the script is the same in both apps');
    ok(cut(o.css, CSS_A, CSS_B) === css, 'the styles are the same in both apps');
    const names = r => [...cut(read(r, 'index.html'), '<nav class="nav" id="nav">', '</nav>').matchAll(/data-view="([^"]+)"/g)].map(m => m[1]);
    eq(names(other), views, 'the same pages in both menus');
  }
}
console.log(`navpins: ${n} checks passed`);
