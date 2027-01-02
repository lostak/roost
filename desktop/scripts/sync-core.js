// Copies Roost's app files from the repo root into desktop/core so the Windows app ships the exact same
// server, parser and dashboard as Start-Roost.bat. Run before `npm start` or `npm run dist` (both do it).
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const out = path.resolve(__dirname, "..", "core");
const FILES = ["server.js", "parser.js", "aggregate.js", "ai.js", "cmsmax.js", "trueups.js", "askbook.js", "quickadd.js", "theirtime.js", "happened.js", "rhythm.js", "firstyear.js", "nopay.js", "annuity.js", "paidtwice.js", "growth.js", "contract.js", "premiums.js", "keep.js", "mednum.js", "clients.js", "followups.js", "seasons.js", "rates.js", "referrals.js", "cbwatch.js", "paycal.js", "switches.js", "fucheck.js", "disputes.js", "scorecard.js", "ready.js", "t65.js", "reviews.js", "plan.js", "hotkeys.js", "lite.js", "fresh.js", "steady.js", "prospects.js", "lapses.js", "touch.js", "apps.js", "todos.js", "costs.js", "receiptread.js", "leadread.js", "card.js", "bankread.js", "sheetread.js", "receipts.js", "soa.js", "newclients.js", "lists.js", "agenda.js", "aside.js", "sameperson.js", "bringback.js", "samplebook.js", "pdftext.js", "xlsxlite.js", "ziplite.js", "tailnet.js", "localguard.js", "localsecrets.js", "datacache.js", "safestore.js", "settingsfile.js", "settingsmerge.js", "index.html", "roost-logo.svg"];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of FILES) {
  const src = path.join(root, f);
  if (!fs.existsSync(src)) { console.error("missing " + f); process.exit(1); }
  fs.copyFileSync(src, path.join(out, f));
}
// Chart.js and the fonts (with their licenses) ship with the app, so the dashboard works offline and needs no CDN.
const vendor = path.join(root, "vendor");
if (!fs.existsSync(path.join(vendor, "chart.umd-4.4.1.js"))) { console.error("missing vendor/chart.umd-4.4.1.js"); process.exit(1); }
fs.cpSync(vendor, path.join(out, "vendor"), { recursive: true });
// Record which commit this build came from, so bug reports from the app name the exact code.
let commit = process.env.GITHUB_SHA || "";
if (!commit) { try { commit = require("node:child_process").execSync("git rev-parse HEAD", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {} }
fs.writeFileSync(path.join(out, "build-info.json"), JSON.stringify({ commit: commit || "unknown" }));
console.log(`synced ${FILES.length} files and vendor/ into desktop/core (${(commit || "unknown").slice(0, 7)})`);
