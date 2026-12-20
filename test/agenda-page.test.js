'use strict';
// The Agenda page and Home's "The week ahead" card (agenda.js's DATA.agenda on the page). The same test in Roost and
// HiStak: it reads Roost's index.html, or HiStak's index.html + app.js + app.css, runs the page's own render functions
// on the demo book's agenda, and checks the wiring (menu, Home, Search, tour, phone builds). With the other repo
// checked out beside this one, the view's markup, styles and script must be the same there.
// Synthetic data only, offline, zero dependencies. Run: node test/agenda-page.test.js
process.env.TZ = 'UTC';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const has = f => fs.existsSync(path.join(ROOT, f));
const HISTAK = has('app.js');
const PAGE = rd('index.html'), JS = HISTAK ? rd('app.js') : PAGE, CSS = HISTAK ? rd('app.css') : PAGE;
const cut = (t, a, b) => { const i = t.indexOf(a); return i < 0 ? '' : t.slice(i, t.indexOf(b, i)); };
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- the demo book's agenda, as the page gets it ----
const demoPath = ['docs/demo-data.js', 'test/fixtures/demo-book.js'].find(has);
const demo = require(path.join(ROOT, demoPath));
const { buildSummary } = require('../aggregate.js');
const state = { referrals: demo.DEMO_REFERRALS, disputes: demo.DEMO_DISPUTES, ready: demo.DEMO_READY, t65: demo.DEMO_T65, reviews: demo.DEMO_REVIEWS,
  plan: demo.DEMO_PLAN, prospects: demo.DEMO_PROSPECTS, lapses: demo.DEMO_LAPSES, touch: demo.DEMO_TOUCH, apps: demo.DEMO_APPS };
const TODAY = '2026-12-20';
const S = buildSummary(demo.recs, Object.assign({ convention_level: 'Gold', today: TODAY }, state, { profile: state }));
const AG = S.agenda;
ok(AG && AG.today === TODAY && AG.items.length > 20, 'the summary carries the agenda (built last in buildSummary)');

// ---- the page's own render functions ----
const block = cut(JS, '// ================= AGENDA =================', '(function wireAgenda(){');
ok(block.length > 1000, 'the page has the Agenda script');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt0 = v => '$' + Math.round(Number(v) || 0).toLocaleString('en-US');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = d => { const p = String(d).split('-').map(Number); return `${MON[p[1] - 1]} ${p[2]}, ${p[0]}`; };
const rdPill = (st, label) => `<span class="rd-pill p-${esc(st)}">${esc(label)}</span>`;
const store = {};
const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
const P = new Function('esc', 'fmt0', 'fmtDate', 'rdPill', 'isoToday', 'DATA', 'APP_TAG', 'localStorage', 'toCsv', 'saveTextFile',
  `${block}; return { agData, agRows, agRowHtml, agStripHtml, agHomeHtml, agIcs, agOff, setShow: k => { _agShow = k; } };`)(
  esc, fmt0, fmtDate, rdPill, () => TODAY, { agenda: AG }, HISTAK ? 'histak' : 'roost', localStorage, null, null);

