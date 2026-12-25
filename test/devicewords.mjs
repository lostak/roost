// What a phone must never read (Bradley, Dec 25 2026): keys, a mouse, or "this computer". One list, kept the same in every
// app of ours that runs on a phone. offPhone(text) gives back the words that don't belong there, or null.
// Button names in capitals (HOP, FLIP), sizes ("Size S") and names are not keys: a letter counts only where it is told to be pressed.
const KEY = '(?:[A-Z]|W ?A ?S ?D|[Ss]pace ?bar|Space|Shift|Ctrl|Control|Alt|Esc|Escape|Enter|Tab|Backspace|Delete|Page ?(?:Up|Down)|PgUp|PgDn|F\\d{1,2}|[Aa]rrow keys?)';
export const PHONE_NEVER = [
  new RegExp(`\\b(?:[Pp]ress(?:ing)?|[Hh]old(?:ing)?|[Tt]ap(?:ping)?|[Hh]it|[Uu]se|[Pp]ush|[Pp]ull|[Rr]elease|[Ll]et go of|[Kk]ey|(?:[Ww]ith|[Tt]hen|[Oo]r|[Aa]nd)(?! [AI]\\b))\\s+(?:the\\s+)?${KEY}(?![\\w'’.&]|-\\w| [A-Z]| (?:is|was|are|has|had|grade|side)\\b)`),
  new RegExp(`(?<!\\w)\\((?:${KEY})\\)`),                       // "Camera (C)"
  new RegExp(`\\b(?:Ctrl|Cmd|Alt|Shift) ?\\+ ?\\w`),            // "Ctrl+R"
  /\b(?:[Pp]ress|[Hh]old|[Uu]se) [b-hj-z]\b/, /\bW ?A ?S ?D\b/, /\b[Aa]rrow keys?\b/, /\b[Kk]eyboard\b/, /\b[Hh]otkeys?\b/, /\b(?:PgUp|PgDn|F5|F11)\b/,
  new RegExp(`(?:^|\\s)(?<!\\bPart )(?:${KEY}) (?:to|for|tips|turns|moves|flips|jumps|opens|closes|starts|restarts|pauses|runs|walks|spins|pushes|brakes|steers|again)\\b(?<!(?:^|\\s)[AI] \\w+)`),   // "E to walk", "Esc closes"
  /\b(?:[Rr]ight|[Dd]ouble|[Ll]eft|[Mm]iddle)?[- ]?[Cc]lick(?:s|ed|ing)?\b/, /\b[Mm]ouse\b/, /\b[Hh]over(?:ing)?\b/, /\b[Ss]croll (?:wheel|to zoom)\b/, /\b[Cc]ursor\b/,
  /\b(?:[Tt]his|[Yy]our own) (?:computer|PC|desktop|laptop|machine|Mac)\b/, /\bon (?:the|your) keyboard\b/,
];
export function offPhone(text) {
  const t = String(text ?? '').replace(/<[^>]*>/g, (m) => (/^<kbd/i.test(m) ? ' ' : /^<\/?(?:b|i|em|strong|span|small|u)\b/i.test(m) ? '' : ' ')).replace(/\s+/g, ' ').trim();
  for (const re of PHONE_NEVER) { const m = re.exec(t); if (m) return m[0].trim(); }
  return null;
}

// On a laptop that is a window onto the desktop, keys and a mouse are fine, but "this PC" would name the wrong machine.
export function offWindow(text) { const m = /\b(?:[Tt]his|[Yy]our own) (?:computer|PC|desktop|machine)\b/.exec(String(text ?? '').replace(/\s+/g, ' ')); return m ? m[0] : null; }

// In a page on a phone: every line in it, shown or waiting in a closed panel, with its titles, hints and labels.
// Runs in the browser (page.evaluate(phoneLines, skip)). skip: a selector for what is never drawn there, or isn't ours to word.
export function phoneLines(skip = '') {
  const out = new Map(), root = document.body, no = (e) => e.closest('script,style,template,noscript' + (skip ? ',' + skip : ''));
  const put = (t, e, how) => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (t && !out.has(t)) { const at = e.closest('[id]'); out.set(t, `${at ? '#' + at.id : e.tagName}${how}`); } };
  for (const e of root.querySelectorAll('*')) {
    if (no(e)) continue;
    for (const a of ['title', 'placeholder', 'aria-label', 'alt']) if (e.hasAttribute(a)) put(e.getAttribute(a), e, ' ' + a);
    if (e.tagName === 'KBD') { put(`press ${e.textContent.trim()}`, e, ' key'); continue; }
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;   // (its words are its children's)
    const c = e.cloneNode(true); c.querySelectorAll('script,style,kbd' + (skip ? ',' + skip : '')).forEach((x) => x.remove()); put(c.textContent, e, '');
  }
  return [...out].map(([text, at]) => ({ text, at }));
}

// String literals in a source file that tell somebody what to press. Comments and import lines are left out.
export function literals(src) {
  const out = []; let line = 1, i = 0; const n = src.length;
  let word = '';   // the last thing before a slash tells a regular expression from a division
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } i += 2; continue; }
    if (c === '/' && /[=(,:;!&|?{}[\n+\-*%<>~^]|^$|return|typeof|case/.test(word)) {
      let j = i + 1, cls = false; while (j < n && src[j] !== '\n' && (cls || src[j] !== '/')) { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; j++; }
      i = j + 1; word = ')'; continue;
    }
    if (c === "'" || c === '"') { let j = i + 1; while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; } out.push({ line, text: src.slice(i + 1, j) }); i = j + 1; word = ')'; continue; }
    if (c === '`') {   // a template: its own words, and what is inside ${} read as code
      let j = i + 1, t = '', at = line; while (j < n && src[j] !== '`') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') { let k = j + 2, deep = 1; while (k < n && deep) { if (src[k] === '`') { let q = k + 1, dd = 0; while (q < n && (src[q] !== '`' || dd)) { if (src[q] === '\\') q++; else if (src[q] === '$' && src[q + 1] === '{') dd++; else if (src[q] === '}' && dd) dd--; q++; } k = q; } else if (src[k] === '{') deep++; else if (src[k] === '}') deep--; k++; } for (const l of literals(src.slice(j + 2, k - 1))) out.push({ line: line + l.line - 1, text: l.text }); line += src.slice(j, k).split('\n').length - 1; t += '…'; j = k; continue; }
        if (src[j] === '\n') line++; t += src[j++];
      }
      out.push({ line: at, text: t }); i = j + 1; word = ')'; continue;
    }
    if (/\w|\$/.test(c)) { let j = i; while (j < n && /[\w$]/.test(src[j])) j++; word = src.slice(i, j); i = j; if (!/^(return|typeof|case)$/.test(word)) word = ')'; continue; }
    if (!/\s/.test(c)) word = c; i++;
  }
  return out;
}
