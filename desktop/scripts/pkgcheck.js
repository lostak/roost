// Package check: every file the app loads must be inside the installed app.
// The same file ships in My Life (my-life/desktop/scripts), Roost (roost/desktop/scripts), Video Studio
// (power-hour/studio/scripts), Gertrude (scripts) and HiStak (scripts); keep the copies identical.
//
// Dec 20 2026: My Life for Windows crashed on launch with "Cannot find module './glance'". main.js required
// ./glance, but package.json build.files listed every file by name and glance.js was never added, so every build
// from Dec 18 on was missing it. Nothing checked the packaged app, and because the crash came before the self-updater
// started, the broken copies could not update themselves.
//
// Two checks, both following the code from the app's entry ("main" in package.json):
//   checkSource(appDir)   before a build: every file reached is in build.files, every package required is in
//                         "dependencies" (devDependencies are not packaged), every local file named exists.
//   checkPacked(reader)   after a build (electron-builder afterPack): every file reached is in app.asar.
// What counts as "reached": require("./x") / require("../x"), path.join(__dirname, "a", "b") whose parts are all
// plain strings (pages, preload, icons), and the scripts/styles/images a reached .html page names by relative path.
// Files reached are followed too, so a module required by a module counts.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { builtinModules } = require("node:module");

const BUILTIN = new Set(builtinModules.flatMap((m) => [m, m.replace(/^node:/, "")]));
const ALWAYS_THERE = new Set(["electron", "original-fs"]);
const SHIPPED = /\.(c|m)?js$|\.(html?|css|png|ico|svg|jpe?g|gif|webp|woff2?|ttf|wasm|node)$/i;

/** electron-builder "files" pattern -> RegExp over a forward-slash path relative to the app folder. */
function globToRegExp(pat) {
  let p = pat.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*" && p[i + 1] === "*") {
      const slash = p[i + 2] === "/";
      re += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{") { const end = p.indexOf("}", i); re += "(?:" + p.slice(i + 1, end).split(",").map(esc).join("|") + ")"; i = end; }
    else re += esc(c);
  }
  // a plain folder name ("renderer") packs the whole folder
  return new RegExp("^" + re + "(?:/.*)?$");
}
function esc(s) { return s.replace(/[.+^$()|[\]\\{}]/g, "\\$&"); }

/** True when electron-builder would pack rel (forward slashes) with these "files" patterns (last match wins). */
function isPacked(rel, files) {
  if (rel === "package.json") return true;
  if (!Array.isArray(files) || !files.length) return !/^(node_modules|dist)\//.test(rel); // default: everything
  let inc = false;
  for (const f of files) {
    const pat = typeof f === "string" ? f : null;
    if (!pat) continue;
    if (pat.startsWith("!")) { if (globToRegExp(pat.slice(1)).test(rel)) inc = false; }
    else if (globToRegExp(pat).test(rel)) inc = true;
  }
  return inc;
}