{
  const late = AG.items.find(i => i.late && i.kind === 'dispute');
  const row = P.agRowHtml(late, AG.items.indexOf(late));
  ok(row.startsWith(`<li class="ag-row ag-k-dispute"><a class="ag-go" href="#/disputes" data-n="${AG.items.indexOf(late)}"`), 'a row opens its page; data-n is its place in the agenda');
  ok(row.includes(`<span class="rd-pill p-late">${late.when}</span>`) && /\d+ days late/.test(late.when), 'a late row says how late');
  ok(row.includes(`<b>${esc(late.title)}</b><small>Dispute &middot; ${esc(late.detail)}</small>`), 'the title, then the kind and the detail');
  const paid = AG.items.find(i => !i.late && i.kind === 'pay' && i.amount > 0) || AG.items.find(i => !i.late && i.amount > 0);
  const pr = P.agRowHtml(paid, 0);
  ok(pr.includes(`<span class="ag-amt">${fmt0(paid.amount)}</span>`) && !pr.includes('rd-pill'), 'a row on its day shows its amount, not a pill (the day heading says when)');
  ok(P.agRowHtml(AG.items.find(i => !i.task), 0).includes('ag-row ag-k-') && P.agRowHtml(AG.items.find(i => !i.task), 0).includes(' dated"'), 'a day only worth knowing is marked dated');
}
{
  const rows = P.agRows(AG);
  eq(rows.length, AG.items.length, 'everything shows by default');
  P.setShow('todo');
  eq(P.agRows(AG).map(i => i.id), AG.items.filter(i => i.task).map(i => i.id), 'To do: only the things to do');
  P.setShow('all');
  P.agOff().add('touch');
  eq(P.agRows(AG).some(i => i.kind === 'touch'), false, 'a kind switched off is left out');
  P.agOff().delete('touch');
  const strip = P.agStripHtml(AG, rows, 14, false);
  const chips = [...strip.matchAll(/<button type="button" class="ag-dchip([^"]*)" data-day="([\d-]+)" aria-label="([^"]+)"( disabled)?><small>([^<]+)<\/small><b>(\d+)<\/b><i>(\d*)<\/i><\/button>/g)];
  eq(chips.length, 14, 'two weeks of day chips');
  eq(chips.slice(0, 3).map(c => [c[2], c[5], c[6]]), [[TODAY, 'Today', '20'], ['2026-12-21', 'Tmrw', '21'], ['2026-12-22', 'Tue', '22']], 'today, tomorrow, then the weekday');
  const lateN = AG.items.filter(i => i.late).length, todayN = AG.items.filter(i => !i.late && i.date === TODAY).length;
  eq([chips[0][7], /\blate\b/.test(chips[0][1]), chips[0][3]], [String(lateN + todayN), true, `Today: ${lateN + todayN} things, ${lateN} late`], "today's chip counts today's and the late ones, in red");
  for (const c of chips.slice(1)) {
    const want = AG.items.filter(i => !i.late && i.date === c[2]).length;
    eq([c[7], !!c[4]], [want ? String(want) : '', !want], `${c[2]}: ${want} on the chip${want ? '' : ', and nothing to jump to'}`);
  }
  const home = P.agHomeHtml(AG);
  ok(home.includes('<h3>The week ahead</h3>') && home.includes('href="#/agenda"'), 'Home: The week ahead, opening Agenda');
  eq((home.match(/class="ag-dchip/g) || []).length, 7, 'Home: a week of day chips');
  eq([...home.matchAll(/data-id="([a-f0-9]{12})"/g)].map(m => m[1]), AG.home.rows.map(r => r.id), 'Home: the rows agenda.js picked, in order');
  ok(home.includes(`${AG.home.late} late · ${AG.home.week} to do this week`), 'Home: how many are late and to do this week');
}
{
  const STAMP = Date.UTC(2026, 11, 20, 9);
  const { toIcs } = require('../agenda.js');
  eq(P.agIcs(AG.items, 'Roost', STAMP), toIcs(AG, { app: 'Roost', stamp: STAMP }), 'the calendar file the page saves is agenda.js’s');
  ok(/agIcs\(rows,APP_TAG==='histak'\?'HiStak':'Roost'\)/.test(block), 'named for the app it comes from');
}

// ---- wiring ----
const nav = cut(PAGE, '<nav class="nav" id="nav">', '</nav>');
ok(/<a data-view="followups">[^\n]*<\/a>\n\s*<a data-view="agenda" title="Agenda: everything dated, by day"><span class="ic">&#9638;<\/span><span class="lbl">Agenda<\/span><span class="navbadge" id="agBadge"/.test(nav), 'Agenda is in the menu after Follow-ups, with a badge');
const view = cut(PAGE, '<section class="view" id="view-agenda">', '</section>');
for (const id of ['agShow', 'agIcsBtn', 'agPrintBtn', 'agCsvBtn', 'agKpis', 'agStrip', 'agKinds', 'agBody', 'agMoreBar', 'agMoreBtn', 'agPrintSub'])
  ok(view.includes(`id="${id}"`), `the page has #${id}`);
ok(!/\sstyle="|\sonclick="/.test(view), 'no inline styles or handlers (HiStak’s CSP forbids them)');
ok(PAGE.indexOf('id="welAg"') > 0 && PAGE.indexOf('id="welAg"') < PAGE.indexOf('id="welMoneyLab"'), 'Home: The week ahead comes first, before Money on the table');
ok(/\(\)=>renderAgenda\(\),/.test(JS) && /renderAgHome\(\);   \/\/ agenda: what's late and the week ahead/.test(JS), 'drawn with the other views, and on Home');
ok(/label:'Agenda: everything dated, by day'[^\n]*gotoView\('agenda'\)/.test(JS) && /label:'Add the agenda to your calendar \(\.ics\)'[^\n]*agSaveIcs\(\)/.test(JS), 'Search finds it, and saves the calendar file');
ok(/\{ic:'&#9638;',t:'Agenda',b:'[^']+',view:'agenda'\}/.test(JS), 'the tour has it');
ok(CSS.includes('body:not(:has(.view.active canvas)) #rangeBar{display:none!important}'), 'the graph time range shows only on a page with a graph');
ok(CSS.includes("'.ag-list > .ag-row'") || rd('test/fixtures/row-lists.js').includes("'.ag-list > .ag-row'"), 'its rows are held to one height (rows.test.js)');
if (!HISTAK) {
  ok(/'apps\.js', 'agenda\.js', 'aggregate\.js'\]\) def\(f, src\(f\)\)/.test(rd('mobile/build.js')) && /agenda: __req\('agenda\.js'\)/.test(rd('mobile/build.js')), 'the phone builds bundle agenda.js');
  ok(/"agenda\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the Windows app ships it');
}

// ---- the same view as the other repo's ----
{
  const other = path.join(ROOT, '..', HISTAK ? 'roost' : 'HiStak');
  const o = f => fs.readFileSync(path.join(other, f), 'utf8').replace(/\r\n/g, '\n');
  if (fs.existsSync(path.join(other, 'agenda.js'))) {
    const oPage = o('index.html'), oJS = HISTAK ? oPage : o('app.js'), oCSS = HISTAK ? oPage : o('app.css');
    eq(cut(oPage, '<section class="view" id="view-agenda">', '</section>'), view, 'the markup is the other repo’s');
    eq(cut(oCSS, '/* Agenda (agenda.js)', '@media(prefers-reduced-motion:reduce){.ag-strip'), cut(CSS, '/* Agenda (agenda.js)', '@media(prefers-reduced-motion:reduce){.ag-strip'), 'the styles are the other repo’s');
    eq(cut(oJS, '// ================= AGENDA =================', '\n// ================= LAPSES'), cut(JS, '// ================= AGENDA =================', '\n// ================= LAPSES'), 'the script is the other repo’s');
    for (const f of ['agenda.js', 'test/agenda.test.js', 'test/agenda-page.test.js']) eq(o(f), rd(f), f + ' is the same file in both');
  }
}
console.log(`agenda-page: ${n} checks passed`);
