// Standard keys and the right-click edit menu. The same file in Roost and HiStak (test/parity.test.js holds the
// two copies to it, and test/hotkeys.test.js, also the same file in both, checks it), so the two apps answer the
// same keys the same way:
//
//   Ctrl+C / X / V / A / Z / Y   the browser's own, in every field and on any selected text. Nothing here stops them.
//   F5, Ctrl+R (Cmd+R)           refresh the data on screen: the same page, at the same scroll, no full reload.
//                                (Ctrl+Shift+R / Ctrl+F5 still reload the whole page, as in any browser.)
//   Ctrl+F (Cmd+F), /            the page's search (its own search box, or the Search palette). Inside a field
//                                Ctrl+F is left to the browser (its find bar).
//   Esc                          closes the open dialog or menu, the top one first.
//   Back                         (a phone's button or gesture, the browser's arrow) does what Esc does while something
//                                is open, instead of turning the page behind it or leaving the app.
//   Enter                        in a single-line field: submits its form, or presses the button its
//                                data-enter="#id" names (data-enter="none": Enter does nothing there).
//   Right-click                  Cut / Copy / Paste / Select all, greyed out when they can't apply. Browsers draw
//                                their own; the Windows app builds the same four from editMenu() below.
//   Hover                        text cut with an ellipsis (a row's long name or note: rows keep one height) shows
//                                in full as the element's tooltip.
//
// While you type in a field only the text-editing keys, Esc, Enter and refresh do anything; the app's own
// shortcuts (/, Ctrl+F) wait until you leave the field.
//
// The page calls Hotkeys.init({ refresh, search, layers }) once:
//   refresh()  fetches and redraws the data in place; may return a promise (one refresh at a time)
//   search()   focuses the page's search
//   layers     [{ open: () => bool, close: () => void }, ...] the dialogs and menus, the top-most first
//              (menu: true = one that isn't marked up as a dialog, so Back has to be told). A sheet with role="dialog" and
//              aria-modal="true" is found without being named, and closes on Esc by itself. The Search palette (.cmdk) keeps
//              its own history entry.
//   watch      a selector of the ones that open by a class, so Back knows about them the moment they do
(function (factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.Hotkeys = api;
})(function () {
  'use strict';

  // input types you type a line of text into (Enter submits; the app's shortcuts stay out of the way)
  var LINE = /^(text|search|email|url|tel|password|number|date|month|week|time|datetime-local)$/;

  function isLine(el) {
    return !!el && el.tagName === 'INPUT' && LINE.test(String(el.type || 'text').toLowerCase());
  }
  // Is the user typing in el? Text fields, text areas, drop-downs and editable text count.
  function isTyping(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    var t = el.tagName;
    return t === 'TEXTAREA' || t === 'SELECT' || isLine(el);
  }

  // What a key press asks for: 'refresh' | 'search' | 'close' | 'enter' | null. Pure, so it can be tested in Node.
  // typing: the key went to a field (isTyping).
  function keyAction(e, typing) {
    if (!e || e.isComposing || e.keyCode === 229) return null;   // an IME is composing: the key is the IME's
    var k = e.key, mod = !!(e.ctrlKey || e.metaKey), alt = !!e.altKey, shift = !!e.shiftKey;
    if (k === 'F5' && !mod && !alt && !shift) return 'refresh';
    if ((k === 'r' || k === 'R') && mod && !alt && !shift) return 'refresh';
    if (k === 'Escape' && !mod && !alt) return 'close';
    if (typing) return k === 'Enter' && !mod && !alt && !shift ? 'enter' : null;
    if ((k === 'f' || k === 'F') && mod && !alt && !shift) return 'search';
    if (k === '/' && !mod && !alt) return 'search';
    return null;
  }

  // Would the browser submit this form by itself when Enter is pressed in one of its fields? (HTML's implicit
  // submission: it has a submit button, or exactly one single-line field.)
  function submitsItself(form) {
    var els = form.elements, fields = 0;
    for (var i = 0; i < els.length; i++) {
      var el = els[i], t = String(el.type || '').toLowerCase();
      if ((el.tagName === 'BUTTON' && (t === 'submit' || !el.getAttribute('type'))) || (el.tagName === 'INPUT' && (t === 'submit' || t === 'image'))) return true;
      if (isLine(el)) fields++;
    }
    return fields === 1;
  }

  // The right-click menu for a spot on the page, as an Electron Menu template (null: no menu there). params is what
  // Electron's webContents 'context-menu' event passes: isEditable, selectionText and editFlags (canCut, canCopy,
  // canPaste, canSelectAll). The four items are the browsers' own, in the same order, greyed out the same way.
  function editMenu(params) {
    params = params || {};
    var f = params.editFlags || {}, editable = !!params.isEditable, selected = /\S/.test(String(params.selectionText || ''));
    if (!editable && !selected) return null;
    return [
      { label: 'Cut', role: 'cut', accelerator: 'CmdOrCtrl+X', enabled: editable && !!f.canCut },
      { label: 'Copy', role: 'copy', accelerator: 'CmdOrCtrl+C', enabled: !!f.canCopy },
      { label: 'Paste', role: 'paste', accelerator: 'CmdOrCtrl+V', enabled: editable && !!f.canPaste },
      { type: 'separator' },
      { label: 'Select all', role: 'selectAll', accelerator: 'CmdOrCtrl+A', enabled: !!f.canSelectAll },
    ];
  }

  var opts = null, busy = null, wired = false;
  function layers() { var l = opts && opts.layers; return (typeof l === 'function' ? l() : l) || []; }
  function openLayer() {
    var l = layers();
    for (var i = 0; i < l.length; i++) { try { if (l[i] && l[i].open()) return l[i]; } catch (e) { /* a layer that can't say is closed */ } }
    return null;
  }

  // One refresh at a time; a second F5 while one runs waits for it.
  function refresh() {
    if (busy) return busy;
    if (!opts || typeof opts.refresh !== 'function') return Promise.resolve(false);
    var done = function () { busy = null; };
    busy = Promise.resolve().then(function () { return opts.refresh(); }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
    return busy;
  }

  function onKeyCapture(e) {
    var a = keyAction(e, isTyping(e.target));
    if (a === 'refresh') {
      // refresh in place, even from a field: a browser reload would lose the page, the scroll and what was typed
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) refresh().catch(function () {});
    } else if (a === 'close') {
      var l = openLayer();
      if (l) { e.preventDefault(); e.stopImmediatePropagation(); l.close(); }
    }
  }
  function onKey(e) {
    if (e.defaultPrevented) return;   // the page handled it already (the Search palette's own keys, aiAsk...)
    var t = e.target, a = keyAction(e, isTyping(t));
    if (a === 'search') {
      if (!opts || typeof opts.search !== 'function' || openLayer()) return;   // a dialog is open: leave it alone
      e.preventDefault(); opts.search();
    } else if (a === 'enter' && isLine(t) && !t.readOnly && !t.disabled) {
      var to = t.getAttribute('data-enter');
      if (to === 'none') return;
      if (to) {
        var b = document.querySelector(to);
        e.preventDefault();
        if (b && !b.disabled) b.click();
        return;
      }
      if (t.form && !submitsItself(t.form)) {
        e.preventDefault();
        if (typeof t.form.requestSubmit === 'function') t.form.requestSubmit(); else t.form.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    }
  }

  // Text cut with an ellipsis gets its full text as a tooltip when the pointer reaches it (unless it has one).
  function cutText(el) {
    for (var i = 0; el && el.nodeType === 1 && i < 4; i++, el = el.parentElement) {
      var s = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && /ellipsis/.test(s.textOverflow)) return el;
      if (el.scrollHeight > el.clientHeight + 2 && s.overflowY === 'hidden' && s.webkitLineClamp && s.webkitLineClamp !== 'none') return el;   // cut after two lines
    }
    return null;
  }
  function onOver(e) {
    var el = cutText(e.target);
    if (el && !el.hasAttribute('title')) el.setAttribute('title', String(el.textContent || '').replace(/\s+/g, ' ').trim());
  }

  // A phone or tablet has no keys and nothing to hover with: its tips say what to tap (test/devicewords.mjs reads them all).
  // data-touch="..." is an element's wording there, and a title loses the key it names: "Refresh (F5)" is "Refresh".
  function touchOnly() { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(hover:none) and (pointer:coarse)').matches; }
  function noKey(title) { return String(title || '').replace(/ \((?:F\d{1,2}|(?:Ctrl|Cmd|Alt|Shift)\+\w+|\u2318\w|\/)\)$/, ''); }
  function dress(root) {
    if (!touchOnly()) return;
    root.querySelectorAll('[data-touch]').forEach(function (el) { el.textContent = el.getAttribute('data-touch'); });
    root.querySelectorAll('[title]').forEach(function (el) { var t = el.getAttribute('title'), n = noKey(t); if (n !== t) el.setAttribute('title', n); });
  }

  // ---- Back closes what is open ----
  // Everything open holds one history entry, { layer: how many are open }. Back then lands on the entry below: more is
  // open than that entry says, so the top one closes, the way Esc closes it. Closed any other way (its own button, Save),
  // the entry is taken off again; one left under a page turned in the meantime is passed when Back reaches it.
  // Taking it off is not immediate: a page turned before it has happened waits for it, or it would be the one taken off.
  var held = 0, heldAt = '', leaving = null, waiting = [], coming = null, going = 0;
  // The address of the page that is open: until a page turned meanwhile gets its own, location still says the one before.
  function here() { return coming === null ? location.hash : coming; }
  function sheets() {
    var all = document.querySelectorAll('[role="dialog"][aria-modal="true"]'), out = [];
    for (var i = 0; i < all.length; i++) if (all[i].getClientRects().length && !all[i].classList.contains('cmdk')) out.push(all[i]);
    return out;
  }
  // how many are open: every sheet, and every menu
  function openCount() {
    var n = sheets().length, l = layers();
    for (var i = 0; i < l.length; i++) { try { if (l[i] && l[i].menu && l[i].open()) n++; } catch (e) { /* closed */ } }
    return n;
  }
  // The page under a sheet may have scrolled since it opened: the browser must not put it back where it was then.
  function scroll(mode) { try { history.scrollRestoration = mode; } catch (e) { /* an old browser scrolls back */ } }
  function depth(state) { return state && state.layer > 0 ? state.layer : 0; }
  function closeTop() {
    var s = sheets(), to = s[s.length - 1] || document.body;
    to.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  }
  function sync() {
    if (leaving) return;   // left() asks again
    var n = openCount();
    if (n > held) {
      try { while (held < n) { if (depth(history.state) <= held) { scroll('manual'); history.pushState({ layer: held + 1 }, '', location.href); } held++; } heldAt = location.hash; } catch (e) { held = n; }   // a sandboxed frame may refuse
    } else if (n < held) {
      held = n;
      setTimeout(function () {
        var over = depth(history.state) - openCount();
        if (over > 0 && !leaving && Date.now() > going) { leaving = setTimeout(left, 1000); try { history.go(-over); } catch (e) { left(); } }
      }, 60);
    }
  }
  function left() { clearTimeout(leaving); leaving = null; var w = waiting; waiting = []; coming = null; w.forEach(function (f) { f(); }); sync(); }
  function patient(name) {
    var was = history[name];
    history[name] = function () {
      var a = arguments, go = function () { return was.apply(history, a); };
      if (leaving) { waiting.push(go); if (a.length > 2) coming = String(a[2]).replace(/^[^#]*/, ''); } else return go();
    };
  }
  function onPop(e) {
    if (leaving) { e.stopImmediatePropagation(); if (!depth(e.state)) scroll('auto'); left(); return; }
    var to = depth(e.state), n = openCount();
    held = Math.min(to, n);
    if (!to) scroll('auto');
    if (n > to) { if (location.hash === heldAt) e.stopImmediatePropagation(); closeTop(); Promise.resolve().then(sync); }
    else if (n < to) { e.stopImmediatePropagation(); history.back(); }
  }
  function watchLayers() {
    if (typeof MutationObserver === 'undefined' || !window.history || !history.pushState) return;
    var o = new MutationObserver(sync), named = opts.watch ? document.querySelectorAll(opts.watch) : [];
    o.observe(document.body, { childList: true, attributes: true, attributeFilter: ['class'] });
    for (var i = 0; i < named.length; i++) o.observe(named[i], { attributes: true, attributeFilter: ['class'] });
    patient('pushState'); patient('replaceState');
    window.addEventListener('popstate', onPop, true);
    // another page is on its way (signing out, a download): a step back now would call it off
    window.addEventListener('beforeunload', function () { going = Date.now() + 5000; });
  }

  function init(o) {
    opts = o || {};
    if (wired || typeof window === 'undefined') return;
    wired = true;
    window.addEventListener('keydown', onKeyCapture, true);
    window.addEventListener('keydown', onKey, false);
    document.addEventListener('mouseover', onOver, { passive: true });
    dress(document);
    watchLayers();
  }

  return { init: init, keyAction: keyAction, isTyping: isTyping, isLine: isLine, submitsItself: submitsItself, editMenu: editMenu, refresh: refresh, touchOnly: touchOnly, noKey: noKey, here: here };
});
