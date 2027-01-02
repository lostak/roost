'use strict';
/*
 * Roost - local Node server (zero external dependencies).
 *
 * Scans the year folders (2024, 2025, ...) next to this roost folder,
 * extracts + parses every statement PDF, and serves a Material Design dashboard
 * plus a JSON API and an Excel export. Uses only Node's built-in modules, so it
 * runs with `node server.js` -- no npm install required.
 *
 * Run:  node server.js    then open  http://127.0.0.1:5000
 */
// The program that started this one may be gone (a terminal closed, an installer done): then every line written to it
// fails, and that alone would stop the server. Nobody is reading, so it may fail.
for (const s of [process.stdout, process.stderr]) if (s) s.on('error', () => {});
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');

const { extractText, extractPages } = require('./pdftext.js');
const { buildXlsx } = require('./xlsxlite.js');
const fresh = require('./fresh.js');
const saved = require('./steady.js').answers();   // a save sent twice over a bad connection is done once
const { parseStatement, parseStatementNew, isNewFormat, assessQuality } = require('./parser.js');
const { buildSummary, prepareRecords, onboardingState } = require('./aggregate.js');

const sheetread = require('./sheetread.js');
// Parse a statement PDF buffer, auto-selecting the line-based parser (prior
// format) or the column-aware parser (2026 ASB format).
function parsePdfBuffer(buf, fname){
  const list = sheetread.take(buf);   // a company's own list, read on the page and filed as this PDF
  if (list) return { ...list, file: String(fname || '').replace(/^.*[\\/]/, '') };
  const text = extractText(buf);
  const rec = isNewFormat(text) ? parseStatementNew(extractPages(buf), text, fname)
                                : parseStatement(text, fname);
  // No readable text at all = an image-only / scanned PDF, not an unrecognized format.
  if (rec && (text || '').replace(/\s+/g, '').length < 40) rec.no_text = true;
  return rec;
}
const ai = require('./ai.js');
const tailnet = require('./tailnet.js');
const localguard = require('./localguard.js');
const { writeClientFolders, buildClientSummaries, clientWorkbook, sanitize } = require('./clients.js');
const { buildZip } = require('./ziplite.js');
const { sanitizeState: sanitizeFollowups } = require('./followups.js');
const { sanitizeTargets: sanitizeSeasonTargets } = require('./seasons.js');
const referrals = require('./referrals.js');
const disputes = require('./disputes.js');
const ready = require('./ready.js');
const t65 = require('./t65.js');
const reviews = require('./reviews.js');
const prospects = require('./prospects.js');
const todos = require('./todos.js');
const soa = require('./soa.js');
const trueups = require('./trueups.js');
const costs = require('./costs.js');
const aside = require('./aside.js');
const annuity = require('./annuity.js');
const nopay = require('./nopay.js');
const contract = require('./contract.js');
const sameperson = require('./sameperson.js');
const bringback = require('./bringback.js');
const receipts = require('./receipts.js');
const newclients = require('./newclients.js');
const lists = require('./lists.js');
const lapses = require('./lapses.js');
const touch = require('./touch.js');
const apps = require('./apps.js');
const plan = require('./plan.js');
const localsecrets = require('./localsecrets.js');
const { createDataCache, dataKey, dayStamp } = require('./datacache.js');
const { writeFileAtomic, retry, dayStamp: fileDay } = require('./safestore.js');   // never a half-written file
const { settingsFile } = require('./settingsfile.js');   // config.json, its daily copies, and what to do when it's damaged

// ---- /api/data cache (datacache.js; the same file as HiStak's) ----
// The built data (and the phone-sync file) for this computer, kept in memory only, keyed by everything it depends
// on: each statement file's path, modified time and size, config.json, the book being viewed, today's date and the
// developer-mode state. A new or changed statement or any saved setting makes a new key; every write request also
// drops the cache. The phone-sync copy (ROOST_TAILNET_ONLY) is another process: the keys alone keep it right.
const dataCache = createDataCache({ maxEntries: 8, perScope: 8 });
const LOCAL = 'local';

// APP_DIR holds the code and index.html. HERE is the data folder (config.json, .parse_cache.json, .env);
// they're the same folder when run with Start-Roost.bat. The Windows app sets ROOST_HOME to the user's
// Roost folder, since its own code lives inside the installed app.
const APP_DIR = __dirname;
const HERE = process.env.ROOST_HOME ? path.resolve(process.env.ROOST_HOME) : APP_DIR;
// Load KEY=VALUE pairs from a local, gitignored .env file (if present) so secrets like
// CONTACT_WEBHOOK_* stay out of source and off GitHub. Never overrides a variable that's
// already set in the real environment, so host-provided values win.
(function loadDotEnv(){
  try {
    const p = path.join(HERE, '.env');
    if (!fs.existsSync(p)) return;
    for (const raw of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const k = line.slice(0, eq).trim();
      let v = line.slice(eq + 1).trim();
      if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) v = v.slice(1, -1);
      if (k && !(k in process.env)) process.env[k] = v;
    }
  } catch {}
})();
// Upsert (or remove, when value is null) a KEY=value line in the local .env file.
function upsertEnvVar(key, value) {
  try {
    const p = path.join(HERE, '.env');
    let lines = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : [];
    lines = lines.filter(l => l.trim().split('=')[0].trim() !== key);
    if (value !== null && value !== undefined) lines.push(key + '=' + value);
    const out = lines.filter((l, i) => !(l === '' && i === lines.length - 1)).join('\n') + '\n';
    writeFileAtomic(p, out);
  } catch {}
}
const ROOT = path.dirname(HERE);              // the Commissions folder
const CACHE_FILE = path.join(HERE, '.parse_cache.json');
const CONFIG_FILE = path.join(HERE, 'config.json');
const CLIENTS_DIR = path.join(ROOT, 'Clients'); // ../Commissions/Clients
const PORT = process.env.PORT || 5000;
// Bump when parser.js output shape changes so cached records are re-parsed.
// (v5: expanded carrier detection.)
const PARSE_VERSION = 10;

// ---- user configuration (downline roster, MA thresholds) ----
const SETTINGS = settingsFile(CONFIG_FILE);
function loadConfig() {
  return SETTINGS.load();
}
function saveConfig(cfg) { SETTINGS.save(cfg); }

// ---- where the year folders (2024/, 2025/, ...) live ----
// Configurable via config.json "statements_dir" (resolved relative to this app
// folder). We pick the first candidate that actually contains year folders, so
// the app works whether statements are nested under Statements/ or sit at the
// Commissions root (legacy layout).
function hasYearFolders(dir) {
  try {
    return fs.readdirSync(dir).some(n =>
      /^\d{4}$/.test(n) && fs.statSync(path.join(dir, n)).isDirectory());
  } catch { return false; }
}
function statementsDir() {
  const cfg = loadConfig();
  const candidates = [];
  if (cfg.statements_dir) candidates.push(path.resolve(HERE, cfg.statements_dir));
  candidates.push(path.join(ROOT, 'Statements'));   // default nested layout
  candidates.push(ROOT);                            // legacy: years at root
  for (const dir of candidates) if (hasYearFolders(dir)) return dir;
  return path.join(ROOT, 'Statements');             // sensible default if empty
}

