// A save that survives a bad connection (Dec 26 2026). The same file in Roost and HiStak (test/parity.test.js); the server and the page use it.
// A call marked Reached in a dead spot said "Couldn't save that" and was gone; so was anything saved in the seconds the
// server was starting again after an update.
//  - page: a save that finds nobody (or a server that is just restarting) is kept on the open page and sent again until
//    it's through: when the phone is back online, and every few seconds up to half a minute apart. The page that asked
//    only sees it take longer. A line at the bottom says so and lets you drop it. Saves go out in the order they were
//    made; the same save tapped twice is one. Nothing is written to the device: what's typed may be about a client.
//  - server: each save carries an id (X-Save-Id). When the first try did arrive and only the answer got lost, once()
//    gives that answer again instead of doing it twice.
// Roost for Android keeps everything on the phone, so there's no server and this does nothing there (no build stamp).
(function (root) {
  'use strict';
  const HEAD = 'X-Save-Id';
  // Everything a page saves with a JSON body (a receipt's photo is one too). Not: signing in, passwords, uploads, questions to the AI; nor goals,
  // expenses and what else has its own copy on the device until it's saved ("kept until saved"; steady:false).
  const SAVES = ['annuities', 'apps', 'carrier-map', 'costs', 'dismiss-gap', 'set-aside', 'same-person', 'no-pay', 'contract', 'trueups', 'disputes', 'downline-hierarchy', 'downline-overrides', 'followups', 'form1099', 'lapses', 'lists',
    'newclients', 'onboarding', 'plan', 'profile', 'prospects', 'ready', 'receipt', 'referrals', 'reviews', 'season-target', 'soa', 't65', 'tax-paid', 'todos', 'touch'].map(k => '/api/' + k);

  if (typeof module !== 'undefined' && module.exports) {
    const KEEP_MS = 20 * 60e3, MAX = 400, MAX_BYTES = 24 * 1024 * 1024, ID = /^[0-9a-z]{12,40}$/;
    // One per server. once(scope, req, res): true = answered here (or waiting for the first try's answer), go no further.
    function answers(opts) {
      const o = Object.assign({ now: () => Date.now(), keepMs: KEEP_MS, max: MAX, maxBytes: MAX_BYTES }, opts || {});
      const kept = new Map(); let bytes = 0;   // scope|id -> { at, done, code, head, body, waiting }, the oldest first
      const drop = k => { const e = kept.get(k); if (e) { kept.delete(k); bytes -= e.body ? e.body.length : 0; } };
      const tidy = () => { for (const [k, e] of kept) { if (kept.size <= o.max && bytes <= o.maxBytes && o.now() - e.at < o.keepMs) break; if (e.done) drop(k); else break; } };
      const tell = (e, res) => { if (res.destroyed || res.headersSent) return; res.writeHead(e.code, Object.assign({}, e.head, { 'X-Saved-Before': '1' })); res.end(e.body); };
      return {
        size: () => kept.size,
        once(scope, req, res) {
          const id = String(req.headers[HEAD.toLowerCase()] || '');
          if (req.method !== 'POST' || !ID.test(id)) return false;
          tidy();
          const k = scope + '|' + id, had = kept.get(k);
          if (had) { req.resume(); if (had.done) tell(had, res); else had.waiting.push(res); return true; }
          const e = { at: o.now(), done: false, code: 0, head: {}, body: null, waiting: [] }; kept.set(k, e);
          const write = res.writeHead, end = res.end;
          res.writeHead = function (code, head) { e.code = code; if (head && typeof head === 'object') { e.head = Object.assign({}, head); for (const h of Object.keys(e.head)) if (/^(set-cookie|content-length|connection|date)$/i.test(h)) delete e.head[h]; } return write.apply(this, arguments); };
          res.end = function (body) {
            // only what was really done is worth remembering: a refusal or a failure may go through the next time
            if (!e.done && e.code >= 200 && e.code < 300) { e.done = true; e.body = Buffer.from(body == null ? '' : body); bytes += e.body.length; for (const w of e.waiting) tell(e, w); }
            else if (!e.done) { drop(k); for (const w of e.waiting) if (!w.destroyed) w.destroy(); }
            e.waiting = []; return end.apply(this, arguments);
          };
          // cut off before the whole save had arrived: nothing was done, so a second try must not wait for it
          req.on('close', () => { if (!req.complete && !e.done) { drop(k); for (const w of e.waiting) w.destroy(); e.waiting = []; } });
          return false;
        } };
    }
    module.exports = { answers, HEAD, SAVES };
    return;
  }

  if (!document.querySelector('meta[name="build"]') || !/^https?:$/.test(location.protocol) || !root.fetch) return;
  const send = root.fetch.bind(root), line = [];   // the saves on their way, in order: { url, opts, sig, id, tries, promise, … }
  let running = false, waking = null, bar = null;
  // On a plane a PC with Tailscale (or another virtual network) still says it is online, so what the tries find counts.
  // A server on this PC that doesn't answer is starting again: no word about the connection then.
  const HERE = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const saves = (url, o) => { if (typeof url !== 'string' || !o || o.steady === false || String(o.method).toUpperCase() !== 'POST' || typeof o.body !== 'string') return false; return SAVES.includes(url.split('?')[0]); };
  const newId = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };
  const nap = ms => new Promise(done => { const t = setTimeout(done, ms); waking = () => { clearTimeout(t); done(); }; });
  const down = r => r.status === 502 || r.status === 503 || r.status === 504;   // the server is starting again behind its proxy

  // above the keyboard, which covers the page's bottom without making the page shorter
  function place() { const v = root.visualViewport; if (bar) bar.style.setProperty('--kb', (v ? Math.max(0, Math.round(innerHeight - v.offsetTop - v.height)) : 0) + 'px'); }
  if (root.visualViewport) { visualViewport.addEventListener('resize', place); visualViewport.addEventListener('scroll', place); }
  const waits = s => s.tries > 0 || s.slow;   // found nobody, or has been asking for a while
  function show() {
    const late = line.some(waits);
    // a sheet whose save is on its way stands still: what's changed in it now would be saved as a second one
    for (const e of document.querySelectorAll('[data-waits]')) { e.inert = false; e.removeAttribute('data-waits'); }
    if (!late) { if (bar) { bar.remove(); bar = null; } return; }
    for (const e of document.querySelectorAll('[aria-modal="true"]')) if (e.getClientRects().length) { e.inert = true; e.setAttribute('data-waits', ''); }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'steadyBar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-busy', 'true');   // aria-busy: fresh.js leaves the page alone meanwhile
      const p = document.createElement('span'), b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost'; b.textContent = 'Don\u2019t save';
      b.addEventListener('click', () => { for (const s of line.splice(0)) s.fail(new TypeError('dropped')); if (waking) waking(); show(); });
      bar.append(p, b); document.body.appendChild(bar);
    }
    const n = line.length, t = (n === 1 ? '1 change isn\u2019t' : n + ' changes aren\u2019t') + ' saved yet' + (navigator.onLine === false || (!HERE && line.some(s => s.lost)) ? ': no connection' : '') + '. Keep this page open, ' + (n === 1 ? 'it goes' : 'they go') + ' through by ' + (n === 1 ? 'itself.' : 'themselves.');
    if (bar.firstChild.textContent !== t) bar.firstChild.textContent = t;
    place();
  }
  async function run() {
    if (running) return; running = true;
    while (line.length) {
      const s = line[0]; let r = null;
      const gone = new AbortController(), clock = setTimeout(() => gone.abort(), 25e3), slow = setTimeout(() => { s.slow = true; show(); }, 4e3);   // a dead spot can leave a request hanging for minutes
      try { r = await send(s.url, Object.assign({ signal: gone.signal }, s.opts)); s.lost = false; } catch (e) { r = null; s.lost = true; }
      clearTimeout(clock); clearTimeout(slow);
      if (line[0] !== s) continue;             // dropped meanwhile
      if (r && !down(r)) { line.shift(); s.done(r); show(); continue; }
      s.tries++; show();
      await nap(Math.min(30e3, 1500 * Math.pow(1.7, s.tries - 1)));
    }
    running = false; waking = null;
  }
  root.fetch = function (url, o) {
    if (!saves(url, o)) return send(url, o);
    if (o.keepalive) return send(url, Object.assign({}, o, { headers: Object.assign({}, o.headers, { [HEAD]: newId() }) }));   // sent as the page closes: no line to wait in
    const sig = url + '\n' + o.body, same = line.find(s => s.sig === sig && waits(s));
    if (same) return same.promise.then(r => r.clone());
    const s = { url: url, sig: sig, tries: 0 };
    s.opts = Object.assign({}, o, { headers: Object.assign({}, o.headers, { [HEAD]: newId() }) });
    s.promise = new Promise((ok, no) => { s.ok = ok; s.fail = no; });
    s.done = r => s.ok(r);
    line.push(s); run();
    return s.promise.then(r => r.clone());
  };
  addEventListener('online', () => { if (waking) waking(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && waking) waking(); });
  // The page closes: what is still in line goes at once, with its own id, so one that had arrived is not done twice.
  addEventListener('pagehide', () => { for (const s of line) try { send(s.url, Object.assign({}, s.opts, { keepalive: true })).catch(() => {}); } catch (e) { /* too big to send on the way out */ } });
  addEventListener('beforeunload', e => { if (line.some(waits)) { e.preventDefault(); e.returnValue = ''; } });
  root.Steady = { waiting: () => line.length };
})(typeof window !== 'undefined' ? window : this);