/** What one source file loads: local requires, packages, and __dirname paths built from plain strings. */
function refsOf(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const local = [], packages = [], files = [];
  for (const m of code.matchAll(/\brequire\(\s*(["'])([^"'`]+)\1\s*\)/g)) {
    const spec = m[2];
    if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") local.push(spec);
    else if (!spec.startsWith("node:")) packages.push(spec); // node:sqlite etc. are built in, some only with the prefix
  }
  // path.join(__dirname, "build", "icon.png"), also with a choice of two strings: x ? "icon.ico" : "icon.png",
  // and through a folder constant: const CORE = path.join(__dirname, "core"); ... path.join(CORE, "server.js")
  const base = new Map([["__dirname", []]]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*path\.(?:join|resolve)\(\s*__dirname\s*,((?:\s*(["'])[^"'`]*\3\s*,?)+)\)/g)) {
    base.set(m[1], [...m[2].matchAll(/(["'])([^"'`]*)\1/g)].map((x) => x[2]));
  }
  for (const m of code.matchAll(/path\.(?:join|resolve)\(\s*([A-Za-z_$][\w$]*)\s*,([^()]*)\)/g)) {
    if (!base.has(m[1])) continue;
    let combos = [base.get(m[1])];
    for (const arg of m[2].split(",").map((a) => a.trim())) {
      const lit = arg.match(/^(["'])([^"'`]*)\1$/);
      const pick = arg.match(/\?\s*(["'])([^"'`]*)\1\s*:\s*(["'])([^"'`]*)\3$/);
      const opts = lit ? [lit[2]] : pick ? [pick[2], pick[4]] : null;
      if (!opts) { combos = null; break; }
      combos = combos.flatMap((c) => opts.map((o) => [...c, o]));
    }
    if (combos) for (const c of combos) files.push(c.join("/"));
  }
  return { local, packages, files };
}

/** Local files a page loads: <script src>, <link href>, <img src> that are plain relative paths. */
function htmlRefsOf(html) {
  const out = [];
  const body = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const m of body.matchAll(/<(?:script|link|img|iframe|source)\b[^>]*?\s(?:src|href)\s*=\s*(["'])([^"']+)\1/gi)) {
    const u = m[2].split(/[?#]/)[0];
    if (!u || /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith("//") || u.startsWith("/") || u.includes("${")) continue;
    out.push(u);
  }
  return out;
}

/** "@scope/name/sub" -> "@scope/name", "name/sub" -> "name". */
function packageName(spec) {
  const parts = spec.replace(/^node:/, "").split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

const norm = (p) => path.posix.normalize(p.replace(/\\/g, "/")).replace(/^\.\//, "");

/** Node's resolution for a relative require: x, x.js, x.json, x/index.js, or x/package.json main. */
function resolveLocal(fromRel, spec, exists, read) {
  const base = norm(path.posix.join(path.posix.dirname(fromRel), spec));
  const tries = [base, base + ".js", base + ".json", base + ".node"];
  for (const t of tries) if (exists(t) === "file") return t;
  if (exists(base) === "dir") {
    try { const m = JSON.parse(read(base + "/package.json")).main; if (m) { const r = resolveLocal(base + "/package.json", "./" + m, exists, read); if (r) return r; } } catch { /* no package.json */ }
    for (const t of [base + "/index.js", base + "/index.json"]) if (exists(t) === "file") return t;
  }
  return null;
}

/**
 * Walks from the entry. reader = { exists(rel) -> "file" | "dir" | null, read(rel) -> string }.
 * Returns { reached: [rel], missing: [{ file, from, spec }], packages: [{ name, from }] }.
 */
function walk(entry, reader, skip = () => false) {
  const reached = new Set(), missing = [], packages = [];
  const queue = [norm(entry)];
  if (reader.exists(queue[0]) !== "file") return { reached: [], missing: [{ file: queue[0], from: "package.json", spec: "main" }], packages };
  while (queue.length) {
    const rel = queue.shift();
    if (reached.has(rel) || skip(rel)) continue;
    reached.add(rel);
    const isHtml = /\.html?$/.test(rel);
    if (!/\.(c|m)?js$/.test(rel) && !isHtml) continue;
    let src; try { src = reader.read(rel); } catch { continue; }
    if (isHtml) {
      for (const f of htmlRefsOf(src)) {
        const target = norm(path.posix.join(path.posix.dirname(rel), f));
        if (reader.exists(target) === "file") queue.push(target); else if (!skip(target)) missing.push({ file: target, from: rel, spec: f });
      }
      continue;
    }
    const r = refsOf(src);
    for (const spec of r.local) {
      const hit = resolveLocal(rel, spec, reader.exists, reader.read);
      if (hit) queue.push(hit); else if (!skip(norm(path.posix.join(path.posix.dirname(rel), spec)))) missing.push({ file: norm(path.posix.join(path.posix.dirname(rel), spec)), from: rel, spec });
    }
    for (const f of r.files) {
      const target = norm(path.posix.join(path.posix.dirname(rel), f));
      const kind = reader.exists(target);
      if (kind === "file") queue.push(target);
      // a missing data folder or .json is usually made at run time; code, pages and images must ship
      else if (kind !== "dir" && !skip(target) && SHIPPED.test(target)) missing.push({ file: target, from: rel, spec: f });
    }
    for (const spec of r.packages) packages.push({ name: packageName(spec), from: rel });
  }
  return { reached: [...reached].sort(), missing, packages };
}

const diskReader = (root) => ({
  exists: (rel) => { try { const s = fs.statSync(path.join(root, rel)); return s.isDirectory() ? "dir" : "file"; } catch { return null; } },
  read: (rel) => fs.readFileSync(path.join(root, rel), "utf8"),
});

/** Before a build: problems (plain sentences) for an app folder with a package.json. */
function checkSource(appDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(appDir, "package.json"), "utf8"));
  const files = pkg.build && pkg.build.files;
  const deps = new Set(Object.keys(pkg.dependencies || {}));
  const dev = new Set(Object.keys(pkg.devDependencies || {}));
  const w = walk(pkg.main || "index.js", diskReader(appDir), devOnly(pkg));
  const problems = [];
  for (const m of w.missing) problems.push(`${m.from} loads ${m.spec}, but ${m.file} does not exist`);
  for (const rel of w.reached) if (!isPacked(rel, files)) problems.push(`${rel} is loaded by the app but is not in package.json build.files, so the installed app would not have it`);
  const seen = new Set();
  for (const p of w.packages) {
    if (BUILTIN.has(p.name) || ALWAYS_THERE.has(p.name) || seen.has(p.name)) continue;
    seen.add(p.name);
    if (!deps.has(p.name)) problems.push(`${p.from} requires "${p.name}", which is ${dev.has(p.name) ? "only a devDependency (not packaged)" : "not in dependencies"}`);
  }
  return { problems, reached: w.reached };
}

/**
 * package.json "pkgcheck": { "devOnly": ["scripts/**"] }: files only loaded by test/screenshot code behind a flag.
 * They are not followed and need not be packaged.
 */
function devOnly(pkg) {
  const pats = ((pkg && pkg.pkgcheck && pkg.pkgcheck.devOnly) || []).map(globToRegExp);
  return (rel) => pats.some((re) => re.test(rel));
}

/** After a build: problems for a packaged app, given a reader over its files (asar or folder). */
function checkPacked(reader, sourcePkg = null) {
  let pkg; try { pkg = JSON.parse(reader.read("package.json")); } catch { return { problems: ["the package has no package.json"], reached: [] }; }
  const w = walk(pkg.main || "index.js", reader, devOnly(sourcePkg || pkg));
  const problems = w.missing.map((m) => `${m.from} loads ${m.spec}, but ${m.file} is not in the package`);
  const seen = new Set();
  for (const p of w.packages) {
    if (BUILTIN.has(p.name) || ALWAYS_THERE.has(p.name) || seen.has(p.name)) continue;
    seen.add(p.name);
    if (!reader.exists("node_modules/" + p.name)) problems.push(`${p.from} requires "${p.name}", but node_modules/${p.name} is not in the package`);
  }
  return { problems, reached: w.reached };
}

/** Reader over an app.asar (with its .unpacked folder beside it). */
function asarReader(asarFile, asar) {
  const list = new Map();
  for (const f of asar.listPackage(asarFile, { isPack: false })) list.set(norm(f.replace(/^[\\/]/, "")), "file");
  for (const rel of [...list.keys()]) { let d = path.posix.dirname(rel); while (d && d !== "." && !list.has(d)) { list.set(d, "dir"); d = path.posix.dirname(d); } }
  // listPackage lists folders too; a folder is anything that has an entry under it
  for (const rel of [...list.keys()]) { const d = path.posix.dirname(rel); if (d !== "." && list.get(d) === "file") list.set(d, "dir"); }
  return {
    exists: (rel) => list.get(norm(rel)) || null,
    read: (rel) => {
      try { return asar.extractFile(asarFile, norm(rel)).toString("utf8"); }
      catch (e) { const u = path.join(asarFile + ".unpacked", rel); if (fs.existsSync(u)) return fs.readFileSync(u, "utf8"); throw e; }
    },
  };
}

/** electron-builder afterPack: fails the build when the packed app would not start. */
async function afterPack(context) {
  const res = path.join(context.appOutDir, context.electronPlatformName === "darwin" ? `${context.packager.appInfo.productFilename}.app/Contents/Resources` : "resources");
  const asarFile = path.join(res, "app.asar");
  const reader = fs.existsSync(asarFile) ? asarReader(asarFile, require("@electron/asar")) : diskReader(path.join(res, "app"));
  let src = null;
  try { src = JSON.parse(fs.readFileSync(path.join(context.packager.projectDir, "package.json"), "utf8")); } catch { /* use the packed one */ }
  const { problems, reached } = checkPacked(reader, src);
  if (problems.length) throw new Error("Package check failed, the installed app would not start:\n- " + problems.join("\n- "));
  console.log(`  • package check: ${reached.length} files the app loads are all in the package`);
}

module.exports = { globToRegExp, isPacked, refsOf, htmlRefsOf, packageName, resolveLocal, walk, diskReader, asarReader, devOnly, checkSource, checkPacked, afterPack };

if (require.main === module) {
  const dir = path.resolve(process.argv[2] || path.join(__dirname, ".."));
  const { problems, reached } = checkSource(dir);
  if (problems.length) { console.error("Package check failed:\n- " + problems.join("\n- ")); process.exit(1); }
  console.log(`package check: ${reached.length} files the app loads are all in build.files`);
}
