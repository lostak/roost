'use strict';
// Retention: who is in the first 90 days, what each carrier and line kept, the biggest losses, and lists that start short
// on a computer too. Worked out by hand first, then on the page against the demo book's own policies. The same file in
// Roost and HiStak. Run: node test/retentiontables.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const read = f => fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n') : '';
const src = read('app.js') || read('index.html'), block = /\/\/ =+ RETENTION TABLES =+[\s\S]*?\/\/ =+ RETENTION TABLES end =+/.exec(src); ok(block, 'the block is on the page');
const T = new Function('esc', 'fmt', 'fmt0', 'fmtDate', 'cls', 'annCli', 'document', 'prodWords', block[0] + '\nreturn { rtRisk, rtHold, rtLost };')(s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), v => '$' + v.toFixed(2), v => '$' + Math.round(v), d => d || '', v => v < 0 ? 'neg' : 'pos', c => `[${c}]`, { addEventListener() {} }, s => s || '');
const cells = html => [...html.matchAll(/<tr(?! class="emptyrow")[^>]*>([\s\S]*?)<\/tr>/g)].slice(1).map(r => [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => c[1].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/(\|\s*)+/g, '|').replace(/^\||\|$/g, '').trim()));
// ---- until when all of it can go back (the day comes from the server: test/firstyear.test.js) ----
const risk = (written, safe_on, days_left) => ({ client: 'Demo, A', carrier: 'X & Y', product: 'PLAN', at_risk: 354, written, safe_on, days_left });
eq(cells(T.rtRisk({ at_risk: [risk('2026-11-16', '2027-04-01', 74), risk('2026-10-04', '2027-01-02', 1), risk('2026-10-03', '2027-01-01', 0)] })), [['[Demo, A]|written 2026-11-16', 'X &amp; Y|PLAN', '2027-04-01|74 days left', '$354.00'], ['[Demo, A]|written 2026-10-04', 'X &amp; Y|PLAN', '2027-01-02|1 day left', '$354.00'], ['[Demo, A]|written 2026-10-03', 'X &amp; Y|PLAN', '2027-01-01|today', '$354.00']], 'the day it is safe and the days left');
ok(/No Medicare Advantage or Part D plan is in its first 90 days/.test(T.rtRisk({})), 'nobody at risk says so');
// ---- kept and lost ----
const g = (key, active, lapsed, persistency, chargebacks) => ({ key, policies: 59, active, lapsed, persistency, chargebacks, net: 35442.18 }), B = { by_carrier: [g('H', 51, 2, .96, -460), g('U', 28, 5, .85, 0), g('Ath', 0, 3, null, -3560)], by_family: [g('Dental', 1, 1, .5, 0)] };
eq(cells(T.rtHold(B, 'carrier')), [['H|59 policies', '96%|51 of 53', '2', '$-460', '$35442'], ['U|59 policies', '85%|28 of 33', '5', '&ndash;', '$35442'], ['Ath|59 policies', 'no renewals', '3', '$-3560', '$35442']], 'the share with what it is a share of, and no 0% where nothing renews');
eq(cells(T.rtHold(B, 'line'))[0].slice(0, 2), ['Dental|59 policies', '50%|1 of 2'], 'the same by line'); ok(/rt-hi/.test(T.rtHold(B, 'carrier')) && /rt-mid/.test(T.rtHold(B, 'carrier')) && /rt-lo/.test(T.rtHold(B, 'line')), 'the bar: holds, slips, leaks');
// ---- the biggest losses ----
const lost = (loss_type, last_residual, chargebacks) => ({ client: 'Demo, B', carrier: 'H', product: 'P', family: 'Med Supp', loss_type, last_residual, chargebacks, net: 10 });
eq(cells(T.rtLost({ lapses: [lost('chargeback', null, -40), lost('rewrite', '2026-01-02', -5), lost('lapse', '2026-02-03', 0)] })).map(r => r.slice(2, 4)), [['Charged back|never paid a renewal', '$-40.00'], ['Replaced by a new policy|last paid 2026-01-02', '$-5.00'], ['Residual stopped|last paid 2026-02-03', '&ndash;']], 'what happened, and no clawback where there was none');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { if (process.env.SWEEP_REQUIRED === '1') throw e; console.log(`retentiontables: ${n} checks passed (no browser)`); return; }
  const A = require(path.join(__dirname, 'fixtures', 'realapp.js')); await A.start();
  const data = JSON.parse((await A.request('GET', '/api/data?sample=1')).body), R = data.retention, browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const phone = width < 600, ctx = await browser.newContext({ viewport: { width, height: 860 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', timezoneId: 'America/Denver', serviceWorkers: 'block' }); await ctx.addCookies(A.cookieFor());
    const p = await ctx.newPage(); p.on('pageerror', e => { throw e; }); await p.addInitScript(() => { localStorage.setItem('roost.tourSeen', '1'); localStorage.setItem('histak.tourSeen', '1'); });
    await p.route('**/api/data*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })); await p.goto(A.HOME); await p.waitForFunction(() => typeof DATA !== 'undefined' && DATA && DATA.statement_count);
    await p.evaluate(() => { gotoView('retention'); }); await p.waitForTimeout(500);
    const look = () => p.evaluate(() => { const at = s => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY), vis = s => [...document.querySelectorAll(s + ' tbody tr')].filter(r => r.offsetHeight).length; return { at: ['#lpListCard', '#retRiskCard', '#annCard', '#lpCohortCard', '#retLapseTable'].map(at), rows: ['#retRiskTable', '#annTable', '#retLapseTable', '#retHoldTable'].map(vis), more: [...document.querySelectorAll('#view-retention .few-more')].map(b => b.textContent), hold: [...document.querySelectorAll('#retHoldTable tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ')), cut: [...document.querySelectorAll('#view-retention table')].filter(t => t.scrollWidth > t.parentElement.clientWidth + 1).map(t => t.id) }; });
    let x = await look(), start = phone ? 6 : 10, first = (len, cap) => len > cap ? start : len;
    ok(x.at.every((t, i) => !i || t >= x.at[i - 1]), `${width}px: the people to call come before the figures: ${x.at}`); eq(x.cut, [], `${width}px: every table fits its card`);
    const cap = phone ? 9 : 13, all = [R.at_risk.length, null, R.lapses.length]; eq([x.rows[0], x.rows[2]], [first(all[0], cap), first(all[2], cap)], `${width}px: a long list starts with ${start}`); ok(x.rows[1] <= Math.max(start, cap)); eq(x.rows[3], R.by_carrier.length);
    for (const c of R.by_carrier) { const row = x.hold.find(h => h.startsWith(c.key)); ok(row && (c.persistency == null ? row.includes('no renewals') : row.includes(`${Math.round(100 * c.active / (c.active + c.lapsed))}% ${c.active} of ${c.active + c.lapsed}`)), `${c.key}: ${row}`); }
    await p.locator('#rtDim button', { hasText: 'Line' }).click(); x = await look(); eq(x.hold.length, R.by_family.length, 'Line shows the lines'); ok(R.by_family.every(f => x.hold.some(h => h.startsWith(f.key))));
    if (all[2] > cap) { await p.locator('#retLapseTable + .few-more').click(); eq((await look()).rows[2], all[2], 'Show all shows all'); }
    // ---- on a phone each client takes little room, with nothing left out and nothing on top of anything else ----
    if (phone) for (const view of ['retention', 'referrals']) {
      await p.evaluate(v => gotoView(v), view); await p.waitForTimeout(400);
      const r = await p.evaluate(v => [...document.querySelectorAll(v === 'retention' ? 'table.rt-3, #retHoldTable' : '#refTable')].map(t => { const rows = [...t.querySelectorAll('tbody tr:not(.emptyrow)')].filter(r => r.offsetHeight), bad = [];
        for (const r of rows) { const c = [...r.cells].map(x => [x, x.getBoundingClientRect()]); for (const [x, b] of c) { if (!x.offsetHeight && !x.matches('.mc-empty')) bad.push('hidden ' + x.dataset.label); if (b.right > innerWidth) bad.push('off the screen ' + x.dataset.label);
          for (const [y, d] of c) if (x !== y && b.width && d.width && Math.min(b.right, d.right) - Math.max(b.left, d.left) > 1 && Math.min(b.bottom, d.bottom) - Math.max(b.top, d.top) > 1) bad.push(x.dataset.label + ' on ' + y.dataset.label); } }
        return { id: t.id, n: rows.length, tall: Math.max(...rows.map(r => r.offsetHeight)), bad }; }), view);
      for (const t of r) { ok(t.n > 0 && t.tall <= 118, `${t.id}: a client takes at most 118 px on a phone: ${t.tall}`); eq(t.bad, [], `${t.id}: everything is there and has its own place`); }
    }
    await p.evaluate(() => gotoView('referrals')); await p.waitForTimeout(300); const F = data.referrals, rf = await p.evaluate(() => [...document.querySelectorAll('#refAsk .ref-row')].map(r => [r.querySelector('.ref-tag') ? r.querySelector('.ref-tag').textContent : '', r.querySelector('small').textContent]).concat([[document.querySelectorAll('#refPairs .ref-row').length, document.getElementById('refAskMore').textContent]]));
    eq([rf.length - 1, rf[rf.length - 1]], [Math.min(F.ask.length, phone ? 5 : 8), [Math.min(F.suggestions.length, phone ? 3 : 5), `Show all ${F.ask.length}`]], `${width}px: the two lists start short and say how many there are`);
    F.ask.slice(0, rf.length - 1).forEach((a, i) => { eq(rf[i][0], a.referred_before ? `referred ${a.referred_before}` : '', 'who referred before has it beside the name'); ok(!/before/i.test(rf[i][1]) && (rf[i][1].match(/\d+(?= (?:polic|annuit))/g) || []).reduce((s, x) => s + Number(x), 0) === a.active, `the line below doesn't say it again: ${rf[i][1]}`); });
    await p.evaluate(() => gotoView('retention')); await p.waitForTimeout(200);
    const who = p.locator('#retRiskTable a.ann-cli').first(), name = await who.innerText(); await who.click(); await p.waitForTimeout(300);
    ok(await p.evaluate(nm => document.querySelector('.view.active').id === 'view-client' && document.querySelector('.view.active').innerText.toLowerCase().includes(nm.toLowerCase().split(',')[0]), name), `${name} opens the client's page`);
    const young = data.lapses.cohorts.by_month.filter(m => !m.lost && m.marks.every(k => !k || k.pct == null)); await p.evaluate(() => gotoView('retention')); await p.waitForTimeout(200);
    const co = await p.evaluate(() => [document.querySelectorAll('#lpCohort tbody tr').length, document.getElementById('lpCohortHint').textContent]); eq(co[0], data.lapses.cohorts.by_month.length - young.length, 'a month too new for a figure is no row'); if (young.length) ok(co[1].includes(`${young.reduce((t, m) => t + m.written, 0)} polic`), 'it is counted under the heading: ' + co[1].slice(-90));
    await p.evaluate(() => gotoView('downline')); await p.waitForTimeout(400); const D = data.downline, d = await p.evaluate(() => [document.querySelectorAll('#dlPolTable tbody tr').length, document.querySelector('#dlAgentChart').closest('.card').offsetHeight > 0, document.querySelector('#dlPolTable').innerText]);
    eq(d[0], Math.min(D.policies.length, phone ? 10 : 25), `${width}px: the downline's detail starts short`); eq(d[1], D.agents.length > 1, 'a graph of agents only when there are some to compare'); ok(!/advances/i.test(d[2]), 'new business by its name');
    await p.emulateMedia({ media: 'print' }); await p.evaluate(() => gotoView('retention')); await p.waitForTimeout(200); if (!phone) eq((await look()).rows[0], all[0], 'on paper the whole list'); await ctx.close();
  }
  await browser.close(); console.log(`retentiontables: ${n} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
