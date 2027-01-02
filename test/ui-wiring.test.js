'use strict';
// Static checks over index.html so broken click targets / scroll regressions get caught here
// instead of by the user. Zero dependencies. Run: node test/ui-wiring.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
globalThis.prodWords = s => s || '';   // a plan's name as people say it is checked in prodnames.test.js; here it is passed on as it is

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts use CRLF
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
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts use CRLF
assert.ok(/GIT_VERSION/.test(server) && /rev-parse/.test(server), 'server computes its running git commit'); n++;
assert.ok(/if \(o\.dev && devAvailable\(\) && process\.env\.DEV_UNLOCKED === '1'\) message \+=/.test(server), 'dev reports (from an unlocked server only) are stamped with the running commit server-side'); n++;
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

// Every view has a URL (#/policies, #/client/<name>): refresh keeps your place, Back/Forward walk the views.
{
  const src = html.match(/function parseRoute\(h\)\{[\s\S]*?\n\}/);
  assert.ok(src, 'parseRoute() exists'); n++;
  const parseRoute = new Function(src[0] + '; return parseRoute;')();
  assert.deepStrictEqual(parseRoute(''), { view: 'welcome', arg: null }, 'no hash = Home'); n++;
  assert.deepStrictEqual(parseRoute('#/'), { view: 'welcome', arg: null }); n++;
  assert.deepStrictEqual(parseRoute('#/policies'), { view: 'policies', arg: null }); n++;
  assert.deepStrictEqual(parseRoute('#/cat-book'), { view: 'cat-book', arg: null }, 'hub views route too'); n++;
  assert.deepStrictEqual(parseRoute('#/client/Doe%2C%20Jane'), { view: 'client', arg: 'Doe, Jane' }, 'client names decode'); n++;
  assert.deepStrictEqual(parseRoute('#/client/%E0%A4%A'), { view: 'client', arg: '%E0%A4%A' }, 'a malformed escape does not throw'); n++;
  assert.strictEqual(parseRoute('#section-3'), null, 'in-page anchors are not routes'); n++;
  assert.ok(/a\.onclick=\(\)=>\{[\s\S]*?setRoute\('#\/'\+v\);\s*\};\}\);/.test(html), 'every nav view switch records its route'); n++;
  assert.ok(/setRoute\('#\/client\/'\+encodeURIComponent\(c\.client\)\)/.test(html), 'client detail records its route'); n++;
  assert.ok(/window\.addEventListener\('popstate',applyRoute\)/.test(html), 'Back/Forward re-route'); n++;
  assert.ok(/loadData\(\)\.then\(\(\)=>\{applyRoute\(\);/.test(html), 'the address is honored on first load'); n++;
  assert.ok(/replaceState'\:'pushState'|tour\?'replaceState':'pushState'/.test(html), 'the guided tour does not leave a Back trail'); n++;
}

// Policies + Clients: CSV of exactly the rows shown, a real empty state, and "/" to search.
{
  const cell = new Function(html.match(/function csvCell\(v\)\{[\s\S]*?\n\}/)[0] + '; return csvCell;')();
  const toCsv = new Function(html.match(/function csvCell\(v\)\{[\s\S]*?\n\}/)[0] + html.match(/function toCsv\(.*\n/)[0] + '; return toCsv;')();
  assert.strictEqual(cell('Doe, Jane'), '"Doe, Jane"', 'commas are quoted'); n++;
  assert.strictEqual(cell('5" plan'), '"5"" plan"', 'quotes are doubled'); n++;
  assert.strictEqual(cell('a\nb'), '"a\nb"', 'newlines are quoted'); n++;
  assert.strictEqual(cell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"', 'formula-looking text is neutralized'); n++;
  assert.strictEqual(cell('@SUM(A1)'), "'@SUM(A1)"); n++;
  assert.strictEqual(cell(-1234.5), '-1234.5', 'numbers stay numbers (negative is not a formula)'); n++;
  assert.strictEqual(cell(null), ''); n++;
  assert.strictEqual(toCsv(['A', 'B'], [['x', 1], ['y, z', 2.5]]), 'A,B\r\nx,1\r\n"y, z",2.5\r\n'); n++;
  for (const w of ['pol', 'cli']) {
    assert.ok(html.includes(`onclick="exportTableCsv('${w}')"`), `${w} table has a CSV button`); n++;
    assert.ok(html.includes(`exportTableCsv('${w}')}`), `${w} CSV is in the command palette`); n++;
  }
  assert.ok(/filteredPolicies\(\)\.map/.test(html) && /filteredClients\(\)\.map/.test(html),
    'CSV uses the same filtered rows as the table (not just the visible page)'); n++;
  assert.ok(/const rows=filteredPolicies\(\);/.test(html) && /const rows=filteredClients\(\)/.test(html), 'tables render from the shared filters'); n++;
  assert.ok((html.match(/emptyRowHtml\(/g) || []).length >= 3, 'both tables show an empty state with a way back'); n++;
  // "/" and Ctrl+F (hotkeys.js, the same file as HiStak's) focus the page's search box (test/keys.test.js presses them)
  assert.ok(require('../hotkeys.js').keyAction({ key: '/' }, false) === 'search' && /Hotkeys\.init\(\{ refresh: refreshData, search: pageSearch/.test(html) &&
    /function pageSearch\(\)\{\s*const box=document\.querySelector\('\.view\.active input\.searchbox'\)/.test(html), '"/" focuses the page search'); n++;
  const kt = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/lostak/roost/MainActivity.kt'), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts use CRLF
  assert.ok(/endsWith\("\.csv"\) -> "text\/csv"/.test(kt), 'Android saves CSV downloads as text/csv'); n++;
}

// Phone apps: a chip says where the data came from ("Synced from desktop · 154 statements · just now").
// The phone runtime publishes window.RoostSource (see test/phone-sync.test.js); without it the chip stays hidden.
{
  const src = html.match(/function relTime\(iso,now\)\{[\s\S]*?\n\}\nfunction sourceText\(s,now\)\{[\s\S]*?\n\}\n/);
  assert.ok(src, 'relTime() + sourceText() exist'); n++;
  const sourceText = new Function(src[0] + '; return sourceText;')();
  const NOW = Date.parse('2026-12-11T18:00:00Z'), ago = min => new Date(NOW - min * 60000).toISOString();
  const t = s => (sourceText(s, NOW) || {}).text;
  assert.strictEqual(t({ state: 'ok', from: 'desktop', count: 154, at: ago(0.2) }), 'Synced from desktop · 154 statements · just now'); n++;
  assert.strictEqual(t({ state: 'ok', from: 'desktop', count: 1, at: ago(5) }), 'Synced from desktop · 1 statement · 5 min ago', 'singular + minutes'); n++;
  assert.strictEqual(t({ state: 'ok', from: 'drive', count: 1540, at: ago(180) }), 'Synced from Google Drive · 1,540 statements · 3 h ago', 'Roost Mobile on claude.ai'); n++;
  assert.strictEqual(t({ state: 'fallback', from: 'file', count: 154, at: ago(0), made: ago(60 * 24) }),
    'Desktop not reachable, using last file · 154 statements · file from yesterday'); n++;
  assert.strictEqual(t({ state: 'unreachable', count: 154, at: ago(120) }), 'Desktop not reachable · last sync 2 h ago · 154 statements'); n++;
  assert.strictEqual(t({ state: 'unreachable', count: 0, at: null }), 'Desktop not reachable · nothing synced yet'); n++;
  assert.strictEqual(t({ state: 'error', count: 154, at: ago(60 * 24 * 3) }), 'Sync didn’t finish · last sync 3 days ago · 154 statements'); n++;
  assert.strictEqual(t({ state: 'syncing', from: 'desktop' }), 'Syncing from desktop…'); n++;
  assert.strictEqual(t({ state: 'local', count: 12 }), '12 statements on this device', 'PDFs added on the phone only'); n++;
  assert.ok(/^Synced from desktop · 3 statements · [A-Z][a-z]{2} \d+$/.test(t({ state: 'ok', from: 'desktop', count: 3, at: ago(60 * 24 * 30) })), 'old syncs show a date'); n++;
  assert.strictEqual(t({ state: 'ok', from: 'desktop', count: 3, at: new Date(NOW - 5 * 60000).toISOString(), waiting: true }), 'Your changes go to the desktop when it answers \u00b7 synced 5 min ago', 'something logged on the phone is waiting'); n++;
  assert.ok(/^Desktop not reachable \u00b7 your changes are kept here/.test(t({ state: 'unreachable', count: 3, waiting: true })), 'and with the desktop away'); n++;
  for (const s of [undefined, null, {}, { state: 'nonsense' }, { state: 'local', count: 0 }]) { assert.strictEqual(sourceText(s, NOW), null, 'no chip for ' + JSON.stringify(s)); n++; }
  assert.deepStrictEqual(Object.fromEntries(['ok', 'fallback', 'unreachable', 'error', 'syncing'].map(st => [st, sourceText({ state: st, count: 1 }, NOW).tone])),
    { ok: 'ok', fallback: 'warn', unreachable: 'warn', error: 'bad', syncing: 'busy' }, 'each state has a tone'); n++;
  assert.ok(/<button type="button" id="srcChip" class="srcchip" hidden /.test(html), 'chip starts hidden (desktop/web never show it)'); n++;
  assert.ok(/\.srcchip\[hidden\]\{display:none\}/.test(html), 'hidden wins over the chip\'s display:inline-flex'); n++;
  assert.ok(/const s=window\.RoostSource, r=sourceText\(s,Date\.now\(\)\);\s*if\(!r\)\{el\.hidden=true;return;\}/.test(html), 'no RoostSource = chip hidden'); n++;
  assert.ok(/window\.addEventListener\('roost:source',renderSourceChip\)/.test(html) && /renderHolderSel\(d\);\s*renderSourceChip\(\);/.test(html),
    'chip re-renders on roost:source and on every render()'); n++;
  assert.ok(/onclick="openSourceDetails\(\)"/.test(html) && /new CustomEvent\('roost:source-open'\)/.test(html), 'tapping the chip asks for sync details'); n++;
}

// Phone-file messages on the desktop name the phone's Sync button without a label that differs between the
// Android app ("Sync from desktop") and Roost Mobile on claude.ai ("Sync from laptop").
{
  assert.ok(!html.includes('Sync from laptop'), 'desktop phone-sync messages don\'t name a "Sync from laptop" button'); n++;
  assert.strictEqual((html.match(/tap &#8645; Sync &rarr; pick/g) || []).length, 3, 'all three phone-file messages say "tap ⇅ Sync → pick"'); n++;
  // The Android page gets its Tailscale wording from android-wording.js, applied before anything is written.
  const bw = fs.readFileSync(path.join(__dirname, '..', 'android', 'scripts', 'build-web.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(/require\("\.\/android-wording\.js"\)/.test(bw) && /let html = applyAndroidWording\(fs\.readFileSync\(tmp/.test(bw),
    'android/scripts/build-web.js applies the Android wording to the Roost Mobile build'); n++;
}

// "What changed" (month over month) lives on Overview, renders with the rest, and is reachable from the digest.
{
  const ov = html.slice(html.indexOf('id="view-overview"'), html.indexOf('id="view-newbusiness"'));
  assert.ok(/id="changesCard"/.test(ov), 'the What changed card sits on the Overview'); n++;
  for (const id of ['chgMonth', 'chgPrev', 'chgNext', 'chgLede', 'chgBridge', 'chgLists'])
    assert.ok(ov.includes(`id="${id}"`), `What changed has #${id}`);
  n++;
  assert.ok(/renderDigest\(\);\s*renderChanges\(\);/.test(html), 'render() fills the What changed card'); n++;
  assert.ok(/function renderChanges\(key\)/.test(html) && /DATA\.changes/.test(html), 'renderChanges reads DATA.changes'); n++;
  { const dg = /function renderDigest\(\)\{[\s\S]*?\n\}/.exec(html)[0]; assert.ok(!/openChanges|cm\.net/.test(dg) && /onclick="ovWindow\(\);return false;">See who to call/.test(dg), 'the month is left to What changed right under the digest, which links to the calls instead'); n++; }
  assert.ok(/getElementById\('chgPrev'\)\.addEventListener\('click'/.test(html) && /getElementById\('chgNext'\)\.addEventListener\('click'/.test(html)
    && /getElementById\('chgMonth'\)\.addEventListener\('change'/.test(html), 'month picker and arrows are wired'); n++;
  assert.ok(/a\.chg-cli'\);\s*if\(a\)\{ e\.preventDefault\(\); openClient\([^;]*,null,'overview'\)/.test(html), 'client names in What changed open the client'); n++;
}

// Home has a one-line "What changed" headline, and the card has its own address (#/changes, #/changes/2026-10).
{
  const fmt0 = v => (v = Number(v), (v < 0 && Math.round(Math.abs(v)) >= 1 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 }));
  const src = html.match(/function chgHeadline\(m\)\{[\s\S]*?\n\}/);
  assert.ok(src, 'chgHeadline() exists'); n++;
  const H = new Function('fmt0', src[0] + '; return chgHeadline;')(fmt0);
  const parts = (a, r, c, b) => [{ key: 'advances', cur: 0, prev: 0, delta: a }, { key: 'residual', cur: 0, prev: 0, delta: r },
    { key: 'chargebacks', cur: 0, prev: 0, delta: c }, { key: 'bonus', cur: b > 0 ? b : 0, prev: b < 0 ? -b : 0, delta: b || 0 }];
  const M = o => Object.assign({ key: '2026-10', prev_key: '2026-09', label: 'Oct 2026', prev_label: 'Sep 2026', partial: false,
    apps: 0, prev_apps: 0, apps_by_family: [], chargeback_count: 0, residual: {} }, o);
  // the example from the request: up on new MA apps, with a clawback worth knowing about
  assert.strictEqual(H(M({ delta: 412, parts: parts(560, 2, -150, 0), apps: 3, prev_apps: 1, apps_by_family: [{ family: 'Medicare Advantage', count: 3 }], chargeback_count: 1 })).text,
    'October pay up $412 vs September: 3 new MA apps, 1 chargeback'); n++;
  assert.strictEqual(H(M({ delta: 900, parts: parts(900, 0, 0, 0), apps: 5, prev_apps: 2,
    apps_by_family: [{ family: 'Med Supp', count: 3 }, { family: 'Medicare Advantage', count: 1 }, { family: 'Annuity', count: 1 }] })).text,
    'October pay up $900 vs September: 5 new apps (3 Med Supp, 1 MA)', 'mixed lines: total, then the top two'); n++;
  assert.strictEqual(H(M({ delta: -1200, parts: parts(-1000, -50, -150, 0), apps: 2, prev_apps: 6, chargeback_count: 1, residual: { missing_count: 2 } })).text,
    'October pay down $1,200 vs September: 2 new apps, down from 6, 1 chargeback, 2 residuals stopped paying', 'down: fewer apps first, then clawbacks and quiet residuals'); n++;
  assert.strictEqual(H(M({ delta: -300, parts: parts(-300, 0, 0, 0), apps: 4, prev_apps: 3 })).text,
    'October pay down $300 vs September: new business down $300', 'more apps but less money: say the dollars, not the count'); n++;
  assert.strictEqual(H(M({ delta: 600, parts: parts(0, 50, 550, 0), residual: { started_count: 2 } })).text,
    'October pay up $600 vs September: no chargebacks, 2 residuals started paying', 'fewer clawbacks drove it'); n++;
  assert.strictEqual(H(M({ delta: -2000, parts: parts(0, 0, 0, -2000), residual: { started_count: 3 } })).text,
    'October pay down $2,000 vs September: no bonus ($2,000 in September)', 'a bonus that did not repeat; residual that started paying is not a reason pay fell'); n++;
  assert.strictEqual(H(M({ delta: 0.4, parts: parts(0, 0, 0, 0) })).text, 'October pay about the same as September'); n++;
  assert.strictEqual(H(M({ partial: true, delta: 250, parts: parts(250, 0, 0, 0), apps: 1, prev_apps: 0, apps_by_family: [{ family: 'Life / Final Expense', count: 1 }] })).text,
    'October so far: pay up $250 vs the same point in September: 1 new life app', 'a month still filling in says so'); n++;
  assert.strictEqual(H(M({ key: '2027-01', prev_key: '2026-12', delta: 10, parts: parts(10, 0, 0, 0), apps: 9, prev_apps: 1, apps_by_family: [{ family: 'Other', count: 9 }] })).text,
    'January pay up $10 vs December: 9 new apps', 'unknown product lines: just the count'); n++;
  assert.ok(H(M({ delta: 50, parts: parts(10, 10, 10, 10), apps: 2, prev_apps: 1, chargeback_count: 1, residual: { started_count: 1, missing_count: 1 } })).facts.length <= 3, 'never more than three reasons'); n++;
  assert.strictEqual(H(null), null); n++;

  const home = html.slice(html.indexOf('id="view-welcome"'), html.indexOf('<!-- CATEGORY HUBS'));
  assert.ok(/<a class="wel-change" id="welChange" href="#\/changes" hidden>/.test(home), 'Home has the headline link, hidden until there is a month to compare'); n++;
  assert.ok(/renderWelcome\(\);\s*renderHomeChange\(\);/.test(html), 'render() fills the Home headline'); n++;
  assert.ok(/a\.onclick=e=>\{ e\.preventDefault\(\); openChanges\(m\.key\); \};/.test(html), 'the Home headline opens What changed at its month'); n++;
  assert.ok(/else if\(r\.view==='changes'\) openChanges\(r\.arg\);/.test(html), '#/changes[/month] is a route'); n++;
  assert.ok(/function openChanges\(key\)\{[\s\S]*?gotoView\('overview'\)[\s\S]*?setRoute\(chgRoute\(_chgKey\)\)[\s\S]*?scrollToSection\('changesCard'\)/.test(html),
    'openChanges shows Overview, records the address, and scrolls to the card'); n++;
  assert.ok(/history\.replaceState\(null,'',chgRoute\(_chgKey\)\)/.test(html), 'stepping months updates the address in place (no Back trail)'); n++;
  assert.ok(/label:'What changed this month'[^}]*run:\(\)=>openChanges\(\)/.test(html), 'What changed is in the command palette'); n++;
  const route = new Function('DATA', html.match(/function chgRoute\(key\)\{.*\}/)[0] + '; return chgRoute;');
  const r = route({ changes: { default_key: '2026-10' } });
  assert.strictEqual(r('2026-10'), '#/changes', 'the latest finished month has the short address'); n++;
  assert.strictEqual(r('2026-08'), '#/changes/2026-08', 'other months carry their key'); n++;
  const parseRoute = new Function(html.match(/function parseRoute\(h\)\{[\s\S]*?\n\}/)[0] + '; return parseRoute;')();
  assert.deepStrictEqual(parseRoute('#/changes/2026-08'), { view: 'changes', arg: '2026-08' }); n++;
}

// Retention: a call list of upcoming policy anniversaries (30/60/90 days, CSV), flagged on Home.
{
  const fn = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const annRows = new Function(fn('annRows') + '; return annRows;')();
  const ordinal = new Function(html.match(/function ordinal\(n\)\{.*\}/)[0] + '; return ordinal;')();
  const isoToday = new Function(html.match(/function isoToday\(now\)\{.*\}/)[0] + '; return isoToday;')();
  const A = { list: [{ policy: 'A', date: '2026-12-10' }, { policy: 'B', date: '2026-12-12' }, { policy: 'C', date: '2027-01-11' }, { policy: 'D', date: '2027-02-10' }] };
  const got = annRows(A, 30, '2026-12-12');
  assert.deepStrictEqual(got.map(x => x.policy + ':' + x.days_away), ['B:0', 'C:30'], 'today through 30 days out; past dates drop off'); n++;
  assert.strictEqual(annRows(A, 60, '2026-12-12').length, 3, '60 days'); n++;
  assert.deepStrictEqual(annRows(null, 60, '2026-12-12'), [], 'no data, no rows'); n++;
  assert.strictEqual(A.list[0].days_away, undefined, 'annRows does not modify the summary'); n++;
  assert.deepStrictEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st']); n++;
  assert.strictEqual(isoToday(new Date(2026, 11, 12, 23, 30)), '2026-12-12', 'today is the local date, not UTC'); n++;

  const ret = html.slice(html.indexOf('id="view-retention"'), html.indexOf('id="view-value"'));
  for (const id of ['annCard', 'annDays', 'annCsvBtn', 'annFams', 'annTable']) { assert.ok(ret.includes(`id="${id}"`), `Retention has #${id}`); n++; }
  assert.ok(/segPick\('#annDays','d',v=>\{ ANN_DAYS=Number\(v\)\|\|60; renderAnniversaries\(\); \}\)/.test(html), '30/60/90 days re-renders the list'); n++;
  assert.ok(/onclick="exportAnnCsv\(\)"/.test(html) && /function exportAnnCsv\(\)\{[\s\S]*?annRows\(A,ANN_DAYS,isoToday\(\)\)[\s\S]*?saveTextFile\(/.test(html), 'CSV is the rows shown'); n++;
  assert.ok(/a\.ann-cli[\s\S]*?gotoView\('clients'\); openClient\(/.test(html), 'client names open the client'); n++;
  assert.ok(/function renderRetention\(\)\{[\s\S]*?renderAnniversaries\(\);/.test(html), 'renderRetention fills the list'); n++;
  assert.ok(/annRows\(DATA\.retention&&DATA\.retention\.anniversaries,30,isoToday\(\)\)/.test(html) && /view:'retention', sec:'annCard'/.test(html),
    'Home flags the next 30 days and jumps to the list'); n++;
  assert.ok(/onclick="gotoView\('\$\{c\.view\}'\)\$\{c\.sec\?`;scrollToSection\('\$\{c\.sec\}'\)`:''\}"/.test(html), 'Home cards can land on a section'); n++;

  // Old statements: the list starts at the newest statement, so anniversaries since then stay on it.
  const annStale = new Function(fn('annStale') + '; return annStale;')();
  const S = { as_of: '2026-11-18', list: [{ policy: 'P', date: '2026-11-17' }, { policy: 'Q', date: '2026-11-19' }, { policy: 'R', date: '2026-12-20' }] };
  assert.deepStrictEqual(annRows(S, 30, '2026-12-12').map(x => x.policy + ':' + x.days_away), ['Q:-23', 'R:8'], 'stale: from the newest statement on, gone-by ones first'); n++;
  assert.strictEqual(annStale(S, '2026-12-12'), 24, 'stale: days since the newest statement'); n++;
  assert.deepStrictEqual(annRows(Object.assign({}, S, { as_of: '2026-12-01' }), 30, '2026-12-12').map(x => x.policy), ['R'], 'three weeks or less: from today'); n++;
  assert.strictEqual(annStale(Object.assign({}, S, { as_of: '2026-12-01' }), '2026-12-12'), 0, 'not stale'); n++;
  assert.ok(ret.includes('id="annStale"') && /function renderAnniversaries\(\)\{[\s\S]*?annStale\(A,today\)[\s\S]*?Your newest statement is from/.test(html), 'the card says where the list starts'); n++;
  assert.ok(/tr\$\{r\.days_away<0\?' class="ann-past"'/.test(html), 'gone-by rows are marked'); n++;
  assert.ok(/past\?'to call about':'in the next 30 days'/.test(html), 'Home says when some went by'); n++;
}

// Month summary: a month's pay for the books (each statement, by carrier, year to date), print + CSV.
{
  const views = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]));
  assert.ok(views.has('month') && html.includes('id="view-month"'), 'Month Summary is a view'); n++;
  const mon = html.slice(html.indexOf('id="view-month"'), html.indexOf('id="view-taxes"'));
  for (const id of ['monPrev', 'monMonth', 'monNext', 'monPrintBtn', 'monCsvBtn', 'monNote', 'monKpis', 'monSumTable', 'monCarTable', 'monStmtTable', 'monFoot', 'monPrintTitle']) {
    assert.ok(mon.includes(`id="${id}"`), `Month Summary has #${id}`); n++; }
  assert.ok(/\['\w+',\(\)=>renderTaxes\(\)\],\n  \['\w+',\(\)=>renderMonthSummary\(\)\],/.test(html), 'render() fills the month summary'); n++;
  assert.ok(/else if\(r\.view==='month'\) openMonth\(r\.arg\);/.test(html), '#/month/2026-10 opens that month'); n++;
  assert.ok(/onclick="printMonth\(\)"/.test(html) && /function printMonth\(\)\{[\s\S]*?classList\.add\('print-month'\)[\s\S]*?window\.print\(\)/.test(html), 'Print / PDF prints the summary'); n++;
  assert.ok(/@media print\{[\s\S]*?body\.print-month \.appbar[\s\S]*?\.view:not\(#view-month\)/.test(html), 'printing hides everything but the summary'); n++;
  assert.ok(/onclick="exportMonthCsv\(\)"/.test(html) && /function exportMonthCsv\(\)\{[\s\S]*?monthCsvRows\(m\)[\s\S]*?saveTextFile\(/.test(html), 'CSV of the month'); n++;
  assert.ok(html.includes('id="chgSumLink"') && /sum\.onclick=e=>\{ e\.preventDefault\(\); openMonth\(m\.key\); \}/.test(html), 'What changed links to the same month\'s summary'); n++;
  assert.ok(/gotoView\('month'\)" role="button"/.test(html), 'Money overview has a Month Summary card'); n++;

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const ctx = new Function('MONTHS', 'DATA', [fnSrc('monDefaultKey'), fnSrc('monMonths'), fnSrc('monRoute'), fnSrc('monYtdLabel'),
    html.match(/function monNoPay\(r\)\{[\s\S]*?\n\}/)[0], fnSrc('monthCsvRows')].join('\n')
    + '; return { monDefaultKey, monRoute, monYtdLabel, monthCsvRows };');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const z = { advances: 0, residual: 0, bonus: 0, chargebacks: 0, other: 0, net: 0 };
  const m = k => ({ key: k, year: +k.slice(0, 4), label: k, partial: false, statement_count: 1, totals: z, by_carrier: [],
    statements: [{ date: k + '-03', counted: true, paid: true, holder: '', ...z }, { date: k + '-10', counted: false, paid: false, no_pay_reason: 'below_minimum', holder: '', ...z }],
    ytd: { ...z, statements: 1, from_key: k.slice(0, 4) + '-01' } });
  const DATA = { ledger: { months: [m('2026-09'), m('2026-10'), Object.assign(m('2026-11'), { partial: true })] } };
  const M = ctx(MONTHS, DATA);
  assert.strictEqual(M.monDefaultKey(), '2026-10', 'opens on the latest finished month'); n++;
  assert.strictEqual(M.monRoute('2026-10'), '#/month', 'the default month has the short address'); n++;
  assert.strictEqual(M.monRoute('2026-09'), '#/month/2026-09', 'other months have their own address'); n++;
  assert.strictEqual(M.monYtdLabel(DATA.ledger.months[1]), 'Jan&ndash;Oct 2026', 'year-to-date label'); n++;
  const rows = M.monthCsvRows(DATA.ledger.months[1]);
  assert.deepStrictEqual(rows.map(r => r[0]), ['Statement', 'Statement', 'Month total', 'Year to date'], 'CSV: statements, month total, year to date'); n++;
  assert.ok(/under the payout minimum/.test(rows[1][8]) && /not counted/.test(rows[1][8]), 'CSV: a no-pay statement says why'); n++;
  assert.ok(rows.every(r => r.length === 9), 'CSV: every row has every column'); n++;
}

// Carrier check: per carrier, what should have been paid vs what was, with links to the clients.
{
  const views = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]));
  assert.ok(views.has('check') && html.includes('id="view-check"'), 'Carrier Check is a view'); n++;
  const chk = html.slice(html.indexOf('id="view-check"'), html.indexOf('<!-- CLIENTS -->'));
  for (const id of ['chkKind', 'chkCsvBtn', 'chkNote', 'chkKpis', 'chkCarriers', 'chkFoot']) { assert.ok(chk.includes(`id="${id}"`), `Carrier Check has #${id}`); n++; }
  assert.ok(/\['\w+',\(\)=>renderMonthSummary\(\)\],\n  \['\w+',\(\)=>renderCheck\(\)\],/.test(html), 'render() fills the carrier check'); n++;
  assert.ok(/else if\(r\.view==='check'\) openCheck\(r\.arg\);/.test(html), '#/check/<carrier> opens that carrier'); n++;
  assert.ok(/segPick\('#chkKind','k',v=>\{ _chkKind=v\|\|'all'; renderCheck\(\); \}\)/.test(html), 'the kind filter re-renders'); n++;
  assert.ok(/onclick="exportCheckCsv\(\)"/.test(html) && /function exportCheckCsv\(\)\{[\s\S]*?checkCsvRows\(rows\)[\s\S]*?saveTextFile\(/.test(html), 'CSV of the rows shown'); n++;
  assert.ok(/a\.chk-cli'\);\s*if\(cli\)\{ e\.preventDefault\(\); openClient\([^;]*,null,'check'\)/.test(html), 'client names open the client, one Back step from the check'); n++;
  assert.ok(/a\.chk-pol[\s\S]*?gotoView\('policies'\)[\s\S]*?q\.value=pol\.dataset\.policy/.test(html), 'policies without a client page open Policies searched to that policy'); n++;
  assert.ok(/const ck=chkHome\(DATA\.carrier_check\);\s*if\(ck\) cards\.push\(\{t:ck\.t, d:ck\.d, view:'check'/.test(html), 'Home flags it under Money on the table'); n++;
  assert.ok(/gotoView\('check'\)" role="button"/.test(html), 'Money overview has a Carrier Check card'); n++;
  assert.ok(/\n  check:\['[^']+','[^']+'\]/.test(html), 'Carrier check is in the command palette'); n++;
  assert.ok(/href="#\/check" onclick="gotoView\('check'\);return false">Carrier check<\/a>/.test(html), 'Audit points to the carrier check'); n++;

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const fmt0 = v => '$' + Math.round(v).toLocaleString('en-US');
  const ctx = new Function('fmt0', [html.match(/const CHK_KIND=\{.*\};/)[0], fnSrc('chkRows'), one('chkRoute'), one('chkSlug'), one('chkPlural'), fnSrc('chkHome'), fnSrc('checkCsvRows')].join('\n')
    + '; return { chkRows, chkRoute, chkSlug, chkHome, checkCsvRows };');
  const M = ctx(fmt0);
  const it = (kind, policy, expected, paid) => ({ kind, policy, client: 'C ' + policy, expected, paid, gap: expected - paid, why: 'w' });
  const C = { as_of: '2026-11-18', total: { gap: 160, count: 4 }, carriers: [
    { carrier: 'Humana', batch: true, kinds: { missed: 2 }, items: [it('missed', 'H1', 40, 0), it('missed', 'H2', 40, 0)] },
    { carrier: 'Aetna', batch: false, kinds: { short: 1, rate: 1 }, items: [it('short', 'A1', 30, 10), it('rate', 'A2', 50, 10)] },
  ] };
  assert.deepStrictEqual(M.chkRows(C, 'all').map(c => c.carrier + ':' + c.gap), ['Humana:80', 'Aetna:60'], 'all carriers, biggest gap first'); n++;
  assert.deepStrictEqual(M.chkRows(C, 'short').map(c => c.carrier + ':' + c.count + ':' + c.gap), ['Aetna:2:60'], '"Paid less" takes rate cuts too; totals follow the filter'); n++;
  assert.deepStrictEqual(M.chkRows(C, 'not_started'), [], 'a kind with nothing in it'); n++;
  assert.deepStrictEqual(M.chkRows(null, 'all'), [], 'no data, no rows'); n++;
  assert.strictEqual(C.carriers[1].items.length, 2, 'chkRows does not modify the summary'); n++;
  assert.strictEqual(M.chkRoute('Mutual of Omaha'), '#/check/Mutual%20of%20Omaha', 'each carrier has an address'); n++;
  assert.strictEqual(M.chkRoute(), '#/check', 'the list has a short address'); n++;
  assert.strictEqual(M.chkSlug('Mutual of Omaha'), 'chk-mutual-of-omaha', 'card ids are safe'); n++;
  const h = M.chkHome(C);
  assert.ok(h.t === '$160 to check with 2 carriers' && /Humana: 2 residuals didn.t come in at once/.test(h.d), 'Home: the total, and a late carrier payment first: ' + JSON.stringify(h)); n++;
  assert.ok(/^Aetna: 2 policies paid less/.test(M.chkHome({ total: { gap: 60 }, carriers: [C.carriers[1]] }).d), 'Home: one carrier, by name'); n++;
  assert.strictEqual(M.chkHome({ carriers: [] }), null, 'Home: nothing to check, no card'); n++;
  const rows = M.checkCsvRows(M.chkRows(C, 'all'));
  assert.strictEqual(rows.length, 4, 'CSV: one row per policy'); n++;
  assert.ok(rows.every(r => r.length === 12) && rows[0][0] === 'Humana' && rows[0][5] === 'Missed', 'CSV: carrier, plain-English kind, every column'); n++;
}

// Client search: one tap on Search (Ctrl K on desktop) finds a client by name, policy number, carrier or
// product, typos forgiven, with status and latest payment, and opens the client page.
{
  assert.ok(/<button class="cmdk-trigger" onclick="openCmdk\(\)"/.test(html), 'Search sits in the app bar on every view'); n++;
  assert.ok(/\.appbar\{position:sticky;top:0/.test(html), 'the app bar stays on screen, so Search is one tap away'); n++;
  assert.ok(/class="cmdk-x" onclick="closeCmdk\(\)"/.test(html) && /@media \(max-width:640px\)\{\n  \.cmdk-ov\{[\s\S]*?\.cmdk-x\{display:block\}/.test(html) && /class="cmdk-hint" data-touch="Tap a result to open it, or Cancel to close\."/.test(html), 'phone: full-width sheet with Cancel, and a hint that says what to tap'); n++;
  assert.ok(/id="cmdkInput" type="search" enterkeyhint="go"/.test(html), 'phone keyboard shows Go'); n++;
  assert.ok(/history\.pushState\(\{cmdk:1\}/.test(html) && /window\.addEventListener\('popstate',e=>\{\n  if\(_cmdkSwallow>0\)[\s\S]*?closeCmdk\(\); \}\n\},true\);/.test(html), 'Android Back closes the search instead of leaving the view'); n++;
  assert.ok(/function cmdkRun\(i\)\{[\s\S]*?closeCmdk\(\(\)=>\{/.test(html), 'picking a result drops the search history entry first, then goes'); n++;
  assert.ok(/function cmdkOpenClient\(name,policy\)\{\n  const was=_routing; _routing=true; try\{ gotoView\('clients'\); \} finally\{ _routing=was; \}\n  openClient\(name,policy\);/.test(html), 'a client result opens the client page, one Back step from where you were'); n++;
  assert.ok(/function openClient\(name,policy,from\)\{[\s\S]*?rememberClient\(c\.client\);[\s\S]*?class="hitrow"/.test(html), 'the client page marks the policy that matched, and remembers the client for next time'); n++;
  assert.ok(/cli=named\.length\?named:clientSearch\(list,q,8\)/.test(html), 'the palette shows the top 8 clients'); n++;
  assert.ok(!/\.slice\(0,300\)\.map\(c=>\(\{\s*type:'client'/.test(html), 'the old name-only client list is gone'); n++;

  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDateSrc = html.match(/function fmtDate\(iso\)\{[^\n]*\n[^\n]*\}/)[0];
  const S = new Function('localStorage', 'MONTHS', 'cmdkCommands', 'DATA', ['const askItems=()=>[],askTries=()=>[],telItems=()=>[],telMatches=()=>[],ywItems=()=>[],doItems=()=>[];', fmtDateSrc, one('srchWords'), fnSrc('srchDist'), fnSrc('srchWord'), one('srchBest'), one('srchLabel'),
    html.match(/let _srchIdx=null,_srchFor=null,_srchGoes=null;/)[0], fnSrc('srchIndex'), fnSrc('clientSearch'), fnSrc('cliState'), one('srchDate'),
    one('recentClients'), one('rememberClient'), one('cmdkClientItem'), fnSrc('cmdkResults')].join('\n')
    + '; return { srchWords, srchDist, srchWord, clientSearch, cliState, srchDate, recentClients, rememberClient, cmdkResults };');
  const pol = (policy, carrier, product, family) => ({ policy, carrier, product, family });
  const list = [
    { client: 'SAMPLE, ALICE', net: 900, policies: 2, active: 2, lapsed: 0, chargebacks: 0, carriers: ['Humana', 'Aetna'],
      detail: [pol('D1042', 'Humana', 'HUMANA MEDADVANTAGE PPO', 'Medicare Advantage'), pol('A-77 310', 'Aetna', 'AETNA MED SUPP PLAN G', 'Med Supp')] },
    { client: 'SAMPLE, BOB', net: 300, policies: 1, active: 0, lapsed: 1, chargebacks: -50, carriers: ['Wellcare'],
      detail: [pol('W5005', 'Wellcare', 'WELLCARE PDP VALUE', 'Part D (PDP)')] },
    { client: "O'NEIL, JOSÉ", net: 500, policies: 1, active: 0, lapsed: 1, chargebacks: 0, carriers: ['Mutual of Omaha'],
      detail: [pol('M1043', 'Mutual of Omaha', 'MUTUAL MED SUPP PLAN N', 'Med Supp')] },
    { client: 'EXAMPLE, CAROL', net: 700, policies: 1, active: 0, lapsed: 0, chargebacks: 0, carriers: ['Athene'],
      detail: [pol('ATH12345678', 'Athene', 'ATHENE PERF ELITE 10', 'Annuity')] },
  ];
  const cmds = [{ type: 'view', label: 'Taxes', view: 'taxes' }, { type: 'view', label: 'Clients', view: 'clients' }, { type: 'carrier', label: 'Humana' }, { type: 'action', label: 'Upload statements' }];
  const M = S(localStorage, MONTHS, () => cmds, { clients: { list } });
  const names = (q, k) => M.clientSearch(list, q, k).map(r => r.c.client);

  assert.deepStrictEqual(M.srchWords("O'Neil, José"), ['o', 'neil', 'jose'], 'words: lower case, accents and punctuation dropped'); n++;
  assert.strictEqual(M.srchDist('smaple', 'sample'), 1, 'two letters swapped is one typo'); n++;
  assert.strictEqual(M.srchDist('alic', 'alice'), 0, 'a word still being typed is no typo'); n++;
  assert.deepStrictEqual(names('sample'), ['SAMPLE, ALICE', 'SAMPLE, BOB'], 'by surname, the bigger client first'); n++;
  assert.deepStrictEqual(names('alice sample'), ['SAMPLE, ALICE'], 'first and last name in either order'); n++;
  assert.deepStrictEqual(names('smaple alcie'), ['SAMPLE, ALICE'], 'typos in both names'); n++;
  assert.deepStrictEqual(names('sam'), ['SAMPLE, ALICE', 'SAMPLE, BOB'], 'as you type'); n++;
  assert.deepStrictEqual(names('jose oneil'), ["O'NEIL, JOSÉ"], 'accents and apostrophes need not be typed'); n++;
  let r = M.clientSearch(list, 'd1042')[0];
  assert.ok(r.c.client === 'SAMPLE, ALICE' && r.by === 'policy' && r.pol.policy === 'D1042', 'by policy number, saying which policy'); n++;
  assert.deepStrictEqual(names('1042'), ['SAMPLE, ALICE'], 'the end of a policy number is enough'); n++;
  assert.deepStrictEqual(names('1043'), ["O'NEIL, JOSÉ"], 'a short number is not typo-matched to a neighbouring policy'); n++;
  assert.deepStrictEqual(names('a77310'), ['SAMPLE, ALICE'], 'policy numbers with dashes and spaces, typed without'); n++;
  assert.deepStrictEqual(names('ath12345679'), ['EXAMPLE, CAROL'], 'a long policy number with one wrong digit'); n++;
  r = M.clientSearch(list, 'wellcar')[0];
  assert.ok(r.c.client === 'SAMPLE, BOB' && r.by === 'carrier', 'by carrier'); n++;
  assert.deepStrictEqual(names('humaan'), ['SAMPLE, ALICE'], 'carrier with a typo'); n++;
  r = M.clientSearch(list, 'plan g')[0];
  assert.ok(r.c.client === 'SAMPLE, ALICE' && r.by === 'product' && r.pol.policy === 'A-77 310', 'by product, pointing at that policy'); n++;
  assert.deepStrictEqual(names('med supp'), ['SAMPLE, ALICE', "O'NEIL, JOSÉ"], 'by line of business'); n++;
  assert.deepStrictEqual(names('sample humana'), ['SAMPLE, ALICE'], 'name and carrier together: that client\'s plan with that carrier'); n++;
  assert.deepStrictEqual(names('sample athene'), [], 'every word has to match the same client'); n++;
  assert.deepStrictEqual(names('zzzz'), [], 'nothing close, nothing shown'); n++;
  assert.deepStrictEqual(names(''), [], 'empty search, no clients'); n++;
  assert.strictEqual(names('a', 2).length, 2, 'the result count is capped'); n++;
  assert.ok(M.clientSearch(list, 'sample').every(x => x.by === 'name' && !x.pol), 'a name match points at no single policy'); n++;

  assert.deepStrictEqual(M.cliState(list[0]), { t: 'Active', k: 'new' }, 'status: every policy active'); n++;
  assert.deepStrictEqual(M.cliState({ policies: 3, active: 1 }).t, '1 of 3 active', 'status: some active'); n++;
  assert.deepStrictEqual(M.cliState(list[1]).t, 'Charged back', 'status: lapsed with a clawback'); n++;
  assert.deepStrictEqual(M.cliState(list[2]).t, 'Lapsed', 'status: lapsed'); n++;
  { const line = new Function(fnSrc('cliPolLine') + '; return cliPolLine;')();
    assert.deepStrictEqual([line({ policies: 8, active: 4, lapsed: 0 }), line({ policies: 3, active: 2, lapsed: 1 })], ['4 active · 0 lapsed · 4 no residual', '2 active · 1 lapsed'], 'the parts under the Policies tile add up to it'); n++; }
  assert.deepStrictEqual(M.cliState(list[3]).t, 'No residual', 'status: paid up front (annuity)'); n++;
  assert.strictEqual(M.srchDate('2026-11-18', '2026-12-02'), 'Nov 18', 'latest payment this year: no year'); n++;
  assert.strictEqual(M.srchDate('2025-08-27', '2026-12-02'), 'Aug 27, 2025', 'an older one says the year'); n++;

  let res = M.cmdkResults('');
  assert.ok(res.every(x => x.type !== 'carrier') && !res.some(x => x.sec), 'empty search: views and actions, no headings before any client is opened'); n++;
  M.rememberClient('SAMPLE, BOB'); M.rememberClient('SAMPLE, ALICE'); M.rememberClient('SAMPLE, BOB'); M.rememberClient('GONE, NOW');
  res = M.cmdkResults('');
  assert.deepStrictEqual(res.slice(0, 4).map(x => x.sec || x.label), ['Recent clients', 'SAMPLE, BOB', 'SAMPLE, ALICE', 'Go to'], 'empty search: recently opened clients first, newest first, without repeats or clients no longer in the book'); n++;
  for (let i = 0; i < 8; i++) M.rememberClient('C' + i);
  assert.strictEqual(M.recentClients().length, 5, 'only the last 5 are kept'); n++;
  assert.deepStrictEqual(M.cmdkResults('sample').map(x => x.sec || x.label), ['Clients', 'SAMPLE, ALICE', 'SAMPLE, BOB'], 'a name: clients'); n++;
  assert.deepStrictEqual(M.cmdkResults('taxs').map(x => x.sec || x.label), ['Go to', 'Taxes'], 'a view, typo and all'); n++;
  assert.deepStrictEqual(M.cmdkResults('hum').map(x => x.sec || x.label), ['Go to', 'Humana', 'Clients', 'SAMPLE, ALICE'], 'a carrier name: the carrier first, then its clients'); n++;
}

// Client history on the client's page: every payment and status change, newest first.
{
  const cli = html.match(/<section class="view" id="view-client">[\s\S]*?<\/section>/)[0];
  for (const id of ['cliHistCard', 'cliHistLede', 'cliHistPols', 'cliHistNext', 'cliHist', 'cliHistCsvBtn'])
    { assert.ok(cli.includes(`id="${id}"`), `client page has #${id}`); n++; }
  assert.ok(/function openClient\(name,policy,from\)\{[\s\S]*?renderClientHistory\(c,null\);/.test(html), 'opening a client fills the history, all policies'); n++;
  assert.ok(/<tr data-pol="\$\{esc\(encodeURIComponent\(p\.policy\)\)\}"/.test(html), 'each policy row knows its policy'); n++;
  assert.ok(/closest\('#cliDetailTable tbody tr\[data-pol\]'\)[\s\S]*?_hist\.pol=_hist\.pol===p\?null:p; renderClientHistory\(\);[\s\S]*?scrollToSection\('cliHistCard'\)/.test(html), 'a policy row shows that policy\'s history (again: all of them)'); n++;
  assert.ok(/if\(t\.dataset\.cn==='check'\) openCheck\(t\.dataset\.carrier\)/.test(html), 'a flagged policy links to its carrier in Carrier check'); n++;
  assert.ok(/onclick="exportClientHistoryCsv\(\)"/.test(html) && /function exportClientHistoryCsv\(\)\{[\s\S]*?toCsv\(\['Date','Through','Policy'[\s\S]*?saveTextFile\(/.test(html), 'history downloads as CSV'); n++;

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const titleSrc = html.match(/const _ACR=\{[\s\S]*?\};/)[0] + html.match(/function esc\(s\)\{.*\}/)[0] + html.match(/function titleWords\(s\)\{[^\n]*\n[^\n]*\}\nfunction titleize\(s\)\{[^\n]*\}/)[0];
  const fmtSrc = html.match(/const _nf2 = .*\n/)[0] + html.match(/const fmt = n => .*\n/)[0] + html.match(/function fmtDate\(iso\)\{[^\n]*\n[^\n]*\}/)[0];
  const H = new Function('MONTHS', 'DATA', [titleSrc, fmtSrc, html.match(/const histPlain=.*\n/)[0], one('histDay'), one('histPolicy'), one('histPolLabel'),
    one('histChecks'), one('histFlagged'), fnSrc('histText')].join('\n') + '; return { histDay, histPolLabel, histText };');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const c = { client: 'SAMPLE, ALICE', detail: [
    { policy: 'A1', carrier: 'Aetna', product: 'AETNA MED SUPP PLAN G', family: 'Med Supp', status: 'Yes', last_residual: '2026-11-11' },
    { policy: 'A2', carrier: 'Humana', product: 'HUMANA MAPD', family: 'Other', status: 'Yes' },
    { policy: 'A3', carrier: 'Wellcare', product: 'WELLCARE PDP', family: 'Part D (PDP)', status: 'Yes', last_residual: '2026-11-11' }] };
  const DATA = { carrier_check: { carriers: [{ carrier: 'Wellcare', items: [{ kind: 'missed', client: 'SAMPLE, ALICE', policy: 'A3' }] }] } };
  const M = H(MONTHS, DATA);
  assert.strictEqual(M.histDay('2026-03-05', 2026), 'Mar 5', 'a date in the year it\'s listed under has no year'); n++;
  assert.strictEqual(M.histDay('2025-12-31', 2026), 'Dec 31, 2025', 'a run that started the year before says so'); n++;
  assert.strictEqual(M.histPolLabel(c.detail[0]), 'Aetna · Med Supp · A1', 'a policy: carrier, line, number'); n++;
  assert.strictEqual(M.histPolLabel(c.detail[1]), 'Humana · Humana MAPD · A2', 'no line of business: the product, title-cased'); n++;
  const run = { k: 'residual', p: 'A1', d: '2026-01-14', e: '2026-11-11', n: 11, a: 300.3, u: 27.3 };
  const t = M.histText(run, c);
  assert.strictEqual(t.t, 'Residual: 11 payments of $27.30', 'a run of equal payments'); n++;
  assert.ok(t.tags.some(g => g.t === 'still paying'), 'the latest run of an active policy is still paying'); n++;
  assert.strictEqual(M.histText(Object.assign({}, run, { a: 301 }), c).t, 'Residual: 11 payments of about $27.30', 'payments that vary a little: about'); n++;
  assert.strictEqual(M.histText({ k: 'residual', p: 'A1', d: '2026-11-11', n: 1, a: 14, u: 14, w: 20 }, c).tags[0].t, 'down from $20.00', 'an amount change says what it was'); n++;
  assert.ok(!M.histText({ k: 'residual', p: 'A3', d: '2026-01-14', e: '2026-11-11', n: 3, a: 15, u: 5 }, c).tags.length, 'not "still paying" when Carrier check says a payment didn\'t come'); n++;
  const g = M.histText({ k: 'gap', p: 'A1', d: '2026-03-01', e: '2026-05-24', days: 84, missed: 2 }, c);
  assert.ok(g.t === 'No residual for 84 days' && g.s === "about 2 payments didn't come in", 'a gap: how long, how many'); n++;
  assert.strictEqual(M.histText({ k: 'stopped', p: 'A1', d: '2026-03-01' }, c).t, 'Residual stopped: nothing since Mar 1, 2026', 'stopped: since when'); n++;
  assert.strictEqual(M.histText({ k: 'rewritten', p: 'A1', d: '2026-03-01', to: 'A2' }, c).t, 'Rewritten as Humana · Humana MAPD · A2', 'rewritten: into what'); n++;
  assert.strictEqual(M.histText({ k: 'waiting', p: 'A2', d: '2026-10-01', from: '2027-01' }, c).t, 'Residual starts in January 2027', 'MA: when residual starts'); n++;
}

// Year-end report + 1099 check: the year by quarter and carrier, each carrier's 1099 against its statements.
{
  const views = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]));
  assert.ok(views.has('yearend') && html.includes('id="view-yearend"'), 'Year-End & 1099 is a view'); n++;
  const ye = html.slice(html.indexOf('id="view-yearend"'), html.indexOf('id="view-taxes"'));
  for (const id of ['yePrev', 'yeYear', 'yeNext', 'yePrintBtn', 'yeCsvBtn', 'yeNote', 'yeKpis', 'yeQtrTable', 'yeCarTable', 'ye1099Card', 'ye1099Sum', 'ye1099List', 'yeCpaTable', 'yeFoot', 'yePrintTitle']) {
    assert.ok(ye.includes(`id="${id}"`), `Year-end has #${id}`); n++; }
  assert.ok(/\['\w+',\(\)=>renderCheck\(\)\],\n  \['\w+',\(\)=>renderYearEnd\(\)\],/.test(html), 'render() fills the year-end report'); n++;
  assert.ok(/else if\(r\.view==='yearend'\) openYearEnd\(r\.arg\);/.test(html), '#/yearend/2025 opens that year'); n++;
  assert.ok(/onclick="openYearEnd\(\)"><span>[^<]+<\/span> Year-end report &amp; 1099 check<\/button>/.test(html), 'Taxes opens the year-end report'); n++;
  assert.ok(!/function yearEndReport\(/.test(html) && !/yearEndReport\(\)/.test(html), 'the old pop-up summary is gone'); n++;
  assert.ok(/gotoView\('yearend'\)" role="button"/.test(html), 'Money overview has a Year-End card'); n++;
  assert.ok(/label:'Year-end report & 1099 check'[^}]*run:\(\)=>openYearEnd\(\)/.test(html), 'Year-end is in the command palette'); n++;
  assert.ok(/id="audYeLink" onclick="openYearEnd\(\);return false;"/.test(html), 'Audit points to the 1099 check'); n++;
  assert.ok(/onclick="printYearEnd\(\)"/.test(html) && /function printYearEnd\(\)\{[\s\S]*?classList\.add\('print-yearend'\)[\s\S]*?window\.print\(\)/.test(html), 'Print / PDF prints the report'); n++;
  assert.ok(/@media print\{[\s\S]*?body\.print-yearend \.appbar[\s\S]*?\.view:not\(#view-yearend\)/.test(html), 'printing hides everything but the report'); n++;
  assert.ok(/body\.print-yearend #ye1099Card\.ye-empty,body\.print-yearend \.ye-row\.s-none/.test(html), 'printing leaves out carriers with no 1099 typed'); n++;
  assert.ok(/\$\('#yePrintBtn'\)\.style\.display=window\.RoostAndroid\?'none':''/.test(html), 'no Print button in the Android app (its web view can\'t print)'); n++;
  assert.ok(/onclick="exportYearEndCsv\(\)"/.test(html) && /function exportYearEndCsv\(\)\{[\s\S]*?yeCsvRows\([\s\S]*?saveTextFile\(/.test(html), 'CSV of the year'); n++;
  assert.ok(/list\.addEventListener\('input',e=>\{ if\(e\.target\.matches\('\.ye-in input'\)\) update\(e\.target,false\); \}\);/.test(html), 'typing a 1099 updates the check as you type'); n++;
  assert.ok(/function save1099\(all\)\{[\s\S]*?keep\('F1099',all\)[\s\S]*?taxYearsSend[\s\S]*?\['F1099','form1099'\][\s\S]*?keptPost\('\/api\/profile',\{tax:\{\[f\]:all\}\}\)/.test(html), '1099 amounts save to this browser and the tax profile'); n++;
  assert.ok(/history\.replaceState\(null,'',yeRoute\(_yeYear\)\)/.test(html), 'picking a year updates the address in place'); n++;
  assert.ok(/@media\(max-width:640px\)\{\n  #view-yearend \.tablecard table\.mon-t\{min-width:0\}/.test(html), 'phone layout for the report tables'); n++;
  // The profile endpoint (desktop server and phone runtime) keeps the 1099s next to the other tax settings.
  const runtime = fs.readFileSync(path.join(__dirname, '..', 'mobile', 'mobile-runtime.js'), 'utf8');
  assert.ok(/profile\.tax = Object\.assign\(\{\}, profile\.tax, o\.tax\)/.test(server) && /profile\.tax = Object\.assign\(\{\}, profile\.tax, o\.tax\)/.test(runtime), 'desktop and phone both save tax settings by merging'); n++;

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const fmt0 = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
  const fmtDate = d => d;
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const ctx = new Function('fmt0', 'fmtDate', 'DATA', 'localStorage', ['const fmt=v=>"$"+Number(v).toFixed(2), esc=s=>String(s);', html.match(/const YE_ALL='__all__';/)[0], html.match(/const YE_TOL=\d+;/)[0],
    one('yeTol'), one('yeAmt'), one('yeDefaultYear'), one('yeRoute'), "const APP_TAG='roost';", one('keptName'), one('keptText'), one('kept'), fnSrc('load1099'), fnSrc('yeWhy'), fnSrc('yeCheck'), fnSrc('yeCsvRows'),
    one('yeDisputes'), html.match(/const yeKey=.*;/)[0], fnSrc('yeRecovered'), html.match(/const yeList=.*;/)[0], fnSrc('yeDpOpenText'), fnSrc('yeDpCsvRows')].join('\n')
    + '; return { yeTol, yeAmt, yeRoute, load1099, yeWhy, yeCheck, yeCsvRows, yeRecovered, yeDpOpenText, yeDpCsvRows };');
  const DATA = { tax_years: { default_year: 2025 }, tax: { config: { form1099: { 2025: { Humana: 1000, Aetna: 50 } } } } };
  store['roost.kept.F1099'] = JSON.stringify({ 2025: { Aetna: 60 }, 2024: { Humana: 5 } });
  const M = ctx(fmt0, fmtDate, DATA, localStorage);
  assert.strictEqual(M.yeRoute(2025), '#/yearend', 'the year to file has the short address'); n++;
  assert.strictEqual(M.yeRoute(2024), '#/yearend/2024', 'other years carry theirs'); n++;
  assert.strictEqual(M.yeAmt('$12,345.678'), 12345.68, 'a typed amount: $ and commas are fine'); n++;
  assert.strictEqual(M.yeAmt('  '), null, 'blank clears it'); n++;
  assert.strictEqual(M.yeAmt('abc'), null, 'not a number: nothing'); n++;
  assert.deepStrictEqual(M.load1099(), { 2025: { Humana: 1000, Aetna: 60 }, 2024: { Humana: 5 } }, 'saved amounts and this browser\'s, the browser\'s newer'); n++;
  // Matching and flagging ($25)
  assert.strictEqual(M.yeWhy(1000, 1010, {}).status, 'ok', 'within $25: matches'); n++;
  assert.strictEqual(M.yeWhy(100000, 100030, {}).status, 'off', 'over $25 is flagged, however big the 1099'); n++;
  const gross = M.yeWhy(900, 1000, { chargebacks: -100 });
  assert.ok(gross.status === 'explained' && /before \$100 of chargebacks/.test(gross.why) && gross.diff === 100, 'a 1099 that reports pay before chargebacks'); n++;
  const late = M.yeWhy(1000, 820, { last: { date: '2025-12-31', amt: 180 } });
  assert.ok(late.status === 'explained' && /without the 2025-12-31 statement/.test(late.why), 'a December statement on next year\'s 1099'); n++;
  const early = M.yeWhy(1000, 1075, { next: { date: '2026-01-02', amt: 75 } });
  assert.ok(early.status === 'explained' && /with the 2026-01-02 statement/.test(early.why), 'a January statement on this year\'s 1099'); n++;
  assert.ok(/trip awards/.test(M.yeWhy(1000, 1500, { trip: 500 }).why), 'trip awards on the one-1099 line'); n++;
  const over = M.yeWhy(1000, 1400, { chargebacks: -100 }), under = M.yeWhy(1000, 600, {});
  assert.ok(over.status === 'off' && /more than your statements/.test(over.why) && /missing/.test(over.why), 'more on the 1099: a statement may be missing'); n++;
  assert.ok(under.status === 'off' && /less than your statements/.test(under.why) && under.diff === -400, 'less on the 1099: ask the carrier'); n++;
  // The check for a year
  const Y = { year: 2025, totals: { net: 1500, chargebacks: -100 }, trip_imputed: 0,
    by_carrier: [{ carrier: 'Humana', net: 1000, chargebacks: -100 }, { carrier: 'Aetna', net: 500, chargebacks: 0 }],
    edges: { last: { date: '2025-12-30', net: 80, by_carrier: { Aetna: 80 } }, next_first: null },
    quarters: [1, 2, 3, 4].map(q => ({ q, label: 'Q' + q, months: 'Jan–Mar', statements: 1, advances: 0, residual: 0, bonus: 0, chargebacks: 0, other: 0, net: 375 })),
    first: '2025-01-01', last: '2025-12-30', statements: 4, complete: true, unassigned: null };
  const K = M.yeCheck(Y, { Humana: 1100, Aetna: 420, Cigna: 75 });
  assert.deepStrictEqual(K.rows.map(r => r.key + ':' + r.status), ['Humana:explained', 'Aetna:explained', 'Cigna:off'], 'each carrier checked; a 1099 with nothing on the statements is flagged'); n++;
  assert.ok(/without the 2025-12-30 statement/.test(K.rows[1].why), 'the carrier\'s own pay on the year-end statement'); n++;
  assert.ok(K.entered === 3 && K.flagged === 3 && K.off === 1 && K.carriers === 2, 'counts: entered, flagged, really off'); n++;
  assert.ok(K.all.status === 'none' && K.all.statements === 1500, 'the one-1099 line compares with the whole year'); n++;
  const K2 = M.yeCheck(Y, { [ '__all__' ]: 1500 });
  assert.ok(K2.all.status === 'ok' && K2.entered === 0 && K2.flagged === 0, 'one 1099 for everything that matches'); n++;
  assert.strictEqual(M.yeCheck(Y, { Humana: 1010 }).rows[0].status, 'ok', 'a carrier that matches'); n++;
  const rows = M.yeCsvRows(Y, K, { items: [['Phone', 600]], total: 600 });
  assert.deepStrictEqual([...new Set(rows.map(r => r[0]))], ['Quarter', 'Year total', 'Carrier', '1099 check', 'Expense', 'For your CPA'], 'CSV: quarters, the year, carriers, 1099s, expenses, profit'); n++;
  const estP = { rows: [{ n: 1, label: '1st payment', covers: 'Jan–Mar', due: '2025-04-15', st: 'paid', income: 400, suggested: 90, paid: 90 },
    { n: 2, label: '2nd payment', covers: 'Apr–May', due: '2025-06-16', st: 'missed', income: 300, suggested: 70, paid: null }, { n: 3, st: 'ahead' }] };
  const er = M.yeCsvRows(Y, K, { items: [], total: 0 }, estP).filter(r => r[0] === 'Estimated tax');
  assert.ok(er.length === 2 && er[0][1] === '1st payment (Jan-Mar, due 2025-04-15)' && er[0][7] === 400 && /suggested 90 · paid 90\.00$/.test(er[0][10]) && /not marked paid$/.test(er[1][10]) && er.every(r => r.length === 11),
    'CSV: each estimated-tax payment, with what was earned, suggested and paid'); n++;
  assert.ok(rows.every(r => r.length === 11), 'CSV: every row has every column'); n++;
  const cig = rows.find(r => r[0] === '1099 check' && r[1] === 'Cigna');
  assert.ok(cig[8] === 75 && cig[9] === 75 && /^Check with the carrier/.test(cig[10]) && !/<|&rsquo;/.test(cig[10]), 'CSV: a 1099 row has the amount, the difference and a plain-text reason'); n++;
  assert.strictEqual(rows[rows.length - 1][7], 900, 'CSV: net profit is net less expenses'); n++;
  // Carrier disputes on the report (DATA.disputes.by_year, disputes.js): recovered by carrier, open at the year's end
  DATA.disputes = { by_year: {
    2025: { year: 2025, complete: true, recovered: 400, recovered_count: 2, carriers: [{ carrier: 'Humana', recovered: 300, count: 1, partial: 0 }, { carrier: 'Aetna', recovered: 100, count: 1, partial: 1 }],
      open: { count: 2, asked: 180, still: 1, later: 1, later_got: 96, carriers: [{ carrier: 'Aetna', count: 1, asked: 96 }, { carrier: 'Wellcare', count: 1, asked: 84 }] } },
    2026: { year: 2026, complete: false, recovered: 0, recovered_count: 0, carriers: [], open: { count: 1, asked: 128, still: 1, later: 0, later_got: 0, carriers: [{ carrier: 'Aetna', count: 1, asked: 128 }] } } } };
  assert.deepStrictEqual([M.yeRecovered(2025, 'HUMANA '), M.yeRecovered(2025), M.yeRecovered(2024, 'Humana')], [300, 400, 0], 'recovered in a year: by carrier (any spelling), in all, none'); n++;
  const viaCheck = M.yeCheck(Y, { Humana: 1300 }).rows[0];
  assert.ok(viaCheck.status === 'explained' && /\$300 recovered on carrier disputes/.test(viaCheck.why), 'a 1099 higher by a dispute paid by check: likely explained'); n++;
  const o25 = M.yeDpOpenText(DATA.disputes.by_year[2025]), o26 = M.yeDpOpenText(DATA.disputes.by_year[2026]);
  assert.ok(/Open at the end of 2025: 2 disputes<\/b> with Aetna and Wellcare, \$180\.00 asked/.test(o25) && /\$96\.00 of it came in after the year ended/.test(o25) && /not on a 2025 1099/.test(o25) && /One is still open/.test(o25),
    'a past year: open at Dec 31, what came in later (next year\'s income), what is still open'); n++;
  assert.ok(/Still open: 1 dispute<\/b> with Aetna, \$128\.00 asked/.test(o26) && /2027 income/.test(o26), 'the year under way: still open, income when paid'); n++;
  const dr = M.yeCsvRows(Y, K, { items: [], total: 0 }).filter(r => r[0] === 'Carrier disputes');
  assert.deepStrictEqual(dr.map(r => [r[1], r[7]]), [['Recovered from Humana', 300], ['Recovered from Aetna', 100], ['Open at the end of 2025', '']], 'CSV: recovered by carrier, and the open note (no amount in Net)'); n++;
  assert.ok(dr.every(r => r.length === 11) && !/<|&rsquo;/.test(dr[2][10]) && /1 part paid|part paid/.test(dr[1][10]), 'CSV: plain-text notes'); n++;
  assert.deepStrictEqual(M.yeDpCsvRows({ year: 2024 }), [], 'no disputes in the year: no rows'); n++;
  assert.ok(/<div class="card" id="yeDpCard" hidden>/.test(ye) && ['yeDpSum', 'yeDpLede', 'yeDpTable', 'yeDpOpen', 'yeDpLink'].every(id => ye.includes(`id="${id}"`)), 'Year-end has the Carrier disputes card'); n++;
  assert.ok(/renderYe1099\(Y\);\n  renderYeDisputes\(Y\);/.test(html) && /function renderYeDisputes\(Y\)\{\n  const card=\$\('#yeDpCard'\), B=yeDisputes\(Y\.year\); card\.hidden=!B;/.test(html), 'the report fills the disputes card, hidden for a year with none'); n++;
  assert.ok(/body\.print-yearend \.ye-dp-go,/.test(html), 'printing leaves out the link to Disputes'); n++;
}

// Estimated tax: the four 1040-ES payments from what was actually earned, on Year-End and the Taxes view.
{
  const ye = html.slice(html.indexOf('id="view-yearend"'), html.indexOf('id="view-taxes"'));
  const tx = html.slice(html.indexOf('id="view-taxes"'), html.indexOf('<!-- CASH FLOW -->'));
  for (const id of ['yeEstCard', 'yeEstSum', 'yeEstNext', 'yeEstList']) { assert.ok(ye.includes(`id="${id}"`), `Year-end has #${id}`); n++; }
  for (const id of ['taxEstNext', 'taxEstList', 'taxEstFoot']) { assert.ok(tx.includes(`id="${id}"`), `Taxes has #${id}`); n++; }
  assert.ok(!html.includes('id="taxQtrTable"') && !/\['Q2','Apr&ndash;May','Jun 16'\]/.test(html), 'the fixed quarter table (total ÷ 4, hard-coded dates) is gone'); n++;
  assert.ok(/renderYe1099\(Y\);\n  renderYeDisputes\(Y\);\n  estRender\('yeEstList','yeEstNext',Y\);/.test(html), 'the year-end report shows the year\'s payments'); n++;
  assert.ok(/function taxCompute\(e\)\{[\s\S]*?renderTaxEst\(\);[\s\S]*?\n\}/.test(html), 'Taxes shows the next payment, and follows its settings'); n++;
  assert.ok(/function saveEstPaid\(all\)\{[\s\S]*?keep\('EstPaid',all\)[\s\S]*?taxYearsSend[\s\S]*?\['EstPaid','est_paid'\][\s\S]*?keptPost\('\/api\/profile',\{tax:\{\[f\]:all\}\}\)/.test(html), 'payments marked paid save to this browser and the tax profile'); n++;
  assert.ok(/document\.addEventListener\('input',e=>\{ if\(e\.target\.matches\('\.est-in input'\)\) update\(e\.target,false\); \}\);/.test(html), 'typing a payment updates the plan as you type'); n++;
  assert.ok(/document\.addEventListener\('click',e=>\{ const b=e\.target\.closest\('\.est-mark'\);/.test(html), '"Mark $X paid" fills in the suggested amount'); n++;
  assert.ok(/@media\(max-width:640px\)\{\n  \.est-row\{grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\) 112px;/.test(html), 'phone layout for the payments'); n++;
  assert.ok(/@media\(max-width:480px\)\{\n  #view-taxes \.sliders\.cols3\{grid-template-columns:1fr !important;/.test(html), 'Taxes settings stack on a phone (no sideways scroll at 390px)'); n++;
  assert.ok(/id="yeCarMode"[^>]*><button type="button" data-m="kind" class="on">By kind<\/button><button type="button" data-m="qtr">By quarter<\/button>/.test(html)
    && /function renderYeCarriers\(Y\)\{[\s\S]*?_yeCarMode==='qtr'/.test(html), 'each carrier by quarter, on screen'); n++;
  assert.ok(/body\.print-yearend \.est-mark,body\.print-yearend #yeCarMode,/.test(html), 'printing leaves out the buttons'); n++;

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const fmt0 = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const M = new Function('fmt0', 'fmtDate', 'DATA', 'localStorage', [html.match(/\/\/ =+ TAX FIGURES =+\n[\s\S]*?\/\/ =+ TAX FIGURES end =+/)[0], html.match(/const YE_TOL=\d+;/)[0],
    html.match(/const EST_COVERS=\[[^\]]*\];/)[0], "const APP_TAG='roost';", one('keptName'), one('keptText'), one('kept'), fnSrc('taxSaved'), fnSrc('taxInputs'), fnSrc('estTaxOn'),
    fnSrc('loadEstPaid'), fnSrc('estPlan'), fnSrc('estPayHow'), fnSrc('estNextHtml'), 'function isoToday(){ return "2026-12-12"; }'].join('\n')
    + '; return { calcTax, taxInputs, estTaxOn, loadEstPaid, estPlan, estNextHtml };')(fmt0, d => d,
    { tax: { config: { status: 'single', stateRate: 5, est_paid: { 2026: { 1: 100 } } } } }, localStorage);
  store['roost.kept.EstPaid'] = JSON.stringify({ 2026: { 2: 200 } });
  assert.deepStrictEqual(M.loadEstPaid(), { 2026: { 1: 100, 2: 200 } }, 'payments marked paid: saved and this browser\'s together'); n++;
  const inp = Object.assign({ year: 2025 }, M.taxInputs()), in26 = Object.assign({}, inp, { year: 2026 });
  assert.ok(inp.status === 'single' && inp.entity === 'sole' && inp.stateRate === 5 && inp.expenses === null && inp.salary === null, 'the Taxes settings, with defaults'); n++;
  // The tax the commissions add: other household income is covered by its own withholding.
  const t = M.estTaxOn(inp, 100000, 10000), full = M.calcTax(Object.assign({}, inp, { income: 100000, expenses: 10000 }));
  assert.ok(Math.abs(t.fed + t.state - full.total) < 0.01 && t.state > 0, 'with no other income: all of the tax, federal and state'); n++;
  const w2 = M.estTaxOn(Object.assign({}, inp, { other: 60000 }), 100000, 10000);
  assert.ok(w2.fed > t.fed && w2.fed + w2.state < M.calcTax(Object.assign({}, inp, { other: 60000, income: 100000, expenses: 10000 })).total, 'a spouse\'s W-2: a higher bracket, but not the tax on their pay'); n++;
  const sc = M.estTaxOn(Object.assign({}, inp, { entity: 'scorp', salary: 40000 }), 100000, 0), scR = M.calcTax(Object.assign({}, inp, { entity: 'scorp', salary: 40000, income: 100000 }));
  assert.ok(Math.abs(sc.fed + sc.state - (scR.total - scR.seOrPayroll)) < 0.01, 'S-corp: payroll tax goes through payroll'); n++;
  // A year of periods
  const per = (n, income, cum, o) => Object.assign({ n, label: ['1st', '2nd', '3rd', '4th'][n - 1] + ' payment', months: [3, 5, 8, 12][n - 1], months_so_far: [3, 5, 8, 12][n - 1], status: 'closed',
    due: ['2025-04-15', '2025-06-16', '2025-09-15', '2026-01-15'][n - 1], from: '2025-01-01', income, income_to_date: cum }, o || {});
  const even = { year: 2025, est_periods: [per(1, 25000, 25000), per(2, 16667, 41667), per(3, 25000, 66667), per(4, 33333, 100000)] };
  const yearTax = M.estTaxOn(inp, 100000, 0), yt = Math.round(yearTax.fed + yearTax.state);
  const P1 = M.estPlan(even, inp, {}, 0, '2027-02-01');
  assert.ok(P1.rows.every(r => Math.abs(r.target - yt * r.n / 4) <= 2), 'even income: each payment brings you to a quarter, half, three quarters, all of the year\'s tax'); n++;
  assert.ok(Math.abs(P1.owed - yt) <= 1 && P1.rows.every(r => r.st === 'missed'), 'nothing marked paid after the dates: all missed'); n++;
  assert.ok(P1.rows[3].suggested === P1.rows[3].target && P1.rows[3].catchup === Math.round(P1.rows[2].target), 'what wasn\'t paid rolls forward (and says so)'); n++;
  const paidAll = {}; let before = 0;
  for (const r of M.estPlan(even, inp, {}, 0, '2025-01-01').rows) { paidAll[r.n] = r.target - before; before = r.target; }
  const P2 = M.estPlan(even, inp, paidAll, 0, '2025-05-01');
  assert.ok(P2.rows.every(r => r.st === 'paid' && r.catchup === 0) && P2.next === null && P2.marked === 4, 'paid as suggested: all paid, nothing next'); n++;
  assert.ok(P2.rows.every(r => Math.abs(r.suggested - paidAll[r.n]) <= 1), 'each suggested payment is that period\'s share'); n++;
  // AEP: a quiet spring and a big fall: small payments early, big ones late
  const aep = { year: 2025, est_periods: [per(1, 8000, 8000), per(2, 4000, 12000), per(3, 8000, 20000), per(4, 80000, 100000)] };
  const P3 = M.estPlan(aep, inp, {}, 0, '2025-01-01');
  assert.ok(P3.rows[0].suggested < P1.rows[0].target / 3 && Math.abs(P3.owed - yt) <= 1, 'uneven income: small early payments, the same year\'s tax in the end'); n++;
  assert.ok(P3.next && P3.next.n === 1 && P3.rows.every(r => r.st === 'due'), 'before the first date: all due, the first is next'); n++;
  // Paid a bit less, a bit more, or not at all
  const P4 = M.estPlan(aep, inp, { 1: Math.max(0, P3.rows[0].suggested - 10), 2: 1 }, 0, '2025-06-01');
  assert.strictEqual(P4.rows[0].st, 'paid', 'within $25 counts as paid'); n++;
  assert.ok(P4.rows[1].st === 'short' && P4.rows[1].left === P4.rows[1].suggested - 1 && P4.next.n === 2, 'paid short: the rest is still due by its date'); n++;
  const P5 = M.estPlan(aep, inp, {}, 0, '2025-07-01');
  assert.ok(P5.rows[0].st === 'missed' && P5.next.n === 3 && P5.next.catchup > 0 && P5.missed === 2, 'missed: the next payment catches up'); n++;
  // An open period annualizes over the months so far; periods ahead have nothing to pay yet
  const cur = { year: 2026, est_periods: [per(1, 30000, 30000, { months_so_far: 1.5, status: 'open', due: '2026-04-15' }),
    per(2, 0, 30000, { status: 'ahead', months_so_far: 0, due: '2026-06-15' }), per(3, 0, 30000, { status: 'ahead', months_so_far: 0 }), per(4, 0, 30000, { status: 'ahead', months_so_far: 0 })] };
  const P6 = M.estPlan(cur, inp, {}, 0, '2026-02-15'), ann = M.estTaxOn(in26, 30000 * 12 / 1.5, 0);
  assert.ok(Math.abs(P6.rows[0].target - Math.round((ann.fed + ann.state) / 4)) <= 1, 'open: annualized over the months so far'); n++;
  assert.ok(P6.rows.slice(1).every(r => r.st === 'ahead' && r.suggested === null), 'ahead: nothing to pay yet'); n++;
  assert.ok(P6.rows[0].fed + P6.rows[0].state === P6.rows[0].suggested && P6.rows[0].state > 0, 'the payment split into federal and state'); n++;
  const line = M.estNextHtml(P6, { last: '2026-02-11' }, '2026-02-15');
  assert.ok(new RegExp('Pay <b>' + fmt0(P6.next.left).replace('$', '\\$') + '</b> by <b>2026-04-15</b>').test(line) && /in 59 days/.test(line) && /federal \(1040-ES\)/.test(line) && /statements through 2026-02-11/.test(line),
    'the next-due line: pay $X by <date>, how soon, the split, and how firm it is'); n++;
  assert.ok(/<b>2 of 2025&rsquo;s payments aren&rsquo;t marked paid\.<\/b>/.test(M.estNextHtml(Object.assign({}, P5, { next: null }), null, '2026-02-01')), 'a past year with payments not marked paid says so'); n++;
  assert.ok(/&#10003; <b>/.test(M.estNextHtml(Object.assign({}, P2, { year: 2025 }), null, '2026-02-01')), 'a year paid up says so'); n++;
}

// Follow-ups: who to call (same list and rules as HiStak's), on its own view, the client page and Home.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="followups">[^\n]*<span class="lbl">Follow-ups<\/span><span class="navbadge" id="fuBadge"/.test(html), 'Follow-ups in the nav, with a badge');
  const v = html.slice(html.indexOf('id="view-followups"'), html.indexOf('<!-- REVIEW -->'));
  for (const id of ['fuKpis', 'fuFilters', 'fuShowDone', 'fuCsvBtn', 'fuList', 'fuMoreBar']) ok(v.includes(`id="${id}"`), `Follow-ups has #${id}`);
  ok(/id="fuToast"[^>]*>[\s\S]*?onclick="fuUndo\(\)">Undo<\/button>/.test(html), 'a toast with Undo after Done / Snooze');
  ok(/id="cliDetailFuCard"[\s\S]*?id="cliDetailFu"/.test(html) && /function openClient\(name,policy,from\)\{[\s\S]*?renderClientFollowups\(c\.client\);/.test(html), 'the client page lists that client\'s open follow-ups');
  ok(/id="cliBack" onclick="cliGoBack\(\)"/.test(html) && /function fuOpenClient\(id\)\{[^\n]*openClient\(it\.client,null,'followups'\)/.test(html), 'a client opened from the call list goes back to it');
  ok(/\['\w+',\(\)=>renderReview\(\)\],\n  \['\w+',\(\)=>renderFollowups\(\)\],/.test(html), 'the list renders with the rest of the dashboard');
  ok(/const fu=fuHomeCard\(\);\n    if\(fu\) cards\.unshift\(fu\);/.test(html), 'Home leads with the calls to make');
  ok(/function saveFuState\(all\)\{[\s\S]*?localStorage\.setItem\('roostFollowups'[\s\S]*?fetch\('\/api\/profile'[\s\S]*?\{followups:all\}[\s\S]*?localStorage\.removeItem\('roostFollowups'\)/.test(html),
    'marks save to this browser, then the profile (and the browser copy goes once saved)');
  ok(/view:'followups'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'the tour shows the call list');
  ok(/if \('followups' in o\) \{\n\s*const st = sanitizeFollowups\(o\.followups\);/.test(server), 'the desktop server saves the marks, tidied');
  ok(/if \('followups' in o\) \{ var fst = core\.followups\.sanitizeState\(o\.followups\);/.test(read('mobile/mobile-runtime.js')), 'the phone builds save them the same way');
  // Every module the server loads ships in the Windows app (desktop/scripts/sync-core.js copies them).
  const core = read('desktop/scripts/sync-core.js');
  for (const f of ['server.js', 'aggregate.js', 'clients.js']) for (const m of read(f).matchAll(/require\('\.\/([a-z0-9-]+\.js)'\)/g))
    ok(core.includes(`"${m[1]}"`), `the Windows app ships ${m[1]} (${f} needs it)`);
  ok(/'clients\.js', 'followups\.js', 'seasons\.js', 'rates\.js', 'referrals\.js', 'cbwatch\.js', 'paycal\.js', 'switches\.js', 'fucheck\.js', 'disputes\.js', 'trueups\.js', 'scorecard\.js', 'ready\.js', 't65\.js', 'reviews\.js', 'plan\.js', 'prospects\.js', 'lapses\.js', 'touch\.js', 'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]/.test(read('mobile/build.js')) && /followups: __req\('followups\.js'\)/.test(read('mobile/build.js')), 'the phone builds bundle followups.js');

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const fmt0 = v => '$' + Math.round(v).toLocaleString('en-US');
  const M = new Function('DATA', 'localStorage', 'fmt0', 'fmtDate', 'esc', [html.match(/const FU_KINDS=\{[\s\S]*?\n\};/)[0], one('fuAddDays'), one('fuStatus'), fnSrc('loadFuState'),
    fnSrc('fuItems'), fnSrc('fuCount'), fnSrc('fuWhyText'), fnSrc('fuWhen'), fnSrc('followupsCsvRows'), fnSrc('fuHomeCard'), 'function isoToday(){ return "2026-09-21"; }', 'let __cm=false; function cmHomeOn(){ return __cm; }'].join('\n')
    + '; return { fuStatus, loadFuState, fuItems, fuCount, fuWhen, followupsCsvRows, fuHomeCard, cmPhone: v => { __cm = v; } };');
  const it = (id, kind, o) => Object.assign({ id: id.repeat(12), kind, client: 'C ' + id, carrier: 'Humana', product: 'P', policy: 'X' + id, family: 'Medicare Advantage', amount: 100, date: '2026-09-01' }, o || {});
  const D = { followups: { items: [it('a', 'ma_window', { days_left: 3, due: '2026-11-30' }), it('b', 'chargeback'), it('c', 'lapse'), it('d', 'cross_sell', { amount: null, missing: 'Dental/Vision', family: 'Med Supp' })],
    state: { ['a'.repeat(12)]: { s: 'done', at: '2026-09-20' }, ['b'.repeat(12)]: { s: 'snooze', until: '2026-09-30', at: '2026-09-16' } } } };
  const F = M(D, localStorage, fmt0, d => d, x => x);
  ok(F.fuStatus({ s: 'snooze', until: '2026-09-21' }, '2026-09-21') === 'open' && F.fuStatus({ s: 'snooze', until: '2026-09-22' }, '2026-09-21') === 'snoozed', 'a snooze ends on its date');
  store.roostFollowups = JSON.stringify({ ['c'.repeat(12)]: { s: 'done', at: '2026-09-21' }, ['b'.repeat(12)]: { s: 'open', at: '2026-09-21' } });
  eq(F.fuItems().map(i => i.status).join(), 'done,open,done,open', 'saved marks and this browser\'s together (the browser\'s newer ones win)');
  const c = F.fuCount(F.fuItems());
  ok(c.urgent === 1 && c.at_stake === 100 && c.done === 2 && c.done_week === 2 && c.by_kind.cross_sell === 1 && c.open === 2, 'counts: to call, at stake, done this week, cross-sell');
  const home = F.fuHomeCard();
  ok(home && home.t === '1 client to call · $100 at stake' && home.view === 'followups' && !home.cm, 'Home: N clients to call · $ at stake (on a computer it opens the list)');
  F.cmPhone(true); const homeP = F.fuHomeCard(); F.cmPhone(false);
  ok(homeP.cm === true && homeP.t === home.t && homeP.d === 'Tap to call them one at a time in Call mode.', 'on a phone with someone to call it opens Call mode');
  delete store.roostFollowups; D.followups.state = {};
  eq(F.fuWhen(F.fuItems()[0]), '3 days left', 'the 90-day window counts down');
  const rows = F.followupsCsvRows(F.fuItems());
  ok(rows[0][0] === '90-day window' && rows[0][6] === 100 && rows[0][7] === 'Initial commission at risk' && rows[0][9] === '2026-11-30' && rows[0][10] === 3 && /takes back the whole first commission/.test(rows[0][13]), 'CSV: a window row');
  ok(rows[3][6] === null && rows[3][11] === 'Med Supp' && rows[3][12] === 'Dental/Vision' && !/<b>/.test(rows[3][13]), 'CSV: a cross-sell row, plain text');
  ok(rows[0][16] === '' && rows[0].length === 17, 'CSV: the Carrier Check column is empty when Carrier Check doesn\'t flag the policy');
  D.followups.items[2].check = { text: 'Carrier Check: Missed. Check with Humana first.' };
  ok(F.followupsCsvRows(F.fuItems())[2][16] === 'Carrier Check: Missed. Check with Humana first.', 'CSV: ... and the note when it does (as in HiStak)');
  delete D.followups.items[2].check;
  D.followups.items = [];
  ok(F.fuHomeCard() === null, 'Home: no card when nothing needs a call');
}

// Getting started: the checklist on Home (HiStak's steps, less two-step sign-in).
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const home = html.slice(html.indexOf('id="view-welcome"'), html.indexOf('class="wel-hero"'));
  for (const id of ['onbCard', 'onbDone', 'onbTotal', 'onbSub', 'onbBar', 'onbFill', 'onbList']) ok(home.includes(`id="${id}"`), `Home has #${id} above the hero`);
  ok(/onclick="onbAct\('hide'\)"/.test(home), 'the checklist can be hidden');
  ok(/label:'Getting started checklist'[^\n]*run:\(\)=>\{gotoView\('welcome'\);onbAct\('show'\);\}/.test(html), 'and brought back from Search');
  ok(/renderOnboarding\(\);\n  renderWelcome\(\);/.test(html), 'it renders with Home');
  ok(/renderGoals\(\); renderOnboarding\(\);/.test(html) && /renderConvention\(\); renderOnboarding\(\);/.test(html), 'setting a goal or a convention level ticks it off at once');
  ok(/function saveOnbState\(st\)\{[\s\S]*?localStorage\.setItem\('roostOnboarding'[\s\S]*?fetch\('\/api\/profile'[\s\S]*?\{onboarding:st\}/.test(html), 'hide / skip save to this browser and the profile');
  ok(/if \('onboarding' in o\) \{\n\s*const st = onboardingState\(o\.onboarding\);/.test(server) && /if \('onboarding' in o\) \{ var ost = core\.onboardingState\(o\.onboarding\);/.test(read('mobile/mobile-runtime.js')),
    'the desktop server and the phone builds save it, tidied');
  ok(!/two-step|2FA|security/i.test(html.match(/const ONB_IC=\{.*\};/)[0] + html.match(/function onbChecklist\([^)]*\)\{[\s\S]*?\n\}/)[0]), 'no two-step sign-in step');

  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const M = new Function([html.match(/const ONB_FULL_MONTHS=\d+;/)[0], html.match(/const ONB_SKIPPABLE=\[[^\]]*\];/)[0], fnSrc('onbClean'), fnSrc('onbChecklist')].join('\n')
    + '; return { onbClean, onbChecklist };')();
  const D = (o) => Object.assign({ statement_count: 30, maturity: { months_span: 7 }, review: { counts: { flagged: 1, gaps: 2, missing_est: 3 } }, goals: { current_year: 2026 } }, o || {});
  const c1 = M.onbChecklist(D(), {}, null, {});
  eq(c1.steps.map(s => s.id).join(), 'upload,history,review,prefs,goal', 'five steps');
  ok(c1.done === 1 && !c1.complete && c1.steps[0].done, 'statements in: the first is done');
  ok(/30 statements so far, covering 7 months/.test(c1.steps[1].detail) && c1.steps[1].skip, 'history: how much there is, and it can be skipped');
  eq(c1.steps[2].detail.split('.')[0], '1 statement to look at; 3 statements may be missing', 'review: what to look at');
  ok(!('skip' in c1.steps[2]) && !('skip' in c1.steps[0]), 'the first and review can\'t be skipped');
  const c2 = M.onbChecklist(D({ maturity: { months_span: 14 }, review: { counts: {} } }), { skipped: ['prefs', 'review', 'bogus'] }, 3, { 2026: { net: 100000 } });
  ok(c2.complete && c2.done === 5, 'a year of history, a clean Review, a level and a goal: complete');
  const c3 = M.onbChecklist(D({ maturity: { months_span: 14 }, review: { counts: {} } }), { skipped: ['prefs', 'review', 'bogus'] }, null, {});
  ok(c3.steps[3].skipped && !c3.steps[2].skipped && c3.done === 4, 'only optional steps can be skipped');
  eq(JSON.stringify(M.onbClean({ hidden: 'yes', skipped: ['goal', 'goal', 'upload', 7] })), '{"hidden":false,"skipped":["goal"]}', 'saved state is tidied');
}

// Tax extras: exact due dates any year, Cash Flow's tax column from the plan, Home's reminder, the calendar file.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
  const { irsDueDate } = require('../aggregate.js');
  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{.*\\}'))[0];
  const fmt0 = v => '$' + Math.round(v).toLocaleString('en-US');
  const tx = html.slice(html.indexOf('id="view-taxes"'), html.indexOf('<!-- CASH FLOW -->'));
  ok(/id="taxIcs" onclick="downloadTaxCalendar\(\)"[^>]*>[^<]*<span[^>]*>&#43;<\/span> Add due dates to my calendar/.test(tx), 'Taxes: "Add due dates to my calendar"');
  ok(html.includes(String.raw`new TextEncoder().encode((/^text\/(?:calendar|vcard)$/.test(mime)?'':'\ufeff')+text)`), 'a calendar or contacts file has no byte-order mark');
  ok(/const taxCard=clHas\('tax'\)\?null:taxDueCard\(\); if\(taxCard\) cards\.splice\(fu\?1:0,0,taxCard\);/.test(html) && /taxDueCard\(\)\|\|\{t:'Estimate your taxes'/.test(html), 'Home shows the payment due within a month (a new book too)');
  ok(/const keep=flags\.slice\(0,4\)\.concat\(grow\.slice\(0,Math\.max\(0,4-flags\.length\)\)\);/.test(html), 'Home keeps every flag (calls, tax due, pay to chase, anniversaries) before growth ideas');
  ok(/renderCashflow\(\); renderWelcome\(\);   \/\/ the tax column and Home's reminder follow what's marked paid/.test(html), 'marking a payment paid updates Cash Flow and Home');
  ok(!/dueLabel=\{1:'Q4 prior yr'/.test(html) && !/calcTax\(inp\); annualTax=r\.total/.test(html), 'Cash Flow no longer uses fixed labels and a quarter of a flat estimate');

  const M = new Function('fmt0', 'fmtDate', 'MONTHS', 'YS', 'PLANS', [html.match(/const EST_COVERS=\[[^\]]*\];/)[0], html.match(/const EST_DUE_MD=\[[^\]]*\];/)[0], fnSrc('estDueDate'), fnSrc('estYearTax'),
    fnSrc('estSchedule'), html.match(/const EST_SOON_DAYS=\d+;/)[0], html.match(/const estDays=.*;/)[0], html.match(/const estDaysText=.*;/)[0], fnSrc('taxDueCard'), fnSrc('estIcs'), fnSrc('estUpcoming'),
    html.match(/const EST_FROM=\[[^\]]*\];/)[0], fnSrc('estMonthsBanked'),
    'const DATA=null; function yeYears(){ return YS; } function estPlanFor(Y){ return PLANS[Y.year]; } function isoToday(){ return "2026-12-12"; }',
    'function estNextDue(t){ for(const Y of YS){ const P=PLANS[Y.year]; const nx=P.rows.find(r=>r.due>=t&&(r.st==="due"||r.st==="short")); if(nx) return Object.assign({},P,{next:nx}); } return null; }'].join('\n')
    + '; return { estDueDate, estYearTax, estSchedule, taxDueCard, estIcs, estUpcoming, estMonthsBanked };');
  // due dates: the same as aggregate.js for every payment, 2020-2035
  const C = M(fmt0, d => d, ['Jan'], [], {});
  let same = true;
  for (let y = 2020; y <= 2035; y++) for (let q = 1; q <= 4; q++) if (C.estDueDate(y, q) !== irsDueDate(`${q === 4 ? y + 1 : y}-${['04-15', '06-15', '09-15', '01-15'][q - 1]}`)) same = false;
  ok(same, 'due dates match aggregate.js (weekends, MLK Day, Emancipation Day), 2020-2035');
  eq(C.estDueDate(2027, 4), '2028-01-18', 'a Saturday then MLK Day');
  eq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(C.estMonthsBanked).join(), '4,1,2,3,1,2,1,2,3,1,2,3', 'months of set-aside banked toward the next payment when a month begins (as HiStak)');
  // the schedule: plan rows where the year has statements, a quarter of the year's tax at the latest pace after
  const row = (n, st, o) => Object.assign({ n, st, label: ['1st', '2nd', '3rd', '4th'][n - 1] + ' payment', due: ['2026-04-15', '2026-06-15', '2026-09-15', '2027-01-15'][n - 1], target: null, suggested: null, paid: null, left: 0, catchup: 0 }, o);
  const P26 = { year: 2026, rows: [row(1, 'paid', { target: 9000, paid: 9000 }), row(2, 'paid', { target: 15000, paid: 6000 }), row(3, 'short', { target: 22000, paid: 6200, left: 800 }),
    row(4, 'due', { target: 30000, left: 8800, catchup: 800 })] };
  const S = M(fmt0, d => d, ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], [{ year: 2026 }], { 2026: P26 });
  eq(S.estYearTax(P26), 30000, 'the year\'s tax at the pace so far');
  const sch = S.estSchedule(2026, 2027, '2026-12-12');
  eq(sch.map(r => r.year + ':' + r.n + ':' + r.st + ':' + r.amount).join(' '), '2026:1:paid:0 2026:2:paid:0 2026:3:short:800 2026:4:due:8800 2027:1:later:7500 2027:2:later:7500 2027:3:later:7500 2027:4:later:7500',
    'the schedule: paid, short (what\'s left), due (with catch-up), then a quarter of the year at your pace');
  ok(sch[4].due === '2027-04-15' && sch[7].due === '2028-01-18' && sch[3].catchup === 800 && !sch[4].plan, 'later years: exact due dates, marked as at your pace');
  eq(S.estUpcoming('2026-12-12').map(r => r.year + 'q' + r.n).join(), '2026q4,2027q1,2027q2,2027q3', 'the calendar: the next four unpaid payments');
  eq(S.taxDueCard('2026-12-12'), null, 'Home: no reminder more than a month out');
  const card = S.taxDueCard('2026-12-20');
  ok(card && card.t === 'Estimated tax: $8,800 due in 26 days' && /4th payment for 2026, by 2027-01-15/.test(card.d) && card.view === 'taxes', 'Home: the payment due within a month, how much and when');
  const ics = S.estIcs(S.estUpcoming('2026-12-12'), Date.UTC(2026, 11, 12));
  ok(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/Roost\/\/Estimated tax\/\/EN\r\n/.test(ics) && ics.endsWith('END:VCALENDAR\r\n'), 'calendar file: an iCalendar file');
  eq((ics.match(/BEGIN:VEVENT/g) || []).length, 4, 'calendar file: four payments');
  ok(ics.includes('UID:1040es-2026-q4@roost') && ics.includes('DTSTART;VALUE=DATE:20270115') && ics.includes('DTEND;VALUE=DATE:20270116') && ics.includes('TRIGGER:-P6DT15H'),
    'calendar file: stable ids, all-day on the due date, reminders a week and a day ahead');
  ok(!/\$|8800|8,800/.test(ics) && ics.split('\r\n').every(l => l.length <= 75), 'calendar file: no amounts; lines folded at 75');
}

// Goals: pace by timeframe (HiStak's goal breakdown) and the applications it takes.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
  ok(/id="goalKpis"><\/div>\n\s*<p class="hint" id="goalFreshLine" hidden><\/p>\n\s*<div class="g-paid card chart-card tablecard" id="goalBreakdownCard"[\s\S]*?id="goalBreakdown"[\s\S]*?id="goalAppsAnalysis"/.test(html), 'Goals: a Pace by timeframe card under the KPIs');
  ok(/_goalCtx=\{[^\n]*\};\n  renderGoalBreakdown\(_goalCtx\);/.test(html), 'it renders with the goal');
  ok(/ytdEnr=sum\('enrollments'\);/.test(html) && !/sum\('applications'\)|r\.applications/.test(html), 'applications come from the series\' enrollments (they read 0 before)');
  ok(/<table class="mcards">'\+thead\(\['Timeframe','Earned so far','On pace by now','Full target','Status','Apps \/ period'\]\)/.test(html), 'a table that becomes cards on a phone');
  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const M = new Function('MONTHS', 'const goalFresh = () => null;' + fnSrc('goalAvgApp') + fnSrc('goalToWrite') + fnSrc('goalBreakdownRows') + '; return goalBreakdownRows;')(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  // $1,000 a week through Wed Nov 18, 2026 (47 statements), 100 apps for $50,000 of new business; goal $52,000
  const rows = []; for (let t = Date.UTC(2026, 0, 7); t <= Date.UTC(2026, 10, 18); t += 7 * 864e5) rows.push({ date: new Date(t).toISOString().slice(0, 10), net: 1000 });
  const R = M({ year: 2026, goal: 52000, rows, ytdNew: 50000, ytdRes: 0, ytdEnr: 100, asOf: '2026-11-18' });
  eq(R.map(r => r.t + ' ' + r.label).join(), 'year 2026,quarter Q4 2026,month Nov 2026,week of 11/16', 'year, quarter, month and the week (from Monday)');
  ok(R[0].earned === rows.length * 1000 && R[0].target === 52000 && Math.abs(R[0].onPace - 52000 * 322 / 365) < 0.01, 'year: earned, full target, on pace by today\'s share of the year');
  ok(R[1].earned === 7000 && R[1].target === 13000 && R[2].earned === 3000 && Math.abs(R[2].onPace - 52000 / 12 * 18 / 30) < 0.01, 'quarter and month: only what fell in them');
  ok(R[3].earned === 1000 && Math.abs(R[3].frac - 3 / 7) < 1e-9 && R[3].delta > 0, 'week: Monday to Sunday, ahead after a $1,000 Wednesday');
  eq(R.map(r => r.apps).join(), '104,26,9,2', 'apps per period at $500 an app (rounded up)');
  ok(M({ year: 2026, goal: 52000, rows, ytdNew: 0, ytdRes: 0, ytdEnr: 0, asOf: '2026-11-18' }).every(r => r.apps === null), 'no apps yet: no per-app figure');
  // the share of the year is what the statements cover; the weeks left run on today's date
  const left = (stmt, today) => { const d = new Function('isoToday', fnSrc('dayInfo') + '; return dayInfo;')(() => today)(stmt, 2026); return [d.elapsed, Math.round(d.weeksLeft * 7), d.over].join(); };
  eq(left('2026-11-18', '2026-12-24'), '322,7,false', 'a week is left on Dec 24, not six since the last statement');
  eq(left('2026-12-30', '2027-01-02'), '364,0,true', '... and none once the year is over');
}

// AEP & OEP season planner (seasons.js -> DATA.seasons): a view with its own address, a target saved in the
// profile, pace against the same season a year earlier, who to call, and a Home card while a season is on.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="season">[^\n]*AEP &amp; OEP/.test(html) && html.includes('id="view-season"'), 'AEP & OEP is a view under Outlook');
  const sv = html.slice(html.indexOf('id="view-season"'), html.indexOf('<!-- EXPENSES -->'));
  for (const id of ['seaPrev', 'seaPick', 'seaNext', 'seaCsvBtn', 'seaNote', 'seaKpis', 'seaTgtApps', 'seaTgtComm', 'seaSave', 'seaSuggest', 'seaBars', 'seaPace',
    'seaChart', 'seaFamTable', 'seaCarTable', 'seaCallCard', 'seaCallTable', 'seaCallCsvBtn', 'seaPolTable', 'seaFoot']) ok(sv.includes(`id="${id}"`), `the season view has #${id}`);
  ok(/\['\w+',\(\)=>renderGoals\(\)\],\n  \['\w+',\(\)=>renderSeason\(\)\],/.test(html), 'render() fills it');
  ok(/else if\(r\.view==='season'\) openSeason\(r\.arg\);/.test(html), '#/season/aep-2026 opens that season');
  ok(/gotoView\('season'\)" role="button"/.test(html), 'the Outlook overview has a card for it');
  ok(/\n  season:\['[^']+','[^']+'\]/.test(html), 'Search finds it');
  ok(/body:JSON\.stringify\(\{season_targets:all\}\)/.test(html) && /localStorage\.setItem\('roostSeasonTargets'/.test(html), 'targets save to this browser, then the profile');
  ok(/if \('season_targets' in o\) \{\n\s*const st = sanitizeSeasonTargets\(o\.season_targets\);/.test(server), 'the desktop server saves them, tidied');
  ok(/if \('season_targets' in o\) \{ var sst = core\.seasons\.sanitizeTargets\(o\.season_targets\);/.test(read('mobile/mobile-runtime.js')), 'the phone builds save them the same way');
  ok(/seasons: __req\('seasons\.js'\)/.test(read('mobile/build.js')), 'the phone builds bundle seasons.js');
  ok(/const sea=seaHome\(DATA\.seasons,seaTargets\(\),isoToday\(\)\);\n\s*if\(sea\) cards\.splice\(\(fu\?1:0\)\+\(taxCard\?1:0\),0,\{t:sea\.t, d:sea\.d, view:'season'/.test(html), 'Home shows the season after the calls and the tax payment');
  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[^\\n]*\\}'))[0];
  const M = new Function('MONTHS', 'fmt0', [one('seaD'), one('seaDays'), fnSrc('seaStatus'), one('seaPrevOf'), fnSrc('seaDefaultKey'), fnSrc('seaPace'), fnSrc('seaCalls'), fnSrc('seaHome'), fnSrc('seasonCsvRows')].join('\n')
    + '; return { seaStatus, seaDefaultKey, seaPace, seaCalls, seaHome, seasonCsvRows };')(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], v => '$' + Math.round(v).toLocaleString('en-US'));
  const { summary } = require('../docs/demo-data.js');
  const S = summary().seasons;   // statements through Nov 18, 2026
  const a26 = S.list.find(s => s.key === 'aep-2026'), a25 = S.list.find(s => s.key === 'aep-2025');
  eq(['2026-10-14', '2026-10-15', '2026-12-07', '2026-12-08', '2026-12-31', '2027-01-01'].map(d => M.seaStatus(a26, d)), ['upcoming', 'open', 'open', 'counting', 'counting', 'closed'], 'upcoming, open to Dec 7, counting until its Medicare plans start, closed');
  eq(M.seaDefaultKey(S, '2026-11-20'), 'aep-2026', 'during AEP it opens on AEP');
  eq(M.seaDefaultKey(S, '2026-12-12'), 'aep-2026', 'still counting on Dec 12');
  eq(M.seaDefaultKey(S, '2026-12-28'), 'oep-2027', 'late December: the OEP about to start');
  eq(M.seaDefaultKey(S, '2026-08-01'), 'aep-2026', 'otherwise the latest season with statements in it');
  eq(M.seaDefaultKey({ list: [] }, '2026-11-20'), null, 'no seasons');
  const P = M.seaPace(a26, a25, { apps: 45, commission: 30000 }, '2026-11-20');
  ok(P.status === 'open' && P.week === 4 && P.last_at === a25.weekly[4] && P.shaped, 'pace against the same week of AEP 2025');
  eq(P.expected, Math.round(45 * a25.weekly[4] / a25.apps), 'expected by now follows last AEP\'s shape');
  eq([P.need, P.days_left, P.weeks_left, P.per_week], [45 - a26.apps, 17, 3, Math.ceil((45 - a26.apps) / 3)], 'what\'s left and how many a week');
  const P0 = M.seaPace(a26, null, { apps: 40 }, '2026-11-20');
  eq(P0.expected, Math.round(40 * 5 / 10), 'no season a year earlier: an even pace');
  const Pc = M.seaPace(a25, S.list.find(s => s.key === 'aep-2024'), { apps: 40 }, '2026-12-12');
  ok(Pc.status === 'closed' && Pc.per_week === null && Pc.need === 0 && Pc.last_at === S.list.find(s => s.key === 'aep-2024').apps, 'a closed season: the result against the whole season before');
  const C = M.seaCalls(S, a26, '2026-11-20');
  ok(C.mode === 'review' && C.rows.length === S.members.length, 'AEP: every Medicare member in force is due a review');
  const o27 = S.list.find(s => s.key === 'oep-2027'), Co = M.seaCalls(S, o27, '2026-12-28');
  ok(Co.mode === 'checkin' && Co.rows.length > 0 && Co.rows.every(r => r.aep === 'aep-2026'), 'OEP: last AEP\'s new MA members');
  const Cl = M.seaCalls(S, a25, '2026-12-12');
  ok(Cl.mode === 'lost' && Cl.rows.length === a25.kept.lost, 'after a season: the members it lost');
  const h = M.seaHome(S, { 'aep-2026': { apps: 45 } }, '2026-11-20');
  ok(/^AEP 2026: \d+ of 45 apps · (on pace|\d+ behind pace)$/.test(h.t) && /^17 days left: about \d+ a week reaches your target\.$/.test(h.d), 'Home: the pace while AEP is open');
  ok(/^AEP 2026: \d+ apps so far · \d+ (ahead of|behind) AEP 2025$/.test(M.seaHome(S, {}, '2026-11-20').t), 'Home: no target, against last AEP');
  ok(/^AEP 2026 closed Dec 7: \d+ apps$/.test(M.seaHome(S, {}, '2026-12-12').t), 'Home: just closed');
  ok(/^OEP 2027 starts Jan 1: \d+ new members? to call$/.test(M.seaHome(S, {}, '2026-12-28').t), 'Home: OEP about to start, the check-ins');
  eq(M.seaHome(S, {}, '2026-06-01'), null, 'Home: nothing in June');
  eq(M.seasonCsvRows(a26)[0].length, 11, 'the CSV has a column per field');
}

// Pay rates (rates.js -> DATA.rates): each carrier's schedule, rate changes, new business paid under the rate.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="rates">[^\n]*Pay Rates/.test(html) && html.includes('id="view-rates"'), 'Pay Rates is a view under Money');
  const rv = html.slice(html.indexOf('id="view-rates"'), html.indexOf('<!-- CLIENTS -->'));
  for (const id of ['rtCsvBtn', 'rtNote', 'rtKpis', 'rtUnderCard', 'rtUnderCsvBtn', 'rtUnderHint', 'rtUnderTable', 'rtChgCard', 'rtChanges', 'rtTable', 'rtFoot'])
    ok(rv.includes(`id="${id}"`), `the Pay rates view has #${id}`);
  ok(/\['\w+',\(\)=>renderYearEnd\(\)\],\n  \['\w+',\(\)=>renderRates\(\)\],/.test(html), 'render() fills it');
  ok(/gotoView\('rates'\)" role="button"/.test(html), 'the Money overview has a card for it');
  ok(/\n  rates:\['[^']+','[^']+'\]/.test(html), 'Search finds it');
  ok(/href="#\/rates" onclick="gotoView\('rates'\);return false">Pay rates<\/a>/.test(html), 'Carrier Check points to it');
  ok(/const rt=rtHome\(gpUnder\(DATA\)\);\n\s*if\(rt\) cards\.push\(\{t:rt\.t, d:rt\.d, view:'rates'/.test(html), 'Home flags pay under the rate or a cut');
  ok(/'seasons\.js', 'rates\.js', 'referrals\.js', 'cbwatch\.js', 'paycal\.js', 'switches\.js', 'fucheck\.js', 'disputes\.js', 'trueups\.js', 'scorecard\.js', 'ready\.js', 't65\.js', 'reviews\.js', 'plan\.js', 'prospects\.js', 'lapses\.js', 'touch\.js', 'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]\) def\(f, src\(f\)\)/.test(read('mobile/build.js')), 'the phone builds bundle rates.js');
  ok(read('desktop/scripts/sync-core.js').includes('"rates.js"'), 'the Windows app ships rates.js');
  ok(/openClient\(decodeURIComponent\(cli\.dataset\.client\),null,'rates'\)/.test(html) && /rates:'Pay rates'/.test(html) && /function cliGoBack\(\)\{ gotoView\(CLI_BACK\[_cliBackView\]\?_cliBackView:'clients'\); \}/.test(html), 'a client opened from Pay rates comes back to it');
  const fnSrc = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[^\\n]*\\}'))[0];
  const fmt = v => '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt0 = v => '$' + Math.round(v).toLocaleString('en-US');
  const M = new Function('fmt', 'fmt0', [html.match(/const RT_KIND=\{[^\n]*\};/)[0], one('rtRate'), one('chkPlural'), fnSrc('rtHome'), fnSrc('ratesCsvRows')].join('\n')
    + '; return { rtRate, rtHome, ratesCsvRows };')(fmt, fmt0);
  eq([M.rtRate('usd', 354), M.rtRate('usd', 21.92), M.rtRate('pct', 10.79), M.rtRate('pct', 11)], ['$354', '$21.92', '10.8%', '11%'], 'rates read as dollars or a percent');
  const { summary } = require('../docs/demo-data.js');
  const R = summary().rates;   // the demo book: Wellcare halved its Part D rate for 2026; two new policies paid half
  eq(R.changes.map(c => [c.carrier, c.dir, c.to_year]), [['Wellcare', 'down', 2026], ['Humana', 'up', 2026], ['UnitedHealthcare', 'up', 2026]], 'the demo book\'s rate changes');
  eq(R.under.map(u => [u.carrier, u.kind]), [['UnitedHealthcare', 'new'], ['Mutual of Omaha', 'new']], 'and the two paid under the rate');
  const h = M.rtHome(R);
  ok(h.t === '2 policies paid under your rate' && /^\$\d+ under what the carriers usually pay you on those lines\.$/.test(h.d), 'Home: ' + h.t + ' / ' + h.d);
  const cut = M.rtHome({ as_of: '2026-11-18', total: {}, changes: [{ carrier: 'Wellcare', family: 'Part D (PDP)', kind: 'new', basis: 'usd', dir: 'down', from: 70, to: 35, to_year: 2026 }] });
  eq([cut.t, cut.d], ['Wellcare cut its rate on new Part D (PDP)', '$35 for 2026, from $70.'], 'Home: a cut this year');
  eq(M.rtHome({ as_of: '2026-11-18', total: {}, changes: [{ dir: 'down', to_year: 2025 }] }), null, 'Home: last year\'s cut is old news');
  const rows = M.ratesCsvRows(R);
  ok(rows.length > 20 && rows.every(r => r.length === 10) && rows.some(r => r[0] === 'Wellcare' && r[4] === 'Plan year 2026' && r[9] === '-50%'), 'the CSV has a row per carrier, line, kind and year');
}

// Referrals & households (referrals.js -> DATA.referrals): who referred whom, who to thank and ask, household gaps.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<div class="navsec">Clients<\/div>\n\s*<a data-view="clients">[^\n]*\n\s*<a data-view="lists"[^\n]*\n\s*<a data-view="newclients"[^\n]*\n\s*<a data-view="reviews"[^\n]*\n\s*<a data-view="touch"[^\n]*\n\s*<a data-view="referrals"><span class="ic">[^<]*<\/span><span class="lbl">Referrals<\/span><\/a>/.test(html), 'Referrals is a view under Clients, after Clients and Annual Reviews');
  const v = html.slice(html.indexOf('id="view-referrals"'), html.indexOf('<!-- CLIENTS -->'));
  for (const id of ['refCsvBtn', 'refKpis', 'refRecCard', 'refWho', 'refMode', 'refBy', 'refSave', 'refMsg', 'refCliList', 'refByList', 'refThank',
    'refAsk', 'refAskMore', 'refAskCsvBtn', 'refHh', 'refHhCsvBtn', 'refPairsWrap', 'refPairs', 'refPairsMore', 'refTable'])
    ok(v.includes(`id="${id}"`), `the Referrals view has #${id}`);
  ok(/\['\w+',\(\)=>renderPayCal\(\)\],\n  \['\w+',\(\)=>renderReferrals\(\)\],/.test(html), 'render() fills it');
  ok(/<button class="welchip" onclick="gotoView\('referrals'\)">Referrals<\/button>/.test(html), "Home's Dig deeper has it under Clients");
  ok(/\n  referrals:\['[^']+','[^']+'\]/.test(html), 'Search finds it');
  ok(/<div id="cliDetailCross"><\/div>[\s\S]{0,1600}?<div id="cliDetailRef"><\/div>/.test(html) && /renderClientRef\(c\.client\);/.test(html), "a client's page shows who referred them and their household");
  ok(/openClient\(decodeURIComponent\(a\.dataset\.client\),null,'referrals'\)/.test(html) && /referrals:'referrals'/.test(html), 'a client opened from it comes back to it');
  ok(/fetch\('\/api\/referrals',\{method:'POST'/.test(html), 'changes go to /api/referrals');
  ok(/function fuUndo\(\)\{[^\n]*typeof u==='function'/.test(html), 'the toast can undo a referral change');
  const server = read('server.js');
  ok(/if \(url === '\/api\/referrals' && req\.method === 'POST'\) \{\n\s*return handleReferrals\(req, res\);/.test(server)
    && /referrals\.applyAction\(profile\.referrals, o\)/.test(server), 'the desktop server applies a change with referrals.js and saves it in the profile');
  ok(/'\/api\/referrals': function \(init\)[\s\S]{0,300}core\.referrals\.applyAction\(profile\.referrals, o\)/.test(read('mobile/mobile-runtime.js')), 'the phone builds do the same');
  ok(/referrals: __req\('referrals\.js'\)/.test(read('mobile/build.js')), 'the phone builds bundle referrals.js');
  ok(read('desktop/scripts/sync-core.js').includes('"referrals.js"'), 'the Windows app ships referrals.js');
  // the demo book's referrals and households (made up), as the view shows them
  const { summary } = require('../docs/demo-data.js');
  const R = summary().referrals;
  eq([R.totals.referred, R.totals.referrers, R.totals.to_thank, R.totals.households, R.totals.gaps, R.totals.lost], [10, 4, 6, 4, 5, 1], 'the demo book: referrals, thank-yous, households and gaps');
  eq(R.referrers[0].name, 'FICTION, NOAH', 'the top referrer');
  ok(!JSON.stringify(R.state).includes('FICTION'), 'the saved marks carry ids, not names');
  // the Undo toast, the CSVs and the helpers parse
  for (const f of ['refPost', 'refReload', 'refAct', 'refSave', 'refStart', 'renderReferrals', 'renderClientRef', 'exportReferralsCsv', 'exportRefAskCsv', 'exportRefHhCsv'])
    ok(new RegExp('function ' + f + '\\(').test(html), f + ' exists');
}

// Home: referrals & households worth a call (DATA.referrals.home, picked by referrals.js; the same card as HiStak's).
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const page = html, src = html;
  const w = page.slice(page.indexOf('id="welMoney"'), page.indexOf('id="welTrip"'));
  ok(w.includes('<div class="wel-sectlab" id="welRefLab" hidden>Referrals &amp; households</div>') && w.includes('<div class="card wel-ref" id="welRef" hidden></div>'),
    'Home has a Referrals & households card after Money on the table');
  ok(/function renderReferrals\(\)\{\n  renderRefHome\(\);/.test(src), 'it is filled with the referrals, and again after each change');
  ok(/\(function wireRefHome\(\)\{[\s\S]{0,700}openClient\(decodeURIComponent\(a\.dataset\.client\),null,'welcome'\)/.test(html), 'a name on it opens the client; its link opens Referrals');
  ok(/const CLI_BACK=\{[^}]*welcome:'Home'\}/.test(html) && /_cliBackView=CLI_BACK\[from\]\?from:'clients';/.test(html), 'and Back on the client page returns to Home');
  const fnSrc = name => src.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const one = name => src.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[^\\n]*\\}'))[0];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const refCli = name => `<a class="ref-cli" data-client="${esc(encodeURIComponent(name))}">${esc(name)}</a>`;
  const M = new Function('REF_LINE', 'esc', 'titleize', 'fmt0', 'fmtDate', 'chkPlural', 'refCli', 'refBy',
    [one('refHomeLines'), one('refHomeNames'), fnSrc('refHomeRow'), fnSrc('refHomeHtml')].join('\n') + '; return { refHomeLines, refHomeHtml };')(
    { 'Medicare plan': 'Medicare', 'Dental / Vision': 'Dental / vision', 'Hospital / Supplemental': 'Hospital', 'Life / Final Expense': 'Life' },
    esc, esc, v => '$' + Math.round(v).toLocaleString('en-US'), d => d, (k, a, b) => k + ' ' + (k === 1 ? a : b), refCli,
    b => (b.is_client ? refCli(b.name) : `<b>${esc(b.name)}</b>`));
  eq([M.refHomeLines(['Dental / Vision']), M.refHomeLines(['Medicare plan', 'Hospital / Supplemental', 'Life / Final Expense'])], ['dental / vision', 'medicare, hospital or life'], 'lines in words');
  const Rf = require('../referrals.js');
  const H = { calls: [
    { kind: 'thank', by: { id: 'a1', name: 'FICTION, NOAH', is_client: true }, referred: [{ id: 'b', client: 'SPECIMEN, MAYA', first: '2026-09-02' }, { id: 'c', client: 'EXAMPLE, GRACE', first: '2026-02-11' }], net: 3461.89 },
    { kind: 'gap', household: 'h', id: 'd', client: 'EXAMPLE, MAYA', lines: ['Hospital / Supplemental', 'Life / Final Expense'], has: ['EXAMPLE, DAVID'], worth: 820 },
    { kind: 'ask', id: 'e', client: 'TESTER, OLIVE', why: 'with you 2 years, 4 policies in force', referred_before: 0, net: 6149, years: 2 }],
    counts: { thank: 6, cover: 4, ask: 60, pairs: 40 }, top: { id: 'a1', name: 'FICTION, NOAH', is_client: true, count: 4, net: 10265.08, residual_annual: 1530.52 }, noted: true };
  eq(require('../docs/demo-data.js').summary().referrals.home.calls.map(c => [c.kind, c.kind === 'thank' ? c.by.name : c.client]), [['thank', 'FICTION, NOAH'], ['gap', 'EXAMPLE, MAYA'], ['ask', 'TESTER, OLIVE']],
    'the demo book: a referrer to thank, a household member to cover, a client to ask');
  const h = M.refHomeHtml(H);
  ok(/<h3>\d+ [a-z ]+<\/h3>/.test(h) && (h.match(/class="rh-row"/g) || []).length === 3 && h.includes('<a class="rh-open" href="#/referrals">'), 'three calls and a link to Referrals');
  ok(/Top source: <a class="ref-cli"[^>]*>FICTION, NOAH<\/a>, 4 clients, \$10,265 earned/.test(h), 'the top source');
  ok(/rh-tag thank">Thank<\/span><span class="rh-who"><a class="ref-cli"[^>]*>FICTION, NOAH<\/a><\/span><\/div><small>Sent you <a[^>]*>SPECIMEN, MAYA<\/a> and <a[^>]*>EXAMPLE, GRACE<\/a> &middot; \$3,462 so far/.test(h), 'a thank-you names who they sent');
  ok(/No hospital or life with you; EXAMPLE, DAVID has them &middot; usually \$820 up front/.test(h), 'a household gap says what it usually pays');
  ok(h.includes('6 referrals to thank &middot; 4 household members to cover &middot; 60 clients worth asking'), 'how many of each');
  ok(!/undefined|NaN|\sstyle=|\sonclick=/.test(h), 'no blanks, no inline styles or handlers');
  ok(h.includes('<button class="btn ghost rh-done" type="button" data-rh="thanked" data-ids="b,c" aria-label="Thanked FICTION, NOAH for the referral">Thanked</button>')
    && h.includes('data-rh="asked" data-ids="e" aria-label="Asked TESTER, OLIVE for a referral">Asked</button>') && (h.match(/rh-done/g) || []).length === 2,
    'Thanked (everyone the referrer sent) and Asked right on Home; a household gap has no button');
  ok(/async function refHomeDone\(action,ids\)\{\n  ids=\(ids\|\|\[\]\)\.filter\(id=>\/\^\[a-f0-9\]\{12\}\$\/\.test\(id\)\)/.test(src) && /closest\('button\.rh-done'\);\n\s*if\(d\)\{ d\.disabled=true; refHomeDone\(d\.dataset\.rh,/.test(src),
    'a click marks it with the same actions as Referrals (ids checked), with Undo');
  const empty = M.refHomeHtml(Rf.buildReferrals([], null, {}).home);
  ok(empty.includes('Who sends you business?') && empty.includes('>Note a referral <') && !empty.includes('rh-row'), 'empty: says what the card is for and how to start');
  ok(M.refHomeHtml({ calls: [], counts: {}, top: { name: 'Dr. Lee & Co', is_client: false, count: 2, net: 900, residual_annual: 0 }, noted: true }).includes('All caught up</h3>')
    && M.refHomeHtml({ calls: [], counts: {}, top: { name: 'Dr. Lee & Co', is_client: false, count: 2, net: 900, residual_annual: 0 }, noted: true }).includes('<b>Dr. Lee &amp; Co</b>, 2 clients, $900 earned</p>'),
    'caught up: says so, with the top source (escaped)');
  const fresh = M.refHomeHtml({ calls: [{ kind: 'ask', id: 'x', client: 'A, B', why: 'with you 2 years, 1 policy in force', net: 10 }], counts: { ask: 1 }, top: null, noted: false });
  ok(fresh.includes('With you 2 years, 1 policy in force &middot; $10 earned') && fresh.includes('1 client worth asking. Note who referred a client to see who sends you business.'), 'nothing noted yet: the clients to ask, and a nudge');
}

// Chargeback watch (cbwatch.js -> DATA.cbwatch; the same view as HiStak's): advances a carrier could still take back.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="rates">[^\n]*<\/a>\n\s*<a data-view="watch"><span class="ic">[^<]*<\/span><span class="lbl">Chargeback Watch<\/span><\/a>/.test(html), 'Chargeback Watch is a view under Money › Pay, after Pay Rates');
  const v = html.slice(html.indexOf('id="view-watch"'), html.indexOf('<!-- REFERRALS & HOUSEHOLDS'));
  for (const id of ['cwKind', 'cwCsvBtn', 'cwLede', 'cwNote', 'cwKpis', 'cwListCard', 'cwListTitle', 'cwListHint', 'cwTable', 'cwMore', 'cwSched', 'cwCarriers', 'cwLines', 'cwFoot'])
    ok(v.includes(`id="${id}"`), `the Chargeback watch view has #${id}`);
  ok(/\['\w+',\(\)=>renderRates\(\)\],\n  \['\w+',\(\)=>renderCbWatch\(\)\],/.test(html), 'render() fills it');
  ok(/gotoView\('watch'\)" role="button"/.test(html), 'the Money overview has a card for it');
  ok(/\n  watch:\['[^']+','[^']+'\]/.test(html), 'Search finds it');
  ok(/t:'Chargeback watch'[^\n]*view:'watch'\}/.test(html), 'the tour shows it');
  ok(/openClient\(decodeURIComponent\(cli\.dataset\.client\),null,'watch'\)/.test(html) && /watch:'Chargeback watch'/.test(html), 'a client opened from it comes back to it');
  ok(/const cw=cwHome\(DATA\.cbwatch\);\n\s*if\(cw\) cards\.push\(\{t:cw\.t, d:cw\.d, view:'watch'/.test(html), 'Home flags the advances likely to be charged back');
  ok(/const cw=\(\(DATA\.cbwatch&&DATA\.cbwatch\.items\)\|\|\[\]\)\.filter\(mine\);/.test(html), "a client's page lists their advances still in a window");
  ok(/const cbwatch = buildCbWatch\(pols, latestDate, \{ check: carrierCheck \}\)[\s\S]*?\n    cbwatch,\n/.test(read('aggregate.js')), 'the summary carries it (with Carrier Check\'s flags)');
  ok(read('desktop/scripts/sync-core.js').includes('"cbwatch.js"'), 'the Windows app ships cbwatch.js');
  ok(/'referrals\.js', 'cbwatch\.js', 'paycal\.js', 'switches\.js', 'fucheck\.js', 'disputes\.js', 'trueups\.js', 'scorecard\.js', 'ready\.js', 't65\.js', 'reviews\.js', 'plan\.js', 'prospects\.js', 'lapses\.js', 'touch\.js', 'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]\) def\(f, src\(f\)\)/.test(read('mobile/build.js')), 'the phone builds bundle cbwatch.js');
  // Home card and the client line, rendered
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const fmt0 = v => '$' + Math.round(v).toLocaleString('en-US'), fmt = v => '$' + v.toFixed(2);
  const M = new Function('chkPlural', 'fmt0', 'fmt', 'fmtDate', [html.match(/function cwTrouble\(i\)\{[^\n]*\}/)[0], one('cwHome'),
    html.match(/function cwRows\(W,k\)\{[^\n]*\}/)[0]].join('\n') + '; return { cwHome, cwRows };')(
    (k, a, b) => k + ' ' + (k === 1 ? a : b), fmt0, fmt, d => d);
  eq(M.cwHome({ totals: { likely: { count: 0, at_risk: 0 }, check: { count: 0, at_risk: 0 } } }), null, 'nothing showing trouble: no Home card');
  eq(M.cwHome({ totals: { likely: { count: 2, at_risk: 300 }, check: { count: 1, at_risk: 50.4 } } }),
    { t: '3 advances may be charged back', d: '$350 still unearned on them: 2 stopped or replaced, 1 flagged by Carrier Check. A call now may save it.' }, 'the Home card');
  eq(M.cwHome({ totals: { likely: { count: 1, at_risk: 120 }, check: { count: 0, at_risk: 0 } } }).d,
    '$120 still unearned on it: residual stopped or the policy was replaced. A call now may save it.', 'one likely chargeback');
  const W = { items: [{ kind: 'likely' }, { kind: 'early' }, { kind: 'check' }, { kind: 'paying' }] };
  eq([M.cwRows(W, 'trouble').length, M.cwRows(W, 'early').length, M.cwRows(W, 'all').length], [2, 1, 4], 'the filter: trouble, the 3-month window, all');
  for (const f of ['cbwatch.js', 'test/cbwatch.test.js']) {
    const hs = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hs)) ok(fs.readFileSync(hs, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}

// Pay calendar (paycal.js -> DATA.paycal; the same view as HiStak's): when each carrier pays, what's still to come, who's late.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="month">[^\n]*<\/a>\n\s*<a data-view="paycal"><span class="ic">[^<]*<\/span><span class="lbl">Pay Calendar<\/span><\/a>/.test(html), 'Pay Calendar is a view under Money › Pay, after Month Summary');
  const v = html.slice(html.indexOf('id="view-paycal"'), html.indexOf('<!-- REFERRALS & HOUSEHOLDS'));
  for (const id of ['pcCsvBtn', 'pcNote', 'pcKpis', 'pcNowCard', 'pcNowTitle', 'pcNowHint', 'pcNow', 'pcGridCard', 'pcLegend', 'pcGrid', 'pcStmtCard', 'pcStmtHint', 'pcStmts'])
    ok(v.includes(`id="${id}"`), `the Pay calendar view has #${id}`);
  ok(/\['\w+',\(\)=>renderCbWatch\(\)\],\n  \['\w+',\(\)=>renderPayCal\(\)\],/.test(html), 'render() fills it');
  ok(/gotoView\('paycal'\)" role="button"/.test(html), 'the Money overview has a card for it');
  ok(/\n  paycal:\['[^']+','[^']+'\]/.test(html), 'Search finds it');
  ok(/t:'Pay calendar'[^\n]*view:'paycal'\}/.test(html), 'the tour shows it');
  ok(/const pc=pcHome\(DATA\.paycal\);\n\s*if\(pc\) cards\.push\(\{t:pc\.t, d:pc\.d, view:'paycal'/.test(html) && /paycal:'Pay calendar'/.test(html), 'Home flags a late carrier');
  ok(/const pcd=pcDigest\(DATA\.paycal\); if\(pcd\) parts\.push\(pcd\);/.test(html), 'the Overview digest has a line for this month\'s residual');
  ok(/on the <a href="#\/paycal" onclick="gotoView\('paycal'\);return false">Pay calendar<\/a>/.test(html), 'Carrier Check links to it');
  ok(/paycal: buildPayCalendar\(ownRecs, ownRecs\.reduce\(.{10,80}\), \{ statements: _gapDates, missing: activeGaps\.flatMap\(g => g\.expected \|\| \[\]\),\s*next: next12 && \{ ym: next12\.months\[0\]\.ym, carriers: next12\.carriers \},\s*ended: offLine, starting: waiting/.test(read('aggregate.js')), 'the summary carries it, with the Review page\'s missing statements');
  ok(read('desktop/scripts/sync-core.js').includes('"paycal.js"'), 'the Windows app ships paycal.js');
  ok(/'cbwatch\.js', 'paycal\.js', 'switches\.js', 'fucheck\.js', 'disputes\.js', 'trueups\.js', 'scorecard\.js', 'ready\.js', 't65\.js', 'reviews\.js', 'plan\.js', 'prospects\.js', 'lapses\.js', 'touch\.js', 'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]\) def\(f, src\(f\)\)/.test(read('mobile/build.js')), 'the phone builds bundle paycal.js');
  // the helpers, rendered
  const one = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const line = name => html.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[^\\n]*\\}'))[0];
  const fmt0 = v => '$' + Math.round(v).toLocaleString('en-US');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const CC = { carriers: [{ carrier: 'Batch Co', batch: true }] };
  const M = new Function('DATA', 'fmt0', 'esc', 'MONTHS', [one('pcK'), line('pcMon'), one('pcDay'), line('pcRange'), line('pcOverdue'), line('pcBatch'), one('pcHome'), one('pcDigest')].join('\n')
    + '; return { pcK, pcMon, pcDay, pcRange, pcOverdue, pcHome, pcDigest };')({ carrier_check: CC }, fmt0, s => String(s), MONTHS);
  eq([M.pcK(318.4), M.pcK(1193), M.pcK(12840), M.pcK(-50)], ['$318', '$1.2k', '$13k', '-$50'], 'calendar cells: short amounts');
  eq([M.pcRange({ from: '2026-12-08', to: '2026-12-14' }), M.pcRange({ from: '2026-11-25', to: '2026-11-25' }), M.pcRange({ from: '2026-12-28', to: '2027-01-03' })],
    ['Dec 8–14', 'Nov 25', 'Dec 28 – Jan 3'], 'date ranges');
  const NS = { next_statements: ['2026-11-25', '2026-12-02', '2026-12-09'] };
  eq([M.pcOverdue(NS, '2026-11-26'), M.pcOverdue(NS, '2026-11-27'), M.pcOverdue(NS, '2026-12-05')], [[], ['2026-11-25'], ['2026-11-25', '2026-12-02']], 'a statement is overdue two days after its date');
  const late = { carrier: 'Late Co', status: 'late', when: 'Once a month, usually the 8th–14th', late_for: 'usually in by Nov 21', usual: 410 };
  eq(M.pcHome({ carriers: [{ carrier: 'Paid Co', status: 'paid' }] }), null, 'nothing late: no Home card');
  eq(M.pcHome({ carriers: [{ ...late, carrier: 'Batch Co' }] }), null, 'Carrier Check already flags the late carrier payment: no second card');
  eq(M.pcHome({ carriers: [late] }), { t: 'Late Co’s residual is late', d: 'Once a month, usually the 8th–14th; usually in by Nov 21. About $410 a month: ask Late Co before you call clients.' }, 'the Home card');
  eq(M.pcHome({ carriers: [late, { ...late, carrier: 'Other Co', usual: 90 }] }).t, '2 carriers’ residual is late', 'two late carriers');
  const P = { current: '2026-11', totals: { paid: 2270, to_come: 1349 }, carriers: [late, { carrier: 'Due Co', status: 'due', due_by: '2026-11-30' }] };
  ok(M.pcDigest(P).startsWith('Residual in Nov: <b>$2,270</b> so far, about <b>$1,349</b> still to come (Due Co by Nov 30); <b class="neg">Late Co late</b>.'), 'the digest line');
  eq(M.pcDigest({ current: null, carriers: [] }), '', 'no residual: no digest line');
  // the demo book (made up): Humana pays once a month, Wellcare is due, Mutual of Omaha is late
  const { summary } = require('../docs/demo-data.js');
  const D = summary().paycal, C = name => D.carriers.find(c => c.carrier === name);
  eq([C('Humana').kind, C('Humana').when, C('Wellcare').status, C('Mutual of Omaha').status], ['monthly', 'Once a month, usually the 8th–14th', 'due', 'late'], 'the demo book\'s pay calendar');
  for (const f of ['paycal.js', 'test/paycal.test.js']) {
    const hs = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hs)) ok(fs.readFileSync(hs, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}


// Plan changes (switches.js -> DATA.switches; the same view as HiStak's): a client's move to a new policy and what it did to
// your pay. And Follow-ups x Carrier Check (fucheck.js -> each follow-up's check; the same note as HiStak's).
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const page = html, js = html;
  ok(/<a data-view="referrals">[^\n]*<\/a>\n\s*<a data-view="t65"[^\n]*<\/a>\n\s*<a data-view="prospects"[^\n]*<\/a>\n\s*<a data-view="periods"[^\n]*<\/a>\n\s*<a data-view="soa"[^\n]*<\/a>\n\s*<a data-view="switches"><span class="ic">[^<]*<\/span><span class="lbl">Plan Changes<\/span><\/a>/.test(page), 'Plan Changes is a view under Clients, after Referrals, Turning 65, Prospects, Enrollment Periods and Scope of Appointment');
  const v = page.slice(page.indexOf('id="view-switches"'), page.indexOf('<!-- REFERRALS & HOUSEHOLDS'));
  for (const id of ['swYear', 'swCsvBtn', 'swNote', 'swKpis', 'swListCard', 'swListTitle', 'swKind', 'swListHint', 'swTable', 'swMore', 'swFlows', 'swCarriers'])
    ok(v.includes(`id="${id}"`), `the Plan changes view has #${id}`);
  ok(/\['\w+',\(\)=>renderReferrals\(\)\],\n  \['\w+',\(\)=>renderSwitches\(\)\],/.test(js), 'render() fills it');
  ok(/<button class="welchip" onclick="gotoView\('switches'\)">Plan Changes<\/button>/.test(page), "Home's Dig deeper has it under Clients");
  ok(/\n  switches:\['[^']+','[^']+'\]/.test(js), 'Search finds it');
  ok(/t:'Plan changes'[^\n]*view:'switches'\}/.test(js), 'the tour shows it');
  ok(/switches:'Plan changes'/.test(js), 'Back from a client opened here says where it returns');
  ok(/const switches = buildSwitches\(records, latestDate, \{ parts, family: productFamily, rhythm: pace \}\);\n  applyMoves\(pols, switches\);/.test(rd('aggregate.js'))
    && /\n    switches,\n/.test(rd('aggregate.js')), 'the summary carries it, built before the loss counts so a move counts as the replacement');
  {
    const agg = rd('aggregate.js');
    ok(agg.indexOf('applyMoves(pols, switches)') < agg.indexOf('const residualStopPols') && agg.indexOf('applyMoves(pols, switches)') < agg.indexOf('const followups = buildFollowups'),
      'moves are applied before the rewrite split, persistency and Follow-ups');
    ok(/followups\.moved = movedList\(everybody, latestDate, \{ stopDays: RECENT_STOP_DAYS, cbDays: RECENT_CB_DAYS \}\);/.test(agg), 'Follow-ups carries the moved clients');
    ok(/\.\.\.\(p\.moved \? \{ moved: p\.moved\.note \} : \{\}\)/.test(agg), "client history's rewritten event carries the move");
    const fr = js.match(/function renderFollowups\(\)[\s\S]*?\n\}/)[0];
    ok(/\$\('#fuMoved'\)[^\n]*fuMovedHtml\(\)/.test(fr), 'Follow-ups draws Moved, not lost under the call list');
    ok(page.includes('<div id="fuMoved"></div>'), 'the Follow-ups view has #fuMoved');
    const mh = js.match(/function fuMovedHtml\(\)[\s\S]*?\n\}/)[0];
    ok(/esc\(r\.note\)/.test(mh) && /titleize\(r\.client\)/.test(mh), 'each moved row shows its note, escaped');
    ok(/fuOpenMoved\(\$\{i\}\)/.test(mh) && /gotoView\('switches'\)/.test(mh), 'a moved row opens the client; the card links to Plan changes');
    ok(/e\.moved\?\{t:`Moved to \$\{histPolLabel\(to\)\}`/.test(js), "client history says Moved to, not Rewritten as");
    ok(/#view-followups \.hint\{font-size:12\.5px;line-height:1\.5;color:var\(--on-surface-var\)\}/.test(page), "Follow-ups' footnotes read as small print, not body text");
  }
  ok(/linkCarrierCheck\(followups\.items, carrierCheck\);/.test(rd('aggregate.js')), 'follow-ups are linked to Carrier Check in the summary');
  ok(/\$\{fuChkHtml\(it\)\}/.test(js.match(/function fuItemHtml\([\s\S]*?\n\}/)[0]), 'a follow-up shows its Carrier Check note');
  ok(!/onclick/.test(js.slice(js.indexOf('function fuChkHtml('), js.indexOf('function fuItemHtml('))) && /a\.fu-chk-a/.test(js), 'its link carries the carrier as data (a delegated listener opens Carrier Check)');
  ok(rd('desktop/scripts/sync-core.js').includes('"switches.js", "fucheck.js"'), 'the Windows app ships switches.js and fucheck.js');
  ok(/'paycal\.js', 'switches\.js', 'fucheck\.js', 'disputes\.js', 'trueups\.js', 'scorecard\.js', 'ready\.js', 't65\.js', 'reviews\.js', 'plan\.js', 'prospects\.js', 'lapses\.js', 'touch\.js', 'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]\) def\(f, src\(f\)\)/.test(rd('mobile/build.js')), 'the phone builds bundle them');
  // the helpers, rendered on synthetic changes
  const one = name => js.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const line = name => js.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[^\\n]*\\}'))[0];
  const fmt0 = x => '$' + Math.round(x).toLocaleString('en-US'), fmt = x => '$' + Number(x).toFixed(2);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const M = new Function('DATA', 'fmt0', 'fmt', 'esc', [js.match(/const SW_FLAG=\{[^\n]*\};/)[0], js.match(/const SW_KIND=\{[^\n]*\};/)[0], 'let _swYear=null, _swKind="all";',
    line('swYearNow'), line('swCheck'), line('swRows'), line('swSigned'), line('swLine'), one('swWhy'), one('fuChkHtml'), 'function chkRoute(c){ return "#/check/"+encodeURIComponent(c); } function jsArg(s){ return esc("\'"+s+"\'"); }'].join('\n')
    + '; return { swYearNow, swRows, swSigned, swWhy, fuChkHtml, setYear: y => { _swYear = y; } };')({}, fmt0, fmt, esc);
  const it = (o) => Object.assign({ client: 'TEST, A', year: 2026, carrier_changed: true, change: 'like', advance: 330, clawed: -151, flags: [],
    from: { carrier: 'UnitedHealthcare', family: 'Medicare Advantage' }, to: { carrier: 'Humana', family: 'Medicare Advantage' } }, o);
  const W = { years: [2026, 2025], items: [it({ flags: ['like_new', 'clawed', 'twice', 'waiting'] }), it({ carrier_changed: false }), it({ year: 2025, flags: ['renewal'] })] };
  eq(M.swYearNow(W), '2026', 'opens on the newest year with a change');
  M.setYear('all'); eq(M.swYearNow(W), 'all', '... or every year when picked');
  M.setYear('2019'); eq(M.swYearNow(W), '2026', '... and a year with no change falls back to the newest');
  eq([M.swRows(W, '2026', 'all').length, M.swRows(W, '2026', 'check').length, M.swRows(W, 'all', 'carrier').length], [2, 1, 2], 'filters: year, to check, new carrier');
  eq([M.swSigned(295.4), M.swSigned(-66.35), M.swSigned(0)], ['+$295', '−$66', '$0'], 'signed amounts');
  eq(M.swWhy(W.items[0]), 'Medicare Advantage to Medicare Advantage is a like-plan change: under CMS rules it usually earns renewal, not a new initial commission, so Humana may take back part of the $330.00. '
    + 'UnitedHealthcare charged back $151.00 on the old policy. The client’s second change in this line within a year: carriers watch for churn, and an early change risks a chargeback. The new policy hasn’t paid residual yet.', 'why it\'s worth a look, in plain words');
  eq(M.swWhy(W.items[2]), 'Paid at the renewal rate, as CMS has it for a like-plan change: no new initial commission.', 'a like-plan change paid at renewal');
  eq(M.fuChkHtml({ kind: 'lapse' }), '', 'a follow-up Carrier Check doesn\'t flag: no note');
  const note = M.fuChkHtml({ check: { kind: 'missed', label: 'Missed', carrier: 'Aetna', gap: 63.99, ask: 'carrier', batch: false, why: 'w' } });
  ok(note.includes('Carrier Check: Missed</span> <span class="fu-chk-t">Check with Aetna first: $64 that should have come in may be a late payment, not the client leaving.</span>') && /Open Carrier Check/.test(note), 'missed residual: may be the carrier\'s late payment, with a link');
  ok(/Check with Humana first: it may be a late carrier payment\. It missed most of its policies at once\./.test(M.fuChkHtml({ check: { kind: 'missed', label: 'Missed', carrier: 'Humana', gap: 0, ask: 'carrier', batch: true } })), 'a batch reads as a late carrier payment');
  ok(M.fuChkHtml({ check: { kind: 'short', label: 'Paid less', carrier: 'Aetna', ask: 'review', why: 'Paid <less>' } }).includes('Carrier Check: Paid less</span> <span class="fu-chk-t">Paid &lt;less&gt;'), 'a short payment shows Carrier Check\'s reason, escaped');
  // the demo book (made up)
  const DEMO = require('../docs/demo-data.js').summary();
  const D = DEMO.switches;
  ok(D.items.length >= 8 && D.totals.flags.like_new >= 1 && D.totals.flags.clawed >= 1 && D.totals.flags.twice >= 1, 'the demo book has plan changes to show');
  ok(DEMO.followups.items.some(i => i.check && i.check.kind === 'missed' && i.check.ask === 'carrier'), 'the demo book has a follow-up Carrier Check flags');
  for (const f of ['switches.js', 'fucheck.js', 'test/switches.test.js']) {
    const o = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(o)) ok(fs.readFileSync(o, 'utf8') === rd(f), f + ' is the same file as HiStak\'s');
  }
}

// Carrier disputes (disputes.js -> DATA.disputes; the same view as HiStak's): what you've raised with a carrier, chased
// and recovered; saved through /api/disputes (desktop, phone) and linked to Carrier Check and the client's page.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const js = html;
  ok(/<a data-view="check">[^\n]*<\/a>\n\s*<a data-view="disputes"><span class="ic">[^<]*<\/span><span class="lbl">Disputes<\/span><\/a>/.test(html), 'Disputes is a view under Money › Pay, after Carrier Check');
  const v = html.slice(html.indexOf('id="view-disputes"'), html.indexOf('<!-- PAY RATES'));
  for (const id of ['dpShow', 'dpNewBtn', 'dpCsvBtn', 'dpNote', 'dpKpis', 'dpFormCard', 'dpForm', 'dpCarrier', 'dpPolicy', 'dpPolHint', 'dpKind', 'dpAmount', 'dpRaised', 'dpRef', 'dpNoteIn', 'dpMsg',
    'dpCarrierList', 'dpPolicyList', 'dpListCard', 'dpListTitle', 'dpListHint', 'dpList', 'dpMore', 'dpSuggestCard', 'dpSuggest', 'dpCarriers'])
    ok(v.includes(`id="${id}"`), `the Disputes view has #${id}`);
  ok([...v.matchAll(/<input id="(dp[A-Za-z]+)"/g)].every(m => new RegExp(`<label class="dp-field[^"]*"><span>[^<]+</span><input id="${m[1]}"`).test(v)), 'every form field sits in its label');
  ok(/\['\w+',\(\)=>renderSwitches\(\)\],\n  \['\w+',\(\)=>renderDisputes\(\)\],/.test(js), 'render() fills it');
  ok(/gotoView\('disputes'\)" role="button"/.test(html), 'the Money overview has a card for it');
  ok(/\n  disputes:\['[^']+','[^']+'\]/.test(js) && /label:'New carrier dispute'[^\n]*dpOpenForm\(\)/.test(js), 'Search finds it, and starts a new one');
  ok(/t:'Carrier disputes'[^\n]*view:'disputes'\}/.test(js), 'the tour shows it');
  ok(/disputes:'Carrier disputes'/.test(js), 'Back from a client opened here says where it returns');
  ok(/const dp=dpHome\(DATA\.disputes\);\n\s*if\(dp\) cards\.push\(\{t:dp\.t, d:dp\.d, view:'disputes'/.test(js) && /WEL_MORE_NAME=\{[^}]*disputes:'Disputes'/.test(js), 'Home has a card for disputes to chase or mark paid');
  ok(/\$\{chkDisputeHtml\(i,c\)\}/.test(js) && /button\.chk-raise/.test(js) && /c\.dispute\?/.test(js), 'Carrier Check rows say Disputed, or offer Raise it (a batch miss once for the carrier)');
  ok(/DATA\.disputes\.items\)\|\|\[\]\)\.filter\(x=>x\.open&&mine\(x\)\)/.test(js), "a client's page lists their open disputes");
  const block = js.slice(js.indexOf('// ================= CARRIER DISPUTES'), js.indexOf('// ================= PAY RATES'));
  ok(!/onclick=/.test(block), 'the disputes list, panels and suggestions carry data-act (one delegated listener), no inline handlers');
  ok(/fetch\('\/api\/disputes',\{method:'POST'/.test(block) && /action:'restore',id/.test(block), 'changes POST to /api/disputes, with Undo through restore');
  // server and phone
  ok(/if \(url === '\/api\/disputes' && req\.method === 'POST'\) \{\n\s*return handleDisputes\(req, res\);/.test(rd('server.js')) && /disputes\.applyAction\(profile\.disputes, o\)/.test(rd('server.js')), 'the server applies one change at a time to the profile');
  ok(/'\/api\/disputes': function/.test(rd('mobile/mobile-runtime.js')) && /core\.disputes\.applyAction\(profile\.disputes, o\)/.test(rd('mobile/mobile-runtime.js')), 'the phone builds do the same');
  ok(/disputes: __req\('disputes\.js'\)/.test(rd('mobile/build.js')) && rd('desktop/scripts/sync-core.js').includes('"fucheck.js", "disputes.js"'), 'the phone builds and the Windows app ship disputes.js');
  ok(/const disputes = buildDisputes\(records, latestDate, \{ state: \(config\.profile \|\| \{\}\)\.disputes, today: config\.today, pols, check: carrierCheck \}\);\n  linkDisputes\(carrierCheck, disputes\);/.test(rd('aggregate.js'))
    && /\n    disputes,\n/.test(rd('aggregate.js')), 'the summary carries the disputes and links them to Carrier Check');
  // the helpers, on synthetic disputes
  const one = name => js.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0];
  const line = name => js.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[^\\n]*\\}'))[0];
  const fmt0 = x => '$' + Math.round(x).toLocaleString('en-US'), fmt = x => '$' + Number(x).toFixed(2);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = iso => { const p = String(iso).split('-').map(Number); return `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`; };
  const M = new Function('DATA', 'fmt0', 'fmt', 'esc', 'fmtDate', [js.match(/function dpData\(\)\{[\s\S]*?\}\}; \}/)[0], line('dpRows'), line('dpPlusDays'), line('dpDays'), one('dpRaw'), one('dpWhen'), one('dpHome'),
    'function refPlain(s){ return s; }'].join('\n') + '; return { dpRows, dpRaw, dpWhen, dpHome, dpDays };')({ disputes: { statuses: { paid: 'Paid', denied: 'Denied' } } }, fmt0, fmt, esc, fmtDate);
  const I = o => Object.assign({ id: 'd1', carrier: 'Humana', kind: 'missed', raised: '2026-11-02', status: 'open', open: true, next: '2026-11-16', log: [{ date: '2026-11-02', event: 'raised', note: '' }], days: 29 }, o);
  const L = { items: [I({}), I({ id: 'd2', looks_paid: true, chase: false, since: { amount: 96, count: 2, last: '2026-11-11' } }), I({ id: 'd3', open: false, status: 'paid', closed: '2026-11-20', next: null })] };
  L.items[0].chase = true;
  eq(['open', 'chase', 'closed', 'all'].map(k => M.dpRows(L, k).map(i => i.id).join()), ['d1,d2', 'd1,d2', 'd3', 'd1,d2,d3'], 'filters: open, to do (chase or looks paid), closed, all');
  eq(M.dpRaw(I({ policy_key: 'abcdefabcdef', amount: 120, ref: 'CS-1', note: 'n', log: [{ date: '2026-11-02', event: 'raised', note: '' }, { date: '2026-11-20', event: 'chased', note: 'x' }] })),
    { carrier: 'Humana', kind: 'missed', raised: '2026-11-02', status: 'open', log: [['2026-11-02', 'raised'], ['2026-11-20', 'chased', 'x']], policy: 'abcdefabcdef', amount: 120, ref: 'CS-1', note: 'n', next: '2026-11-16' }, 'Undo sends the dispute back as saved');
  eq([M.dpWhen(L.items[0], '2026-12-01'), M.dpWhen(I({ chase: true, next: '2026-12-01' }), '2026-12-01'), M.dpWhen(L.items[1], '2026-12-01'),
    M.dpWhen(I({ status: 'waiting', next: '2026-12-18' }), '2026-12-01'), M.dpWhen(I({}), '2026-12-01'), M.dpWhen(L.items[2], '2026-12-01')],
    ['Chase: 15 days overdue', 'Chase today', 'Paid since: $96', 'Check back Dec 18', 'Next chase Nov 16', 'Paid Nov 20, 2026'], 'when each one is due, in plain words');
  eq(M.dpHome({ totals: {}, items: [] }), null, 'Home: nothing due, no card');
  const h = M.dpHome({ totals: { chase: 1, looks_paid: 1 }, items: L.items.slice().reverse().filter(i => i.open).reverse().sort((a, b) => (b.looks_paid ? 1 : 0) - (a.looks_paid ? 1 : 0)) });
  ok(h.t === '1 dispute looks paid · 1 to chase' && /Humana paid \$96 on the policy since you raised it\. Mark it paid\./.test(h.d), 'Home: what looks paid leads');
  // the demo book (made up)
  const DM = require('../docs/demo-data.js').summary().disputes;
  ok(DM.totals.open >= 3 && DM.totals.closed >= 4 && DM.totals.looks_paid >= 1 && DM.totals.chase >= 1 && DM.items.some(i => i.status === 'waiting'), 'the demo book has open, closed, looks-paid, due and waiting disputes');
  ok(DM.suggest.some(s => s.batch) && DM.suggest.some(s => !s.batch), 'and Carrier Check items not raised yet, one for the carrier that missed at once');
  for (const f of ['disputes.js', 'test/disputes.test.js']) {
    const o = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(o)) ok(fs.readFileSync(o, 'utf8') === rd(f), f + ' is the same file as HiStak\'s');
  }
}
// The menu: Home, Overview, Review and Follow-ups, then Money (Pay, Production, Taxes & costs), Book (Book, Outlook,
// Analysis) and Clients (three links). Same structure as HiStak's menu.
{
  const ok = (c, m) => { assert.ok(c, m); n++; };
  const nav = html.slice(html.indexOf('<nav class="nav" id="nav">'), html.indexOf('</nav>'));
  const tops = [...nav.matchAll(/<div class="navsec">([^<]+)<\/div>|<div class="navgroup" data-group="([a-z]+)">|\n    <a data-view="([a-z0-9-]+)"/g)]
    .map(m => m[1] ? '#' + m[1] : m[2] ? '[' + m[2] + ']' : m[3]);
  assert.deepStrictEqual(tops, ['welcome', 'overview', 'review', 'followups', 'agenda', '#Money', '[money]', '[production]', '[taxes]', '#Book', '[book]', '[outlook]', '[analysis]',
    '#Clients', 'clients', 'lists', 'newclients', 'reviews', 'touch', 'referrals', 't65', 'prospects', 'periods', 'soa', 'switches'], 'the menu: five daily links (Agenda after Follow-ups), then Money, Book and Clients'); n++;
  const group = g => { const i = nav.indexOf(`data-group="${g}"`); const b = nav.slice(i, nav.indexOf('</div>\n    </div>', i));
    return { label: (b.match(/<span class="lbl">([^<]+)<\/span><span class="arrow">/) || [])[1], views: [...b.matchAll(/<a data-view="([a-z-]+)"/g)].map(m => m[1]) }; };
  const want = {
    money: ['Pay', ['cat-money', 'month', 'paycal', 'check', 'disputes', 'apps', 'rates', 'watch']],
    production: ['Production', ['cat-production', 'newbusiness', 'residuals', 'cumulative', 'carriers', 'products', 'bonuses', 'chargebacks']],
    taxes: ['Taxes &amp; costs', ['cat-taxes', 'taxes', 'yearend', 'expenses', 'cashflow']],
    book: ['Book', ['cat-book', 'value', 'retention', 'scorecard', 'policies', 'audit']],
    outlook: ['Outlook', ['cat-outlook', 'grow', 'projections', 'forecast', 'goals', 'season', 'ready', 'convention']],
    analysis: ['Analysis', ['cat-analysis', 'plan', 'insights', 'compare', 'downline']] };
  for (const [g, [label, views]] of Object.entries(want)) {
    const G = group(g);
    assert.deepStrictEqual([G.label, G.views], [label, views], `the ${label} group lists its hub and pages`); n++;
    ok(views.length <= 8, `${label}: at most seven pages under its overview, so an open group fits the screen`);
    const hub = html.slice(html.indexOf(`id="view-cat-${g}"`), html.indexOf('</section>', html.indexOf(`id="view-cat-${g}"`)));
    assert.deepStrictEqual([...hub.matchAll(/gotoView\('([a-z]+)'\)" role="button"/g)].map(m => m[1]), views.slice(1), `the ${label} overview has a card for each page, in menu order`); n++;
    ok(hub.includes(`id="hubKpis-${g}"`) && (g === 'analysis' || new RegExp(`\\n    ${g}:\\[\\[`).test(html)), `the ${label} overview has its summary strip`);
  }
  const all = [...nav.matchAll(/data-view="([a-z0-9-]+)"/g)].map(m => m[1]);
  ok(all.length === new Set(all).size, 'each page is in the menu once');
  ok(!html.includes('id="view-cat-records"') && /const NAV_MOVED=\{'cat-records':'cat-book'\};/.test(html)
    && /else if\(NAV_MOVED\[r\.view\]\)\{ try\{ history\.replaceState\(null,'','#\/'\+NAV_MOVED\[r\.view\]\); \}catch\(e\)\{\} gotoView\(NAV_MOVED\[r\.view\]\); \}/.test(html),
    'Records joined Book: an old #/cat-records address opens the Book overview');
  ok(/\.navgroup-header\{display:flex\}\n  \.navgroup-items\{[^}]*\}\n  \.navgroup\.collapsed \.navgroup-items\{display:none\}/.test(html), "on a phone the menu's groups open one at a time");
  ok(/body\.nav-open \.layout\{z-index:30\}/.test(html), 'the open phone menu sits over the app bar');
  ok(/type:'view',path:where\(a\),sub:where\(a\)\|\|'view',/.test(html) && /x\.path\?\.9\*srchLabel\(qw,x\.label\+' '\+x\.path\):0/.test(html), 'Search shows where each page sits in the menu, and searches that too');
  ok(!/Under <b>Business<\/b>|Under <b>Book &amp; clients<\/b>/.test(html), 'the tour names the menu as it is');
  ok(/<div class="wel-browse">[\s\S]*?<span class="wb-h">Money<\/span>[\s\S]*?<span class="wb-h">Book<\/span>[\s\S]*?<span class="wb-h">Clients<\/span>/.test(html), "Home's Dig deeper follows Money / Book / Clients");
}
// Carrier scorecard (scorecard.js -> DATA.scorecard; the same view as HiStak's): each carrier marked on what happens
// after the sale, with a grade.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="retention">[^\n]*<\/a>\n\s*<a data-view="scorecard" title="Carrier scorecard"><span class="ic">[^<]+<\/span><span class="lbl">Scorecard<\/span><\/a>/.test(html), 'Carrier Scorecard is under Book, after Retention');
  const v = html.slice(html.indexOf('id="view-scorecard"'), html.indexOf('<!-- BOOK VALUE -->'));
  ok(['scShow', 'scCsvBtn', 'scNote', 'scKpis', 'scList', 'scTableCard', 'scTable'].every(id => v.includes(`id="${id}"`)), 'the view has its filter, CSV, note, summary, cards and table');
  ok(/<h2 class="section">Carrier scorecard<\/h2>/.test(v) && /not a rating of the carrier/.test(v), 'a heading, and the page says what the grade is');
  ok(/\['\w+',\(\)=>renderDisputes\(\)\],\n  \['\w+',\(\)=>renderScorecard\(\)\],/.test(html), 'the view is drawn with the rest');
  ok(/\n  scorecard:\['[^']+','[^']+'\]/.test(html), 'Search finds it');
  ok(/view:'scorecard'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'the tour shows it');
  ok(/summary\.scorecard = buildScorecard\(pols, latestDate, \{ check: carrierCheck, paycal: summary\.paycal, cbwatch: summary\.cbwatch, disputes, earlier: earlierPaid \}\);\n/.test(read('aggregate.js')), 'the summary carries it');
  ok(read('desktop/scripts/sync-core.js').includes('"scorecard.js"'), 'the Windows app ships scorecard.js');
  ok(/'disputes\.js', 'trueups\.js', 'scorecard\.js', 'ready\.js', 't65\.js', 'reviews\.js', 'plan\.js', 'prospects\.js', 'lapses\.js', 'touch\.js', 'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]\) def\(f, src\(f\)\)/.test(read('mobile/build.js')), 'the phone builds bundle scorecard.js');
  ok(/"test": "[^"]*node test\/scorecard\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  // the page's helpers, run against a made-up scorecard
  const start = html.indexOf('var _scShow='), end = html.indexOf('function scorecardCsvRows(');
  const M = new Function('esc', 'fmt0', 'chkPlural', `${html.slice(start, end)}; return { scRows, scFill, scList, scCardHtml, SC_W };`)(
    s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), x => '$' + Math.round(x).toLocaleString('en-US'), (k, a, b) => k + ' ' + (k === 1 ? a : b));
  const S = { carriers: [{ verdict: 'strong' }, { verdict: 'watch' }, { verdict: 'new' }, { verdict: 'fine' }] };
  eq([M.scRows(S, 'all').length, M.scRows(S, 'strong').length, M.scRows(S, 'watch').length], [4, 1, 1], 'the filter: all, strong, watch');
  eq([M.scFill(null), M.scFill(95), M.scFill(65), M.scFill(45), M.scFill(10)], ['', 'f-good', 'f-ok', 'f-warn', 'f-bad'], 'bar colours by mark');
  eq([M.scList(['A']), M.scList(['A', 'B']), M.scList(['A', 'B', 'C', 'D'])], ['A', 'A and B', 'A, B and 2 more'], 'names in a sentence');
  const dims = [{ key: 'stay', label: 'Clients stay' }, { key: 'keep', label: 'Advances kept' }];
  const card = M.scCardHtml({ carrier: 'Acme <Life>', grade: 'B', score: 77, verdict: 'fine', verdict_label: 'Fine', policies: 4, families: [{ family: 'Med Supp', n: 4 }],
    marks: { stay: { score: 0, value: '50%', text: 'x' }, keep: { score: null, value: '—', text: 'Too few' } }, residual_year: 1200, share: 40, written_12: 2, written_prev: 1, avg_advance: 300,
    at_risk: 0, likely: 0, check: { count: 2 }, disputes: { open: 0 }, pays: null, notes: [{ tone: 'bad', text: 'Late <now>' }] }, dims);
  ok(card.includes('Acme &lt;Life>') && card.includes('Late &lt;now>') && !card.includes('<Life>'), 'carrier names and notes are escaped');
  ok(/class="sc-grade  g-B"/.test(card) && /Fine <span class="sc-score">&middot; 77<\/span>/.test(card), 'the grade and verdict');
  ok(card.includes(`<div class="sc-fill f-bad" ${M.SC_W(3)}></div>`), 'a mark of 0 still shows a sliver of red');
  ok(/class="sc-mark sc-na"[^>]*><span class="sc-ml">Advances kept<\/span><div class="sc-track" role="img" aria-label="Advances kept: not marked yet"><\/div>/.test(card), 'a mark with too little to go on is an empty track');
  ok(/<a href="#\/check" class="sc-go" data-go="check">2 payments to chase &rarr;<\/a>/.test(card) && !card.includes('data-go="watch"'), 'links to the pages behind the card, only where there is something there');
  for (const f of ['scorecard.js', 'test/scorecard.test.js']) {
    const hs = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hs)) ok(fs.readFileSync(hs, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Home: carriers to watch (scorecard.js scorecardHome -> DATA.scorecard.home); Ready to sell (ready.js -> DATA.ready),
// its page and its Home card. The same files and tests as HiStak's.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const fmt0 = x => '$' + Math.round(x).toLocaleString('en-US'), plural = (k, a, b) => k + ' ' + (k === 1 ? a : b);
  // carriers to watch
  ok(/<div class="wel-sectlab" id="welScLab" hidden>Carriers to watch<\/div>\n\s*<div class="card wel-sc" id="welSc" hidden><\/div>/.test(html), 'Home has a Carriers to watch card, hidden until there is one');
  ok(/renderScHome\(\);   \/\/ carriers the scorecard marks Watch/.test(html), 'Home draws it');
  const scStart = html.indexOf('function scHomeHtml('), scEnd = html.indexOf('// Open the scorecard on Watch');
  const SH = new Function('esc', 'fmt0', 'chkPlural', 'scGradeBadge', `${html.slice(scStart, scEnd)}; return { scHomeHtml };`)(esc, fmt0, plural, c => `<span class="sc-grade g-${c.grade}">${c.grade}</span>`);
  const card = SH.scHomeHtml({ count: 5, more: 1, residual_year: 4200, share: 31, carriers: [{ carrier: 'Acme <Life>', grade: 'D', residual_year: 4200, likely: 2, reason: { label: 'Advances kept', text: '2 advances <charged> back.' } }] });
  ok(card.includes('5 carriers to watch') && card.includes('$4,200 a year of your residual (31% of yours) is with them'), 'how many, and the residual riding on them');
  ok(card.includes('<b>Acme &lt;Life></b>') && card.includes('<span class="sch-why">Advances kept</span> &middot; 2 advances &lt;charged> back.'), 'each carrier with its main reason, escaped');
  ok(card.includes('data-carrier="Acme%20%3CLife%3E"') && card.includes('2 likely chargebacks') && /And 1 more on the <a class="sch-open"/.test(card), 'a link per carrier, likely chargebacks, the rest counted');
  ok(/function scHomeOpen\(carrier\)\{\n  gotoView\('scorecard'\); scPick\(carrier\?'watch':'all'\);/.test(html), 'a carrier opens the scorecard on Watch');
  // Ready to sell
  ok(/<a data-view="season">[^\n]*<\/a>\n\s*<a data-view="ready" title="Licenses, AHIP and carrier certifications"><span class="ic">[^<]+<\/span><span class="lbl">Ready to Sell<\/span><\/a>/.test(html), 'Ready to Sell is under Outlook, after AEP & OEP');
  const v = html.slice(html.indexOf('id="view-ready"'), html.indexOf('<!-- CARRIER SCORECARD'));
  ok(['rdNewBtn', 'rdCsvBtn', 'rdKpis', 'rdFormCard', 'rdForm', 'rdKind', 'rdState', 'rdLabel', 'rdExpires', 'rdNoteIn', 'rdYear', 'rdCarrierForm', 'rdCarrierIn', 'rdDated'].every(id => v.includes(`id="${id}"`)), 'the view has its summary, form, plan-year list and licenses');
  ok(/<h2 class="section">Ready to sell<\/h2>/.test(v) && /no license or policy numbers/.test(v), 'a heading, and the page says what it keeps');
  ok(/\['\w+',\(\)=>renderScorecard\(\)\],\n  \['\w+',\(\)=>renderReady\(\)\],/.test(html), 'the view is drawn with the rest');
  ok(/\n  ready:\['[^']+','[^']+'\]/.test(html) && /view:'ready'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/<div class="wel-sectlab" id="welRdLab" hidden>Ready to sell<\/div>\n\s*<div class="card wel-rd" id="welRd" hidden><\/div>/.test(html) && /renderRdHome\(\);/.test(html), 'Home has a Ready to sell card, hidden when nothing is due');
  ok(/summary\.ready = buildReady\(\(config\.profile \|\| \{\}\)\.ready, pols, \{ today: config\.today, monthly: value\.monthly_residual, annual: annualResidual \}\);/.test(read('aggregate.js')), 'the summary carries it');
  ok(/if \(url === '\/api\/ready' && req\.method === 'POST'\) \{\n\s*return handleReady\(req, res\);/.test(read('server.js')) && /ready\.applyAction\(profile\.ready, o\)/.test(read('server.js')), 'the desktop saves it in the profile');
  ok(/'\/api\/ready': function \(init\) \{[\s\S]*?core\.ready\.applyAction\(profile\.ready, o\)/.test(read('mobile/mobile-runtime.js')) && /ready: __req\('ready\.js'\)/.test(read('mobile/build.js')), 'the phones save it too');
  ok(read('desktop/scripts/sync-core.js').includes('"ready.js"'), 'the Windows app ships ready.js');
  ok(/"test": "[^"]*node test\/ready\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  const start = html.indexOf('let _rdEdit=null'), end = html.indexOf('function renderReady(');
  const P = { plan_year: 2027, ready_by: '2026-10-01', aep_start: '2026-10-15', days_left: 47, soon_days: 60, status_label: { todo: 'To do', done: 'Done', due: 'Due soon', late: 'Past due', skipped: 'Not selling', soon: 'Renew soon', ok: 'Current', expired: 'Expired' } };
  const R = new Function('esc', 'fmtDate', 'chkPlural', 'scList', 'isoToday', 'DATA', `${html.slice(start, end)}; return { rdAhipRow, rdCarrierRow, rdDatedRow, rdKpis, rdLines, rdDays };`)(
    esc, d => 'D:' + d, plural, l => l.join(' and '), () => '2026-08-15', { ready: P });
  eq([R.rdDays(0), R.rdDays(1), R.rdDays(-3), R.rdDays(40)], ['today', 'tomorrow', '3 days ago', 'in 40 days'], 'when, in words');
  eq(R.rdLines({ policies: 3, lines: [{ line: 'Medicare Advantage', n: 2 }, { line: 'Part D (PDP)', n: 1 }] }), '2 Medicare Advantage and 1 Part D (PDP) policies', 'a carrier\'s lines');
  const todo = R.rdCarrierRow(P, { carrier: 'Acme <Health>', status: 'due', source: 'book', policies: 2, lines: [{ line: 'Medicare Advantage', n: 2 }], last_written: '2026-06-01', last_year: '2025-07-01' });
  ok(todo.includes('<b>Acme &lt;Health></b>') && todo.includes('<span class="rd-pill p-due">Due soon</span>') && todo.includes('certified for 2026 on D:2025-07-01'), 'a carrier to certify: escaped, its status and last year');
  ok(/<input type="date" class="numbox rd-date" value="2026-08-15" max="2026-08-15" aria-label="Date done: Acme &lt;Health>">/.test(todo) && todo.includes('data-act="done" data-kind="cert" data-carrier="Acme%20%3CHealth%3E"') && todo.includes('data-act="skip"'), 'a labelled date (today, not later), Mark done and Not selling');
  ok(!/onclick/.test(todo), 'no inline handlers (a delegated listener runs the buttons)');
  const done = R.rdCarrierRow(P, { carrier: 'Beta', status: 'done', done: '2026-07-02', source: 'added', lines: [] });
  ok(done.includes('Certified D:2026-07-02 &middot; Added by you') && done.includes('data-act="todo"') && !done.includes('rd-date'), 'a certified carrier: when, and Undo');
  const ah = R.rdAhipRow(Object.assign({ ahip: { status: 'todo', year: 2027, last: { year: 2026, done: '2025-06-20' } } }, P));
  ok(ah.includes('<b>AHIP 2027</b>') && ah.includes('Last done for 2026 on D:2025-06-20') && ah.includes('data-kind="ahip"'), 'AHIP to do');
  const lic = R.rdDatedRow({ id: 'r4', name: 'Texas license (Health & Life)', status: 'soon', expires: '2027-01-31', days: 47, note: 'CE <24>' });
  ok(lic.includes('Expires D:2027-01-31 &middot; in 47 days &middot; CE &lt;24>') && lic.includes('data-act="edit" data-id="r4">Renewed</button>') && lic.includes('aria-label="Delete Texas license (Health &amp; Life)"'), 'a license due soon: Renewed and Delete');
  const k = R.rdKpis(Object.assign({ ahip: { status: 'done', done: '2026-07-14' }, carriers: [{ carrier: 'Wellcare', status: 'due' }], dated: [], totals: { carriers: 3, certified: 2, skipped: 0, to_do: 1, expired: 0, ready: false, next: { name: 'Texas license', expires: '2027-01-31', days: 47 } } }, P));
  ok(k.includes('Plan year 2027') && k.includes('1 to do') && k.includes('2 of 3') && k.includes('to do: Wellcare') && k.includes('in 47 days'), 'the summary cards');
  for (const f of ['ready.js', 'test/ready.test.js', 'scorecard.js', 'test/scorecard.test.js']) {
    const hs = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hs)) ok(fs.readFileSync(hs, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Turning 65 (t65.js -> DATA.t65; the same view as HiStak's): the people about to come onto Medicare, their windows, and
// Home's card. The same files and tests as HiStak's.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const plural = (k, a, b) => k + ' ' + (k === 1 ? a : b);
  ok(/<a data-view="referrals">[^\n]*<\/a>\n\s*<a data-view="t65" title="Turning 65: enrollment windows"><span class="ic">[^<]+<\/span><span class="lbl">Turning 65<\/span><\/a>/.test(html), 'Turning 65 is under Clients, after Referrals');
  const v = html.slice(html.indexOf('id="view-t65"'), html.indexOf('<!-- CLIENTS -->'));
  ok(['t6Show', 't6NewBtn', 't6PrintBtn', 't6CsvBtn', 't6PrintSub', 't6Kpis', 't6FormCard', 't6Form', 't6Name', 't6BornM', 't6BornY', 't6Rel', 't6Who', 't6Clients', 't6NoteIn', 't6First', 't6Delay', 't6PbM', 't6PbY', 't6DelBtn', 't6YearCard', 't6Months', 't6ListCard', 't6List', 't6Legend', 't6MoreBar'].every(id => v.includes(`id="${id}"`)), 'the view has its filter, summary, form, year ahead and list');
  ok(/<h2 class="section">Turning 65<\/h2>/.test(v) && /no Medicare number, no full date of birth/.test(v), 'a heading, and the page says what it keeps');
  ok(/\['\w+',\(\)=>renderReady\(\)\],\n  \['\w+',\(\)=>renderT65\(\)\],/.test(html), 'the view is drawn with the rest');
  ok(/\n  t65:\['[^']+','[^']+'\]/.test(html) && /view:'t65'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/<div class="wel-sectlab" id="welT6Lab" hidden>Turning 65<\/div>\n\s*<div class="card wel-t6" id="welT6" hidden><\/div>/.test(html) && /renderT6Home\(\);   \/\/ people turning 65/.test(html), 'Home has a Turning 65 card, hidden when no one is near a window');
  ok(/\['scPrintSub','rdPrintSub','t6PrintSub','rvPrintSub','plPrintSub','pqPrintSub'\]/.test(html), 'the print heading says when it was printed');
  ok(/summary\.t65 = buildT65\(\(config\.profile \|\| \{\}\)\.t65, everybody, \{ today: config\.today \}\);/.test(read('aggregate.js')), 'the summary carries it');
  ok(/if \(url === '\/api\/t65' && req\.method === 'POST'\) \{\n\s*return handleT65\(req, res\);/.test(read('server.js')) && /t65\.applyAction\(profile\.t65, o\)/.test(read('server.js')), 'the desktop saves it in the profile');
  ok(/'\/api\/t65': function \(init\) \{[\s\S]*?core\.t65\.applyAction\(profile\.t65, o\)/.test(read('mobile/mobile-runtime.js')) && /t65: __req\('t65\.js'\)/.test(read('mobile/build.js')), 'the phones save it too');
  ok(read('desktop/scripts/sync-core.js').includes('"t65.js"'), 'the Windows app ships t65.js');
  ok(/"test": "[^"]*node test\/t65\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/t65', \{ action: 'add'/.test(read('test/data-cache-server.test.js')), 'a Turning 65 change drops the /api/data cache (data-cache-server test)');
  const start = html.indexOf('let _t6Edit=null'), end = html.indexOf('function renderT65(');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = iso => { const p = iso.split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}, ${p[0]}`; };
  const D = { today: '2026-12-15', month: '2026-12', call_days: 30, aep: { start: '2027-10-15', end: '2027-12-07' }, rels: { spouse: 'Spouse or partner of', referral: 'Referred by' },
    plans: { ma: 'Medicare Advantage', ms: 'Medicare Supplement', mspd: 'Medicare Supplement + Part D' },
    totals: { people: 3, window: 1, medigap: 0, soon: 1, due: 1, enrolled_year: 1, by_plan: { mspd: 1 }, signup_month: 1 } };
  const T = new Function('esc', 'fmtDate', 'chkPlural', 'isoToday', 'DATA', 'MONTHS', 'titleize', 'rdPill', 'tcReachOf', `${html.slice(start, end)}; return { t6Row, t6Kpis, t6Key, t6Strip, t6MonthsHtml, t6Ago, t6In };`)(
    esc, fmtDate, plural, () => '2026-12-15', { t65: D }, MON, s => esc(s), (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`, n => (n === 'SAMPLE, ALICE' ? { tel: 'tel:+13035550101', phone_fmt: '(303) 555-0101', sms: 'x' } : null));
  eq([T.t6Ago(0), T.t6Ago(1), T.t6Ago(9), T.t6In(0), T.t6In(16), T.t6In(-2)], ['today', 'yesterday', '9 days ago', 'today', 'in 16 days', '2 days ago'], 'when, in words');
  const p = { id: 'p1', name: 'Ruth <Sample>', born: '1962-01', turns65: '2027-01', phase: 'window', phase_label: 'In their window', stage: 'appt', stage_label: 'Appointment set',
    rel: 'spouse', who: 'SAMPLE, ALICE', client: 'SAMPLE, ALICE', called: '2026-12-06', since_call: 9, due: false, signup_by: '2026-12-31', cover_from: '2027-01-01',
    window: { start: '2026-10-01', end: '2027-04-30', kind: 'iep' }, medigap: { start: '2027-01-01', end: '2027-06-30' }, talk_from: '2026-07-01', note: 'After <4>',
    next: 'Sign up by Dec 31, 2026 for cover from Jan 1, 2027.', strip: { from: '2026-07', to: '2027-06', win: ['2026-10', '2027-04'], medigap: ['2027-01', '2027-06'], cover: '2027-01', now: '2026-12' } };
  const row = T.t6Row(D, p);
  ok(row.includes('<b class="t6-name">Ruth &lt;Sample></b>') && row.includes('Turns 65 in Jan 2027') && row.includes('Appointment set') && row.includes('last call 9 days ago'), 'a person: escaped, when they turn 65, the stage and the last call');
  ok(row.includes('Spouse or partner of <a href="#/client/SAMPLE%2C%20ALICE" class="t6-cli" data-client="SAMPLE%2C%20ALICE">SAMPLE, ALICE</a>'), 'the client they came through links to the client page');
  ok(row.includes('<small>Sign up by</small><b>Dec 31</b><small>in 16 days</small>') && row.includes('<p class="t6-note">After &lt;4></p>'), 'the date that matters, and the note');
  ok(row.includes('data-act="called" data-id="p1">Log a call</button>') && /<select class="sel t6-stage" data-act="stage" data-id="p1" aria-label="Stage: Ruth &lt;Sample>">/.test(row) && row.includes('<option value="appt" selected>') && row.includes('<option value="enrolled:mspd">Enrolled: Medicare Supplement + Part D</option>'), 'Log a call, a labelled stage picker (the plan with Enrolled), Edit');
  ok(row.includes('href="tel:+13035550101"') && row.includes('(303) 555-0101<small> on SAMPLE, ALICE&rsquo;s number</small>') && !row.includes('tc-txt'), 'no number of their own: the spouse\'s, which it says, with no Text');
  const own = T.t6Row(D, Object.assign({}, p, { tel: 'tel:+13035550142', sms: 'sms:+13035550142', phone_fmt: '(303) 555-0142', again: '2026-12-18' }));
  ok(own.includes('href="tel:+13035550142"') && own.includes('href="sms:+13035550142"') && !own.includes('555-0101') && own.includes('no answer, call again Dec 18'), 'their own number, with Text; tried with no answer');
  ok(!T.t6Row(D, Object.assign({}, p, { rel: 'referral' })).includes('tel:'), 'someone referred: not the number of who sent them');
  ok(!/onclick|style=/.test(row), 'no inline handlers or styles (a delegated listener runs the buttons)');
  const strip = T.t6Strip(p);
  eq((strip.match(/class="t6-c/g) || []).length, 12, 'the strip: twelve months');
  ok(/<span class="t6-c cv"><i><\/i><i><\/i><em>J<\/em><\/span>/.test(strip.replace(/t6-c w g cv/, 't6-c cv')) && strip.includes('t6-c w now') && strip.includes('aria-label="Initial Enrollment Period Oct 2026 to Apr 2027; Medigap with no health questions Jan 2027 to Jun 2027; cover from Jan 2027"'), 'the window, Medigap, the first month of cover and this month, described for a screen reader');
  const done = T.t6Row(D, Object.assign({}, p, { phase: 'enrolled', phase_label: 'Enrolled', stage: 'enrolled', plan: 'mspd', plan_label: 'Medicare Supplement + Part D', enrolled: '2026-11-20', due: false }));
  ok(!done.includes('Log a call') && done.includes('<option value="enrolled:mspd" selected>') && done.includes('<small>Enrolled</small><b>Nov 20</b><small>Medicare Supplement + Part D</small>'), 'enrolled: no call to log, the plan picked');
  const due = T.t6Row(D, Object.assign({}, p, { called: null, since_call: null, due: true, rel: 'referral', who: 'Bob <Friend>', client: null }));
  ok(due.includes('<span class="t6-due">not called yet</span>') && due.includes('Referred by Bob &lt;Friend>'), 'due a call; a referrer not in the book, as typed');
  eq(T.t6Key(D, Object.assign({}, p, { phase: 'later', talk_from: '2027-03-01' })), { lab: 'Talk from', d: '2027-03-01', sub: 'Mar 2027' }, 'later: when to start talking');
  eq(T.t6Key(D, Object.assign({}, p, { phase: 'missed' })).lab, 'Next AEP', 'windows closed: the next AEP');
  const k = T.t6Kpis(Object.assign({ people: [p] }, D));
  ok(k.includes('In a window') && k.includes('1 must sign up this month') && k.includes('Due a call') && k.includes('Enrolled in 2026') && k.includes('1 Supplement + Part D'), 'the summary cards');
  const M = T.t6MonthsHtml({ months: [{ month: '2026-12', label: 'Dec', year: 2026, starting: 0, opening: 1 }, { month: '2027-01', label: 'Jan', year: 2027, starting: 2, opening: 0 }] });
  ok(M.includes('<i class="t6-h0"></i>') && M.includes('<i class="t6-h10"></i>') && M.includes('Jan &rsquo;27') && !/style=/.test(M), 'the year ahead: bars by class (no inline style), the year marked');
  ok(/\.t6-m-bar i\.t6-h10\{height:100%\}/.test(html), '... with a class for each height');
  const hs = html.indexOf('function t6HomeHtml('), he = html.indexOf('function renderT6Home(');
  const H = new Function('esc', 'chkPlural', 'rdPill', 'T6_PILL', `${html.slice(hs, he)}; return t6HomeHtml;`)(esc, plural, (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`, { window: 'due', soon: 'todo' });
  const card = H({ count: 5, due: 2, window: 3, more: 1, rows: [{ id: 'p1', name: 'Ruth <S>', phase: 'window', tag: 'In their window', text: 'Sign up by Dec 31.' }] });
  ok(card.includes('3 people in an enrollment window') && card.includes('2 people are due a call') && card.includes('<b>Ruth &lt;S></b>') && card.includes('And 1 more on <a class="t6h-open"'), 'Home: who\'s in a window, who\'s due a call, the rest counted');
  ok(H({ count: 1, due: 0, window: 0, more: 0, rows: [] }).includes('1 person to talk to now'), 'Home: no one in a window yet, someone to talk to');
  for (const f of ['t65.js', 'test/t65.test.js']) {
    const hsf = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hsf)) ok(fs.readFileSync(hsf, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Annual reviews (reviews.js -> DATA.reviews; the same view as HiStak's): every Medicare client reviewed once a season, the
// call script, what happened, the review calls due on Follow-ups and Home's card. The same files and tests as HiStak's.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const plural = (k, a, b) => k + ' ' + (k === 1 ? a : b);
  ok(/<a data-view="clients">[^\n]*<\/a>\n\s*<a data-view="lists"[^\n]*<\/a>\n\s*<a data-view="newclients"[^\n]*<\/a>\n\s*<a data-view="reviews" title="[^"]+"><span class="ic">[^<]+<\/span><span class="lbl">Annual Reviews<\/span><\/a>/.test(html), 'Annual Reviews is under Clients, after Clients');
  const v = html.slice(html.indexOf('id="view-reviews"'), html.indexOf('<!-- CLIENTS -->'));
  ok(['rvShow', 'rvPrintBtn', 'rvCsvBtn', 'rvPrintSub', 'rvLede', 'rvKpis', 'rvFormCard', 'rvForm', 'rvOutcome', 'rvDate', 'rvOn', 'rvChange', 'rvNoteIn', 'rvChecks', 'rvChecksGrid',
    'rvHist', 'rvPaceCard', 'rvProgress', 'rvPace', 'rvMonths', 'rvScriptCard', 'rvOpener', 'rvScriptList', 'rvListCard', 'rvFind', 'rvList', 'rvMoreBar'].every(id => v.includes(`id="${id}"`)), 'the view has its filter, summary, form, season, script and list');
  ok(/<h2 class="section">Annual reviews<\/h2>/.test(v) && /no health details/.test(v) && /coded id rather than their name/.test(v), 'a heading, and the page says what it keeps (no health details in the note)');
  ok(!/onclick|onsubmit|onchange|style=/.test(v), 'no inline handlers or styles in the view (delegated listeners, as in HiStak)');
  ok(/\['\w+',\(\)=>renderT65\(\)\],\n  \['\w+',\(\)=>renderPeriods\(\)\],\n  \['\w+',\(\)=>renderReviews\(\)\],/.test(html), 'the view is drawn with the rest');
  ok(/\n  reviews:\['[^']+','[^']+'\]/.test(html) && /view:'reviews'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/<div class="wel-sectlab" id="welRvLab" hidden>Annual reviews<\/div>\n\s*<div class="card wel-rv" id="welRv" hidden><\/div>/.test(html) && /renderRvHome\(\);   \/\/ annual reviews/.test(html), 'Home has an Annual reviews card, hidden when there is nothing to show');
  ok(/reviews:'Annual reviews'/.test(html) && /openClient\(decodeURIComponent\(cli\.dataset\.client\),null,'reviews'\)/.test(html), 'a client opened from Annual reviews comes back to it');
  ok(/const reviews = buildReviews\(\(config\.profile \|\| \{\}\)\.reviews, everybody, \{ today: config\.today, asOf: latestDate, clients: clientList,/.test(read('aggregate.js')) && /summary\.reviews = reviews;/.test(read('aggregate.js')), 'the summary carries it');
  ok(/followups\.items\.splice\(cut < 0 \? followups\.items\.length : cut, 0, \.\.\.reviews\.followups\);\n\s*followups\.counts = countFollowups\(followups\.items, followups\.today\);/.test(read('aggregate.js')), 'the review calls due join Follow-ups, after the 90-day window, and are counted');
  ok(/if \(url === '\/api\/reviews' && req\.method === 'POST'\) \{\n\s*return handleReviews\(req, res\);/.test(read('server.js')) && /reviews\.applyAction\(profile\.reviews, o\)/.test(read('server.js')), 'the desktop saves it in the profile');
  ok(/'\/api\/reviews': function \(init\) \{[\s\S]*?core\.reviews\.applyAction\(profile\.reviews, o\)/.test(read('mobile/mobile-runtime.js')) && /reviews: __req\('reviews\.js'\)/.test(read('mobile/build.js')), 'the phones save it too');
  ok(read('desktop/scripts/sync-core.js').includes('"reviews.js"'), 'the Windows app ships reviews.js');
  ok(/"test": "[^"]*node test\/reviews\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/reviews', \{ action: 'log'/.test(read('test/data-cache-server.test.js')), 'a review logged drops the /api/data cache (data-cache-server test)');
  ok(/review:\{tag:'Annual review',ic:'[^']+'/.test(html) && /\['review','Annual reviews'\]/.test(html) && /if\(it\.kind==='review'\) return it\.why/.test(html), 'Follow-ups shows a review call, with its own filter and why');
  ok(/class="fu-rv-a" data-id="\$\{esc\(it\.rid\|\|''\)\}"/.test(html) && /closest\('a\.fu-rv-a, a\.sea-rv-a'\)/.test(html), 'a review call opens the client\'s review; AEP & OEP\'s review list links here');
  // the page's helpers, run against made-up reviews
  const start = html.indexOf('let _rvShow='), end = html.indexOf('function renderReviews(');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = iso => { const p = iso.split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}, ${p[0]}`; };
  const R = new Function('esc', 'fmtDate', 'fmt0', 'chkPlural', 'isoToday', 'DATA', 'titleize', 'rdPill', `const tcReachAny = () => ''; ${html.slice(start, end)}; return { rvRow, rvIn, rvTrack, rvShort };`)(
    esc, fmtDate, v => '$' + Math.round(v).toLocaleString('en-US'), plural, () => '2026-12-15', {}, s => esc(s), (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`);
  const D = { today: '2026-12-15' };
  const c = { id: 'a1b2c3d4e5f6', client: 'SAMPLE, <ALICE>', status: 'callback', status_label: 'Call back', due_now: true, on: '2026-12-15', lines: ['Medicare Advantage', 'Dental / Vision'], carriers: ['Carrier A'],
    since: '2024-03-10', first_review: false, residual_year: 612.4, points: ['Their plan changes every January: go over the ANOC', 'Not with you yet: <Hospital>'], next: 'Call back today.',
    last: { o: 'callback', note: 'Mornings <best>' }, history: [] };
  const row = R.rvRow(D, c);
  ok(row.includes('<span class="rd-pill p-late">Call back today</span>') && row.includes('<a class="rv-name" href="#/client/SAMPLE%2C%20%3CALICE%3E" data-client="SAMPLE%2C%20%3CALICE%3E">SAMPLE, &lt;ALICE></a>'), 'a client due now: a red pill, the name escaped and linked');
  ok(row.includes('Medicare Advantage, Dental / Vision &middot; Carrier A &middot; with you since 2024') && row.includes('<p class="rv-next due">Call back today.</p>') && row.includes('<p class="rv-note">Mornings &lt;best></p>'), 'lines, carriers, since, the next step and the note');
  ok(row.includes('<li>Not with you yet: &lt;Hospital></li>') && row.includes('<b>$612</b><small>residual a year</small>'), 'what to bring up, and the residual a year');
  ok(row.includes('data-act="log" data-id="a1b2c3d4e5f6" aria-label="Log review: SAMPLE, &lt;ALICE>">Log review</button>') && row.includes('data-act="noanswer"'), 'Log review and No answer, labelled');
  ok(!/onclick|style=/.test(row), 'no inline handlers or styles');
  const done = R.rvRow(D, Object.assign({}, c, { status: 'reviewed', status_label: 'Reviewed', due_now: false, next: 'Staying on their plan.', last: { o: 'kept', note: '' } }));
  ok(done.includes('<span class="rd-pill p-done">Reviewed</span>') && done.includes('>Details</button>') && !done.includes('No answer') && !done.includes('rv-points'), 'reviewed: a green pill, Details, nothing to bring up');
  eq(['todo', 'tried', 'booked', 'callback', 'reviewed', 'declined'].map(st => ['todo', 'booked', 'done'].filter(k => R.rvIn({ status: st, due_now: false }, k))),
    [['todo'], ['todo'], ['booked'], ['booked'], ['done'], ['done']], 'the filters split the list');
  eq(['todo', 'booked'].filter(k => R.rvIn({ status: 'booked', due_now: true }, k)), ['todo'], 'a booking whose day has come is To do');
  const tr = R.rvTrack({ clients: 10, done: 5, booked: 1, callback: 1, by_outcome: { kept: 3, changed: 1, added: 0, declined: 1 } });
  ok(tr.includes('<rect class="s-kept" x="0.000" y="0" width="30.000" height="10"></rect>') && tr.includes('<rect class="s-booked" x="50.000" y="0" width="20.000"') && !tr.includes('s-added') && tr.includes('aria-label="5 of 10 reviewed, 2 booked"'), 'the season bar: outcomes then booked, as SVG (no inline style)');
  eq(R.rvShort('2026-10-14'), 'Oct 14', 'a short date');
  // Home's card
  const hs = html.indexOf('function rvHomeHtml('), he = html.indexOf('function renderRvHome(');
  const H = new Function('esc', 'chkPlural', 'rdPill', 'titleize', 'rvData', 'rvTrack', `${html.slice(hs, he)}; return rvHomeHtml;`)(esc, plural, (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`, s => esc(s),
    () => ({ totals: { clients: 4, done: 1 } }), () => '<div class="rv-track"></div>');
  const card = H({ title: '1 of 4 clients reviewed for 2027', pace: '3 clients to go.', due: 1, more: 2, rows: [{ id: 'a1b2c3d4e5f6', client: 'SAMPLE, <A>', status: 'callback', tag: 'Call back', text: 'Call back today.' }] });
  ok(card.includes('<h3>1 of 4 clients reviewed for 2027</h3>') && card.includes('1 review call is due now. 3 clients to go.') && card.includes('data-id="a1b2c3d4e5f6"><span class="rd-pill p-late">Call back</span>') && card.includes('<b>SAMPLE, &lt;A></b>') && card.includes('And 2 more on <a class="rvh-open"'), 'Home: the count, the pace, the calls due');
  // the demo book (made up) has a season to show
  const DM = require('../docs/demo-data.js').summary();
  ok(DM.reviews.totals.clients > 50 && DM.reviews.totals.reviewed > 20 && DM.reviews.totals.due_now >= 2 && DM.reviews.totals.booked >= 1, 'the demo book has reviews done, booked and due');
  // ... in the first weeks of a season too, morning and afternoon (its oldest reviews fell on the day before it began, and were lost)
  for (const t of ['2027-07-02T09:00:00Z', '2027-07-22T09:00:00Z', '2027-07-22T18:00:00Z']) {
    const n = require('child_process').execFileSync(process.execPath, ['-e', `const R = Date, at = R.parse('${t}'); globalThis.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } };
      process.stdout.write(String(require('./docs/demo-data.js').summary().reviews.totals.reviewed))`], { cwd: require('path').join(__dirname, '..'), encoding: 'utf8' });
    ok(+n > 60, `the demo book on ${t} has its reviews: ${n}`);
  }
  ok(DM.followups.items.some(i => i.kind === 'review' && i.rid) && DM.followups.counts.by_kind.review >= 2, 'and review calls on Follow-ups');
  for (const f of ['reviews.js', 'test/reviews.test.js']) {
    const hsf = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hsf)) ok(fs.readFileSync(hsf, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Income planner (plan.js -> DATA.plan; the page loads the same file and projects as the agent types; the same view as
// HiStak's): policies a month per line, the months ahead, the goal, saved plans. The same files and tests as HiStak's.
{
  const ok = (c, m) => { assert.ok(c, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  ok(/<a data-view="cat-analysis"[^\n]*<\/a>\n\s*<a data-view="plan" title="[^"]+"><span class="ic">[^<]+<\/span><span class="lbl">Income Planner<\/span><\/a>/.test(html), 'Income Planner is first under Analysis');
  ok(/<script src="vendor\/chart\.umd-4\.4\.1\.js"[^>]*><\/script>\n<script src="plan\.js"><\/script>/.test(html), 'the page loads plan.js (after Chart.js)');
  ok(/if \(url === '\/plan\.js'\) \{[\s\S]{0,400}path\.join\(APP_DIR, 'plan\.js'\)/.test(read('server.js')), 'the desktop serves plan.js');
  ok(/rep\('<script src="plan\.js"><\/script>', '<script>\\n' \+ src\('plan\.js'\)/.test(read('mobile/build.js')), 'the phone builds inline plan.js');
  const v = html.slice(html.indexOf('id="view-plan"'), html.indexOf('<!-- TAXES -->'));
  ok(['plHorizon', 'plPrintBtn', 'plPrintSub', 'plEst', 'plEmpty', 'plKpis', 'plFormCard', 'plChips', 'plForm', 'plLines', 'plAep', 'plGoal', 'plPay', 'plPayGrid', 'plName', 'plSaveBtn', 'plSaveAs', 'plDelBtn', 'plMsg',
    'plChartCard', 'plChart', 'plGoalCard', 'plTrack', 'plGoalLine', 'plClose', 'plTable', 'plAssumeCard', 'plNotes'].every(id => v.includes(`id="${id}"`)), 'the view has its plan, chart, goal, months and assumptions');
  ok(/<h2 class="section">Income planner<\/h2>/.test(v) && /<b>An estimate\.<\/b>/.test(v) && /typical one is used and the page says so/.test(v), 'a heading; labelled an estimate; says when a figure is a typical one');
  ok(!/onclick|onsubmit|onchange|oninput|style=/.test(v), 'no inline handlers or styles in the view (delegated listeners, as in HiStak)');
  ok(/\['\w+',\(\)=>renderReviews\(\)\],\n  \['\w+',\(\)=>renderPlan\(\)\],/.test(html), 'the view is drawn with the rest');
  ok(/\n  plan:\['[^']+','[^']+'\]/.test(html) && /view:'plan'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/onclick="gotoView\('plan'\)" role="button"/.test(html), 'the Analysis overview links it');
  ok(/const plan = buildPlan\(records, latestDate, \{ parts, family: productFamily, residualFrom: starts\.due, ended, today: config\.today, state: \(config\.profile \|\| \{\}\)\.plan,/.test(read('aggregate.js')), 'the summary carries it, with the plans saved in the profile');
  ok(/if \(url === '\/api\/plan' && req\.method === 'POST'\) \{\n\s*return handlePlan\(req, res\);/.test(read('server.js')) && /plan\.applyAction\(profile\.plan, o\)/.test(read('server.js')), 'the desktop saves plans in the profile');
  ok(/'\/api\/plan': function \(init\) \{[\s\S]*?core\.plan\.applyAction\(profile\.plan, o\)/.test(read('mobile/mobile-runtime.js')) && /plan: __req\('plan\.js'\)/.test(read('mobile/build.js')), 'the phones save them too');
  ok(read('desktop/scripts/sync-core.js').includes('"plan.js"'), 'the Windows app ships plan.js');
  ok(/"test": "[^"]*node test\/plan\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/plan', \{ action: 'save'/.test(read('test/data-cache-server.test.js')), 'a plan saved drops the /api/data cache (data-cache-server test)');
  ok(/const g=plGoal\(B\), R=P\.project\(B,_plDraft,\{goal:g\}\);/.test(html) && /window\.IncomePlan/.test(html), 'the page projects with plan.js, toward the goal');
  ok(/o\.plugins\.outlierFlag=false/.test(html), 'a projection has no outliers to flag');
  // the demo book (made up) has a plan to show
  const DM = require('../docs/demo-data.js').summary();
  ok(DM.plan.has_book && DM.plan.fams.length === 7 && DM.plan.book.monthly > 1000 && DM.plan.pace.total > 50, 'the demo book has figures, a book in force and a pace');
  ok(DM.plan.scenarios.length >= 2, 'and saved plans');
  for (const f of ['plan.js', 'test/plan.test.js']) {
    const hsf = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hsf)) ok(fs.readFileSync(hsf, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Prospects (prospects.js -> DATA.prospects; the same view as HiStak's): the people who aren't clients yet, stages,
// sources, next steps on Follow-ups and Home, conversion by source and by month, a win matched to the client, links
// from Turning 65 and Referrals. The same files and tests as HiStak's.
{
  const ok = (c, m) => { assert.ok(c, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  ok(/<a data-view="t65"[^\n]*<\/a>\n\s*<a data-view="prospects" title="[^"]+"><span class="ic">[^<]+<\/span><span class="lbl">Prospects<\/span><\/a>/.test(html), 'Prospects is under Clients, after Turning 65');
  const v = html.slice(html.indexOf('id="view-prospects"'), html.indexOf('<!-- CLIENTS -->'));
  ok(['pqShow', 'pqNewBtn', 'pqPrintBtn', 'pqCsvBtn', 'pqPrintSub', 'pqKpis', 'pqQuick', 'pqQName', 'pqQSrc', 'pqQNext', 'pqFormCard', 'pqForm', 'pqName', 'pqSrc', 'pqVia', 'pqLine', 'pqDate',
    'pqNext', 'pqStep', 'pqNoteIn', 'pqCli', 'pqDelBtn', 'pqListCard', 'pqFind', 'pqSrcPick', 'pqList', 'pqMoreBar', 'pqConvCard', 'pqFunnel', 'pqSrcTable', 'pqMonths', 'pqSum'].every(id => v.includes(`id="${id}"`)),
    'the view has its filter, cards, quick add, form, list and conversion');
  ok(/<h2 class="section">Prospects<\/h2>/.test(v) && /no date of birth, no Medicare number, no health details/.test(v) && /coded id rather than their name/.test(v), 'a heading, and the page says what it keeps');
  ok(!/onclick|onsubmit|onchange|oninput|style=/.test(v), 'no inline handlers or styles in the view (delegated listeners, as in HiStak)');
  ok(/\['\w+',\(\)=>renderPlan\(\)\],\n  \['\w+',\(\)=>renderProspects\(\)\],/.test(html), 'the view is drawn with the rest');
  ok(/\n  prospects:\['[^']+','[^']+'\]/.test(html) && /view:'prospects'\}/.test(html.slice(html.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/<div class="wel-sectlab" id="welPqLab" hidden>Prospects<\/div>\n\s*<div class="card wel-pq" id="welPq" hidden><\/div>/.test(html) && /renderPqHome\(\);   \/\/ prospects/.test(html), 'Home has a Prospects card, hidden with none open');
  ok(/prospects:'Prospects'/.test(html) && /function pqOpenClient\(name\)\{ openClient\(name,null,'prospects'\); \}/.test(html), 'a client opened from Prospects comes back to it');
  ok(/summary\.prospects = buildProspects\(\(config\.profile \|\| \{\}\)\.prospects, everybody, \{ today: config\.today, asOf: latestDate, t65: summary\.t65,/.test(read('aggregate.js')), 'the summary carries it, with Turning 65 and Referrals');
  ok(/followups\.items\.splice\(cut < 0 \? followups\.items\.length : cut, 0, \.\.\.summary\.prospects\.followups\);/.test(read('aggregate.js')), 'the next steps due join Follow-ups');
  ok(/if \(url === '\/api\/prospects' && req\.method === 'POST'\) \{\n\s*return handleProspects\(req, res\);/.test(read('server.js')) && /prospects\.applyAction\(profile\.prospects, o\)/.test(read('server.js')), 'the desktop saves it in the profile');
  ok(/'\/api\/prospects': function \(init\) \{[\s\S]*?core\.prospects\.applyAction\(profile\.prospects, o\)/.test(read('mobile/mobile-runtime.js')) && /prospects: __req\('prospects\.js'\)/.test(read('mobile/build.js')), 'the phones save it too');
  ok(read('desktop/scripts/sync-core.js').includes('"prospects.js"'), 'the Windows app ships prospects.js');
  ok(/"test": "[^"]*node test\/prospects\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/prospects', \{ action: 'add'/.test(read('test/data-cache-server.test.js')), 'a prospect added drops the /api/data cache (data-cache-server test)');
  ok(/prospect:\{tag:'Prospect',ic:'[^']+'/.test(html) && /\['prospect','Prospects'\]/.test(html) && /if\(it\.kind==='prospect'\) return it\.why/.test(html) && /class="fu-pq-a" data-id="\$\{esc\(it\.pid\|\|''\)\}"/.test(html), 'Follow-ups shows a prospect call, with its own filter, opening the prospect');
  ok(/\$\{t6PqAct\(p,open\)\}/.test(html) && /if\(act==='prospect'\) return pqFromT65\(p\);/.test(html), 'Turning 65 adds a person to Prospects, or links them there');
  ok(/onclick="pqFromReferral\('\$\{a\.id\}'\)"/.test(html), 'a client asked for a referral on Referrals starts a prospect');
  // the page's helpers, run against a made-up prospect
  const start = html.indexOf('let _pqShow='), end = html.indexOf('function pqFillSelects(');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = iso => { const p = iso.split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}, ${p[0]}`; };
  const R = new Function('esc', 'fmtDate', 'chkPlural', 'isoToday', 'DATA', 'titleize', 'rdPill', `${html.slice(start, end)}; return { pqRow, pqPlain, pqSrcTable };`)(
    esc, fmtDate, (k, a, b) => k + ' ' + (k === 1 ? a : b), () => '2026-12-15', {}, s => esc(s), (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`);
  const D = { today: '2026-12-15', stages: { new: 'New', contacted: 'Contacted', appt: 'Appointment', app: 'Application sent', won: 'Won', lost: 'Lost' }, lost_reasons: { price: 'Price or benefits' } };
  const p = { id: 'q3', name: 'Ann <Example>', src: 'referral', src_label: 'Referral', via: 'SAMPLE, ALICE', via_client: 'SAMPLE, ALICE', t65_person: null, line_label: 'Medicare Advantage', stage: 'appt', stage_label: 'Appointment',
    open: true, due: true, overdue: 2, stale: false, next: '2026-12-13', step: 'Call back', called: '2026-12-10', added: '2026-12-01', note: 'Mornings <best>', next_text: 'Call back: was due Dec 13, 2026 (2 days ago).', candidates: [], credit: null };
  const row = R.pqRow(D, p);
  ok(row.includes('<span class="rd-pill p-late">Overdue</span>') && row.includes('<b class="pq-name">Ann &lt;Example></b>') && row.includes('<p class="pq-next due">Call back: was due Dec 13, 2026 (2 days ago).</p>'), 'an overdue prospect: a red pill, the name escaped, the step due');
  ok(row.includes('Referral &middot; from <a class="pq-cli" href="#/client/SAMPLE%2C%20ALICE" data-client="SAMPLE%2C%20ALICE">SAMPLE, ALICE</a>') && row.includes('<p class="pq-note">Mornings &lt;best></p>'), 'who referred them links to the client; the note');
  ok(row.includes('data-act="called" data-id="q3"') && row.includes('<option value="appt" selected>Appointment</option>') && row.includes('<option value="lost:price">Lost: Price or benefits</option>') && !/onclick|style=/.test(row), 'Log a call and a stage picker with the reasons to lose; no inline handlers');
  const won = R.pqRow(D, Object.assign({}, p, { stage: 'won', stage_label: 'Won', open: false, due: false, overdue: 0, next: null, closed: '2026-12-10', days_to_close: 9, client: null, match: 'ambiguous',
    candidates: ['TWIN, TERRY', 'TWIN, TERRY J'], credit: null, next_text: 'Won Dec 10, 2026. More than one client by that name on your statements: pick which.' }));
  ok(won.includes('<span class="rd-pill p-done">Won</span>') && won.includes('data-act="link" data-id="q3" data-client="TWIN%2C%20TERRY">It&rsquo;s TWIN, TERRY</button>') && !won.includes('data-act="called"'), 'a win with two matches offers both; no Log a call');
  ok(R.pqPlain('SAMPLE, IRIS M') === 'Iris M Sample' && R.pqPlain('Dr. Lee') === 'Dr. Lee', 'names read naturally in messages');
  // the demo book (made up) has a pipeline to show
  const DM = require('../docs/demo-data.js').summary();
  ok(DM.prospects.totals.open >= 8 && DM.prospects.totals.due >= 2 && DM.prospects.totals.won >= 5 && DM.prospects.totals.lost >= 3 && DM.prospects.totals.linked >= 5, 'the demo book has prospects open, due, won (matched) and lost');
  ok(DM.followups.items.some(i => i.kind === 'prospect' && i.pid) && Object.keys(DM.prospects.by_t65).length >= 2, 'and prospect calls on Follow-ups, and people from Turning 65');
  for (const f of ['prospects.js', 'test/prospects.test.js']) {
    const hsf = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hsf)) ok(fs.readFileSync(hsf, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Lapses on Retention (lapses.js -> DATA.lapses; the same cards as HiStak's): persistency by the month written, carrier
// and line at 3, 6 and 12 months; the lapses to work with the likely reason and what they cost; the save log, its calls on
// Follow-ups. The same files and tests as HiStak's.
{
  const ok = (c, m) => { assert.ok(c, m); n++; };
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const v = html.slice(html.indexOf('<!-- LAPSES (lapses.js'), html.indexOf('id="annCard"')) + html.slice(html.indexOf('id="lpCohortCard"'), html.indexOf('<!-- READY TO SELL'));
  ok(['lpListCard', 'lpListTitle', 'lpShow', 'lpPrintBtn', 'lpCsvBtn', 'lpSum', 'lpListHint', 'lpFormCard', 'lpFormTitle', 'lpFormSub', 'lpForm', 'lpOutcome', 'lpDate', 'lpOnF', 'lpOn', 'lpReasonF', 'lpReason', 'lpNoteIn', 'lpMsg',
    'lpHistH', 'lpHist', 'lpList', 'lpMoreBar', 'lpCohortCard', 'lpDim', 'lpCohortHint', 'lpCohort', 'lpWeak', 'lpWhyCard', 'lpWhy', 'lpYears'].every(id => v.includes(`id="${id}"`)), 'Retention has the lapses, the form, the cohort table and why clients left');
  ok(/<h2 class="section">Retention &amp; chargebacks<\/h2>\n\s*<div class="mon-print-head" aria-hidden="true"><b>Retention: lapses and persistency<\/b><span id="lpPrintSub"><\/span><\/div>/.test(html), 'a printed Retention page says what it is');
  ok(/coded id rather than the client&rsquo;s name or the policy number; keep health details out of the note/.test(v), 'the page says what it keeps');
  ok(!/onclick|onsubmit|onchange|oninput|style=/.test(v), 'no inline handlers or styles in the cards (delegated listeners, as in HiStak)');
  ok(/renderAnniversaries\(\);\n  renderLapses\(\);/.test(html), 'Retention draws them');
  ok(/retention:'Retention'/.test(html.slice(html.indexOf('const CLI_BACK='))) && /function lpOpenClient\(a\)\{ openClient\(decodeURIComponent\(a\.dataset\.client\),null,'retention'\); \}/.test(html), 'a client opened from Retention comes back to it');
  ok(/summary\.lapses = buildLapses\(\(config\.profile \|\| \{\}\)\.lapses, everybody, \{ today: config\.today, asOf: latestDate, fu: \(config\.profile \|\| \{\}\)\.followups, risen: premiums\.before\(/.test(read('aggregate.js')), 'the summary carries it');
  ok(/followups\.items\.splice\(cut < 0 \? followups\.items\.length : cut, 0, \.\.\.summary\.lapses\.followups\);/.test(read('aggregate.js')) && /logged\.has\(lapseId\(it\.client, it\.policy\)\)/.test(read('aggregate.js')), 'the save calls due join Follow-ups, and a logged lapse leaves its own call');
  ok(/if \(url === '\/api\/lapses' && req\.method === 'POST'\) \{\n\s*return handleLapses\(req, res\);/.test(read('server.js')) && /lapses\.applyAction\(profile\.lapses, o\)/.test(read('server.js')), 'the desktop saves it in the profile');
  ok(/'\/api\/lapses': function \(init\) \{[\s\S]*?core\.lapses\.applyAction\(profile\.lapses, o\)/.test(read('mobile/mobile-runtime.js')) && /lapses: __req\('lapses\.js'\)/.test(read('mobile/build.js')), 'the phones save it too');
  ok(read('desktop/scripts/sync-core.js').includes('"lapses.js"'), 'the Windows app ships lapses.js');
  ok(/"test": "[^"]*node test\/lapses\.test\.js/.test(read('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/lapses', \{ action: 'log'/.test(read('test/data-cache-server.test.js')), 'a lapse logged drops the /api/data cache (data-cache-server test)');
  ok(/save:\{tag:'Save call',ic:'&#9742;&#65038;'/.test(html) && /\['save','Save calls'\]/.test(html) && /if\(it\.kind==='save'\) return it\.why/.test(html) && /class="fu-lp-a" data-id="\$\{esc\(it\.lid\)\}"/.test(html), 'Follow-ups shows a save call and links to the lapse');
  // the page's helpers, run against a made-up lapse
  const start = html.indexOf('let _lpShow='), end = html.indexOf('function renderLapses(');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = iso => { const p = iso.split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}, ${p[0]}`; };
  const R = new Function('esc', 'fmtDate', 'fmt0', 'chkPlural', 'isoToday', 'DATA', 'titleize', 'rdPill', `const prodWords = s => s || '', tcReachAny = () => '<i class="reach"></i>'; ${html.slice(start, end)}; ${html.slice(html.indexOf('function lpPlain('), html.indexOf('\n', html.indexOf('function lpPlain(')))}; return { lpRow, lpCell, lpCohort, lpYears, lpWhy, lpIn };`)(
    esc, fmtDate, v => '$' + Math.round(v).toLocaleString('en-US'), (k, a, b) => k + ' ' + (k === 1 ? a : b), () => '2026-12-15', {}, s => esc(s), (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`);
  const D = { today: '2026-12-15' };
  const x = { id: 'abcdef012345', client: 'SAMPLE, <ALICE>', policy: 'P1', carrier: 'Carrier A', product: 'MA plan', family: 'Medicare Advantage', kind: 'lapse', written: '2025-01-10', ended: '2026-12-01',
    reason: 'aep', reason_label: 'Changed plan at AEP', reason_tag: 'AEP switch', hint: 'Ask who helped them.', residual_year: 240, clawed: 0, status: 'open', status_label: 'To work', on: null, due_now: false,
    next: 'Call to save it or write a new plan.', recent: true, last: null, history: [] };
  const row = R.lpRow(D, x);
  ok(row.includes('<span class="rd-pill p-todo">AEP switch</span>') && row.includes('<a class="rv-name lp-cli" href="#/client/SAMPLE%2C%20%3CALICE%3E" data-client="SAMPLE%2C%20%3CALICE%3E">SAMPLE, &lt;ALICE></a>')
    && row.includes('Last paid Dec 1, 2026. Call to save it or write a new plan.') && row.includes('<b>Changed plan at AEP.</b> Ask who helped them.') && row.includes('<b>$240</b><small>residual a year</small>'), 'a lapse to work: its reason as the pill, the client linked, when it stopped, what to ask, what it paid');
  ok(row.includes('data-act="call" data-id="abcdef012345"') && row.includes('data-act="noanswer"') && row.includes('data-act="log"') && !/onclick|style=/.test(row), 'Save call, No answer and Saved / gone, by data-act');
  // who left a Medicare plan may be written to, not called: no Text, Call, Save call or No answer on the row until they ask
  const wr = R.lpRow(D, Object.assign({}, x, { rule: 'write' })), wt = R.lpRow(D, Object.assign({}, x, { rule: 'wait', status: 'wait', status_label: 'Waiting for April 1' })), sent = R.lpRow(D, Object.assign({}, x, { rule: 'write', status: 'wrote', status_label: 'Letter sent' }));
  ok(row.includes('class="reach"') && ![wr, wt, sent].some(h => /class="reach"|data-act="noanswer"|>Save call</.test(h)) && [wr, wt, sent].every(h => h.includes('>They asked for a call</button>') && h.includes('>Saved / gone</button>')), 'left a Medicare plan: no Text or Call, only the call they ask for');
  ok(JSON.stringify([wr, wt, sent].map(h => [h.includes('data-lid="abcdef012345">Letter<'), h.includes('data-act="letter"')])) === '[[true,true],[false,false],[false,false]]', 'the letter when one may be sent, not before April 1 and not twice');
  const booked = R.lpRow(D, Object.assign({}, x, { rule: 'write', status: 'call', status_label: 'Call booked', on: '2026-12-15', due_now: true }));
  ok(booked.includes('class="reach"') && booked.includes('data-act="noanswer"'), 'a call they asked for, on its day: Text and Call');
  const LS = require('../lists.js'), letter = LS.fillLetter(LS.LETTERS.left.t, { f: 'Alice', name: 'Alice Sample', c: ['Aetna'] });
  ok(letter.startsWith('Dear Alice,\n\nI see that your Aetna plan with me has ended.') && /If you would rather not hear from me again/.test(letter) && !/enroll|switch|premium|benefit|compare|save|new plan|better|Medicare|April|free/i.test(letter), 'the letter: a kind word and a way out, nothing about plans or enrolling');
  const due = R.lpRow(D, Object.assign({}, x, { status: 'call', status_label: 'Call booked', on: '2026-12-15', due_now: true, next: 'Save call today.', kind: 'chargeback', residual_year: 0, clawed: 300, last: { note: 'After <lunch>' } }));
  ok(due.includes('<span class="rd-pill p-late">Call today</span>') && due.includes('<p class="rv-next due">Charged back Dec 1, 2026. Save call today.</p>') && due.includes('<b>$300</b><small>clawed back</small>') && due.includes('<p class="rv-note">After &lt;lunch></p>'), 'a save call due: red, today, what was clawed back, the note');
  const gone = R.lpRow(D, Object.assign({}, x, { status: 'gone', status_label: 'Gone', next: 'Gone: cost (Dec 2, 2026).' }));
  ok(gone.includes('<span class="rd-pill p-skipped">Gone</span>') && gone.includes('>Details</button>') && !gone.includes('data-act="call"') && !gone.includes('Ask who helped them'), 'a lapse that’s gone: Details, no reason hint');
  ok(R.lpCell(null).includes('lp-na') && R.lpCell({ pct: 95, n: 20, kept: 19, months: 12 }).includes('lp-h4') && R.lpCell({ pct: 40, n: 2, kept: 1, months: 3, few: true }).includes('lp-h0 lp-few'), 'cohort cells coloured by how well they hold; a dash when too young');
  ok(R.lpIn(x, 'work') && !R.lpIn(x, 'booked') && R.lpIn(Object.assign({}, x, { status: 'tried' }), 'booked') && R.lpIn(Object.assign({}, x, { status: 'tried', due_now: true }), 'work') && R.lpIn(Object.assign({}, x, { status: 'saved' }), 'done'), 'To work / Booked / Done pick the right lapses');
  // the demo book (made up) has lapses to show
  const DM = require('../docs/demo-data.js').summary();
  ok(DM.lapses.totals.lost >= 5 && DM.lapses.totals.due_now >= 1 && DM.lapses.totals.saved >= 1 && DM.lapses.totals.gone >= 1 && DM.lapses.cohorts.by_month.length >= 12, 'the demo book has lapses to work, a save call due, a save and one gone, and a year of cohorts');
  ok(DM.followups.items.some(i => i.kind === 'save' && i.lid) && DM.followups.items.some(i => (i.kind === 'lapse' || i.kind === 'chargeback') && i.lid), 'and a save call on Follow-ups, and its own calls linked to Retention');
  for (const f of ['lapses.js', 'test/lapses.test.js']) {
    const hsf = path.join(__dirname, '..', '..', 'HiStak', f);
    if (fs.existsSync(hsf)) ok(fs.readFileSync(hsf, 'utf8') === read(f), f + ' is the same file as HiStak\'s');
  }
}
// Keep in touch (touch.js -> DATA.touch; the same view in Roost and HiStak): birthdays (one, or a pasted list matched to
// the clients by name, the year dropped), each client's years with you, the clients not in touch for a year, a message
// for each ready to copy, marks and touches logged by a coded id. The page's helpers run here on made-up names.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cut = (t, a, b) => t.slice(t.indexOf(a), t.indexOf(b, t.indexOf(a)));
  const PAGE = html, JS = html, CSS = html;
  const TESTKEY = s => s, TESTLINK = () => '';
  // Roost's script as HiStak's: only the client's link differs
  const TOHS = t => t.replace("// A client's link: the name, as Roost's other pages link a client.\nfunction tcCli(name){ return `<a class=\"tc-cli\" href=\"#/client/${esc(encodeURIComponent(name))}\" data-client=\"${esc(encodeURIComponent(name))}\">${titleize(name)}</a>`; }\nfunction tcOpenClient(el){ openClient(decodeURIComponent(el.dataset.client),null,'touch'); }",
    "// A client's link: the opaque key HiStak links a client by, never the name (cliLink).\nfunction tcCli(name){ return cliLink(name,'tc-cli'); }\nfunction tcOpenClient(el){ openClient(cliOf(el),'touch'); }");
  ok(/<a data-view="reviews"[^\n]*<\/a>\n\s*<a data-view="touch" title="[^"]+"><span class="ic">[^<]+<\/span><span class="lbl">Keep in Touch<\/span><\/a>/.test(PAGE), 'Keep in Touch is under Clients, after Annual Reviews');
  const v = cut(PAGE, '<section class="view" id="view-touch">', '</section>');
  ok(['tcShow', 'tcPasteBtn', 'tcPrintBtn', 'tcCsvBtn', 'tcKpis', 'tcPasteCard', 'tcPasteForm', 'tcPasteIn', 'tcPreview', 'tcPvSum', 'tcPvList', 'tcPvSave', 'tcFormCard', 'tcForm',
    'tcMonth', 'tcDay', 'tcDelBtn', 'tcListCard', 'tcFind', 'tcWin', 'tcList', 'tcMoreBar', 'tcYearCard', 'tcMonths', 'tcYearSum', 'tcTplForm', 'tcTplBirthday', 'tcTplAnniv', 'tcTplCheckin'].every(id => v.includes(`id="${id}"`)),
    'the page has its lists, the paste and birthday forms, the year ahead and the messages');
  ok(!/onclick|onsubmit|onchange|oninput|style=|data-click/.test(v), 'no inline handlers or styles in the view (delegated listeners)');
  ok(/a birthday as the month and day only \(never the year\)/.test(v) && /coded id rather than their name/.test(v), 'the page says what it keeps');
  ok(/\['\w+',\(\)=>renderProspects\(\)\],\n  \['\w+',\(\)=>renderTouch\(\)\],/.test(JS) && /renderTcHome\(\);   \/\/ keep in touch/.test(JS), 'the view is drawn with the rest, and Home has its card');
  ok(/<div class="wel-sectlab" id="welTcLab" hidden>Keep in touch<\/div>\n\s*<div class="card wel-tc" id="welTc" hidden><\/div>/.test(PAGE), 'Home has a Keep in touch card, hidden with nothing this week');
  ok(/\n  touch:\['[^']+','[^']+'\]/.test(JS) && /label:'Add birthdays from a list'[^\n]*tcOpenPaste\(\)/.test(JS) && /view:'touch'\}/.test(JS.slice(JS.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/touch:'Keep in touch'/.test(JS), 'a client opened from it comes back to it');
  ok(/summary\.touch = buildTouch\(/.test(rd('aggregate.js')), 'the summary carries it');
  ok(/"test": "[^"]*node test\/touch\.test\.js/.test(rd('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/touch', \{ action: 'template'/.test(rd('test/data-cache-server.test.js')), 'a change drops the /api/data cache (data-cache-server test)');
  ok(/'\.tc-list > \.tc-row'/.test(rd('test/fixtures/row-lists.js')) && /,\.pq-list,\.tc-list,/.test(CSS), 'its rows are one height (rows test, row-heights CSS)');
  // the page's helpers, on made-up names
  const src = cut(JS, 'let _tcShow=', 'function renderTouch(');
  const R = new Function('esc', 'fmtDate', 'chkPlural', 'isoToday', 'DATA', 'titleize', 'rdPill', 'fmt0', 'cliKey', 'cliLink', 'cliOf', '$', 'fuToast', 'openClient',
    `${src}; return { tcParseLine, tcParseList, tcFill, tcOccRow, tcCliRow, tcPreviewHtml, tcRaw, tcPhoneDigits, tcPhoneFmt, tcPvWhat, setShow: k => { _tcShow = k; } };`)(
    esc, iso => { const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p = iso.split('-').map(Number); return `${M[p[1] - 1]} ${p[2]}, ${p[0]}`; },
    (k, a, b) => k + ' ' + (k === 1 ? a : b), () => '2026-12-18', {}, s => esc(s), (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`, x => '$' + Math.round(x),
    TESTKEY, TESTLINK, () => null, () => null, () => {}, () => {});
  eq(['Sample, Alice\t03/14/1951', 'Alice Sample, March 14, 1951', 'DOB: 1949-07-04 DEMO, IRIS', '14 Feb Bob Baker', 'Mark Sample 2/29', 'May Sample, May 5', 'Ann Example 13/45/1950', 'Nobody here', 'Sept. 9th Lee, Ann']
    .map(l => { const p = R.tcParseLine(l); return [p.name, p.b]; }),
    [['Sample, Alice', '03-14'], ['Alice Sample', '03-14'], ['DEMO, IRIS', '07-04'], ['Bob Baker', '02-14'], ['Mark Sample', '02-29'], ['May Sample', '05-05'], ['Ann Example', null], ['Nobody here', null], ['Lee, Ann', '09-09']],
    'each pasted line: the name, and the month and day (US month first; a year, "DOB:" and the like dropped; a name like Mark or May is not a month)');
  const CL = [{ id: 'aaaaaaaaaaa1', client: 'SAMPLE, ALICE M', b: null }, { id: 'aaaaaaaaaaa2', client: 'BAKER, BOB', b: '07-04' }, { id: 'aaaaaaaaaaa3', client: 'TWIN, TERRY' },
    { id: 'aaaaaaaaaaa4', client: 'TWIN, TERRY J' }, { id: 'aaaaaaaaaaa5', client: 'NUÑEZ, JOSÉ', b: '01-01' }, { id: 'aaaaaaaaaaa6', client: 'LEE, ANN MARIE' }];
  const P = R.tcParseList('Alice Sample 3/14\nBob Baker, July 4\nRobert Baker 1/1\nTerry Twin 5/5\n\nJose Nunez 2/2/1948\nName, Birthday\nAnn Lee 10/31\nAlice M Sample 3/15', { clients: CL });
  eq(P.rows.map(r => [r.name, r.b, r.st, r.cid]), [['Alice Sample', '03-14', 'dup', 'aaaaaaaaaaa1'], ['Bob Baker', '07-04', 'same', 'aaaaaaaaaaa2'], ['Robert Baker', '01-01', 'none', null],
    ['Terry Twin', '05-05', 'many', null], ['Jose Nunez', '02-02', 'change', 'aaaaaaaaaaa5'], ['Name', null, 'nodate', null], ['Ann Lee', '10-31', 'add', 'aaaaaaaaaaa6'], ['Alice M Sample', '03-15', 'add', 'aaaaaaaaaaa1']],
    'matched by the words of the name in any order (accents and initials left out, a middle name on one side only); two clients by one name, or none, are left out; a client listed twice: the last line');
  eq([P.add, P.change, P.same, P.none, P.many, P.nodate, P.dup], [2, 1, 1, 1, 1, 1, 1], 'the counts');
  const PV = R.tcPreviewHtml(P);
  ok(PV.sum === '<b>2</b> to add, <b>1</b> to change, 1 already on file. Left out: 1 not matched to a client, 1 matching more than one client (add it from Everyone), 1 with no birthday or phone number we could read.', 'the preview says what will be saved and what is left out: ' + PV.sum);
  ok(PV.list.indexOf('No client by that name') < PV.list.indexOf('New') && PV.list.includes('Changes (was Jan 1)') && !/data-[a-z-]+="/.test(PV.list), 'the lines left out first; a change says what it was; no data-* attributes');
  // phone numbers: read from a pasted line wherever they sit, kept as touch.js keeps them
  const TK = require('../touch.js');
  for (const x of ['(303) 555-0123', '303.555.0123', '+1 303 555 0123', '1-303-555-0123 ext 4', '555-0123', '103-555-0123', '303 555 0123 4', 'tel 303', ''])
    eq(R.tcPhoneDigits(x), TK.normPhone(x), 'the page reads a number exactly as touch.js does: ' + JSON.stringify(x));
  eq([R.tcPhoneFmt('3035550123'), R.tcPhoneFmt('')], [TK.fmtPhone('3035550123'), ''], 'and shows it the same way');
  eq(['Sample, Alice\t03/14/1951\t(303) 555-0123', 'Bob Baker 720.555.0199 July 4', 'Cell: 303-555-0142 Carla Cruz', 'Dana Diaz, 1 (720) 555-0177 x12, DOB 1950-02-03', 'Eve Evans 555-0123 3/3', 'Fred Fox 303-555-01234']
    .map(l => { const p = R.tcParseLine(l); return [p.name, p.b, p.p || null]; }),
    [['Sample, Alice', '03-14', '3035550123'], ['Bob Baker', '07-04', '7205550199'], ['Carla Cruz', null, '3035550142'], ['Dana Diaz', '02-03', '7205550177'], ['Eve Evans 555-0123', '03-03', null], ['Fred Fox 303-555-01234', null, null]],
    'a pasted line: the number (any US form, "Cell:" and an extension dropped), the birthday and the name; a number with no area code, or too long, is not read as one');
  const CL2 = [{ id: 'cccccccccc01', client: 'SAMPLE, ALICE', b: '03-14', phone: null }, { id: 'cccccccccc02', client: 'BAKER, BOB', b: null, phone: '7205550199' },
    { id: 'cccccccccc03', client: 'CRUZ, CARLA', b: '01-01', phone: '3035550100' }, { id: 'cccccccccc04', client: 'DIAZ, DANA', b: null, phone: null }];
  const P2 = R.tcParseList('Alice Sample 3/14 (303) 555-0123\nBob Baker 720-555-0199\nCarla Cruz 303 555 0142\nDana Diaz 303-555-0150\nNobody Atall 303-555-0111', { clients: CL2 });
  eq(P2.rows.map(r => [r.name, r.b, r.p, r.st]), [['Alice Sample', '03-14', '3035550123', 'add'], ['Bob Baker', null, '7205550199', 'same'], ['Carla Cruz', null, '3035550142', 'change'],
    ['Dana Diaz', null, '3035550150', 'add'], ['Nobody Atall', null, '3035550111', 'none']], 'a number alone is enough for a line; the same number is already on file; a new one over another is a change');
  eq([P2.bdays, P2.phones, R.tcPvWhat(P2), R.tcPvWhat({ bdays: 1, phones: 0 })], [0, 3, '3 phone numbers', '1 birthday'], 'Save counts the birthdays and the numbers that change');
  const PV2 = R.tcPreviewHtml(P2);
  ok(PV2.list.includes('<b>Mar 14 &middot; (303) 555-0123</b>') && PV2.list.includes('Changes (was (303) 555-0100)') && PV2.list.includes('Already on file'), 'the preview shows the birthday and the number, and what a changed number was');
  // a message, filled in as touch.js fills it
  const T = require('../touch.js');
  for (const [tpl, ctx] of [[T.DEFAULT_TPL.anniv, { first: 'Alice', name: 'Alice Sample', years: 5, since: '2021-12-20' }], ['Hi {first}, {years} since {since} , {name}!', { first: '', name: 'Bo Baker', years: 1, since: '' }], ['{first}', {}]])
    eq(R.tcFill(tpl, ctx), T.fillTemplate(tpl, ctx), 'the page fills a message exactly as touch.js does: ' + R.tcFill(tpl, ctx).slice(0, 50));
  // a row: a birthday to mark, then one marked
  const o = { id: 'bbbbbbbbbbb1', kind: 'birthday', cid: 'aaaaaaaaaaa1', client: 'SAMPLE, ALICE <M>', date: '2026-12-20', y: 2026, in: 2, years: null, since: null, lines: ['Medicare Advantage'], status: 'open', done: null, missed: false, msg: 'Happy birthday, Alice! <3' };
  const row = R.tcOccRow({}, o);
  ok(row.includes('<span class="rd-pill p-soon">In 2 days</span>') && row.includes('Birthday, Sun Dec 20 &middot; Medicare Advantage') && row.includes('&ldquo;Happy birthday, Alice! &lt;3&rdquo;')
    && row.includes('data-act="copy" data-id="bbbbbbbbbbb1"') && row.includes('<select class="sel" data-act="mark" data-id="bbbbbbbbbbb1"') && row.includes('<option value="card">Card sent</option>') && row.includes('data-act="skip"'),
    'a birthday in two days: its day, the message, Copy, Mark done (card, call, text, email, visit) and Skip');
  ok(!/onclick|style=|data-click/.test(row) && !/data-(?!client=)[a-z-]+="[^"]*(SAMPLE|ALICE)/.test(row), 'no inline handlers; no name in a data-* attribute (but Roost\'s own client link, which is the name)');
  // a row with a number: Text (the message written in) and Call, the number for a computer; without one, Add phone
  const oT = Object.assign({}, o, { phone: '3035550123', phone_fmt: '(303) 555-0123', tel: 'tel:+13035550123', sms: 'sms:+13035550123?&body=' + encodeURIComponent(o.msg) });
  const rowT = R.tcOccRow({}, oT);
  ok(rowT.includes('<a class="btn tc-txt" href="sms:+13035550123?&amp;body=Happy%20birthday%2C%20Alice!%20%3C3"') && rowT.includes('<a class="btn tonal tc-call" href="tel:+13035550123"')
    && rowT.includes('<span class="tc-num">(303) 555-0123</span>') && !rowT.includes('data-act="phone"'), 'a birthday with a number on file: Text with the message, Call, and the number');
  ok(row.includes('data-act="phone" data-id="aaaaaaaaaaa1"') && row.includes('>Add phone</button>') && !row.includes('tel:'), 'no number: Add phone, on the client');
  ok(rowT.indexOf('tc-reach') < rowT.indexOf('data-act="copy"'), 'Text and Call come first (on a phone, their own line)');
  const done = R.tcOccRow({}, Object.assign({}, o, { status: 'done', done: { d: '2026-12-17', v: 'card', label: 'Card sent' } }));
  ok(done.includes('<span class="rd-pill p-done">Card sent</span>') && done.includes('<p class="tc-line">Card sent Dec 17, 2026.</p>') && done.includes('data-act="unmark"') && !done.includes('data-act="mark"'), 'marked: what was sent and when, and Not done');
  const ann = R.tcOccRow({}, Object.assign({}, o, { kind: 'anniv', years: 5, since: '2021-12-20', in: -3, missed: true }));
  ok(ann.includes('<span class="rd-pill p-late">Missed</span>') && ann.includes('5 years with you, Sun Dec 20 &middot; client since Dec 20, 2021') && ann.includes('<small>With you</small><b>Dec 20</b><small>5 years</small>'), 'a client anniversary missed: its years and the day they became a client');
  R.setShow('quiet');
  const c = { id: 'aaaaaaaaaaa1', client: 'SAMPLE, ALICE', name: 'Alice Sample', lines: ['Med Supp'], since: '2019-03-01', years: 7, b: '03-14', birthday_next: '2027-03-14', last_touch: '2025-06-01', last_how: 'review', quiet: true, quiet_days: 565, residual_year: 1234.4, history: [{ i: 1, d: '2025-06-01', k: 'checkin', v: 'call', y: null }, { i: 0, d: '2024-03-14', k: 'birthday', v: 'card', y: 2024 }], msg_checkin: 'Hi Alice' };
  const cr = R.tcCliRow({ today: '2026-12-18' }, c);
  ok(cr.includes('<span class="rd-pill p-due">Not in touch</span>') && cr.includes('Med Supp &middot; 7 years with you (since Mar 1, 2019) &middot; birthday Mar 14') && cr.includes('<p class="tc-line due">Last in touch Jun 1, 2025 (annual review).</p>')
    && cr.includes('<b>$1234</b>') && cr.includes('data-act="copy-checkin"') && cr.includes('data-act="log" data-id="aaaaaaaaaaa1"') && cr.includes('>Birthday</button>'), 'a client not in touch: lines, years, birthday, the last touch, residual, Copy check-in, Log a touch');
  eq(R.tcRaw(Object.assign({}, c, { phone: '3035550123', history: [] })), { b: '03-14', p: '3035550123' }, 'Undo keeps the number');
  ok(R.tcCliRow({ today: '2026-12-18' }, Object.assign({}, c, { phone: '3035550123', phone_fmt: '(303) 555-0123', tel: 'tel:+13035550123', sms: 'sms:+13035550123?&body=Hi%20Alice' })).includes('href="sms:+13035550123?&amp;body=Hi%20Alice"'), 'Text on a client not in touch carries the check-in');
  // Call / Text on the other pages: by name, from DATA.touch.reach (a lapsed client too); the client page offers to add one
  const DT = { touch: { clients: [{ id: 'aaaaaaaaaaa9', client: 'NONUM, NED' }], reach: { 'SAMPLE, ALICE': { phone: '3035550123', phone_fmt: '(303) 555-0123', tel: 'tel:+13035550123', sms: 'sms:+13035550123' } } } };
  const RA = new Function('esc', 'fmtDate', 'chkPlural', 'isoToday', 'DATA', 'titleize', 'rdPill', 'fmt0', 'cliKey', 'cliLink', 'cliOf', '$', 'fuToast', 'openClient',
    `const nrBtn = () => '', ttHtml = () => '', lpData = () => DATA.lapses || {}; ${JS.slice(JS.indexOf('function lpRule(k)'), JS.indexOf('function lpRow(D,x)'))}; ${src}; return { tcReachAny, tcClientReach };`)(esc, () => '', (k, a, b) => k + ' ' + (k === 1 ? a : b), () => '2026-12-18', DT, s => esc(s), () => '', x => '$' + x, TESTKEY, TESTLINK, () => null, () => null, () => {}, () => {});
  eq(RA.tcReachAny('SAMPLE, ALICE'), '<span class="tc-reach tc-any"><a class="btn tc-txt" href="sms:+13035550123" aria-label="Text SAMPLE, ALICE">Text</a><a class="btn tonal tc-call" href="tel:+13035550123" aria-label="Call SAMPLE, ALICE, (303) 555-0123">Call</a><span class="tc-num">(303) 555-0123</span></span>',
    'Call / Text for a client with a number (the number itself on a computer)');
  eq([RA.tcReachAny('NONUM, NED'), RA.tcReachAny('toString'), RA.tcReachAny('')], ['', '', ''], 'no number, or a name that is no client: nothing');
  ok(RA.tcClientReach('SAMPLE, ALICE').includes('tc-call') && RA.tcClientReach('NONUM, NED') === '<div class="tc-cli-reach"><button class="btn ghost tc-cli-add" type="button" data-id="aaaaaaaaaaa9" title="Add a phone number">Add phone</button><p class="tc-note tc-know"><button class="ref-lb tc-cli-add" type="button" data-id="aaaaaaaaaaa9" data-at="goes">Birthday, nickname, email, address</button><button class="ref-lb" type="button" data-pp="open" data-id="aaaaaaaaaaa9">On paper</button></p></div>'
    && RA.tcClientReach('GONE, GUS') === '', 'the client page: Call / Text, or Add a phone number for a client in force, or nothing');
  // somebody who left a Medicare plan: the page says what may be done, and never offers Text or Call on the lists
  const RL = require('../lapses.js').RULES, left = (rule, o) => ({ lapses: { rules: RL, lapses: [Object.assign({ id: 'aaaaaaaaaaa7', client: 'GONE, GUS', rule, status: rule === 'wait' ? 'wait' : 'open', still: [] }, o)] } });
  Object.assign(DT, left('wait'));
  ok(RA.tcClientReach('GONE, GUS').includes(RL.wait.tag) && RA.tcClientReach('GONE, GUS').includes('April 1') && !/data-lid/.test(RA.tcClientReach('GONE, GUS')), 'left at AEP, in January: no contact before April 1, no letter yet');
  Object.assign(DT, left('write'));
  ok(RA.tcClientReach('GONE, GUS').includes(RL.write.tag) && /data-lid="aaaaaaaaaaa7">Letter</.test(RA.tcClientReach('GONE, GUS')), 'later: the letter');
  Object.assign(DT, left('write', { still: ['Dental / Vision'] })); eq(RA.tcClientReach('GONE, GUS'), '', 'still with you for another line: a client like any other');
  Object.assign(DT, left('write', { status: 'wrote' })); eq(RA.tcClientReach('GONE, GUS'), '', 'written to: nothing more to do'); delete DT.lapses;
  ok(/const acts=\(!open\?'':it\.rule\?lpLetterBtns\(it\.lid\):it\.kind!=='prospect'&&!compact\?tcReachAny\(it\.client\):''\)\+\(open/.test(JS), 'Follow-ups: Call / Text on each open one (not a prospect, and not somebody who may only be written to)');
  ok(/: tcReachAny\(c\.client\)\+`<button class="btn tonal" type="button" data-act="log"/.test(JS) && /: tcReachAny\(x\.client\)\+`<button class="btn tonal" type="button" data-act="call"/.test(JS), 'Annual reviews and Retention: Call / Text before Log review / Save call');
  ok(/const cr=\$\('#cliReach'\); if\(cr\)\{[^\n]{0,90}cr\.innerHTML=tcClientReach\(c\.client\);/.test(JS) && /id="cliDetailName"[^\n]*<\/h2>\n\s*<p class="cli-aka" id="cliAka"[^\n]*<\/p>\n\s*<div class="cli-bar"><div id="cliReach"><\/div>/.test(PAGE), 'the client page shows it under the name');
  eq(R.tcRaw(c), { b: '03-14', t: [{ d: '2024-03-14', k: 'birthday', v: 'card', y: 2024 }, { d: '2025-06-01', k: 'checkin', v: 'call' }] }, 'Undo puts back the record as saved (oldest touch first)');
  ok(/if \(url === '\/api\/touch' && req\.method === 'POST'\) \{\n\s*return handleTouch\(req, res\);/.test(rd('server.js')) && /const r = touch\.applyAction\(profile\.touch, o\);/.test(rd('server.js')), 'the server applies one change through touch.js, in the profile');
  ok(/'\/api\/touch': function \(init\)/.test(rd('mobile/mobile-runtime.js')) && /touch: __req\('touch\.js'\)/.test(rd('mobile/build.js')) && /"touch\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone builds and the Windows app ship it');
  ok(/<button class="welchip" onclick="gotoView\('touch'\)">Keep in touch<\/button>/.test(PAGE), "Home's Dig deeper has it");
  // the same view as HiStak's: markup, styles and script (the client's link differs: Roost's is the name, HiStak's the key)
  const hs = f => path.join(__dirname, '..', '..', 'HiStak', f);
  if (fs.existsSync(hs('app.js'))) {
    const H = f => fs.readFileSync(hs(f), 'utf8').replace(/\r\n/g, '\n');
    ok(cut(H('index.html'), '<section class="view" id="view-touch">', '</section>') === v, "the view's markup is HiStak's");
    ok(cut(H('app.css'), '/* Keep in touch (touch.js)', '/* Lapses (lapses.js)') === cut(PAGE, '/* Keep in touch (touch.js)', '/* Lapses (lapses.js)'), "the styles are HiStak's");
    ok(TOHS(cut(PAGE, '// ================= KEEP IN TOUCH', '\n// ================= LAPSES')) === cut(H('app.js'), '// ================= KEEP IN TOUCH', '\n// ================= LAPSES'), "the script is HiStak's");
    for (const f of ['touch.js', 'test/touch.test.js']) ok(H(f) === rd(f), f + " is the same file as HiStak's");
  }
}
// Applications (apps.js -> DATA.apps; the same view in Roost and HiStak): every application the agent writes, matched to
// its first commission on the statements, what's waiting, not paid when due or paid short, expected against paid by
// month and carrier, a dispute filled in to ask the carrier. Saved by a coded client id (a new client by name). The
// page's helpers run here on made-up applications.
{
  const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cut = (t, a, b) => t.slice(t.indexOf(a), t.indexOf(b, t.indexOf(a)));
  const PAGE = html, JS = html, CSS = html;
  // Roost's script as HiStak's: only how a client's page is opened differs (the argument order of openClient)
  const TOHS = t => t.replace("function apOpenClient(name){ openClient(name,null,'apps'); }", "function apOpenClient(name){ openClient(name,'apps'); }");
  ok(/<a data-view="disputes">[^\n]*<\/a>\n\s*<a data-view="apps" title="[^"]+"><span class="ic">[^<]+<\/span><span class="lbl">Applications<\/span><\/a>/.test(PAGE), 'Applications is under Money › Pay, after Disputes');
  const v = cut(PAGE, '<section class="view" id="view-apps">', '</section>');
  ok(['apShow', 'apAddBtn', 'apPrintBtn', 'apCsvBtn', 'apKpis', 'apFormCard', 'apForm', 'apWho', 'apWhoNote', 'apCar', 'apLine', 'apW', 'apE', 'apX', 'apXNote', 'apNote', 'apSaveMore', 'apMsg',
    'apWhoList', 'apCarList', 'apListCard', 'apFind', 'apList', 'apMoreBar', 'apMonCard', 'apMonTable', 'apMonWhen'].every(id => v.includes(`id="${id}"`)), 'the page has its lists, the form, and the month-by-month table');
  ok(!/onclick|onsubmit|onchange|oninput|style=|data-click/.test(v), 'no inline handlers or styles in the view (delegated listeners)');
  ok(/a client on your statements by a coded id rather than their name/.test(v), 'the page says what it keeps');
  ok(/\['\w+',\(\)=>renderTouch\(\)\],\n  \['\w+',\(\)=>renderApps\(\)\],/.test(JS) && /renderApHome\(\);   \/\/ applications/.test(JS), 'the view is drawn with the rest, and Home has its card');
  ok(/<div class="wel-sectlab" id="welApLab" hidden>Applications to chase<\/div>\n\s*<div class="card wel-ap" id="welAp" hidden><\/div>/.test(PAGE), 'Home has an Applications card under Money on the table, hidden with nothing to chase');
  ok(/\n  apps:\['[^']+','[^']+'\]/.test(JS) && /label:'Add an application'[^\n]*apOpenForm\(\)/.test(JS) && /view:'apps'\}/.test(JS.slice(JS.indexOf('const TOUR_STEPS'))), 'Search and the tour find it');
  ok(/apps:'Applications'/.test(JS), 'a client opened from it comes back to it');
  ok(/summary\.apps = buildApps\(/.test(rd('aggregate.js')), 'the summary carries it');
  ok(/"test": "[^"]*node test\/apps\.test\.js/.test(rd('package.json')), 'npm test runs its unit test');
  ok(/\['\/api\/apps', \{ action: 'add'/.test(rd('test/data-cache-server.test.js')), 'a change drops the /api/data cache (data-cache-server test)');
  ok(/'\.ap-list > \.ap-row'/.test(rd('test/fixtures/row-lists.js')) && /,\.tc-list,\.ap-list,/.test(CSS), 'its rows are one height (rows test, row-heights CSS)');
  // the page's helpers, on made-up applications
  const src = cut(JS, 'let _apShow=', 'function renderApps(');
  const fmt = x => (x < 0 ? '-' : '') + '$' + Math.abs(x).toFixed(2);
  const R = new Function('esc', 'fmtDate', 'chkPlural', 'isoToday', 'DATA', 'titleize', 'rdPill', 'fmt0', 'fmt', '$', 'fuToast', 'openClient', 'thead',
    `${src}; return { apEffective, apSameCar, apWho, apTypical, apRow, apMonthsHtml, apRaw, apRows, setShow: k => { _apShow = k; } };`)(
    esc, iso => { const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p = iso.split('-').map(Number); return `${M[p[1] - 1]} ${p[2]}, ${p[0]}`; },
    (k, a, b) => k + ' ' + (k === 1 ? a : b), () => '2026-12-18', { apps: { status_labels: require('../apps.js').STATUS, outs: require('../apps.js').OUTS } }, s => esc(s),
    (st, l) => `<span class="rd-pill p-${st}">${esc(l)}</span>`, x => '$' + Math.round(x), fmt, () => null, () => {}, () => {}, () => '');
  const AP = require('../apps.js');
  for (const f of Object.keys(AP.LINES)) for (const w of ['2026-10-14', '2026-10-15', '2026-12-07', '2026-12-08', '2026-12-31', '2027-01-15', '2027-03-31', '2026-06-30', 'x'])
    eq(R.apEffective(f, w) || null, AP.defaultEffective(f, w), `the form fills in the day it takes effect as apps.js does (${f}, ${w})`);
  for (const [a, b] of [['Humana', 'HUMANA INC.'], ['WellCare Health Plans', 'Wellcare'], ['Aetna', 'CVS Health'], ['UHC', 'UHC Medicare'], ['Ace', 'Acme'], ['', 'x']])
    eq(R.apSameCar(a, b), AP.sameCarrier(a, b), `two names for one carrier, as apps.js has it (${a} / ${b})`);
  const D = { clients: [{ id: 'aaaaaaaaaaa1', client: 'SAMPLE, ALICE M', name: 'Alice M Sample' }, { id: 'aaaaaaaaaaa2', client: 'TWIN, TERRY', name: 'Terry Twin' }, { id: 'aaaaaaaaaaa3', client: 'TWIN, TERRY', name: 'Terry Twin' }],
    carriers: ['Humana', 'Aetna'], typical: { carrier: { Humana: { ma: { n: 6, amount: 310 } } }, line: { ms: { n: 4, amount: 235 } } } };
  eq([R.apWho(D, 'alice m sample').kind, R.apWho(D, 'Sample, Alice M').c.id, R.apWho(D, 'Alice Sample').c.id, R.apWho(D, 'Alicia Sample').kind, R.apWho(D, 'Terry Twin'), R.apWho(D, '  '), R.apWho(D, 'Ruth  Sample')],
    ['book', 'aaaaaaaaaaa1', 'aaaaaaaaaaa1', 'new', { kind: 'many', n: 2 }, { kind: 'none' }, { kind: 'new', name: 'Ruth Sample' }],
    'the client typed: one on the statements (the same words, any order, initials left out), a new client, or two by one name');
  eq([R.apTypical(D, 'humana inc', 'ma'), R.apTypical(D, 'Aetna', 'ms'), R.apTypical(D, 'Aetna', 'dv')], [{ amount: 310, n: 6, carrier: 'Humana' }, { amount: 235, n: 4, carrier: null }, null],
    'what to expect: the carrier’s own usual advance, else the line’s, else nothing');
  const base = { id: 'a7', cid: 'aaaaaaaaaaa1', client: 'SAMPLE, ALICE <M>', name: 'Alice <M> Sample', new_client: false, in_book: true, carrier: 'Humana', typed_carrier: 'Humana', f: 'ma', line: 'Medicare Advantage',
    written: '2026-11-02', effective: '2027-01-01', due: '2027-02-15', expected: 310, expected_from: 'carrier', x: null, paid: 0, paid_on: null, product: null, policy: null, matched_by: null,
    linked: false, link_lost: false, gap: 0, out: null, out_label: null, ok: false, note: '', days_late: 0, in_days: 59, chargeback: 0, maybe: [], before: false, raw: { c: 'aaaaaaaaaaa1', car: 'Humana', f: 'ma', w: '2026-11-02' } };
  const DD = { as_of: '2026-12-10' };
  const late = R.apRow(DD, Object.assign({}, base, { status: 'late', due: '2026-11-29', days_late: 11, gap: 310, in_days: null,
    maybe: [{ key: 'bbbbbbbbbbb1', carrier: 'Aetna', line: 'Med Supp', product: 'Plan G', start: '2026-11-30', paid: 240 }] }));
  ok(late.includes('<span class="rd-pill p-late">Not paid</span>') && late.includes('Due Nov 29, 2026: no commission on your statements (the newest is Dec 10), 11 days late.')
    && late.includes('<small>Not paid</small><b>$310.00</b><small>due Nov 29</small>') && late.includes('data-act="raise" data-id="a7"') && late.includes('<select class="sel" data-act="link" data-id="a7"')
    && late.includes('<option value="bbbbbbbbbbb1">Aetna Med Supp, Nov 30 ($240.00)</option>') && late.includes('<option value="withdrawn">Withdrawn by the client</option>'),
    'not paid: when it was due and how late, the amount, Ask the carrier, a new policy of theirs to link, Not going ahead');
  ok(late.includes('<a class="ap-cli" href="#/apps" data-id="a7">Alice &lt;M&gt; Sample</a>') && !/data-[a-z-]+="[^"]*(SAMPLE|ALICE|Alice)/i.test(late) && !/href="[^"]*(SAMPLE|Alice)/i.test(late) && !/onclick|style=|data-click/.test(late),
    'the client’s link carries the application’s own id: no name in an href or a data-* attribute; no inline handlers; a name is escaped');
  const short = R.apRow(DD, Object.assign({}, base, { status: 'short', paid: 150, paid_on: '2026-11-26', product: 'GOLD PLUS', policy: 'H-6', gap: 160, before: true, matched_by: 'auto' }));
  ok(short.includes('<span class="rd-pill p-due">Paid short</span>') && short.includes('Paid $150.00 on Nov 26, 2026 (GOLD PLUS): $160.00 under the $310.00 this carrier usually pays you.')
    && short.includes('a change from one plan to another often pays the renewal rate') && short.includes('data-act="ok"') && short.includes('<small>Short</small><b>$160.00</b><small>of $310.00</small>') && !short.includes('H-6'),
    'paid short: what came in, against what, the renewal-rate note, Paid in full; the policy number isn’t in the markup');
  const youx = R.apRow(DD, Object.assign({}, base, { status: 'short', paid: 350, paid_on: '2026-11-25', gap: 50, expected: 400, expected_from: 'you', x: 400 }));
  ok(youx.includes('$50.00 under the $400.00 you expected.'), 'short of what you typed says so');
  const paid = R.apRow(DD, Object.assign({}, base, { status: 'paid', paid: 240, paid_on: '2026-11-30', matched_by: 'hand', linked: true, carrier: 'Aetna', typed_carrier: 'CVS Health' }));
  ok(paid.includes('<span class="rd-pill p-done">Paid</span>') && paid.includes('Paid $240.00 on Nov 30, 2026 &middot; linked by you.') && paid.includes('Aetna Medicare Advantage (typed as CVS Health)') && paid.includes('data-act="unlink"') && !paid.includes('data-act="raise"'),
    'paid, linked by hand: under the carrier on the statement (typed as another), Unlink');
  const wait = R.apRow(DD, Object.assign({}, base, { status: 'waiting', new_client: true, in_book: false, client: null, cid: null, name: 'Ruth Sample' }));
  ok(wait.includes('<span class="rd-pill p-todo">Waiting</span>') && wait.includes('Due by Feb 15, 2027 (in 59 days): not on a statement yet.') && wait.includes('new client') && !wait.includes('ap-cli') && wait.includes('<b class="ap-name">Ruth Sample</b>'),
    'waiting: due by when; a new client not yet on the statements has no link');
  const out = R.apRow(DD, Object.assign({}, base, { status: 'out', out: 'withdrawn', out_label: 'Withdrawn by the client' }));
  ok(out.includes('<span class="rd-pill p-skipped">Not going ahead</span>') && out.includes('data-act="back"') && !out.includes('data-act="out"'), 'not going ahead: Back on the list');
  eq(R.apRaw(Object.assign({}, base, { raw: { c: 'aaaaaaaaaaa1', car: 'Humana', f: 'ma', w: '2026-11-02', ok: 1 } })), { c: 'aaaaaaaaaaa1', car: 'Humana', f: 'ma', w: '2026-11-02', ok: 1 }, 'Undo puts back the application as saved');
  // the month-by-month table, from apps.js on the demo book's applications
  const demo = require('../docs/demo-data.js');
  const S = require('../aggregate.js').buildSummary(demo.recs, { today: '2026-12-18', profile: { apps: demo.DEMO_APPS, todos: demo.DEMO_TODOS, soa: demo.DEMO_SOA, newclients: demo.DEMO_NEWCLIENTS, lists: demo.DEMO_LISTS } }), M = R.apMonthsHtml(S.apps);
  ok(M.includes('<th class="num">Expected</th>') && /<tr class="ap-mt-mon"><td class="mc-title mc-1 ap-mt-who">Jan 2027 <span class="ap-ahead">ahead<\/span><\/td><td class="num mc-r" data-label="Apps">7<\/td><td class="num mc-r" data-label="Apps paid">4<\/td>/.test(M)
    && M.includes('<td class="num mc-r" data-label="Expected">$1798.00</td><td class="num mc-r" data-label="Paid">$899.00</td><td class="num mc-r mc-2 neg" data-label="Short">-$177.00</td>')
    && M.includes('<td class="mc-title mc-1 ap-mt-who">Aetna</td>') && !/<small/.test(M), 'by month and carrier: the apps, how many paid, expected, paid and short (the demo book’s Jan 2027: 7 apps, $1,798 expected, $899 paid, $177 short)');
  eq(R.apMonthsHtml({ months: [] }), '<tbody><tr><td class="hint">Log an application and each month it takes effect shows here, carrier by carrier.</td></tr></tbody>', 'with none logged it says how it fills');
  ok(/if \(url === '\/api\/apps' && req\.method === 'POST'\) \{\n\s*return handleApps\(req, res\);/.test(rd('server.js')) && /const r = apps\.applyAction\(profile\.apps, o\);/.test(rd('server.js')), 'the server applies one change through apps.js, in the profile');
  ok(/'\/api\/apps': function \(init\)/.test(rd('mobile/mobile-runtime.js')) && /apps: __req\('apps\.js'\)/.test(rd('mobile/build.js')) && /"apps\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone builds and the Windows app ship it');
  ok(/<button class="welchip" onclick="gotoView\('apps'\)">Applications<\/button>/.test(PAGE), "Home's Dig deeper has it");
  // the same view as HiStak's: markup, styles and script (opening a client's page differs only in openClient's arguments)
  const hs = f => path.join(__dirname, '..', '..', 'HiStak', f);
  if (fs.existsSync(hs('app.js'))) {
    const H = f => fs.readFileSync(hs(f), 'utf8').replace(/\r\n/g, '\n');
    ok(cut(H('index.html'), '<section class="view" id="view-apps">', '</section>') === v, "the view's markup is HiStak's");
    ok(cut(H('app.css'), '/* Applications (apps.js)', '/* Keep in touch (touch.js)') === cut(PAGE, '/* Applications (apps.js)', '/* Keep in touch (touch.js)'), "the styles are HiStak's");
    ok(TOHS(cut(PAGE, '// ================= APPLICATIONS', '\n// ================= KEEP IN TOUCH')) === cut(H('app.js'), '// ================= APPLICATIONS', '\n// ================= KEEP IN TOUCH'), "the script is HiStak's");
    for (const f of ['apps.js', 'test/apps.test.js']) ok(H(f) === rd(f), f + " is the same file as HiStak's");
  }
}
{ // On a phone: a slow press on a button never selects its words, and an added statement's whole name shows, the answer under it
  const PAGE = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(PAGE.includes('\nbutton,.btn{-webkit-user-select:none;user-select:none}'), "a button's words can't be selected"); n++;
  assert.ok(/@media\(max-width:560px\)\{\.ur(:not\(\.shared-ask\))?\{flex-direction:column;[^}]*\} \.ur-name\{max-width:none;white-space:normal;overflow-wrap:anywhere\}/.test(PAGE), 'the added statements stack on a phone'); n++;
}
{ // Read on a phone or in the laptop's window, "this machine" would be the wrong one: no sentence on the page says it (the app testers, Dec 28 2026)
  const said = html.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).map(l => (/\b[Tt]his (?:computer|PC|machine|laptop)\b.{0,60}/.exec(l) || [])[0]).filter(Boolean);
  assert.deepStrictEqual(said, [], 'words that name the wrong device somewhere'); n++;
}
console.log(`ui-wiring: ${n} checks passed`);
