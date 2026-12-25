'use strict';
// Statement-quality warning (same as HiStak's checkQuality + upload flag): runs the real checkQuality from
// index.html on synthetic review data, and checks the upload wiring on the desktop server and in Roost Mobile.
// Zero dependencies. Run: node test/quality.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
let n = 0;
const fnSrc = name => { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists');
  let d = 0; for (let j = html.indexOf('{', i); j < html.length; j++) { if (html[j] === '{') d++; else if (html[j] === '}' && --d === 0) return html.slice(i, j + 1); } };

// 1. The banner, from DATA.review (the same per-statement checks the Review page lists).
const banner = { style: {}, innerHTML: '' };
const run = DATA => new Function('$', 'DATA', [
  "const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];",
  html.match(/function esc\(s\)\{[^\n]*\}/)[0],
  html.match(/function fmtDate\(iso\)\{[^\n]*\n[^\n]*\}/)[0],
  fnSrc('checkQuality'), 'checkQuality();'].join('\n'))(s => (s === '#qualityBanner' ? banner : null), DATA);

run({ statement_count: 12, review: { statements: [] } });
assert.strictEqual(banner.style.display, 'none', 'no banner when every statement parsed cleanly'); n++;
assert.strictEqual(banner.innerHTML, '', '... and nothing in it'); n++;

