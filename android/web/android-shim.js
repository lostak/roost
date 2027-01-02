/* Roost for Android: stands in for the Claude artifact runtime that Roost Mobile was built for.
 * window.claude.use(...) answers with phone-side versions of the same capabilities:
 *   db        -> statements and settings saved privately in the app on this phone
 *   mcp       -> "Google Drive" sync: pulls from Roost on the desktop over Tailscale, falling back to
 *                roost-sync.json.gz picked once through the Android file picker
 *   downloads -> saves to the phone's Downloads folder
 *   sample    -> not available (no Claude inside the app), so AI summary/ask stay off
 * window.RoostAndroid is the native bridge (MainActivity.Bridge). */
(function () {
  'use strict';
  var B = window.RoostAndroid;
  if (!B) return;
  // Read by the page: app version, and how the last pull from the desktop went (see search_files below).
  var AInfo = window.RoostAndroidInfo = { version: '', desktop: null };
  try { AInfo.version = B.version(); } catch (e) {}

  // ---------- db: a small document store, persisted by the app ----------
  // A file that's there but damaged is moved aside, not taken for an empty one: the next save would write that over
  // everything. The page then starts from the copy made when the app was last opened (DataFile.kt).
  function parseStore(t) { var v = JSON.parse(t); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not a store'); return v; }
  function readStore() {
    try { var t = B.load(); return parseStore(t == null ? '{}' : t); } catch (e) {}
    try { B.setAside(); } catch (e) {}
    try { var s = parseStore(B.loadBefore()); AInfo.restored = 'before'; return s; } catch (e) { AInfo.restored = 'none'; return {}; }
  }
  var store = readStore();
  function say(msg) { var n = 0; (function go() { if (window.RM && window.RM.toast && document.getElementById('rmToast')) window.RM.toast(msg, 9000); else if (++n < 40) setTimeout(go, 250); })(); }
  if (AInfo.restored) say('Roost’s saved data on this phone was damaged. ' + (AInfo.restored === 'before' ? 'This is the copy from the last time you opened it.' : 'There was no copy of it.') + ' Tap Sync to bring it up to date.');
  var listeners = [];
  var saveTimer = null, notifyTimer = null, saveFailed = false;
  function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); }
  function flush() { clearTimeout(saveTimer); saveTimer = null;
    var r = 'ok'; try { r = B.save(JSON.stringify(store)); } catch (e) { r = String((e && e.message) || e); }
    if (r && r !== 'ok') { if (!saveFailed) say('Your last change isn’t saved on this phone (' + r + '). Free up some storage, then make it again.'); saveFailed = true; } else saveFailed = false; }
  document.addEventListener('visibilitychange', function () { if (document.hidden && saveTimer) flush(); });
  window.addEventListener('pagehide', function () { if (saveTimer) flush(); });
  function copy(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function docSnap(path) {
    var has = Object.prototype.hasOwnProperty.call(store, path);
    return { id: path.split('/').pop(), exists: has, data: function () { return has ? copy(store[path]) : undefined; } };
  }
  function colSnap(col) {
    var pre = col + '/', docs = [];
    Object.keys(store).forEach(function (p) { if (p.indexOf(pre) === 0 && p.indexOf('/', pre.length) < 0) docs.push(docSnap(p)); });
    return { docs: docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } };
  }
  function emit(l) { try { l.cb(l.kind === 'doc' ? docSnap(l.path) : colSnap(l.path)); } catch (e) { console.error(e); } }
  var dirty = {};
  function changed(path) {
    dirty[path] = 1;
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(function () {
      var d = dirty; dirty = {};
      listeners.forEach(function (l) {
        var hit = Object.keys(d).some(function (p) { return l.kind === 'doc' ? p === l.path : p.indexOf(l.path + '/') === 0; });
        if (hit) emit(l);
      });
    }, 30);
  }
  function listen(kind, path, cb) {
    var l = { kind: kind, path: path, cb: cb }; listeners.push(l);
    setTimeout(function () { emit(l); }, 0);
    return function () { listeners = listeners.filter(function (x) { return x !== l; }); };
  }
  function docRef(path) {
    return {
      id: path.split('/').pop(), path: path,
      get: function () { return Promise.resolve(docSnap(path)); },
      set: function (obj) { store[path] = copy(obj); persist(); changed(path); return Promise.resolve(); },
      update: function (obj) { store[path] = Object.assign({}, store[path] || {}, copy(obj)); persist(); changed(path); return Promise.resolve(); },
      delete: function () { delete store[path]; persist(); changed(path); return Promise.resolve(); },
      onSnapshot: function (cb) { return listen('doc', path, cb); }
    };
  }
  function colRef(name) {
    return {
      id: name, path: name,
      doc: function (id) { return docRef(name + '/' + id); },
      get: function () { return Promise.resolve(colSnap(name)); },
      onSnapshot: function (cb) { return listen('col', name, cb); }
    };
  }
  var db = { doc: docRef, collection: colRef };

  // ---------- "Google Drive" sync via the Android file picker ----------
  var cbs = {}, cbN = 0;
  window.__roostCb = function (id, result) { var f = cbs[id]; delete cbs[id]; if (f) f(result); };
  function nativeAsync(method, arg) {
    return new Promise(function (resolve) { var id = 'c' + (++cbN); cbs[id] = resolve; if (arg === undefined) B[method](id); else B[method](id, arg); });
  }
  // Names, numbers and birthdays in the phone's contacts, read only when asked for on Keep in touch (Android asks first).
  if (B.contacts) window.__contacts = async function () {
    var r = await nativeAsync('contacts');
    if (r === 'no') { var e = new Error('no'); e.say = 'Roost may not read your contacts. Allow it in Android’s settings for Roost (Permissions, Contacts), or use a contacts file.'; throw e; }
    if (r !== 'ok') throw new Error(r);
    return JSON.parse(B.takeContacts());
  };
  // This phone's changes, to Roost on the desktop: { status, answer } or { error } (mobile-runtime.js sends them).
  if (B.sendDesktop) AInfo.send = async function (o) {
    try { var r = JSON.parse(await nativeAsync('sendDesktop', JSON.stringify(o))); if (r.answer) { try { r.answer = JSON.parse(r.answer); } catch (e) { r.answer = {}; } } return r; }
    catch (e) { return { error: 'couldn’t reach the desktop' }; }
  };
  // Statements added on this phone (a PDF shared from a mail, or picked in the upload box): the book here has them at once,
  // the PDF waits in the app until Roost on the desktop has filed it (StatementBox.kt).
  if (B.sharedStatements) AInfo.statements = {
    shared: function () { return JSON.parse(B.sharedStatements()); },
    file: function (x) { var b = atob(B.readStatement(x.id) || ''), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new File([u], x.name, { type: 'application/pdf' }); },
    drop: function (id) { B.dropStatement(id); },
    picture: function () { return !!B.hasPicture && B.hasPicture(); },
    takePicture: function () { var b = atob(B.takePicture() || ''), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new File([u], 'receipt'); },
    words: function () { return !!B.hasWords && B.hasWords(); },
    takeWords: function () { var b = atob(B.takeWords() || ''), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new File([u], 'shared list.csv'); },
    keep: function (name, u8) { return B.keepStatement(name, bytesToB64(u8)); },
    waiting: function () { return B.waitingStatements(); },
    send: async function () { try { return JSON.parse(await nativeAsync('sendStatements')); } catch (e) { return { filed: 0, refused: [], waiting: B.waitingStatements(), error: 'couldn’t reach the desktop' }; } }
  };
  // Photos of receipts: kept in the app (ReceiptBox.kt); the desktop gets them when it answers, and has the ones added there.
  if (B.keepReceipt) AInfo.receipts = {
    keep: function (b64, used) { return B.keepReceipt(b64, used.join(',')); },
    load: function (id) { return B.readReceipt(id) || ''; },
    fetch: async function (id) { try { return await nativeAsync('fetchReceipt', id); } catch (e) { return 'away'; } },
    waiting: function () { return B.waitingReceipts(); },
    send: async function () { try { return JSON.parse(await nativeAsync('sendReceipts')); } catch (e) { return { sent: 0, waiting: B.waitingReceipts(), error: 'couldn’t reach the desktop' }; } }
  };
  var adding = false;
  async function addShared() {
    var S = AInfo.statements; if (!S || adding) return; adding = true;
    try { for (var l = S.shared(), first = true; l.length; l = S.shared()) {   // more can arrive meanwhile
      if (first) openUpload(); first = false;
      try { await uploadFiles(l.map(S.file)); } finally { l.forEach(function (x) { S.drop(x.id); }); }
    } } finally { adding = false; }
  }
  var mcp = {
    callTool: async function (server, tool, args) {
      if (server !== 'Google Drive') throw { code: 'server_not_connected', message: server + ' isn’t available in the Android app' };
      if (tool === 'search_files') {
        // 1) Roost on the desktop, over Tailscale (no cloud copy). 2) The picked roost-sync.json.gz.
        var auto = !!window.__roostAuto; window.__roostAuto = 0;
        var desk = null; try { desk = JSON.parse((await nativeAsync('fetchDesktopSync')) || 'null'); } catch (e) {}
        var deskOk = !!(desk && !desk.error);
        // What the last desktop attempt did, for the "Synced from desktop" line (mobile-runtime.js reads it).
        AInfo.desktop = { ok: deskOk, error: deskOk ? null : ((desk && desk.error) || 'couldn’t reach the desktop'), host: (desk && desk.host) || null, at: new Date().toISOString() };
        if (deskOk) return { payload: { files: [{ id: 'desktop', name: desk.name, modifiedTime: desk.modified }] } };
        var info = null; try { info = JSON.parse(B.syncFileInfo() || 'null'); } catch (e) {}
        if (!info && auto) throw { code: 'desktop_unreachable', message: AInfo.desktop.error };
        if (!info) {
          if (window.RM && RM.toast) RM.toast('Desktop not reachable. Pick roost-sync.json.gz in your phone-sync folder (Google Drive, OneDrive or Dropbox)', 6000);
          try { info = JSON.parse((await nativeAsync('pickSyncFile')) || 'null'); } catch (e) { info = null; }
        }
        return { payload: { files: info ? [{ id: 'android-sync-file', name: info.name, modifiedTime: info.modified || null }] : [] } };
      }
      if (tool === 'download_file_content') {
        if (args && args.fileId === 'desktop') {
          var d64 = B.readDesktopSync();
          if (!d64) throw { message: 'the desktop download was lost. Tap Sync again.' };
          return { payload: { content: d64 } };
        }
        var b64 = B.readSyncFile();
        if (!b64) { B.clearSyncFile(); throw { code: 'upstream_error', message: 'couldn’t read the sync file. Tap Sync again to pick it.' }; }
        if (b64.slice(0, 3) !== 'H4s') { B.clearSyncFile(); throw { code: 'upstream_error', message: 'that isn’t roost-sync.json.gz. Tap Sync again and pick that file.' }; } // not gzip
        return { payload: { content: b64 } };
      }
      throw { code: 'not_in_manifest', message: tool + ' isn’t available' };
    },
    invalidate: async function () {}
  };

  // ---------- Print / PDF -> Android's print screen (a WebView has no print of its own) ----------
  // The page takes its print layout off at "afterprint", or after 1.5 s when it isn't printing: here it hears it only
  // once Android's print screen has closed (MainActivity.printPage), which lays the page out again for each paper size.
  var printing = false, realMedia = window.matchMedia ? window.matchMedia.bind(window) : null;
  window.matchMedia = function (q) { return printing && q === 'print' ? { matches: true, media: 'print', addEventListener: function () {}, removeEventListener: function () {} } : realMedia(q); };
  ['beforeprint', 'afterprint'].forEach(function (n) { window.addEventListener(n, function (e) { if (printing && e.isTrusted) e.stopImmediatePropagation(); }); });
  window.__roostPrinted = function () { if (!printing) return; printing = false; window.dispatchEvent(new Event('afterprint')); };
  window.print = function () {
    if (printing || !B.print) return;
    printing = true; window.dispatchEvent(new Event('beforeprint'));
    B.print(document.title || 'Roost');
  };

  // ---------- the strips behind the phone's status and navigation bars: the page's own colour ----------
  var barSaid = '';
  function bars() {
    if (!document.body || !B.bars) return;
    var m = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number); if (m.length < 3 || m[3] === 0) return;
    var hex = '#' + m.slice(0, 3).map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''), dark = document.body.classList.contains('dark');
    if (barSaid !== hex + dark) { barSaid = hex + dark; B.bars(hex, dark); }
  }
  document.addEventListener('DOMContentLoaded', function () {
    bars(); new MutationObserver(function () { bars(); setTimeout(bars, 400); }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-accent'] });
  });

  // ---------- "Your day" on the home screen (DayWidget.kt), and the places the widget and the icon's shortcuts open ----------
  // The app keeps the next two weeks of the agenda in a file of its own; what's late or today is worked out on the day the
  // widget shows it (WidgetDay.kt). With "Show names" off, no client's name leaves the page: only what kind of thing it is.
  var KEY = 'roost.widgetNames', wTimer = null, wSaid = '';
  function names() { try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; } }
  function clock(t) { var m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? ((+m[1] + 11) % 12 + 1) + ':' + m[2] + (+m[1] < 12 ? ' AM' : ' PM') : ''; }
  function dayItems(agenda) {
    var last = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10), off = typeof agOff === 'function' ? agOff() : new Set(), show = names();
    return ((agenda && agenda.items) || []).filter(function (i) { return i.date <= last && !off.has(i.kind); }).slice(0, 200).map(function (i) {
      return { id: i.id, date: i.date, task: !!i.task, kind: i.kind, time: clock(i.time), title: show ? i.title : i.kind_label, sub: show ? (i.kind_label + (i.detail && i.kind !== 'todo' ? ' · ' + i.detail : '')) : '' };
    });
  }
  function toWidget(agenda) {
    if (!B.widget || !agenda) return;
    var t = JSON.stringify({ v: 1, items: dayItems(agenda) });
    if (t !== wSaid) { wSaid = t; B.widget(t); }
  }
  AInfo.day = function (agenda) { clearTimeout(wTimer); wTimer = setTimeout(function () { toWidget(agenda); toReminders(agenda); }, 400); };   // mobile-runtime.js: each time the numbers are worked out
  document.addEventListener('visibilitychange', function () { if (document.hidden && typeof DATA !== 'undefined' && DATA) { clearTimeout(wTimer); toWidget(DATA.agenda); } else setTimeout(widgetUi, 600); });

  // To-dos with a time, reminded of by the phone (Reminders.kt), also with Roost closed. Off sends an empty list.
  // The phone knows one by its place on the agenda (i.id, what a tap on it opens), the page by the to-do itself (i.src).
  var remSaid = '';
  function remOf(k, v) { return ((typeof agData === 'function' && agData().items) || []).filter(function (i) { return (i.kind === 'todo' || i.kind === 'appt') && i[k] === v; })[0] || {}; }
  function toReminders(agenda) {
    if (!B.reminders || typeof tdRemOn !== 'function') return;
    var t = JSON.stringify(!tdRemOn() || !agenda ? [] : (agenda.items || []).filter(function (i) { return (i.kind === 'todo' || i.kind === 'appt') && i.time; }).slice(0, 200).map(function (i) { var ap = i.kind === 'appt', r = Todos.remindAt({ d: i.date, h: i.time, m: ap ? 'open' : '' });   // an appointment an hour before
      return { id: i.id, title: ap ? clock(i.time) + ': ' + (names() ? i.title : 'an appointment') : names() ? i.title : 'To-do', at: r.d + 'T' + r.h, kind: ap ? 'appt' : '', tel: tdTel(tdItem(i.src)) }; }));
    if (t !== remSaid) { remSaid = t; B.reminders(t); }
  }
  if (B.reminders) {
    window.RoostReminders = {
      ask: function () { return nativeAsync('remindAsk'); },
      sync: function () { remSaid = ''; toReminders(typeof DATA !== 'undefined' && DATA && DATA.agenda); },
      later: function (id, min) { var i = remOf('src', id); if (i.id) B.remindLater(i.id, min); },
      settings: function () { B.remindSettings(); }
    };
    window.__roostDue = function (id) { var t = tdItem(remOf('id', String(id)).src); if (t) tdDue(t); return !!t; };
  }

  // Roost behind the phone's own lock (AppLock.kt)
  function lockUi() {
    var box = document.getElementById('rmLockBox'), c = document.getElementById('rmLock'), h = document.getElementById('rmLockHint'); if (!box || !B.lockState) return;
    var say = function (st) { c.checked = st === 'on'; c.disabled = st === 'no';
      h.textContent = st === 'no' ? 'This phone has no PIN or fingerprint yet. Set one in Android\u2019s settings first.' : 'It asks again after a minute away. Android does the asking, Roost keeps nothing of it.'; };
    box.hidden = false; say(B.lockState()); c.onchange = function () { nativeAsync('lockSet', c.checked).then(say); };
  }
  function widgetUi() {
    lockUi();
    if (!B.widgetState) return;
    var st = B.widgetState(), box = document.getElementById('rmWidget'), acts = document.querySelector('#view-agenda .mon-acts'), btn = document.getElementById('agWidBtn');
    if (!btn && acts) { btn = document.createElement('button'); btn.type = 'button'; btn.id = 'agWidBtn'; btn.className = 'btn tonal'; btn.textContent = 'Put on home screen'; btn.onclick = function () { B.addWidget(); }; acts.appendChild(btn); }
    if (btn) btn.hidden = st !== 'can';
    if (box) {
      box.hidden = st === 'no'; var a = document.getElementById('rmWidAdd'), c = document.getElementById('rmWidNames');
      a.hidden = st !== 'can'; a.onclick = function () { B.addWidget(); };
      c.checked = names(); c.onchange = function () { try { localStorage.setItem(KEY, c.checked ? 'on' : 'off'); } catch (e) {} toWidget(DATA.agenda); toReminders(DATA.agenda); };
    }
  }
  var written = new WeakSet(); document.addEventListener('input', function (e) { if (e.target) written.add(e.target); }, true);
  // A drive measured on the way, by the phone, with the screen off too (DriveService.kt). The page draws it (coTrip).
  if (B.driveStart) {
    window.RoostDrive = {
      can: function () { return true; },
      start: function () { return nativeAsync('driveStart'); },
      state: function () { try { return JSON.parse(B.driveState() || 'null'); } catch (e) { return null; } },
      stop: function () { B.driveStop(); },
      done: function () { B.driveDone(); },
      settings: function (off) { B.driveSettings(!!off); }
    };
  }
  function go(what) {
    if (what === 'receipt') { if (!AInfo.statements.picture()) return; if (CO && !CO.item && !CO.photo) return coTakeFile(AInfo.statements.takePicture()); }   // a new cost already open takes it
    if (what === 'lead' && !AInfo.statements.words()) return;
    if (what === 'statements' && (adding || !AInfo.statements.shared().length)) return;   // told twice: what the first one shows stays
    // a box left open: something typed in it stays, otherwise it makes way
    var open = [].slice.call(document.querySelectorAll('[aria-modal="true"]')).filter(function (e) { return e.getClientRects().length; });
    if (open.some(function (m) { return [].slice.call(m.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=search]),textarea')).some(function (e) { return written.has(e) && e.getClientRects().length && e.value.trim(); }); })) return;
    for (var k = 0; k < 3 && open.some(function (e) { return e.isConnected && e.getClientRects().length; }); k++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    if (what === 'new') { gotoView('agenda'); tdOpen({}); }
    else if (what === 'cost') { gotoView('expenses'); coOpen({}); }
    else if (what === 'drivestop') coDriveStop();
    else if (what === 'drive') coDriveDraw();
    else if (what === 'calls') gotoView('lists');
    else if (what === 'statements') addShared();
    else if (what === 'lead') slShared(AInfo.statements.takeWords());
    else if (what === 'receipt') coTakeFile(AInfo.statements.takePicture());
    else if (what === 'ask') { gotoView('insights'); var q = document.getElementById('aiAskInput'); if (q) q.focus(); }
    else { var it = (agData().items || []).filter(function (i) { return i.id === what; })[0]; if (it) agOpen(it); else gotoView('agenda'); }
  }
  // Asked for by the app (onNewIntent) and once at the start; what's wanted waits for the page to have its data.
  // The box it opened is for typing: the app gives the page the keyboard, and the cursor stays in that box.
  var typing = null;
  window.__typeIn = function () { if (typing && typing.isConnected) typing.focus({ preventScroll: true }); typing = null; };
  function typeNow(n) {
    var e = document.activeElement;
    if (e && /^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(checkbox|radio|button|date|time)$/.test(e.type)) { typing = e; B.keyboard(); } else if (n < 20) setTimeout(typeNow, 200, n + 1);
  }
  window.__roostOpen = function () {
    if (!B.takeOpen) return; var what = B.takeOpen() || (AInfo.statements && AInfo.statements.shared().length ? 'statements' : AInfo.statements && AInfo.statements.picture() ? 'receipt' : AInfo.statements && AInfo.statements.words() ? 'lead' : ''); if (!what) return;
    var n = 0; (function wait() { if (typeof DATA !== 'undefined' && DATA && DATA.agenda && document.querySelector('.view.active')) { go(what); if (B.keyboard && /^(new|cost|drivestop|ask)$/.test(what)) setTimeout(typeNow, 400, 0); } else if (++n < 200) setTimeout(wait, 150); })();
  };
  window.addEventListener('load', function () { setTimeout(function () { widgetUi(); window.__roostOpen(); }, 300); });

  // ---------- downloads -> phone's Downloads folder ----------
  function bytesToB64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  var downloads = {
    save: async function (o) {
      var data = o.data instanceof Uint8Array ? o.data : new Uint8Array(o.data && o.data.buffer ? o.data.buffer : o.data);
      var r = B.saveDownload(String(o.filename || 'roost-export'), bytesToB64(data));
      if (r !== 'ok') throw { code: 'error', message: r };
      if (window.RM && RM.toast) RM.toast('Saved to Downloads: ' + o.filename, 4000);
      return { ok: true };
    }
  };

  window.claude = {
    use: async function (name) {
      if (name === 'db') return db;
      if (name === 'mcp') return mcp;
      if (name === 'downloads') return downloads;
      return null;   // 'sample' (Claude AI) isn't available outside claude.ai
    }
  };
})();