// ---- disk-backed mtime cache: path -> {mtime, rec} ----
let CACHE = {};
try { CACHE = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch { CACHE = {}; }
function saveCache() { try { writeFileAtomic(CACHE_FILE, JSON.stringify(CACHE)); } catch {} }

// ---- Roost Mobile sync file ----
// When config.json sets "mobile_sync_dir" (e.g. a Google Drive for desktop folder), every scan
// writes roost-sync.json.gz there. Roost Mobile's "Sync from laptop" button reads it through the
// Google Drive connector. It holds only the extracted statement numbers and the settings the
// calculations use: never PDFs, file paths, ai_key or statements_dir.
const MOBILE_SYNC_FILE = 'roost-sync.json.gz';
const settingsmerge = require('./settingsmerge.js');
const MOBILE_CFG_KEYS = settingsmerge.SYNC_KEYS;
const MOBILE_REC_KEYS = ['file', 'holder', 'date', 'year', 'pending', 'paid', 'no_pay_reason', 'pay_period_net', 'advances_total', 'residual_total',
  'chargebacks_total', 'pending_total', 'ytd_advances', 'ytd_commission', 'ytd_chargebacks', 'ytd_total', 'items', 'no_text', 'sheet'];
let lastMobileSig = null, lastMobileDir = null, lastMobileQuick = null;
function mobileRecId(r) {
  return [r.date || 'nodate', r.holder || '', r.pending ? 'P' : 'S', Math.round((r.pay_period_net || 0) * 100)].join('_');
}
// The sync payload: statement numbers + the settings the math uses (never PDFs, paths or keys).
function buildMobileSync(records) {
  const cfg = loadConfig();
  const seen = new Set(), recs = [];
  for (const r of records) {
    const id = mobileRecId(r);
    if (seen.has(id)) continue;          // the same statement filed twice
    seen.add(id);
    const o = {};
    for (const k of MOBILE_REC_KEYS) if (r[k] !== undefined) o[k] = r[k];
    o.items = (o.items || []).map(it => ({ section: it.section, policy: it.policy, client: it.client, product: it.product,
      carrier: it.carrier, premium: it.premium, comm_pct: it.comm_pct, payable: it.payable, agents: it.agents || [] }));
    recs.push(o);
  }
  const config = {};
  for (const k of MOBILE_CFG_KEYS) if (cfg[k] !== undefined) config[k] = cfg[k];
  // Files that are there but couldn't be read just now (still being copied, open elsewhere): named, so the phone keeps
  // the statements it already has from them instead of taking them for deleted.
  const unread = records.unread && records.unread.length ? records.unread : undefined;
  return { recs, config, unread };
}
const phoneTag = (cfg) => tailnet.etagFor(settingsmerge.stable(settingsmerge.pick(cfg)));
const phoneHead = (cfg) => ({ settings_v: settingsmerge.SETTINGS_V, cfg_tag: phoneTag(cfg), push: cfg.phone_push || null });
function mobileSyncGzip({ recs, config, unread }) {
  // cfg_tag, push and settings_v: what a phone needs to send its own changes back (takePhoneSettings)
  return zlib.gzipSync(JSON.stringify({ v: 1, made: new Date().toISOString(), source: 'Roost', records: recs, config, unread, ...phoneHead(loadConfig()) }));
}
function writeMobileSync(records) {
  const cfg = loadConfig();
  if (!cfg.mobile_sync_dir || !SETTINGS.known()) return;
  try {
    const dir = path.resolve(HERE, cfg.mobile_sync_dir);
    if (!fs.existsSync(dir)) { console.warn('  Mobile sync: folder not found -', dir); return; }
    // Same statements, same settings, file still there: nothing to write (spares a big book the rebuild every load).
    const quick = records.sig ? dataKey({ dir, statements: records.sig, config: cfg }) : null;
    if (quick && quick === lastMobileQuick && fs.existsSync(path.join(dir, MOBILE_SYNC_FILE))) return;
    const sync = buildMobileSync(records), { recs, config, unread } = sync;
    const body = JSON.stringify({ records: recs, config, unread });
    const target = path.join(dir, MOBILE_SYNC_FILE);
    // A new folder, or the file was deleted: write it again even if nothing changed.
    if (dir !== lastMobileDir || !fs.existsSync(target)) { lastMobileSig = null; lastMobileDir = dir; }
    if (lastMobileSig === null) {             // first run: compare with what's already there
      try {
        const prev = JSON.parse(zlib.gunzipSync(fs.readFileSync(target)).toString('utf8'));
        lastMobileSig = JSON.stringify({ records: prev.records, config: prev.config, unread: prev.unread });
      } catch { lastMobileSig = ''; }
    }
    if (body === lastMobileSig) { lastMobileQuick = quick; return; }      // unchanged: don't churn the cloud copy
    // Overwrite in place (no temp-file rename): Google Drive keeps it the same file, which the
    // Drive connector can still see. A rename would make Drive treat it as a new, unseen file.
    fs.writeFileSync(target, mobileSyncGzip(sync));
    lastMobileSig = body; lastMobileQuick = quick;
    console.log(`  Mobile sync: ${recs.length} statements -> ${target}`);
  } catch (e) { console.warn('  Mobile sync failed:', e.message); }
}

function yearFolders() {
  const base = statementsDir();
  let names = [];
  try { names = fs.readdirSync(base); } catch { return []; }
  return names
    .filter(n => /^\d{4}$/.test(n))
    .filter(n => { try { return fs.statSync(path.join(base, n)).isDirectory(); } catch { return false; } })
    .sort()
    .map(n => path.join(base, n));
}

const WHOLE_FOLDER = '(the whole folder)';   // a year folder that couldn't be opened, in the unread list
// Every statement PDF as it lies in the year folders, for the export ZIP. One that can't be opened is left out.
function statementPdfs() {
  const out = [];
  for (const folder of yearFolders()) {
    let files = []; try { files = fs.readdirSync(folder).filter(f => f.toLowerCase().endsWith('.pdf')).sort(); } catch { continue; }
    for (const f of files) try { out.push({ name: `Statements/${path.basename(folder)}/${f}`, data: fs.readFileSync(path.join(folder, f)) }); } catch {}
  }
  return out;
}
function loadStatements() {
  const records = [];
  const skipped = [];
  const sig = [String(PARSE_VERSION)];   // each statement file's identity, for the data cache's key
  let dirty = false;
  for (const folder of yearFolders()) {
    let files = [];
    try { files = fs.readdirSync(folder).filter(f => f.toLowerCase().endsWith('.pdf')); }
    catch (e) { sig.push(folder + '\tnot read'); skipped.push({ file: WHOLE_FOLDER, year: path.basename(folder), why: 'locked', reason: 'could not be opened: ' + e.code }); continue; }
    for (const f of files) {
      const full = path.join(folder, f);
      let mtime, size;
      try { const st = fs.statSync(full); mtime = st.mtimeMs; size = st.size; sig.push(full + '\t' + mtime + '\t' + st.size); } catch { continue; }
      const cached = CACHE[full];
      let rec;
      if (cached && cached.mtime === mtime && cached.v === PARSE_VERSION && (cached.size === undefined || cached.size === size)) {
        rec = cached.rec;
      } else {
        // Open in another program or still being copied: not remembered, so the next look reads it again.
        let buf;
        try { buf = retry(() => fs.readFileSync(full)); }
        catch (e) { sig.push(full + '\tnot read'); skipped.push({ file: f, year: path.basename(folder), why: 'locked', reason: 'could not be opened: ' + e.code }); continue; }
        try {
          rec = parsePdfBuffer(buf, f);
        } catch (e) {
          rec = { file: f, error: String((e && e.message) || e) };
        }
        CACHE[full] = { mtime, size, v: PARSE_VERSION, rec };
        dirty = true;
      }
      if (!rec.error && rec.date) records.push(rec);
      else skipped.push({ file: f, year: path.basename(folder), why: rec.error ? 'broken' : 'nodate', reason: rec.error ? 'parse error: ' + rec.error : 'no date found' });
    }
  }
  // The background phone-sync copy (ROOST_TAILNET_ONLY) only reads: the Roost app owns the cache, client folders and sync file.
  if (dirty && !TAILNET_ONLY) saveCache();
  if (!TAILNET_ONLY && (dirty || !fs.existsSync(CLIENTS_DIR))) {
    try {
      // Use reclassified records so Medicare Advantage initials count as new business.
      const s = writeClientFolders(prepareRecords(records, loadConfig()), CLIENTS_DIR);
      console.log(`  Client folders: ${s.clients} clients, ${s.policies} policies -> ${CLIENTS_DIR}`);
    } catch (e) { console.warn('  Client folder generation failed:', e.message); }
  }
  if (skipped.length) {
    console.warn(`\n  ${skipped.length} statement(s) skipped:`);
    for (const s of skipped) console.warn(`   - ${s.file}  (${s.reason})`);
  }
  records.sort((a, b) => (a.date < b.date ? -1 : 1));
  Object.defineProperty(records, 'sig', { value: sig.sort() });
  Object.defineProperty(records, 'unread', { value: skipped.map(s => ({ file: s.year + '/' + s.file, reason: s.why })) });
  if (!TAILNET_ONLY) writeMobileSync(records);
  return records;
}

// ---- Export ZIP (same layout as HiStak's /api/export/zip) ----
// One file to keep or hand to a bookkeeper: the full workbook, then Clients/<name>/<name>.xlsx for every client
// (their policies, new business, residual, chargebacks, net, residual-active status), the statement PDFs, the photos of
// receipts, what was typed in (bringback.js: the Review page brings all of it back) and a README. Pure (no file system),
// so Roost Mobile / Android build the same ZIP in the browser; a phone has no PDFs and puts in what it read from them.
function buildExportZip(records, cfg, stamp, photosOf, pdfs) {   // photosOf(costs): the photos of receipts this device has; pdfs: [{ name, data }]
  if (!stamp) { const d = new Date(); stamp = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }   // the day here, not in UTC
  const summary = buildSummary(records, cfg), entries = [{ name: `commissions-${stamp}.xlsx`, data: buildWorkbook(summary) }];
  const clients = buildClientSummaries(prepareRecords(records, cfg), { ended: nopay.endsFor(cfg) });
  const used = new Set(); let clientCount = 0, policyCount = 0;
  for (const [client, policies] of Object.entries(clients)) {
    const safe = sanitize(client);
    let folder = safe, i = 2; while (used.has(folder.toLowerCase())) folder = `${safe} (${i++})`;
    used.add(folder.toLowerCase());
    entries.push({ name: `Clients/${folder}/${safe}.xlsx`, data: clientWorkbook(policies) });
    clientCount++; policyCount += Object.keys(policies).length;
  }
  const photos = photosOf ? photosOf(summary.costs) : []; entries.push(...photos);
  if (pdfs) entries.push(...pdfs); else entries.push({ name: bringback.RECORDS, data: JSON.stringify({ records }) });
  entries.push({ name: bringback.NAME, data: JSON.stringify(bringback.pack(cfg, 'Roost', stamp)) });
  entries.push({ name: 'README.txt', data:
    `Roost export - ${stamp}\r\n\r\n` +
    `commissions-${stamp}.xlsx    Full workbook (yearly, statements, carriers, policies)\r\n` +
    `Clients/<name>/<name>.xlsx   One workbook per client: their policies, new business,\r\n` +
    `                             residual, chargebacks, net, and residual-active status.\r\n` +
    (pdfs ? `Statements/<year>/*.pdf      Your statement PDFs.\r\n` : '') +
    (photos.length ? `Receipts/<year>/*.jpg        Your photos of receipts, named by day, cost and amount.\r\n` : '') +
    `Backup/                      What you typed in: to-dos, prospects, goals, costs and the rest.\r\n\r\n` +
    `${clientCount} client folder(s), ${policyCount} policies, from ${records.length} statement(s).\r\n` +
    `To bring it all back: Roost, Review page, "Keep a copy, or bring one back". ` +
    (pdfs ? '' : `Your statement PDFs stay in the Statements folder on the computer running Roost. `) + `Contains client names - store it securely.\r\n` });
  return { zip: buildZip(entries), clients: clientCount, policies: policyCount };
}

// ---- Excel export ----
function buildWorkbook(summary) {
  const yrs = summary.all_years;
  const yCols = yrs.map(yr => ({ header: String(yr), key: String(yr), width: 12, money: true }));
  return buildXlsx([
    { name: 'Yearly', columns: [
      { header: 'Year', key: 'year', width: 10 },
      { header: 'Statements', key: 'statements', width: 12 },
      { header: 'New Business', key: 'advances', width: 16, money: true },
      { header: 'Residual', key: 'residual', width: 14, money: true },
      { header: 'Bonuses', key: 'bonus', width: 13, money: true },
      { header: 'Chargebacks', key: 'chargebacks', width: 14, money: true },
      { header: 'Net Paid', key: 'net', width: 14, money: true },
      { header: 'Avg/Statement', key: 'avg_per_statement', width: 15, money: true },
      { header: 'YTD Total', key: 'ytd_total', width: 14, money: true },
    ], rows: summary.years },
    { name: 'Monthly', columns: [
      { header: 'Month', key: 'label', width: 14 },
      { header: 'Year', key: 'year', width: 8 },
      { header: 'Statements', key: 'statements', width: 12 },
      { header: 'New Business', key: 'advances', width: 16, money: true },
      { header: 'Residual', key: 'residual', width: 14, money: true },
      { header: 'Bonuses', key: 'bonus', width: 13, money: true },
      { header: 'Chargebacks', key: 'chargebacks', width: 14, money: true },
      { header: 'Net Paid', key: 'net', width: 14, money: true },
    ], rows: summary.monthly },
    { name: 'Residual by Carrier', columns: [
      { header: 'Carrier', key: 'carrier', width: 22 }, ...yCols,
      { header: 'Total', key: 'total', width: 14, money: true },
    ], rows: summary.residual_by_carrier },
    { name: 'Residual Policies', columns: [
      { header: 'Policy', key: 'policy', width: 18 },
      { header: 'Client', key: 'client', width: 22 },
      { header: 'Carrier', key: 'carrier', width: 18 },
      { header: 'Product', key: 'product', width: 26 },
      { header: 'Payments', key: 'payments', width: 10 }, ...yCols,
      { header: 'Total', key: 'total', width: 14, money: true },
    ], rows: summary.policies },
    { name: 'Statements', columns: [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Year', key: 'year', width: 8 },
      { header: 'New Business', key: 'advances', width: 16, money: true },
      { header: 'Residual', key: 'residual', width: 14, money: true },
      { header: 'Bonuses', key: 'bonus', width: 13, money: true },
      { header: 'Chargebacks', key: 'chargebacks', width: 14, money: true },
      { header: 'Net Paid', key: 'net', width: 14, money: true },
    ], rows: summary.series },
    { name: 'Bonuses & Overrides', columns: [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Year', key: 'year', width: 8 },
      { header: 'Category', key: 'kind', width: 22 },
      { header: 'Carrier', key: 'carrier', width: 18 },
      { header: 'Client / Ref', key: 'client', width: 24 },
      { header: 'Product', key: 'product', width: 28 },
      { header: 'Amount', key: 'amount', width: 12, money: true },
    ], rows: (summary.bonuses ? summary.bonuses.items : []) },
    { name: 'Downline Agents', columns: [
      { header: 'Writing Agent', key: 'name', width: 26 },
      { header: 'Downline', key: 'dl', width: 10 },
      { header: 'Advances', key: 'advances', width: 14, money: true },
      { header: 'Residual', key: 'residual', width: 14, money: true },
      { header: 'Chargebacks', key: 'chargebacks', width: 14, money: true },
      { header: 'Total', key: 'total', width: 14, money: true },
      { header: 'Lines', key: 'count', width: 8 },
    ], rows: (summary.downline ? summary.downline.agents : []).map(a => ({ ...a, dl: a.downline ? 'yes' : '' })) },
    { name: 'Downline Detail', columns: [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Client', key: 'client', width: 22 },
      { header: 'Carrier', key: 'carrier', width: 16 },
      { header: 'Product', key: 'product', width: 28 },
      { header: 'Type', key: 'section', width: 12 },
      { header: 'Amount', key: 'amount', width: 12, money: true },
      { header: 'Writing Agents', key: 'agents', width: 32 },
    ], rows: (summary.downline ? summary.downline.policies : []) },
    { name: 'Book Health', columns: [
      { header: 'Driver', key: 'driver', width: 24 },
      { header: 'Score (0-100)', key: 'score', width: 13 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Weight', key: 'weight', width: 10 },
      { header: 'Notes', key: 'notes', width: 80 },
    ], rows: (() => { const H = summary.health || {};
      return [{ driver: 'OVERALL SCORE', score: (H.score != null ? H.score : ''), status: H.grade ? 'Grade ' + H.grade : 'After three months of statements', weight: '', notes: 'Blended book health' }]
        .concat((H.components || []).map(c => ({ driver: c.label, score: (c.score == null ? 'n/a' : c.score),
          status: c.status || '', weight: Math.round((c.weight || 0) * 100) + '%', notes: c.detail || '' }))); })() },
    { name: 'Chargebacks by Carrier', columns: [
      { header: 'Carrier', key: 'carrier', width: 22 },
      { header: 'Charged Back', key: 'charged_back', width: 14, money: true },
      { header: 'Advanced', key: 'advanced', width: 14, money: true },
      { header: 'Rate by Dollars %', key: 'rate_dollars', width: 16 },
      { header: 'Policies Written', key: 'written', width: 14 },
      { header: 'Policies Clawed Back', key: 'cb_policies', width: 18 },
      { header: 'Rate by Applications %', key: 'rate_apps', width: 20 },
    ], rows: ((summary.chargebacks || {}).by_carrier || []).map(r => ({ carrier: r.carrier, charged_back: r.amount,
      advanced: r.advanced, rate_dollars: (r.rate == null ? '' : r.rate), written: r.written,
      cb_policies: r.cb_policies, rate_apps: (r.count_rate == null ? '' : r.count_rate) })) },
    { name: 'Retention by Carrier', columns: [
      { header: 'Carrier', key: 'carrier', width: 22 },
      { header: 'Policies', key: 'policies', width: 10 },
      { header: 'Active', key: 'active', width: 9 },
      { header: 'Lapsed', key: 'lapsed', width: 9 },
      { header: 'Persistency %', key: 'persistency', width: 13 },
      { header: 'Chargebacks', key: 'chargebacks', width: 13, money: true },
      { header: 'Net', key: 'net', width: 13, money: true },
    ], rows: ((summary.retention || {}).by_carrier || []).map(r => ({ carrier: r.key, policies: r.policies,
      active: r.active, lapsed: r.lapsed, persistency: (r.persistency == null ? '' : Math.round(r.persistency * 100)),
      chargebacks: r.chargebacks, net: r.net })) },
    { name: 'Persistency by Age', columns: [
      { header: 'Policy Age', key: 'age', width: 14 },
      { header: 'Policies', key: 'policies', width: 10 },
      { header: 'Still Paying %', key: 'persistency', width: 14 },
    ], rows: (((summary.forecast || {}).persistency || {}).curve || []).map(c => ({ age: c.label,
      policies: c.policies, persistency: (c.persistency == null ? '' : Math.round(c.persistency * 100)) })) },
    { name: 'Rewrites', columns: [
      { header: 'Origin', key: 'origin', width: 16 },
      { header: 'Client', key: 'client', width: 22 },
      { header: 'Line of Business', key: 'family', width: 22 },
      { header: 'From Product', key: 'from_product', width: 26 },
      { header: 'To Product', key: 'to_product', width: 26 },
      { header: 'From Carrier', key: 'from_carrier', width: 18 },
      { header: 'To Carrier', key: 'to_carrier', width: 18 },
      { header: 'Clawed Back', key: 'clawed', width: 13, money: true },
      { header: 'New Advance', key: 'new_advance', width: 13, money: true },
    ], rows: ((summary.rewrites || {}).events || []).map(e => ({
      origin: e.origin === 'initial_window' ? 'Initial window' : 'Post-residual',
      client: e.client, family: e.family, from_product: e.from_product, to_product: e.to_product,
      from_carrier: e.from_carrier, to_carrier: e.to_carrier, clawed: e.clawed, new_advance: e.new_advance })) },
  ]);
}

// ---- HTTP server ----
// Third-party files the page loads, shipped in vendor/ (byte-identical to their npm releases, licenses alongside) and
// served by exact name only, so the dashboard needs no CDN and works offline. index.html pins Chart.js with an
// integrity hash; test/vendor.test.js checks every file against its release hash.
const VENDOR_FILES = {
  '/vendor/chart.umd-4.4.1.js': 'text/javascript; charset=utf-8',
  '/vendor/fonts/inter-5.3.2-latin-wght.woff2': 'font/woff2',
  '/vendor/fonts/space-grotesk-5.3.1-latin-wght.woff2': 'font/woff2',
  '/vendor/fonts/roboto-mono-5.3.1-latin-wght.woff2': 'font/woff2',
  '/vendor/fonts/signs-2.woff2': 'font/woff2',
  '/vendor/ocr-7.0.0/tesseract.min.js': 'text/javascript; charset=utf-8',   // reads the words on a photo of a receipt, on this computer
  '/vendor/ocr-7.0.0/worker.min.js': 'text/javascript; charset=utf-8',
  '/vendor/ocr-7.0.0/tesseract-core-simd-lstm.wasm.js': 'text/javascript; charset=utf-8',
  '/vendor/ocr-7.0.0/eng.traineddata': 'application/octet-stream',
  '/vendor/pdf-5.7.284/pdf.min.js': 'text/javascript; charset=utf-8',   // opens a receipt that came as a PDF, on this computer
  '/vendor/pdf-5.7.284/pdf.worker.min.js': 'text/javascript; charset=utf-8',
};
function send(res, code, type, body) { res.writeHead(code, { 'Content-Type': type }); res.end(body); }
function sendJson(res, code, obj) { send(res, code, 'application/json', JSON.stringify(obj)); }

// ---- statement upload ----
// Accepts a raw PDF body (Content-Type ignored) with the original filename in
// the ?name= query param. The statement date is read from the PDF's own content
// (the pay-period date), so the upload can be named anything; it's then filed into
// <statements>/<year>/<M-D-YY>.pdf, named from that date, in the right year folder.
// Existing statements for the same date are left untouched (reported as duplicates).
const MAX_UPLOAD = 25 * 1024 * 1024; // 25 MB safety cap (statements are ~60 KB)
// A statement PDF, checked and filed as <year>/<M-D-YY> - <agent>.pdf: from the page (handleUpload) or a phone (takePhoneStatement).
function fileStatement(buf, origName) {
  const say = (code, body) => ({ code, body });
  try {
    if (buf.slice(0, 5).toString('latin1') !== '%PDF-')
      return say(400, { status: 'error', name: origName, message: 'Not a PDF file' });

    let rec = null;
    try { rec = parsePdfBuffer(buf, origName); } catch {}
    if (!rec || !rec.date)
      return say(422, { status: 'error', name: origName,
        message: 'Could not read a statement date from this PDF. Make sure it’s a commission statement.' });

    const [Y, M, D] = rec.date.split('-').map(Number);
    const base = `${M}-${D}-${String(Y).slice(2)}`;
    const dir = path.join(statementsDir(), String(Y));
    fs.mkdirSync(dir, { recursive: true });

    // Agents who run an LLC get two statements per pay period (one to their name, one to the
    // LLC). Both must be kept, so de-duplicate by file CONTENT, not by date: an identical file
    // is a true duplicate; a different statement for the same date is filed under its own name.
    const sameBytes = (p) => { try { return Buffer.compare(fs.readFileSync(p), buf) === 0; } catch { return false; } };
    const existing = fs.readdirSync(dir).filter(n => n.startsWith(base) && n.toLowerCase().endsWith('.pdf'));
    for (const n of existing) if (sameBytes(path.join(dir, n)))
      return say(200, { status: 'duplicate', name: origName, filed: n, year: Y,
        message: aside.holds(loadConfig(), rec) ? 'You took this statement out. Put it back on the Review page.' : `Already filed as ${Y}/${n}` });

    // File as "M-D-YY - Agent Name.pdf" so every statement shows whose book it is (and the
    // personal vs. LLC statement of a pair stay distinct). Falls back to "M-D-YY.pdf" only
    // when the holder couldn't be read.
    // A company's own list says whose list it is instead.
    const safeHolder = safeHolderName(rec.sheet || rec.holder);
    const desiredBase = safeHolder ? `${base} - ${safeHolder}` : base;
    const candidates = [`${desiredBase}.pdf`];
    for (let i = 2; i <= 20; i++) candidates.push(`${desiredBase} (${i}).pdf`);
    const name = candidates.find(n => !fs.existsSync(path.join(dir, n))) || `${desiredBase}-${Date.now()}.pdf`;

    writeFileAtomic(path.join(dir, name), buf);
    return say(200, { status: 'filed', name: origName, filed: name, year: Y,
      message: `Filed as ${Y}/${name}${rec.holder ? ` (${rec.holder})` : ''}`, quality: assessQuality(rec) });
  } catch (e) {
    return say(500, { status: 'error', name: origName, message: String((e && e.message) || e) });
  }
}
function handleUpload(req, res) {
  const qs = req.url.split('?')[1] || '';
  const nm = /(?:^|&)name=([^&]*)/.exec(qs);
  let origName = 'upload.pdf';
  try { origName = decodeURIComponent(nm ? nm[1] : origName); } catch {}
  origName = origName.replace(/[\r\n]/g, '').replace(/[\\/]/g, '_') || 'upload.pdf';

  const chunks = []; let size = 0; let aborted = false;
  req.on('data', c => {
    size += c.length;
    if (size > MAX_UPLOAD) { aborted = true; req.destroy(); }
    else chunks.push(c);
  });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    if (aborted) return sendJson(res, 413, { status: 'error', name: origName, message: 'File too large' });
    const r = fileStatement(Buffer.concat(chunks), origName); sendJson(res, r.code, r.body);
  });
}

