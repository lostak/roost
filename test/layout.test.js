'use strict';
// Layout checks over index.html (same features as HiStak; only the backend differs):
//  - phone cards: below 640px every wide table shows each row as a small labelled card, no sideways scroll;
//  - desktop fit: at 1280px wide tables fit their card (chips wrap/ellipsis, a client's same-on-every-row
//    columns said once above the table);
//  - phone top bar in two rows, Taxes/Expenses fields two-up / stacked on phones.
// Zero dependencies. Run: node test/layout.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
let n = 0;

// The @media block that holds a given rule, by brace matching.
function mediaBlock(rule) {
  const at = css.indexOf(rule), open = css.lastIndexOf('@media', at);
  let depth = 0, end = -1;
  for (let i = css.indexOf('{', open); i < css.length; i++) { if (css[i] === '{') depth++; else if (css[i] === '}' && --depth === 0) { end = i; break; } }
  return { at, open, end, block: css.slice(open, end + 1) };
}
// A render function's source (up to the next top-level closing brace).
const fnSrc = name => { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists');
  let d = 0; for (let j = html.indexOf('{', i); j < html.length; j++) { if (html[j] === '{') d++; else if (html[j] === '}' && --d === 0) return html.slice(i, j + 1); } };

// 1. Every wide table is a phone-card table.
const ids = ['annTable', 'yearTable', 'cmpTable', 'nbCarrierTable', 'carrierTable', 'dlAgentTable', 'dlCoTable', 'dlPolTable', 'prodTable',
  'retRiskTable', 'retHoldTable', 'retLapseTable', 'projTable', 'convPolTable', 'convFamTable', 'goalDriverTable',
  'audReconTable', 'audDropTable', 'audUnderTable', 'cliTable', 'cliHouseTable', 'cliDetailTable', 'polTable'];
for (const id of ids) { assert.ok(new RegExp(`<table class="mcards[^"]*" id="${id}"[^>]*>`).test(html), `#${id} is a phone-card table`); n++; }
for (const fn of ['renderCashflow', 'renderChargebacks', 'renderRewrites', 'renderCarrierTeach', 'renderForecast', 'renderValue']) {
  assert.ok(/<table class="mcards[^"]*">/.test(fnSrc(fn)), `${fn} builds a phone-card table`); n++;
}

// 2. Cells are labelled on phones; empty lines drop out.
const labelled = (src, labels, what) => { for (const l of labels) { assert.ok(src.includes(`data-label="${l}"`), `${what}: "${l}" is labelled on phones`); n++; } };
const cf = fnSrc('renderCashflow'), rc = fnSrc('renderClients'), oc = fnSrc('openClient');
labelled(cf, ['Residual', 'Bank for taxes', 'Tax payment due', 'Reserve'], 'cash flow');
labelled(rc, ['Policies', 'Net earned', 'Active', 'Lapsed', 'Cross-sell opening', 'People', 'Combined net'], 'clients');
labelled(oc, ['Product', 'Line', 'New business', 'Residual', 'Chargebacks', 'Net', 'Status', 'First written', 'Last residual', 'Payments', 'Writing agents'], 'client policies');
labelled(fnSrc('renderPolicies'), ['Carrier', 'Policy', 'Type', 'Product', '${y}', 'Total', 'Payments'], 'policies');
labelled(fnSrc('rtPolicy') + fnSrc('rtRisk') + fnSrc('rtHold') + fnSrc('rtLost'), ['Policy', 'Safe after', 'At risk', 'Still paying', 'Lapsed', 'Clawed back', 'Net', 'What happened', 'Net so far'], 'retention');
labelled(fnSrc('renderChargebacks'), ['Charged back', 'By dollars', 'By applications', 'Date', 'Carrier', 'Amount', 'Type'], 'chargebacks');
const tbl = oc.slice(oc.indexOf("$('#cliDetailTable').innerHTML"), oc.indexOf("</tr>`).join('')", oc.indexOf("$('#cliDetailTable').innerHTML")));
const cells = (tbl.match(/<td[^>]*>/g) || []).length, lab = (tbl.match(/<td[^>]*data-label=/g) || []).length;
assert.strictEqual(cells - lab, 2, 'every client-policy cell but the policy number and carrier chip has a label'); n++;
assert.ok(/<td class="mc-note" data-label="Tax payment due">/.test(cf), 'a month with no tax payment still says so on phones, so the cards are the same height with nothing blank'); n++;
assert.ok(/<td class="mc-note" data-label="Cross-sell opening">/.test(rc), 'a client with no cross-sell opening still says so on phones'); n++;

