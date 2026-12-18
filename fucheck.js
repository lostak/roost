'use strict';
// ---- Follow-ups x Carrier Check ----------------------------------------------------------------
// The same file in Roost and HiStak. A follow-up ("residual stopped", "chargeback", "90-day window") on a
// policy that Carrier Check also flags is one problem seen from two sides. When the residual simply didn't
// come in when it was due, it may be the carrier's late payment rather than the client leaving, so the
// follow-up says so and points to Carrier Check: ask the carrier first, then call the client.
//
// linkCarrierCheck(items, carrierCheck) sets item.check on each follow-up whose client and policy Carrier
// Check lists, and returns how many it linked. The apps only render it:
//   check.kind     missed | short | rate | not_started (Carrier Check's kinds)
//   check.carrier  the carrier to ask
//   check.gap      what should have come in and didn't (Carrier Check's estimate)
//   check.ask      'carrier' when it's worth asking the carrier before calling the client: the residual was
//                  missed (it may be late, not gone), or the carrier missed most of its policies at once
//                  (batch: almost certainly a late carrier payment); 'review' otherwise
//   check.batch    the carrier missed most of its paying policies at once
//   check.why      Carrier Check's own one-line reason
//   check.text     all of it as one line of plain text (the follow-up CSVs)
// Cross-sell items aren't about a policy, so they're never linked. Pure functions, no I/O, no Node modules
// (Roost's phone builds run this file in the browser).

const round2 = n => { const x = n * 100, f = x - Math.floor(x); return (Math.abs(f - 0.5) < 1e-3 ? Math.round(+x.toPrecision(15)) : Math.round(x)) / 100 + 0; };   // to the cent: half a cent rounds up (2.135 too, which a double holds as 2.13499...), never -0
const CHECK_LABEL = { missed: 'Missed', short: 'Paid less', rate: 'Rate cut', not_started: 'Not started' };
const key = (client, policy) => String(client || '').toUpperCase().replace(/[^A-Z0-9]/g, '') + '|' + String(policy || '').trim();

// client|policy -> { item, carrier row } for every policy Carrier Check lists.
function indexCarrierCheck(carrierCheck) {
  const idx = new Map();
  for (const c of ((carrierCheck && carrierCheck.carriers) || []))
    for (const it of (c.items || [])) if (it && it.policy) idx.set(key(it.client, it.policy), { it, c });
  return idx;
}

// What a follow-up should say about Carrier Check, or null.
function checkNote(fu, idx) {
  if (!fu || fu.kind === 'cross_sell' || !fu.policy) return null;
  const hit = idx.get(key(fu.client, fu.policy)); if (!hit) return null;
  const { it, c } = hit, batch = !!c.batch;
  const gap = round2(Number(it.gap) || 0);
  const note = { kind: it.kind, label: CHECK_LABEL[it.kind] || it.kind, carrier: it.carrier || c.carrier || '', gap,
    ask: it.kind === 'missed' || batch ? 'carrier' : 'review', batch, why: String(it.why || '') };
  note.text = checkText(note);
  return note;
}

// The note as one line of plain text (the follow-up CSVs; the apps render their own markup from the fields).
const money = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function checkText(note) {
  if (!note) return '';
  const c = note.carrier || 'the carrier';
  if (note.ask === 'carrier')
    return `Carrier Check: ${note.label}. ` + (note.gap > 0 ? `${money(note.gap)} that should have come in. ` : '')
      + (note.batch ? `${c} missed most of its policies at once: likely a late carrier payment.` : `It may be ${c}'s late payment, not the client leaving.`)
      + ` Check with ${c} first.`;
  return `Carrier Check: ${note.label}. ${note.why}`.trim();
}

function linkCarrierCheck(items, carrierCheck) {
  const idx = indexCarrierCheck(carrierCheck);
  let n = 0;
  for (const fu of (items || [])) {
    const note = idx.size ? checkNote(fu, idx) : null;
    if (note) { fu.check = note; n++; } else if (fu && fu.check) delete fu.check;
  }
  return n;
}

module.exports = { linkCarrierCheck, checkNote, checkText, indexCarrierCheck, CHECK_LABEL };
