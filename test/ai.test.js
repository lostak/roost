'use strict';
// The AI page's own words and what it sends: which figures it is given, that a rewritten policy is not called a lost client, a
// model that still exists, and that a failed or empty reply is said, never shown as an answer. Nothing goes to the network:
// https.request is replaced. The same file in Roost and HiStak. Run: node test/ai.test.js
const assert = require('assert'), https = require('https'), path = require('path');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

let sent = null, reply = null; const real = https.request;
https.request = (opts, cb) => {
  const req = { on() { return req; }, destroy() {}, write(b) { sent = { opts, body: JSON.parse(b), bytes: Buffer.byteLength(b) }; },
    end() { cb({ on(ev, f) { if (ev === 'data') f(Buffer.from(typeof reply === 'string' ? reply : JSON.stringify(reply))); else if (ev === 'end') setImmediate(f); return this; } }); } };
  return req;
};
for (const k of ['ANTHROPIC_API_KEY', 'HISTAK_AI_KEY', 'ROOST_AI_MODEL', 'HISTAK_AI_MODEL']) delete process.env[k];
const ai = require(path.join(__dirname, '..', 'ai.js'));

const book = {
  statement_count: 3, all_years: [2026], years: [{ year: 2026, net: 9000, advances: 10000, residual: 500, chargebacks: -1500, statements: 3 }],
  series: [{ date: '2026-01-07', net: 3000 }, { date: '2026-01-14', net: 3000 }], health: { score: 81, grade: 'B' },
  chargebacks: { total: -1500, total_advances: 10000, rate_vs_advances: 15, true_chargebacks: { amount: -300, policies: 1 }, rewrites: { amount: -1200, policies: 2 } },
  value: { residual_annual: 6000, inforce_policies: 40, book_value: { low: 1, mid: 2, high: 3 } }, retention: { totals: { persistency: 0.9, active: 40, lapsed: 4 } },
  forecast: { persistency: { m13: 0.9 }, projection_band: {} }, projections: { net_ytd: 9000 },
};
const lost = a => a.filter(x => /left early/.test(x.text));

(async () => {
  // the figures
  const facts = ai.bookFacts(book);
  ok(facts.includes('Chargebacks all-time: -$1,500. Of that -$300 is from clients who left (3% of all advances) and -$1,200 is from policies that were rewritten'), 'chargebacks: clients who left and rewrites, apart');
  ok(!/\$-/.test(facts), 'a minus stands before the dollar sign'); ok(!/undefined|NaN|\[object/.test(facts), 'no holes in the facts');
  ok(facts.includes('Book health score: 81/100 (grade B).'), 'the health score is among the facts');
  eq(ai.bookFacts(null), 'No statements have been uploaded yet.', 'an empty book');
  { const b = { ...book, carrier_check: { total: { count: 3, gap: 250 } }, apps: { totals: { late: 2, late_amt: 485 } }, reviews: { totals: { open: 20, residual_open: 6000 } } }, f = ai.bookFacts(b);
    ok(/Worth doing next: 3 carrier payments missed or short, \$250(\.00)?; 2 applications not paid on time, \$485(\.00)?; 20 annual reviews open, on \$6,000(\.00)? of residual a year\./.test(f), 'what is worth doing next, in figures: ' + f.split('\n').pop());
    ok(!/Worth doing next/.test(ai.bookFacts({ ...book, carrier_check: null, apps: null, reviews: null })), 'nothing open: no such line'); }

  // what it warns about without any AI
  eq(lost(ai.anomalies(book)), [], 'mostly rewrites: no warning about clients leaving');
  const bad = JSON.parse(JSON.stringify(book)); bad.chargebacks.true_chargebacks.amount = -620; bad.chargebacks.rewrites.amount = -880;
  eq(lost(ai.anomalies(bad)).map(x => [x.severity, x.text.match(/[\d.]+%/)[0]]), [['high', '6.2%']], 'clients who left are 6.2% of the advances: a warning, with that figure');
  eq(ai.anomalies(null), [], 'no book, no warnings');
  const none = JSON.parse(JSON.stringify(book)); none.chargebacks = { total: 0, total_advances: 0 }; eq(lost(ai.anomalies(none)), [], 'no advances: no share, no warning'); ok(/n\/a of all advances/.test(ai.bookFacts(none)), 'and it says n/a');

  // no key: nothing is sent
  eq((await ai.ask(book, 'How am I doing?')), { configured: false }, 'no key: not set up'); eq(sent, null, 'and nothing was sent');

  process.env.ANTHROPIC_API_KEY = 'test-key';
  reply = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: 'Your book is steady.' }] };
  const said = await ai.ask(book, 'x'.repeat(900));
  eq(said, { configured: true, text: 'Your book is steady.' }, 'the answer is the text, whatever block comes first');
  const b = sent.body; ok(sent.opts.hostname === 'api.anthropic.com' && sent.opts.path === '/v1/messages' && sent.opts.headers['x-api-key'] === 'test-key' && sent.opts.headers['content-length'] === sent.bytes, 'sent to Anthropic with the key');
  ok(/^claude-(haiku|sonnet|opus)-[5-9]/.test(b.model), `a model that is still served: ${b.model}`);
  ok(b.max_tokens >= 2000 && b.output_config.effort === 'low', 'room for the thinking that counts toward the limit');
  ok(!('temperature' in b) && !('top_p' in b) && !('thinking' in b) && b.messages.length === 1 && b.messages[0].role === 'user', 'nothing the model refuses');
  ok(b.messages[0].content.includes(facts) && b.messages[0].content.length < facts.length + 600, 'the facts and the question, the question kept short');
  const sum = await ai.summary(book); ok(sum.configured && sum.text === 'Your book is steady.' && Array.isArray(sum.anomalies), 'a summary, with the warnings');

  // a reply that isn't an answer is an error in plain words
  const why = async r => { reply = r; try { await ai.ask(book, 'q'); return null; } catch (e) { return e.message; } };
  ok(/empty answer/.test(await why({ stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '' }] })), 'cut off before the first word');
  ok(/would not answer/.test(await why({ stop_reason: 'refusal', content: [] })), 'declined');
  eq(await why({ type: 'error', error: { type: 'not_found_error', message: 'model: gone' } }), 'model: gone', 'an error is passed on');
  ok(await why('<html>bad gateway</html>'), 'not JSON: an error, not a crash');

  https.request = real; console.log(`ai: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