// ---- organize / tidy existing statement files ----
// Statements uploaded through the app are already filed as <year>/<M-D-YY>.pdf, but
// files dropped into the folder by hand (or named wrong, e.g. a Nov-2024 statement
// saved as 11-14-25.pdf) sit in the wrong place. This re-reads every statement, works
// out where it SHOULD live from the parsed pay-period date + holder, and renames /
// moves it there. It never deletes real data: a file that is byte-identical to one
// already correctly filed is reported (and, when applying, the stray copy is removed
// as a true duplicate). Call with ?apply=1 to perform; otherwise it's a dry-run plan.
function safeHolderName(h) {
  return String(h || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function organizeFiles(apply) {
  const base = statementsDir();
  const report = { apply: !!apply, scanned: 0, moved: [], renamed: [], duplicates: [], errors: [], unchanged: 0 };
  const dirs = [base, ...yearFolders()];
  const seen = new Set();
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.pdf')); } catch { continue; }
    for (const f of files) {
      const full = path.join(dir, f);
      if (seen.has(full)) continue; seen.add(full);
      report.scanned++;
      let buf, rec;
      try { buf = fs.readFileSync(full); rec = parsePdfBuffer(buf, f); }
      catch (e) { report.errors.push({ file: f, reason: String((e && e.message) || e) }); continue; }
      if (!rec || !rec.date) { report.errors.push({ file: f, reason: 'no statement date could be read' }); continue; }
      const [Y, M, D] = rec.date.split('-').map(Number);
      const b = `${M}-${D}-${String(Y).slice(2)}`;
      const targetDir = path.join(base, String(Y));
      const holder = safeHolderName(rec.sheet || rec.holder);
      const rel = p => path.relative(base, p).replace(/\\/g, '/');

      // Is this file already byte-identical to a different, correctly-named file in the right dir?
      const sameBytes = p => { try { return Buffer.compare(fs.readFileSync(p), buf) === 0; } catch { return false; } };
      let dupOf = null;
      try {
        for (const n of (fs.existsSync(targetDir) ? fs.readdirSync(targetDir) : [])) {
          const p = path.join(targetDir, n);
          if (p !== full && n.toLowerCase().endsWith('.pdf') && n.startsWith(b) && sameBytes(p)) { dupOf = p; break; }
        }
      } catch {}
      if (dupOf) {
        report.duplicates.push({ file: rel(full), duplicate_of: rel(dupOf) });
        if (apply && full !== dupOf) { try { fs.unlinkSync(full); } catch (e) { report.errors.push({ file: f, reason: 'could not remove duplicate: ' + e.message }); } }
        continue;
      }

      // Desired name: "M-D-YY - Agent Name.pdf" (same scheme as upload), so every file carries
      // the agent/holder name. Falls back to "M-D-YY.pdf" only when the holder can't be read.
      const desiredBase = holder ? `${b} - ${holder}` : b;
      const candidates = [`${desiredBase}.pdf`];
      for (let i = 2; i <= 40; i++) candidates.push(`${desiredBase} (${i}).pdf`);
      // Already good = in the right year folder AND already carrying the correct agent name.
      // A plain "M-D-YY.pdf" with a known holder is NOT good — it gets the name added.
      const nameNoPdf = f.replace(/\.pdf$/i, '');
      const alreadyGood = (dir === targetDir) && (holder
        ? (nameNoPdf === desiredBase || nameNoPdf.startsWith(desiredBase + ' ('))
        : (f.startsWith(b) && /\.pdf$/i.test(f)));   // no holder read: leave the name as-is
      if (alreadyGood) { report.unchanged++; continue; }
      const taken = n => { const p = path.join(targetDir, n); return p !== full && fs.existsSync(p); };
      const name = candidates.find(n => !taken(n)) || `${desiredBase}-${Date.now()}.pdf`;
      const dest = path.join(targetDir, name);
      const entry = { from: rel(full), to: rel(dest) };
      (dir === targetDir ? report.renamed : report.moved).push(entry);
      if (apply) {
        try { fs.mkdirSync(targetDir, { recursive: true }); fs.renameSync(full, dest); }
        catch (e) { report.errors.push({ file: f, reason: 'move failed: ' + e.message }); }
      }
    }
  }
  if (apply && (report.moved.length || report.renamed.length || report.duplicates.length)) {
    CACHE = {}; saveCache();   // paths changed — rebuild the parse cache on next scan
  }
  return report;
}
function handleOrganize(req, res) {
  const apply = /(?:^|&)apply=1(?:&|$)/.test(req.url.split('?')[1] || '');
  try { return sendJson(res, 200, organizeFiles(apply)); }
  catch (e) { return sendJson(res, 500, { error: String((e && e.message) || e) }); }
}

// ---- manual downline overrides ----
// Persists the user's add/remove choices into config.json (downline_include /
// downline_exclude) so the aggregation honours them. Body: {include:[], exclude:[]}.
function handleDownlineOverrides(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const clean = a => Array.isArray(a) ? [...new Set(a.filter(x => typeof x === 'string' && x.trim()))] : [];
      const cfg = loadConfig();
      cfg.downline_include = clean(o.include);
      cfg.downline_exclude = clean(o.exclude);
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', include: cfg.downline_include, exclude: cfg.downline_exclude });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// ---- downline hierarchy (drag-to-nest) ----
// Persists the parent-of map into config.json (downline_parents { child: parent }).
function handleDownlineHierarchy(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const parents = {};
      if (o.parents && typeof o.parents === 'object') {
        for (const [k, v] of Object.entries(o.parents)) {
          if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim() && k !== v) parents[k] = v;
        }
      }
      const cfg = loadConfig();
      cfg.downline_parents = parents;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', parents });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// ---- goals (annual net-paid target per year) ----
// Persists an optional Anthropic API key into config.json (ai_key) so AI insights can be enabled
// from the UI without editing files. Stays on this machine; only sent to the AI API when you ask.
function handleAiKey(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const key = String(o.ai_key == null ? '' : o.ai_key).trim();
      if (key) cfg.ai_key = key.slice(0, 200); else delete cfg.ai_key;   // empty clears it
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', configured: !!cfg.ai_key || !!process.env.ANTHROPIC_API_KEY });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// ---- contact / feedback ----
// Saves a bug report or feature request to feedback.jsonl (stays on this machine) and, when this install has a
// destination set up, forwards it. Roost is a PUBLIC repo, so NO destination ships in the source: the catch-hook
// (FEEDBACK_RELAY_BUG / _FEATURE / FEEDBACK_RELAY, e.g. a Make webhook that posts to Slack) or a direct webhook
// (CONTACT_WEBHOOK_BUG / _FEATURE / CONTACT_WEBHOOK) lives in the gitignored .env or the environment; see
// localsecrets.js and SECURITY.md. With none set, the Contact form offers to email or copy the message instead.
const devAvailable = () => localsecrets.isHash(process.env.DEV_UNLOCK_HASH);
const devGuesses = localsecrets.guessLimiter();

function postJson(urlStr, obj) {
  const u = new URL(urlStr);
  const lib = u.protocol === 'http:' ? require('http') : require('https');
  const payload = JSON.stringify(obj);
  const rq = lib.request({ method: 'POST', hostname: u.hostname, port: u.port || undefined,
    path: (u.pathname || '/') + (u.search || ''),
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } },
    r => { r.on('data', () => {}); r.on('end', () => {}); });
  rq.on('error', () => {}); rq.write(payload); rq.end();
}

// The git commit this server process is running on — computed once at startup, so a dev bug
// report carries the EXACT version the reporter was on (even if they pull/edit afterward). Uses
// git when available; falls back to reading .git/HEAD directly; "unknown" if not a checkout.
const GIT_VERSION = (function computeVersion() {
  // The Windows app runs from an installed copy, not a checkout: report its version and build commit.
  if (process.env.ROOST_APP_VERSION) {
    const commit = (process.env.ROOST_APP_COMMIT || 'unknown').slice(0, 7);
    return { commit, branch: 'windows-app', line: `Windows app v${process.env.ROOST_APP_VERSION} (${commit})` };
  }
  const run = c => execSync(c, { cwd: APP_DIR, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    const sha = run('git rev-parse --short HEAD');
    const branch = run('git rev-parse --abbrev-ref HEAD');
    let dirty = '';
    try { if (run('git status --porcelain')) dirty = ' +local-edits'; } catch {}
    return { commit: sha, branch, line: `${sha} (${branch})${dirty}` };
  } catch {}
  try {
    const head = fs.readFileSync(path.join(APP_DIR, '.git', 'HEAD'), 'utf8').trim();
    const m = head.match(/^ref:\s*(.+)$/);
    if (!m) return { commit: head.slice(0, 7), branch: 'detached', line: `${head.slice(0, 7)} (detached)` };
    const ref = m[1], branch = ref.replace('refs/heads/', '');
    let sha = '';
    try { sha = fs.readFileSync(path.join(APP_DIR, '.git', ref), 'utf8').trim(); } catch {}
    if (!sha) { try { const line = fs.readFileSync(path.join(APP_DIR, '.git', 'packed-refs'), 'utf8').split('\n').find(l => l.endsWith(' ' + ref)); if (line) sha = line.split(' ')[0]; } catch {} }
    return { commit: sha.slice(0, 7) || 'unknown', branch, line: `${sha.slice(0, 7) || 'unknown'} (${branch})` };
  } catch { return { commit: 'unknown', branch: '', line: 'unknown' }; }
})();

// Returns true when the entry was sent on (to a webhook or relay), false when nothing is set up here.
function forwardContact(entry) {
  const target = localsecrets.feedbackTarget(entry.kind);
  if (!target) return false;
  try {
    if (target.mode === 'direct') {
      // This install's OWN webhook (toggle picks the channel).
      const label = entry.kind === 'feature' ? 'Feature request' : 'Bug report';
      const who = entry.from_email || 'anonymous';
      // Renders anywhere: Slack reads "text", Discord "content", an email relay "to"/"subject".
      const text = (label + ' — via Roost\nFrom: ' + who + '\n\n' + (entry.message || '')).slice(0, 1900);
      postJson(target.url, Object.assign(
        { content: text, text: text, to: process.env.CONTACT_EMAIL || null,
          subject: '[Roost ' + entry.kind + '] from ' + who }, entry));
    } else {
      // The catch-hook for this kind; same payload as before, so an existing Make scenario keeps working.
      postJson(target.url, { kind: entry.kind, message: entry.message, email: entry.from_email, source: 'Roost' });
    }
    return true;
  } catch { return false; }
}
function handleContact(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const kind = (o.kind === 'feature') ? 'feature' : 'bug';
      let message = String(o.message || '').slice(0, 5000).trim();
      if (message.length < 3) return sendJson(res, 400, { status: 'error', message: 'Please include a short description.' });
      // Dev reports carry the exact commit this server is running on, so whoever picks up the
      // report knows the precise code state the bug was seen on. (Authoritative: read server-side.)
      if (o.dev && devAvailable() && process.env.DEV_UNLOCKED === '1') message += `\n\nRunning: ${GIT_VERSION.line}`;
      const entry = { at: new Date().toISOString(), kind, message, from_email: String(o.email || '').slice(0, 200).trim(), version: GIT_VERSION.line };
      try { fs.appendFileSync(path.join(HERE, 'feedback.jsonl'), JSON.stringify(entry) + '\n'); } catch {}
      const what = kind === 'feature' ? 'request' : 'report';
      if (forwardContact(entry)) return sendJson(res, 200, { status: 'ok', forwarded: true, message: 'Thanks — your ' + what + ' was sent.' });
      // Nowhere to send it from this computer: it's saved locally, and the page offers email / copy.
      return sendJson(res, 200, { status: 'ok', forwarded: false, email_to: String(process.env.CONTACT_EMAIL || '').trim(),
        subject: '[Roost ' + kind + ']' + (entry.from_email ? ' from ' + entry.from_email : ''),
        message: 'Saved in Roost. Roost isn’t set up to send it from here, so email it or copy it below.' });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Says two spellings are one person, or two people, or takes that back (sameperson.js). The statements are not touched.
function handleSamePerson(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), cfg = loadConfig(), recs = loadStatements(), all = Array.isArray(o && o.all) ? o.all.slice(0, 40) : [o];
      let r = {}; for (const x of all) r = sameperson.change(recs, cfg, x);
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', ...r });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// An annuity's years of charges, its contract date, or that the client left it (annuity.js).
function handleAnnuities(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e4) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), cfg = loadConfig(), r = annuity.change(cfg, o); saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', ...r });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// A line a carrier stopped paying on: ended, not ended, or the answer taken back (nopay.js).
function handleNoPay(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e4) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), cfg = loadConfig(), r = nopay.change(cfg, o); saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', ...r });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// A rate of the agent's own contract, set or removed (contract.js).
function handleContract(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e4) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), cfg = loadConfig(), r = contract.change(cfg, o); saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', ...r });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Takes a statement out of every figure, or puts it back (aside.js). The PDF is not touched.
function handleSetAside(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), cfg = loadConfig(), list = aside.change(loadStatements(), cfg, o);
      if (!list) return sendJson(res, 404, { status: 'error', message: 'That statement isn’t on file any more. Refresh and try again.' });
      cfg.set_aside = list;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', set_aside: list.length });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// What was typed in, brought back from an export ZIP (bringback.js). The page opens the ZIP and uploads its statements
// itself; only the settings come here. Answers with what was there before, which is what Undo sends back.
function handleBringBack(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 8e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), cfg = loadConfig();
      const a = bringback.answer(cfg, o, 'Roost', fileDay(), c => buildSummary(loadStatements(), c));
      if (!o.look) saveConfig(cfg);
      return sendJson(res, 200, a);
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: e && e.plain ? e.message : 'That copy can\u2019t be read.' });
    }
  });
}

