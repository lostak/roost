'use strict';
// ---- Your book, month by month --------------------------------------------------------------------------------------------
// How many policies and clients were with you at the end of each month, how many policies joined and how many left. The statements say when a
// policy was first paid and when it last was, so each day's book can be worked out again; the newest day is the book as it is now,
// the same figure as on Clients. Between two month ends: what was there, plus what joined, less what left, is what is there. Exactly.
//
// Counted as an active policy is today (clients.js): once its residual has begun, as long after the sale as its line usually takes,
// until its last one, or until its commission was taken back. A Medicare Advantage or Part D plan counts from its sale on, as its residual waits for the January after its
// first year. One that a carrier pays nothing for any more, but the client kept, still counts.
// The same file in Roost and HiStak. Pure functions, no I/O, no Node modules (Roost's phone builds run this file in the browser).

const DAY = 864e5, MOST = 120;   // ten years of months
const ms = d => Date.parse(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10), p2 = n => String(n).padStart(2, '0');
const DATE_RE = /^\d{4}-\d\d-\d\d$/;
const live = x => x.status === 'Yes' || !!x.unpaid;
const medicare = x => x.family === 'Medicare Advantage' || x.family === 'Part D (PDP)';
const monthEnd = (y, m) => iso(Date.UTC(y, m, 0));

/** The day it ended: taken back, else its last residual; a Medicare plan that never paid one, the January its residual was due. */
const ended = x => x.gone || x.last_residual || (medicare(x) && x.first_written ? `${+x.first_written.slice(0, 4) + (x.first_written.slice(5) >= '10-15' ? 2 : 1)}-01-31` : '');
/** Was this policy in the book on that day? lag: days from the sale to the first residual, by line. */
function active(x, d, lag) {
  if (x.first_written && x.first_written > d) return false;   // none: sold before the first statement
  if (!live(x) && !(x.status === 'No' && ended(x) > d)) return false;
  return !x.first_written || medicare(x) || ms(x.first_written) + ((lag && lag[x.family]) || 30) * DAY <= ms(d);
}

/**
 * pols: every policy { client, carrier, family, status, unpaid, first_written, last_residual, gone, moved, from, year }. gone: the day its commission was
 * taken back; moved: the client has another plan with you in its place; from: its first residual; year: what it pays a
 * year. opts.pays: what the whole book pays a year by the statements up to a day, as the other pages say it. opts.first, opts.last: the first and newest statement;
 * opts.lag: days to the first residual, by line.
 * -> { months: [{ ym, to, policies, clients, joined, lost, moved, pays }], year, lines, carriers }, oldest first: joined, lost and moved since the month
 * end before; pays: residual a year from what was in force. lines, carriers: the same for each line of business and carrier, one number a month: { name: { p: policies, c: clients,
 * j: joined, l: lost, m: moved, y: pays } }, the largest first. year: the last twelve months together, { from, policies, clients, was, had, joined, lost, moved }: now, and as it was then
 * (was policies, had clients); null before there are thirteen month ends.
 */
