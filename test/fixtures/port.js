'use strict';
// A port nobody has and the system lets us have, for a test that starts a server. Never a number picked from a range:
// Windows keeps ranges of its own (Hyper-V, WinRM on 5985) that change with every start, so a test passed one day and
// said "the server did not start" the next, and with it the Windows build stopped.
const { execFileSync } = require('child_process');
/** `n` different free ports of this computer: a number for one, a list for more. */
function freePort(n = 1) {
  const code = `const net=require('net');const all=[];(function next(){const s=net.createServer();s.listen(0,'127.0.0.1',()=>{all.push(s);if(all.length<${Number(n)})return next();console.log(all.map(x=>x.address().port).join());all.forEach(x=>x.close());});})();`;
  const got = execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }).trim().split(',').map(Number);
  return n === 1 ? got[0] : got;
}
module.exports = { freePort };
