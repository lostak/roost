// The phone check takes most of an hour, and a name used outside the block it was made in stops it half way. This finds
// such a name before the emulator starts: one made somewhere in a file of qa/, and used where it is out of reach.
// Names of the page's own (RM, gotoView) are made in no file here and are let be. Needs eslint: NODE_PATH=... node qa/names.js
'use strict';
const fs = require('fs'), path = require('path'), { Linter } = require('eslint');
function stray(code) {
  const made = new Set(), note = { create: c => ({ 'Program:exit'(n) { for (const s of c.sourceCode.scopeManager.scopes) for (const v of s.variables) if (v.defs.length) made.add(v.name); for (const r of c.sourceCode.scopeManager.globalScope.through) if (made.has(r.identifier.name)) c.report({ node: r.identifier, message: r.identifier.name }); } }) };
  return new Linter().verify(code, [{ languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs' }, plugins: { q: { rules: { stray: note } } }, rules: { 'q/stray': 'error' } }]).map(m => `${m.line}: ${m.message}`);
}
if (stray('{ const a = 1; } f(a);').join() !== '1: a' || stray('const a = 1; { f(a, page); }').length) throw new Error('this check itself no longer works');
let bad = 0;
for (const f of fs.readdirSync(__dirname).filter(f => f.endsWith('.js'))) for (const s of stray(fs.readFileSync(path.join(__dirname, f), 'utf8'))) { bad++; console.log(`qa/${f}:${s} is used where it does not reach`); }
if (bad) process.exit(1); console.log('every name in qa/ is within reach');