// Marks a cadence gap as "not missing" (or restores it) in config.dismissed_gaps ["after|before"].
function handleDismissGap(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      let list = Array.isArray(cfg.dismissed_gaps) ? cfg.dismissed_gaps.map(String) : [];
      const a = String(o.after || ''), b = String(o.before || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b)) {
        const key = a + '|' + b;
        if (o.undismiss) list = list.filter(k => k !== key);
        else if (!list.includes(key)) list.push(key);
      }
      cfg.dismissed_gaps = list.slice(0, 1000);
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', dismissed_gaps: cfg.dismissed_gaps });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Persists the "teach the carrier" map into config.json as carrier_map [{kw,name}].
function handleCarrierMap(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const map = Array.isArray(o.carrier_map) ? o.carrier_map
        .filter(m => m && m.kw && m.name)
        .map(m => ({ kw: String(m.kw).slice(0, 40), name: String(m.name).slice(0, 60) }))
        .slice(0, 100) : [];
      cfg.carrier_map = map;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', carrier_map: map });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Persists into config.json as goals { "<year>": { net: <number> } }.
function handleGoals(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const goals = (cfg.goals && typeof cfg.goals === 'object') ? cfg.goals : {};
      const year = String(parseInt(o.year, 10));
      const net = Number(o.net);
      if (!/^\d{4}$/.test(year)) throw new Error('invalid year');
      if (!isFinite(net) || net < 0) { delete goals[year]; }         // clearing the goal
      else { goals[year] = { net: Math.round(net) }; }
      cfg.goals = goals;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', goals });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// ---- expenses (business costs per year, for true-net / ROI / cost-per-acquisition) ----
// Persists into config.json as expenses { "<year>": { leads, marketing, eo, crm, staff, other } }.
function handleExpenses(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const all = (cfg.expenses && typeof cfg.expenses === 'object') ? cfg.expenses : {};
      const year = String(parseInt(o.year, 10));
      if (!/^\d{4}$/.test(year)) throw new Error('invalid year');
      const KEYS = ['leads', 'marketing', 'eo', 'crm', 'staff', 'other'];
      const src = (o.expenses && typeof o.expenses === 'object') ? o.expenses : {};
      const clean = {}; let any = false;
      for (const k of KEYS) { const n = Number(src[k]); if (isFinite(n) && n > 0) { clean[k] = Math.round(n); any = true; } }
      if (any) all[year] = clean; else delete all[year];
      cfg.expenses = all;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', expenses: all });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// ---- user profile (things that shouldn't be re-entered each launch: convention level, ...) ----
// Persists into config.json under profile { convention_level, ... }. Goals and expenses
// already persist in the same file, so config.json is the single saved profile.
function handleProfile(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      if ('convention_level' in o) {
        const lv = Number(o.convention_level);
        if (isFinite(lv) && lv >= 1 && lv <= 10) profile.convention_level = lv;
        else delete profile.convention_level;
      }
      if ('self_names' in o) {
        const arr = Array.isArray(o.self_names) ? o.self_names : String(o.self_names || '').split(',');
        const clean = [...new Set(arr.map(x => String(x).trim()).filter(Boolean))];
        if (clean.length) profile.self_names = clean; else delete profile.self_names;
      }
      if ('convention_pay_lag_days' in o) {
        const d = Number(o.convention_pay_lag_days);
        if (isFinite(d) && d >= 0 && d <= 180) profile.convention_pay_lag_days = Math.round(d);
        else delete profile.convention_pay_lag_days;
      }
      if ('tax' in o && o.tax && typeof o.tax === 'object') {
        profile.tax = Object.assign({}, profile.tax, o.tax);
      }
      // Follow-ups marked done / snoozed / reopened: the page sends the whole set (followups.js keeps it tidy).
      // Getting started checklist: hidden, and the optional steps skipped.
      if ('onboarding' in o) {
        const st = onboardingState(o.onboarding);
        if (st.hidden || st.skipped.length) profile.onboarding = st; else delete profile.onboarding;
      }
      if ('followups' in o) {
        const st = sanitizeFollowups(o.followups);
        if (Object.keys(st).length) profile.followups = st; else delete profile.followups;
      }
      // AEP / OEP season targets: the page sends the whole set (seasons.js keeps it tidy).
      if ('season_targets' in o) {
        const st = sanitizeSeasonTargets(o.season_targets);
        if (Object.keys(st).length) profile.season_targets = st; else delete profile.season_targets;
      }
      for (const key of ['convention_exclude', 'convention_include']) {
        if (key in o) {
          const arr = Array.isArray(o[key]) ? o[key] : [];
          const clean = [...new Set(arr.map(x => String(x).trim()).filter(Boolean))];
          if (clean.length) profile[key] = clean; else delete profile[key];
        }
      }
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', profile });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Referrals & households: one change at a time (who referred a client, a thank-you or an ask done, two clients
// linked as a household), applied and tidied by referrals.js and kept in the profile. The page reloads its data after.
function handleReferrals(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state } = referrals.applyAction(profile.referrals, o);
      if (referrals.isEmptyState(state)) delete profile.referrals; else profile.referrals = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok' });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Carrier disputes: one change at a time (a new dispute, a chase, the carrier's answer...), applied and tidied by
// disputes.js and kept in the profile. Returns the dispute's id; the page reloads its data after.
function handleDisputes(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = disputes.applyAction(profile.disputes, o);
      if (disputes.isEmptyState(state)) delete profile.disputes; else profile.disputes = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Ready to sell: one change at a time (AHIP or a certification done, a license added or renewed...), applied and tidied
// by ready.js and kept in the profile. Returns the entry's id; the page reloads its data after.
function handleReady(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = ready.applyAction(profile.ready, o);
      if (ready.isEmptyState(state)) delete profile.ready; else profile.ready = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Turning 65: one change at a time (a person added, a call logged, enrolled...), applied and tidied by t65.js and kept
// in the profile. Returns the person's id; the page reloads its data after.
function handleT65(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = t65.applyAction(profile.t65, o);
      if (t65.isEmptyState(state)) delete profile.t65; else profile.t65 = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Annual reviews: one entry at a time (a review booked, a call back, no answer, the outcome), applied and tidied by
// reviews.js and kept in the profile (clients by a coded id, not their name). The page reloads its data after.
function handleReviews(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id, entry } = reviews.applyAction(profile.reviews, o);
      if (reviews.isEmptyState(state)) delete profile.reviews; else profile.reviews = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id, entry: entry || null });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Prospects: one change at a time (added, a stage, the next step, a call, a link to the client), applied and tidied by
// prospects.js and kept in the profile (a linked client by a coded id, not their name). The page reloads its data after.
function handleProspects(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id, ids } = prospects.applyAction(profile.prospects, o);
      if (prospects.isEmptyState(state)) delete profile.prospects; else profile.prospects = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id, ids });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// To-dos: one change at a time (added, done, moved to another day, a client's note), applied and tidied by todos.js and
// kept in the profile (a client by a coded id, not their name). The page reloads its data after.
function handleTodos(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id, ids, copy, next } = todos.applyAction(profile.todos, o);
      if (todos.isEmptyState(state)) delete profile.todos; else profile.todos = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id, copy: copy || null, next: next || null, ...(ids ? { ids } : {}) });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Drives and costs: one logged, changed, removed or put back (Undo), or the car's miles for a year, applied and tidied by
