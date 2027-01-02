'use strict';
// The questions of the first weeks of a year: when what was sold in AEP starts to renew, who left in it, who bought the most, how
// much of the book is Medicare and how old it is, which scopes led to nothing yet, the anniversaries of a month, and how many
// sales a month a residual takes. Every figure is worked out again here from the sample book's own policies.
const path = require('path'), ROOT = process.env.BOOK_ROOT || path.join(__dirname, '..');
const SB = require(path.join(ROOT, 'samplebook.js')), { buildSummary } = require(path.join(ROOT, 'aggregate.js')), A = require(path.join(ROOT, 'askbook.js')), IP = require(path.join(ROOT, 'plan.js'));
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.error('FAIL', m); } }, eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const DAY = (process.env.BOOK_TEST_DAY || '2027-01-02').slice(0, 10), D = buildSummary(SB.movedTo(DAY), { ...SB.sampleConfig(), today: DAY }, { today: DAY }), ask = q => A.ask(q, D, { today: DAY, plan: IP }) || { kind: 'nothing' };
const all = D.clients.list.flatMap(c => c.detail.map(d => ({ ...d, client: c.client }))), on = all.filter(d => d.status === 'Yes' || d.unpaid), last = D.series[D.series.length - 1].date, MED = ['Medicare Advantage', 'Med Supp', 'Part D (PDP)'];
const same = (w, q) => { const a = ask(w), b = ask(q); eq([a.kind, a.head], [b.kind, b.head], `"${w}" is "${q}"`); ok(a.kind !== 'nothing' && a.kind !== 'unsure', w + ' has an answer'); };

// ---- who bought the most: a client, in policies
{ const by = {}; for (const d of all) if (d.first_written) by[d.client] = (by[d.client] || 0) + 1; const most = Math.max(...Object.values(by)), a = ask('who bought the most policies');
  eq([a.kind, a.value, by[a.client]], ['mostbought', most, most], 'the client with the most policies ever bought');
  const Y = last.slice(0, 4), y = ask(`who bought the most in ${Y}`), m = all.filter(d => (d.first_written || '').slice(0, 4) === Y).length; ok(m ? y.value >= 1 && all.filter(d => d.client === y.client && d.first_written.slice(0, 4) === Y).length === y.value : y.value === 0, 'the same of one year');
  for (const w of ['which client bought the most policies', 'who has bought the most from me', 'which clients bought the most plans']) same(w, 'who bought the most policies');
  const top = (D.downline && D.downline.agents || [])[0]; if (top) ok(ask('who sold the most').kind === 'downline', 'who sold the most: the agents'); }

// ---- how much is Medicare, and how old the policies are
{ const a = ask('what percent of my business is medicare'), k = on.filter(d => MED.includes(d.family)).length; eq(a.value, Math.round(100 * k / on.length), 'Medicare share of the policies in force'); same('how much of my book is medicare', 'what percent of my business is medicare');
  const T = D.value.book_value.by_type, r = ask('what percent of my residuals come from medicare'), nm = x => x.family || x.type || x.key, R = T.reduce((s, x) => s + x.residual_annual, 0); ok(Math.abs(r.value - 100 * T.filter(x => MED.includes(nm(x))).reduce((s, x) => s + x.residual_annual, 0) / R) <= 0.5 && r.value > 50, 'and of the residuals: ' + r.value);
  const l = on.filter(d => d.first_written), m = l.reduce((s, d) => s + (Date.parse(last) - Date.parse(d.first_written)) / 864e5 / 30.4375, 0) / l.length, g = ask('how old is my average policy'); ok(Math.abs(g.value - m) <= 0.06, `average age ${g.value} months, worked out ${m}`); same('average age of my policies', 'how old is my average policy'); }

