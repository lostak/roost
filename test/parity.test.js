'use strict';
// Roost <-> HiStak parity golden. Roost and HiStak keep feature parity, and many modules are the very same file in
// both (SHARED below). This test, and its golden (test/fixtures/parity-golden.json), are byte-identical in the two
// repos, so a change to a shared module (or to the money math in aggregate.js) made in one repo shows up as a
// failing golden in the other until it's ported:
//   - sources: the SHA-256 of every shared file (line endings normalized), so a shared file can't drift unnoticed;
//   - sections: every section of the summary built from the synthetic demo book (Roost docs/demo-data.js = HiStak
//     test/fixtures/demo-book.js, with its referral, dispute, ready, T65, review, plan, prospect, lapse, keep-in-touch and application state) at a
//     fixed clock (2026-12-01 15:00 UTC), as a digest plus its key figures (readable money numbers);
//   - modules: aggregate.js productFamily on a table of product names, the parser on the four synthetic statement
//     PDFs (test/fixtures/statements.js), and the shared helpers (zip, xlsx, data-cache keys);
//   - the test ledger: every test/*.test.js in either repo is shared, adapted, or one-sided with its reason (below).
// When a test here fails after a change you meant to make:
//   1. make the same change in the other repo (copy the shared file over, or port the aggregate.js change);
//   2. run `node test/parity.test.js --update` in one repo, review `git diff test/fixtures/parity-golden.json`;
//   3. copy test/fixtures/parity-golden.json to the other repo unchanged; its parity test must pass there too.
// On a failure the actual output is written to the temp folder (the path is printed) for a diff.
// Synthetic data only, offline, zero dependencies. Run: node test/parity.test.js [--update]
process.env.TZ = 'UTC';
const RealDate = Date;
const FIXED = RealDate.parse('2026-12-01T15:00:00Z');
class FixedDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(FIXED); }
  static now() { return FIXED; }
}
globalThis.Date = FixedDate;

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const GOLDEN = path.join(__dirname, 'fixtures', 'parity-golden.json');
const UPDATE = process.argv.includes('--update');

// The files that are the very same in Roost and HiStak.
const SHARED = ['cbwatch.js', 'datacache.js', 'disputes.js', 'fucheck.js', 'lapses.js', 'paycal.js', 'pdftext.js', 'plan.js',
  'prospects.js', 'cmsmax.js', 'rates.js', 'trueups.js', 'ready.js', 'referrals.js', 'reviews.js', 'safestore.js', 'scorecard.js', 'seasons.js', 'switches.js', 't65.js', 'touch.js', 'apps.js', 'agenda.js', 'todos.js', 'card.js', 'costs.js', 'receipts.js', 'receiptread.js', 'bankread.js', 'leadread.js', 'sheetread.js', 'soa.js', 'newclients.js', 'lists.js',
  'xlsxlite.js', 'ziplite.js', 'hotkeys.js', 'askbook.js', 'quickadd.js', 'theirtime.js', 'happened.js', 'lite.js', 'fresh.js', 'steady.js', 'samplebook.js', 'aside.js', 'annuity.js', 'paidtwice.js', 'growth.js', 'sameperson.js', 'rhythm.js', 'firstyear.js', 'nopay.js', 'contract.js', 'premiums.js', 'keep.js', 'mednum.js', 'test/aside.test.js', 'bringback.js', 'test/bringback.test.js', 'test/sample.test.js', 'test/smallbook.test.js', 'test/fresh.test.js', 'test/otherdevice.test.js', 'test/steady.test.js', 'test/turns.test.js', 'test/lostconsole.test.js', 'test/contacts.test.js', 'test/viewsteps.test.js', 'test/fixtures/realapp.js', 'test/fixtures/papers.js', 'test/datesshown.test.js', 'test/signs.test.js', 'test/lite-mode.test.js', 'test/askbook.test.js', 'test/follow.test.js', 'test/asktwo.test.js', 'test/askmore.test.js', 'test/quickadd.test.js',
  'test/touch.test.js', 'test/callmode.test.js', 'test/phonerows.test.js', 'test/overviewtiles.test.js', 'test/retentiontables.test.js', 'test/navpins.test.js', 'test/saving.test.js', 'test/apps.test.js', 'test/agenda.test.js', 'test/todos.test.js', 'test/calls.test.js', 'test/back.test.js', 'test/yearstory.test.js', 'test/january.test.js', 'test/readable.test.js', 'test/cutlines.test.js', 'test/samefigure.test.js', 'test/homechart.test.js', 'test/pageheads.test.js', 'test/clientpage.test.js', 'test/enrollperiods.test.js', 'test/earlybook.test.js', 'test/goesby.test.js', 'test/mailcards.test.js', 'test/letters.test.js', 'test/near.test.js', 'test/meetsheet.test.js', 'test/handover.test.js', 'test/coverage.test.js', 'test/prodnames.test.js', 'test/spanish.test.js', 'test/range.test.js', 'test/grow.test.js', 'test/answerfirst.test.js', 'test/goalhelp.test.js', 'test/firstweeks.test.js', 'test/tablet.test.js', 'test/smallchange.test.js', 'test/toastover.test.js', 'test/searchwords.test.js', 'test/fittables.test.js', 'test/sideways.test.js', 'test/evenpages.test.js', 'test/paper.test.js', 'test/firstuse.test.js', 'test/ai.test.js', 'test/soa.test.js', 'test/costs.test.js', 'test/sources.test.js', 'test/card.test.js', 'test/costsrepeat.test.js', 'test/receipts.test.js', 'test/receiptread.test.js', 'test/receiptpdf.test.js', 'test/nec1099.test.js', 'test/leadread.test.js', 'test/sheetread.test.js', 'test/paperstatement.test.js', 'test/fixtures/sheet-pages.js', 'test/fixtures/near.js', 'test/leads.test.js', 'test/appts.test.js', 'test/bankread.test.js', 'test/schedulec.test.js', 'test/fixtures/receipt-cases.json', 'test/fixtures/port.js', 'test/fixtures/took.js', 'test/taxes.test.js', 'test/newclients.test.js', 'test/lists.test.js', 'test/plans.test.js', 'test/sameperson.test.js', 'test/nopay.test.js', 'test/zeroplan.test.js', 'test/partback.test.js', 'test/newyear.test.js', 'test/seasonwork.test.js', 'test/seasonask.test.js', 'test/samefigures.test.js', 'test/aboutone.test.js', 'test/shortwords.test.js', 'test/yourstates.test.js', 'test/otherbooks.test.js', 'test/onthispage.test.js', 'test/annuity.test.js', 'test/runningtotals.test.js', 'test/growth.test.js', 'test/hideamounts.test.js', 'test/paidtwice.test.js', 'test/huenames.test.js', 'test/paycheck.test.js', 'test/ownmultiple.test.js', 'test/contract.test.js', 'test/premiums.test.js', 'test/keep.test.js', 'test/mednum.test.js', 'test/rhythm.test.js', 'test/firstyear.test.js', 'test/ownlists.test.js', 'test/ownwords.test.js', 'test/happened.test.js', 'test/passed.test.js', 'test/contactsout.test.js', 'test/ce.test.js', 'test/theirtime.test.js', 'test/placed.test.js', 'test/convtrips.test.js', 'test/news.test.js', 'test/howto.test.js', 'test/booktarget.test.js', 'test/agenda-page.test.js', 'test/lookback.test.js', 'test/money.test.js', 'test/money-edges.test.js', 'test/hotkeys.test.js', 'test/fixtures/row-lists.js', 'test/convention.test.js', 'test/phoneparity.js', 'test/devicewords.mjs', 'test/fixtures/big-book.js', 'test/fixtures/clock-shift.js', 'test/fixtures/statements.js',
  // the feature tests that were already the same file in both repos (parity re-check, Dec 20 2026): pinned so they can't drift
  'test/cbwatch.test.js', 'test/datacache.test.js', 'test/disputes.test.js', 'test/lapses.test.js', 'test/paycal.test.js', 'test/perf.test.js', 'test/plan.test.js',
  'test/prospects.test.js', 'test/rates.test.js', 'test/cmsmax.test.js', 'test/trueups.test.js', 'test/booklist.test.js', 'test/putaway.test.js', 'test/ready.test.js', 'test/referrals.test.js', 'test/reviews.test.js', 'test/safestore.test.js', 'test/scorecard.test.js', 'test/switches.test.js',
  'test/t65.test.js', 'test/year-turn.test.js', 'test/known-future.test.js', 'test/parity.test.js', 'test/fixtures/localhttp.js', 'test/localhttp.test.js'];