// costs.js and kept in the profile (a client by a coded id).
// A photo of a receipt (receipts.js), kept in the folder beside the settings; its cost holds only the id.
const receiptBox = () => receipts.box(path.join(HERE, 'receipts'), { read: f => fs.readFileSync(f), write: (f, b) => writeFileAtomic(f, b) });
function keepReceipt(res, buf, id) {
  try {
    const mine = receiptBox(), cfg = loadConfig();
    if (SETTINGS.known()) mine.tidy(costs.photos((cfg.profile || {}).costs), Date.now());
    if (id && receipts.idOf(buf) !== id) return sendJson(res, 400, { status: 'error', message: 'the photo didn’t arrive whole' });
    return sendJson(res, 200, { status: 'ok', id: mine.save(buf) });
  } catch (e) { return sendJson(res, typeof e.code === 'number' ? e.code : 500, { status: 'error', message: typeof e.code === 'number' ? e.message : 'the photo couldn’t be kept' }); }
}
function readBytes(req, res, max, cb) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > max) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => cb(Buffer.concat(chunks)));
}
function handleReceipt(req, res) {
  if (req.method === 'POST') return readBytes(req, res, receipts.MAX_BYTES * 1.4, b => {
    let buf; try { buf = receipts.fromBody(JSON.parse(b.toString('utf8'))); } catch { return sendJson(res, 400, { status: 'error', message: 'that isn’t a photo' }); }
    keepReceipt(res, buf);
  });
  return sendReceipt(res, new URLSearchParams(req.url.split('?')[1] || '').get('id'), 'The photo isn’t on this computer yet. It comes over when Roost is opened on the phone.');
}
function sendReceipt(res, id, none) {
  const buf = receiptBox().load(id || '');
  if (!buf) return sendJson(res, 404, { status: 'error', message: none });
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }); return res.end(buf);
}
function handleCosts(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id, was } = costs.applyAction(profile.costs, o);
      if (costs.isEmptyState(state)) delete profile.costs; else profile.costs = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id, was });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Scope of Appointment: one logged, changed, removed or put back (Undo), applied and tidied by soa.js and kept in the
