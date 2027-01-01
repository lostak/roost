// Builds the page the Android app shows: Roost Mobile (../../mobile/build.js, i.e. Roost's own
// dashboard and modules) plus android-shim.js. Chart.js and the fonts come inlined from Roost's vendor/ folder
// (mobile/build.js), so charts work offline.
//   node android/scripts/build-web.js        (needs mobile/vendor: see mobile/README.md)
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { applyAndroidWording } = require("./android-wording.js");

const root = path.resolve(__dirname, "..", "..");
const mobile = path.join(root, "mobile");

// The whole page as one HTML string (test/phone-app.test.js opens it at phone size). `tmp` is where Roost Mobile's
// build writes its page first; it is removed afterwards.
function buildAndroidPage(tmp = path.join(mobile, "dist", "android-base.html"), quiet = false) {
  try { execFileSync(process.execPath, [path.join(mobile, "build.js"), root, tmp], { stdio: quiet ? "pipe" : "inherit" }); }
  catch (e) { const err = new Error("Roost Mobile build failed" + (e.stderr ? ": " + String(e.stderr).trim() : "")); err.status = e.status || 1; throw err; }

  // Sync & data wording for the desktop-over-Tailscale flow (see android-wording.js).
  let html = applyAndroidWording(fs.readFileSync(tmp, "utf8"));
  fs.rmSync(tmp, { force: true });
  const shim = fs.readFileSync(path.join(__dirname, "..", "web", "android-shim.js"), "utf8");

  // The shim must run before any of the page's scripts.
  const head = html.indexOf("<head>");
  if (head < 0) throw new Error("no <head> in the Roost Mobile build");
  html = html.slice(0, head + 6) + "\n<script>\n" + shim.replace(/<\/script/gi, "<\\/script") + "\n</script>\n" + html.slice(head + 6);

  // Nothing may come from another site: Chart.js and the fonts are inlined by mobile/build.js.
  if (/https:\/\/(cdnjs\.cloudflare\.com|fonts\.googleapis\.com)/.test(html)) throw new Error("the page still links a CDN");
  return html;
}
module.exports = { buildAndroidPage };

if (require.main === module) {
  let html;
  try { html = buildAndroidPage(); } catch (e) { if (e.status) process.exit(e.status); throw e; }   // build.js already said what went wrong
  const out = path.join(__dirname, "..", "app", "src", "main", "assets", "www");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "index.html"), html);
  // the receipt reader and what opens a receipt's PDF, loaded by the page with the first one
  fs.rmSync(path.join(out, "vendor"), { recursive: true, force: true });
  for (const v of ["vendor/ocr-7.0.0", "vendor/pdf-5.7.284"]) fs.cpSync(path.join(root, v), path.join(out, v), { recursive: true });
  for (const f of ["receiptread.js", "bankread.js", "sheetread.js", "leadread.js", "card.js"]) fs.copyFileSync(path.join(root, f), path.join(out, f));
  fs.rmSync(path.join(out, "chart.umd.js"), { force: true });   // older builds shipped it as a separate file
  console.log(`android web assets: ${(html.length / 1024).toFixed(0)} KB -> ${path.relative(root, out)}`);
}