// The test ledger: every test/*.test.js in either repo, sorted into one of four lists, so a test added to one repo only
// fails here until it is ported (then it moves to SHARED or ADAPTED) or written down as one-sided, with the reason.
// "port:" marks the missing half of a feature, queued as its own night-shift item.
// Same name in both repos, adapted to each backend (Roost: index.html + local server; HiStak: app.js + accounts):
const ADAPTED = ['aggregate', 'data-cache-server', 'export-zip', 'followups', 'keys', 'layout', 'monthchanges', 'perf-ui', 'quality', 'rows', 'seasons', 'smoke', 'sweep', 'taxquarters', 'tracked-files', 'ui-wiring', 'yearend'];
const ROOST_ONLY = {
  'android-config': 'Roost for Android: the page is kept when the phone changes (screen, keyboard, network)',
  'android-tailscale': 'Roost for Android: the Tailscale link to the desktop',
  'corpus': "the agent's own Statements folder on their computer (HiStak has none)",
  'desktop-deps': 'Roost for Windows', 'desktop-lite': 'Roost for Windows', 'desktop-package': 'Roost for Windows',
  'desktop-rescue': 'Roost for Windows', 'desktop-care': 'Roost for Windows', 'desktop-selfupdate': 'Roost for Windows',
  'localguard': 'the local server guard (HiStak: reqguard.js / headers.js, test/hardening.test.js)',
  'parser': 'the parser (HiStak: test/parser-golden.test.js, test/parser-quality.test.js)',
  'phone-app': 'Roost for Android (HiStak on a phone: test/phone-parity.test.js; both run test/phoneparity.js)',
  'phone-sync': 'desktop <-> phone sync over the tailnet',
  'phonesync-host': "the desktop's always-on phone-sync copy of Roost, and how it updates itself",
  'secrets': 'private settings in .env on this computer',
  'settingsfile': 'config.json on this computer: daily copies, and what to do when it is damaged (HiStak keeps settings in its database: test/dailycopy.test.js)',
  'tailnet': 'desktop <-> phone sync over the tailnet',
  'settingsmerge': 'desktop <-> phone sync: two copies of the settings put together (HiStak has one, on its server)',
  'phone-twoway': 'desktop <-> phone sync over the tailnet, both ways',
  'vendor': 'Chart.js and the fonts vendored for the local page and the phone builds (HiStak: SRI in test/hardening.test.js)',
};
const HISTAK_ONLY = {
  readersday: 'the hosted server may run in another time zone than the reader; Roost runs on your own machine',
  push: 'a to-do said with the app closed: HiStak\'s server sends it to the browser; in Roost the phone does it (Reminders.kt, the phone check)',
  'signin-guard': 'accounts',
  'accounts-2fa': 'accounts', 'agency-accounts': 'accounts', 'session-idle': 'accounts', 'session-revoke': 'accounts',
  'hardening': 'hosted server security', 'security-headers': 'hosted server security', 'upload-limits': 'hosted server security',
  'csp-styles': "the hosted CSP (no inline styles)", 'ui-actions': "the hosted CSP's run-time styles",
  'logging': 'hosted server logs', 'settings-input': 'account settings over HTTP',
  'storage-datarights': 'tenant storage and data rights', 'tenant-isolation': 'tenant storage and data rights',
  'homeapp': 'the dashboard on a phone\'s home screen from the browser (Roost has its own Android and Windows apps)',
  'squeeze': 'what the hosted server sends to a phone, compressed (Roost\'s page sits on the device)',
  'backup': 'hosted backups (backup.js: database snapshot, encrypted PDFs, storage key; Roost keeps its data on the agent\'s own computer)',
  'dailycopy': 'the daily copy of the hosted database, and starting from it when the database is damaged (Roost: test/settingsfile.test.js)',
  'onboarding': 'getting started, built per account (Roost: aggregate.js onboardingState)',
  'parser-golden': 'the parser (Roost: test/parser.test.js)', 'parser-quality': 'the parser (Roost: test/parser.test.js)',
  'phone-parity': 'HiStak on a phone (Roost for Android: test/phone-app.test.js; both run test/phoneparity.js)',
};
// Summary sections left out, and why.
const EXCLUDED = {
  generated: 'the time the summary was built',
  onboarding: 'HiStak builds the getting-started checklist per account, outside buildSummary',
};

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function canonical(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
const digest = v => sha(canonical(v)).slice(0, 32);
const plain = v => JSON.parse(JSON.stringify(v));

const actual = { sources: {}, sections: {}, modules: {} };

// ---- sources ----
for (const f of SHARED) actual.sources[f] = sha(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')).slice(0, 32);
// The consistent-row-heights CSS (test/rows.test.js): one block, the same in Roost's index.html and HiStak's app.css.
{
  const page = ['app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).find(t => t.includes('==== consistent row heights: begin'));
  const block = page && (page.match(/\/\* ==== consistent row heights: begin[\s\S]*?consistent row heights: end ==== \*\//) || [])[0];
  if (!block) throw new Error('parity: the consistent-row-heights CSS block is missing');
  actual.sources['row-heights CSS'] = sha(block).slice(0, 32);
}

// A tap shows a cut text in full (phoneparity.js checkNothingLost): one block, the same in Roost's index.html and HiStak's app.js.
{
  const page = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).find(t => t.includes('==== full text on a tap: begin'));
  const block = page && (page.match(/\/\/ ==== full text on a tap: begin[\s\S]*?full text on a tap: end ====/) || [])[0];
  if (!block) throw new Error('parity: the full-text-on-a-tap block is missing');
  actual.sources['full text on a tap'] = sha(block).slice(0, 32);
}

// Tables fit their card (test/fittables.test.js): the code and the CSS, one block each, the same in both apps.
for (const [what, files, re] of [['code', ['app.js', 'index.html'], /\/\/ ==== tables fit their card: begin[\s\S]*?tables fit their card: end ====/], ['CSS', ['app.css', 'index.html'], /\/\* ==== tables fit their card: begin[\s\S]*?tables fit their card: end ==== \*\//]]) {
  const block = files.map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => (fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').match(re) || [])[0]).find(Boolean);
  if (!block) throw new Error(`parity: the tables-fit-their-card ${what} is missing`);
  actual.sources['tables fit their card: ' + what] = sha(block).slice(0, 32);
}

// The lite mode CSS (lite.js, test/lite-mode.test.js): one block, the same in Roost's index.html and HiStak's app.css.
{
  const page = ['app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).find(t => t.includes('==== lite mode: begin'));
  const block = page && (page.match(/\/\* ==== lite mode: begin[\s\S]*?lite mode: end ==== \*\//) || [])[0];
  if (!block) throw new Error('parity: the lite mode CSS block is missing');
  actual.sources['lite mode CSS'] = sha(block).slice(0, 32);
}

// Call mode (test/callmode.test.js): the page block and its styles, the same in Roost's index.html and HiStak's app.js / app.css.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= CALL MODE =================[\s\S]*?\/\/ ================= CALL MODE end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== call mode: begin[\s\S]*?call mode: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the call mode block or its CSS is missing');
  actual.sources['call mode script'] = sha(js).slice(0, 32);
  actual.sources['call mode CSS'] = sha(css).slice(0, 32);
}

// What time it is where a client lives (test/theirtime.test.js): the page block, the same in both.
{
  const files = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ===== THEIR TIME =====[\s\S]*?\/\/ ===== THEIR TIME end =====/) || [])[0]).find(Boolean); if (!js) throw new Error('parity: the block THEIR TIME is missing');
  actual.sources['their time script'] = sha(js).slice(0, 32);
}

// When something happens to a client (test/happened.test.js): the page block and its look, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')), find = re => files.map(t => (t.match(re) || [])[0]).find(Boolean);
  const js = find(/\/\/ ===== SOMETHING HAPPENED =====[\s\S]*?\/\/ ===== SOMETHING HAPPENED end =====/), css = find(/\/\* ==== something happened: begin[\s\S]*?==== something happened: end ==== \*\//); if (!js || !css) throw new Error('parity: the block SOMETHING HAPPENED is missing');
  actual.sources['something happened script'] = sha(js).slice(0, 32); actual.sources['something happened CSS'] = sha(css).slice(0, 32);
}

// Continuing education on Ready to sell (test/ce.test.js): the page block, the same in both.
{
  const files = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ---- continuing education: [\s\S]*?(?=\/\/ The form for a license)/) || [])[0]).find(Boolean); if (!js) throw new Error('parity: the block for continuing education is missing');
  actual.sources['continuing education script'] = sha(js).slice(0, 32);
}

// Clients into the phone's own contacts (test/contactsout.test.js): the page block, the same in both.
{
  const files = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ---- the other way round: clients into the phone's own contacts[\s\S]*?(?=function tcClosePaste)/) || [])[0]).find(Boolean); if (!js) throw new Error('parity: the block for clients into contacts is missing');
  actual.sources['contacts out script'] = sha(js).slice(0, 32);
}

// To-dos (test/todos.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= TO-DOS =================[\s\S]*?\/\/ ================= TO-DOS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== to-dos: begin[\s\S]*?to-dos: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the to-dos block or its CSS is missing');
  actual.sources['to-dos script'] = sha(js).slice(0, 32);
  actual.sources['to-dos CSS'] = sha(css).slice(0, 32);
}

// Home's residual chart (test/homechart.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= HOME CHART =================[\s\S]*?\/\/ ================= HOME CHART end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== home chart: begin[\s\S]*?home chart: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the home chart block or its CSS is missing');
  actual.sources['home chart script'] = sha(js).slice(0, 32);
  actual.sources['home chart CSS'] = sha(css).slice(0, 32);
}

// A client's page: what is coming up, its actions, its history (test/clientpage.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= CLIENT PAGE =================[\s\S]*?\/\/ ================= CLIENT PAGE end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== client page: begin[\s\S]*?client page: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the client page block or its CSS is missing');
  actual.sources['client page script'] = sha(js).slice(0, 32);
  actual.sources['client page CSS'] = sha(css).slice(0, 32);
}

