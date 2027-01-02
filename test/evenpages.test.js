'use strict';
// Every page keeps the same spacing, on a laptop and on a phone: cards never touch and never stand twice as far apart as the
// rest, a table stays inside its card's padding, a choice box shows the whole choice, notes are smaller than the figures they
// explain, and a line drawn over bars is in front of them. Also what a page keeps on screen when an answer fails.
// The same file in Roost and HiStak. Run: node test/evenpages.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log('evenpages: skipped (no browser)'); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const now = JSON.parse((await A.request('GET', '/api/data')).body), demo = require(['../docs/demo-data.js', './fixtures/demo-book.js'].find(f => fs.existsSync(path.join(__dirname, f))));
  const data = Object.assign({}, now, require('../aggregate.js').buildSummary(demo.recs, {})), browser = await chromium.launch();
  const open = async width => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => { throw e; });
    await p.addInitScript(() => { try { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); } catch (e) { /* no storage */ } });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    return p;
  };
  const read = p => p.evaluate(async () => {
    const out = { pages: 0, cards: 0, selects: 0, near: [], far: [], past: [], choice: [], notes: [], tiles: [], chips: [], holes: [], segs: [], tight: [] }, pen = document.createElement('canvas').getContext('2d');
    const settle = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40)))), name = e => e.id ? '#' + e.id : (e.querySelector('h3') || e).textContent.trim().slice(0, 30);
    for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))) {
      gotoView(v); await settle(); out.pages++;
      const V = document.querySelector('.view.active'), cards = [...V.querySelectorAll('.card')].filter(e => e.offsetWidth && !e.parentElement.closest('.card')).map(e => ({ e, r: e.getBoundingClientRect() }));
      out.cards += cards.length;
      // what stands between two cards: a gap with words or buttons in it may be any size
      const lines = []; { const w = document.createTreeWalker(V, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (t.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(t); const q = g.getBoundingClientRect(); if (q.height) lines.push(q); } }
      for (const c of V.querySelectorAll('input,select,button')) { const q = c.getBoundingClientRect(); if (q.height) lines.push(q); }
      for (const a of cards) {
        const under = cards.filter(b => b !== a && b.r.top >= a.r.top + 4 && b.r.left < a.r.right - 4 && b.r.right > a.r.left + 4).sort((x, y) => x.r.top - y.r.top)[0]; if (!under) continue;
        const gap = Math.round(under.r.top - a.r.bottom), at = `${v}: ${gap} px between ${name(a.e)} and ${name(under.e)}`;
        if (gap < 9) { if (a.e.parentElement !== under.e.parentElement || !a.e.parentElement.matches('.wel-rows')) out.near.push(at); }   /* Home's lines are one card */ else if (gap > 34 && !lines.some(q => q.top >= a.r.bottom - 1 && q.bottom <= under.r.top + 1)) out.far.push(at);
      }
      for (const t of V.querySelectorAll('.card table')) { if (!t.offsetWidth) continue; const k = t.closest('.card'), end = k.getBoundingClientRect().right - parseFloat(getComputedStyle(k).paddingRight), by = Math.round(t.getBoundingClientRect().right - end); if (by > 1) out.past.push(`${v}: ${t.id || name(k)} by ${by} px`); }
      for (const s of V.querySelectorAll('select')) { if (!s.offsetWidth || !s.selectedOptions[0]) continue; out.selects++; const cs = getComputedStyle(s); pen.font = cs.font;
        const arrow = cs.appearance === 'none' ? 0 : 16, room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - arrow, said = s.selectedOptions[0].text; if (pen.measureText(said).width > room + 1) out.choice.push(`${v}: ${s.id} "${said}"`); }
      // tiles in one row: the figures stand on one line, and the last row has no hole in it
      for (const K of V.querySelectorAll('.kpis,#welMoney,.hubgrid:not(:has(> :nth-child(5)))')) { const tiles = [...K.children].filter(e => e.offsetWidth).map(e => ({ r: e.getBoundingClientRect(), v: e.querySelector('.val') })); if (!tiles.length) continue; const rows = new Map();
        for (const t of tiles) rows.set(Math.round(t.r.top), [...(rows.get(Math.round(t.r.top)) || []), t]);
        for (const row of rows.values()) { const mid = row.filter(t => t.v).map(t => { const q = t.v.getBoundingClientRect(); return q.top + q.height / 2; }); if (mid.length > 1 && Math.max(...mid) - Math.min(...mid) > 3) out.tiles.push(`${v}: ${row.map(t => t.r && t.v.textContent.trim()).join(' | ')}`); }
        const last = [...rows.values()].pop(), end = Math.max(...last.map(t => t.r.right)); if ((innerWidth < 1181 && rows.size > 1 || innerWidth < 641) && K.getBoundingClientRect().right - end > 20) out.holes.push(`${v}: ${last[0].v && last[0].v.textContent}`); }
      // and a figure has a little room to spare: another phone draws it a hair wider, and it went to a second line
      for (const e of V.querySelectorAll('.kpis .val')) { if (!e.offsetWidth || !/^[-\u2212+$]*[\d,.]+[%\w]?$/.test(e.textContent.trim())) continue; const g = document.createRange(); g.selectNodeContents(e); if (g.getBoundingClientRect().width > e.clientWidth - 2) out.tight.push(`${v}: ${e.textContent.trim()}`); }
      // a tag is shown whole or left out, never a piece of it
      for (const T of V.querySelectorAll('.sw-tags')) { if (!T.offsetWidth) continue; const q = T.getBoundingClientRect(); for (const c of T.children) { const r = c.getBoundingClientRect(); if (r.top < q.bottom - 1 && (r.right > q.right + 1 || r.bottom > q.bottom + 1)) out.chips.push(`${v}: ${c.textContent}`); } }
      // a row of buttons that takes two lines on a phone fills both
      for (const G of V.querySelectorAll('.seg')) { if (!G.offsetWidth || G.children.length < 2) continue; const g = G.getBoundingClientRect(), b = [...G.children].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()), end = new Map(); for (const r of b) end.set(Math.round(r.top), Math.max(end.get(Math.round(r.top)) || 0, r.right)); for (const x of end.values()) if (g.right - x > 4) out.segs.push(`${v}: ${G.id || G.className}`); }
      for (const h of V.querySelectorAll('.hint')) if (h.offsetWidth && parseFloat(getComputedStyle(h).fontSize) > 14) out.notes.push(`${v}: ${h.textContent.trim().slice(0, 40)}`);
    }
    return out;
  });
  try {
    const pages = await Promise.all([1280, 390, 820, 700, 360, 1920].map(open)), got = await Promise.all(pages.map(read)), [laptop, phone] = pages;
    // a tablet, a narrow window and the smallest phone too (their widest tables may scroll sideways)
    for (const [at, r] of [['1280 px', got[0]], ['390 px', got[1]], ['820 px', got[2]], ['700 px', got[3]], ['360 px', got[4]], ['1920 px', got[5]]]) {
      ok(r.pages > 40 && r.cards > 150 && r.selects > 10, `${at}: every page was read (${r.pages} pages, ${r.cards} cards, ${r.selects} choice boxes)`);
      eq(r.near, [], `${at}: no two cards touch`); eq(r.far, [], `${at}: no two cards stand twice as far apart as the rest`); if (at === '1280 px' || at === '390 px' || at === '1920 px') eq(r.past, [], `${at}: every table stays inside its card's padding`);
      eq(r.choice, [], `${at}: every choice box shows its whole choice`); eq(r.notes, [], `${at}: notes are smaller than what they explain`);
      eq(r.tiles, [], `${at}: the figures of one row of tiles line up`); eq(r.holes, [], `${at}: no empty place beside the last tile`); eq(r.tight, [], `${at}: every figure has room in its tile`);
      eq(r.chips, [], `${at}: every tag is whole`); eq(r.segs, [], `${at}: a row of buttons that wraps fills its lines`);
    }

    // a big screen: the page stands in the middle of what the menu leaves, not against it with a quarter of the screen empty
    const big = await pages[5].evaluate(() => { const m = document.querySelector('.main').getBoundingClientRect(), n = document.querySelector('#nav').getBoundingClientRect(); return { left: Math.round(m.left - n.right), right: Math.round(document.documentElement.clientWidth - m.right), wide: Math.round(m.width) }; });
    ok(Math.abs(big.left - big.right) <= 1 && big.wide === 1440, `1920 px: the page is in the middle (${JSON.stringify(big)})`);

    // one series in many colors: no color of its own to explain; two series: both are explained
    const legend = await laptop.evaluate(async () => { gotoView('products'); await new Promise(r => setTimeout(r, 60)); return [charts.prodNet, charts.prodMix].map(c => c.legend.legendItems.map(i => i.text)); });
    eq(legend, [[], ['New business', 'Residual']], 'a legend only where a color means something');

    // the years laid over each other: twelve months under the chart, each once
    eq(await laptop.evaluate(async () => { gotoView('cumulative'); await new Promise(r => setTimeout(r, 60)); return Object.values(charts).find(c => c && c.canvas && c.canvas.closest('#view-cumulative')).scales.x.ticks.map(t => t.label).filter(Boolean); }),
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], 'each month is named once');
    // the graphs' time range: the pick in use is filled, the others are not
    eq(await laptop.evaluate(() => { gotoView('carriers'); const c = id => getComputedStyle(document.querySelector(`#rangePicks [data-range="${id}"]`)).backgroundColor; return [c('all') !== c('12m'), c('12m') === c('dates')]; }), [true, true], 'the pick in use stands out');
    // dark mode: every bar, line and slice stands out from the card (3 to 1), and light mode gets its own colors back
    const tones = await laptop.evaluate(async () => {
      const lum = c => { const v = c.map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const rgb = c => /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : null, card = [30, 40, 39], ratio = c => { const [a, b] = [lum(c), lum(card)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };
      const before = JSON.stringify([COLORS, PALETTE, METRICS]), dim = new Set(); let seen = 0; toggleTheme();
      for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5))) { gotoView(v); await new Promise(r => setTimeout(r, 30)); }
      for (const [k, c] of Object.entries(charts)) if (c && c.data) for (const d of c.data.datasets) for (const col of [d.backgroundColor, d.borderColor].flat()) { const q = typeof col === 'string' && col !== '#fff' && rgb(col); if (!q) continue; seen++; if (ratio(q) < 3 && !(c.config.type === 'doughnut' && d.borderColor === col)) dim.add(`${k} ${col}`); }
      const dark = document.body.classList.contains('dark'); toggleTheme(); return { dark, seen, dim: [...dim], back: before === JSON.stringify([COLORS, PALETTE, METRICS]) };
    });
    ok(tones.dark && tones.seen > 40, `charts were read in dark mode: ${tones.seen} colors`); eq(tones.dim, [], 'no chart color too dim for the dark card'); ok(tones.back, 'light mode keeps its colors');
    // the income planner: the chart stays in view beside the plan while its last lines are filled in
    // no card inside another (HiStak's Forecast had one in the table above it, and a hole where it belonged)
    eq(await laptop.evaluate(() => [...document.querySelectorAll('.view .card .card:not(.kpi)')].map(e => `${e.closest('.view').id}: ${e.textContent.trim().slice(0, 40)}`)), [], 'every card stands on its own');
    const plan = await laptop.evaluate(async () => { gotoView('plan'); await new Promise(r => setTimeout(r, 60)); document.querySelector('#plAep').scrollIntoView({ block: 'end' }); await new Promise(r => setTimeout(r, 60)); const r = document.querySelector('#plChartCard').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), high: innerHeight }; });
    ok(plan.top >= 40 && plan.bottom <= plan.high, `the whole chart is on screen: ${JSON.stringify(plan)}`);

    // Follow-ups: the row that also has a Carrier Check note is as tall as the rest (they all are), and only a little taller for it
    for (const [at, p, most] of [['1280 px', laptop, 150], ['390 px', phone, 260]]) {
      const f = await p.evaluate(async () => { gotoView('followups'); fuFilter('lapse'); await new Promise(r => setTimeout(r, 60)); const rows = [...document.querySelectorAll('#fuList .fu-item')], note = document.querySelector('#fuList .fu-chk'), a = note.querySelector('a').getBoundingClientRect(), k = note.getBoundingClientRect(); return { tall: [...new Set(rows.map(r => Math.round(r.offsetHeight)))], link: a.right <= k.right + 1 && a.width > 60, first: note.querySelector('.fu-chk-t').textContent.slice(0, 11) }; });
      ok(f.tall.length === 1 && f.tall[0] <= most, `${at}: rows of one height, none stretched by the note: ${JSON.stringify(f)}`); ok(f.link && f.first === 'Check with ', `${at}: what to do comes first, and the link is all there`);
    }

    // a client's page: everything you can do in one row of buttons, how things stand side by side, and no red on a $0
    for (const [at, p, rows] of [['1280 px', laptop, 1], ['390 px', phone, 1]]) {
      const c = await p.evaluate(async () => {
        const who = DATA.clients.list.find(x => x.policies > 5 && (DATA.followups.items || []).some(i => i.client === x.client)), r = e => e.getBoundingClientRect(), tops = l => new Set(l.map(e => Math.round(r(e).top))).size; openClient(who.client); await new Promise(q => setTimeout(q, 120));
        const V = document.querySelector('#view-client'), acts = [...V.querySelectorAll('.cli-bar button:not(.tc-know button)')].filter(e => e.offsetWidth && !e.closest('.cli-f:not(.none)')), facts = [...V.querySelectorAll('.cli-f:not(.none)')].filter(e => e.offsetWidth), cards = [...V.querySelectorAll(':scope > .card,#cliDetailRef > .card')].filter(e => e.offsetWidth);
        return { bar: tops(acts), n: acts.length, facts: facts.length, tall: Math.max(...facts.map(e => r(e).height)), same: new Set(facts.map(e => Math.round(r(e).height))).size, gaps: cards.slice(1).map((e, i) => Math.round(r(e).top - r(cards[i]).bottom)), red: [...V.querySelectorAll('.neg')].filter(e => /^\$0(\.00)?$/.test(e.textContent.trim())).length,
          fu: [...V.querySelectorAll('.fu-acts')].every(a => tops([...a.children]) === 1), first: Math.round(r(V.querySelector('.kpi')).top - r(V).top) };
      });
      ok(c.n >= (at === '1280 px' ? 7 : 3) && c.bar === rows, `${at}: the buttons stand in ${rows} row${rows > 1 ? 's' : ''}: ${JSON.stringify(c)}`); ok(c.facts <= 1 || c.same === 1 && c.tall < 76, `${at}: the facts are boxes of one height`);
      ok(c.gaps.length && c.gaps.every(g => g === 24), `${at}: the cards stand 24 px apart: ${c.gaps}`); eq([c.red, c.fu], [0, true], `${at}: $0 isn't red, and a follow-up's buttons share a line`); ok(c.first < 260, `${at}: the figures start near the top: ${c.first}`);
    }

    // words under a card's switch or button keep off it, on every page
    for (const [at, p] of [['1280 px', laptop], ['390 px', phone]]) {
      const close = await p.evaluate(async () => { const out = []; for (const v of [...document.querySelectorAll('section.view')].map(s => s.id.slice(5)).filter(v => v !== 'client')) { gotoView(v); await new Promise(r => setTimeout(r, 40));
        for (const t of document.querySelectorAll(`#view-${v} .card p.hint`)) { const h = t.previousElementSibling; if (!t.offsetWidth || !t.textContent.trim() || !h) continue; for (const k of h.querySelectorAll('.seg,.btn,select')) { const a = t.getBoundingClientRect(), q = k.getBoundingClientRect(); if (k.offsetWidth && Math.min(a.right, q.right) - Math.max(a.left, q.left) > 20 && a.top - q.bottom < 6 && a.top - q.bottom > -6) out.push(`${v}: ${k.id || k.className}, ${Math.round(a.top - q.bottom)} px`); } } } return out; });
      eq(close, [], `${at}: no words touch the switch above them`); }
    // a season's lines and carriers: both columns come to their totals, and one without a sale yet shows where last time's came from
    const sea = await laptop.evaluate(async () => { gotoView('season'); const out = []; for (const s of DATA.seasons.list) { renderSeason(s.key); const prev = DATA.seasons.list.find(x => x.label === (document.querySelector('#seaFamTable th:nth-child(3)') || {}).textContent);
      for (const [id, k] of [['seaFamTable', 'by_family'], ['seaCarTable', 'by_carrier']]) { const rows = [...document.querySelectorAll(`#${id} tbody tr:not(.emptyrow)`)].map(r => [...r.children].map(c => c.textContent)); const two = rows[0] && rows[0].length === 4, num = i => rows.slice(0, -1).reduce((a, r) => a + Number(r[i].replace(/[$,]/g, '')), 0), last = rows[rows.length - 1];
        out.push({ s: s.label, id, n: rows.length - 1, own: s[k].length, apps: rows.length ? num(1) : 0, want: s.apps, all: last ? +last[1] : 0, prev: two ? num(2) : null, prevAll: two ? +last[2] : null, prevWant: two && prev ? prev.apps : null }); } } return out; });
    ok(sea.length >= 6 && sea.some(x => x.n > x.own), `some season shows a line sold only the year before: ${sea.length}`); for (const x of sea) eq([x.apps, x.all, x.prev, x.prevAll], [x.want, x.want, x.prevWant, x.prevWant], `${x.s} ${x.id}`); ok(sea.every(x => x.want || !x.prevWant || x.n > 0), 'no empty card while last time had sales');

    // AI Insights: a summary that failed doesn't turn the warnings into "nothing unusual"
    let fail = false; await laptop.route('**/api/ai', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fail ? { configured: true, error: 'It is not available.', anomalies: [] } : { configured: true, anomalies: [{ severity: 'high', text: 'Your latest pay dropped 45%.' }] }) }));
    const ins = async () => laptop.evaluate(() => [document.querySelector('#aiAnoms').innerText, document.querySelector('#aiSummary').innerText]);
    await laptop.evaluate(async () => { gotoView('insights'); _aiAnomsLoaded = false; await loadInsights(); }); ok(/dropped 45%/.test((await ins())[0]), 'the warning is shown');
    fail = true; await laptop.evaluate(() => aiSummarize()); const after = await ins(); ok(/dropped 45%/.test(after[0]) && /not available/.test(after[1]), `and it stays when the summary fails: ${JSON.stringify(after)}`);
  } finally { await browser.close(); }
  console.log(`evenpages: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e.message || e); process.exit(1); });
