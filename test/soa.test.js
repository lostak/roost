'use strict';
// Scope of Appointment (soa.js and its page block, the same files in Roost and HiStak): until when a scope is good,
// against dates worked out by hand; who is coming up without one good for that day; matching a typed name to a client;
// every change and its Undo; what the Agenda says; and, with Playwright, the page and its box on a phone and a desktop,
// with the page's own script. Synthetic data only. Run: node test/soa.test.js
process.env.TZ = 'America/Denver';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const A = require('../soa.js');
const { buildAgenda } = require('../agenda.js');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const has = f => fs.existsSync(path.join(ROOT, f));

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const bad = (fn, re, m) => { assert.throws(fn, re, m); n++; };
const TODAY = '2026-12-22';
const NAMES = ['SAMPLE, ALICE M', 'EXAMPLE, BO', 'DEMO, WILL', 'SMITH, ALICE', 'TWIN, JO A', 'TWIN, JO B'];
const id = A.clientId;

// ---- until when it's good ----
for (const [d, y, want] of [
  ['2026-12-22', null, '2027-12-21'], ['2026-01-01', null, '2026-12-31'], ['2026-03-01', null, '2027-02-28'], ['2027-03-01', null, '2028-02-29'],
  ['2028-02-29', null, '2029-02-28'], ['2027-02-28', null, '2028-02-27'],
  ['2026-10-20', 2027, '2027-10-19'],   // for next year's plans: 12 months comes first
  ['2026-10-20', 2026, '2026-12-31'],   // for this year's plans: the year's end comes first
]) eq(A.goodThrough(d, y), want, `signed ${d}${y ? `, ${y} plans` : ''}`);
eq([A.addYears('2026-12-22', 10), A.addYears('2028-02-29', 10)], ['2036-12-22', '2038-02-28'], 'kept 10 years');

// ---- changes and Undo ----
{
  let st = null;
  const act = o => { const r = A.applyAction(st, o, TODAY); st = r.state; return r.id; };
  const a = act({ action: 'add', c: id(NAMES[0]), d: '2026-12-01', p: ['pdp', 'ma', 'zz'], h: 'paper', y: '2027', w: ' Folder   B<b> ' });
  eq(st, { n: 2, s: { s1: { c: id(NAMES[0]), d: '2026-12-01', p: 'ma pdp', h: 'paper', y: 2027, w: 'Folder B b' } } }, 'saved: a coded client, the day, what it covers');
  const b = act({ action: 'add', nm: 'Pat Newperson', d: TODAY, p: ['ma'], h: 'call' });
  eq([a, b, st.s.s2], ['s1', 's2', { nm: 'Pat Newperson', d: TODAY, p: 'ma', h: 'call' }], 'someone not on the statements: by name');
  const before = JSON.stringify(st), was = JSON.parse(JSON.stringify(st.s.s1));
  act({ action: 'edit', id: 's1', d: '2026-11-30', y: '', w: '' }); eq(st.s.s1, { c: id(NAMES[0]), d: '2026-11-30', p: 'ma pdp', h: 'paper' }, 'only what was sent changes');
  act({ action: 'restore', id: 's1', rec: was }); eq(JSON.stringify(st.s.s1), JSON.stringify(was), 'Undo a change');
  act({ action: 'remove', id: 's1' }); eq(Object.keys(st.s), ['s2'], 'removed');
  act({ action: 'restore', id: 's1', rec: was }); eq(JSON.parse(before).s, { s1: st.s.s1, s2: st.s.s2 }, 'Undo a remove');
  act({ action: 'remove', id: 's2' }); eq(act({ action: 'add', nm: 'Lee Other', d: TODAY, p: ['ma'], h: 'call' }), 's3', 'a number is never used twice');
  const add = o => () => A.applyAction(null, Object.assign({ action: 'add', nm: 'Pat New', d: TODAY, p: ['ma'], h: 'esign' }, o), TODAY);
  bad(add({ d: '2026-12-23' }), /future/); bad(add({ d: '2026-02-30' }), /pick the day/); bad(add({ p: [] }), /covers/); bad(add({ nm: ' 1 ' }), /who signed/); bad(add({ h: 'x' }), /how/);
  bad(add({ y: '2031' }), /plan year/); bad(add({ y: '2025' }), /was over/); bad(add({ c: 'SAMPLE, ALICE' }), /pick the client/);
  bad(() => A.applyAction(st, { action: 'edit', id: 's9' }, TODAY), /gone/); bad(() => A.applyAction(st, { action: 'nope', id: 's1' }, TODAY), /unknown/); bad(() => A.applyAction(st, { action: 'restore', id: 's9', rec: was }, TODAY), /put back/);
  ok(A.isEmptyState(null) && A.isEmptyState({ n: 4, s: {} }) && !A.isEmptyState(st), 'nothing saved is nothing');
  eq(A.sanitizeState({ n: 'x', s: { s1: { nm: 'Ok Name', d: TODAY, p: 'ma', h: 'zzz', y: 'x', evil: 1 }, s2: { nm: 'No Day', p: 'ma' }, bad: was, s3: { d: TODAY, p: 'ma' }, __proto__: { q: 1 } } }), { n: 2, s: { s1: { nm: 'Ok Name', d: TODAY, p: 'ma', h: 'esign' } } }, 'what is on disk is tidied when read');
}

