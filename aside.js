'use strict';
// Statements taken out by hand: added by mistake, or the same one twice. No figure counts them, the PDF stays where it
// is, and they can be put back. What was taken out is kept in the settings (`set_aside`): the statement's file, date,
// pay and holder, and how many statements said the same when it was taken out. The same file in Roost and HiStak.
const MAX = 500;
const cents = n => Math.round((Number(n) || 0) * 100);
const same = (r, e) => (r.date || null) === (e.date || null) && cents(r.pay_period_net) === cents(e.net) && (r.holder || null) === (e.holder || null);
const list = config => (Array.isArray(config && config.set_aside) ? config.set_aside : []).filter(e => e && typeof e === 'object' && e.file);

// Which record an entry stands for. A file that was renamed since is still found by its date, pay and holder; but when
// the copy that was taken out is gone from the folder, the one that is left counts (`of` says how many there were).
function find(records, e, taken) {
  const free = records.filter(r => !taken.has(r)), twins = free.filter(r => same(r, e));
  if (twins.length) return twins.length + [...taken].filter(r => same(r, e)).length < (e.of || 1) ? null : twins.find(r => r.file === e.file) || twins[twins.length - 1];
  return free.find(r => r.file === e.file && (r.date || null) === (e.date || null)) || null;   // read again by a newer version, with other figures
}

// The statements that count, and the ones taken out (newest first).
function split(records, config) {
  const taken = new Set();
  for (const e of list(config)) { const r = find(records, e, taken); if (r) taken.add(r); }
  if (!taken.size) return { kept: records, out: [] };
  return { kept: records.filter(r => !taken.has(r)), out: [...taken].sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1)) };
}
const say = r => ({ file: r.file, date: r.date || null, net: cents(r.pay_period_net) / 100, holder: r.holder || null, ...(r.sheet ? { sheet: r.sheet } : {}) });

// Was this very statement taken out? Said when somebody uploads it again.
const holds = (config, r) => list(config).some(e => same(r, e));

// Take one out, or put it back: the new list for the settings, or null when it is no statement on file.
function change(records, config, o) {
  const old = list(config), e = { file: String((o && o.file) || '').slice(0, 300), date: /^\d{4}-\d{2}-\d{2}$/.test(o && o.date) ? o.date : null, net: cents(o && o.net) / 100, holder: o && o.holder ? String(o.holder).slice(0, 200) : null };
  const is = r => r.file === e.file && same(r, e), taken = new Set(), kept = [];
  if (o && o.back) {
    let done = false;
    for (const x of old) { const r = find(records, x, taken); if (r) taken.add(r); if (!done && r && is(r)) { done = true; continue; } kept.push(x); }
    return done ? kept : null;
  }
  const { kept: counted } = split(records, config);
  if (!e.file || old.length >= MAX || !counted.some(is)) return null;
  return old.concat({ ...e, of: records.filter(r => same(r, e)).length });
}
module.exports = { split, change, holds, say, MAX };
