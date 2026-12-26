// Never an old page (Dec 26 2026). The same file in Roost and HiStak (test/parity.test.js); the server and the page use it.
// A phone keeps a tab open for days, and brings a closed one back from its own copy. Neither page noticed that the
// server had been updated, so it went on running the old script against the new server until someone refreshed it.
//  - server: page() sends the page with no-store and stamps it with its build (a digest of the page's own files);
//    answer() tells which build it would send now, at /build.json.
//  - page: asks when it comes back to the front after a minute away, and every ten minutes. A newer build is moved into
//    by reloading, on the same view and at the same place, but only when nothing would be lost (safe()): nothing being
//    typed, no box open, no call mode, nothing loading; and in the middle of a visit only after two quiet minutes.
//  - the numbers too: the page hands over how to tell that its data is old and how to read it again (data()). A call
//    logged on the phone, or a new day, then shows on the computer that was left open, under the same rules and in place.
//    Only asked when someone is there: coming back, or after a touch since the last ask. A page left alone asks nothing,
//    so it can't keep a sign-in alive.
// A page without a stamp has no server behind it (Roost for Android, a demo file): there this does nothing.
(function (root) {
  'use strict';
  const PATH = '/build.json';
  const AWAY = 60e3, EVERY = 10 * 60e3, RETRY = 30e3, IDLE = 2 * 60e3;

  if (typeof module !== 'undefined' && module.exports) {
    const crypto = require('crypto'), fs = require('fs'), path = require('path');
    const known = new Map();   // folder -> { sig, build }: hashed again only when a file changed
    const filesOf = html => ['index.html'].concat((html.match(/<(?:script|link)\b[^>]*>/g) || [])
      .map(t => (t.match(/\s(?:src|href)="\/?([\w./-]+\.(?:js|css))"/) || [])[1]).filter(Boolean));
    const sigOf = (dir, files) => files.map(f => { try { const s = fs.statSync(path.join(dir, f)); return f + ':' + s.size + ':' + s.mtimeMs; } catch (e) { return f + ':-'; } }).join('|');
    function build(dir) {
      const had = known.get(dir);
      if (had && had.sig === sigOf(dir, had.files)) return had.build;
      const files = filesOf(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')), sig = sigOf(dir, files), h = crypto.createHash('sha256');
      for (const f of files) { h.update(f + '\0'); try { h.update(fs.readFileSync(path.join(dir, f))); } catch (e) { h.update('-'); } }
      const b = h.digest('hex').slice(0, 16);
      known.set(dir, { files: files, sig: sig, build: b });
      return b;
    }
    const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
    module.exports = { PATH: PATH, build: build, filesOf: filesOf,
      page(res, dir) {
        const b = build(dir), html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
        res.writeHead(200, HEAD);
        res.end(html.replace(/<head>/, '<head><meta name="build" content="' + b + '">'));
      },
      answer(res, dir) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ build: build(dir) }));
      } };
    return;
  }

  const meta = document.querySelector('meta[name="build"]'), mine = meta && meta.content;
  if (!mine || !/^https?:$/.test(location.protocol)) return;
  const store = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } }, del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* private mode */ } } };
  let next = '', hiddenAt = 0, touched = Date.now(), typed = [];
  let data = null, stale = false, asked = Date.now(), taking = null;
  const seen = el => !!(el && el.isConnected && el.getClientRects().length);
  const texty = el => !!el && (el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range)$/.test(el.type)));
  const says = el => String(el.isContentEditable ? el.textContent : el.value).trim();

  function safe() {
    if (document.body.classList.contains('cm-on')) return false;                                  // call mode
    if (texty(document.activeElement) && seen(document.activeElement)) return false;
    if (typed.some(el => seen(el) && says(el))) return false;                                     // written, perhaps not saved
    return ![...document.querySelectorAll('[aria-modal="true"],dialog[open],[aria-busy="true"],.busy,.spinner')].some(seen);
  }
  function move() {
    if (!next || !safe()) return false;
    if (store.get('fresh.tried') === next) return false;     // once per build: never a page that reloads for ever
    store.set('fresh.tried', next);
    store.set('fresh.y', JSON.stringify([location.hash, Math.round(scrollY)]));
    location.reload();
    return true;
  }
  async function ask() {
    try {
      const r = await fetch(PATH, { cache: 'no-store' });
      const b = r.ok && (await r.json()).build;
      next = b && b !== mine ? b : '';
    } catch (e) { /* no signal, or the server is restarting: the next ask */ }
    return next;
  }
  // The page's own numbers: { old(): is there newer data (a promise), take(): read it again in place }.
  async function askData() {
    asked = Date.now();
    if (!data) return false;
    try { stale = !!(await data.old()); } catch (e) { /* no signal: the next ask */ }
    return stale;
  }
  function take() {
    if (!stale || taking || !safe()) return taking || false;
    stale = false;
    taking = Promise.resolve().then(data.take).catch(() => {}).then(() => { taking = null; });
    return taking;
  }
  const back = async () => { if (await ask() && move()) return; if (await askData()) await take(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= AWAY) back();
  });
  addEventListener('pageshow', e => { if (e.persisted) back(); });
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(ev, () => { touched = Date.now(); }, { passive: true, capture: true });
  addEventListener('input', e => { const el = e.target; if (texty(el) && el.type !== 'search') typed = typed.filter(x => x !== el && x.isConnected).concat(el); }, true);
  setInterval(() => { if (!document.hidden) { ask(); if (touched > asked) askData(); } }, EVERY);
  setInterval(() => { if (document.hidden || Date.now() - touched < IDLE) return; if (!(next && move())) take(); }, RETRY);

  // after moving: the same place on the page, once it is long enough again (its numbers arrive after it)
  let was = null;
  try { was = JSON.parse(store.get('fresh.y') || 'null'); } catch (e) { was = null; }
  store.del('fresh.y');
  if (was && was[1] > 0) {
    const t0 = Date.now(), at = touched, iv = setInterval(() => {
      if (Date.now() - t0 > 15e3 || touched !== at || location.hash !== was[0]) return clearInterval(iv);
      if (document.documentElement.scrollHeight - innerHeight >= was[1]) { clearInterval(iv); scrollTo(0, was[1]); }
    }, 200);
  }
  root.Fresh = { mine: mine, ask: ask, safe: safe, back: back, data(d) { data = d; } };
})(typeof window !== 'undefined' ? window : this);