// profile (a client on the statements by a coded id; someone not on them yet by name).
function handleSoa(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = soa.applyAction(profile.soa, o);
      if (soa.isEmptyState(state)) delete profile.soa; else profile.soa = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// True-ups: whose first Medicare Advantage plan it was, or a carrier whose other half the agency keeps, applied and tidied by
// trueups.js and kept in the profile (each policy by a coded key).
function handleTrueups(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, was } = trueups.applyAction(profile.trueups, o);
      if (trueups.isEmptyState(state)) delete profile.trueups; else profile.trueups = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', was });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// New clients: one check-in call logged, a start day or phone number set, or Undo, applied and tidied by newclients.js and
// kept in the profile (each person by a coded id, never their name).
function handleNewClients(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = newclients.applyAction(profile.newclients, o);
      if (newclients.isEmptyState(state)) delete profile.newclients; else profile.newclients = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Call lists: a list saved, deleted or started again, how one call went, a client's labels, or Undo, applied and tidied by
// lists.js and kept in the profile (each client by a coded id, never their name).
function handleLists(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = lists.applyAction(profile.lists, o);
      if (lists.isEmptyState(state)) delete profile.lists; else profile.lists = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Lapses: one entry on a lapsed policy's save log at a time (a save call booked, no answer, saved, gone and why), applied
// and tidied by lapses.js and kept in the profile (each policy by a coded id, not the client's name or the policy number).
function handleLapses(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 1e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = lapses.applyAction(profile.lapses, o);
      if (lapses.isEmptyState(state)) delete profile.lapses; else profile.lapses = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Keep in touch: a birthday (the month and day only), a list of them, a touch logged, Remove / Undo, or a message
// template, applied and tidied by touch.js and kept in the profile (each client by a coded id, not their name).
function handleTouch(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 4e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const r = touch.applyAction(profile.touch, o);
      if (touch.isEmptyState(r.state)) delete profile.touch; else profile.touch = r.state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id: r.id || null, n: r.n == null ? null : r.n });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Applications: one added, changed, marked (not going ahead, paid in full, linked to a policy), removed or put back
// (Undo), applied and tidied by apps.js and kept in the profile (a client on the statements by a coded id, a policy by
// a key).
function handleApps(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 4e5) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const r = apps.applyAction(profile.apps, o);
      if (apps.isEmptyState(r.state)) delete profile.apps; else profile.apps = r.state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id: r.id || null });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

// Income planner: save, replace or delete one plan (how many policies a month of each line), applied and tidied by
// plan.js and kept in the profile. No client data in it.
function handlePlan(req, res) {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 2e4) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const cfg = loadConfig();
      const profile = (cfg.profile && typeof cfg.profile === 'object') ? cfg.profile : {};
      const { state, id } = plan.applyAction(profile.plan, o);
      if (plan.isEmptyState(state)) delete profile.plan; else profile.plan = state;
      cfg.profile = profile;
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', id, plans: state.s });
    } catch (e) {
      return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) });
    }
  });
}