// Enrollment periods (test/enrollperiods.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= ENROLLMENT PERIODS =================[\s\S]*?\/\/ ================= ENROLLMENT PERIODS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== enrollment periods: begin[\s\S]*?enrollment periods: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the enrollment periods block or its CSS is missing');
  actual.sources['enrollment periods script'] = sha(js).slice(0, 32);
  actual.sources['enrollment periods CSS'] = sha(css).slice(0, 32);
}

// The phone's top bar and the line each page opens with (test/pageheads.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= TOP BAR AND PAGE HEADS =================[\s\S]*?\/\/ ================= TOP BAR AND PAGE HEADS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== top bar and page heads: begin[\s\S]*?top bar and page heads: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the page heads block or its CSS is missing');
  actual.sources['page heads script'] = sha(js).slice(0, 32);
  actual.sources['page heads CSS'] = sha(css).slice(0, 32);
}

// Amounts out of sight (test/hideamounts.test.js) and the book month by month (test/growth.test.js): the page blocks and their styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')), find = re => files.map(t => (t.match(re) || [])[0]).find(Boolean);
  const js = find(/\/\/ =+ AMOUNTS OUT OF SIGHT =+\n[\s\S]*?\/\/ =+ AMOUNTS OUT OF SIGHT end =+/), css = find(/\/\* ==== amounts out of sight: begin[\s\S]*?amounts out of sight: end ==== \*\//), land = find(/\/\/ =+ NEXT TO THE COUNTRY =+\n[\s\S]*?\/\/ =+ NEXT TO THE COUNTRY end =+/), mult = find(/\/\/ =+ YOUR OWN MULTIPLE =+\n[\s\S]*?\/\/ =+ YOUR OWN MULTIPLE end =+/), landCss = find(/\/\* ==== next to the country: begin[\s\S]*?next to the country: end ==== \*\//), book = find(/\/\/ =+ YOUR BOOK, MONTH BY MONTH =+\n[\s\S]*?\/\/ =+ YOUR BOOK, MONTH BY MONTH end =+/);
  if (!js || !css || !book || !land || !landCss || !mult) throw new Error('parity: amounts out of sight, or the book month by month, is missing');
  const pm = find(/\/\/ =+ ON THIS PAGE =+\n[\s\S]*?\/\/ =+ ON THIS PAGE end =+/), pmCss = find(/\/\* ==== on this page: begin[\s\S]*?on this page: end ==== \*\//); if (!pm || !pmCss) throw new Error('parity: on this page is missing'); actual.sources['on this page script'] = sha(pm).slice(0, 32); actual.sources['on this page CSS'] = sha(pmCss).slice(0, 32);
  actual.sources['your own multiple script'] = sha(mult).slice(0, 32);
  { const ls = find(/\/\/ ---- YOUR STATES:[\s\S]*?\/\/ ---- end YOUR STATES ----/), lsCss = find(/\/\* ==== your states: begin[\s\S]*?your states: end ==== \*\//); if (!ls || !lsCss) throw new Error('parity: your states is missing'); actual.sources['your states script'] = sha(ls).slice(0, 32); actual.sources['your states CSS'] = sha(lsCss).slice(0, 32); }
  { const sw = find(/\/\/ =+ WHAT A SEASON TOOK =+\n[\s\S]*?\/\/ =+ WHAT A SEASON TOOK end =+/), swCss = find(/\/\* ==== what a season took: begin[\s\S]*?what a season took: end ==== \*\//); if (!sw || !swCss) throw new Error('parity: what a season took is missing'); actual.sources['what a season took script'] = sha(sw).slice(0, 32); actual.sources['what a season took CSS'] = sha(swCss).slice(0, 32); }
  actual.sources['next to the country script'] = sha(land).slice(0, 32); actual.sources['next to the country CSS'] = sha(landCss).slice(0, 32);
  actual.sources['amounts out of sight script'] = sha(js).slice(0, 32); actual.sources['amounts out of sight CSS'] = sha(css).slice(0, 32); actual.sources['book month by month script'] = sha(book).slice(0, 32);
}

// The days the graphs cover (test/range.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= TIME RANGE =================[\s\S]*?\/\/ ================= TIME RANGE end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== time range: begin[\s\S]*?time range: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the time range block or its CSS is missing');
  actual.sources['time range script'] = sha(js).slice(0, 32);
  const rt = [files.map(t => (t.match(/\/\/ =+ RETENTION TABLES =+[\s\S]*?\/\/ =+ RETENTION TABLES end =+/) || [])[0]).find(Boolean), files.map(t => (t.match(/\/\* ==== retention tables: begin[\s\S]*?retention tables: end ==== \*\//) || [])[0]).find(Boolean)]; if (!rt[0] || !rt[1]) throw new Error('parity: the retention tables are missing'); actual.sources['retention tables'] = sha(rt.join('')).slice(0, 32);
  const tiles = files.map(t => (t.match(/\/\/ ================= OVERVIEW TILES =================[\s\S]*?\/\/ ================= OVERVIEW TILES end =================/) || [])[0]).find(Boolean); if (!tiles) throw new Error('parity: the overview tiles are missing'); actual.sources['overview tiles'] = sha(tiles).slice(0, 32);
  actual.sources['time range CSS'] = sha(css).slice(0, 32);
}

// What is worth doing next, in dollars (test/grow.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= GROW IN DOLLARS =================[\s\S]*?\/\/ ================= GROW IN DOLLARS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== grow in dollars: begin[\s\S]*?grow in dollars: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the grow in dollars block or its CSS is missing');
  actual.sources['grow in dollars script'] = sha(js).slice(0, 32);
  actual.sources['grow in dollars CSS'] = sha(css).slice(0, 32);
}

// How the graphs behave: one switch, one scale, quick to settle (test/range.test.js): the page block, the same in both.
{
  const js = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).map(t => (t.match(/\/\/ ================= GRAPH MANNERS =================[\s\S]*?\/\/ ================= GRAPH MANNERS end =================/) || [])[0]).find(Boolean);
  if (!js) throw new Error('parity: the graph manners block is missing');
  actual.sources['graph manners script'] = sha(js).slice(0, 32);
}

// A goal in one tap and what it takes (test/goalhelp.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= GOAL HELP =================[\s\S]*?\/\/ ================= GOAL HELP end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== goal help: begin[\s\S]*?goal help: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the goal help block or its CSS is missing');
  actual.sources['goal help script'] = sha(js).slice(0, 32);
  actual.sources['goal help CSS'] = sha(css).slice(0, 32);
}

// A company's own commission list (test/sheetread.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= COMPANY LISTS =================[\s\S]*?\/\/ ================= COMPANY LISTS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== company lists: begin[\s\S]*?company lists: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the company lists block or its CSS is missing');
  actual.sources['company lists script'] = sha(js).slice(0, 32);
  actual.sources['company lists CSS'] = sha(css).slice(0, 32);
}

// Drives and costs (test/costs.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= DRIVES AND COSTS =================[\s\S]*?\/\/ ================= DRIVES AND COSTS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== drives and costs: begin[\s\S]*?drives and costs: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the drives and costs block or its CSS is missing');
  actual.sources['drives and costs script'] = sha(js).slice(0, 32);
  actual.sources['drives and costs CSS'] = sha(css).slice(0, 32);
}

// Leads read into Prospects (test/leads.test.js): the page block, its styles and its card, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ ================= LEADS =================[\s\S]*?\/\/ ================= LEADS end =================/], ['CSS', /\/\* ==== leads: begin[\s\S]*?leads: end ==== \*\//],
    ['card', /<div class="card chart-card" id="pqLeadCard" hidden>[\s\S]*?id="ldAdd"[^\n]*/]]) {
    const t = files.map(f => (f.match(re) || [])[0]).find(Boolean);
    if (!t) throw new Error('parity: the leads ' + what + ' is missing');
    actual.sources['leads ' + what] = sha(t).slice(0, 32);
  }
}

