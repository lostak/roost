'use strict';
// A carrier that takes back only a part of a commission, or pays again after it did, has not lost you the client.
// Checked on the sample book with chargebacks put in by hand: who reads as lost, what stays the same, and the money.
const path = require('path'), ROOT = process.env.BOOK_ROOT || path.join(__dirname, '..');
const SB = require(path.join(ROOT, 'samplebook.js')), { buildSummary } = require(path.join(ROOT, 'aggregate.js')), { partsBack } = require(path.join(ROOT, 'cbwatch.js')), { ask } = require(path.join(ROOT, 'askbook.js'));
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.error('FAIL', m); } };
const MA = 'Medicare Advantage', cents = x => Math.round(x * 100), plus = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);

// ---- the rule on its own
const fam = p => ({ M: MA, P: 'Part D (PDP)', S: 'Med Supp', A: 'Annuity' }[p] || 'Other');
const st = (date, ...items) => ({ date, items: items.map(([section, policy, payable, product, client]) => ({ section, policy, payable, product: product || 'M', client: client || 'SAMPLE, ANN' })) });
const kind = (...r) => { const p = partsBack(r, fam).get('X1'); return p ? p.kind : 'lost'; };
const A = 'advances', C = 'commission', B = 'chargebacks';
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -352.5])) === 'before', 'half of it back in the second month: the client had a plan like it before');
ok(kind(st('2026-11-20', [A, 'X1', 705]), st('2027-03-20', [B, 'X1', -352.5])) === 'before', 'sold in the fall: the three months run from January 1');
ok(kind(st('2027-01-08', [A, 'X1', 70, 'P']), st('2027-02-05', [B, 'X1', -35, 'P'])) === 'before', 'Part D goes the same way');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -705])) === 'lost', 'all of it back: they left');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -560])) === 'lost', 'most of it back: they left');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-07-05', [B, 'X1', -352.5])) === 'lost', 'half of it back in July is what a member who leaves at the end of June takes along');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -352.5]), st('2027-08-05', [B, 'X1', -150])) === 'lost', 'a part in February, and the rest when they left in summer');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -352.5]), st('2027-02-19', [B, 'X1', -352.5])) === 'lost', 'in two halves: that is all of it');
ok(kind(st('2027-01-08', [A, 'X1', 300, 'S']), st('2027-02-05', [B, 'X1', -150, 'S'])) === 'lost', 'a Med Supp is earned by the month: a part back means it ended');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -352.5], [A, 'X2', 600])) === 'lost', 'a newer plan of the same line: they moved on');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-03-05', [B, 'X1', -352.5]), st('2027-03-19', [C, 'X2', 20, 'S'])) === 'lost', 'a Med Supp since: they went back to Original Medicare');
ok(kind(st('2026-11-20', [A, 'X1', 70, 'P']), st('2027-02-05', [B, 'X1', -35, 'P'], [A, 'X2', 705])) === 'lost', 'Part D, then Medicare Advantage: that plan is over');
ok(kind(st('2027-01-08', [A, 'X1', 705]), st('2027-02-05', [B, 'X1', -352.5], [A, 'X2', 90, 'P'])) === 'before', 'a new plan of another line changes nothing');
ok(kind(st('2027-01-08', [A, 'X1', 300, 'S']), st('2027-02-05', [B, 'X1', -300, 'S']), st('2027-03-05', [A, 'X1', 300, 'S'])) === 'paid', 'taken back and paid again');
ok(kind(st('2026-01-08', [A, 'X1', 300, 'S']), st('2026-06-05', [B, 'X1', -100, 'S']), st('2026-06-19', [C, 'X1', 20, 'S'])) === 'lost', 'one residual two weeks after is the month before, still on its way');
ok(kind(st('2026-01-08', [A, 'X1', 300, 'S']), st('2026-06-05', [B, 'X1', -100, 'S']), st('2026-06-19', [C, 'X1', 20, 'S']), st('2026-07-17', [C, 'X1', 20, 'S'])) === 'paid', 'residual that goes on: the policy does too');
ok(kind(st('2026-01-08', [A, 'X1', 300, 'S']), st('2026-06-05', [B, 'X1', -100, 'S'], [C, 'X1', 20, 'S'])) === 'lost', 'a payment on the same statement proves nothing');
ok(partsBack([st('2027-01-08', [A, 'X1', 705])], fam).size === 0 && partsBack([], fam).size === 0 && partsBack(null, fam).size === 0, 'nothing taken back: nothing to say');

// ---- through the whole book
const DAY = (process.env.BOOK_TEST_DAY || '2027-04-20').slice(0, 10), cfg = { ...SB.sampleConfig(), today: DAY }, sum = r => buildSummary(r, cfg, { today: DAY });
const recs = SB.movedTo(DAY).filter(r => !r.pending), base = sum(recs), all = s => s.clients.list.flatMap(c => c.detail.map(d => ({ ...d, client: c.client })));
const last = recs[recs.length - 1].date, seen = new Set(recs.flatMap(r => r.items.filter(i => i.section === B).map(i => i.policy)));
const counts = {}; for (const d of all(base)) if (d.family === MA) counts[d.client] = (counts[d.client] || 0) + 1;
// a Medicare Advantage plan in force, the client's only one, sold long enough ago that a later statement is there
const pick = all(base).filter(d => d.family === MA && d.status === 'Yes' && d.advances > 0 && counts[d.client] === 1 && !seen.has(d.policy) && d.first_written < plus(last, -40)).sort((a, b) => (a.first_written < b.first_written ? 1 : -1))[0];
ok(!!pick, 'a plan to try it on');
const back = (days, share, drop) => { const at = plus(pick.first_written, days), k = recs.findIndex(r => r.date >= at), on = recs[k].date, src = recs.flatMap(r => r.items).find(i => i.policy === pick.policy && i.section === A), amount = Math.round(pick.advances * share * 100) / 100;
  return { on, amount, recs: recs.map((r, i) => { const items = drop && r.date > on ? r.items.filter(x => x.policy !== pick.policy) : r.items; if (i !== k) return items === r.items ? r : { ...r, items };
    return { ...r, chargebacks_total: r.chargebacks_total - amount, pay_period_net: r.pay_period_net - amount, items: [...items, { ...src, section: B, payable: -amount, ...(src.advance != null ? { advance: -amount } : {}) }] }; }) }; };
