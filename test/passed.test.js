'use strict';
// A client who has passed away: in the money as before, and nobody is asked to call, congratulate, review or sell to them,
// on any page. Every client of the sample book is marked in turn, and wherever a page names somebody to call, they may not
// be there; the totals of the book may not move by a cent. The same file in Roost and HiStak.
const assert = require('assert');
const B = require('../samplebook.js'), Lists = require('../lists.js'), Lapses = require('../lapses.js'), Touch = require('../touch.js');
const { buildSummary } = require('../aggregate.js');
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const DAY = '2027-01-02';
// the sample's own saved state, where either app keeps it (in the profile, or beside it), with one more label or one more mark
const make = change => { const c = B.sampleConfig(); change(c); change(c.profile); return buildSummary(B.movedTo(DAY), c); };
const label = id => at => { at.lists = { ...(at.lists || {}), g: { ...((at.lists || {}).g || {}), [id]: [Lists.PASSED] } }; };

// what is left: what was sold and paid, who they are, what the agent wrote down himself, and the people they sent
const KEEP = /^\.(apps|audit|carrier_check|cbwatch|changes|chargebacks|clients|convention|disputes|downline|policies|prospects|rates|rewrites|soa\.(clients|items)|switches|t65|todos|trueups|touch\.(reach|goes|es|mail)|lists\.(people|no_call)|lapses\.lapses|retention\.lapses|seasons\.list|referrals\.(by_client|clients|households\[\]\.members|home\.top|referred|referrers|home\.calls\[\]\.has|households\[\]\.gaps\[\]\.has))/;
function paths(S, name) {
  const hit = new Set();
  (function w(v, p) {
    if (typeof v === 'string') { if (v === name) hit.add(p); } else if (Array.isArray(v)) v.forEach(x => w(x, p + '[]'));
    else if (v && typeof v === 'object') for (const k in v) { if (k === name) hit.add(p + '.{}'); w(v[k], p + '.' + k); }
  })(S, '');
  return [...hit].filter(p => !KEEP.test(p));
}
const was = make(() => {}), people = was.clients.list, money = S => [S.clients.list.map(c => [c.client, c.net, c.policies, c.active]), S.years, S.projections.net_annual, S.value.monthly_residual, S.chargebacks.total, { ...S.retention.totals, at_risk_count: 0, at_risk_dollars: 0 }];
const before = money(was); let asked = 0;
// a third of them each run would do; the book is small enough for a good sample: the ones named in most places first
const most = people.map(c => [c, paths(was, c.client).length]).sort((a, b) => b[1] - a[1]), step = Math.max(1, Math.floor(most.length / 40)), pick = most.filter((x, i) => i < 15 || i % step === 0);
for (const [c, places] of pick) {
  asked += places; const S = make(label(c.id));
  eq(paths(S, c.client), [], `${c.client} passed away and is still named`);
  eq(money(S), before, `${c.client}: the money stays as it was`);
  const row = S.clients.list.find(x => x.client === c.client), p = S.lists.people.find(x => x.client === c.client);
  ok(row.passed === true && row.cross_sell === '' && p.x === 1, 'marked on their own page');
  ok(S.lists.no_call.includes(c.client), 'and out of Call mode');
  ok(!S.touch.clients.some(x => x.client === c.client), 'no card, no call');
  for (const s of S.lists.starters) ok(!Lists.fits(p, s.r, S.lists.today), `not on “${s.n}”`);
  ok(S.lapses.lapses.filter(x => x.client === c.client).every(x => x.status === 'gone' || x.status === 'saved'), 'nothing of theirs to win back');
}
ok(asked > pick.length * 3, 'they were named in many places before');

// marked on Retention instead, on one policy: the same
{
  const x = was.lapses.lapses.find(l => people.find(c => c.client === l.client).active > 0) || was.lapses.lapses[0], id = Lapses.policyId(x.client, x.policy);
  const died = r => at => { at.lapses = { p: { ...((at.lapses || {}).p || {}), [id]: [{ d: '2026-12-20', o: 'gone', r }] } }; };
  const S = make(died('died')); eq(paths(S, x.client), [], 'marked on Retention'); ok(S.clients.list.find(c => c.client === x.client).passed, 'the same mark');
  ok(!make(died('cost')).clients.list.find(c => c.client === x.client).passed, 'somebody who left over the cost is not');
  // called again after all: the newest entry decides
  const back = make(at => { at.lapses = { p: { ...((at.lapses || {}).p || {}), [id]: [{ d: '2026-12-20', o: 'gone', r: 'died' }, { d: '2026-12-22', o: 'noanswer' }] } }; });
  ok(!back.clients.list.find(c => c.client === x.client).passed, 'the newest entry decides');
}
// the label itself: one spelling, and not a rule for a list
{
  const st = Lists.applyAction({}, { action: 'labels', c: people[0].id, g: ['passed AWAY', 'VIP'] }, DAY).state;
  eq(st.g[people[0].id], ['Passed away', 'VIP'], 'one spelling');
  ok(!(Lists.sanitizeRules({ lab: ['Passed away', 'VIP'] }).lab || []).includes('Passed away'), 'no list of them');
  eq([...Lists.passedAway(st, null, [{ client: people[0].client, policy: 'X' }, { client: people[1].client, policy: 'Y' }], Touch.clientId, Lapses.policyId)], [people[0].client], 'by name');
  eq([...Lists.passedAway(null, null, null, Touch.clientId, Lapses.policyId)], [], 'nothing saved, nobody');
}
console.log(`passed: ${n} checks passed`);