const TAILNET_ONLY = process.env.ROOST_TAILNET_ONLY === '1';
// The phone-sync file (gzip, its ETag and statement count), from the data cache when nothing it uses has changed.
function cachedMobileSync() {
  const records = loadStatements(), cfg = loadConfig();
  const key = dataKey({ what: 'mobile-sync', statements: records.sig, config: cfg });
  const hit = dataCache.get(LOCAL, key);
  if (hit) return { ...hit, cache: 'hit' };
  const token = dataCache.begin(LOCAL);
  const sync = buildMobileSync(records), { recs, config, unread } = sync;
  const out = { count: recs.length, tag: tailnet.etagFor(JSON.stringify({ records: recs, config, unread, push: cfg.phone_push })), gz: recs.length ? mobileSyncGzip(sync) : null };
  dataCache.set(token, key, out, out.gz ? out.gz.length : 0);
  return { ...out, cache: 'miss' };
}
// "Look around with sample numbers" (samplebook.js): the same body for a made-up agent's book, no matter whose it is. Read
// and built when first asked for, once a day: its reminders and calls are set around today.
let sampleKept = null;
function sampleBody() {
  const day = dayStamp().slice(0, 10);
  if (!sampleKept || sampleKept.day !== day) {
    delete require.cache[require.resolve('./samplebook.js')];
    sampleKept = { day, body: Buffer.from(JSON.stringify(require('./samplebook.js').sample(day))) };
  }
  return sampleKept.body;
}
// The data every page shows (the body of /api/data), from the data cache when nothing it depends on has changed.
function cachedData(holder, keyOnly) {
  const records = loadStatements();
  // Optional holder "view": combine the personal + LLC books (default) or show just one.
  // Not persisted — it's a per-request lens, so a shared config.json stays untouched.
  const cfg = { ...loadConfig(), holder };
  const notice = SETTINGS.notice();
  const devAvail = devAvailable(), devOn = devAvail && process.env.DEV_UNLOCKED === '1';
  const key = dataKey({ what: 'data', statements: records.sig, config: cfg, today: dayStamp(), dev: [devAvail, devOn], notice });
  if (keyOnly) return { key };   // an open page asking whether its numbers are old
  const hit = dataCache.get(LOCAL, key);
  if (hit) return { body: hit, cache: 'hit', key };
  const token = dataCache.begin(LOCAL);
  const summary = buildSummary(records, cfg);
  summary.dev_available = devAvail;                 // a developer password is set up here
  if (records.unread.length) summary.unread_files = records.unread;   // there, but in no total: the page names them
  if (notice) summary.settings_notice = notice;      // config.json was damaged: the page says so
  summary.dev_unlocked = devOn;                     // persisted dev-messaging state
  const body = Buffer.from(JSON.stringify(summary));
  dataCache.set(token, key, body);
  return { body, cache: 'miss', key };
}
// Anything that can change what the pages show (every POST, and Organize when it moves files) drops the cache,
// both as it arrives and once it's answered.
function isWrite(req, url) {
  return (req.method !== 'GET' && req.method !== 'HEAD') || (url === '/api/organize' && /(?:^|&)apply=1(?:&|$)/.test(req.url.split('?')[1] || ''));
}
// What was logged, added or changed on the phone, taken into config.json. The phone has already put its changes together
// with the settings it last got from here (settingsmerge.js) and names them (`was`): if anything changed here since, it
// gets the newer ones back instead (409), puts it together again and asks once more. So neither side writes over the
// other. Only the settings a phone holds can change: never the statements, the folders, the AI key or who may sync.
function takePhoneSettings(req, res) {
  // A web page open on another of your devices can reach this address too. A page can't leave out Origin, and can't add
  // this header without being asked first, which nothing here answers.
  if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers['x-roost-phone'] !== '1') { req.resume(); return sendJson(res, 403, { status: 'error', message: 'Only the Roost app can send changes.' }); }
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > 4e6) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => {
    try {
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
      if (!isObj(o) || !isObj(o.config) || !/^[a-z0-9]{8,32}$/.test(String(o.push))) return sendJson(res, 400, { status: 'error', message: 'Those changes aren\u2019t readable.' });
      if (!(Number(o.settings_v) >= settingsmerge.SETTINGS_V)) return sendJson(res, 426, { status: 'error', message: 'Update Roost on this phone first; the changes stay here until then.' });
      const cfg = loadConfig(), now = settingsmerge.pick(cfg), next = settingsmerge.pick(o.config);
      if (!SETTINGS.known()) return sendJson(res, 503, { status: 'error', message: 'Roost on the desktop can\u2019t read its settings file right now. The changes stay on this phone.' });
      if (o.was !== phoneTag(cfg)) return sendJson(res, 409, { status: 'newer', config: now, ...phoneHead(cfg) });
      for (const k of Object.keys(next)) if (typeof next[k] !== 'object' || (now[k] !== undefined && Array.isArray(next[k]) !== Array.isArray(now[k]))) return sendJson(res, 400, { status: 'error', message: 'Those changes aren\u2019t readable.' });
      if (!Object.keys(next).length && Object.keys(now).length > 1) return sendJson(res, 400, { status: 'error', message: 'The phone sent no settings at all, so nothing here changed.' });   // a phone that lost its own
      for (const k of MOBILE_CFG_KEYS) if (next[k] === undefined) delete cfg[k]; else cfg[k] = next[k];
      cfg.phone_push = String(o.push);
      saveConfig(cfg);
      return sendJson(res, 200, { status: 'ok', ...phoneHead(cfg) });
    } catch (e) { return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) }); }
  });
}
// A statement added on the phone (shared from a mail there): the PDF, filed here like one dropped on the page. Same guard as the settings.
function takePhoneStatement(req, res) {
  if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers['x-roost-phone'] !== '1') { req.resume(); return sendJson(res, 403, { status: 'error', message: 'Only the Roost app can send statements.' }); }
  let name = 'statement.pdf'; try { name = decodeURIComponent(String(req.headers['x-roost-name'] || name)).replace(/[\r\n]/g, '').replace(/[\\/]/g, '_').slice(0, 200) || name; } catch {}
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > MAX_UPLOAD) req.destroy(); else chunks.push(c); });
  req.on('error', () => { try { res.end(); } catch {} });
  req.on('end', () => { const r = fileStatement(Buffer.concat(chunks), name); sendJson(res, r.code, r.body); });
}
// A photo of a receipt taken on the phone, under the id it has there. Same guard again.
function takePhoneReceipt(req, res) {
  if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers['x-roost-phone'] !== '1') { req.resume(); return sendJson(res, 403, { status: 'error', message: 'Only the Roost app can send photos.' }); }
  readBytes(req, res, receipts.MAX_BYTES + 1024, buf => keepReceipt(res, buf, String(req.headers['x-roost-name'] || '')));
}
function handleTailnet(req, res, tp) {
  if (req.method === 'POST' && tp === tailnet.SYNC_PATH) {
    const who = tailnet.checkTailnetRequest(req, loadConfig());
    if (!who.ok) { req.resume(); return sendJson(res, who.code, { status: 'error', message: who.message }); }
    if (/^image\/jpeg\b/i.test(req.headers['content-type'] || '')) return takePhoneReceipt(req, res);
    return /^application\/pdf\b/i.test(req.headers['content-type'] || '') ? takePhoneStatement(req, res) : takePhoneSettings(req, res);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { status: 'error', message: 'Read-only.' });
  const ok = tailnet.checkTailnetRequest(req, loadConfig());
  if (!SETTINGS.known()) return sendJson(res, 503, { status: 'error', message: 'Roost on the desktop can’t read its settings file right now. Nothing on this phone changed.' });
  if (!ok.ok) return sendJson(res, ok.code, { status: 'error', message: ok.message });
  const photo = new URLSearchParams(String(req.url).split('?')[1] || '').get('receipt'); if (photo != null) return sendReceipt(res, photo, 'That photo isn’t here.');
  if (tp === tailnet.PING_PATH) return sendJson(res, 200, { status: 'ok', app: 'Roost', host: require('os').hostname() });
  const sync = cachedMobileSync();
  if (!sync.count) return sendJson(res, 404, { status: 'error', message: 'No statements on the desktop yet.' });
  const head = { 'Cache-Control': 'no-store', ETag: sync.tag, 'X-Roost-Statements': String(sync.count), 'X-Data-Cache': sync.cache };
  if (req.headers['if-none-match'] === sync.tag) { res.writeHead(304, head); return res.end(); }
  res.writeHead(200, { ...head, 'Content-Type': 'application/gzip' });
  return res.end(req.method === 'HEAD' ? undefined : sync.gz);
}