const look = s => { const c = s.clients.list.find(x => x.client === pick.client); return { c, d: c.detail.find(x => x.policy === pick.policy), lapse: s.lapses.lapses.some(l => l.policy === pick.policy), fu: s.followups.items.filter(f => f.policy === pick.policy).map(f => f.kind) }; };
const half = back(20, 0.5), H = sum(half.recs), h = look(H), b0 = look(base);
ok(h.d.status === 'Yes' && h.c.active === b0.c.active && h.c.lapsed === b0.c.lapsed, `half back: still in force (${h.d.status})`);
ok(h.d.part && h.d.part.kind === 'before' && h.d.part.on === half.on && cents(h.d.part.amount) === cents(half.amount), 'the plan says what went back and when');
ok(!h.lapse && !h.fu.includes('chargeback') && !h.fu.includes('lapse'), `no lapse to work and no call to save them (${h.fu})`);
ok(cents(h.d.net) === cents(b0.d.net) - cents(half.amount) && cents(h.d.chargebacks) === -cents(half.amount), 'the money is what the statements say');
ok(H.retention === undefined || JSON.stringify(H.lapses.lapses.map(l => l.policy).sort()) === JSON.stringify(base.lapses.lapses.map(l => l.policy).sort()), 'nobody else changed');
const cb = H.chargebacks, c0 = base.chargebacks;
ok(cb.count === c0.count + 1 && cents(cb.total) === cents(c0.total) - cents(half.amount), 'Chargebacks: one more, and its amount');
ok(cb.parts.policies === c0.parts.policies + 1 && cents(cb.parts.amount) === cents(c0.parts.amount) - cents(half.amount), 'Chargebacks: under the clients who stayed');
ok(cb.true_chargebacks.policies === c0.true_chargebacks.policies && cb.count_rate === c0.count_rate && cb.true_count_rate === c0.true_count_rate, 'Chargebacks: not one more client lost, the rates stay');
for (const x of [cb, c0]) ok(cents(x.total) === cents(x.true_chargebacks.amount) + cents(x.rewrites.amount) + cents(x.parts.amount), 'Chargebacks: the three add up to the total');
const ev = h.c.history.filter(e => e.p === pick.policy && e.k === 'chargeback'); ok(ev.length === 1 && ev[0].part === 'before' && cents(ev[0].a) === -cents(half.amount), 'the history says it was a part');
const sc = s => { const r = JSON.stringify((s.scorecard.carriers || s.scorecard.rows || []).map(x => [x.carrier, x.charged_back])); return r; }; ok(sc(H) === sc(base), 'the scorecard counts nobody more as charged back');
ok(H.chargebacks.items.length === cb.count && cb.top.filter(t => t.policy === pick.policy).every(t => t.loss_type === 'part'), 'the list says the client stayed');

const full = back(20, 1, true), F = sum(full.recs), f = look(F);
ok(f.d.status === 'No' && !f.d.part && f.c.lapsed === b0.c.lapsed + 1 && f.lapse, 'all of it back: lost, as before');
ok(F.chargebacks.true_chargebacks.policies + F.chargebacks.rewrites.policies === c0.true_chargebacks.policies + c0.rewrites.policies + 1, 'and counted as one');

// ---- the sample book itself: nobody is charged back and still on the statements without the app saying so
for (const d of all(base)) if (d.chargebacks < 0 && d.status === 'Yes') ok(!!d.part, `${d.policy} is in force after a chargeback and says why`);
for (const d of all(base)) if (d.part) ok(d.chargebacks < 0, `${d.policy} had something taken back`);
const q = ask('how many chargebacks do i have', H, { today: DAY }); ok(!q || !/NaN|undefined/.test(JSON.stringify(q)), 'Ask still counts them');
for (const [w, head] of [['why did humana take back half the commission', 'Most likely they had one before'], ['the carrier clawed back part of my advance', 'Most likely they had one before'], ['do i get the full commission if they had a plan before', 'Half, the renewal rate']]) { const a = ask(w, H, { today: DAY }); ok(a && a.kind === 'rule' && a.head === head && a.view === 'chargebacks', `${w}: ${a && a.head}`); }
for (const w of ['how much commission was taken back', 'who was charged back', 'how much was charged back this year']) { const a = ask(w, H, { today: DAY }); ok(a && a.kind !== 'rule' && (a.value != null), `${w}: the figures, not the rule`); }
console.log(bad ? `${bad} of ${n} failed` : `partback: ${n} checks passed`); process.exit(bad ? 1 : 0);