function build(pols, opts) {
  const o = opts || {}, out = { months: [], year: null, lines: {}, carriers: {} }; if (!DATE_RE.test(o.first || '') || !DATE_RE.test(o.last || '') || o.first > o.last) return out;
  const P = (pols || []).filter(x => x && x.client), days = [];
  for (let y = +o.first.slice(0, 4), m = +o.first.slice(5, 7); ;) { const e = monthEnd(y, m); days.push(e < o.last ? e : o.last); if (e >= o.last) break; if (++m > 12) { m = 1; y++; } }
  const span = days.slice(-MOST - 1), by = { lines: new Map(), carriers: new Map() }; let was = null;
  const of = (m, name) => { let x = m.get(name); if (!x) { x = { p: [], c: [], j: [], l: [], m: [], y: [] }; for (const k in x) x[k] = span.map(() => 0); m.set(name, x); } return x; };
  span.forEach((d, at) => {
    const on = P.map(x => (d >= o.last ? live(x) : active(x, d, o.lag))), r = { ym: d.slice(0, 7), to: d, policies: 0, clients: 0, joined: 0, lost: 0, moved: 0, pays: 0 }, who = new Set(), seen = new Set();
    on.forEach((v, i) => { const x = P[i], g = [of(by.lines, x.family || 'Other'), of(by.carriers, x.carrier || 'Other')];
      const y = v && x.year > 0 && !(x.from > d) ? x.year : 0; r.pays += y; g[0].y[at] += y; g[1].y[at] += y;
      if (v) { r.policies++; who.add(x.client); g.forEach((z, q) => { z.p[at]++; const id = q + '|' + (q ? x.carrier : x.family) + '|' + x.client; if (!seen.has(id)) { seen.add(id); z.c[at]++; } }); }
      if (was && v !== was[i]) { const how = v ? 'joined' : x.moved ? 'moved' : 'lost'; r[how]++; for (const z of g) z[how[0]][at]++; } });
    r.clients = who.size; out.months.push(r); was = on;
  });
  // the whole by the statements of the time; each line and carrier its part of it
  out.months.forEach((r, i) => { const sum = r.pays, all = typeof o.pays === 'function' ? Math.max(0, Math.round(o.pays(r.to) || 0)) : Math.round(sum); r.pays = all; for (const k in by) for (const x of by[k].values()) x.y[i] = sum > 0 ? Math.round(x.y[i] / sum * all) : 0; });
  for (const k in by) out[k] = Object.fromEntries([...by[k]].filter(([, x]) => x.p.some(Boolean)).sort((a, b) => b[1].p[b[1].p.length - 1] - a[1].p[a[1].p.length - 1] || (a[0] < b[0] ? -1 : 1)));
  const M = out.months, n = M.length; if (n > 12) { const A = M[n - 13], B = M[n - 1], add = k => M.slice(-12).reduce((t, r) => t + r[k], 0);
    out.year = { from: A.to, policies: B.policies, clients: B.clients, was: A.policies, had: A.clients, joined: add('joined'), lost: add('lost'), moved: add('moved') }; }
  return out;
}

// What is usual across the country: of a hundred people, how many leave in a year, as far as somebody has counted it and published it.
// same: a move to another plan of the same company counts as leaving; dead: so does a death. Looked up Jan 2, 2027.
const USUAL = {
  'Medicare Advantage': { rate: 13.2, same: false, dead: false, what: 'left the company’s Medicare Advantage contract within a year', who: 'JAMA Health Forum, people not on Medicaid, 2011 to 2020', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10457718' },
  'Med Supp': { rate: 11, same: false, dead: true, what: 'of supplement policies ended in a year, deaths counted', who: 'Gen Re survey of the companies, 2024; from 4% to 21% between them', url: 'https://www.genre.com/content/dam/generalreinsuranceprogram/documents/surveylhmedsupp25-en.pdf' },
  'Part D (PDP)': { rate: 21, same: true, dead: false, what: 'changed their drug plan at open enrollment', who: 'KFF, people without Extra Help, for 2020', url: 'https://www.kff.org/medicare/issue-brief/medicare-beneficiaries-rarely-change-their-coverage-during-open-enrollment/' },
};
const FEW = 10;   // fewer policies than this say nothing about a rate
/**
 * Your clients next to the country: of the policies in the book a year before the newest statement, how many have left since. pols: as for
 * build, and into: the carrier of the plan that took its place, passed: the client died. -> [{ line, had, left, rate, usual, how, what, who, url }] with rates in %,
 * how: "better", "same" (chance alone makes this much of a difference), "worse" or "few". [] with less than a year of statements.
 */
function usual(pols, opts) {
  const o = opts || {}; if (!DATE_RE.test(o.first || '') || !DATE_RE.test(o.last || '')) return [];
  const then = `${+o.last.slice(0, 4) - 1}${o.last.slice(4) === '-02-29' ? '-02-28' : o.last.slice(4)}`; if (then < o.first) return [];
  return Object.entries(USUAL).map(([line, u]) => {
    const was = (pols || []).filter(x => x && x.client && x.family === line && active(x, then, o.lag)), left = was.filter(x => !live(x) && !(x.passed && !u.dead) && !(x.moved && x.into === x.carrier && !u.same)).length;
    const rate = was.length ? left / was.length * 100 : 0, by = 1.28 * Math.sqrt(u.rate * (100 - u.rate) / (was.length || 1));
    return { line, had: was.length, left, rate: Math.round(rate), usual: u.rate, how: was.length < FEW ? 'few' : Math.abs(rate - u.rate) <= by ? 'same' : rate < u.rate ? 'better' : 'worse', what: u.what, who: u.who, url: u.url };
  }).filter(r => r.had > 0);
}

const api = { build, active, usual, USUAL, FEW, MOST };
if (typeof module !== 'undefined') module.exports = api;