// ---- the list, and who is coming up without one ----
let st = null;
const add = (who, d, p, o) => { st = A.applyAction(st, Object.assign({ action: 'add', d, p, h: 'esign' }, who.includes(',') ? { c: id(who) } : { nm: who }, o), TODAY).state; };
const C = (client, status, on, lines) => ({ id: 'r' + client.length + status[0], client, status, on, lines });
const MA = 'Medicare Advantage', PD = 'Part D (PDP)';
const build = o => A.buildSoa(st, NAMES, Object.assign({ today: TODAY }, o));
{
  const need = (o) => build(o).needs.map(x => [x.name, x.why, x.date, x.why_text]);
  const rv = (client, on, lines, status) => ({ reviews: { clients: [C(client, status || 'booked', on, lines)] } });
  eq(need(rv(NAMES[0], '2027-01-05', [MA])), [['Alice M Sample', 'none', '2027-01-05', 'None on file']], 'nothing logged: none on file');
  eq(build(rv(NAMES[0], '2027-01-05', [MA])).missing, {}, "... and the Agenda isn't told until the agent logs scopes here");
  eq(need(rv(NAMES[0], '2027-01-05', ['Med Supp'])), [], 'a Supplement alone needs none');
  eq(need(rv(NAMES[0], '2027-03-01', [MA])), [], 'more than 60 days off: not yet');
  eq(need(rv(NAMES[0], '2027-01-05', [MA], 'reviewed')), [], 'reviewed already');
  add(NAMES[0], '2026-01-03', ['ma']);                                                         // good through 2027-01-02
  eq(need(rv(NAMES[0], '2027-01-02', [MA])), [], 'good on its last day');
  eq(need(rv(NAMES[0], '2027-01-03', [MA])), [['Alice M Sample', 'before', '2027-01-03', 'Theirs runs out Jan 2, 2027, before then']], 'the day after, it is not');
  eq(need(rv(NAMES[0], '2026-12-28', [PD])), [['Alice M Sample', 'product', '2026-12-28', 'Theirs doesn’t cover Part D']], 'another product needs a new one');
  eq(need(rv(NAMES[0], '2026-12-28', [MA, PD])), [], 'one of the products they have is enough to start');
  eq(need(rv(NAMES[0], '2026-12-01', [MA])), [], 'a call back past its day is checked as of today');
  add(NAMES[1], '2025-11-01', ['ma', 'pdp']);
  eq(need(rv(NAMES[1], '2026-12-28', [MA])), [['Bo Example', 'ranout', '2026-12-28', 'Theirs ran out Oct 31, 2026']], 'ran out');
  add(NAMES[1], '2026-12-20', ['ma', 'pdp']);
  eq(need(rv(NAMES[1], '2026-12-28', [MA])), [], 'signed again');
  // prospects and Turning 65: by name; a name that is one client's is that client, one that fits two is neither
  const pq = (name, line, o) => ({ prospects: { people: [Object.assign({ id: 'q1', name, open: true, next: '2026-12-30', step: 'Meet at the library', line, stage: 'appt' }, o)] } });
  eq(need(pq('Pat Newperson', '')), [['Pat Newperson', 'none', '2026-12-30', 'None on file']], 'a prospect');
  eq([need(pq('Pat Newperson', 'ms')), need(pq('Pat Newperson', 'life')), need(pq('Pat Newperson', 'ma', { stage: 'app' })), need(pq('Pat Newperson', 'ma', { open: false })), need(pq('Pat Newperson', 'ma', { next: null }))], [[], [], [], [], []], 'not for a Supplement or life insurance, one whose application is sent, a closed one, or with no next step');
  eq(need(pq('bo example', 'ma')), [], "a prospect who is a client already: their client's scope counts");
  add('Pat Newperson', '2026-12-10', ['ma', 'pdp']);
  eq(need(pq('PAT  Q. NEWPERSON', 'ma')), [], 'matched by the words of the name');
  add('Jo Twin', '2026-12-10', ['ma']);
  const jo = build().items.find(i => i.name === 'Jo Twin'); eq(jo.client, null, 'a name two clients share is not guessed');
  const t6 = (plan, stage) => ({ t65: { people: [{ id: 'p1', name: 'Sam Turning', stage: stage || 'appt', plan }] } });
  eq(need(t6('ma')), [['Sam Turning', 'none', null, 'None on file']], 'a Turning 65 appointment');
  eq([need(t6('ms')), need(t6('ma', 'contacted'))], [[], []], 'not for a Supplement, or before an appointment is set');
  const both = build(Object.assign(pq('Sam Turning', 'ma'), t6('ma')));
  eq([both.needs.map(x => x.src), both.missing, both.totals.need], [['prospect'], { 'prospect|q1': true, 't65|p1': true }, 1], 'one person on two lists shows once, the dated one');
}
{
  const S = build(), row = nm => S.items.filter(i => i.name === nm).map(i => [i.signed, i.through, i.status, i.old, i.days_left]);
  eq(row('Bo Example'), [['2026-12-20', '2027-12-19', 'ok', false, 362], ['2025-11-01', '2026-10-31', 'out', true, -52]], 'the newest first; the one it replaced says so');
  eq(row('Alice M Sample'), [['2026-01-03', '2027-01-02', 'soon', false, 11]], 'running out');
  eq(S.totals, { on_file: 5, people: 4, good: 4, soon: 1, out: 0, need: 0 }, 'the counts are people, not papers');
  eq(S.clients['EXAMPLE, BO'], { id: 's3', status: 'ok', through: '2027-12-19', signed: '2026-12-20', products_label: 'Medicare Advantage, Part D' }, "a client's page shows the one good now");
  eq(S.items[0].keep_until, '2036-12-20', 'kept until');
  // an older one that covers more isn't replaced by a newer one that covers less
  const two = A.buildSoa({ n: 3, s: { s1: { nm: 'Ann Two', d: '2026-11-01', p: 'ma pdp', h: 'esign' }, s2: { nm: 'Ann Two', d: '2026-12-01', p: 'ma', h: 'esign' } } }, [], { today: TODAY });
  eq(two.items.map(i => i.old), [false, false], 'both still count');
  // a person logged by name before they were a client is the client once a statement has them
  eq(A.buildSoa({ n: 2, s: { s1: { nm: 'Pat Newperson', d: TODAY, p: 'ma', h: 'esign' } } }, ['NEWPERSON, PAT'], { today: TODAY }).clients['NEWPERSON, PAT'].id, 's1', 'joined to their client');
  eq(A.buildSoa({ n: 2, s: { s1: { c: 'ffffffffffff', d: TODAY, p: 'ma', h: 'esign' } } }, NAMES, { today: TODAY }).items[0].name, 'A client no longer on your statements', 'a client who is gone');
}
{   // the Agenda, and the app's own summary
  const ag = buildAgenda({ soa: { missing: { 'review|r1': true } }, reviews: { clients: [{ id: 'r1', client: 'DEMO, WILL', status: 'booked', on: '2026-12-28', next: 'Booked.' }, { id: 'r2', client: 'EXAMPLE, BO', status: 'booked', on: '2026-12-28', next: 'Booked.' }] } }, { today: TODAY });
  eq(ag.items.filter(i => i.kind === 'review').map(i => i.detail).sort(), ['Booked.', 'Needs a Scope of Appointment · Booked.'], 'the Agenda says who needs one');
  const { buildSummary } = require('../aggregate.js'), demo = require(path.join(ROOT, has('docs/demo-data.js') ? 'docs/demo-data.js' : 'test/fixtures/demo-book.js'));
  const all = { soa: demo.DEMO_SOA, reviews: demo.DEMO_REVIEWS, prospects: demo.DEMO_PROSPECTS, t65: demo.DEMO_T65 };
  const S = buildSummary(demo.recs, Object.assign({ convention_level: 'Gold' }, all, { profile: all }));
  eq([S.soa.totals.on_file, S.soa.totals.people, S.soa.totals.good, S.soa.totals.soon, S.soa.totals.out], [8, 7, 6, 1, 1], 'DATA.soa in the summary');
  ok(S.soa.needs.length >= 3 && S.agenda.items.filter(i => /^Needs a Scope/.test(i.detail)).length >= 3, 'the demo book has people coming up without one, on the Agenda too');
}

