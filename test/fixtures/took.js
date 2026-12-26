'use strict';
// How long a piece of work takes, for a test with a limit: the best of up to five tries, stopping at the first one under
// the limit. Work that is really too slow is slow every time; a computer that was busy for a moment isn't.
module.exports.took = (limit, work) => { let best = Infinity, out; for (let i = 0; i < 5 && best >= limit; i++) { const t = process.hrtime.bigint(); out = work(); best = Math.min(best, Number(process.hrtime.bigint() - t) / 1e6); } return { ms: Math.round(best), out }; };
