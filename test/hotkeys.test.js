'use strict';
// hotkeys.js (the same file in Roost and HiStak, and so is this test): which key does what, when a key is the
// user's typing and not a shortcut, when Enter submits a form by itself, and the right-click menu's items and when
// each is greyed out. The keys' effects on the real page (Copy puts the selection on the clipboard, F5 keeps the page
// and the scroll...) are checked in a browser by test/keys.test.js.
// Run: node test/hotkeys.test.js
const assert = require('assert');
const path = require('path');
const H = require(path.join(__dirname, '..', 'hotkeys.js'));

let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- keyAction: the key, and whether it went to a field ----
const key = (k, o) => Object.assign({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, o || {});
const cases = [
  // [event, typing, action, why]
  [key('F5'), false, 'refresh', 'F5 refreshes'],
  [key('F5'), true, 'refresh', 'F5 refreshes from a field too (a browser reload would lose what was typed)'],
  [key('r', { ctrlKey: true }), false, 'refresh', 'Ctrl+R refreshes'],
  [key('R', { ctrlKey: true }), false, 'refresh', 'Ctrl+R with Caps Lock on refreshes'],
  [key('r', { metaKey: true }), true, 'refresh', 'Cmd+R refreshes (a Mac)'],
  [key('r', { ctrlKey: true, shiftKey: true }), false, null, 'Ctrl+Shift+R is left to the browser: a full reload'],
  [key('F5', { ctrlKey: true }), false, null, 'Ctrl+F5 is left to the browser: a full reload'],
  [key('F5', { shiftKey: true }), false, null, 'Shift+F5 is left to the browser'],
  [key('r'), false, null, 'a plain r is nothing'],
  [key('f', { ctrlKey: true }), false, 'search', 'Ctrl+F goes to the page search'],
  [key('F', { metaKey: true }), false, 'search', 'Cmd+F goes to the page search'],
  [key('f', { ctrlKey: true }), true, null, 'in a field, Ctrl+F is the browser\'s find'],
  [key('f', { ctrlKey: true, altKey: true }), false, null, 'Ctrl+Alt+F (AltGr on some keyboards) is not search'],
  [key('/'), false, 'search', '/ goes to the page search'],
  [key('/'), true, null, '/ typed in a field is just a slash'],
  [key('/', { ctrlKey: true }), false, null, 'Ctrl+/ is not search'],
  [key('Escape'), false, 'close', 'Esc closes'],
  [key('Escape'), true, 'close', 'Esc closes from a field in a dialog too'],
  [key('Escape', { ctrlKey: true }), false, null, 'Ctrl+Esc is not Esc'],
  [key('Enter'), true, 'enter', 'Enter in a field'],
  [key('Enter'), false, null, 'Enter outside a field is the focused button\'s'],
  [key('Enter', { shiftKey: true }), true, null, 'Shift+Enter is not submit'],
  [key('Enter', { ctrlKey: true }), true, null, 'Ctrl+Enter is not submit'],
  [key('Enter', { isComposing: true }), true, null, 'Enter that ends an IME composition is the IME\'s'],
  [Object.assign(key('Enter'), { keyCode: 229 }), true, null, 'keyCode 229 (IME) is the IME\'s'],
  // the text-editing keys are never taken: the browser (or the Windows app's Edit menu) does them
  ...['c', 'x', 'v', 'a', 'z', 'y'].flatMap(k => [
    [key(k, { ctrlKey: true }), true, null, `Ctrl+${k.toUpperCase()} in a field is the browser's`],
    [key(k, { ctrlKey: true }), false, null, `Ctrl+${k.toUpperCase()} on the page is the browser's`],
  ]),
  [key('z', { ctrlKey: true, shiftKey: true }), true, null, 'Ctrl+Shift+Z (redo) is the browser\'s'],
  [key('k', { ctrlKey: true }), false, null, 'Ctrl+K is the page\'s own (the Search palette), not hotkeys.js\'s'],
  [key('a'), true, null, 'letters typed in a field are text'],
  [key('a'), false, null, 'letters on the page are nothing'],
];
for (const [e, typing, want, why] of cases) eq(H.keyAction(e, typing), want, why);
eq(H.keyAction(null, false), null, 'no event, no action');

// ---- isTyping / isLine: what counts as typing in a field ----
const el = (tag, o) => Object.assign({ nodeType: 1, tagName: tag, isContentEditable: false }, o || {});
for (const t of ['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'month', 'week', 'time', 'datetime-local', 'TEXT']) {
  eq(H.isLine(el('INPUT', { type: t })), true, `<input type=${t}> is a single-line field`);
  eq(H.isTyping(el('INPUT', { type: t })), true, `<input type=${t}> is typing`);
}
eq(H.isLine(el('INPUT', {})), true, '<input> with no type is text');
for (const t of ['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file', 'hidden', 'reset', 'image']) {
  eq(H.isLine(el('INPUT', { type: t })), false, `<input type=${t}> is not a single-line field`);
  eq(H.isTyping(el('INPUT', { type: t })), false, `<input type=${t}> is not typing: shortcuts work on it`);
}
eq(H.isTyping(el('TEXTAREA')), true, 'a text area is typing');
eq(H.isLine(el('TEXTAREA')), false, '... but not single-line (Enter is a new line)');
eq(H.isTyping(el('SELECT')), true, 'a drop-down is typing (letters pick an option)');
eq(H.isTyping(el('DIV', { isContentEditable: true })), true, 'editable text is typing');
eq(H.isTyping(el('DIV')), false, 'a div is not');
eq(H.isTyping(el('BUTTON')), false, 'a button is not');
eq(H.isTyping(null), false, 'nothing is not');
eq(H.isTyping({ nodeType: 3 }), false, 'a text node is not');

// ---- submitsItself: HTML's implicit submission ----
const form = (...els) => ({ elements: els });
const inp = t => el('INPUT', { type: t });
const btn = (type, attr) => el('BUTTON', { type, getAttribute: a => (a === 'type' ? attr : null) });
eq(H.submitsItself(form(inp('text'), inp('text'), btn('submit', 'submit'))), true, 'a form with a submit button submits itself');
eq(H.submitsItself(form(inp('text'), inp('date'), btn('submit', null))), true, 'a <button> with no type is a submit button');
eq(H.submitsItself(form(inp('text'), inp('text'), inp('submit'))), true, 'an <input type=submit> is one too');
eq(H.submitsItself(form(inp('text'), inp('checkbox'), btn('button', 'button'))), true, 'one single-line field and no submit button: submits itself');
eq(H.submitsItself(form(inp('text'), inp('number'), btn('button', 'button'))), false, 'two fields and only type=button: hotkeys.js submits it');
eq(H.submitsItself(form(inp('text'), inp('text'))), false, 'two fields, no button: hotkeys.js submits it');

// ---- editMenu: the right-click menu (the Windows app's; browsers draw the same four themselves) ----
const flags = (cut, copy, paste, all) => ({ canCut: cut, canCopy: copy, canPaste: paste, canSelectAll: all, canUndo: true, canRedo: true, canDelete: cut });
const shape = m => m && m.map(i => i.type === 'separator' ? '-' : `${i.label}:${i.role}:${i.enabled ? 'on' : 'off'}`);
eq(H.editMenu({ isEditable: false, selectionText: '', editFlags: flags(false, false, false, true) }), null, 'no menu on a spot with no field and no selection');
eq(H.editMenu({ isEditable: false, selectionText: '   ', editFlags: flags(false, true, false, true) }), null, '... or a selection of only spaces');
eq(H.editMenu(undefined), null, 'no params, no menu');
eq(shape(H.editMenu({ isEditable: true, selectionText: 'Sample', editFlags: flags(true, true, true, true) })),
  ['Cut:cut:on', 'Copy:copy:on', 'Paste:paste:on', '-', 'Select all:selectAll:on'], 'a field with text selected and something to paste: all four');
eq(shape(H.editMenu({ isEditable: true, selectionText: '', editFlags: flags(false, false, true, true) })),
  ['Cut:cut:off', 'Copy:copy:off', 'Paste:paste:on', '-', 'Select all:selectAll:on'], 'a field with nothing selected: Cut and Copy greyed out');
eq(shape(H.editMenu({ isEditable: true, selectionText: '', editFlags: flags(false, false, false, false) })),
  ['Cut:cut:off', 'Copy:copy:off', 'Paste:paste:off', '-', 'Select all:selectAll:off'], 'an empty field and an empty clipboard: all greyed out, the menu still opens');
eq(shape(H.editMenu({ isEditable: true, selectionText: 'x', editFlags: flags(false, true, false, true) })),
  ['Cut:cut:off', 'Copy:copy:on', 'Paste:paste:off', '-', 'Select all:selectAll:on'], 'a read-only field: Copy only');
eq(shape(H.editMenu({ isEditable: false, selectionText: 'Sample, Alice', editFlags: flags(true, true, true, true) })),
  ['Cut:cut:off', 'Copy:copy:on', 'Paste:paste:off', '-', 'Select all:selectAll:on'], 'selected page text: Copy (and Select all); Cut and Paste greyed out whatever the flags say');
const m = H.editMenu({ isEditable: true, selectionText: 'a', editFlags: flags(true, true, true, true) });
eq(m.filter(i => i.role).map(i => i.accelerator), ['CmdOrCtrl+X', 'CmdOrCtrl+C', 'CmdOrCtrl+V', 'CmdOrCtrl+A'], 'each item shows its key');

// ---- a phone: titles lose the key they name, and nothing else ----
for (const [t, want] of [['Refresh (F5)', 'Refresh'], ['Search clients, policies & views (Ctrl+K)', 'Search clients, policies & views'], ['Search (\u2318K)', 'Search'],
  ['Download this list as a spreadsheet (CSV)', 'Download this list as a spreadsheet (CSV)'], ['The (100) rule', 'The (100) rule'], ['', '']]) eq(H.noKey(t), want, t);
eq(H.touchOnly(), false, 'no window, no phone');

// ---- refresh: one at a time ----
(async () => {
  eq(await H.refresh(), false, 'before init there is nothing to refresh');
  let runs = 0, release;
  H.init({ refresh: () => { runs++; return new Promise(r => { release = r; }); } });
  const a = H.refresh(), b = H.refresh();
  eq(a === b, true, 'a second refresh while one runs joins it');
  const tick = () => new Promise(r => setImmediate(r));
  await tick(); release('done');
  eq(await a, 'done', 'the refresh resolves with what the page returned');
  eq(runs, 1, 'the data was fetched once');
  const c = H.refresh(); await tick(); release(1); await c;
  eq(runs, 2, 'the next refresh fetches again');
  H.init({ refresh: () => { throw new Error('offline'); } });
  await assert.rejects(H.refresh(), /offline/); n++;
  H.init({ refresh: () => 'ok' });
  eq(await H.refresh(), 'ok', 'a failed refresh does not block the next one');
  console.log(`hotkeys: ${n} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