// ---- AEP: what it pays when, what is not paid, and who left
{ const S = D.seasons.list.filter(x => x.kind === 'AEP' && x.start <= last && x.apps > 0).sort((a, b) => (a.start < b.start ? 1 : -1))[0], a = ask('when will my aep business pay'), cms = S.policies.filter(p => !p.charged_back && (p.family === MED[0] || p.family === MED[2])).length;
  if (cms) { eq([a.kind, a.value, a.head], ['aeppays', `${S.year + 2}-01`, `January ${S.year + 2}`], 'the January after the plan year'); ok(a.line.includes(`the ${cms} Medicare Advantage or Part D plan`), a.line);
    // the same January as each plan's own page says
    const mine = new Set(S.policies.map(p => p.policy)), due = (D.policies || []).filter(p => mine.has(p.policy) && p.residualFrom).map(p => p.residualFrom.slice(0, 7)); for (const d of due) eq(d, `${S.year + 2}-01`, 'as the plan itself has it'); }
  else ok(a.kind === 'aeppays', 'an AEP without Medicare plans still says what pays');
  for (const w of ['when do my aep plans start to pay residuals', 'how much is coming from aep', 'first residuals from aep']) same(w, 'when will my aep business pay');
  same('which carriers havent paid me for aep', 'aep sales not paid yet'); same('is aep business paid yet', 'aep sales not paid yet');
  const s2 = D.seasons.list.filter(x => x.kind === 'AEP' && x.start <= last && x.coverage !== 'none').sort((a, b) => (a.start < b.start ? 1 : -1))[0], to = `${s2.year + 1}-03-31`, gone = new Set(all.filter(d => d.status === 'No' && !d.replaced && (d.last_residual || d.last_date) >= s2.start && (d.last_residual || d.last_date) <= to).map(d => d.client)), g = ask('how many clients did i lose in aep');
  eq([g.kind, g.value], ['seasonlost', gone.size], 'who left since AEP began'); for (const r of g.rows) ok(gone.has(r.client), r.l + ' left'); same('did i lose anyone in aep', 'how many clients did i lose in aep'); same('who left during aep', 'how many clients did i lose in aep'); }

// ---- a scope signed and nothing bought
{ const l = D.soa.items.filter(x => x.status !== 'out' && !(x.client && all.some(p => p.client === x.client && (p.first_written || p.written || '') >= x.signed))), a = ask('which scopes need follow up'); eq([a.kind, a.value], ['scopeopen', l.length], 'scopes without a sale'); same('who do i need to follow up with about a scope', 'which scopes need follow up'); same('scopes without a sale', 'which scopes need follow up');
  eq(ask('which scopes expire soon').kind, 'scope', 'what runs out is still its own question'); eq(ask('who has a scope').kind, 'scope', 'and who has one'); }

// ---- anniversaries of a month by its name
{ const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], L = D.retention.anniversaries.list, now = +DAY.slice(5, 7);
  for (const k of [0, 1, 2]) { const i = (now - 1 + k) % 12, y = +DAY.slice(0, 4) + (now - 1 + k > 11 ? 1 : 0), key = `${y}-${String(i + 1).padStart(2, '0')}`, a = ask(`who has an anniversary in ${M[i].toLowerCase()}`); eq([a.kind, a.value], ['annivs', L.filter(x => x.date.slice(0, 7) === key && x.date >= DAY).length], `anniversaries in ${M[i]}`); }
  ok(!['annivs'].includes(ask(`anniversaries in ${M[(now + 8) % 12].toLowerCase()}`).kind), 'a month too far ahead is not answered with nothing'); same('whose plan anniversary is this month', 'whose policy anniversary is this month'); }

// ---- who may change in the first three months
{ const a = ask('who can switch in oep'), ma = new Set(on.filter(d => d.family === MED[0]).map(d => d.client)).size; if (DAY.slice(5) <= '03-31') same('who can switch in oep', 'who can change plans'); else eq([a.kind, a.value], ['oepcan', ma], 'everybody in Medicare Advantage'); }

// ---- residuals of so much
{ const V = D.value.residual_annual, goal = Math.ceil(V / 12 * 1.5 / 500) * 500, a = ask(`how many policies a month do i need for ${goal} a month in residuals`), G = IP.reach(D.plan, goal * 12, 24); eq([a.kind, a.value], ['needres', G.need], 'as the plan works it out');
  const r = IP.runRates(D.plan, 24).rows[23], each = (r.pace - r.none) / G.n; ok(G.need === 0 || Math.abs(r.none + each * G.need - goal * 12) < goal * 0.05, 'and so many sales get there'); same(`what does it take to reach ${goal * 12} a year in residuals`, `how many policies a month do i need for ${goal * 12} a year in residuals`);
  same(`when will i hit ${goal * 12} a year in residuals`, `when will my residuals reach ${goal * 12} a year`); ok(ask('how many sales to get to 500000 a year in residuals').kind === 'resneed', 'without "a month" it is how many in all'); }

// ---- other words for what it knows
for (const [w, q] of [['what happens to my residuals if i quit', 'how long will my residuals last if i stop selling'], ['what if i retire in 5 years', 'what will my residuals be in 5 years'], ['which referral source is best', 'who referred the most'], ['what is my persistency by carrier', 'which carrier has the best persistency'], ['is my commission correct', 'did anyone underpay me'], ['how much did my clients premiums go up', 'which med supp clients got a rate increase'], ['who in my downline sold the most', 'best agent in my downline']]) same(w, q);
{ const a = ask('what day do i usually get paid'); eq([a.kind, a.value], ['payday', D.paycal.weekday], 'the weekday'); }
console.log(bad ? `${bad} of ${n} failed` : `newyear: ${n} checks passed`); process.exit(bad ? 1 : 0);