const server = http.createServer((req, res) => {
  try {
    const url = req.url.split('?')[0];
    localguard.applyHeaders(req, res);
    // DNS rebinding: a page whose own domain name points at this computer is not answered (localguard.js).
    if (!localguard.hostAllowed(req.headers.host, () => loadConfig().allowed_hosts)) {
      req.resume();
      return sendJson(res, 403, { status: 'error', message: 'Roost only answers on this computer\u2019s own addresses. Add this name to "allowed_hosts" in config.json to use it.' });
    }
    // Phone sync over Tailscale (see tailnet.js). The background copy (ROOST_TAILNET_ONLY=1) answers nothing else.
    const tp = tailnet.pathOf(req.url);
    if (tp === tailnet.SYNC_PATH || tp === tailnet.PING_PATH) return handleTailnet(req, res, tp);
    // CSRF: another site can't make your browser change Roost's files or settings (localguard.js).
    if (url.startsWith('/api/') && localguard.crossSite(req)) {
      req.resume();
      return sendJson(res, 403, { status: 'error', message: 'This request came from another site, so Roost refused it.' });
    }
    if (TAILNET_ONLY) return sendJson(res, 404, { status: 'error', message: 'This Roost only serves phone sync.' });
    if (url.startsWith('/api/') && isWrite(req, url)) {
      dataCache.invalidate(LOCAL);
      res.on('finish', () => dataCache.invalidate(LOCAL));
      res.on('close', () => dataCache.invalidate(LOCAL));
    }
    if (url.startsWith('/api/') && saved.once('here', req, res)) return;
    if (url === '/' || url === '/index.html') {
      return fresh.page(res, APP_DIR);   // stamped with its build and never kept, so an open page can tell it is old (fresh.js)
    }
    if (url === fresh.PATH) return fresh.answer(res, APP_DIR);
    if (url === '/fresh.js') {   // an open page notices an update by itself: the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'fresh.js')));
    }
    if (url === '/steady.js') {   // a save waits out a bad connection: the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'steady.js')));
    }
    if (url === '/plan.js') {   // the income planner's projection runs in the page too (the same file as the server's)
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'plan.js')));
    }
    if (url === '/todos.js') {   // a to-do is read as it's typed, with the same file the server keeps the list with
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'todos.js')));
    }
    if (url === '/costs.js') {   // a drive or a cost is read as it's typed, with the same file the server keeps the log with
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'costs.js')));
    }
    if (url === '/card.js') {   // the agent's card as a code
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'card.js')));
    }
    if (url === '/leadread.js') {   // the people in a mail, a message or a list
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'leadread.js')));
    }
    if (url === '/receiptread.js') {   // what a receipt says, from the words on its photo
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'receiptread.js')));
    }
    if (url === '/sheetread.js') {   // a company's own commission list is read on the page; what's filed is a statement
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'sheetread.js')));
    }
    if (url === '/bankread.js') {   // a bank's list of charges is read on the page, so the file itself is never sent
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'bankread.js')));
    }
    if (url === '/lists.js') {   // who fits a call list is counted as its rules are tapped, with the same file the server keeps the lists with
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'lists.js')));
    }
    if (url === '/hotkeys.js') {   // the standard keys (F5 refreshes in place, Esc, Enter, Ctrl+F) and the right-click menu, the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'hotkeys.js')));
    }
    if (url === '/askbook.js') {   // a question in plain words, answered on the page (Search, Insights): the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'askbook.js')));
    }
    if (url === '/quickadd.js') {   // something to add, said in a line in Search: the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'quickadd.js')));
    }
    if (url === '/theirtime.js') {   // what time it is where a client lives, before they are called: the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'theirtime.js')));
    }
    if (url === '/happened.js') {   // what to do when a client's life changes: the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'happened.js')));
    }
    if (url === '/lite.js') {   // lite mode on slow computers (lite.js): the same file as HiStak's
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'lite.js')));
    }
    if (Object.hasOwn(VENDOR_FILES, url)) {   // Chart.js and the fonts, shipped with Roost (vendor/): versioned names, cached for good
      if (url === '/vendor/ocr-7.0.0/worker.min.js') res.setHeader('Content-Security-Policy', localguard.WORKER_CSP);
      res.writeHead(200, { 'Content-Type': VENDOR_FILES[url], 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(fs.readFileSync(path.join(APP_DIR, url.slice(1))));
    }
    if (url === '/api/upload' && req.method === 'POST') {
      return handleUpload(req, res);
    }
    if (url === '/api/organize') {
      return handleOrganize(req, res);
    }
    if (url === '/api/contact' && req.method === 'POST') {
      return handleContact(req, res);
    }
    if (url === '/api/downline-overrides' && req.method === 'POST') {
      return handleDownlineOverrides(req, res);
    }
    if (url === '/api/downline-hierarchy' && req.method === 'POST') {
      return handleDownlineHierarchy(req, res);
    }
    if (url === '/api/goals' && req.method === 'POST') {
      return handleGoals(req, res);
    }
    if (url === '/api/carrier-map' && req.method === 'POST') {
      return handleCarrierMap(req, res);
    }
    if (url === '/api/dismiss-gap' && req.method === 'POST') {
      return handleDismissGap(req, res);
    }
    if (url === '/api/set-aside' && req.method === 'POST') {
      return handleSetAside(req, res);
    }
    if (url === '/api/same-person' && req.method === 'POST') {
      return handleSamePerson(req, res);
    }
    if (url === '/api/annuities' && req.method === 'POST') {
      return handleAnnuities(req, res);
    }
    if (url === '/api/no-pay' && req.method === 'POST') {
      return handleNoPay(req, res);
    }
    if (url === '/api/contract' && req.method === 'POST') {
      return handleContract(req, res);
    }
    if (url === '/api/bring-back' && req.method === 'POST') {
      return handleBringBack(req, res);
    }
    if (url === '/api/ai-key' && req.method === 'POST') {
      return handleAiKey(req, res);
    }
    if (url === '/api/expenses' && req.method === 'POST') {
      return handleExpenses(req, res);
    }
    if (url === '/api/profile' && req.method === 'POST') {
      return handleProfile(req, res);
    }
    if (url === '/api/referrals' && req.method === 'POST') {
      return handleReferrals(req, res);
    }
    if (url === '/api/disputes' && req.method === 'POST') {
      return handleDisputes(req, res);
    }
    if (url === '/api/ready' && req.method === 'POST') {
      return handleReady(req, res);
    }
    if (url === '/api/t65' && req.method === 'POST') {
      return handleT65(req, res);
    }
    if (url === '/api/reviews' && req.method === 'POST') {
      return handleReviews(req, res);
    }
    if (url === '/api/prospects' && req.method === 'POST') {
      return handleProspects(req, res);
    }
    if (url === '/api/todos' && req.method === 'POST') {
      return handleTodos(req, res);
    }
    if (url === '/api/receipt' && (req.method === 'POST' || req.method === 'GET')) {
      return handleReceipt(req, res);
    }
    if (url === '/api/costs' && req.method === 'POST') {
      return handleCosts(req, res);
    }
    if (url === '/api/trueups' && req.method === 'POST') {
      return handleTrueups(req, res);
    }
    if (url === '/api/soa' && req.method === 'POST') {
      return handleSoa(req, res);
    }
    if (url === '/api/newclients' && req.method === 'POST') {
      return handleNewClients(req, res);
    }
    if (url === '/api/lists' && req.method === 'POST') {
      return handleLists(req, res);
    }
    if (url === '/api/lapses' && req.method === 'POST') {
      return handleLapses(req, res);
    }
    if (url === '/api/touch' && req.method === 'POST') {
      return handleTouch(req, res);
    }
    if (url === '/api/apps' && req.method === 'POST') {
      return handleApps(req, res);
    }
    if (url === '/api/plan' && req.method === 'POST') {
      return handlePlan(req, res);
    }
    if (url === '/api/data') {
      const params = new URLSearchParams(req.url.split('?')[1] || '');
      if (params.has('sample')) return send(res, 200, 'application/json', sampleBody());
      const d = cachedData(params.get('holder') || '__all__');
      res.setHeader('X-Data-Cache', d.cache);   // hit or miss (no data in it)
      res.setHeader('X-Data-Key', d.key);
      return send(res, 200, 'application/json', d.body);
    }
    if (url === '/api/data-key') {   // has anything the numbers are made from changed since the page read them? (fresh.js)
      const holder = new URLSearchParams(req.url.split('?')[1] || '').get('holder') || '__all__';
      return send(res, 200, 'application/json', JSON.stringify({ key: cachedData(holder, true).key }));
    }
    // Developer messaging unlock (Roost, local). Only exists when this computer's .env has DEV_UNLOCK_HASH (an scrypt
    // hash; the password itself is never stored or in source). The right password persists DEV_UNLOCKED=1 to .env so
    // it survives restarts; while on, Contact submissions get attention padding (see index.html).
    if (url === '/api/dev-unlock' && req.method === 'POST') {
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > 1e4) req.destroy(); else chunks.push(c); });
      req.on('error', () => {});
      req.on('end', () => {
        try {
          const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          if (o.action === 'lock') { upsertEnvVar('DEV_UNLOCKED', null); delete process.env.DEV_UNLOCKED; return sendJson(res, 200, { status: 'ok', unlocked: false }); }
          if (!devAvailable()) return sendJson(res, 200, { status: 'ok', unlocked: false, available: false, message: 'Developer mode isn’t set up on the computer Roost runs on.' });
          if (devGuesses.blocked()) return sendJson(res, 429, { status: 'error', unlocked: false, message: 'Too many wrong passwords. Try again in a few minutes.' });
          if (localsecrets.verifyPassword(typeof o.password === 'string' ? o.password : '', process.env.DEV_UNLOCK_HASH)) {
            devGuesses.reset(); upsertEnvVar('DEV_UNLOCKED', '1'); process.env.DEV_UNLOCKED = '1'; return sendJson(res, 200, { status: 'ok', unlocked: true });
          }
          devGuesses.miss();
          return sendJson(res, 200, { status: 'ok', unlocked: false, message: 'Incorrect password.' });
        } catch (e) { return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) }); }
      });
      return;
    }
    // AI insights (optional, local-by-default): rule-based anomalies always; LLM summary/chat only
    // if a key is set (ANTHROPIC_API_KEY env var or "ai_key" in config.json). The digest is built
    // server-side from your own statements — nothing leaves the machine unless a key is set.
    if (url === '/api/ai' && req.method === 'POST') {
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > 1e6) req.destroy(); else chunks.push(c); });
      req.on('error', () => {});
      req.on('end', async () => {
        let o = {}; try { o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch {}
        try {
          const cfg = loadConfig(); ai.setKey(cfg.ai_key);
          const summary = o.mode === 'anomalies' && /[?&]sample=/.test(req.url) ? JSON.parse(sampleBody()) : buildSummary(loadStatements(), cfg);
          if (o.mode === 'anomalies') return sendJson(res, 200, { configured: ai.isConfigured(), anomalies: ai.anomalies(summary) });
          if (o.mode === 'ask') return sendJson(res, 200, await ai.ask(summary, o.question));
          return sendJson(res, 200, await ai.summary(summary));
        } catch (e) { return sendJson(res, 200, { configured: ai.isConfigured(), error: String((e && e.message) || e), anomalies: [] }); }
      });
      return;
    }
    // "Save phone sync file": the same roost-sync.json.gz a scan writes into mobile_sync_dir, as a
    // download, for people without a cloud-synced folder (save it anywhere the phone can reach).
    // Phone sync folder (config.json "mobile_sync_dir"): GET shows it, POST {dir} sets it ("" turns it
    // off) and writes roost-sync.json.gz there right away. Only this computer may change it.
    if (url === '/api/mobile-sync-dir') {
      const info = () => {
        const d = loadConfig().mobile_sync_dir;
        if (!d) return { dir: '' };
        const dir = path.resolve(HERE, d), file = path.join(dir, MOBILE_SYNC_FILE);
        let saved = null; try { saved = new Date(fs.statSync(file).mtimeMs).toISOString(); } catch {}
        return { dir, file, folder_found: fs.existsSync(dir), saved };
      };
      if (req.method !== 'POST') return sendJson(res, 200, info());
      const ra = req.socket.remoteAddress || '';
      if (!/^(127\.|::1$|::ffff:127\.)/.test(ra)) return sendJson(res, 403, { status: 'error', message: 'Set the phone sync folder on the computer running Roost.' });
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > 1e4) req.destroy(); else chunks.push(c); });
      req.on('error', () => {});
      req.on('end', () => {
        try {
          const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const dir = String(o.dir || '').trim().replace(/^"(.*)"$/, '$1');
          if (dir && !path.isAbsolute(dir)) return sendJson(res, 400, { status: 'error', message: 'Use the full folder path, like C:\\Users\\you\\Google Drive\\Roost.' });
          if (dir) { let st = null; try { st = fs.statSync(dir); } catch {} if (!st || !st.isDirectory()) return sendJson(res, 400, { status: 'error', message: 'That folder doesn\u2019t exist: ' + dir }); }
          const raw = loadConfig();
          if (dir) raw.mobile_sync_dir = dir; else delete raw.mobile_sync_dir;
          saveConfig(raw);
          if (dir) loadStatements();          // scans, then writes roost-sync.json.gz into the folder
          return sendJson(res, 200, { status: 'ok', ...info() });
        } catch (e) { return sendJson(res, 400, { status: 'error', message: String((e && e.message) || e) }); }
      });
      return;
    }
    if (url === '/api/mobile-sync') {
      const sync = cachedMobileSync();
      if (!SETTINGS.known()) return sendJson(res, 503, { status: 'error', message: 'Roost can’t read its settings file right now. Try again in a moment.' });
      if (!sync.count) return sendJson(res, 404, { status: 'error', message: 'No statements yet. Add your statement PDFs first.' });
      res.writeHead(200, {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${MOBILE_SYNC_FILE}"`,
        'Cache-Control': 'no-store',
      });
      return res.end(sync.gz);
    }
    if (url === '/api/export/zip') {
      const stamp = fileDay();
      const { zip } = buildExportZip(loadStatements(), loadConfig(), stamp, C => costs.receiptEntries(C, todos.plainName, receiptBox().load), statementPdfs());
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="roost-export-${stamp}.zip"` });
      return res.end(zip);
    }
    if (url === '/api/export') {
      const records = loadStatements();
      const buf = buildWorkbook(buildSummary(records, loadConfig()));
      const stamp = fileDay();
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="commissions-${stamp}.xlsx"`,
      });
      return res.end(buf);
    }
    send(res, 404, 'text/plain', 'Not found');
  } catch (e) {
    send(res, 500, 'application/json', JSON.stringify({ error: String((e && e.message) || e) }));
  }
});

// Listens on this computer only (127.0.0.1): Roost has no sign-in, so anyone who could reach it could read every
// client and statement. ROOST_HOST=0.0.0.0 opts in to sharing it with your local network.
server.listen(PORT, process.env.ROOST_HOST || '127.0.0.1', () => {
  console.log((TAILNET_ONLY ? 'Roost phone sync running at  http://127.0.0.1:' : 'Roost running at  http://127.0.0.1:') + PORT);
  console.log('Scanning year folders under:', statementsDir());
  // Parse statements once at startup so the cache is warm and the per-client
  // spreadsheets under Commissions/Clients/ are generated right away.
  try { loadStatements(); } catch (e) { console.warn('  Startup scan failed:', e.message); }
});
