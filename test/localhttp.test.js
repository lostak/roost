'use strict';
// Tests that call their own server never fail because the PC was slow (test/fixtures/localhttp.js). The same file in
// Roost and HiStak. Offline, zero dependencies. Run: node test/localhttp.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('./fixtures/localhttp.js');

const busy = ms => { const end = Date.now() + ms; while (Date.now() < end); };

(async () => {
  let n = 0;
  // a server that drops idle connections after 2 s, so the check doesn't need the real 5 s (Node's client gives up a
  // connection 1 s before the server's limit, so with 1 s or less none is ever kept and this would prove nothing)
  const sockets = new Set();
  const server = http.createServer((q, r) => { sockets.add(q.socket); q.resume(); q.on('end', () => r.end('ok')); });
  server.keepAliveTimeout = 2000;
  server.keepAliveTimeoutBuffer = 0;
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  const { port } = server.address();
  const call = opts => new Promise(res => {
    const r = http.request(Object.assign({ host: '127.0.0.1', port, method: 'POST' }, opts), x => { x.resume(); x.on('end', () => res('ok')); });
    r.on('error', e => res(e.code));
    r.end('{}');
  });
  for (let i = 0; i < 2; i++) {
    if (i) busy(2300);
    assert.strictEqual(await call(), 'ok', 'a request right after the process was busy past the idle limit'); n++;
  }
  assert.strictEqual(sockets.size, 2, 'one connection per request, none used again'); n++;
  // the danger is real: the way Node does it by default loses the request (if Node ever fixes this, drop the helper)
  const pooled = new http.Agent({ keepAlive: true });
  assert.strictEqual(await call({ agent: pooled }), 'ok'); n++;
  busy(2300);
  const second = await call({ agent: pooled });
  if (second === 'ok') console.log('note: this Node no longer drops a request on a connection used again');
  pooled.destroy();
  await new Promise(res => server.close(res));

  // every test that makes requests goes through the helper
  for (const f of fs.readdirSync(__dirname).filter(x => x.endsWith('.js') && x !== path.basename(__filename))) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    if (!/\bhttp\.(request|get)\(/.test(src)) continue;
    assert.ok(/require\(['"]\.\/fixtures\/localhttp(\.js)?['"]\)/.test(src), `test/${f} makes requests: use require('./fixtures/localhttp.js') instead of require('http')`);
    assert.ok(!/require\(['"](node:)?http['"]\)/.test(src), `test/${f} still loads http directly`);
    n += 2;
  }
  console.log(`localhttp: ${n} checks passed`);
})().catch(e => { console.error('localhttp FAILED:', e && e.stack || e); process.exit(1); });
