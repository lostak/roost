'use strict';
// Generates a per-client folder under Commissions/Clients/, each holding a spreadsheet
// with one row per policy. Runs when statements are (re)parsed. Reuses an existing
// client folder if one is already there (keyed by client name), so re-running just
// refreshes each client's sheet with their full current set of policies.
//
// Rules:
//  - A policy is only listed once it was NEW BUSINESS (had an advance / initial payment).
//    Residual-only lines feed an existing policy row but never create one on their own.
//  - Each row shows whether the residual is still coming through (a residual payment within ~2 months of the latest
//    statement, or as long as a carrier that pays by the quarter or the year takes: rhythm.js).

const fs = require('fs');
const path = require('path');
const { buildXlsx } = require('./xlsxlite.js');
const { rhythm } = require('./rhythm.js');
const { firstYear } = require('./firstyear.js');
const { unpaid } = require('./nopay.js');
const { partsBack } = require('./cbwatch.js');

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
// House/accounting "clients" that aren't real people (interest on chargebacks, bonuses,
// overrides, adjustments) — skip these, same rule the downline logic uses.
const HOUSE_RE = /\b(INTEREST|BONUS|OVERRIDE|ADJUSTMENT|EARNINGS|COMPENSATION|1099|TRIP|AWARD|CONTEST|EAPP|VBE)\b/i;

// Make a client name / policy safe to use as a Windows + POSIX file/folder name.
function sanitize(s) {
  return (s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '').trim().slice(0, 120) || 'Unknown';
}
const daysBetween = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);

// A list from one company (sheetread.js) says nothing about the others, so each source runs to its own newest day: a
// January list from Humana doesn't make every other policy look a month behind, nor the other way round. '' is the
// agency's own statements; once those have stopped for good (STOPPED days behind the newest of all), the newest day is theirs
// too. The answer is a function: the source's name -> its newest day.
const STOPPED = 120;
function clocks(records) {
  const at = {}; let newest = '0000-00-00';
  const see = (s, d) => { if (!(at[s] >= d)) at[s] = d; };
  for (const r of records) {
    if (r.pending || !r.date) continue;
    if (r.date > newest) newest = r.date;
    if (!r.sheet) see('', r.date);
    if (r.sheet || r.lists) for (const it of (r.items || [])) if (it.src || r.sheet) see(it.src || r.sheet, r.date);
  }
  if (at[''] && daysBetween(newest, at['']) > STOPPED) at[''] = newest;
  return src => at[src || ''] || newest;
}

