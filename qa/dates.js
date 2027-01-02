// The tests must hold on any day, not only on the day they were written: a made-up client bought "in November", a goal
// "for 2026". This runs every test of `npm test` as if it were tomorrow, in six weeks, at New Year, in seven months and on
// the next Feb 29, so one that is about to run out of date fails on the change that brings it, not weeks later on an
// unrelated one. (Dec 27 2026: two of them would have stopped every release from that morning and from February.)
// One of the times is tonight in Denver, 10:30 PM, when it is tomorrow in UTC already: GitHub's clock is UTC, so a test that
// mixed the two passed there and failed on the desktop every evening (HiStak's reminders, Dec 26 2026).
//   node qa/dates.js [2027-01-01 2026-12-28T05:30 ...]      a time is in UTC, and the computer is then one in Denver
//   node qa/dates.js --part=1/2             every second of them: GitHub runs the two halves side by side
//   node qa/dates.js --pages [day ...]      the tests that open the app, with the browser's clock moved too. They were left
// out until Jan 1 2027, when "what is my goal" stopped every release at midnight: the page had never been read in January.
'use strict';
const path = require('path'), os = require('os'), { spawn } = require('child_process');
const DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10);

if (process.env.BOOK_TEST_DAY) {   // loaded into each test before it: the same clock, moved; no browser, whose own clock would not move
  const Real = Date, to = process.env.BOOK_TEST_DAY, off = to.includes('T') ? Real.parse(to + ':00Z') - Real.now() : Real.parse(to + 'T00:00:00Z') - Real.parse(iso(Real.now()) + 'T00:00:00Z');
  globalThis.Date = class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } };
  const M = require('module'), load = M._load;
  if (!process.env.BOOK_TEST_PAGES) M._load = function (name, ...a) { if (/^playwright/.test(name)) throw Object.assign(new Error('no browser on another day'), { code: 'MODULE_NOT_FOUND' }); return load.call(this, name, ...a); };
  else {   // every page a browser opens has the moved clock; a test that sets a page's clock itself still does
    const pageClock = off => { const Real = Date; class Moved extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } } window.Date = Moved;
      for (const k of ['watchPosition', 'getCurrentPosition']) { const G = window.Geolocation && Geolocation.prototype, real = G && G[k]; if (real) G[k] = function (ok, ...a) { return real.call(this, p => ok({ coords: p.coords, timestamp: p.timestamp + off }), ...a); }; } };   // where it is says when, by the same clock
    M._load = function (name, ...a) {
      const P = load.call(this, name, ...a); if (!/^playwright/.test(name) || !P.chromium || P.chromium.moved) return P;
      const launch = P.chromium.launch.bind(P.chromium); P.chromium.moved = true;
      P.chromium.launch = async (...x) => { const b = await launch(...x), make = b.newContext.bind(b); b.newContext = async (...o) => { const c = await make(...o); await c.addInitScript(pageClock, off); return c; }; b.newPage = async (...o) => (await b.newContext(...o)).newPage(); return b; };
      return P;
    };
  }
} else {
  // left out, because a file on the disk keeps the real time, and Roost lets go of a photo no cost has used for 30 days
  const LEFT = ['test/phone-twoway.test.js'], ROOT = path.join(__dirname, '..'), fs = require('fs'), args = process.argv.slice(2), PAGES = args.includes('--pages'), part = (args.find(a => /^--part=\d\/\d$/.test(a)) || '--part=1\/1').match(/\d/g).map(Number), asked = args.filter(a => !a.startsWith('--'));
  const tests = require('../package.json').scripts.test.match(/test\/[\w.-]+\.js/g).filter(t => !LEFT.includes(t) && (!PAGES || /playwright/.test(fs.readFileSync(path.join(ROOT, t), 'utf8')) && !/perf/.test(t)));
  const now = Date.now(), year = new Date(now).getUTCFullYear(); let leap = year; while (!(leap % 4 === 0 && Date.parse(leap + '-02-29T00:00:00Z') > now)) leap++;
  const days = asked.length ? asked : PAGES ? [`${year + (iso(now).slice(5) > '01-15' ? 1 : 0)}-01-15`, `${year + (iso(now).slice(5) > '04-10' ? 1 : 0)}-04-10`] : [iso(now + DAY), iso(now + DAY) + 'T05:30', iso(now + 45 * DAY), `${year + 1}-01-01`, iso(now + 210 * DAY), `${leap}-02-29`];
  const jobs = [...new Set(days)].flatMap(day => tests.map(t => [day, t])).filter((j, i) => i % part[1] === part[0] - 1), bad = [];
  const next = () => new Promise(done => {
    const job = jobs.shift(); if (!job) return done(false);
    const [day, t] = job, p = spawn(process.execPath, PAGES ? [t] : ['--require', __filename, t], { cwd: ROOT, env: { ...process.env, BOOK_TEST_DAY: day, SWEEP_REQUIRED: PAGES ? '1' : '', ...(PAGES ? { BOOK_TEST_PAGES: '1', NODE_OPTIONS: `--require ${JSON.stringify(__filename)}` } : {}), ...(day.includes('T') ? { TZ: 'America/Denver' } : {}) } }); let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', b => { out += b; });
    p.on('close', code => { if (code) { bad.push(day + ' ' + t); console.log(`FAIL on ${day}: ${t}\n${out.split('\n').filter(l => /Error|^[+-] /.test(l)).slice(0, 8).join('\n')}`); } done(true); });
  });
  const n = jobs.length, worker = async () => { while (await next()); };
  Promise.all(Array.from({ length: Math.max(2, os.cpus().length) }, worker)).then(() => { console.log(`dates: ${n - bad.length} of ${n} passed (${tests.length} tests on ${[...new Set(days)].join(', ')})`); process.exit(bad.length ? 1 : 0); });
}