// ---- the page ----
const files = ['app.js', 'app.css', 'index.html'].filter(has).map(rd), PAGE = files.join('\n');
const grab = re => files.map(t => (t.match(re) || [])[0]).find(Boolean) || '';
const JSB = grab(/\/\/ ================= TAKING TURNS =================[\s\S]*?\/\/ ================= TAKING TURNS end =================/) + '\n' + grab(/\/\/ ================= SCOPE OF APPOINTMENT =================[\s\S]*?\/\/ ================= SCOPE OF APPOINTMENT end =================/);
const CSSB = grab(/\/\* ==== scope of appointment: begin[\s\S]*?scope of appointment: end ==== \*\//) + grab(/\/\* ==== to-dos: begin[\s\S]*?to-dos: end ==== \*\//);
const VIEW = grab(/<section class="view" id="view-soa">[\s\S]*?<\/section>/);
ok(JSB.length > 5000 && CSSB.length > 1000 && VIEW.length > 1000, 'the page has its block and view');
ok(!/ on(click|input|change|submit)=/.test(JSB + VIEW) && !/ style="/.test(JSB + VIEW) && !/(?:confirm|alert|prompt)\(/.test(JSB), 'no inline handlers or styles, no pop-up boxes');
ok(/good for 12 months/.test(VIEW) && /Keep each one for 10 years/.test(VIEW) && /48-hour wait ended/.test(VIEW) && /not legal advice/.test(VIEW), 'the rules it follows are on the page');
ok(/\/api\/soa/.test(rd('server.js')) && /<a data-view="soa"/.test(rd('index.html')) && /<div id="cliSoa"[ >]/.test(rd('index.html')) && /\n  soa:\['/.test(PAGE), 'the server takes changes; the menu, a client page and Search have it');
if (has('mobile/build.js')) ok(/'soa\.js'/.test(rd('mobile/build.js')) && /soa: __req\('soa\.js'\)/.test(rd('mobile/build.js')) && /'\/api\/soa'/.test(rd('mobile/mobile-runtime.js')) && /"soa\.js"/.test(rd('desktop/scripts/sync-core.js')), 'the phone builds and the Windows app carry it');

(async () => {
  const required = process.env.SWEEP_REQUIRED === '1';
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (required) throw e; }
  let browser; if (chromium) try { browser = await chromium.launch(); } catch (e) { if (required) throw e; }
  if (!browser) { console.log(`soa.test.js: ${n} checks passed (the page part skipped: no browser)`); return; }
  const fn = name => { const m = PAGE.match(new RegExp(`function ${name}\\([^\\n]*\\n?[\\s\\S]*?\\n?\\}\\n`)); const one = PAGE.match(new RegExp(`function ${name}\\([^\\n]*\\}\\n`)); return (one || m)[0]; };
  const reviews = { clients: [C(NAMES[2], 'booked', '2026-12-28', [MA])] };
  try {
    for (const [w, h, touch] of [[390, 780, true], [1360, 900, false]]) {
      const at = `${w}px`, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
      const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
      // the app's own summary, worked out here as the server does
      let state = JSON.parse(JSON.stringify(st)); const posts = [];
      const data = () => ({ soa: A.buildSoa(state, NAMES, { today: TODAY, reviews }), clients: { list: NAMES.map(client => ({ client })) } });
      await page.exposeFunction('srv', b => { if (!b) return data(); posts.push(b); try { const r = A.applyAction(state, b, TODAY); state = r.state; return { status: 'ok', id: r.id }; } catch (e) { return { status: 'error', message: e.message }; } });
      await page.setContent(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><style>:root{--bg:#fff;--surface:#fff;--on-surface:#111;--on-surface-var:#444;--outline-var:#ccc;--primary:#0a6;--primary-c:#fff;--neg:#b00}
        body{margin:0;font:16px sans-serif}[hidden]{display:none!important}.btn{border:1px solid #ccc;border-radius:12px;padding:8px 14px;display:inline-flex;background:none}${CSSB}</style>
        <body>${VIEW}<div id="view-welcome"></div><div id="cliSoa"></div><div id="toast"></div><button id="undo">Undo</button>
        <script>${rd('todos.js')}</script><script>
        const $=s=>document.querySelector(s), esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
        const isoToday=()=>'${TODAY}', APP_TAG='test'; let holderView='__all__', _undo=null, DATA=${JSON.stringify(data())}, saved=null;
        const fmtDate=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
        const rdPill=(s,l)=>'<span class="rd-pill p-'+s+'">'+esc(l)+'</span>', renderWelcome=()=>{}, agTake=d=>{ DATA.soa=d.soa; renderSoa(); soClientDraw(); };
        const saveTextFile=(f,t)=>{ saved=[f,t]; }, toCsv=(h,r)=>[h,...r].map(x=>x.join('|')).join('\\n');
        const fuToast=(m,u)=>{ $('#toast').textContent=m; _undo=u; }; $('#undo').onclick=()=>_undo&&_undo();
        window.fetch=async(u,o)=>{ const j=await srv(o?JSON.parse(o.body):null); return {ok:j.status!=='error',json:async()=>j}; };
        ${fn('chkPlural')}${fn('apToks')}
        const _tdNames=NAMES_(); function NAMES_(){ return DATA.clients.list.map(c=>({id:Todos.clientId(c.client),name:c.client})); } function tdClients(){ return _tdNames; }
        ${JSB}
        renderSoa();<\/script></body></html>`);
      const toast = t => page.waitForFunction(x => document.querySelector('#toast').textContent === x, t).then(() => n++);
      const closed = () => page.waitForFunction(() => !document.getElementById('soBg'));
      const text = s => page.evaluate(q => [...document.querySelectorAll(q)].map(e => e.innerText.replace(/\s+/g, ' ').trim()), s);
      eq(await text('#soNeeds .so-main'), ['Will Demo Mon, Dec 28 · None on file · Annual review'], `${at}: who is coming up without one`);
      eq(await text('#soKpis .val'), ['1', '4', '1', '0'], `${at}: the counts`);
      eq((await text('#soList .so-open'))[0], 'Bo Example Good through Dec 19, 2027 · Medicare Advantage, Part D Good', `${at}: the list, the newest first`);
      ok(await page.evaluate(() => { const hs = new Set([...document.querySelectorAll('.so-row')].map(r => r.getBoundingClientRect().height)); return hs.size === 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth; }), `${at}: every row the same height, nothing sticking out`);
      // log it for them: the name and the product filled in
      await page.click('#soNeeds [data-so="need"]');
      eq([await page.inputValue('#soWhoIn'), await text('.so-prods .on'), await text('#soGood')], ['Will Demo', ['Medicare Advantage'], ['Good through Dec 21, 2027. Keep it for 10 years.']], `${at}: filled in`);
      ok(await page.evaluate(() => { const c = document.querySelector('.td-card'), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && [...c.querySelectorAll('.btn,.td-in,.td-more input,.td-more select')].every(b => { const q = b.getBoundingClientRect(); return q.height >= 43.9 && q.right <= r.right && q.left >= r.left; }); }), `${at}: the box fits the screen, every control at least 44 px tall`);
      await page.click('.so-prods [data-k="pdp"]'); await page.selectOption('#soY', '2026'); eq(await text('#soGood'), ['Good through Dec 31, 2026. Keep it for 10 years.'], `${at}: this year's plans only: to the end of the year`);
      await page.selectOption('#soY', ''); await page.click('.td-save'); await closed(); await toast('Logged. Good through Dec 21, 2027.');
      eq(posts.pop(), { action: 'add', c: id(NAMES[2]), d: TODAY, p: ['ma', 'pdp'], h: 'esign', y: '', w: '' }, `${at}: saved by a coded id, not the name`);
      eq(await text('#soNeeds'), ['Everyone coming up has a scope good for that day.'], `${at}: off the list`);
      await page.click('#undo'); await toast('Undone.'); eq((await text('#soNeeds .so-main')).length, 1, `${at}: Undo puts them back on it`);
      // a new person; a client typed the statements' way or in plain order; a bad day said in the box
      await page.click('#soAddBtn'); await page.click('.td-save'); eq(await text('#soErr'), ['Say who signed it.'], `${at}: who?`);
      await page.fill('#soWhoIn', 'Lee Brandnew'); await page.evaluate(() => { $('#soD').removeAttribute('max'); }); await page.fill('#soD', '2026-12-25'); await page.click('.td-save');
      await page.waitForFunction(() => !$('#soErr').hidden && /future/.test($('#soErr').textContent)); n++;
      await page.fill('#soD', '2026-12-20'); await page.click('.td-save'); await closed(); eq([posts.at(-1).nm, posts.at(-1).c], ['Lee Brandnew', undefined], `${at}: a new person by name`);
      await page.click('#soAddBtn'); await page.fill('#soWhoIn', 'smith, alice'); await page.click('.td-save'); await closed(); eq([posts.at(-1).c, posts.at(-1).nm], [id(NAMES[3]), undefined], `${at}: a client however the name is typed`);
      // change one, remove it, Undo
      await page.evaluate(() => soClientDraw('SMITH, ALICE')); eq(await text('#cliSoa .so-line'), ['Scope of Appointment good through Dec 21, 2027 · Medicare Advantage, Part D'], `${at}: on the client's page`);
      await page.click('#cliSoa [data-so="open"]'); await page.fill('#soW', 'Folder C'); await page.click('.td-save'); await closed(); await toast('Saved.');
      await page.click('#cliSoa [data-so="open"]'); eq(await page.inputValue('#soW'), 'Folder C', `${at}: changed`);
      await page.click('[data-so="remove"]'); await closed(); await toast('Removed from the list.'); eq(await text('#cliSoa .so-line'), ['Scope of Appointment none on file'], `${at}: removed`);
      await page.click('#undo'); await toast('Back on the list.'); eq(await page.evaluate(() => DATA.soa.items.find(i => i.name === 'Alice Smith').where), 'Folder C', `${at}: Undo puts it back as it was`);
      await page.click('#soCsvBtn'); eq(await page.evaluate(() => [saved[0], saved[1].split('\n').find(l => l.startsWith('Alice Smith'))]), ['test-scope-of-appointment-2026-12-22.csv', 'Alice Smith|Yes|2026-12-22|2027-12-21|Good|Medicare Advantage, Part D||On a screen|Folder C|2036-12-22'], `${at}: the spreadsheet`);
      eq(await page.evaluate(() => [soCallHtml({ client: 'DEMO, WILL' }).includes('None on file'), soCallHtml({ client: 'SMITH, ALICE' })]), [true, ''], `${at}: Call mode says so, for the ones who need it`);
      await page.click('#soAddBtn'); await page.keyboard.press('Escape'); eq(await page.$('#soBg'), null, `${at}: Esc closes it`);
      eq(errors, [], `${at}: no errors on the page`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(`soa.test.js: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
