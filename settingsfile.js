'use strict';
// config.json holds everything you type into Roost: goals, expenses, to-dos, prospects, referrals, reviews, call
// marks. Every save reads the whole file, changes one part and writes it all back, so a file that can't be read must
// never be taken for an empty one: the next click would save that emptiness over years of notes.
//   - a save replaces the file in one step (safestore.js), so a crash can't leave half of it;
//   - config-backups/ keeps the newest good copy and one from the start of each of the last 14 days it changed;
//   - a damaged file (cut short, blank, a typo made by hand) is read from the newest good copy, and is set aside as
//     config-damaged-….json before anything is written over it;
//   - a file that's there but can't be opened right now is never written over.
// The copies leave out the AI key: clearing it in Roost clears it everywhere.
const fs = require('fs');
const path = require('path');
const { writeFileAtomic, retry, dayStamp, datedCopies, pruneCopies } = require('./safestore.js');

const KEEP_DAYS = 14;
const PRIVATE = ['ai_key'];
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// The settings in a file's text, or null when it's damaged. Notepad and PowerShell can put a mark (BOM) in front.
function parseSettings(text) {
  try { const v = JSON.parse(String(text).replace(/^\uFEFF/, '')); return isObject(v) ? v : null; } catch { return null; }
}

function settingsFile(file, { warn = console.warn, now = () => new Date(), read = fs.readFileSync } = {}) {
  const dir = path.join(path.dirname(file), 'config-backups'), latest = path.join(dir, 'latest.json');
  let kept = null;        // the text the copies were last made from
  let good = null;        // the last settings read or saved, as text
  let told = '';          // one warning per problem, not one per read
  // False while load() gives a stand-in (the file can't be opened, or is damaged with no copy) instead of your settings.
  // Nothing should be sent on from that: the phone would take "no goals" for the news.
  let known = true;
  let notice = null;      // what the page tells the person, while it's true
  const tell = (key, msg) => { if (told !== key) { told = key; warn('  ' + msg); } };

  function look() {
    let text;
    try { text = retry(() => read(file, 'utf8')); }
    catch (e) { return e.code === 'ENOENT' ? { state: 'missing' } : { state: 'locked', error: e }; }
    const cfg = parseSettings(text);
    return cfg ? { state: 'ok', text, cfg } : { state: 'damaged', text };
  }
  function copyFor(cfg) { const c = { ...cfg }; for (const k of PRIVATE) delete c[k]; return JSON.stringify(c, null, 2); }
  // The copies are a safety net: a problem making one never gets in the way of the save itself.
  // `before`: this is how the file stood before a save, so it's the day's copy if there's none yet.
  function keep(cfg, text, before) {
    if ((text === kept && !before) || !Object.keys(cfg).length) return;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const body = copyFor(cfg), today = path.join(dir, `config-${dayStamp(now())}.json`);
      const same = (f) => { try { return fs.readFileSync(f, 'utf8') === body; } catch { return false; } };
      if (before && !fs.existsSync(today) && !same(datedCopies(dir, 'config-', '.json')[0] || today)) { writeFileAtomic(today, body, { mode: 0o600 }); pruneCopies(dir, 'config-', '.json', KEEP_DAYS); }
      if (!same(latest)) writeFileAtomic(latest, body, { mode: 0o600 });
      kept = text;
    } catch (e) { tell('keep' + e.code, 'Could not keep a copy of config.json: ' + e.message); }
  }
  function newestCopy() {
    for (const f of [latest, ...datedCopies(dir, 'config-', '.json')]) {
      try { const cfg = parseSettings(fs.readFileSync(f, 'utf8')); if (cfg) return { cfg, at: fs.statSync(f).mtime }; } catch {}
    }
    return null;
  }

  function load() {
    const f = look(); known = true;
    if (f.state === 'ok') { notice = notice && notice.saved ? notice : null; told = ''; good = f.text; keep(f.cfg, f.text); return f.cfg; }
    if (f.state === 'missing') { good = null; return {}; }
    if (f.state === 'locked') {
      tell('locked', `config.json can't be opened right now (${f.error.code}); using what Roost last read.`);
      known = !!good;
      return good ? parseSettings(good) : {};
    }
    const copy = newestCopy(); known = !!copy;
    notice = { kind: copy ? 'restored' : 'damaged', at: copy ? copy.at.toISOString() : null };
    tell('damaged', copy ? `config.json is damaged; using the copy from ${copy.at.toLocaleString()}.` : 'config.json is damaged and there is no copy of it yet; starting from defaults.');
    return copy ? copy.cfg : {};
  }

  function save(cfg) {
    const f = look();
    if (f.state === 'locked' && !good) throw new Error('Roost can’t open its settings file right now, so nothing was saved. Try again in a moment.');
    if (f.state === 'damaged') {
      const n = now(), p = (x) => String(x).padStart(2, '0');
      const aside = path.join(path.dirname(file), `config-damaged-${dayStamp(n)}-${p(n.getHours())}${p(n.getMinutes())}${p(n.getSeconds())}.json`);
      retry(() => fs.copyFileSync(file, aside));    // if it can't be set aside, it isn't written over either
      warn(`  The damaged config.json was kept as ${path.basename(aside)}.`);
      if (notice) notice = { ...notice, saved: path.basename(aside) };
    }
    if (f.state === 'ok') keep(f.cfg, f.text, true);
    const text = JSON.stringify(cfg, null, 2);
    writeFileAtomic(file, text);
    good = text; told = '';
    keep(cfg, text);
  }

  return { load, save, notice: () => notice, known: () => known, dir };
}

module.exports = { settingsFile, parseSettings, KEEP_DAYS };