// The tax figures of each year and the tax worked out from them (test/taxes.test.js).
{
  const js = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => (fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').match(/\/\/ =+ TAX FIGURES =+\n[\s\S]*?\/\/ =+ TAX FIGURES end =+/) || [])[0]).find(Boolean);
  if (!js) throw new Error('parity: the tax figures block is missing');
  actual.sources['tax figures script'] = sha(js).slice(0, 32);
}

// Money put into a retirement plan (test/putaway.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ =+ PUT MONEY AWAY =+\n[\s\S]*?\/\/ =+ PUT MONEY AWAY end =+/], ['CSS', /\/\* ==== put money away: begin[\s\S]*?away: end ==== \*\//]]) {
    const t = files.map(f => (re.exec(f) || [])[0]).find(Boolean); if (!t) throw new Error(`parity: the put-money-away ${what} is missing`);
    actual.sources['put money away ' + what] = sha(t).slice(0, 32);
  }
}

// A carrier's own list of clients (test/booklist.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ ================= BOOK AGAINST A CARRIER'S LIST =================[\s\S]*?\/\/ ================= BOOK AGAINST A CARRIER'S LIST end =================/],
    ['CSS', /\/\* ==== book against a carrier's list: begin[\s\S]*?list: end ==== \*\//]]) {
    const t = files.map(f => (f.match(re) || [])[0]).find(Boolean);
    if (!t) throw new Error("parity: the carrier's list " + what + ' is missing');
    actual.sources["carrier's list " + what] = sha(t).slice(0, 32);
  }
}
// True-ups (test/trueups.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ ================= TRUE-UPS =================[\s\S]*?\/\/ ================= TRUE-UPS end =================/],
    ['CSS', /\/\* ==== true-ups: begin[\s\S]*?true-ups: end ==== \*\//]]) {
    const t = files.map(f => (f.match(re) || [])[0]).find(Boolean);
    if (!t) throw new Error('parity: the true-ups ' + what + ' is missing');
    actual.sources['true-ups ' + what] = sha(t).slice(0, 32);
  }
}
// Scope of Appointment (test/soa.test.js): the page block, its styles and its view, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ ================= SCOPE OF APPOINTMENT =================[\s\S]*?\/\/ ================= SCOPE OF APPOINTMENT end =================/],
    ['CSS', /\/\* ==== scope of appointment: begin[\s\S]*?scope of appointment: end ==== \*\//], ['view', /<section class="view" id="view-soa">[\s\S]*?<\/section>/]]) {
    const t = files.map(f => (f.match(re) || [])[0]).find(Boolean);
    if (!t) throw new Error('parity: the scope of appointment ' + what + ' is missing');
    actual.sources['scope of appointment ' + what] = sha(t).slice(0, 32);
  }
}
// New clients (test/newclients.test.js): the page block, its styles and its view, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ ================= NEW CLIENTS =================[\s\S]*?\/\/ ================= NEW CLIENTS end =================/],
    ['CSS', /\/\* ==== new clients: begin[\s\S]*?new clients: end ==== \*\//], ['view', /<section class="view" id="view-newclients">[\s\S]*?<\/section>/]]) {
    const t = files.map(f => (f.match(re) || [])[0]).find(Boolean);
    if (!t) throw new Error('parity: the new clients ' + what + ' is missing');
    actual.sources['new clients ' + what] = sha(t).slice(0, 32);
  }
}
// Call lists (test/lists.test.js): the page block, its styles and its view, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [what, re] of [['script', /\/\/ ================= CALL LISTS =================[\s\S]*?\/\/ ================= CALL LISTS end =================/],
    ['CSS', /\/\* ==== call lists: begin[\s\S]*?call lists: end ==== \*\//], ['view', /<section class="view" id="view-lists">[\s\S]*?<\/section>/]]) {
    const t = files.map(f => (f.match(re) || [])[0]).find(Boolean);
    if (!t) throw new Error('parity: the call lists ' + what + ' is missing');
    actual.sources['call lists ' + what] = sha(t).slice(0, 32);
  }
}

