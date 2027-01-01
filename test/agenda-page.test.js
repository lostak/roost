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
  plan: demo.DEMO_PLAN, prospects: demo.DEMO_PROSPECTS, lapses: demo.DEMO_LAPSES, touch: demo.DEMO_TOUCH, apps: demo.DEMO_APPS, todos: demo.DEMO_TODOS, soa: demo.DEMO_SOA, newclients: demo.DEMO_NEWCLIENTS, lists: demo.DEMO_LISTS };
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
  `${block}; return { agData, agRows, agRowHtml, agStripHtml, agHomeHtml, agIcs, agOff, agListHtml, agOpen: _agOpen, paper: v => { _agPaper = v; }, setShow: k => { _agShow = k; } };`)(
  esc, fmt0, fmtDate, rdPill, () => TODAY, { agenda: AG }, HISTAK ? 'histak' : 'roost', localStorage, null, null);

{
  const late = AG.items.find(i => i.late && i.kind === 'dispute');
  const row = P.agRowHtml(late, AG.items.indexOf(late));
  ok(row.startsWith(`<li class="ag-row ag-k-dispute ag-islate"><a class="ag-go" href="#/disputes" data-n="${AG.items.indexOf(late)}"`), 'a row opens its page; data-n is its place in the agenda');
  ok(row.includes(`<span class="rd-pill p-late">${late.when}</span>`) && /\d+ days late/.test(late.when), 'a late row says how late');
  ok(row.includes(`<b>${esc(late.title)}</b><small><em class="ag-ago">${late.when}</em>Dispute &middot; ${esc(late.detail)}</small>`), 'the title, then the kind and the detail');
  const paid = AG.items.find(i => !i.late && i.kind === 'pay' && i.amount > 0) || AG.items.find(i => !i.late && i.amount > 0);
  const pr = P.agRowHtml(paid, 0);
  ok(pr.includes(`<span class="ag-amt">${fmt0(paid.amount)}</span>`) && !pr.includes('rd-pill'), 'a row on its day shows its amount, not a pill (the day heading says when)');
  ok(P.agRowHtml(AG.items.find(i => !i.task), 0).includes('ag-row ag-k-') && P.agRowHtml(AG.items.find(i => !i.task), 0).includes(' dated"'), 'a day only worth knowing is marked dated');
}
// ---- a day's birthdays and its check-in calls are one line each ----
{
  const it = (kind, title, days, more) => ({ id: title, kind, kind_label: kind, view: kind, title, detail: '', task: true, days, late: days < 0, when: days < 0 ? `${-days} days late` : 'Today', ...more });
  const day = [it('touch', 'Ann: a year with you', -14, { who: 'Ann' }), it('dispute', 'Chase Humana', -9), it('touch', 'Bo’s birthday', -3, { who: 'Bo', bday: true }), it('touch', 'Cy’s birthday', -1, { who: 'Cy', bday: true }), it('touch', 'Cy: 2 years with you', -1, { who: 'Cy' }), it('touch', 'Di: 2 years with you', -1, { who: 'Di' }), it('newclient', 'Check in with Ed', -2, { who: 'Ed' }), it('newclient', 'Check in with Flo', -2, { who: 'Flo' }), it('newclient', 'Help Gus', -2)];
  const text = h => [...h.matchAll(/<li class="([^"]*)"[\s\S]*?<b>([\s\S]*?)<\/b><small>([\s\S]*?)<\/small>/g)].map(m => [m[2], m[3].replace(/<[^>]+>/g, '|')]), g = { key: 'late', items: day };
  let h = P.agListHtml(g, day);
  eq(text(h).map(x => x[0]), ['2 birthdays, 3 anniversaries', 'Chase Humana', 'Check in with Ed', 'Check in with Flo', 'Help Gus'], 'five notes to send are one line where the first stood; a dispute, and two calls, stay as they are');
  eq(text(h)[0][1], '|up to 14 days late|Ann, Bo, Cy and 1 more', 'who, each person once, and how late the oldest is'); ok(/<button type="button" class="ag-go" data-many="late\|touch" aria-expanded="false">/.test(h), 'a button that says it is closed');
  P.agOpen.add('late|touch'); h = P.agListHtml(g, day); eq(text(h).length, 1 + day.length, 'open: everybody'); ok(h.includes('aria-expanded="true"') && (h.match(/ag-row ag-in/g) || []).length === 5 && h.includes('data-n="4"'), 'each opens as before'); P.agOpen.clear();
  P.paper(true); eq(text(P.agListHtml(g, day)).length, 1 + day.length, 'on paper everybody'); P.paper(false);
  eq(text(P.agListHtml({ key: '2027-01-02', items: day.slice(2, 4) }, day)).length, 2, 'two on a day stay two lines');
  const one = P.agListHtml({ key: 'd', items: ['Hal', 'Ida', 'Jo'].map(w => it('newclient', `Check in with ${w}`, 0, { who: w })) }, []); eq(text(one), [['3 new clients to check in with', 'Hal, Ida, Jo']], 'today’s: no lateness');
  ok(AG.items.filter(i => i.kind === 'touch').every(i => i.who && i.title.startsWith(i.who) && i.bday === /birthday$/.test(i.title)) && AG.items.some(i => i.kind === 'newclient' && i.who), 'the agenda says who each is about');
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
  eq(chips.slice(0, 3).map(c => [c[2], c[5], c[6]]), [[TODAY, 'Today', '20'], ['2026-12-21', 'Mon', '21'], ['2026-12-22', 'Tue', '22']], 'today, tomorrow, then the weekday');
  const lateN = AG.items.filter(i => i.late).length, todayN = AG.items.filter(i => !i.late && i.date === TODAY).length;
  eq([chips[0][7], /\blate\b/.test(chips[0][1]), chips[0][3]], [String(lateN + todayN), true, `Today 20, ${lateN + todayN} things, ${lateN} late, ${P.fmtDate ? P.fmtDate(TODAY) : chips[0][3].split('late, ')[1]}`], "today's chip counts today's and the late ones, in red");
  for (const c of chips.slice(1)) {
    const want = AG.items.filter(i => !i.late && i.date === c[2]).length;
    eq([c[7], !!c[4]], [want ? String(want) : '', !want], `${c[2]}: ${want} on the chip${want ? '' : ', and nothing to jump to'}`);
  }
  const home = P.agHomeHtml(AG);
  ok(home.startsWith(`<div class="rh-head"><h3 role="heading" aria-level="2">${AG.home.late} late · ${AG.home.week} to do this week</h3><a class="rh-open agh-open" href="#/agenda">`), 'Home: the heading says how many are late and to do this week, and opens Agenda');
  eq((home.match(/class="ag-dchip/g) || []).length, 7, 'Home: a week of day chips');
  const ns = [...home.matchAll(/<a class="ag-go" href="[^"]+" data-n="(\d+)"/g)].map(m => Number(m[1]));
  eq(ns.map(k => AG.items[k].id), AG.home.rows.map(r => r.id), 'Home: the rows agenda.js picked, in order, each pointing at its agenda item');
  ok(ns.every(k => home.includes(P.agRowHtml(AG.items[k], k))), 'Home: the rows look like the Agenda page’s (late pill, kind, detail)');
  ok(AG.home.more ? home.includes(`And ${AG.home.more} more on <a class="agh-open" href="#/agenda">Agenda</a>.`) : !home.includes('rh-foot'), 'Home: the rest is a tap away on Agenda');
  const quiet = JSON.parse(JSON.stringify(AG)); quiet.home = { count: 0, late: 0, week: 0, rows: [], more: 0 };
  ok(P.agHomeHtml(quiet).includes('<h3 role="heading" aria-level="2">Nothing to do this week</h3>'), 'Home: a quiet week says so');
  const soon = JSON.parse(JSON.stringify(AG)); soon.home.late = 0;
  ok(P.agHomeHtml(soon).includes(`>${soon.home.week} to do in the next 7 days</h3>`), 'Home: nothing late, just the week’s count');
}
{
  const STAMP = Date.UTC(2026, 11, 20, 9);
  const { toIcs } = require('../agenda.js');
  eq(P.agIcs(AG.items, 'Roost', STAMP), toIcs(AG, { app: 'Roost', stamp: STAMP }), 'the calendar file the page saves is agenda.js’s');
  ok(/agIcs\(rows,APP_TAG==='histak'\?'HiStak':'Roost'\)/.test(block), 'named for the app it comes from');
}

// ---- Home, "Also on your desk": a line for each page with something waiting ----
{
  const code = cut(JS, 'const WEL_FOLD=', '// Printed, the list');
  ok(code.length > 500, 'the page has the Home fold script');
  const mk = id => { const cl = new Set(), at = {}, on = {};
    return { id, attrs: at, on, classList: { add: c => cl.add(c), contains: c => cl.has(c), toggle: (c, f) => { f ? cl.add(c) : cl.delete(c); } },
      setAttribute: (k, v) => { at[k] = String(v); }, getAttribute: k => at[k], addEventListener: (t, f) => { on[t] = f; }, has: c => cl.has(c) }; };
  const run = (phone, saved) => {
    const els = {}, st = {};
    if (saved) st[(HISTAK ? 'histak' : 'roost') + 'HomeFold'] = JSON.stringify(saved);
    const ls = { getItem: k => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); } };
    const keys = new Function(`${code}; return WEL_FOLD;`.replace('(function welFoldInit', 'return WEL_FOLD;(function welFoldInit'))();
    for (const k of keys) { els['wel' + k] = mk('wel' + k); els['wel' + k + 'Lab'] = mk('wel' + k + 'Lab'); }
    const document = { getElementById: id => els[id] || null };
    const window = { matchMedia: q => ({ matches: phone && q === '(max-width:640px)' }) };
    new Function('document', 'window', 'localStorage', 'APP_TAG', code)(document, window, ls, HISTAK ? 'histak' : 'roost');
    return { els, keys, st };
  };
  const ph = run(true);
  eq(ph.keys, ['Nc', 'Ap', 'Rd', 'Sc', 'T6', 'Rv', 'Pq', 'Tc', 'Ref'], 'every page with something waiting is a line (the week ahead and Money on the table stay open)');
  for (const k of ph.keys) {
    const lab = ph.els['wel' + k + 'Lab'];
    eq([lab.attrs.role, lab.attrs.tabindex, lab.attrs['aria-controls'], lab.attrs['aria-expanded'], lab.has('fold-tog')], ['button', '0', 'wel' + k, 'false', true], `${k}: the label is a button for its card, folded on a phone`);
    ok(ph.els['wel' + k].has('wel-fold'), `${k}: the card is folded`);
  }
  const lab = ph.els.welRdLab;
  lab.on.click();
  eq([lab.attrs['aria-expanded'], ph.els.welRd.has('wel-fold')], ['true', false], 'a tap opens the card');
  eq(JSON.parse(ph.st[(HISTAK ? 'histak' : 'roost') + 'HomeFold']), { Rd: false }, 'and the choice is kept');
  let stopped = false; lab.on.keydown({ key: 'Enter', preventDefault: () => { stopped = true; } });
  eq([lab.attrs['aria-expanded'], stopped], ['false', true], 'Enter folds it again');
  lab.on.keydown({ key: ' ', preventDefault: () => {} });
  eq(lab.attrs['aria-expanded'], 'true', 'so does Space');
  lab.on.keydown({ key: 'a', preventDefault: () => { throw new Error('no'); } });
  eq(lab.attrs['aria-expanded'], 'true', 'other keys do nothing');
  const wide = run(false); ok(wide.keys.every(k => wide.els['wel' + k].has('wel-fold')), 'on a wider screen too');
  const tap = on => wide.els.welPq.on.click({ target: { closest: q => on === 'link' && q === 'a,button' ? {} : null } }); tap('link'); ok(wide.els.welPq.has('wel-fold'), 'a link in a closed line is only a link'); tap(); ok(!wide.els.welPq.has('wel-fold'), 'a tap anywhere else opens it'); tap(); ok(!wide.els.welPq.has('wel-fold'), 'a tap in an open one doesn’t close it');
  const back = run(true, { Rv: false, Sc: true });
  eq([back.els.welRv.has('wel-fold'), back.els.welSc.has('wel-fold'), back.els.welAp.has('wel-fold')], [false, true, true], 'a saved choice wins over the phone default');
  const bad = run(true); // a broken saved value falls back to the default
  ok(bad.keys.every(k => bad.els['wel' + k].has('wel-fold')), 'nothing saved: folded on a phone');
  ok(CSS.includes('.card.wel-fold > :not(.rh-head):not(.rh-top){display:none!important}'), 'a folded card keeps only its heading and first line');
  ok(/\.wel-sectlab\.fold-tog\{[^}]*width:44px;height:44px/.test(CSS), 'the label is a 44px touch target');
  ok(CSS.includes('.wel-sectlab.fold-tog[hidden]{display:none}'), 'an empty section’s label stays hidden (display:flex would show it)');
  { const desk = cut(PAGE, '<div class="wel-desk" id="welDesk">', 'id="welTripLab"'); ok(ph.keys.every(k => desk.includes(`id="wel${k}"`)) && CSS.includes('.wel-desk:not(:has(.card:not([hidden]))){display:none}'), 'all in one card, gone with nothing waiting'); }
  for (const k of ph.keys) ok(PAGE.includes(`id="wel${k}Lab"`) && PAGE.includes(`id="wel${k}"`), `Home has the ${k} label and card`);
}

// ---- a change made on one page shows on the other when it is opened ----
{
  const code = cut(JS, 'function agTake(d){', '// The same after a change that doesn'), drawn = [];
  const page = (open) => new Function('open', 'drawn', `const DATA={}, view=v=>({classList:{contains:()=>v==='view-'+open.v}}), document={getElementById:view};
    const renderAgenda=()=>drawn.push('agenda '+(DATA.agenda||{}).n), renderWelcome=()=>drawn.push('home'), clHome=()=>{}, agBadge=()=>drawn.push('badge'), renderSoa=()=>{}, soClientDraw=()=>{};
    ${code}\nreturn { agTake, viewLate };`)(open, drawn);
  const open = { v: 'welcome' }, p = page(open), went = (v) => { open.v = v; p.viewLate(v); return drawn.splice(0); };
  p.agTake({ agenda: { n: 7 } }); eq(drawn.splice(0), ['badge'], 'a to-do added on Home: the menu badge at once');
  eq(went('agenda'), ['agenda 7'], 'and the Agenda is drawn with it when it is opened');
  eq(went('agenda'), [], 'once is enough');
  p.agTake({ agenda: { n: 6 } }); eq(drawn.splice(0), ['agenda 6'], 'one marked done on the open Agenda leaves it at once');
  eq(went('welcome'), ['home'], 'and Home is drawn again when it is opened');
  open.v = 'clients'; p.agTake({ agenda: { n: 5 } }); drawn.length = 0;
  eq([went('welcome'), went('agenda')], [['home'], ['agenda 5']], 'a change on any other page reaches both');
  ok(/\$\('#view-'\+v\)\.classList\.add\('active'\); document\.body\.dataset\.page=v; viewLate\(v\);/.test(JS), 'opening a page from the menu, a link or its address does that');
}

// ---- wiring ----
const nav = cut(PAGE, '<nav class="nav" id="nav">', '</nav>');
ok(/<a data-view="followups">[^\n]*<\/a>\n\s*<a data-view="agenda" title="Agenda: everything dated, by day"><span class="ic">[^<]+<\/span><span class="lbl">Agenda<\/span><span class="navbadge" id="agBadge"/.test(nav), 'Agenda is in the menu after Follow-ups, with a badge');
const view = cut(PAGE, '<section class="view" id="view-agenda">', '</section>');
for (const id of ['agShow', 'agIcsBtn', 'agPrintBtn', 'agCsvBtn', 'agKpis', 'agStrip', 'agKinds', 'agBody', 'agMoreBar', 'agMoreBtn', 'agPrintSub'])
  ok(view.includes(`id="${id}"`), `the page has #${id}`);
ok(!/\sstyle="|\sonclick="/.test(view), 'no inline styles or handlers (HiStak’s CSP forbids them)');
ok(PAGE.indexOf('id="welAg"') > 0 && PAGE.indexOf('id="welAg"') < PAGE.indexOf('id="welMoneyLab"'), 'Home: The week ahead comes first, before Money on the table');
ok(/\['\w+',\(\)=>renderAgenda\(\)\],/.test(JS) && /renderAgHome\(\);   \/\/ agenda: what's late and the week ahead/.test(JS), 'drawn with the other views, and on Home');
ok(/\n  agenda:\['[^']+','[^']+'\]/.test(JS) && /label:'Add the agenda to your calendar \(\.ics\)'[^\n]*agSaveIcs\(\)/.test(JS), 'Search finds it, and saves the calendar file');
ok(/\{ic:'[^']+',t:'Agenda',b:'[^']+',view:'agenda'\}/.test(JS), 'the tour has it');
{ const on = /body:not\(((?:\[data-page=\"[a-z-]+\"\],?)+)\) #rangeBar\{display:none!important\}/.exec(CSS); ok(on && !on[1].includes('agenda'), 'no graph time range here (test/range.test.js opens every page)'); }
ok(CSS.includes("'.ag-list > .ag-row'") || rd('test/fixtures/row-lists.js').includes("'.ag-list > .ag-row'"), 'its rows are held to one height (rows.test.js)');
if (!HISTAK) {
  ok(/'apps\.js', 'todos\.js', 'costs\.js', 'soa\.js', 'newclients\.js', 'lists\.js', 'agenda\.js', 'aside\.js', 'sameperson\.js', 'bringback\.js', 'aggregate\.js', 'samplebook\.js'\]\) def\(f, src\(f\)\)/.test(rd('mobile/build.js')) && /agenda: __req\('agenda\.js'\)/.test(rd('mobile/build.js')), 'the phone builds bundle agenda.js');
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