const flagged = [
  { file: '2026/11-18-26 - Sample <Agent>.pdf', date: '2026-11-18', net: 450, issues: [{ code: 'net_mismatch', sev: 'high', msg: 'Parsed line items total $400.00, but the statement\'s net pay reads $450.00 (off by $50.00).' }] },
  { file: '2026/10-7-26.pdf', date: '2026-10-07', net: 300, issues: [{ code: 'unknown_carriers', sev: 'medium', msg: '7 of 12 line items have an unrecognized carrier — some figures may be miscategorized.' }] },
];
run({ statement_count: 12, review: { statements: flagged } });
assert.strictEqual(banner.style.display, 'block', 'flagged statements show the banner'); n++;
assert.ok(/<details><summary>&#9888;&#65038; 2 statements parsed with low confidence &mdash; click to review<\/summary>/.test(banner.innerHTML), 'it says how many, collapsed until clicked'); n++;
assert.ok(banner.innerHTML.includes('qflag qflag-low') && banner.innerHTML.includes('low confidence'), 'a high-severity issue is low confidence'); n++;
assert.ok(banner.innerHTML.includes('qflag qflag-med') && banner.innerHTML.includes('medium confidence'), 'medium issues only = medium confidence'); n++;
assert.ok(banner.innerHTML.includes('off by $50.00') && banner.innerHTML.includes('Nov 18, 2026'), 'each statement lists its issues and date'); n++;
assert.ok(banner.innerHTML.includes('Sample &lt;Agent&gt;.pdf') && !banner.innerHTML.includes('<Agent>'), 'file names are escaped'); n++;
assert.ok(/Check the figures against the original PDF/.test(banner.innerHTML), 'it says what to do'); n++;
run({ statement_count: 12, review: { statements: [flagged[1]] } });
assert.ok(/1 statement parsed with medium confidence/.test(banner.innerHTML), 'only medium issues: says medium, singular'); n++;
run({ statement_count: 0, review: { statements: flagged } });
assert.strictEqual(banner.style.display, 'none', 'no banner on the first-run screen'); n++;

// 2. Wiring: one banner above the views, drawn on every render, left out of print.
assert.strictEqual((html.match(/id="qualityBanner"/g) || []).length, 1, 'one quality banner'); n++;
assert.ok(html.indexOf('id="qualityBanner"') < html.indexOf('<div id="content"'), 'it sits above the views'); n++;
assert.ok(/renderVisitBanner\(\);\n  checkQuality\(\);/.test(fnSrc('render')), 'render() refreshes it (so it follows the book picker)'); n++;
assert.ok(/@media print\{#qualityBanner\{display:none!important\}\}/.test(html), 'printed reports leave it out'); n++;

// 3. At import: the upload answer carries the quality, and a low/medium one is flagged in the upload list.
const up = fnSrc('uploadFiles');
assert.ok(/const lowConf=j\.status==='filed'&&j\.quality&&j\.quality\.confidence!=='high';/.test(up), 'upload reads the statement\'s confidence'); n++;
assert.ok(/li\.className='ur '\+\(lowConf\?'dup':/.test(up) && /parsed with '\+j\.quality\.confidence\+' confidence — review it/.test(up), 'a shaky parse is filed but flagged amber'); n++;
const server = read('server.js');
assert.ok(/require\('\.\/parser\.js'\)/.test(server) && /assessQuality \} = require\('\.\/parser\.js'\)/.test(server), 'the server uses parser.assessQuality'); n++;
assert.ok(/status: 'filed',[\s\S]{0,200}quality: assessQuality\(rec\) \}\);/.test(server), 'the desktop upload answers with the quality'); n++;
assert.ok(/quality: core\.assessQuality \? core\.assessQuality\(rec\) : null/.test(read('mobile/mobile-runtime.js')), 'Roost Mobile / Android uploads answer with it too'); n++;
assert.ok(/assessQuality: __req\('parser\.js'\)\.assessQuality/.test(read('mobile/build.js')), 'the phone build exposes assessQuality'); n++;
assert.ok(/const reviewFlags = r => assessQuality\(r\)\.issues;/.test(read('aggregate.js')), 'the Review page and the banner use the same checks'); n++;

// 4. End to end on the real modules: a statement that doesn't add up lands in review.statements.
{
  const { buildSummary } = require('../aggregate.js');
  const it = (policy, payable, section) => ({ policy, client: 'SAMPLE, ANN', carrier: 'Humana', product: 'HUMANA MEDADVANTAGE', section, payable, premium: 0, comm_pct: 0, agents: [{ name: 'DEMO AGENT', level: 100 }] });
  const rec = (date, net, items) => ({ file: date + '.pdf', date, year: +date.slice(0, 4), pending: false, paid: true, pay_period_net: net,
    advances_total: items.filter(i => i.section === 'advances').reduce((a, i) => a + i.payable, 0),
    residual_total: items.filter(i => i.section === 'commission').reduce((a, i) => a + i.payable, 0), chargebacks_total: 0, items });
  const S = buildSummary([rec('2026-01-09', 200, [it('P1', 200, 'commission')]), rec('2026-01-16', 260, [it('P1', 200, 'commission')])], {});
  const st = (S.review && S.review.statements) || [];
  assert.strictEqual(st.length, 1, 'the statement that is $60 off is flagged'); n++;
  assert.strictEqual(st[0].issues[0].code, 'net_mismatch', '... as a net mismatch'); n++;
}

// Files that are there but in no total are named on the page, with what to do.
{
  const say = new Function(fnSrc('unreadNotice') + '; return unreadNotice;')();
  const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
  eq(say(undefined), '', 'nothing unread, nothing said'); eq(say([]), '');
  eq(say([{ file: '2026/a.pdf', reason: 'locked' }]), '1 statement file isn\u2019t in your totals: 2026/a.pdf is open in another program or still being copied. Close it and refresh.');
  eq(say([{ file: 'a.pdf', reason: 'broken' }, { file: 'b.pdf', reason: 'nodate' }]), '2 statement files aren\u2019t in your totals: a.pdf couldn\u2019t be read as a PDF; b.pdf has no statement date that could be found. If these are commission statements, download them again and upload the new copy.');
  assert.ok(/; and 3 more\. If these are commission statements, download them/.test(say(Array.from({ length: 8 }, (_, i) => ({ file: i + '.pdf', reason: 'broken' }))))); n++;
    // "Got it" hides it until the list changes
    { const el = { style: {}, kids: [], set textContent(t) { this.text = t; this.kids = []; }, appendChild(k) { this.kids.push(k); } }, kept = {};
      const show = list => new Function('$', 'DATA', 'document', 'localStorage', fnSrc('unreadNotice') + fnSrc('checkUnread') + 'checkUnread();')(() => el, { unread_files: list }, { createElement: () => ({}) }, { getItem: k => kept[k] || null, setItem: (k, v) => { kept[k] = v; } });
      const A = [{ file: 'a.pdf', reason: 'nodate' }], B = [...A, { file: 'b.pdf', reason: 'broken' }];
      show(A); eq(el.style.display + el.kids.length, 'block1'); el.kids[0].onclick(); eq(el.style.display, 'none'); show(A); eq(el.style.display + el.text, 'none', 'stays away'); show(B); eq(el.style.display, 'block', 'a new one shows again'); show(undefined); eq(el.style.display, 'none'); }
  assert.ok(/checkUnread\(\);/.test(html) && /b\.textContent=show\?t/.test(fnSrc('checkUnread')), 'shown after every load, as text (a file name is never HTML)'); n++;
}

console.log(`quality: ${n} checks passed`);