// Medicare pay against the most CMS allows (test/cmsmax.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= MOST CMS ALLOWS =================[\s\S]*?\/\/ ================= MOST CMS ALLOWS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== most cms allows: begin[\s\S]*?most cms allows: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the most CMS allows block or its CSS is missing');
  actual.sources['most CMS allows script'] = sha(js).slice(0, 32);
  actual.sources['most CMS allows CSS'] = sha(css).slice(0, 32);
}

// Kept on a device only until it's saved, and Taxes' own figures (test/otherdevice.test.js): the page block and its styles.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ==== kept until saved: begin[\s\S]*?\/\/ ==== kept until saved: end ====/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== kept until saved: begin[\s\S]*?kept until saved: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the kept until saved block or its CSS is missing');
  actual.sources['kept until saved script'] = sha(js).slice(0, 32);
  actual.sources['kept until saved CSS'] = sha(css).slice(0, 32);
  const bar = files.map(t => (t.match(/\/\* ==== steady: begin[\s\S]*?steady: end ==== \*\//) || [])[0]).find(Boolean);   // a save waiting for a connection (steady.js)
  if (!bar) throw new Error('parity: the CSS of the waiting line is missing');
  actual.sources['steady CSS'] = sha(bar).slice(0, 32);
}

// Ask your book (test/askbook.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= ASK YOUR BOOK =================[\s\S]*?\/\/ ================= ASK YOUR BOOK end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== ask your book: begin[\s\S]*?ask your book: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the ask your book block or its CSS is missing');
  actual.sources['ask your book script'] = sha(js).slice(0, 32);
  actual.sources['ask your book CSS'] = sha(css).slice(0, 32);
}

// Your statements on the Review page (test/aside.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [name, re] of [['your statements script', /\/\/ ================= YOUR STATEMENTS =================[\s\S]*?\/\/ ================= YOUR STATEMENTS end =================/], ['your statements CSS', /\/\* ==== your statements: begin[\s\S]*?your statements: end ==== \*\//],
    ['your words script', /\/\/ ================= YOUR WORDS =================[\s\S]*?\/\/ ================= YOUR WORDS end =================/], ['your words CSS', /\/\* ==== your words: begin[\s\S]*?your words: end ==== \*\//],
    ['one person script', /\/\/ ================= ONE PERSON =================[\s\S]*?\/\/ ================= ONE PERSON end =================/], ['one person CSS', /\/\* ==== one person: begin[\s\S]*?one person: end ==== \*\//],
    ['book value target script', /function computeGoal\(\)\{[\s\S]*?\n\}\n/],
    ['cash flow script', /\/\/ ================= CASH FLOW =================[\s\S]*?\/\/ ================= CASH FLOW end =================/],
    ['premium placed script', /\/\/ ===== PREMIUM YOU PLACED =====[\s\S]*?\/\/ ===== END PREMIUM YOU PLACED =====/], ['two trips script', /const CONV_WHERE=[\s\S]*?\/\/ ---- convention "what will it take"/],
    ['what is new script', /\/\/ ================= WHAT'S NEW =================[\s\S]*?\/\/ ================= WHAT'S NEW end =================/],
    ['taking turns script', /\/\/ ================= TAKING TURNS =================[\s\S]*?\/\/ ================= TAKING TURNS end =================/],
    ['bring back script', /\/\/ ================= BRING BACK =================[\s\S]*?\/\/ ================= BRING BACK end =================/], ['bring back CSS', /\/\* ==== bring back: begin[\s\S]*?bring back: end ==== \*\//]]) {
    const hit = files.map(t => (t.match(re) || [])[0]).find(Boolean);
    if (!hit) throw new Error(`parity: ${name} is missing`);
    actual.sources[name] = sha(hit).slice(0, 32);
  }
}

// Search's everyday words and how it ranks (test/searchwords.test.js): the same in both.
{
  const js = ['app.js', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  for (const [name, re] of [['search words', /\/\/ ================= SEARCH WORDS =================[\s\S]*?\/\/ ================= SEARCH WORDS end =================/], ['search row', /\nfunction cmdkRowHtml\([\s\S]*?\n\}/], ['search ranking', /\n  const kw=qw\.filter[\s\S]*?\n  return add\.length[^\n]*/]]) {
    const hit = js.map(t => (t.match(re) || [])[0]).find(Boolean);
    if (!hit) throw new Error(`parity: ${name} is missing`);
    actual.sources[name] = sha(hit).slice(0, 32);
  }
}

// Your year's story (test/yearstory.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= YOUR YEAR =================[\s\S]*?\/\/ ================= YOUR YEAR end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== your year: begin[\s\S]*?your year: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the your year block or its CSS is missing');
  actual.sources['your year script'] = sha(js).slice(0, 32);
  actual.sources['your year CSS'] = sha(css).slice(0, 32);
}

// Closing out the year (test/january.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= CLOSE OUT THE YEAR =================[\s\S]*?\/\/ ================= CLOSE OUT THE YEAR end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== close out the year: begin[\s\S]*?close out the year: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the close out the year block or its CSS is missing');
  actual.sources['close out the year script'] = sha(js).slice(0, 32);
  actual.sources['close out the year CSS'] = sha(css).slice(0, 32);
}

// Your pages in the menu (test/navpins.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= NAV PINS =================[\s\S]*?\/\/ ================= NAV PINS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== nav pins: begin[\s\S]*?nav pins: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the nav pins block or its CSS is missing');
  actual.sources['nav pins script'] = sha(js).slice(0, 32);
  actual.sources['nav pins CSS'] = sha(css).slice(0, 32);
}

