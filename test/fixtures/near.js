'use strict';
// The demo book ends on a fixed day. Once that is long ago, its new clients are old ones and its calls are long past due, and a
// test that opens those pages fails on a change that did nothing wrong. From 80 days on, every date moves by whole weeks so the
// newest statement is from this week. The same file in Roost and HiStak.
const DAY = 864e5;
module.exports = function near(recs, now) {
  const today = Date.parse(new Date(now || Date.now()).toISOString().slice(0, 10) + 'T00:00:00Z'), newest = Math.max(...recs.map(r => Date.parse(r.date + 'T00:00:00Z')));
  if (today - newest < 80 * DAY) return recs;
  const by = Math.floor((today - newest) / (7 * DAY)) * 7 * DAY;
  return recs.map(r => { const date = new Date(Date.parse(r.date + 'T00:00:00Z') + by).toISOString().slice(0, 10); return { ...r, date, year: Number(date.slice(0, 4)) }; });
};
