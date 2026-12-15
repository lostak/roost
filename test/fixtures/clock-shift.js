'use strict';
// Test-only clock: moves "now" (Date.now() and new Date()) by an offset, so a test can turn the server's day over
// without waiting for midnight. Load it before the server: in-process with require() and setOffset(ms), or in a
// child server with `node --require test/fixtures/clock-shift.js server.js` and an IPC channel, sending
// { clockOffsetMs } (the child answers with the same message once it's applied). The same file in Roost and HiStak.
const RealDate = Date;
let offset = 0;
class ShiftedDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); }
  static now() { return RealDate.now() + offset; }
}
globalThis.Date = ShiftedDate;
if (typeof process.send === 'function') {
  process.on('message', m => {
    if (m && typeof m.clockOffsetMs === 'number') { offset = m.clockOffsetMs; process.send({ clockOffsetMs: offset }); }
  });
}
module.exports = { setOffset: ms => { offset = Number(ms) || 0; }, offset: () => offset, RealDate };