// 3. The card layout is phone-only; nothing about it leaks to desktop widths.
const ph = mediaBlock('.tablecard table.mcards{display:block');
assert.ok(ph.at > 0 && /^@media\s*\(max-width:640px\)/.test(ph.block), 'the card layout is a phone-only (<=640px) rule'); n++;
assert.ok(/table\.mcards thead\{display:none\}/.test(ph.block) && /table\.mcards tr\{display:grid/.test(ph.block), 'phones hide the header row and lay each row out as a grid'); n++;
assert.ok(/td\[data-label\]::before\{content:attr\(data-label\)/.test(ph.block), 'each phone value shows its column name'); n++;
assert.ok(/td\.mc-empty\{display:none\}/.test(ph.block), 'empty lines are hidden on phones'); n++;
const dk = mediaBlock('@media (min-width:641px){\n  .tablecard table.mcards{min-width:0}');
assert.ok(/^@media \(min-width:641px\)/.test(dk.block), 'there is one desktop-only block for the wide tables'); n++;
assert.ok(!/display:grid|thead\{display:none|data-label|\.mc-/.test(dk.block), 'the desktop block leaves the phone card layout alone'); n++;
const outside = (css.slice(0, Math.min(ph.open, dk.open)) + css.slice(Math.min(ph.end, dk.end) + 1, Math.max(ph.open, dk.open)) + css.slice(Math.max(ph.end, dk.end) + 1))
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/@media screen and \(max-width:640px\)\{[\s\S]*?\n\}/g, '');   // phone-only too: cards two across when the phone's text is large (tables fit their card)
assert.ok(!/\.mc-|kpis-2up/.test(outside), 'no card rule leaks to desktop widths'); n++;

// 4. Desktop fit at 1280px.
assert.ok(/td \.chip\{white-space:nowrap;[^}]*max-width:13em;overflow:hidden;text-overflow:ellipsis/.test(dk.block), 'chips never split and long ones are cut'); n++;
assert.ok(/td\.cl-lines \.chip\{max-width:none\}/.test(dk.block), 'product-line chips are never cut (they wrap as whole chips)'); n++;
assert.ok(/:has\(thead th:nth-child\(9\)\) thead th\{white-space:normal\}/.test(dk.block), 'very wide tables let two-word headers wrap'); n++;
assert.ok(/\(th,td\)\.d-hide\{display:none\}/.test(dk.block), 'd-hide columns are hidden on desktops only'); n++;
assert.ok(/@media \(max-width:640px\)\{\.d-only\{display:none!important\}\}/.test(css), 'the desktop-only note is hidden on phones'); n++;
assert.strictEqual((html.match(/<span class="chip">\$\{esc\((p|x|u)\.carrier\)\}<\/span>/g) || []).length, 0, 'carrier chips in tables have a hover title with the full name'); n++;
assert.ok(/noCb=det\.every\(p=>!p\.chargebacks\)/.test(oc) && /oneAgent=det\.length>0&&agentSet\.size===1/.test(oc), 'client page knows when a column is the same on every row'); n++;
assert.ok(/\$\{cbC\}" data-label="Chargebacks"/.test(oc) && /\$\{agC\}" data-label="Writing agents"/.test(oc), '... and hides only those cells, on desktops'); n++;
assert.ok(/'All written by '\+esc\(det\[0\]\.agents\)/.test(oc) && html.includes('id="cliDetailNote"'), 'the client page says "All written by ..." once above the table'); n++;
assert.ok(/class="grid2 grid2-wide2"/.test(html) && /@media\(min-width:901px\)\{\.grid2\.grid2-wide2\{/.test(css), 'Largest clawbacks gets the wider column'); n++;

// 4b. Retention's anniversaries call list uses the phone cards (HiStak annTable): client and date on top, policy
//     and residual labelled, the talking point full width; its old bespoke phone grid is gone.
{
  const ra = fnSrc('renderAnniversaries');
  labelled(ra, ['Policy', 'Residual, 12 mo'], 'anniversaries');
  assert.ok(/<td class="when mc-r mc-2">/.test(ra) && /<td class="who mc-title mc-1">/.test(ra) && /<td class="topic mc-full"/.test(ra), 'anniversaries: client and date lead the card, the talking point spans it'); n++;
  assert.ok(/<span class="chip" title="\$\{esc\(r\.carrier\)\}">/.test(ra), 'anniversaries: the carrier chip has a hover title'); n++;
  assert.ok(!/#annTable tbody tr\{display:grid/.test(css) && !/#annTable thead\{display:none\}/.test(css), 'anniversaries: no separate phone grid of its own'); n++;
  const ah = mediaBlock('  .ann-head .seg{order:3;flex-basis:100%;display:flex}');
  assert.ok(/^@media \(max-width:640px\)/.test(ah.block) && /\.ann-head h3\{flex:1 1 0;min-width:0\}/.test(ah.block), 'anniversaries: on phones the 30/60/90 switch gets its own full-width row'); n++;
}
// 4c. Downline: on phones a pill's name, count, amount and start date wrap inside the pill, so the tree never
//     scrolls sideways at 390px (HiStak #22).
assert.ok(/@media \(max-width:640px\)\{\.dlnode\{flex-wrap:wrap;white-space:normal;[^}]*max-width:100%;box-sizing:border-box\}\}/.test(css), 'a Downline pill wraps on phones'); n++;
assert.ok(/^\.dlnode\{display:inline-flex;/m.test(css) && !/^\.dlnode\{[^}]*flex-wrap:wrap/m.test(css), 'desktop pills stay on one line'); n++;

// 5. The phone top bar: one row, the rest under "More" with their words (test/pageheads.test.js opens it in the real app).
const tb = mediaBlock('.appbar>.brand{margin-right:auto}');
assert.ok(/^@media \(max-width:640px\)/.test(tb.block) && tb.open > css.indexOf('.cmdk-trigger{display:inline-flex'), 'top bar rules are phone-only and come after the search button style'); n++;
assert.ok(/\.appbar>\.ab-menu\{display:none;position:absolute/.test(tb.block) && /\.ab-menu \.btlabel,\.ab-menu \.ab-l\{display:inline\}/.test(tb.block), 'the other buttons are in a list, each with its word'); n++;
assert.ok(html.includes('<button class="btn ab-main" onclick="openUpload()">'), 'Upload is the first-row action'); n++;
// what a screen reader says: the bar is a landmark, each Exclude box says whose policy it is, no column without a name
{ const all = html + (fs.existsSync(path.join(__dirname, '..', 'app.js')) ? fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8') : '');
  assert.ok(/<div class="appbar" role="banner">/.test(html), 'the top bar is a landmark'); assert.ok(/class="convExcl"[^\n]*?aria-label="Exclude \$\{esc\(\[p\.client,p\.policy\]/.test(all), 'each Exclude box names its policy'); assert.ok(!/<th><\/th>/.test(all), 'every column has a name'); }
const bar = html.slice(html.indexOf('<div class="appbar"'), html.indexOf('<div class="meta" id="meta">'));
for (const m of bar.matchAll(/<(?:button|a) [^>]*>(?:(?!<\/(?:button|a)>)[\s\S])*?<span class="btlabel">/g))
  { assert.ok(/aria-label="[^"]+"/.test(m[0]), 'a button whose word is dropped on phones keeps an aria-label'); n++; }
assert.ok(/<span class="btlabel"> Light<\/span>/.test(html) && /<span class="btlabel"> Dark<\/span>/.test(html), 'the theme button word is dropped on phones too'); n++;

// 6. Taxes / Expenses fields: two-up on phones, Taxes one column below 480px.
assert.strictEqual((html.match(/<div class="sliders cols3" style="grid-template-columns:1fr 1fr 1fr">/g) || []).length, 2, 'both three-across grids are marked'); n++;
assert.ok(/#view-expenses \.sliders\.cols3,#view-taxes \.sliders\.cols3\{grid-template-columns:1fr 1fr !important/.test(css), 'two-up below 640px'); n++;
assert.ok(/@media\(max-width:480px\)\{\n  #view-taxes \.sliders\.cols3\{grid-template-columns:1fr !important/.test(css), 'Taxes stacks below 480px'); n++;

// 7. The Roost Mobile build still finds the top bar it patches.
const mb = fs.readFileSync(path.join(__dirname, '..', 'mobile', 'build.js'), 'utf8');
for (const m of mb.matchAll(/rep\('(<(?:button|a) class="btn[^']*)'/g)) { assert.ok(html.includes(m[1].replace(/\\'/g, "'")), 'mobile build patch applies: ' + m[1].slice(0, 60)); n++; }

// 8. Quality pass (Dec 2026, same as HiStak): what the route sweep (test/sweep.test.js) found, pinned here too so
//    the plain-node test run holds them even where Playwright isn't installed.
{
  const qp = css.slice(css.indexOf('/* ---- quality pass'));
  assert.ok(qp.length > 100 && qp.length < css.length, 'the quality-pass block is in the stylesheet'); n++;
  assert.ok(/body\{--grad-ink:linear-gradient\(rgba\(0,24,34,\.32\),rgba\(0,24,34,\.32\)\),var\(--grad-brand\)\}/.test(qp)
    && /body\.dark\{--grad-ink:linear-gradient\(rgba\(0,16,24,\.5\),rgba\(0,16,24,\.5\)\),var\(--grad-brand\)\}/.test(qp), 'white text on the brand gradient sits on a scrim, light and dark'); n++;
  assert.ok(/\.btn,\.kpi\.accent,\.nav a\.active,\.aibubble\.you,\.wel-hero,\.visit-banner,#toTop\{background:var\(--grad-ink\)\}/.test(qp), '... on every surface that carries text'); n++;
  assert.ok(/\[hidden\]\{display:none!important\}/.test(qp), 'the hidden attribute always hides (a hidden .btn stayed visible)'); n++;
  assert.ok(/a:not\(\[class\]\):where\(:not\(\.nav a\)\)\{color:var\(--primary\)\}/.test(qp), 'plain links follow the theme, not the browser blue'); n++;
  assert.ok(/\[role="button"\]:focus-visible,\[tabindex\]:focus-visible\{outline:2px solid var\(--ring\)/.test(qp) && /select:focus-visible/.test(qp), 'the focus ring covers selects and card-buttons too'); n++;
  const pq = mediaBlock('  .kpis{grid-template-columns:1fr 1fr;gap:10px}');
  assert.ok(/^@media \(max-width:640px\)/.test(pq.block) && /\.seg\{flex-wrap:wrap;max-width:100%\}/.test(pq.block), 'phones: summary rows two-up, segmented switches wrap'); n++;
  assert.ok(/\.mon-lede\{background:var\(--primary-container\)/.test(qp), 'the newer views\' intros look like the others'); n++;
  // every label in a settings grid names its field
  const sl = [...html.matchAll(/<div class="sl[^"]*"[^>]*><label([^>]*)>/g)];
  assert.ok(sl.length >= 30 && sl.every(m => /for="/.test(m[1])), `all ${sl.length} settings-grid labels are tied to their field`); n++;
  for (const id of ['goalYear', 'goalInput', 'expYear', 'convLevel', 'convLag']) { assert.ok(html.includes(`<label class="lbl-inline" for="${id}">`), `#${id} has a label`); n++; }
  assert.ok(/id="aiAskInput" class="numbox" aria-label=/.test(html) && /id="convSelfExtra" aria-label=/.test(html), 'the Ask box and the extra-name box are labelled'); n++;
  // view headings
  for (const v of ['overview', 'residuals', 'carriers']) { assert.ok(new RegExp(`id="view-${v}">\\n\\s*<h2 class="section">`).test(html), `${v} opens with a heading like every other view`); n++; }
  // Home first, the rest in the background
  const r = fnSrc('render');
  assert.ok(/queueViews\(\);\n  animateCounts\(\);\n\}$/.test(r) && !/renderPolicies/.test(r), 'render() draws Home and queues the other views'); n++;
  assert.ok(/a\.onclick=\(\)=>\{\n  viewReady\(a\.dataset\.view\);/.test(html) && /if\(on\) viewReady\(on\.id\.slice\(5\)\);\n  _viewT=setTimeout\(drainViews,0\);/.test(html), 'opening a view draws that one at once, and the rest fills in behind the one on screen (test/viewsteps.test.js)'); n++;
  for (const [f, v] of [['openClient', 'clients'], ['openChanges', 'overview'], ['openMonth', 'month'], ['openYearEnd', 'yearend'], ['openCheck', 'check'], ['openSeason', 'season']]) { assert.ok(new RegExp(`function ${f}\\([^)]*\\)\\{viewReady\\('${v}'\\);`).test(html), `${f} draws its view first`); n++; }
  assert.ok(!/viewsReady/.test(html), 'a first touch or key never has to wait for pages nobody opened'); n++;
  // Home: four cards, the rest as chips; the steps already done fold into one line; bonuses' empty state
  assert.ok(/welMore\(cards\.filter\(c=>!keep\.includes\(c\)\)\)/.test(fnSrc('renderWelcome')) && html.includes('<div class="wel-more" id="welMore" hidden></div>'), 'Home: what does not fit in four cards is a line of chips'); n++;
  assert.ok(/fold=doneSteps\.length>1/.test(fnSrc('renderOnboarding')), 'Getting started folds the steps already done'); n++;
  assert.ok(/\$\('#bonusCharts'\)\.style\.display=none\?'none':''/.test(fnSrc('renderBonuses')), 'Bonuses: one empty state instead of blank charts'); n++;
}

console.log(`layout: ${n} checks passed`);