// "Look around with sample numbers" (test/sample.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= SAMPLE NUMBERS =================[\s\S]*?\/\/ ================= SAMPLE NUMBERS end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== sample numbers: begin[\s\S]*?sample numbers: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the sample numbers block or its CSS is missing');
  actual.sources['sample numbers script'] = sha(js).slice(0, 32);
  actual.sources['sample numbers CSS'] = sha(css).slice(0, 32);
}

// A page on paper (test/paper.test.js): the page block and its styles, the same in both.
{
  const files = ['app.js', 'app.css', 'index.html'].map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const js = files.map(t => (t.match(/\/\/ ================= PAPER =================[\s\S]*?\/\/ ================= PAPER end =================/) || [])[0]).find(Boolean);
  const css = files.map(t => (t.match(/\/\* ==== paper: begin[\s\S]*?paper: end ==== \*\//) || [])[0]).find(Boolean);
  if (!js || !css) throw new Error('parity: the paper block or its CSS is missing');
  actual.sources['paper script'] = sha(js).slice(0, 32);
  actual.sources['paper CSS'] = sha(css).slice(0, 32);
}

// ---- the demo book's summary ----
const demoPath = ['docs/demo-data.js', 'test/fixtures/demo-book.js'].map(p => path.join(ROOT, p)).find(p => fs.existsSync(p));
const demo = require(demoPath);
const { buildSummary, productFamily } = require('../aggregate.js');
// Roost reads the saved state from config.profile, HiStak from the account's settings (the config itself): give both.
const state = { referrals: demo.DEMO_REFERRALS, disputes: demo.DEMO_DISPUTES, ready: demo.DEMO_READY, t65: demo.DEMO_T65,
  reviews: demo.DEMO_REVIEWS, plan: demo.DEMO_PLAN, prospects: demo.DEMO_PROSPECTS, lapses: demo.DEMO_LAPSES, touch: demo.DEMO_TOUCH, apps: demo.DEMO_APPS, todos: demo.DEMO_TODOS, soa: demo.DEMO_SOA, newclients: demo.DEMO_NEWCLIENTS, lists: demo.DEMO_LISTS };
const summary = plain(buildSummary(plain(demo.recs), Object.assign({ convention_level: 'Gold' }, state, { profile: state })));
// Follow-up ids are hashed differently on purpose (Roost: FNV, the same on its phone builds; HiStak: SHA-256), and
// only Roost carries the saved state along: compare the rest.
summary.followups = JSON.parse(JSON.stringify(summary.followups, (k, v) => (k === 'id' ? undefined : v)));
delete summary.followups.state;

const r2 = x => Math.round(x * 100) / 100;
const FIGURES = {
  years: s => s.map(y => [y.year, y.statements, y.advances, y.residual, y.chargebacks, y.bonus, y.net]),
  monthly: s => ({ months: s.length, net: r2(s.reduce((a, m) => a + m.net, 0)), last: s.length ? [s[s.length - 1].key, s[s.length - 1].net] : null }),
  chargebacks: s => ({ total: s.total, count: s.count, rate_vs_advances: s.rate_vs_advances, total_advances: s.total_advances }),
  runrate: s => ({ monthly: s.monthly, annual: s.annual }),
  value: s => ({ residual_annual: s.residual_annual, inforce_policies: s.inforce_policies, book_value_mid: s.book_value && s.book_value.mid }),
  tax_years: s => s.years.map(y => [y.year, y.totals.net, y.quarters.map(q => q.net), (y.est_periods || []).map(p => p.due)]),
  residual_by_carrier: s => s.map(c => [c.carrier, c.total]),
  new_by_carrier: s => s.map(c => [c.carrier, c.total]),
  policies: s => ({ count: s.length, total: r2(s.reduce((a, p) => a + p.total, 0)) }),
  clients: s => ({ count: s.count, avg_net: s.avg_net }),
  scorecard: s => ({ totals: s.totals, carriers: s.carriers.map(c => [c.carrier, c.grade, c.score, c.verdict]) }),
  paycal: s => ({ totals: s.totals, cadence: s.cadence, next: s.next_statements.slice(0, 3) }),
  // the planner's projections run in the page (plan.js project()): each saved scenario's total and first 12 months
  plan: s => ({ book: s.book, scenarios: (s.scenarios || []).map(x => { const P = require('../plan.js').project(s, x); return [x.name, P.total, P.first12, P.parts]; }) }),
  carrier_check: s => ({ total: s.total, by_kind: s.by_kind }),
  rates: s => ({ total: s.total }),
  seasons: s => ({ seasons: (s.list || []).length }),
  statement_count: s => s,
};
for (const k of Object.keys(summary).sort()) {
  if (EXCLUDED[k]) continue;
  const v = summary[k];
  const pick = FIGURES[k] || (v && typeof v === 'object' && !Array.isArray(v) && v.totals ? (s => s.totals) : null);
  let figures; try { figures = pick ? pick(v) : undefined; } catch { figures = undefined; }
  actual.sections[k] = figures === undefined ? { digest: digest(v) } : { digest: digest(v), figures: plain(figures) };
}

// ---- modules ----
// aggregate.js productFamily: what every money total is grouped by
const PRODUCTS = ['HUMANA MEDADVANTAGE PPO', 'AARP MEDICARE ADVANTAGE', 'DEVOTED MAPD', 'KAISER SENIOR ADVANTAGE', 'UHC DUAL COMPLETE',
  'AETNA MEDICARE SUPP PLAN G', 'MUTUAL MED SUPP PLAN N', 'MEDIGAP PLAN F', 'AETNA ACCENDO MED SUPP', 'WELLCARE PDP VALUE',
  'SILVERSCRIPT PART D', 'HUMANA DENTAL VISION PLUS', 'NGIS DENTAL', 'D/V SHIELD', 'AETNA HOSPITAL INDEMNITY', 'CANCER HEART STROKE',
  'GTL ADV PLUS KY/MA/ND', 'RECOVERY CARE', 'ATHENE PERF ELITE 10', 'NWL FIXED ANNUITY', 'AMERICAN EQUITY ASCENT', 'MYGA 5',
  'AETNA FINAL EXPENSE WHOLE LIFE', 'MUTUAL LIVING PROMISE', 'UHC LIFE TERM 20', 'RNA SIMPLIFIED WL', 'GWIC PRE-NEED',
  'SCAN BALANCE', 'SELECT HEALTH MEDICARE', 'NOVEL CARRIER PLAN', '', 'OFFICE EXPENSE FEE'];
actual.modules.productFamily = Object.fromEntries(PRODUCTS.map(p => [p, productFamily(p)]));

// the parser, on the synthetic statement PDFs (the same path an upload or a Statements folder takes)
{
  const { FIXTURES, fixturePdf } = require('./fixtures/statements.js');
  const { extractText, extractPages } = require('../pdftext.js');
  const { parseStatement, parseStatementNew, isNewFormat } = require('../parser.js');
  actual.modules.parser = {};
  for (const fx of FIXTURES) {
    const buf = fixturePdf(fx), text = extractText(buf);
    const rec = plain(isNewFormat(text) ? parseStatementNew(extractPages(buf), text, fx.file) : parseStatement(text, fx.file));
    delete rec.quality;   // Roost adds its quality notes on the server
    actual.modules.parser[fx.name] = { digest: digest(rec), text: sha(text).slice(0, 32),
      figures: [rec.date, rec.holder, rec.pending, rec.items.length, rec.advances_total, rec.residual_total, rec.chargebacks_total, rec.pay_period_net] };
  }
}
// zip / xlsx writers (their timestamps come from the fixed clock), and the data-cache key
{
  const { buildZip, crc32 } = require('../ziplite.js');
  const { buildXlsx } = require('../xlsxlite.js');
  const { dataKey, dayStamp, canonical: dcCanonical } = require('../datacache.js');
  actual.modules.ziplite = { crc32: crc32(Buffer.from('The quick brown fox jumps over the lazy dog')),
    zip: sha(buildZip([{ name: 'a.txt', data: Buffer.from('alpha\n') }, { name: 'dir/b.json', data: Buffer.from('{"b":2}') }])).slice(0, 32) };
  actual.modules.xlsxlite = sha(buildXlsx([{ name: 'Policies', columns: [{ header: 'Client', key: 'c', width: 20 }, { header: 'Paid', key: 'p', width: 10 }],
    rows: [{ c: 'SAMPLE, ANN', p: 1234.5 }, { c: 'EXAMPLE, BO & CO', p: -20 }] }])).slice(0, 32);
  actual.modules.datacache = { key: dataKey({ what: 'data', statements: ['a', 'b'], config: { b: 1, a: [1, 2] }, today: '2026-12-01' }),
    day: dayStamp(FIXED), canonical: dcCanonical({ z: 1, a: { y: [3, { x: null }] } }) };
}

// ---- compare ----
if (UPDATE) {
  const out = { _readme: 'Roost <-> HiStak parity golden: byte-identical in both repos. Regenerate with `node test/parity.test.js --update`, '
    + 'review the diff, and copy this file to the other repo unchanged (see the top of test/parity.test.js).', clock: '2026-12-01T15:00:00Z',
    excluded: EXCLUDED, ...actual };
  fs.writeFileSync(GOLDEN, JSON.stringify(out, null, 1) + '\n');
  console.log('parity: golden written to ' + path.relative(ROOT, GOLDEN) + ' (copy it to the other repo unchanged)');
  process.exit(0);
}
const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
let n = 0;
const fails = [];
const check = (what, a, g) => { n++; try { assert.deepStrictEqual(a, g); } catch { fails.push({ what, actual: a, golden: g }); } };
for (const group of ['sources', 'sections', 'modules']) {
  const A = actual[group], G = golden[group] || {};
  for (const k of new Set([...Object.keys(G), ...Object.keys(A)])) {
    if (!(k in G)) { n++; fails.push({ what: `${group}.${k}`, actual: A[k], golden: '(not in the golden: new here; port it to the other repo, then --update)' }); continue; }
    if (!(k in A)) { n++; fails.push({ what: `${group}.${k}`, actual: '(missing here)', golden: G[k] }); continue; }
    check(`${group}.${k}`, A[k], G[k]);
  }
}
check('excluded sections', EXCLUDED, golden.excluded);

// ---- the test ledger (checked directly, not through the golden) ----
{
  const IS_HISTAK = fs.existsSync(path.join(ROOT, 'app.js'));
  const MINE = IS_HISTAK ? HISTAK_ONLY : ROOST_ONLY, THEIRS = IS_HISTAK ? ROOST_ONLY : HISTAK_ONLY;
  const here = IS_HISTAK ? 'HiStak' : 'Roost', there = IS_HISTAK ? 'Roost' : 'HiStak';
  const shared = SHARED.filter(f => /^test\/[^/]+\.test\.js$/.test(f)).map(f => f.slice(5, -8));
  const lists = { SHARED: shared, ADAPTED, [here.toUpperCase() + '_ONLY']: Object.keys(MINE), [there.toUpperCase() + '_ONLY']: Object.keys(THEIRS) };
  const ledger = (what, ok, detail) => { n++; if (!ok) fails.push({ what: 'test ledger: ' + what, actual: detail, golden: '(see the test ledger at the top of test/parity.test.js)' }); };
  // a test is on exactly one list
  for (const t of new Set(Object.values(lists).flat())) {
    const on = Object.keys(lists).filter(k => lists[k].includes(t));
    ledger(`test/${t}.test.js is on one list`, on.length === 1, on.join(' + '));
  }
  // every test here is on the list for this repo: shared, adapted or this repo's own
  const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).map(f => f.slice(0, -8));
  for (const t of files) ledger(`test/${t}.test.js is listed`, shared.includes(t) || ADAPTED.includes(t) || t in MINE,
    t in THEIRS ? `listed as ${there} only, but it is here: it was ported, move it to SHARED or ADAPTED` : `new here: add it to SHARED, ADAPTED or ${here.toUpperCase()}_ONLY (with the reason), and port it to ${there}`);
  // and runs with `npm test` (the speed test of the page has its own step: it wants the computer to itself)
  const runs = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts.test;
  for (const t of files) ledger(`test/${t}.test.js runs with npm test`, t === 'perf-ui' || runs.includes(`test/${t}.test.js`), 'not in the "test" script of package.json: nobody would see it fail');
  // and every test the ledger puts here exists
  for (const t of [...shared, ...ADAPTED, ...Object.keys(MINE)]) ledger(`test/${t}.test.js exists in ${here}`, files.includes(t), '(missing here)');
  // a one-sided test has its reason, and a "port:" reason names what to build
  for (const [t, why] of Object.entries({ ...ROOST_ONLY, ...HISTAK_ONLY })) ledger(`test/${t}.test.js has a reason`, typeof why === 'string' && why.trim().length > 6 && (!why.startsWith('port:') || why.length > 20), why);
}
if (fails.length) {
  const dump = path.join(os.tmpdir(), 'parity-actual.json');
  fs.writeFileSync(dump, JSON.stringify({ actual, summary }, null, 1));
  for (const f of fails) console.error(`parity: ${f.what} differs from the golden\n  golden: ${JSON.stringify(f.golden).slice(0, 400)}\n  actual: ${JSON.stringify(f.actual).slice(0, 400)}`);
  console.error(`\nparity: ${fails.length} of ${n} checks differ. A shared module (or aggregate.js money math) changed here or in the other repo.\n`
    + 'If the change is meant: port it to the other repo (Roost <-> HiStak), run `node test/parity.test.js --update`, review the\n'
    + 'diff, and copy test/fixtures/parity-golden.json to the other repo unchanged. Actual output: ' + dump);
  process.exit(1);
}
console.log(`parity: ${n} checks passed`);
