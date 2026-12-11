'use strict';
// Static checks over index.html so broken click targets / scroll regressions get caught here
// instead of by the user. Zero dependencies. Run: node test/ui-wiring.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let n = 0;

// 1. Every literal gotoView('x') points at a real nav view (data-view="x").
const views = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]));
assert.ok(views.size > 5, 'nav exposes a set of views'); n++;
const gotos = [...html.matchAll(/gotoView\((['"])([a-z0-9-]+)\1\)/gi)].map(m => m[2]);
assert.ok(gotos.length > 0, 'gotoView() is actually used');
for (const v of new Set(gotos)) assert.ok(views.has(v), `gotoView('${v}') targets an existing view`);
n++;

// 2. Every literal scrollToSection('id') points at an element that exists.
const secs = [...html.matchAll(/scrollToSection\((['"])([a-zA-Z0-9_-]+)\1\)/g)].map(m => m[2]);
for (const id of new Set(secs)) assert.ok(html.includes('id="' + id + '"'), `scrollToSection('${id}') target exists`);
n++;

// 3. scrollToSection is header-aware (regression guard: the old scrollIntoView cut targets off
//    under the sticky app bar).
assert.ok(/function headerOffset\(/.test(html), 'headerOffset() helper is present'); n++;
assert.ok(html.includes('getBoundingClientRect().top+window.scrollY-headerOffset()'),
  'scrollToSection subtracts the sticky-header height'); n++;
assert.ok(!html.includes("scrollIntoView({behavior:'smooth',block:'start'})"),
  'the old header-blind scrollIntoView is gone'); n++;

// 4. Switching views lands at the top of the new view.
assert.ok(/window\.scrollTo\(0,0\)/.test(html), 'nav view-switch scrolls to top'); n++;

// 5. The home/welcome page is reactive: hero, trip card, and KPIs navigate somewhere.
assert.ok(html.includes('id="view-welcome"'), 'the narrated welcome/home view exists'); n++;
assert.ok(/class="wel-num"[^>]*onclick="gotoView\('value'\)"/.test(html),
  'home hero (book value) navigates to Book Value'); n++;
assert.ok(/id="welTrip"[^>]*onclick="gotoView\('convention'\)"/.test(html),
  'home convention trip card navigates to the Convention tab'); n++;
assert.ok(/kpi-go[^]*?gotoView/.test(html), 'home summary KPIs are navigable (kpi-go + gotoView)'); n++;

// The home + thin-history views adapt to how much history the account has.
assert.ok(/DATA\.maturity/.test(html) && /function applyMaturityNotes\(/.test(html),
  'home and views branch on DATA.maturity'); n++;
assert.ok(html.includes('id="projMaturityNote"') && html.includes('id="retMaturityNote"'),
  'projections + retention have maturity-caveat elements'); n++;
assert.ok(html.includes('id="welHlabel"') && html.includes('id="welMoneyLab"'),
  'home hero label + section label are dynamic (new vs established framing)'); n++;

// Developer mode has no header button — it's reachable only via the command palette.
assert.ok(!/id="devLock"/.test(html), 'no developer lock button in the header'); n++;
assert.ok(/Developer mode[\s\S]*?run:devLockClick/.test(html), 'developer mode is a command-palette action'); n++;

// Charts inset their plot area so the hover-only download button never covers a data point.
assert.ok(/Chart\.defaults\.layout\.padding=\{[^}]*right:34/.test(html),
  'charts reserve a right gutter so the download button never collides with the last point'); n++;

// Dev bug reports carry the exact commit the reporter's server is running on.
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
assert.ok(/GIT_VERSION/.test(server) && /rev-parse/.test(server), 'server computes its running git commit'); n++;
assert.ok(/if \(o\.dev\) message \+=/.test(server), 'dev reports are stamped with the running commit server-side'); n++;
assert.ok(/dev:_devUnlocked/.test(html), 'client flags dev submissions so the server can stamp the commit'); n++;

// The Book & Clients overview tile does not show the (confusing) households sub-count.
assert.ok(!/\+' households'/.test(html), 'Clients hub tile has no households sub-count'); n++;

// Income-over-time chart: hovering a period shows all series (new business, residual, net) together.
assert.ok(/opts\.interaction=\{mode:'index'/.test(html), 'overview income chart uses an index (all-series) tooltip'); n++;

// Home "Money on the table" blurbs never stop mid-word (was a raw .slice(0,118): "These cli").
{
  const src = html.match(/function shortBlurb\([\s\S]*?\n\}?[^\n]*\n/);
  assert.ok(src, 'shortBlurb() helper exists'); n++;
  const fn = new Function(html.match(/function shortBlurb[\s\S]*?…'; \}/)[0] + '; return shortBlurb;')();
  const long = 'A small whole-life or final-expense policy rounds out the household and books upfront commission plus trail. These clients already trust you, so the ask is easy and the policy sticks for years to come.';
  const out = fn(long);
  assert.ok(out.length <= 121, 'blurb is short'); n++;
  assert.ok(/[.…]$/.test(out) && !/\bcli$/.test(out), 'blurb ends on a sentence or an ellipsis: ' + out); n++;
  assert.strictEqual(fn('Short one.'), 'Short one.'); n++;
  assert.ok(!/\.slice\(0,118\)/.test(html), 'old mid-word slice is gone'); n++;
}

console.log(`ui-wiring: ${n} checks passed`);