// Roll every real client policy up: client -> policy -> aggregated figures. o.before: the other ones instead, whose sale is on
// no statement here (written before the first of them): only their residual is known.
function buildClientSummaries(records, o) {
  const clock = clocks(records), R = (o && o.rhythm) || rhythm(records);
  const E = (o && o.ended) || (() => null), family = require('./aggregate.js').productFamily;   // lines a carrier stopped paying on (nopay.js)
  const F = (o && o.firstYear) || firstYear(records, require('./aggregate.js').productFamily);   // asked for here: aggregate.js needs this file first

  const parts = (o && o.parts) || partsBack(records, family);   // chargebacks that didn't end the policy (cbwatch.js)
  const clients = {};
  const cbByPolicy = new Set(); // policy numbers with a chargeback, tracked globally by
                                // number so a differently-spelled client name still matches
  for (const r of records) {
    if (r.pending) continue;
    for (const it of (r.items || [])) {
      if (!it.policy || it.product === 'MISC') continue;
      if (HOUSE_RE.test(it.client || '')) continue;
      const client = (it.client || '').trim();
      if (!client) continue;
      const c = (clients[client] ||= {});
      const p = (c[it.policy] ||= { policy: it.policy, carrier: it.carrier, product: it.product,
        advances: 0, residual: 0, chargebacks: 0, agents: new Set(), payments: 0,
        hasAdvance: false, hasChargeback: false, firstAdvance: null, lastResidual: null, firstResidual: null,
        residualPayments: 0, lastChargeback: null, first: r.date, last: r.date, lastAmt: 0, src: '' });
      p.carrier = it.carrier || p.carrier;
      p.product = it.product || p.product;
      for (const a of (it.agents || [])) if (a && a.name) p.agents.add(a.name);
      if (it.section === 'advances') {
        p.advances += it.payable; p.hasAdvance = true;
        if (!p.firstAdvance || r.date < p.firstAdvance) p.firstAdvance = r.date;
      } else if (it.section === 'commission') {
        p.residual += it.payable; p.residualPayments++;
        if (!p.lastResidual || r.date > p.lastResidual) p.lastResidual = r.date;
        if (!p.firstResidual || r.date < p.firstResidual) p.firstResidual = r.date;
      } else if (it.section === 'chargebacks') {
        p.chargebacks += it.payable;
        if (it.payable < 0) { cbByPolicy.add(it.policy); if (!p.lastChargeback || r.date > p.lastChargeback) p.lastChargeback = r.date; }
      }
      p.payments++;
      if (r.date >= p.last) p.src = it.src || r.sheet || '';
      if (r.date < p.first) p.first = r.date;
      // the newest statement this policy is on, and what it paid there (lines on the same statement add up)
      if (r.date > p.last) { p.last = r.date; p.lastAmt = it.payable; } else if (r.date === p.last) p.lastAmt += it.payable;
    }
  }

  // Keep only policies that were new business; work out the residual-active status.
  for (const client of Object.keys(clients)) {
    for (const pol of Object.keys(clients[client])) {
      const p = clients[client][pol];
      if (!p.hasAdvance !== !!(o && o.before) || !p.hasAdvance && !p.residualPayments && !(p.chargebacks < 0)) { delete clients[client][pol]; continue; }
      const latest = clock(p.src);
      const wait = R.wait(p.policy, p.carrier, p.product), end = E(p.carrier, family(p.product));
      const active = !!(p.lastResidual && daysBetween(latest, p.lastResidual) <= wait) && !(end && latest >= end && p.lastResidual < end);   // from that month on it is known that nothing comes
      p.residual_active = active;
      p.part = parts.get(p.policy) || null;
      p.hasChargeback = !p.part && cbByPolicy.has(p.policy);   // match by policy number, any client spelling
      const due = p.hasAdvance && p.firstAdvance ? F.due(p.carrier, p.product, p.firstAdvance) : null;
      if (!p.hasChargeback && !active && unpaid(end, p.lastResidual, due, wait)) { p.residual_status = 'No Residual'; p.unpaid = true; }   // the client has the plan, the carrier pays nothing on it any more
      else if (!p.hasAdvance) p.residual_status = active && !p.hasChargeback ? 'Yes' : 'No';
      else if (p.hasChargeback) {
        // A chargeback means the policy lapsed / was clawed back -> not active.
        p.residual_status = 'No';
      } else {
        // Medicare Advantage and Part D pay residual from the January after the plan's first year (firstyear.js). Until then
        // a policy is on track (Yes), not dropped. The first January payment comes on the carrier's own day, so a policy that
        // has never paid residual gets the same time from that Jan 1 as any other: the year's first statement doesn't turn
        // the last sales into lapses. After it a Medicare Advantage one is gone; of Part D, which not every carrier renews,
        // the statements can only say that no residual came.
        const starting = !!due && !p.lastResidual && daysBetween(latest, due) <= wait;
        if (due) p.residual_from = due;
        p.residual_status = active || starting || (due && latest < due && F.ma(p.product)) ? 'Yes' : p.lastResidual || F.ma(p.product) ? 'No' : 'No Residual';
      }
    }
    if (!Object.keys(clients[client]).length) delete clients[client];
  }
  return clients;
}

function clientWorkbook(policies) {
  const rows = Object.values(policies).map(p => ({
    policy: p.policy, carrier: p.carrier, product: p.product,
    advances: round2(p.advances), residual: round2(p.residual), chargebacks: round2(p.chargebacks),
    net: round2(p.advances + p.residual + p.chargebacks),
    residual_active: p.residual_status,
    last_residual: p.lastResidual || '', first_written: p.firstAdvance || '',
    payments: p.payments, agents: [...p.agents].join(', '),
  })).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return buildXlsx([{ name: 'Policies', columns: [
    { header: 'Policy', key: 'policy', width: 18 },
    { header: 'Carrier', key: 'carrier', width: 18 },
    { header: 'Product', key: 'product', width: 32 },
    { header: 'New Business', key: 'advances', width: 14, money: true },
    { header: 'Residual', key: 'residual', width: 12, money: true },
    { header: 'Chargebacks', key: 'chargebacks', width: 13, money: true },
    { header: 'Net', key: 'net', width: 12, money: true },
    { header: 'Residual Active', key: 'residual_active', width: 14 },
    { header: 'Last Residual', key: 'last_residual', width: 13 },
    { header: 'First Written', key: 'first_written', width: 13 },
    { header: 'Payments', key: 'payments', width: 10 },
    { header: 'Writing Agents', key: 'agents', width: 30 },
  ], rows }]);
}

// Write Clients/<client>/<client>.xlsx for every client. Returns counts.
function writeClientFolders(records, clientsDir) {
  const clients = buildClientSummaries(records);
  fs.mkdirSync(clientsDir, { recursive: true });
  let clientCount = 0, policyCount = 0;
  for (const [client, policies] of Object.entries(clients)) {
    const safe = sanitize(client);
    const cdir = path.join(clientsDir, safe);
    fs.mkdirSync(cdir, { recursive: true }); // reuse the folder if the client already has one
    fs.writeFileSync(path.join(cdir, safe + '.xlsx'), clientWorkbook(policies));
    clientCount++;
    policyCount += Object.keys(policies).length;
  }
  return { clients: clientCount, policies: policyCount };
}

module.exports = { clocks, STOPPED, buildClientSummaries, writeClientFolders, clientWorkbook, sanitize };
